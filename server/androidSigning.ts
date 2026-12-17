import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import sodium from 'libsodium-wrappers';
import {
  fetchGitHubWithRetry,
  readGitHubError,
  sleep,
} from './githubHttp.ts';

const execFileAsync = promisify(execFile);
const GITHUB_API_BASE = 'https://api.github.com';

export interface KeystoreDnameOptions {
  commonName?: string;
  organizationalUnit?: string;
  organization?: string;
  locality?: string;
  state?: string;
  country?: string;
}

export interface GenerateKeystoreOptions {
  alias?: string;
  password?: string;
  validityDays?: number;
  dname?: KeystoreDnameOptions;
}

export interface GeneratedKeystoreResult {
  keystoreBase64: string;
  certificatePem: string;
  alias: string;
  password: string;
  sha256Fingerprint: string;
  sha1Fingerprint: string;
  subject: string;
  validityDays: number;
  format: 'PKCS12';
}

export interface InspectedKeystoreResult {
  format: 'PKCS12' | 'JKS' | 'UNKNOWN';
  certificatePem: string | null;
  sha256Fingerprint: string | null;
  sha1Fingerprint: string | null;
  subject: string | null;
}

export interface AndroidSigningSecretsStatus {
  configured: boolean;
  hasKeystore: boolean;
  hasKeystorePassword: boolean;
  hasKeyAlias: boolean;
  hasKeyPassword: boolean;
  hasAdiRegistration: boolean;
  updatedAt: string | null;
}

const VALID_ALIAS_REGEX = /^[a-zA-Z0-9._-]{1,64}$/;

export function sanitizeAlias(raw?: string): string {
  const trimmed = (raw || 'guruadminpro').trim();
  if (!VALID_ALIAS_REGEX.test(trimmed)) {
    throw new Error(
      'Alias keystore hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung (maks 64 karakter).',
    );
  }
  return trimmed;
}

export function generateStrongPassword(length = 24): string {
  const alphabet =
    'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i]! % alphabet.length];
  }
  return out;
}

function cleanDnField(value: string | undefined, fallback: string): string {
  const cleaned = (value || fallback)
    .replace(/[/\\=\r\n\0]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

export function buildOpensslSubject(dname?: KeystoreDnameOptions): string {
  const cn = cleanDnField(dname?.commonName, 'GURU ADMIN PRO');
  const ou = cleanDnField(dname?.organizationalUnit, 'SMAN 1 CILAMAYA');
  const o = cleanDnField(dname?.organization, 'SMAN 1 CILAMAYA');
  const l = cleanDnField(dname?.locality, 'Karawang');
  const st = cleanDnField(dname?.state, 'Jawa Barat');
  const c = cleanDnField(dname?.country, 'ID').slice(0, 2).toUpperCase() || 'ID';
  return `/CN=${cn}/OU=${ou}/O=${o}/L=${l}/ST=${st}/C=${c}`;
}

export function parseFingerprintOutput(raw: string): string | null {
  const match = raw.match(/Fingerprint\s*=\s*([0-9A-Fa-f:]+)/i);
  if (!match?.[1]) return null;
  return match[1].trim().toUpperCase();
}

export function normalizeSha256Fingerprint(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (cleaned.length !== 64) return null;
  return cleaned.match(/.{2}/g)!.join(':');
}

export function normalizeSha1Fingerprint(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (cleaned.length !== 40) return null;
  return cleaned.match(/.{2}/g)!.join(':');
}

export function sanitizeCertificatePem(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 16_384 || trimmed.includes('\0')) {
    throw new Error('Format sertifikat publik PEM tidak valid atau terlalu besar.');
  }
  const match = trimmed.match(
    /-----BEGIN CERTIFICATE-----[\r\n]+[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----/,
  );
  if (!match) {
    throw new Error('Sertifikat publik harus berformat X.509 PEM yang valid.');
  }
  return match[0].replace(/\r\n/g, '\n').trim();
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (
      a === 127 ||
      a === 10 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }
  if (/^(fe80|fc00|fd[0-9a-f]{2}):/i.test(host)) {
    return true;
  }
  return false;
}

export function sanitizePublicApkUrl(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') {
    throw new Error('URL unduhan APK harus berupa teks URL yang valid.');
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 1024 || /[\r\n\0]/.test(trimmed)) {
    throw new Error('URL unduhan APK terlalu panjang atau mengandung karakter tidak valid.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Format URL unduhan APK tidak valid. Gunakan link lengkap diawali https://.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('URL unduhan APK wajib menggunakan protokol aman HTTPS (https://).');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL unduhan APK tidak boleh berisi kredensial.');
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error('URL unduhan APK harus berupa domain publik, bukan alamat lokal/privat.');
  }
  return parsed.toString();
}

export function buildAssetLinksPayload(
  packageName: string,
  sha256Fingerprints: string[],
) {
  const normalized = Array.from(
    new Set(
      sha256Fingerprints
        .map((fp) => normalizeSha256Fingerprint(fp))
        .filter((fp): fp is string => Boolean(fp)),
    ),
  );
  return [
    {
      relation: [
        'delegate_permission/common.handle_all_urls',
        'delegate_permission/common.get_login_creds',
      ],
      target: {
        namespace: 'android_app',
        package_name: packageName,
        sha256_cert_fingerprints: normalized,
      },
    },
  ];
}

export async function generatePermanentKeystore(
  options: GenerateKeystoreOptions = {},
): Promise<GeneratedKeystoreResult> {
  const alias = sanitizeAlias(options.alias);
  const password = options.password?.trim() || generateStrongPassword(24);
  if (password.length < 8) {
    throw new Error('Password keystore minimal 8 karakter.');
  }
  if (/[\r\n\0]/.test(password)) {
    throw new Error('Password keystore tidak boleh mengandung karakter baris baru.');
  }

  const validityDays =
    Number.isFinite(options.validityDays) && (options.validityDays ?? 0) >= 365
      ? Math.min(20000, Math.floor(options.validityDays!))
      : 10000;
  const subject = buildOpensslSubject(options.dname);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'guru-ks-'));
  try {
    const keyPath = path.join(tmpDir, 'key.pem');
    const certPath = path.join(tmpDir, 'cert.pem');
    const passPath = path.join(tmpDir, 'pass.txt');
    const keystorePath = path.join(tmpDir, 'release.keystore');

    await fs.writeFile(passPath, password, { mode: 0o600 });

    await execFileAsync('openssl', [
      'req',
      '-x509',
      '-sha256',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-days',
      String(validityDays),
      '-subj',
      subject,
    ]);

    await execFileAsync('openssl', [
      'pkcs12',
      '-export',
      '-in',
      certPath,
      '-inkey',
      keyPath,
      '-out',
      keystorePath,
      '-name',
      alias,
      '-passout',
      `file:${passPath}`,
    ]);

    const [{ stdout: sha256Out }, { stdout: sha1Out }, keystoreBuf, certPemRaw] =
      await Promise.all([
        execFileAsync('openssl', [
          'x509',
          '-in',
          certPath,
          '-noout',
          '-fingerprint',
          '-sha256',
        ]),
        execFileAsync('openssl', [
          'x509',
          '-in',
          certPath,
          '-noout',
          '-fingerprint',
          '-sha1',
        ]),
        fs.readFile(keystorePath),
        fs.readFile(certPath, 'utf8'),
      ]);

    const sha256Fingerprint = parseFingerprintOutput(sha256Out);
    const sha1Fingerprint = parseFingerprintOutput(sha1Out);
    if (!sha256Fingerprint || !sha1Fingerprint) {
      throw new Error('Gagal membaca fingerprint SHA-256 dari sertifikat keystore.');
    }

    return {
      keystoreBase64: keystoreBuf.toString('base64'),
      certificatePem: certPemRaw.trim(),
      alias,
      password,
      sha256Fingerprint,
      sha1Fingerprint,
      subject,
      validityDays,
      format: 'PKCS12',
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

export async function inspectKeystoreBuffer(
  keystoreBuf: Buffer,
  password: string,
): Promise<InspectedKeystoreResult> {
  if (keystoreBuf.length < 32) {
    throw new Error('File keystore terlalu kecil atau rusak.');
  }
  // JKS magic header: 0xFEEDFEED
  if (
    keystoreBuf[0] === 0xfe &&
    keystoreBuf[1] === 0xed &&
    keystoreBuf[2] === 0xfe &&
    keystoreBuf[3] === 0xed
  ) {
    return {
      format: 'JKS',
      certificatePem: null,
      sha256Fingerprint: null,
      sha1Fingerprint: null,
      subject: null,
    };
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'guru-ks-inspect-'));
  try {
    const ksPath = path.join(tmpDir, 'uploaded.keystore');
    const passPath = path.join(tmpDir, 'pass.txt');
    const certPath = path.join(tmpDir, 'cert.pem');
    await fs.writeFile(ksPath, keystoreBuf, { mode: 0o600 });
    await fs.writeFile(passPath, password, { mode: 0o600 });

    const { stdout: certPem } = await execFileAsync('openssl', [
      'pkcs12',
      '-in',
      ksPath,
      '-passin',
      `file:${passPath}`,
      '-clcerts',
      '-nokeys',
    ]);
    if (!certPem.includes('BEGIN CERTIFICATE')) {
      return {
        format: 'UNKNOWN',
        certificatePem: null,
        sha256Fingerprint: null,
        sha1Fingerprint: null,
        subject: null,
      };
    }

    const extractedPem = sanitizeCertificatePem(certPem);
    await fs.writeFile(certPath, extractedPem || certPem, { mode: 0o600 });
    const [{ stdout: sha256Out }, { stdout: sha1Out }, { stdout: subjOut }] =
      await Promise.all([
        execFileAsync('openssl', [
          'x509',
          '-in',
          certPath,
          '-noout',
          '-fingerprint',
          '-sha256',
        ]),
        execFileAsync('openssl', [
          'x509',
          '-in',
          certPath,
          '-noout',
          '-fingerprint',
          '-sha1',
        ]),
        execFileAsync('openssl', ['x509', '-in', certPath, '-noout', '-subject']),
      ]);

    return {
      format: 'PKCS12',
      certificatePem: extractedPem,
      sha256Fingerprint: parseFingerprintOutput(sha256Out),
      sha1Fingerprint: parseFingerprintOutput(sha1Out),
      subject: subjOut.replace(/^subject=/i, '').trim() || null,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.toLowerCase().includes('mac verify error')) {
      throw new Error('Password keystore tidak cocok dengan file keystore.');
    }
    throw new Error('File keystore tidak dapat diverifikasi. Pastikan password dan format (.p12/.keystore/.jks) benar.');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

export async function encryptGitHubSecret(
  publicKeyBase64: string,
  secretValue: string,
): Promise<string> {
  await sodium.ready;
  const binKey = sodium.from_base64(
    publicKeyBase64,
    sodium.base64_variants.ORIGINAL,
  );
  const binSecret = sodium.from_string(secretValue);
  const encryptedBytes = sodium.crypto_box_seal(binSecret, binKey);
  return sodium.to_base64(encryptedBytes, sodium.base64_variants.ORIGINAL);
}

function githubApiHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Guru-Admin-Pro-App',
    'Content-Type': 'application/json',
  };
}

export async function upsertGitHubActionsSecrets(options: {
  token: string;
  owner: string;
  repo: string;
  secrets: Record<string, string>;
  fetchFn?: typeof fetch;
}): Promise<string[]> {
  const { token, owner, repo, secrets, fetchFn = globalThis.fetch } = options;
  const headers = githubApiHeaders(token);
  const baseUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/secrets`;
  const ghFetch = (url: string, init?: RequestInit) =>
    fetchGitHubWithRetry(url, init, {
      fetchFn,
      sleepFn: options.fetchFn ? async () => {} : sleep,
    });

  const pkResp = await ghFetch(`${baseUrl}/public-key`, { headers });
  if (!pkResp.ok) {
    throw await readGitHubError(
      pkResp,
      'Gagal mengambil public key GitHub Actions Secrets. Pastikan repositori memberi akses Admin/Secrets.',
    );
  }
  const pkData = (await pkResp.json()) as { key_id?: string; key?: string };
  if (!pkData.key_id || !pkData.key) {
    throw new Error('Public key GitHub Actions Secrets tidak tersedia.');
  }

  const savedNames: string[] = [];
  const entries = Object.entries(secrets);
  for (let i = 0; i < entries.length; i += 1) {
    const [name, value] = entries[i]!;
    if (i > 0 && !options.fetchFn) {
      await sleep(180);
    }
    const encryptedValue = await encryptGitHubSecret(pkData.key, value);
    const putResp = await ghFetch(`${baseUrl}/${encodeURIComponent(name)}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        encrypted_value: encryptedValue,
        key_id: pkData.key_id,
      }),
    });
    if (!putResp.ok) {
      throw await readGitHubError(
        putResp,
        `Gagal menyimpan GitHub Secret ${name}.`,
      );
    }
    savedNames.push(name);
  }
  return savedNames;
}

export async function getGitHubAndroidSigningStatus(options: {
  token: string;
  owner: string;
  repo: string;
  fetchFn?: typeof fetch;
}): Promise<AndroidSigningSecretsStatus> {
  const { token, owner, repo, fetchFn = globalThis.fetch } = options;
  const headers = githubApiHeaders(token);
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/secrets?per_page=100`;

  const resp = await fetchGitHubWithRetry(
    url,
    { headers },
    {
      fetchFn,
      sleepFn: options.fetchFn ? async () => {} : sleep,
    },
  );
  if (!resp.ok) {
    return {
      configured: false,
      hasKeystore: false,
      hasKeystorePassword: false,
      hasKeyAlias: false,
      hasKeyPassword: false,
      hasAdiRegistration: false,
      updatedAt: null,
    };
  }
  const data = (await resp.json()) as {
    secrets?: Array<{ name: string; updated_at?: string }>;
  };
  const map = new Map<string, string>();
  for (const item of data.secrets || []) {
    map.set(item.name, item.updated_at || '');
  }

  const hasKeystore = map.has('ANDROID_KEYSTORE_BASE64');
  const hasKeystorePassword = map.has('ANDROID_KEYSTORE_PASSWORD');
  const hasKeyAlias = map.has('ANDROID_KEY_ALIAS');
  const hasKeyPassword = map.has('ANDROID_KEY_PASSWORD');
  const hasAdiRegistration = map.has('ADI_REGISTRATION_PROPERTIES');
  const updatedAt =
    map.get('ANDROID_KEYSTORE_BASE64') ||
    map.get('ANDROID_KEY_ALIAS') ||
    null;

  return {
    configured:
      hasKeystore && hasKeystorePassword && hasKeyAlias && hasKeyPassword,
    hasKeystore,
    hasKeystorePassword,
    hasKeyAlias,
    hasKeyPassword,
    hasAdiRegistration,
    updatedAt: updatedAt || null,
  };
}
