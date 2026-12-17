import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  fetchGitHubWithRetry,
  readGitHubError,
  sleep,
} from './githubHttp.ts';

const GITHUB_API_BASE = 'https://api.github.com';
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_INLINE_TEXT_FILE_BYTES = 150 * 1024;
const MAX_TREE_BATCH_BYTES = 450 * 1024;
const MAX_TREE_BATCH_ENTRIES = 120;
const SERIAL_MUTATION_DELAY_MS = 180;

const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  'dev-dist',
  '.git',
  '.aistudio',
  'android',
  'ios',
  'build',
  'release',
  'coverage',
  '.playwright-cli',
]);

const EXCLUDED_FILES = new Set([
  '.DS_Store',
  'Thumbs.db',
  'package-lock.json',
  'bun.lock',
  '.admin-auth.json',
]);

export interface CollectedProjectFile {
  path: string;
  contentBase64: string;
  size: number;
}

type GitTreeEntry =
  | {
      path: string;
      mode: '100644';
      type: 'blob';
      sha: string;
    }
  | {
      path: string;
      mode: '100644';
      type: 'blob';
      content: string;
    };

export function computeGitBlobSha(
  buffer: Buffer,
  algorithm: 'sha1' | 'sha256' = 'sha1',
): string {
  const header = Buffer.from(`blob ${buffer.length}\0`, 'utf8');
  return crypto
    .createHash(algorithm)
    .update(header)
    .update(buffer)
    .digest('hex');
}

function tryDecodeStrictUtf8(buffer: Buffer, base64: string): string | null {
  if (buffer.length > MAX_INLINE_TEXT_FILE_BYTES) return null;
  const text = buffer.toString('utf8');
  if (Buffer.from(text, 'utf8').toString('base64') !== base64) {
    return null;
  }
  return text;
}

export function shouldExcludeEntry(
  relPosixPath: string,
  isDirectory: boolean,
): boolean {
  const normalized = relPosixPath.replace(/^\/+/, '');
  if (!normalized) return true;
  const segments = normalized.split('/');
  const baseName = segments[segments.length - 1] || '';

  if (isDirectory) {
    return EXCLUDED_DIRS.has(baseName);
  }

  for (let i = 0; i < segments.length - 1; i += 1) {
    if (EXCLUDED_DIRS.has(segments[i] || '')) return true;
  }

  if (EXCLUDED_FILES.has(baseName)) return true;
  if (
    baseName.endsWith('.log') ||
    baseName.endsWith('.keystore') ||
    baseName.endsWith('.jks') ||
    baseName.endsWith('.p12') ||
    baseName.endsWith('.pem')
  ) {
    return true;
  }
  if (
    (baseName === '.env' || baseName.startsWith('.env.')) &&
    baseName !== '.env.example'
  ) {
    return true;
  }

  return false;
}

export async function collectProjectFiles(
  workspaceRoot: string,
): Promise<CollectedProjectFile[]> {
  const resolvedRoot = path.resolve(workspaceRoot);
  const rootPrefix = resolvedRoot.endsWith(path.sep)
    ? resolvedRoot
    : `${resolvedRoot}${path.sep}`;
  const collected: CollectedProjectFile[] = [];

  async function walk(currentDir: string, relDirPosix: string): Promise<void> {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;

      const relPosix = relDirPosix ? `${relDirPosix}/${entry.name}` : entry.name;
      const isDir = entry.isDirectory();

      if (shouldExcludeEntry(relPosix, isDir)) continue;

      const fullPath = path.resolve(currentDir, entry.name);
      if (!fullPath.startsWith(rootPrefix)) continue;

      if (isDir) {
        await walk(fullPath, relPosix);
      } else if (entry.isFile()) {
        const stat = await fs.stat(fullPath);
        if (stat.size > MAX_FILE_BYTES) continue;
        const buffer = await fs.readFile(fullPath);
        collected.push({
          path: relPosix,
          contentBase64: buffer.toString('base64'),
          size: stat.size,
        });
      }
    }
  }

  await walk(resolvedRoot, '');
  collected.sort((a, b) => a.path.localeCompare(b.path));
  return collected;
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

function splitTreeEntriesIntoBatches(entries: GitTreeEntry[]): GitTreeEntry[][] {
  const batches: GitTreeEntry[][] = [];
  let current: GitTreeEntry[] = [];
  let currentBytes = 0;

  for (const entry of entries) {
    const entryBytes =
      'content' in entry ? Buffer.byteLength(entry.content, 'utf8') : 128;
    if (
      current.length > 0 &&
      (current.length >= MAX_TREE_BATCH_ENTRIES ||
        currentBytes + entryBytes > MAX_TREE_BATCH_BYTES)
    ) {
      batches.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(entry);
    currentBytes += entryBytes;
  }

  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

export interface PushProjectOptions {
  token: string;
  owner: string;
  repo: string;
  branch?: string;
  workspaceRoot: string;
  commitMessage?: string;
  fetchFn?: typeof fetch;
  mutationDelayMs?: number;
}

export interface PushProjectResult {
  branch: string;
  commitSha: string;
  commitUrl: string;
  fileCount: number;
  workflowPath: string;
}

export async function pushProjectToGitHub(
  options: PushProjectOptions,
): Promise<PushProjectResult> {
  const {
    token,
    owner,
    repo,
    workspaceRoot,
    commitMessage = `chore: sync GURU ADMIN PRO source & Android APK workflow (${new Date().toISOString()})`,
    fetchFn = globalThis.fetch,
    mutationDelayMs = options.fetchFn ? 0 : SERIAL_MUTATION_DELAY_MS,
  } = options;

  const headers = githubApiHeaders(token);
  const repoBaseUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const ghFetch = (url: string, init?: RequestInit) =>
    fetchGitHubWithRetry(url, init, {
      fetchFn,
      sleepFn: options.fetchFn ? async () => {} : sleep,
    });

  const repoResp = await ghFetch(repoBaseUrl, { headers });
  if (!repoResp.ok) {
    throw await readGitHubError(repoResp, 'Gagal mengakses repositori GitHub.');
  }
  const repoInfo = (await repoResp.json()) as {
    default_branch?: string;
    html_url?: string;
  };
  const targetBranch = options.branch || repoInfo.default_branch || 'main';
  const encodedBranch = targetBranch
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');

  const files = await collectProjectFiles(workspaceRoot);
  if (files.length === 0) {
    throw new Error('Tidak ada file proyek yang dapat dikirim ke GitHub.');
  }

  let refResp = await ghFetch(
    `${repoBaseUrl}/git/ref/heads/${encodedBranch}`,
    { headers },
  );

  // Empty repositories return 404 or 409 on Git Data endpoints until seeded with an initial commit
  if (refResp.status === 404 || refResp.status === 409) {
    const seedResp = await ghFetch(`${repoBaseUrl}/contents/README.md`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: 'chore: initialize repository for GURU ADMIN PRO',
        content: Buffer.from(
          '# GURU ADMIN PRO\n\nSistem Administrasi Guru SMA & Build Android APK.\n',
          'utf8',
        ).toString('base64'),
        branch: targetBranch,
      }),
    });
    if (!seedResp.ok) {
      throw await readGitHubError(
        seedResp,
        'Gagal menginisialisasi branch awal di repositori GitHub.',
      );
    }
    refResp = await ghFetch(
      `${repoBaseUrl}/git/ref/heads/${encodedBranch}`,
      { headers },
    );
  }

  if (!refResp.ok) {
    throw await readGitHubError(
      refResp,
      `Branch ${targetBranch} tidak ditemukan di repositori.`,
    );
  }

  const refData = (await refResp.json()) as { object?: { sha?: string } };
  const headCommitSha = refData.object?.sha;
  if (!headCommitSha) {
    throw new Error('SHA commit terakhir repositori tidak tersedia.');
  }

  const headCommitResp = await ghFetch(
    `${repoBaseUrl}/git/commits/${encodeURIComponent(headCommitSha)}`,
    { headers },
  );
  if (!headCommitResp.ok) {
    throw await readGitHubError(
      headCommitResp,
      'Gagal membaca commit terakhir dari GitHub.',
    );
  }
  const headCommitData = (await headCommitResp.json()) as { tree?: { sha?: string } };
  const baseTreeSha = headCommitData.tree?.sha;
  if (!baseTreeSha) {
    throw new Error('Base tree SHA repositori tidak ditemukan.');
  }

  // Fetch existing remote tree once so unchanged files (especially binaries) don't trigger extra POST /git/blobs
  const remoteBlobShaByPath = new Map<string, string>();
  try {
    const existingTreeResp = await ghFetch(
      `${repoBaseUrl}/git/trees/${encodeURIComponent(baseTreeSha)}?recursive=1`,
      { headers },
    );
    if (existingTreeResp.ok) {
      const existingTreeData = (await existingTreeResp.json()) as {
        tree?: Array<{ path?: string; type?: string; sha?: string }>;
      };
      for (const item of existingTreeData.tree || []) {
        if (item.type === 'blob' && item.path && item.sha) {
          remoteBlobShaByPath.set(item.path, item.sha);
        }
      }
    }
  } catch {
    // Non-fatal optimization; proceed without remote blob cache
  }

  const treeEntries: GitTreeEntry[] = [];
  let blobPostCount = 0;

  const hashAlgorithm: 'sha1' | 'sha256' =
    headCommitSha.length === 64 ? 'sha256' : 'sha1';

  // Upload sequentially with polite pacing to respect GitHub Secondary Rate Limits,
  // and embed small UTF-8 files inline in git/trees to eliminate ~85% of blob POST calls.
  for (const file of files) {
    const buffer = Buffer.from(file.contentBase64, 'base64');
    const localSha = computeGitBlobSha(buffer, hashAlgorithm);
    const existingSha = remoteBlobShaByPath.get(file.path);

    if (existingSha && existingSha === localSha) {
      treeEntries.push({
        path: file.path,
        mode: '100644',
        type: 'blob',
        sha: existingSha,
      });
      continue;
    }

    const inlineText = tryDecodeStrictUtf8(buffer, file.contentBase64);
    if (inlineText !== null) {
      treeEntries.push({
        path: file.path,
        mode: '100644',
        type: 'blob',
        content: inlineText,
      });
      continue;
    }

    if (blobPostCount > 0 && mutationDelayMs > 0) {
      await sleep(mutationDelayMs);
    }
    blobPostCount += 1;

    const blobResp = await ghFetch(`${repoBaseUrl}/git/blobs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        content: file.contentBase64,
        encoding: 'base64',
      }),
    });
    if (!blobResp.ok) {
      throw await readGitHubError(
        blobResp,
        `Gagal mengunggah file ${file.path} ke GitHub.`,
      );
    }
    const blobData = (await blobResp.json()) as { sha?: string };
    if (!blobData.sha) {
      throw new Error(`Blob SHA kosong untuk file ${file.path}.`);
    }
    treeEntries.push({
      path: file.path,
      mode: '100644',
      type: 'blob',
      sha: blobData.sha,
    });
  }

  const treeBatches = splitTreeEntriesIntoBatches(treeEntries);
  let currentTreeSha = baseTreeSha;
  for (let i = 0; i < treeBatches.length; i += 1) {
    if (i > 0 && mutationDelayMs > 0) {
      await sleep(mutationDelayMs);
    }
    const treeResp = await ghFetch(`${repoBaseUrl}/git/trees`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        base_tree: currentTreeSha,
        tree: treeBatches[i],
      }),
    });
    if (!treeResp.ok) {
      throw await readGitHubError(treeResp, 'Gagal membuat Git tree di GitHub.');
    }
    const treeData = (await treeResp.json()) as { sha?: string };
    if (!treeData.sha) {
      throw new Error('Git tree SHA tidak tersedia.');
    }
    currentTreeSha = treeData.sha;
  }

  if (mutationDelayMs > 0) {
    await sleep(mutationDelayMs);
  }
  const commitResp = await ghFetch(`${repoBaseUrl}/git/commits`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      message: commitMessage,
      tree: currentTreeSha,
      parents: [headCommitSha],
    }),
  });
  if (!commitResp.ok) {
    throw await readGitHubError(commitResp, 'Gagal membuat commit baru di GitHub.');
  }
  const commitData = (await commitResp.json()) as {
    sha?: string;
    html_url?: string;
  };
  if (!commitData.sha) {
    throw new Error('Commit SHA baru tidak tersedia.');
  }

  if (mutationDelayMs > 0) {
    await sleep(mutationDelayMs);
  }
  const updateRefResp = await ghFetch(
    `${repoBaseUrl}/git/refs/heads/${encodedBranch}`,
    {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        sha: commitData.sha,
        force: false,
      }),
    },
  );
  if (!updateRefResp.ok) {
    throw await readGitHubError(
      updateRefResp,
      'Gagal memperbarui branch utama di GitHub.',
    );
  }

  const htmlRepoUrl =
    repoInfo.html_url || `https://github.com/${owner}/${repo}`;

  return {
    branch: targetBranch,
    commitSha: commitData.sha,
    commitUrl: commitData.html_url || `${htmlRepoUrl}/commit/${commitData.sha}`,
    fileCount: treeEntries.length,
    workflowPath: '.github/workflows/build-native-apps.yml',
  };
}
