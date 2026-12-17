import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

interface StoredAdminHash {
  salt: string;
  hash: string;
  claimedAt: string;
}

export interface DistributionAuthStatus {
  envPasscodeConfigured: boolean;
  claimed: boolean;
  needsFirstRunClaim: boolean;
}

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

const globalAuthStore = globalThis as typeof globalThis & {
  __distributionSessionSecret?: Buffer;
};

function getSessionSecret(): Buffer {
  const envSecret = process.env['DISTRIBUTION_SESSION_SECRET']?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret, 'utf8').digest();
  }
  if (!globalAuthStore.__distributionSessionSecret) {
    globalAuthStore.__distributionSessionSecret = crypto.randomBytes(32);
  }
  return globalAuthStore.__distributionSessionSecret;
}

function getAuthFilePath(baseDir: string): string {
  const signingDir = path.resolve(baseDir, 'android-signing');
  const resolved = path.resolve(signingDir, '.admin-auth.json');
  if (!resolved.startsWith(signingDir + path.sep)) {
    throw new Error('Lokasi file autentikasi admin tidak valid.');
  }
  return resolved;
}

function hashPasscodeScrypt(passcode: string, saltHex: string): string {
  return crypto
    .scryptSync(passcode, Buffer.from(saltHex, 'hex'), 64)
    .toString('hex');
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getConfiguredEnvPasscode(): string | null {
  const raw = process.env['ADMIN_DISTRIBUTION_PASSCODE'];
  if (!raw || !raw.trim()) return null;
  return raw.trim();
}

async function readClaimedHash(
  baseDir: string,
): Promise<StoredAdminHash | null> {
  try {
    const raw = await fs.readFile(getAuthFilePath(baseDir), 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredAdminHash>;
    if (
      typeof parsed.salt === 'string' &&
      typeof parsed.hash === 'string' &&
      parsed.salt.length > 0 &&
      parsed.hash.length > 0
    ) {
      return {
        salt: parsed.salt,
        hash: parsed.hash,
        claimedAt: parsed.claimedAt || '',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function getDistributionAuthStatus(
  baseDir: string = process.cwd(),
): Promise<DistributionAuthStatus> {
  const envConfigured = Boolean(getConfiguredEnvPasscode());
  const claimed = envConfigured ? false : Boolean(await readClaimedHash(baseDir));
  return {
    envPasscodeConfigured: envConfigured,
    claimed,
    needsFirstRunClaim: !envConfigured && !claimed,
  };
}

export async function claimDistributionPasscode(
  passcode: unknown,
  baseDir: string = process.cwd(),
): Promise<void> {
  if (getConfiguredEnvPasscode()) {
    throw new Error(
      'Kunci admin sudah dikonfigurasi melalui Environment Secrets server.',
    );
  }
  const existing = await readClaimedHash(baseDir);
  if (existing) {
    throw new Error('Kunci publikasi admin sudah pernah ditetapkan.');
  }
  if (typeof passcode !== 'string' || passcode.trim().length < 6) {
    throw new Error('Kunci publikasi admin minimal 6 karakter.');
  }
  if (passcode.length > 128 || /[\r\n\0]/.test(passcode)) {
    throw new Error('Kunci publikasi admin tidak valid.');
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPasscodeScrypt(passcode.trim(), salt);
  const payload: StoredAdminHash = {
    salt,
    hash,
    claimedAt: new Date().toISOString(),
  };

  const signingDir = path.resolve(baseDir, 'android-signing');
  await fs.mkdir(signingDir, { recursive: true });
  const authPath = getAuthFilePath(baseDir);
  await fs.writeFile(authPath, `${JSON.stringify(payload, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
    flag: 'wx',
  });
}

export async function verifyDistributionPasscode(
  passcode: unknown,
  baseDir: string = process.cwd(),
): Promise<boolean> {
  if (typeof passcode !== 'string' || !passcode.trim()) return false;
  const candidate = passcode.trim();

  // Configured env passcode always overrides claimed fallback
  const envPass = getConfiguredEnvPasscode();
  if (envPass) {
    return constantTimeStringEqual(candidate, envPass);
  }

  const stored = await readClaimedHash(baseDir);
  if (!stored) return false;
  const candidateHash = hashPasscodeScrypt(candidate, stored.salt);
  return constantTimeStringEqual(candidateHash, stored.hash);
}

export function issueDistributionBearerToken(): string {
  const exp = Date.now() + TOKEN_TTL_MS;
  const nonce = crypto.randomBytes(16).toString('hex');
  const payload = Buffer.from(
    JSON.stringify({ sub: 'distribution-admin', exp, nonce }),
    'utf8',
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyDistributionBearerToken(
  authHeader: string | undefined,
): boolean {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice('Bearer '.length).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return false;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');
  if (!constantTimeStringEqual(sig, expectedSig)) return false;

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8'),
    ) as { sub?: string; exp?: number };
    return (
      parsed.sub === 'distribution-admin' &&
      typeof parsed.exp === 'number' &&
      parsed.exp > Date.now()
    );
  } catch {
    return false;
  }
}
