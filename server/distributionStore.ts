import fs from 'node:fs/promises';
import path from 'node:path';
import {
  buildAssetLinksPayload,
  normalizeSha1Fingerprint,
  normalizeSha256Fingerprint,
  sanitizeAlias,
  sanitizeCertificatePem,
  sanitizePublicApkUrl,
} from './androidSigning.ts';

export const DEFAULT_ANDROID_PACKAGE_ID = 'id.sch.guruadminpro.app';
export const DEFAULT_APP_NAME = 'GURU ADMIN PRO';

export interface PublicDistributionConfig {
  packageId: string;
  appName: string;
  versionName: string;
  sha256Fingerprint: string | null;
  sha1Fingerprint: string | null;
  subject: string | null;
  alias: string | null;
  certificatePem: string | null;
  apkDownloadUrl: string | null;
  adiRegistrationProperties: string | null;
  releaseNotes: string | null;
  updatedAt: string | null;
}

export interface PublicDistributionResponse extends PublicDistributionConfig {
  hasDirectApkFile: boolean;
  localApkUrl: string | null;
  effectiveDownloadUrl: string | null;
  hasPublicCert: boolean;
  certificateUrl: string | null;
  assetLinksUrl: string;
  hasAdiRegistration: boolean;
  adiRegistrationUrl: string;
}

export function sanitizeAdiRegistrationProperties(value: unknown): string | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string') {
    throw new Error('Isi adi-registration.properties harus berupa teks.');
  }
  if (value.includes('\0')) {
    throw new Error('Isi adi-registration.properties mengandung karakter tidak valid.');
  }
  const normalized = value.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return null;
  }
  if (normalized.length > 8192) {
    throw new Error('Isi adi-registration.properties maksimal 8192 karakter.');
  }
  return normalized;
}

function getSigningDir(baseDir: string): string {
  return path.resolve(baseDir, 'android-signing');
}

function getConfigFilePath(baseDir: string): string {
  const signingDir = getSigningDir(baseDir);
  const resolved = path.resolve(signingDir, 'public-distribution.json');
  if (!resolved.startsWith(signingDir + path.sep)) {
    throw new Error('Lokasi file konfigurasi distribusi tidak valid.');
  }
  return resolved;
}

export async function resolveLocalApkFile(
  baseDir: string = process.cwd(),
): Promise<string | null> {
  const root = path.resolve(baseDir);
  const candidates = [
    path.resolve(root, 'public', 'downloads', 'GURU-ADMIN-PRO.apk'),
    path.resolve(root, 'release-apk', 'GURU-ADMIN-PRO.apk'),
  ];
  for (const candidate of candidates) {
    if (!candidate.startsWith(root + path.sep)) continue;
    try {
      const stat = await fs.stat(candidate);
      if (stat.isFile() && stat.size > 0) {
        return candidate;
      }
    } catch {
      // File not present
    }
  }
  return null;
}

export async function readPublicDistributionConfig(
  baseDir: string = process.cwd(),
): Promise<PublicDistributionConfig> {
  const envSha256 = normalizeSha256Fingerprint(
    process.env['ANDROID_CERT_SHA256'],
  );
  let envApkUrl: string | null = null;
  try {
    envApkUrl = sanitizePublicApkUrl(process.env['PUBLIC_APK_DOWNLOAD_URL']);
  } catch {
    envApkUrl = null;
  }
  let envAdiProps: string | null = null;
  try {
    envAdiProps = sanitizeAdiRegistrationProperties(
      process.env['ADI_REGISTRATION_PROPERTIES'],
    );
  } catch {
    envAdiProps = null;
  }

  let saved: Partial<PublicDistributionConfig> = {};
  try {
    const filePath = getConfigFilePath(baseDir);
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PublicDistributionConfig>;
    if (parsed && typeof parsed === 'object') {
      saved = parsed;
    }
  } catch {
    // No saved file yet
  }

  const sha256Fingerprint =
    normalizeSha256Fingerprint(saved.sha256Fingerprint) || envSha256;
  const sha1Fingerprint = normalizeSha1Fingerprint(saved.sha1Fingerprint);

  let certificatePem: string | null = null;
  try {
    certificatePem = sanitizeCertificatePem(saved.certificatePem);
  } catch {
    certificatePem = null;
  }

  let apkDownloadUrl: string | null = null;
  try {
    apkDownloadUrl = sanitizePublicApkUrl(saved.apkDownloadUrl) || envApkUrl;
  } catch {
    apkDownloadUrl = envApkUrl;
  }

  let adiRegistrationProperties: string | null = null;
  try {
    adiRegistrationProperties =
      sanitizeAdiRegistrationProperties(saved.adiRegistrationProperties) ||
      envAdiProps;
  } catch {
    adiRegistrationProperties = envAdiProps;
  }

  const versionName =
    typeof saved.versionName === 'string' && saved.versionName.trim()
      ? saved.versionName.trim().slice(0, 32)
      : '1.0.0';

  return {
    packageId: DEFAULT_ANDROID_PACKAGE_ID,
    appName: DEFAULT_APP_NAME,
    versionName,
    sha256Fingerprint,
    sha1Fingerprint,
    subject:
      typeof saved.subject === 'string' && saved.subject.trim()
        ? saved.subject.trim().slice(0, 240)
        : null,
    alias:
      typeof saved.alias === 'string' && saved.alias.trim()
        ? saved.alias.trim().slice(0, 64)
        : null,
    certificatePem,
    apkDownloadUrl,
    adiRegistrationProperties,
    releaseNotes:
      typeof saved.releaseNotes === 'string' && saved.releaseNotes.trim()
        ? saved.releaseNotes.trim().slice(0, 600)
        : null,
    updatedAt:
      typeof saved.updatedAt === 'string' && saved.updatedAt.trim()
        ? saved.updatedAt.trim()
        : null,
  };
}

export async function savePublicDistributionConfig(
  input: {
    versionName?: unknown;
    sha256Fingerprint?: unknown;
    sha1Fingerprint?: unknown;
    subject?: unknown;
    alias?: unknown;
    certificatePem?: unknown;
    apkDownloadUrl?: unknown;
    adiRegistrationProperties?: unknown;
    releaseNotes?: unknown;
  },
  baseDir: string = process.cwd(),
): Promise<PublicDistributionConfig> {
  const existing = await readPublicDistributionConfig(baseDir);

  const nextSha256 =
    input.sha256Fingerprint !== undefined
      ? input.sha256Fingerprint === null || input.sha256Fingerprint === ''
        ? null
        : normalizeSha256Fingerprint(input.sha256Fingerprint)
      : existing.sha256Fingerprint;
  if (
    input.sha256Fingerprint !== undefined &&
    input.sha256Fingerprint !== null &&
    input.sha256Fingerprint !== '' &&
    !nextSha256
  ) {
    throw new Error('Format SHA-256 fingerprint sertifikat tidak valid.');
  }

  const nextSha1 =
    input.sha1Fingerprint !== undefined
      ? input.sha1Fingerprint === null || input.sha1Fingerprint === ''
        ? null
        : normalizeSha1Fingerprint(input.sha1Fingerprint)
      : existing.sha1Fingerprint;
  if (
    input.sha1Fingerprint !== undefined &&
    input.sha1Fingerprint !== null &&
    input.sha1Fingerprint !== '' &&
    !nextSha1
  ) {
    throw new Error('Format SHA-1 fingerprint sertifikat tidak valid.');
  }

  const nextCertPem =
    input.certificatePem !== undefined
      ? input.certificatePem === null || input.certificatePem === ''
        ? null
        : sanitizeCertificatePem(input.certificatePem)
      : existing.certificatePem;

  const nextApkUrl =
    input.apkDownloadUrl !== undefined
      ? sanitizePublicApkUrl(input.apkDownloadUrl)
      : existing.apkDownloadUrl;

  const nextAdiProps =
    input.adiRegistrationProperties !== undefined
      ? sanitizeAdiRegistrationProperties(input.adiRegistrationProperties)
      : existing.adiRegistrationProperties;

  const nextAlias =
    input.alias !== undefined
      ? typeof input.alias === 'string' && input.alias.trim()
        ? sanitizeAlias(input.alias)
        : null
      : existing.alias;

  const nextSubject =
    input.subject !== undefined
      ? typeof input.subject === 'string' && input.subject.trim()
        ? input.subject.trim().replace(/[\r\n\0]/g, ' ').slice(0, 240)
        : null
      : existing.subject;

  const nextVersionName =
    input.versionName !== undefined
      ? typeof input.versionName === 'string' && input.versionName.trim()
        ? input.versionName.trim().replace(/[\r\n\0]/g, '').slice(0, 32)
        : '1.0.0'
      : existing.versionName;

  const nextReleaseNotes =
    input.releaseNotes !== undefined
      ? typeof input.releaseNotes === 'string' && input.releaseNotes.trim()
        ? input.releaseNotes.trim().slice(0, 600)
        : null
      : existing.releaseNotes;

  const next: PublicDistributionConfig = {
    packageId: DEFAULT_ANDROID_PACKAGE_ID,
    appName: DEFAULT_APP_NAME,
    versionName: nextVersionName,
    sha256Fingerprint: nextSha256,
    sha1Fingerprint: nextSha1,
    subject: nextSubject,
    alias: nextAlias,
    certificatePem: nextCertPem,
    apkDownloadUrl: nextApkUrl,
    adiRegistrationProperties: nextAdiProps,
    releaseNotes: nextReleaseNotes,
    updatedAt: new Date().toISOString(),
  };

  const signingDir = getSigningDir(baseDir);
  await fs.mkdir(signingDir, { recursive: true });
  const filePath = getConfigFilePath(baseDir);
  await fs.writeFile(filePath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return next;
}

export async function getPublicDistributionSummary(
  baseDir: string = process.cwd(),
): Promise<PublicDistributionResponse> {
  const [config, localApkPath] = await Promise.all([
    readPublicDistributionConfig(baseDir),
    resolveLocalApkFile(baseDir),
  ]);
  const hasDirectApkFile = Boolean(localApkPath);
  const localApkUrl = hasDirectApkFile ? '/downloads/GURU-ADMIN-PRO.apk' : null;
  const effectiveDownloadUrl =
    localApkUrl ||
    (config.apkDownloadUrl ? '/downloads/GURU-ADMIN-PRO.apk' : null);
  const hasPublicCert = Boolean(config.certificatePem);
  const hasAdiRegistration = Boolean(config.adiRegistrationProperties);

  return {
    ...config,
    hasDirectApkFile,
    localApkUrl,
    effectiveDownloadUrl,
    hasPublicCert,
    certificateUrl: hasPublicCert ? '/api/public/certificate.pem' : null,
    assetLinksUrl: '/.well-known/assetlinks.json',
    hasAdiRegistration,
    adiRegistrationUrl: '/.well-known/adi-registration.properties',
  };
}

export async function getAssetLinksForServer(
  baseDir: string = process.cwd(),
) {
  const config = await readPublicDistributionConfig(baseDir);
  const fingerprints = config.sha256Fingerprint
    ? [config.sha256Fingerprint]
    : [];
  return buildAssetLinksPayload(DEFAULT_ANDROID_PACKAGE_ID, fingerprints);
}
