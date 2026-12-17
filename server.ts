import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteSessionToken,
  getAppUrl,
  getRedirectUri,
  getSessionToken,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveSessionToken,
} from './server/oauthHelpers.ts';
import { pushProjectToGitHub } from './server/githubProjectSync.ts';
import {
  fetchGitHubWithRetry,
  GitHubApiError,
  readGitHubError,
} from './server/githubHttp.ts';
import {
  buildAssetLinksPayload,
  generatePermanentKeystore,
  getGitHubAndroidSigningStatus,
  inspectKeystoreBuffer,
  sanitizeAlias,
  upsertGitHubActionsSecrets,
} from './server/androidSigning.ts';
import {
  claimDistributionPasscode,
  getDistributionAuthStatus,
  issueDistributionBearerToken,
  verifyDistributionBearerToken,
  verifyDistributionPasscode,
} from './server/distributionAuth.ts';
import {
  getAssetLinksForServer,
  getPublicDistributionSummary,
  readPublicDistributionConfig,
  resolveLocalApkFile,
  savePublicDistributionConfig,
} from './server/distributionStore.ts';
import {
  buildSanitizedDevHealthReport,
  isDevHealthAllowed,
} from './server/devDiagnostics.ts';

const ANDROID_PACKAGE_ID = 'id.sch.guruadminpro.app';

const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_SCOPE = 'read:user repo workflow';
const BACKUP_FILE_PATH = 'backups/guru-admin-pro-backup.json';

const VALID_SLUG_REGEX = /^[a-zA-Z0-9._-]{1,100}$/;
const VALID_BRANCH_REGEX = /^[a-zA-Z0-9._/-]{1,120}$/;

function isSafeSlug(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    VALID_SLUG_REGEX.test(value) &&
    value !== '.' &&
    value !== '..'
  );
}

function isSafeBranch(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    VALID_BRANCH_REGEX.test(value) &&
    !value.includes('..')
  );
}

function githubHeaders(token: string) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Guru-Admin-Pro-App',
  };
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '12mb' }));
app.use(cookieParser());

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

function resolveRequestOrigin(req: express.Request): string | undefined {
  const protoRaw = req.headers['x-forwarded-proto'];
  const hostRaw = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = typeof protoRaw === 'string' ? protoRaw.split(',')[0]?.trim() : req.protocol;
  const host = typeof hostRaw === 'string' ? hostRaw.split(',')[0]?.trim() : '';
  if (!host) return undefined;
  const scheme = proto === 'https' || proto === 'http' ? proto : 'https';
  return `${scheme}://${host}`;
}

// 1. Return GitHub OAuth authorization URL and set browser-bound state nonce cookie
app.get('/api/auth/url', (req, res) => {
  const clientId = process.env['GITHUB_CLIENT_ID'];
  if (!clientId) {
    res.status(500).json({
      error: 'GITHUB_CLIENT_ID belum dikonfigurasi di Settings > Secrets.',
    });
    return;
  }

  const { state, nonce } = createOAuthState();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const redirectUri = getRedirectUri('/auth/callback', resolveRequestOrigin(req));
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: GITHUB_SCOPE,
    state,
  });
  res.json({ url: `${GITHUB_AUTHORIZE_URL}?${params.toString()}` });
});

// 2. Callback handler - register BOTH with and without trailing slash
app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  if (error || !code || !consumeOAuthState(state, stateNonce)) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, error || 'Invalid OAuth state'));
    return;
  }

  try {
    const tokenResp = await fetch(GITHUB_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: process.env['GITHUB_CLIENT_ID'] || '',
        client_secret: process.env['GITHUB_CLIENT_SECRET'] || '',
        code,
        redirect_uri: getRedirectUri('/auth/callback', resolveRequestOrigin(req)),
      }),
    });

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(
        tokenData.error_description || tokenData.error || 'Token exchange failed',
      );
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveSessionToken(sessionId, tokenData.access_token);
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('GitHub OAuth callback error:', err);
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'Penukaran token GitHub gagal'));
  }
});

// 3. Check GitHub connection status and return authenticated GitHub user profile
app.get('/api/auth/status', async (req, res) => {
  const configured = Boolean(
    process.env['GITHUB_CLIENT_ID'] && process.env['GITHUB_CLIENT_SECRET'],
  );
  const reqOrigin = resolveRequestOrigin(req);
  const homepageUrl = getAppUrl(reqOrigin);
  const callbackUrl = getRedirectUri('/auth/callback', reqOrigin);
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.json({ connected: false, configured, user: null, homepageUrl, callbackUrl });
    return;
  }

  try {
    const userResp = await fetch(`${GITHUB_API_BASE}/user`, {
      headers: githubHeaders(token),
    });
    if (!userResp.ok) {
      deleteSessionToken(sid);
      res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
      res.json({ connected: false, configured, user: null, homepageUrl, callbackUrl });
      return;
    }
    const profile = (await userResp.json()) as {
      login: string;
      name: string | null;
      avatar_url: string;
      html_url: string;
    };
    res.json({
      connected: true,
      configured,
      homepageUrl,
      callbackUrl,
      user: {
        login: profile.login,
        name: profile.name || profile.login,
        avatarUrl: profile.avatar_url,
        htmlUrl: profile.html_url,
      },
    });
  } catch {
    res.json({ connected: true, configured, user: null, homepageUrl, callbackUrl });
  }
});

// 4. Logout from GitHub OAuth session (CSRF protected via exact Origin check)
app.post('/api/auth/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteSessionToken(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});

// 5. List authenticated user's GitHub repositories
app.get('/api/github/repos', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.status(401).json({ error: 'Belum terhubung ke GitHub.' });
    return;
  }

  try {
    const ghResp = await fetchGitHubWithRetry(
      `${GITHUB_API_BASE}/user/repos?sort=updated&per_page=30&affiliation=owner,collaborator`,
      { headers: githubHeaders(token) },
    );
    if (!ghResp.ok) {
      const err = await readGitHubError(
        ghResp,
        'Gagal mengambil daftar repositori GitHub.',
      );
      res.status(err.status).json({ error: err.message });
      return;
    }
    const repos = (await ghResp.json()) as Array<{
      id: number;
      name: string;
      full_name: string;
      private: boolean;
      default_branch: string;
      html_url: string;
      updated_at: string;
      owner: { login: string };
    }>;
    res.json({
      repos: repos.map((r) => ({
        id: r.id,
        name: r.name,
        owner: r.owner.login,
        fullName: r.full_name,
        isPrivate: r.private,
        defaultBranch: r.default_branch,
        htmlUrl: r.html_url,
        updatedAt: r.updated_at,
      })),
    });
  } catch {
    res.status(500).json({ error: 'Kesalahan jaringan saat menghubungi GitHub API.' });
  }
});

// 6. Create a new repository on the user's GitHub account
app.post('/api/github/repos', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.status(401).json({ error: 'Belum terhubung ke GitHub.' });
    return;
  }

  const { name, isPrivate, description } = (req.body || {}) as {
    name?: unknown;
    isPrivate?: unknown;
    description?: unknown;
  };
  if (!isSafeSlug(name)) {
    res.status(400).json({
      error: 'Nama repositori hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung.',
    });
    return;
  }

  try {
    const ghResp = await fetchGitHubWithRetry(`${GITHUB_API_BASE}/user/repos`, {
      method: 'POST',
      headers: {
        ...githubHeaders(token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name,
        private: isPrivate !== false,
        description:
          typeof description === 'string' && description.trim()
            ? description.trim().slice(0, 200)
            : 'Backup & sinkronisasi data GURU ADMIN PRO',
        auto_init: true,
      }),
    });
    if (!ghResp.ok) {
      const err = await readGitHubError(
        ghResp,
        'Gagal membuat repositori GitHub.',
      );
      res.status(err.status).json({ error: err.message });
      return;
    }
    const data = (await ghResp.json()) as {
      id?: number;
      name?: string;
      full_name?: string;
      private?: boolean;
      default_branch?: string;
      html_url?: string;
      updated_at?: string;
      owner?: { login: string };
      message?: string;
    };
    if (!data.id || !data.owner) {
      res.status(502).json({
        error: data.message || 'Gagal membuat repositori GitHub.',
      });
      return;
    }
    res.json({
      repo: {
        id: data.id,
        name: data.name,
        owner: data.owner.login,
        fullName: data.full_name,
        isPrivate: Boolean(data.private),
        defaultBranch: data.default_branch || 'main',
        htmlUrl: data.html_url,
        updatedAt: data.updated_at || new Date().toISOString(),
      },
    });
  } catch {
    res.status(500).json({ error: 'Kesalahan saat membuat repositori di GitHub.' });
  }
});

// 7. Backup AppDatabase JSON snapshot to a selected GitHub repository
app.post('/api/github/backup', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.status(401).json({ error: 'Belum terhubung ke GitHub.' });
    return;
  }

  const { owner, repo, branch, snapshot } = (req.body || {}) as {
    owner?: unknown;
    repo?: unknown;
    branch?: unknown;
    snapshot?: unknown;
  };
  if (!isSafeSlug(owner) || !isSafeSlug(repo)) {
    res.status(400).json({ error: 'Parameter owner atau repo tidak valid.' });
    return;
  }
  if (branch !== undefined && !isSafeBranch(branch)) {
    res.status(400).json({ error: 'Nama branch tidak valid.' });
    return;
  }
  if (!snapshot || typeof snapshot !== 'object') {
    res.status(400).json({ error: 'Data backup tidak valid.' });
    return;
  }

  const contentsUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${BACKUP_FILE_PATH}`;
  const targetBranch = isSafeBranch(branch) ? branch : undefined;

  try {
    let existingSha: string | undefined;
    const checkUrl = targetBranch
      ? `${contentsUrl}?ref=${encodeURIComponent(targetBranch)}`
      : contentsUrl;
    const existingResp = await fetchGitHubWithRetry(checkUrl, {
      headers: githubHeaders(token),
    });
    if (existingResp.ok) {
      const existingData = (await existingResp.json()) as { sha?: string };
      existingSha = existingData.sha;
    }

    const contentBase64 = Buffer.from(
      JSON.stringify(snapshot, null, 2),
      'utf8',
    ).toString('base64');

    const putBody: Record<string, unknown> = {
      message: `Backup GURU ADMIN PRO (${new Date().toISOString()})`,
      content: contentBase64,
    };
    if (existingSha) putBody['sha'] = existingSha;
    if (targetBranch) putBody['branch'] = targetBranch;

    const putResp = await fetchGitHubWithRetry(contentsUrl, {
      method: 'PUT',
      headers: {
        ...githubHeaders(token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(putBody),
    });

    if (!putResp.ok) {
      const err = await readGitHubError(
        putResp,
        'Gagal mengunggah backup ke repositori GitHub.',
      );
      res.status(err.status).json({ error: err.message });
      return;
    }

    const putData = (await putResp.json()) as {
      commit?: { html_url?: string; sha?: string };
      content?: { html_url?: string };
      message?: string;
    };

    res.json({
      ok: true,
      commitUrl: putData.commit?.html_url || putData.content?.html_url || null,
      commitSha: putData.commit?.sha || null,
      filePath: BACKUP_FILE_PATH,
    });
  } catch {
    res.status(500).json({ error: 'Kesalahan jaringan saat backup ke GitHub.' });
  }
});

// 8. Restore AppDatabase JSON snapshot from a selected GitHub repository
app.get('/api/github/backup', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.status(401).json({ error: 'Belum terhubung ke GitHub.' });
    return;
  }

  const owner = req.query['owner'];
  const repo = req.query['repo'];
  const branch = req.query['branch'];

  if (!isSafeSlug(owner) || !isSafeSlug(repo)) {
    res.status(400).json({ error: 'Parameter owner atau repo tidak valid.' });
    return;
  }
  if (branch !== undefined && !isSafeBranch(branch)) {
    res.status(400).json({ error: 'Nama branch tidak valid.' });
    return;
  }

  const baseUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${BACKUP_FILE_PATH}`;
  const fetchUrl = isSafeBranch(branch)
    ? `${baseUrl}?ref=${encodeURIComponent(branch)}`
    : baseUrl;

  try {
    const ghResp = await fetchGitHubWithRetry(fetchUrl, {
      headers: githubHeaders(token),
    });
    if (ghResp.status === 404) {
      res.status(404).json({
        error: `File ${BACKUP_FILE_PATH} belum ditemukan di repositori ${owner}/${repo}.`,
      });
      return;
    }
    if (!ghResp.ok) {
      const err = await readGitHubError(
        ghResp,
        'Gagal mengambil backup dari GitHub.',
      );
      res.status(err.status).json({ error: err.message });
      return;
    }
    const fileData = (await ghResp.json()) as { content?: string; encoding?: string };
    if (!fileData.content || fileData.encoding !== 'base64') {
      res.status(422).json({ error: 'Format file backup GitHub tidak valid.' });
      return;
    }
    const decodedJson = Buffer.from(fileData.content, 'base64').toString('utf8');
    res.json({ jsonText: decodedJson });
  } catch {
    res.status(500).json({ error: 'Kesalahan jaringan saat mengambil backup dari GitHub.' });
  }
});

// 9. Inspect native build workflow runs and latest direct APK release on a connected repository
app.get('/api/github/workflows', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.status(401).json({ error: 'Belum terhubung ke GitHub.' });
    return;
  }
  const owner = req.query['owner'];
  const repo = req.query['repo'];
  if (!isSafeSlug(owner) || !isSafeSlug(repo)) {
    res.status(400).json({ error: 'Parameter owner atau repo tidak valid.' });
    return;
  }

  try {
    const runsUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/build-native-apps.yml/runs?per_page=5`;
    const releaseUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/tags/latest-android-apk`;

    const ghResp = await fetchGitHubWithRetry(runsUrl, {
      headers: githubHeaders(token),
    });
    if (ghResp.status === 429 || ghResp.status === 403) {
      const err = await readGitHubError(
        ghResp,
        'Gagal memeriksa workflow GitHub Actions.',
      );
      if (err.isRateLimit) {
        res.status(429).json({ error: err.message, available: false, runs: [], latestRelease: null });
        return;
      }
    }
    const releaseResp = await fetchGitHubWithRetry(releaseUrl, {
      headers: githubHeaders(token),
    }).catch(() => null);

    let latestRelease: {
      tagName: string;
      htmlUrl: string;
      apkName: string;
      apkUrl: string;
      assetId: number;
      sizeInBytes: number;
      updatedAt: string;
      sha256Fingerprint: string | null;
      signingMode: string | null;
      adiStatus: string | null;
    } | null = null;

    if (releaseResp && releaseResp.ok) {
      const relData = (await releaseResp.json()) as {
        tag_name?: string;
        html_url?: string;
        body?: string;
        published_at?: string;
        assets?: Array<{
          id: number;
          name: string;
          size: number;
          browser_download_url: string;
          updated_at?: string;
        }>;
      };
      const apkAssets = (relData.assets || []).filter((a) =>
        a.name.toLowerCase().endsWith('.apk'),
      );
      const apkAsset =
        apkAssets.find((a) => a.name === 'GURU-ADMIN-PRO.apk') ||
        apkAssets.find((a) => !a.name.toLowerCase().includes('-dev.apk')) ||
        apkAssets[0];
      if (apkAsset && relData.html_url) {
        const bodyText = relData.body || '';
        const shaMatch = bodyText.match(/SHA-256 Fingerprint:\*?\*?\s*`([^`]+)`/i);
        const modeMatch = bodyText.match(/Mode Signing:\*?\*?\s*([^\n\r]+)/i);
        const adiMatch = bodyText.match(/ADI Ownership Asset:\*?\*?\s*([^\n\r]+)/i);
        latestRelease = {
          tagName: relData.tag_name || 'latest-android-apk',
          htmlUrl: relData.html_url,
          apkName: apkAsset.name,
          apkUrl: apkAsset.browser_download_url,
          assetId: apkAsset.id,
          sizeInBytes: apkAsset.size,
          updatedAt: apkAsset.updated_at || relData.published_at || '',
          sha256Fingerprint: shaMatch?.[1]?.trim() || null,
          signingMode: modeMatch?.[1]?.trim() || null,
          adiStatus: adiMatch?.[1]?.trim() || null,
        };
      }
    }

    if (ghResp.status === 404 || !ghResp.ok) {
      res.json({ available: false, runs: [], latestRelease });
      return;
    }

    const data = (await ghResp.json()) as {
      workflow_runs?: Array<{
        id: number;
        status: string;
        conclusion: string | null;
        html_url: string;
        created_at: string;
      }>;
    };
    const rawRuns = data.workflow_runs || [];
    const latestCompleted = rawRuns.find((r) => r.status === 'completed');
    let latestArtifacts: Array<{ id: number; name: string; sizeInBytes: number }> = [];

    if (latestCompleted) {
      const artResp = await fetch(
        `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${latestCompleted.id}/artifacts`,
        { headers: githubHeaders(token) },
      );
      if (artResp.ok) {
        const artData = (await artResp.json()) as {
          artifacts?: Array<{ id: number; name: string; size_in_bytes: number; expired: boolean }>;
        };
        latestArtifacts = (artData.artifacts || [])
          .filter((a) => !a.expired)
          .map((a) => ({ id: a.id, name: a.name, sizeInBytes: a.size_in_bytes }));
      }
    }

    res.json({
      available: true,
      runs: rawRuns.map((r) => ({
        id: r.id,
        status: r.status,
        conclusion: r.conclusion,
        htmlUrl: r.html_url,
        createdAt: r.created_at,
        artifacts: latestCompleted && r.id === latestCompleted.id ? latestArtifacts : [],
      })),
      latestRelease,
    });
  } catch {
    res.json({ available: false, runs: [], latestRelease: null });
  }
});

// 9b. Stream direct .apk release asset (works for both private and public GitHub repos)
app.get('/api/github/release-apk', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.status(401).json({ error: 'Belum terhubung ke GitHub.' });
    return;
  }

  const owner = req.query['owner'];
  const repo = req.query['repo'];
  const assetIdRaw = req.query['assetId'];
  if (!isSafeSlug(owner) || !isSafeSlug(repo)) {
    res.status(400).json({ error: 'Parameter owner atau repo tidak valid.' });
    return;
  }
  if (typeof assetIdRaw !== 'string' || !/^\d{1,20}$/.test(assetIdRaw)) {
    res.status(400).json({ error: 'ID aset APK tidak valid.' });
    return;
  }

  try {
    const assetUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/assets/${assetIdRaw}`;
    const ghResp = await fetch(assetUrl, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/octet-stream',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Guru-Admin-Pro-App',
      },
      redirect: 'follow',
    });

    if (!ghResp.ok) {
      res.status(ghResp.status).json({ error: 'Gagal mengunduh file .APK dari GitHub Release.' });
      return;
    }

    const buf = Buffer.from(await ghResp.arrayBuffer());
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="GURU-ADMIN-PRO.apk"');
    res.setHeader('Content-Length', String(buf.length));
    res.send(buf);
  } catch {
    res.status(500).json({ error: 'Kesalahan jaringan saat mengunduh .APK dari GitHub.' });
  }
});

// 10. Trigger native build GitHub Action (workflow_dispatch)
app.post('/api/github/workflows/dispatch', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.status(401).json({ error: 'Belum terhubung ke GitHub.' });
    return;
  }
  const { owner, repo, ref, buildVariant, allowTemporaryKeystore } = (req.body || {}) as {
    owner?: unknown;
    repo?: unknown;
    ref?: unknown;
    buildVariant?: unknown;
    allowTemporaryKeystore?: unknown;
  };
  if (!isSafeSlug(owner) || !isSafeSlug(repo) || !isSafeBranch(ref)) {
    res.status(400).json({ error: 'Parameter repositori atau branch tidak valid.' });
    return;
  }

  const safeVariant =
    buildVariant === 'user' || buildVariant === 'dev' || buildVariant === 'both'
      ? buildVariant
      : 'both';
  const safeAllowTemp =
    typeof allowTemporaryKeystore === 'boolean' ? allowTemporaryKeystore : true;

  try {
    const dispatchUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/build-native-apps.yml/dispatches`;
    let ghResp = await fetchGitHubWithRetry(dispatchUrl, {
      method: 'POST',
      headers: {
        ...githubHeaders(token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ref,
        inputs: {
          build_variant: safeVariant,
          allow_temporary_keystore: safeAllowTemp ? 'true' : 'false',
        },
      }),
    });
    if (ghResp.status === 422) {
      ghResp = await fetchGitHubWithRetry(dispatchUrl, {
        method: 'POST',
        headers: {
          ...githubHeaders(token),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ref }),
      });
    }
    if (!ghResp.ok) {
      const err = await readGitHubError(
        ghResp,
        'Workflow build-native-apps.yml belum tersedia di repositori ini atau gagal dijalankan.',
      );
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.json({ ok: true, allowTemporaryKeystore: safeAllowTemp, buildVariant: safeVariant });
  } catch {
    res.status(500).json({ error: 'Gagal memicu GitHub Actions.' });
  }
});

// 11. Push app source code & Android APK workflow to a selected GitHub repository
app.post('/api/github/push-project', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.status(401).json({ error: 'Belum terhubung ke GitHub.' });
    return;
  }

  const { owner, repo, branch } = (req.body || {}) as {
    owner?: unknown;
    repo?: unknown;
    branch?: unknown;
  };
  if (!isSafeSlug(owner) || !isSafeSlug(repo)) {
    res.status(400).json({ error: 'Parameter owner atau repo tidak valid.' });
    return;
  }
  if (branch !== undefined && !isSafeBranch(branch)) {
    res.status(400).json({ error: 'Nama branch tidak valid.' });
    return;
  }

  try {
    const result = await pushProjectToGitHub({
      token,
      owner,
      repo,
      branch: isSafeBranch(branch) ? branch : undefined,
      workspaceRoot: process.cwd(),
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    const status = err instanceof GitHubApiError ? err.status : 500;
    const message =
      err instanceof Error
        ? err.message
        : 'Gagal mengirim kode proyek dan workflow APK ke GitHub.';
    res.status(status).json({ error: message });
  }
});

// 12. Inspect GitHub Actions Secrets status for permanent Android signing
app.get('/api/github/android-signing/status', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.status(401).json({ error: 'Belum terhubung ke GitHub.' });
    return;
  }

  const owner = req.query['owner'];
  const repo = req.query['repo'];
  if (!isSafeSlug(owner) || !isSafeSlug(repo)) {
    res.status(400).json({ error: 'Parameter owner atau repo tidak valid.' });
    return;
  }

  try {
    const status = await getGitHubAndroidSigningStatus({ token, owner, repo });
    res.json({ ok: true, packageId: ANDROID_PACKAGE_ID, status });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Gagal memeriksa status keystore di GitHub Secrets.';
    res.status(500).json({ error: message });
  }
});

// 13. Generate a permanent PKCS12 keystore, compute SHA-256, and save to GitHub Actions Secrets
app.post('/api/github/android-signing/generate', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.status(401).json({ error: 'Belum terhubung ke GitHub.' });
    return;
  }

  const { owner, repo, alias, password, schoolName, locality, state } = (req.body ||
    {}) as {
    owner?: unknown;
    repo?: unknown;
    alias?: unknown;
    password?: unknown;
    schoolName?: unknown;
    locality?: unknown;
    state?: unknown;
  };
  if (!isSafeSlug(owner) || !isSafeSlug(repo)) {
    res.status(400).json({ error: 'Parameter owner atau repo tidak valid.' });
    return;
  }

  try {
    const cleanOrg =
      typeof schoolName === 'string' && schoolName.trim()
        ? schoolName.trim().slice(0, 80)
        : 'SMAN 1 CILAMAYA';
    const generated = await generatePermanentKeystore({
      alias: typeof alias === 'string' && alias.trim() ? alias : 'guruadminpro',
      password:
        typeof password === 'string' && password.trim() ? password.trim() : undefined,
      dname: {
        commonName: 'GURU ADMIN PRO',
        organizationalUnit: cleanOrg,
        organization: cleanOrg,
        locality:
          typeof locality === 'string' && locality.trim()
            ? locality.trim().slice(0, 60)
            : 'Karawang',
        state:
          typeof state === 'string' && state.trim()
            ? state.trim().slice(0, 60)
            : 'Jawa Barat',
        country: 'ID',
      },
    });

    const savedSecrets = await upsertGitHubActionsSecrets({
      token,
      owner,
      repo,
      secrets: {
        ANDROID_KEYSTORE_BASE64: generated.keystoreBase64,
        ANDROID_KEYSTORE_PASSWORD: generated.password,
        ANDROID_KEY_ALIAS: generated.alias,
        ANDROID_KEY_PASSWORD: generated.password,
      },
    });

    res.json({
      ok: true,
      packageId: ANDROID_PACKAGE_ID,
      alias: generated.alias,
      password: generated.password,
      keystoreBase64: generated.keystoreBase64,
      sha256Fingerprint: generated.sha256Fingerprint,
      sha1Fingerprint: generated.sha1Fingerprint,
      subject: generated.subject,
      validityDays: generated.validityDays,
      savedSecrets,
    });
  } catch (err) {
    const status = err instanceof GitHubApiError ? err.status : 400;
    const message =
      err instanceof Error
        ? err.message
        : 'Gagal membuat dan menyimpan keystore permanen ke GitHub.';
    res.status(status).json({ error: message });
  }
});

// 14. Import an existing keystore file (.keystore/.p12/.jks) and save to GitHub Actions Secrets
app.post('/api/github/android-signing/upload', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.status(401).json({ error: 'Belum terhubung ke GitHub.' });
    return;
  }

  const { owner, repo, keystoreBase64, keystorePassword, keyAlias, keyPassword } =
    (req.body || {}) as {
      owner?: unknown;
      repo?: unknown;
      keystoreBase64?: unknown;
      keystorePassword?: unknown;
      keyAlias?: unknown;
      keyPassword?: unknown;
    };
  if (!isSafeSlug(owner) || !isSafeSlug(repo)) {
    res.status(400).json({ error: 'Parameter owner atau repo tidak valid.' });
    return;
  }
  if (typeof keystoreBase64 !== 'string' || !keystoreBase64.trim()) {
    res.status(400).json({ error: 'File keystore (base64) wajib diunggah.' });
    return;
  }
  if (keystoreBase64.length > 1_500_000) {
    res.status(400).json({ error: 'Ukuran file keystore melebihi batas 1 MB.' });
    return;
  }
  if (typeof keystorePassword !== 'string' || !keystorePassword) {
    res.status(400).json({ error: 'Password keystore wajib diisi.' });
    return;
  }

  try {
    const safeAlias = sanitizeAlias(
      typeof keyAlias === 'string' ? keyAlias : undefined,
    );
    const cleanBase64 = keystoreBase64.replace(/\s+/g, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    const inspected = await inspectKeystoreBuffer(buffer, keystorePassword);
    if (inspected.format === 'UNKNOWN') {
      res.status(400).json({
        error: 'Format keystore tidak dikenali. Gunakan file .keystore, .p12, atau .jks yang valid.',
      });
      return;
    }

    const effectiveKeyPass =
      typeof keyPassword === 'string' && keyPassword
        ? keyPassword
        : keystorePassword;

    const savedSecrets = await upsertGitHubActionsSecrets({
      token,
      owner,
      repo,
      secrets: {
        ANDROID_KEYSTORE_BASE64: cleanBase64,
        ANDROID_KEYSTORE_PASSWORD: keystorePassword,
        ANDROID_KEY_ALIAS: safeAlias,
        ANDROID_KEY_PASSWORD: effectiveKeyPass,
      },
    });

    res.json({
      ok: true,
      packageId: ANDROID_PACKAGE_ID,
      format: inspected.format,
      sha256Fingerprint: inspected.sha256Fingerprint,
      sha1Fingerprint: inspected.sha1Fingerprint,
      subject: inspected.subject,
      alias: safeAlias,
      savedSecrets,
    });
  } catch (err) {
    const status = err instanceof GitHubApiError ? err.status : 400;
    const message =
      err instanceof Error
        ? err.message
        : 'Gagal memverifikasi atau menyimpan keystore ke GitHub.';
    res.status(status).json({ error: message });
  }
});

// 15. Save Android Developer Console ownership snippet (adi-registration.properties) to GitHub Secrets
app.post('/api/github/android-signing/adi', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.status(401).json({ error: 'Belum terhubung ke GitHub.' });
    return;
  }

  const { owner, repo, content } = (req.body || {}) as {
    owner?: unknown;
    repo?: unknown;
    content?: unknown;
  };
  if (!isSafeSlug(owner) || !isSafeSlug(repo)) {
    res.status(400).json({ error: 'Parameter owner atau repo tidak valid.' });
    return;
  }
  if (
    typeof content !== 'string' ||
    !content.trim() ||
    content.length > 8192 ||
    content.includes('\0')
  ) {
    res.status(400).json({
      error: 'Isi adi-registration.properties tidak valid atau kosong.',
    });
    return;
  }

  try {
    await upsertGitHubActionsSecrets({
      token,
      owner,
      repo,
      secrets: {
        ADI_REGISTRATION_PROPERTIES: content.trim(),
      },
    });
    res.json({ ok: true });
  } catch (err) {
    const status = err instanceof GitHubApiError ? err.status : 500;
    const message =
      err instanceof Error
        ? err.message
        : 'Gagal menyimpan adi-registration.properties ke GitHub Secrets.';
    res.status(status).json({ error: message });
  }
});

// 16. Backend-enforced developer diagnostics endpoint (strictly blocked on user/production flavor)
app.get('/api/dev/health', (req, res) => {
  const headerFlavor =
    typeof req.headers['x-app-flavor'] === 'string'
      ? req.headers['x-app-flavor']
      : undefined;
  if (
    !isDevHealthAllowed({
      serverFlavorEnv: process.env['APP_FLAVOR'],
      appFlavorHeader: headerFlavor,
    })
  ) {
    res.status(403).json({
      error: 'Akses diagnostik developer ditolak oleh kebijakan keamanan backend.',
    });
    return;
  }

  res.json(buildSanitizedDevHealthReport(process.env));
});

// 17. Android Digital Asset Links & ADI registration for verified domain & APK ownership
app.get('/.well-known/assetlinks.json', async (_req, res) => {
  try {
    const payload = await getAssetLinksForServer(process.cwd());
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json(payload);
  } catch {
    res.status(500).json([]);
  }
});

app.get('/.well-known/adi-registration.properties', async (_req, res) => {
  try {
    const config = await readPublicDistributionConfig(process.cwd());
    if (!config.adiRegistrationProperties) {
      res
        .status(404)
        .type('text/plain; charset=utf-8')
        .send(
          '# Token adi-registration.properties dari Google Play / Android Developer Console belum dipublikasikan oleh Admin.\n',
        );
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=300');
    res
      .type('text/plain; charset=utf-8')
      .send(`${config.adiRegistrationProperties}\n`);
  } catch {
    res
      .status(500)
      .type('text/plain; charset=utf-8')
      .send('# Gagal memuat adi-registration.properties.\n');
  }
});

// 18. Public mobile app distribution metadata (non-secret certificate info + APK link)
app.get('/api/public/distribution', async (_req, res) => {
  try {
    const summary = await getPublicDistributionSummary(process.cwd());
    res.setHeader('Cache-Control', 'no-store');
    res.json(summary);
  } catch {
    res.status(500).json({ error: 'Gagal memuat informasi distribusi aplikasi.' });
  }
});

// 19. Public X.509 developer certificate (.pem) download for verification
app.get('/api/public/certificate.pem', async (_req, res) => {
  try {
    const config = await readPublicDistributionConfig(process.cwd());
    if (!config.certificatePem) {
      res.status(404).json({
        error: 'Sertifikat publik developer belum dipublikasikan oleh Admin.',
      });
      return;
    }
    res.setHeader('Content-Type', 'application/x-pem-file; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="guru-admin-pro-developer-cert.pem"',
    );
    res.send(`${config.certificatePem}\n`);
  } catch {
    res.status(500).json({ error: 'Gagal mengambil sertifikat publik.' });
  }
});

// 20. Public APK download endpoint for all mobile phone users
app.get('/downloads/GURU-ADMIN-PRO.apk', async (_req, res) => {
  try {
    const localApkPath = await resolveLocalApkFile(process.cwd());
    if (localApkPath) {
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="GURU-ADMIN-PRO.apk"',
      );
      res.sendFile(localApkPath);
      return;
    }

    const config = await readPublicDistributionConfig(process.cwd());
    if (config.apkDownloadUrl) {
      res.redirect(302, config.apkDownloadUrl);
      return;
    }

    res.status(404).json({
      error:
        'File installer GURU-ADMIN-PRO.apk belum tersedia di server. Silakan pasang via tombol Install App (PWA) atau minta Admin menautkan URL APK resmi.',
    });
  } catch {
    res.status(500).json({ error: 'Gagal memproses unduhan APK Android.' });
  }
});

// 21. Stateless standalone Android developer certificate generator (PKCS12 + PEM + assetlinks)
app.post('/api/android/certificate/generate', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, resolveRequestOrigin(req))) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }

  const { alias, password, validityDays, schoolName, locality, state } =
    (req.body || {}) as {
      alias?: unknown;
      password?: unknown;
      validityDays?: unknown;
      schoolName?: unknown;
      locality?: unknown;
      state?: unknown;
    };

  try {
    const cleanOrg =
      typeof schoolName === 'string' && schoolName.trim()
        ? schoolName.trim().slice(0, 80)
        : 'SMAN 1 CILAMAYA';
    const parsedDays =
      typeof validityDays === 'number'
        ? validityDays
        : typeof validityDays === 'string'
          ? Number(validityDays)
          : undefined;

    const generated = await generatePermanentKeystore({
      alias: typeof alias === 'string' && alias.trim() ? alias : 'guruadminpro',
      password:
        typeof password === 'string' && password.trim()
          ? password.trim()
          : undefined,
      validityDays: Number.isFinite(parsedDays) ? parsedDays : 10000,
      dname: {
        commonName: 'GURU ADMIN PRO',
        organizationalUnit: cleanOrg,
        organization: cleanOrg,
        locality:
          typeof locality === 'string' && locality.trim()
            ? locality.trim().slice(0, 60)
            : 'Karawang',
        state:
          typeof state === 'string' && state.trim()
            ? state.trim().slice(0, 60)
            : 'Jawa Barat',
        country: 'ID',
      },
    });

    res.json({
      ok: true,
      packageId: ANDROID_PACKAGE_ID,
      format: generated.format,
      alias: generated.alias,
      password: generated.password,
      keystoreBase64: generated.keystoreBase64,
      certificatePem: generated.certificatePem,
      sha256Fingerprint: generated.sha256Fingerprint,
      sha1Fingerprint: generated.sha1Fingerprint,
      subject: generated.subject,
      validityDays: generated.validityDays,
      assetLinksJson: buildAssetLinksPayload(ANDROID_PACKAGE_ID, [
        generated.sha256Fingerprint,
      ]),
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Gagal membuat sertifikat developer Android.';
    res.status(400).json({ error: message });
  }
});

// 22. Stateless standalone keystore/certificate inspector
app.post('/api/android/certificate/inspect', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, resolveRequestOrigin(req))) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }

  const { keystoreBase64, password, alias } = (req.body || {}) as {
    keystoreBase64?: unknown;
    password?: unknown;
    alias?: unknown;
  };

  if (typeof keystoreBase64 !== 'string' || !keystoreBase64.trim()) {
    res.status(400).json({ error: 'File sertifikat/keystore wajib dipilih.' });
    return;
  }
  if (keystoreBase64.length > 1_500_000) {
    res.status(400).json({ error: 'Ukuran file keystore maksimal 1 MB.' });
    return;
  }
  if (typeof password !== 'string' || !password) {
    res.status(400).json({ error: 'Password keystore wajib diisi.' });
    return;
  }

  try {
    const safeAlias = sanitizeAlias(typeof alias === 'string' ? alias : undefined);
    const cleanBase64 = keystoreBase64.replace(/\s+/g, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    const inspected = await inspectKeystoreBuffer(buffer, password);
    if (inspected.format === 'UNKNOWN') {
      res.status(400).json({
        error:
          'Format keystore tidak dikenali. Gunakan file PKCS12 (.p12 / .keystore) yang valid.',
      });
      return;
    }
    if (inspected.format === 'JKS') {
      res.status(400).json({
        error:
          'Format JKS terdeteksi. Ekspor atau konversi ke PKCS12 (.p12 / .keystore) terlebih dahulu atau buat sertifikat baru di bawah.',
      });
      return;
    }

    res.json({
      ok: true,
      packageId: ANDROID_PACKAGE_ID,
      format: inspected.format,
      alias: safeAlias,
      certificatePem: inspected.certificatePem,
      sha256Fingerprint: inspected.sha256Fingerprint,
      sha1Fingerprint: inspected.sha1Fingerprint,
      subject: inspected.subject,
      assetLinksJson: inspected.sha256Fingerprint
        ? buildAssetLinksPayload(ANDROID_PACKAGE_ID, [
            inspected.sha256Fingerprint,
          ])
        : [],
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Gagal memeriksa file sertifikat/keystore.';
    res.status(400).json({ error: message });
  }
});

// 23. Admin status / one-time claim / login for publishing public APK distribution metadata
app.get('/api/android/admin/status', async (req, res) => {
  try {
    const status = await getDistributionAuthStatus(process.cwd());
    const authenticated = verifyDistributionBearerToken(
      req.headers.authorization,
    );
    res.json({ ...status, authenticated });
  } catch {
    res.status(500).json({ error: 'Gagal memeriksa status kunci publikasi.' });
  }
});

app.post('/api/android/admin/claim', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, resolveRequestOrigin(req))) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const { passcode } = (req.body || {}) as { passcode?: unknown };
  try {
    await claimDistributionPasscode(passcode, process.cwd());
    const token = issueDistributionBearerToken();
    res.json({ ok: true, token });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Gagal menetapkan kunci publikasi admin.';
    res.status(400).json({ error: message });
  }
});

app.post('/api/android/admin/login', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, resolveRequestOrigin(req))) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const { passcode } = (req.body || {}) as { passcode?: unknown };
  try {
    const valid = await verifyDistributionPasscode(passcode, process.cwd());
    if (!valid) {
      res.status(401).json({ error: 'Kunci publikasi admin salah.' });
      return;
    }
    const token = issueDistributionBearerToken();
    res.json({ ok: true, token });
  } catch {
    res.status(500).json({ error: 'Gagal memverifikasi kunci publikasi admin.' });
  }
});

// 24. Authenticated mutation to publish public certificate info & APK URL to the server
app.post('/api/android/distribution', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, resolveRequestOrigin(req))) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  if (!verifyDistributionBearerToken(req.headers.authorization)) {
    res.status(401).json({
      error:
        'Sesi kunci publikasi admin tidak valid atau sudah berakhir. Buka kunci terlebih dahulu.',
    });
    return;
  }

  const body = (req.body || {}) as {
    versionName?: unknown;
    sha256Fingerprint?: unknown;
    sha1Fingerprint?: unknown;
    subject?: unknown;
    alias?: unknown;
    certificatePem?: unknown;
    apkDownloadUrl?: unknown;
    adiRegistrationProperties?: unknown;
    releaseNotes?: unknown;
  };

  try {
    await savePublicDistributionConfig(body, process.cwd());
    const summary = await getPublicDistributionSummary(process.cwd());
    res.json({ ok: true, distribution: summary });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Gagal menyimpan konfigurasi distribusi publik.';
    res.status(400).json({ error: message });
  }
});

// Ensure any unmatched /api/* path always responds with JSON (never empty HTML 404)
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
});

app.use(
  (
    err: unknown,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (
      req.path.startsWith('/api/') ||
      req.path.startsWith('/downloads/') ||
      req.path.startsWith('/.well-known/')
    ) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Terjadi kesalahan pada server.';
      res.status(500).json({ error: message });
      return;
    }
    next(err);
  },
);

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  const httpServer = http.createServer(app);
  if (process.env['NODE_ENV'] !== 'production') {
    const disableHmr = process.env['DISABLE_HMR'] === 'true';
    if (disableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    dispose() {},
    decline() {},
    invalidate() {},
    prune() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : undefined,
        watch: disableHmr ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
