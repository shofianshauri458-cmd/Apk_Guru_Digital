import { initializeApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  onAuthStateChanged,
  type User as FirebaseUser,
  type UserCredential,
} from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
  setLogLevel,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  serverTimestamp,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { APP_VARIANT, recordDevDiagnostic } from '../config/appVariant';
import type { AppDatabase } from '../types';
import { tryParseJsonResponse } from '../utils/http';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export interface DatabaseStatusInfo {
  mode: 'production' | 'dev-firestore' | 'dev-sandbox';
  label: string;
  firestoreConnected: boolean | null;
  productionDatabaseBlocked: boolean;
  firestoreDatabaseId: string | null;
  storageDbKey: string;
  isolationWarning: string | null;
}

const app = initializeApp(firebaseConfig);
const prodFirestoreDbId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId || null;

// Production Firestore is strictly attached ONLY in the locked 'user' flavor.
// Developer flavor NEVER receives a handle to the production school Firestore database.
const activeFirestoreDbId: string | null = APP_VARIANT.useProductionFirestore
  ? prodFirestoreDbId
  : APP_VARIANT.devFirestoreDatabaseId && APP_VARIANT.devFirestoreDatabaseId !== prodFirestoreDbId
    ? APP_VARIANT.devFirestoreDatabaseId
    : null;

function createFirestoreInstance(databaseId: string | null): Firestore | null {
  if (!APP_VARIANT.useProductionFirestore && !databaseId) {
    return null;
  }

  if (!APP_VARIANT.enableDebugLogs) {
    setLogLevel('silent');
  }

  const targetDatabaseId = databaseId ?? undefined;
  if (typeof window === 'undefined') {
    return targetDatabaseId ? getFirestore(app, targetDatabaseId) : getFirestore(app);
  }

  try {
    const localCache =
      typeof indexedDB !== 'undefined'
        ? persistentLocalCache({ tabManager: persistentMultipleTabManager() })
        : memoryLocalCache();
    const settings = {
      experimentalAutoDetectLongPolling: true,
      localCache,
    };
    return targetDatabaseId
      ? initializeFirestore(app, settings, targetDatabaseId)
      : initializeFirestore(app, settings);
  } catch {
    return targetDatabaseId ? getFirestore(app, targetDatabaseId) : getFirestore(app);
  }
}

export const db: Firestore | null = createFirestoreInstance(activeFirestoreDbId);

export const auth = getAuth(app);
const firebaseGoogleProvider = new GoogleAuthProvider();
firebaseGoogleProvider.setCustomParameters({ prompt: 'select_account' });

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
] as const;

const workspaceGoogleProvider = new GoogleAuthProvider();
workspaceGoogleProvider.setCustomParameters({ prompt: 'select_account' });
for (const scope of WORKSPACE_SCOPES) {
  workspaceGoogleProvider.addScope(scope);
}

// Strict in-memory cache for Google Workspace OAuth access token (never persisted to storage)
let cachedWorkspaceAccessToken: string | null = null;
let cachedWorkspaceUserEmail: string | null = null;
let isWorkspaceSigningIn = false;

interface GisTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

interface GoogleIdentityGlobal {
  accounts?: {
    oauth2?: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        callback: (response: GisTokenResponse) => void;
        error_callback?: (error: { type?: string; message?: string }) => void;
      }) => GisTokenClient;
    };
  };
}

let gisLoadPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Identity Services hanya tersedia di browser.'));
  }
  const win = window as unknown as { google?: GoogleIdentityGlobal };
  if (win.google?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-gis-client="true"]');
    if (existing) {
      if (existing.dataset.loaded === 'true') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => {
        existing.dataset.loaded = 'true';
        resolve();
      }, { once: true });
      existing.addEventListener('error', () => {
        gisLoadPromise = null;
        reject(new Error('Gagal memuat Google Identity Services.'));
      }, { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.gisClient = 'true';
    script.onload = () => {
      script.dataset.loaded = 'true';
      resolve();
    };
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Gagal memuat skrip Google Identity Services. Periksa koneksi internet Anda.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

async function requestTokenViaGis(
  scopes: readonly string[] = WORKSPACE_SCOPES,
): Promise<{ email: string | null; accessToken: string }> {
  const clientId = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId;
  if (!clientId) {
    throw new Error('OAuth Client ID belum dikonfigurasi pada proyek ini.');
  }

  await loadGoogleIdentityScript();
  const win = window as unknown as { google?: GoogleIdentityGlobal };
  const initTokenClient = win.google?.accounts?.oauth2?.initTokenClient;
  if (!initTokenClient) {
    throw new Error('Layanan Google OAuth di browser belum siap.');
  }

  const accessToken = await new Promise<string>((resolve, reject) => {
    const client = initTokenClient({
      client_id: clientId,
      scope: scopes.join(' '),
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || 'Otorisasi Google tidak disetujui.'));
          return;
        }
        resolve(resp.access_token);
      },
      error_callback: (err) => {
        reject(new Error(err.message || err.type || 'Popup OAuth Google dibatalkan atau diblokir.'));
      },
    });
    client.requestAccessToken({ prompt: 'consent' });
  });

  let email: string | null = null;
  try {
    const aboutRes = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (aboutRes.ok) {
      const aboutData = await tryParseJsonResponse<{ user?: { emailAddress?: string } }>(aboutRes);
      email = aboutData?.user?.emailAddress ?? null;
    }
  } catch {
    // Email lookup is optional; token itself grants Drive & Sheets access
  }

  return { email, accessToken };
}

export function isUnauthorizedDomainError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  return (
    raw.includes('auth/unauthorized-domain') ||
    raw.includes('unauthorized-domain') ||
    raw.includes('origin_mismatch') ||
    raw.includes('redirect_uri_mismatch') ||
    raw.includes('idpiframe_initialization_failed')
  );
}

export function formatGoogleAuthErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  if (raw.includes('popup-closed-by-user') || raw.includes('popup_closed')) {
    return 'Popup login Google ditutup sebelum selesai. Silakan klik "Sign in with Google" kembali.';
  }
  if (raw.includes('apk-webview-google-blocked')) {
    return 'Login OAuth Google langsung di dalam APK WebView diblokir oleh kebijakan keamanan perangkat. Buka versi Web/PWA di Chrome HP atau gunakan "Mode Bridge Apps Script" di bawah.';
  }
  if (raw.includes('iframe-google-blocked')) {
    return 'Login Google tidak dapat dijalankan di dalam tampilan pratinjau/iframe. Buka aplikasi di tab browser penuh atau gunakan "Mode Bridge Apps Script".';
  }
  if (isUnauthorizedDomainError(err)) {
    return `Domain "${host || 'aplikasi ini'}" belum diizinkan pada Firebase Auth Console (auth/unauthorized-domain). Gunakan tab "Mode Bridge Apps Script" di bawah agar langsung terhubung ke 1 Google Spreadsheet di semua HP & Laptop tanpa error domain!`;
  }
  if (raw.includes('popup-blocked')) {
    return 'Popup login Google diblokir oleh browser. Izinkan popup/redirect untuk situs ini atau gunakan tab "Mode Bridge Apps Script".';
  }
  return raw || 'Gagal menghubungkan akun Google Drive & Spreadsheet.';
}

// Multi-tab offline persistence is configured at initialization via persistentLocalCache.

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  recordDevDiagnostic(
    'error',
    'Firestore',
    `Operation ${operationType} failed on ${path || 'unknown'}: ${errInfo.error}`,
  );
  if (APP_VARIANT.enableDebugLogs) {
    console.error('Firestore Error:', errInfo.error);
  }
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  if (!db) {
    recordDevDiagnostic(
      'info',
      'Database',
      'Sandbox Pengujian Terisolasi aktif — koneksi ke Firestore produksi diblokir.',
    );
    return false;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    recordDevDiagnostic('info', 'Firestore', 'Perangkat offline — melewati pemeriksaan koneksi server.');
    return false;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (APP_VARIANT.enableDebugLogs && error instanceof Error) {
      recordDevDiagnostic('warn', 'Firestore', error.message);
    }
    return false;
  }
}

export async function getDatabaseStatus(): Promise<DatabaseStatusInfo> {
  if (!APP_VARIANT.useProductionFirestore && !db) {
    return {
      mode: 'dev-sandbox',
      label: 'Sandbox Pengujian Lokal Terisolasi (Database Produksi Diblokir)',
      firestoreConnected: false,
      productionDatabaseBlocked: true,
      firestoreDatabaseId: null,
      storageDbKey: APP_VARIANT.storageDbKey,
      isolationWarning: APP_VARIANT.isolationWarning,
    };
  }

  const connected = await testConnection();
  if (!APP_VARIANT.useProductionFirestore && db) {
    return {
      mode: 'dev-firestore',
      label: 'Firestore Pengujian Terpisah',
      firestoreConnected: connected,
      productionDatabaseBlocked: true,
      firestoreDatabaseId: activeFirestoreDbId,
      storageDbKey: APP_VARIANT.storageDbKey,
      isolationWarning: APP_VARIANT.isolationWarning,
    };
  }

  return {
    mode: 'production',
    label: 'Firestore Produksi Sekolah',
    firestoreConnected: connected,
    productionDatabaseBlocked: false,
    firestoreDatabaseId: activeFirestoreDbId,
    storageDbKey: APP_VARIANT.storageDbKey,
    isolationWarning: null,
  };
}

// Run initial connection check on module boot
if (typeof window !== 'undefined' && db) {
  void testConnection();
}

export function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isCapacitorNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
  }).Capacitor;
  try {
    return Boolean(cap?.isNativePlatform?.());
  } catch {
    return false;
  }
}

export function shouldFallbackFromPopupError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (raw.includes('popup-closed-by-user')) return false;
  if (isUnauthorizedDomainError(err)) return false;
  return (
    raw.includes('popup-blocked') ||
    raw.includes('operation-not-supported') ||
    raw.includes('cancelled-popup-request') ||
    raw.includes('web-storage-unsupported') ||
    raw.includes('auth/internal-error')
  );
}

let cachedRedirectResultPromise: Promise<UserCredential | null> | null = null;
let lastRedirectError: unknown = null;

function cacheGoogleCredentialTokens(result: UserCredential): void {
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken) {
    cachedWorkspaceAccessToken = credential.accessToken;
    cachedWorkspaceUserEmail = result.user.email ?? null;
  }
}

export async function consumeGoogleRedirectResult(): Promise<FirebaseUser | null> {
  if (typeof window === 'undefined') return null;
  if (!cachedRedirectResultPromise) {
    lastRedirectError = null;
    cachedRedirectResultPromise = getRedirectResult(auth).catch((err) => {
      lastRedirectError = err;
      return null;
    });
  }
  const result = await cachedRedirectResultPromise;
  if (!result) return null;
  cacheGoogleCredentialTokens(result);
  return result.user;
}

export function getLastGoogleRedirectError(): unknown {
  return lastRedirectError;
}

export async function waitForGoogleRedirectOrCurrentUser(): Promise<FirebaseUser | null> {
  const redirected = await consumeGoogleRedirectResult();
  if (redirected) return redirected;
  await auth.authStateReady();
  return auth.currentUser?.email ? auth.currentUser : null;
}

export type GoogleFirebaseLoginOutcome =
  | { status: 'signed-in'; user: FirebaseUser }
  | { status: 'redirecting' };

export async function signInWithGoogleFirebaseWithFallback(): Promise<GoogleFirebaseLoginOutcome> {
  isWorkspaceSigningIn = true;
  try {
    try {
      const result = await signInWithPopup(auth, firebaseGoogleProvider);
      cacheGoogleCredentialTokens(result);
      return { status: 'signed-in', user: result.user };
    } catch (firebaseErr) {
      if (isUnauthorizedDomainError(firebaseErr)) {
        throw new Error('auth/unauthorized-domain');
      }
      if (!shouldFallbackFromPopupError(firebaseErr)) {
        throw firebaseErr;
      }

      if (isCapacitorNativeApp()) {
        throw new Error('auth/apk-webview-google-blocked');
      }
      if (isEmbeddedIframe()) {
        throw new Error('auth/iframe-google-blocked');
      }

      // Top-level mobile/desktop browser or PWA: use popup-free Firebase redirect
      // (avoids GIS oAuthClientId Error 400: origin_mismatch on shared/preview URLs).
      await signInWithRedirect(auth, firebaseGoogleProvider);
      return { status: 'redirecting' };
    }
  } finally {
    isWorkspaceSigningIn = false;
  }
}

export async function signInWithGoogleFirebase(): Promise<FirebaseUser> {
  const outcome = await signInWithGoogleFirebaseWithFallback();
  if (outcome.status === 'signed-in') {
    return outcome.user;
  }
  throw new Error('Mengalihkan ke halaman masuk Google...');
}

export type GoogleWorkspaceSignInOutcome =
  | {
      status: 'signed-in';
      email: string | null;
      accessToken: string;
      authVia: 'firebase' | 'gis';
    }
  | { status: 'redirecting' };

export async function signInWithGoogleWorkspaceWithFallback(): Promise<GoogleWorkspaceSignInOutcome> {
  isWorkspaceSigningIn = true;
  try {
    try {
      const result = await signInWithPopup(auth, workspaceGoogleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error('Token akses Google Sheets & Drive tidak diterima. Silakan coba login ulang.');
      }
      cachedWorkspaceAccessToken = credential.accessToken;
      cachedWorkspaceUserEmail = result.user.email ?? null;
      return {
        status: 'signed-in',
        email: result.user.email ?? null,
        accessToken: credential.accessToken,
        authVia: 'firebase',
      };
    } catch (firebaseErr) {
      if (isUnauthorizedDomainError(firebaseErr)) {
        throw firebaseErr;
      }
      if (!shouldFallbackFromPopupError(firebaseErr)) {
        throw firebaseErr;
      }
      if (isCapacitorNativeApp()) {
        throw new Error('auth/apk-webview-google-blocked');
      }
      if (isEmbeddedIframe()) {
        // Inside iframe, redirect is blocked by X-Frame-Options; try GIS only as last resort
        const gisResult = await requestTokenViaGis();
        cachedWorkspaceAccessToken = gisResult.accessToken;
        cachedWorkspaceUserEmail = gisResult.email;
        return { status: 'signed-in', ...gisResult, authVia: 'gis' };
      }

      await signInWithRedirect(auth, workspaceGoogleProvider);
      return { status: 'redirecting' };
    }
  } finally {
    isWorkspaceSigningIn = false;
  }
}

export async function signInWithGoogleWorkspace(): Promise<{
  email: string | null;
  accessToken: string;
  authVia: 'firebase' | 'gis';
}> {
  const outcome = await signInWithGoogleWorkspaceWithFallback();
  if (outcome.status === 'signed-in') {
    return {
      email: outcome.email,
      accessToken: outcome.accessToken,
      authVia: outcome.authVia,
    };
  }
  throw new Error('Mengalihkan ke halaman izin Google Drive & Sheets...');
}

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceAccessToken;
}

export function getWorkspaceUserEmail(): string | null {
  return cachedWorkspaceUserEmail;
}

export function clearWorkspaceAccessToken(): void {
  cachedWorkspaceAccessToken = null;
  cachedWorkspaceUserEmail = null;
}

export async function signOutFirebase(): Promise<void> {
  cachedWorkspaceAccessToken = null;
  cachedWorkspaceUserEmail = null;
  await signOut(auth);
}

export function subscribeFirebaseAuth(callback: (user: FirebaseUser | null) => void): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user && !isWorkspaceSigningIn && !cachedWorkspaceAccessToken) {
      cachedWorkspaceAccessToken = null;
    }
    callback(user);
  });
}

export async function syncSchoolSnapshotToFirestore(database: AppDatabase): Promise<{ synced: boolean; message: string }> {
  if (!APP_VARIANT.useProductionFirestore && !db) {
    recordDevDiagnostic(
      'info',
      'SyncGuard',
      'Sinkronisasi cloud produksi dilewati karena aplikasi berjalan pada varian Developer (database terpisah).',
    );
    return {
      synced: false,
      message:
        'Mode Developer aktif: perubahan hanya disimpan ke database pengujian terpisah (database produksi dilindungi).',
    };
  }
  if (!db) {
    return {
      synced: false,
      message: 'Database Firestore belum terhubung.',
    };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      synced: false,
      message: 'Perangkat sedang offline. Perubahan tersimpan aman di database lokal.',
    };
  }
  const user = auth.currentUser;
  if (!user) {
    return {
      synced: false,
      message: 'Perubahan tersimpan di database lokal. Masuk dengan Google Firebase untuk sinkronisasi cloud lintas perangkat.',
    };
  }
  const schoolPath = `schools/${database.school.id}`;
  const schoolRef = doc(db, 'schools', database.school.id);
  try {
    let ownerId = user.uid;
    try {
      const existingSnap = await getDoc(schoolRef);
      if (existingSnap.exists()) {
        const existingOwnerId = existingSnap.data()?.ownerId;
        if (typeof existingOwnerId === 'string' && existingOwnerId.trim()) {
          ownerId = existingOwnerId;
        }
      }
    } catch {
      // Proceed with current user uid when offline or first creation
    }

    await setDoc(
      schoolRef,
      {
        id: database.school.id,
        name: database.school.name,
        npsn: database.school.npsn,
        nss: database.school.nss,
        level: database.school.level,
        status: database.school.status,
        address: database.school.address,
        village: database.school.village,
        district: database.school.district,
        city: database.school.city,
        province: database.school.province,
        postalCode: database.school.postalCode,
        email: database.school.email,
        phone: database.school.phone,
        website: database.school.website,
        principalName: database.school.principalName,
        principalNip: database.school.principalNip,
        activeYear: database.school.activeYear,
        activeSemester: database.school.activeSemester,
        ownerId,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return { synced: true, message: 'Sinkronisasi ke Firebase Firestore berhasil.' };
  } catch (err) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    const msg = err instanceof Error ? err.message : String(err ?? '');
    if (
      code === 'unavailable' ||
      msg.includes('client is offline') ||
      msg.includes('Could not reach Cloud Firestore backend')
    ) {
      recordDevDiagnostic('warn', 'Firestore', msg);
      return {
        synced: false,
        message: 'Koneksi ke server cloud sedang tidak terjangkau. Data tetap aman tersimpan di penyimpanan lokal.',
      };
    }
    handleFirestoreError(err, OperationType.WRITE, schoolPath);
  }
}
