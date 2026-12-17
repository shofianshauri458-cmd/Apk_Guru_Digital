import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS = 5000;

interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

interface SessionEntry {
  accessToken: string;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __oauthPendingStates?: Map<string, PendingStateEntry>;
  __oauthSessions?: Map<string, SessionEntry>;
};

const pendingStates = (globalStore.__oauthPendingStates ??= new Map());
const sessions = (globalStore.__oauthSessions ??= new Map());

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

export function isValidHttpUrl(raw: string | undefined): raw is string {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'MY_APP_URL') return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function getAppUrl(fallbackUrl?: string): string {
  const envRaw = process.env['APP_URL'];
  if (isValidHttpUrl(envRaw)) {
    return new URL(envRaw.trim()).origin;
  }
  if (isValidHttpUrl(fallbackUrl)) {
    return new URL(fallbackUrl.trim()).origin;
  }
  return 'http://localhost:3000';
}

export function getExpectedOrigin(fallbackUrl?: string): string {
  return new URL(getAppUrl(fallbackUrl)).origin;
}

export function isAllowedRequestOrigin(
  originHeader: string | undefined,
  fallbackOrigin?: string,
): boolean {
  if (!originHeader) return false;
  if (originHeader === getExpectedOrigin()) return true;
  if (isValidHttpUrl(fallbackOrigin) && originHeader === new URL(fallbackOrigin).origin) {
    return true;
  }
  return false;
}

export function getRedirectUri(
  callbackPath = '/auth/callback',
  fallbackUrl?: string,
): string {
  const normalizedPath = callbackPath.startsWith('/')
    ? callbackPath
    : `/${callbackPath}`;
  return new URL(normalizedPath, getAppUrl(fallbackUrl)).toString();
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): boolean {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return false;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return (
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf)
  );
}

export function saveSessionToken(sessionId: string, accessToken: string): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(sessionId, { accessToken, expiresAt: now + SESSION_TTL_MS });
}

export function getSessionToken(sessionId: string | undefined): string | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry.accessToken;
}

export function deleteSessionToken(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export function renderOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string,
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Autentikasi GitHub berhasil. Jendela ini akan menutup otomatis.'
    : 'Autentikasi GitHub gagal. Anda dapat menutup jendela ini dan mencoba lagi.';

  return `<!doctype html>
<html lang="id">
  <head><meta charset="utf-8" /><title>GitHub OAuth Callback</title></head>
  <body style="font-family: system-ui, sans-serif; padding: 24px; text-align: center; color: #0f172a;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
