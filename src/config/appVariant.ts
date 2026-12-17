export type AppFlavor = 'user' | 'dev';

export const PRODUCTION_APPLICATION_ID = 'id.sch.guruadminpro.app';
export const DEV_APPLICATION_ID = 'id.sch.guruadminpro.dev';
export const PRODUCTION_FIRESTORE_DB_ID =
  'ai-studio-remixremixremixs-33f41a22-ef1d-4148-a106-ccbcbeea49ba';

export interface AppVariantEnv {
  VITE_APP_FLAVOR?: string;
  VITE_DEV_FIRESTORE_DB_ID?: string;
  VITE_APP_VERSION?: string;
}

export interface AppVariantConfig {
  flavor: AppFlavor;
  appName: string;
  applicationId: string;
  appVersion: string;
  enableDeveloperTools: boolean;
  enableDebugLogs: boolean;
  storageDbKey: string;
  storageSessionKey: string;
  useProductionFirestore: boolean;
  devFirestoreDatabaseId: string | null;
  isolationWarning: string | null;
}

export interface NativeAppVariantInfo {
  flavor: string;
  applicationId: string;
  appName: string;
  versionName: string;
  versionCode: number;
  isDeveloperMode: boolean;
}

export interface DevDiagnosticEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  source: string;
  message: string;
}

export function resolveAppVariant(env?: AppVariantEnv): AppVariantConfig {
  const metaEnv =
    env ??
    ((typeof import.meta !== 'undefined'
      ? (import.meta as unknown as { env?: AppVariantEnv }).env
      : undefined) ||
      {});

  const rawFlavor = String(metaEnv.VITE_APP_FLAVOR || '')
    .trim()
    .toLowerCase();
  const flavor: AppFlavor = rawFlavor === 'dev' ? 'dev' : 'user';
  const appVersion = String(metaEnv.VITE_APP_VERSION || '1.0.0').trim() || '1.0.0';

  if (flavor === 'user') {
    return {
      flavor: 'user',
      appName: 'GURU ADMIN PRO',
      applicationId: PRODUCTION_APPLICATION_ID,
      appVersion,
      enableDeveloperTools: false,
      enableDebugLogs: false,
      storageDbKey: 'guru_admin_pro_db_v1',
      storageSessionKey: 'guru_admin_pro_session_v1',
      useProductionFirestore: true,
      devFirestoreDatabaseId: null,
      isolationWarning: null,
    };
  }

  const candidateDevDbId = String(metaEnv.VITE_DEV_FIRESTORE_DB_ID || '').trim();
  let devFirestoreDatabaseId: string | null = null;
  let isolationWarning: string | null = null;

  if (candidateDevDbId) {
    if (candidateDevDbId === PRODUCTION_FIRESTORE_DB_ID) {
      isolationWarning =
        'Konfigurasi VITE_DEV_FIRESTORE_DB_ID menunjuk ke database produksi dan diblokir otomatis. Menggunakan sandbox pengujian lokal.';
    } else {
      devFirestoreDatabaseId = candidateDevDbId;
    }
  }

  return {
    flavor: 'dev',
    appName: 'GURU ADMIN PRO DEV',
    applicationId: DEV_APPLICATION_ID,
    appVersion,
    enableDeveloperTools: true,
    enableDebugLogs: true,
    storageDbKey: 'guru_admin_pro_dev_db_v1',
    storageSessionKey: 'guru_admin_pro_dev_session_v1',
    useProductionFirestore: false,
    devFirestoreDatabaseId,
    isolationWarning,
  };
}

export const APP_VARIANT: AppVariantConfig = resolveAppVariant();

export function sanitizeDiagnosticMessage(input: unknown): string {
  const raw =
    input instanceof Error
      ? input.message
      : typeof input === 'string'
        ? input
        : JSON.stringify(input ?? '');

  let clean = raw || 'Pesan diagnostik kosong';
  // Redact Bearer / OAuth / GitHub / Firebase tokens & keys
  clean = clean.replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, 'Bearer [REDACTED]');
  clean = clean.replace(/\b(ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]+\b/g, '[GITHUB_TOKEN_REDACTED]');
  clean = clean.replace(/\bAIza[0-9A-Za-z\-_]{20,}\b/g, '[API_KEY_REDACTED]');
  clean = clean.replace(
    /("(?:password|pass|secret|token|accessToken|passwordHash|passwordSalt|keystoreBase64|privateKey)"\s*:\s*)"[^"]*"/gi,
    '$1"[REDACTED]"',
  );
  clean = clean.replace(
    /\b(password|passwd|secret|token|ks-pass|key-pass|keystoreBase64)\s*[:=]\s*[^\s,;]+/gi,
    '$1=[REDACTED]',
  );
  // Mask email addresses & long national/student IDs (10-18 digits)
  clean = clean.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL_REDACTED]');
  clean = clean.replace(/\b\d{10,18}\b/g, '[ID_REDACTED]');
  return clean.slice(0, 500);
}

const MAX_DEV_DIAGNOSTICS = 100;
const devDiagnosticBuffer: DevDiagnosticEntry[] = [];
const devDiagnosticListeners = new Set<() => void>();

function notifyDevListeners() {
  for (const listener of devDiagnosticListeners) {
    listener();
  }
}

export function recordDevDiagnostic(
  level: DevDiagnosticEntry['level'],
  source: string,
  message: unknown,
): void {
  if (!APP_VARIANT.enableDebugLogs) return;
  const entry: DevDiagnosticEntry = {
    id: `DIAG-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    level,
    source: source.slice(0, 48),
    message: sanitizeDiagnosticMessage(message),
  };
  devDiagnosticBuffer.unshift(entry);
  if (devDiagnosticBuffer.length > MAX_DEV_DIAGNOSTICS) {
    devDiagnosticBuffer.length = MAX_DEV_DIAGNOSTICS;
  }
  notifyDevListeners();
}

export function getDevDiagnostics(): DevDiagnosticEntry[] {
  if (!APP_VARIANT.enableDebugLogs) return [];
  return [...devDiagnosticBuffer];
}

export function clearDevDiagnostics(): void {
  if (!APP_VARIANT.enableDebugLogs) return;
  devDiagnosticBuffer.length = 0;
  notifyDevListeners();
}

export function subscribeDevDiagnostics(listener: () => void): () => void {
  if (!APP_VARIANT.enableDebugLogs) {
    return () => {};
  }
  devDiagnosticListeners.add(listener);
  return () => {
    devDiagnosticListeners.delete(listener);
  };
}

if (APP_VARIANT.enableDebugLogs) {
  if (APP_VARIANT.isolationWarning) {
    recordDevDiagnostic('warn', 'VariantGuard', APP_VARIANT.isolationWarning);
  }
  recordDevDiagnostic(
    'info',
    'AppVariant',
    `Varian ${APP_VARIANT.appName} (${APP_VARIANT.applicationId}) aktif dengan database pengujian terisolasi.`,
  );
}

interface CapacitorGlobalLike {
  isNativePlatform?: () => boolean;
  Plugins?: {
    AppFlavor?: {
      getVariantInfo?: () => Promise<NativeAppVariantInfo>;
    };
  };
}

export async function readNativeAppFlavor(): Promise<NativeAppVariantInfo | null> {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobalLike }).Capacitor;
  const getVariantInfo = cap?.Plugins?.AppFlavor?.getVariantInfo;
  if (!getVariantInfo) return null;
  try {
    const info = await getVariantInfo();
    if (!info || typeof info.applicationId !== 'string') return null;
    return info;
  } catch {
    return null;
  }
}
