import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  collectProjectFiles,
  pushProjectToGitHub,
  shouldExcludeEntry,
} from './githubProjectSync.ts';

test('shouldExcludeEntry excludes build/secret files while keeping .github and .env.example', () => {
  assert.equal(shouldExcludeEntry('node_modules', true), true);
  assert.equal(shouldExcludeEntry('dist', true), true);
  assert.equal(shouldExcludeEntry('dev-dist', true), true);
  assert.equal(shouldExcludeEntry('.git', true), true);
  assert.equal(shouldExcludeEntry('.env', false), true);
  assert.equal(shouldExcludeEntry('.env.local', false), true);
  assert.equal(shouldExcludeEntry('package-lock.json', false), true);
  assert.equal(shouldExcludeEntry('bun.lock', false), true);
  assert.equal(shouldExcludeEntry('debug.log', false), true);

  assert.equal(shouldExcludeEntry('.github', true), false);
  assert.equal(
    shouldExcludeEntry('.github/workflows/build-native-apps.yml', false),
    false,
  );
  assert.equal(shouldExcludeEntry('.env.example', false), false);
  assert.equal(shouldExcludeEntry('src/App.tsx', false), false);
  assert.equal(shouldExcludeEntry('firebase-applet-config.json', false), false);
});

test('collectProjectFiles collects safe workspace files and skips excluded dirs and secrets', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gh-sync-test-'));
  try {
    await fs.mkdir(path.join(tempRoot, 'src'), { recursive: true });
    await fs.mkdir(path.join(tempRoot, '.github', 'workflows'), { recursive: true });
    await fs.mkdir(path.join(tempRoot, 'node_modules', 'pkg'), { recursive: true });
    await fs.mkdir(path.join(tempRoot, '.aistudio'), { recursive: true });

    await fs.writeFile(path.join(tempRoot, 'package.json'), '{"name":"test"}');
    await fs.writeFile(path.join(tempRoot, '.env'), 'SECRET=123');
    await fs.writeFile(path.join(tempRoot, '.env.example'), 'GITHUB_CLIENT_ID=""');
    await fs.writeFile(path.join(tempRoot, 'src', 'App.tsx'), 'export default 1;');
    await fs.writeFile(
      path.join(tempRoot, '.github', 'workflows', 'build-native-apps.yml'),
      'name: Build Android APK',
    );
    await fs.writeFile(
      path.join(tempRoot, 'node_modules', 'pkg', 'index.js'),
      'ignore',
    );
    await fs.writeFile(path.join(tempRoot, '.aistudio', 'meta.json'), 'ignore');

    const files = await collectProjectFiles(tempRoot);
    const paths = files.map((f) => f.path);

    assert.deepEqual(paths, [
      '.env.example',
      '.github/workflows/build-native-apps.yml',
      'package.json',
      'src/App.tsx',
    ]);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

test('pushProjectToGitHub seeds empty repo when ref returns 409 and creates commit', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gh-push-test-'));
  const calls: Array<{ method: string; url: string }> = [];
  let seeded = false;

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method || 'GET';
    calls.push({ method, url });

    if (url.endsWith('/repos/guru/app-repo') && method === 'GET') {
      return new Response(
        JSON.stringify({
          default_branch: 'main',
          html_url: 'https://github.com/guru/app-repo',
        }),
        { status: 200 },
      );
    }

    if (url.endsWith('/git/ref/heads/main') && method === 'GET') {
      if (!seeded) {
        return new Response(JSON.stringify({ message: 'Git Repository is empty.' }), {
          status: 409,
        });
      }
      return new Response(JSON.stringify({ object: { sha: 'commit-head-1' } }), {
        status: 200,
      });
    }

    if (url.endsWith('/contents/README.md') && method === 'PUT') {
      seeded = true;
      return new Response(JSON.stringify({ commit: { sha: 'commit-head-1' } }), {
        status: 201,
      });
    }

    if (url.endsWith('/git/commits/commit-head-1') && method === 'GET') {
      return new Response(JSON.stringify({ tree: { sha: 'base-tree-1' } }), {
        status: 200,
      });
    }

    if (url.endsWith('/git/blobs') && method === 'POST') {
      return new Response(JSON.stringify({ sha: 'blob-sha-1' }), { status: 201 });
    }

    if (url.endsWith('/git/trees') && method === 'POST') {
      return new Response(JSON.stringify({ sha: 'new-tree-1' }), { status: 201 });
    }

    if (url.endsWith('/git/commits') && method === 'POST') {
      return new Response(
        JSON.stringify({
          sha: 'new-commit-2',
          html_url: 'https://github.com/guru/app-repo/commit/new-commit-2',
        }),
        { status: 201 },
      );
    }

    if (url.endsWith('/git/refs/heads/main') && method === 'PATCH') {
      return new Response(JSON.stringify({ ref: 'refs/heads/main' }), {
        status: 200,
      });
    }

    return new Response(JSON.stringify({ message: 'Unexpected call' }), {
      status: 500,
    });
  }) as typeof fetch;

  try {
    await fs.mkdir(path.join(tempRoot, '.github', 'workflows'), { recursive: true });
    await fs.writeFile(path.join(tempRoot, 'package.json'), '{"name":"apk"}');
    await fs.writeFile(
      path.join(tempRoot, '.github', 'workflows', 'build-native-apps.yml'),
      'name: Build Android APK',
    );

    const result = await pushProjectToGitHub({
      token: 'gho_test',
      owner: 'guru',
      repo: 'app-repo',
      workspaceRoot: tempRoot,
      fetchFn: mockFetch,
    });

    assert.equal(result.branch, 'main');
    assert.equal(result.commitSha, 'new-commit-2');
    assert.equal(result.fileCount, 2);
    assert.ok(
      calls.some(
        (c) => c.method === 'PUT' && c.url.endsWith('/contents/README.md'),
      ),
    );
    assert.ok(
      calls.some(
        (c) => c.method === 'PATCH' && c.url.endsWith('/git/refs/heads/main'),
      ),
    );
    // All UTF-8 text files are embedded inline in /git/trees without bursting /git/blobs
    assert.equal(
      calls.filter((c) => c.url.endsWith('/git/blobs')).length,
      0,
    );
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

test('pushProjectToGitHub skips uploading binary blobs whose git SHA already matches remote tree', async () => {
  const { computeGitBlobSha } = await import('./githubProjectSync.ts');
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gh-dedupe-test-'));
  const binaryBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0x00, 0xfe]);
  const expectedSha = computeGitBlobSha(binaryBytes);
  const blobUploads: string[] = [];

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method || 'GET';

    if (url.endsWith('/repos/guru/app-repo') && method === 'GET') {
      return new Response(JSON.stringify({ default_branch: 'main' }), { status: 200 });
    }
    if (url.endsWith('/git/ref/heads/main') && method === 'GET') {
      return new Response(JSON.stringify({ object: { sha: 'commit-1' } }), { status: 200 });
    }
    if (url.endsWith('/git/commits/commit-1') && method === 'GET') {
      return new Response(JSON.stringify({ tree: { sha: 'tree-1' } }), { status: 200 });
    }
    if (url.includes('/git/trees/tree-1?recursive=1') && method === 'GET') {
      return new Response(
        JSON.stringify({
          tree: [{ path: 'icon.png', type: 'blob', sha: expectedSha }],
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/git/blobs') && method === 'POST') {
      blobUploads.push(url);
      return new Response(JSON.stringify({ sha: 'uploaded-blob-sha' }), { status: 201 });
    }
    if (url.endsWith('/git/trees') && method === 'POST') {
      return new Response(JSON.stringify({ sha: 'tree-2' }), { status: 201 });
    }
    if (url.endsWith('/git/commits') && method === 'POST') {
      return new Response(JSON.stringify({ sha: 'commit-2' }), { status: 201 });
    }
    if (url.endsWith('/git/refs/heads/main') && method === 'PATCH') {
      return new Response(JSON.stringify({ ref: 'refs/heads/main' }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: 'Unexpected call' }), { status: 500 });
  }) as typeof fetch;

  try {
    await fs.writeFile(path.join(tempRoot, 'icon.png'), binaryBytes);
    await fs.writeFile(path.join(tempRoot, 'README.md'), '# Updated');

    const result = await pushProjectToGitHub({
      token: 'gho_test',
      owner: 'guru',
      repo: 'app-repo',
      workspaceRoot: tempRoot,
      fetchFn: mockFetch,
    });

    assert.equal(result.fileCount, 2);
    assert.equal(blobUploads.length, 0);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

test('shouldExcludeEntry excludes .admin-auth.json and pushProjectToGitHub supports SHA-256 repository blob deduplication', async () => {
  assert.equal(shouldExcludeEntry('android-signing/.admin-auth.json', false), true);
  assert.equal(shouldExcludeEntry('android-signing/public-distribution.json', false), false);

  const { computeGitBlobSha } = await import('./githubProjectSync.ts');
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gh-sha256-test-'));
  const binaryBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const expectedSha256 = computeGitBlobSha(binaryBytes, 'sha256');
  assert.equal(expectedSha256.length, 64);

  const headCommitSha256 = 'a'.repeat(64);
  const baseTreeSha256 = 'b'.repeat(64);
  const blobUploads: string[] = [];

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method || 'GET';

    if (url.endsWith('/repos/guru/sha256-repo') && method === 'GET') {
      return new Response(JSON.stringify({ default_branch: 'main' }), { status: 200 });
    }
    if (url.endsWith('/git/ref/heads/main') && method === 'GET') {
      return new Response(JSON.stringify({ object: { sha: headCommitSha256 } }), { status: 200 });
    }
    if (url.endsWith(`/git/commits/${headCommitSha256}`) && method === 'GET') {
      return new Response(JSON.stringify({ tree: { sha: baseTreeSha256 } }), { status: 200 });
    }
    if (url.includes(`/git/trees/${baseTreeSha256}?recursive=1`) && method === 'GET') {
      return new Response(
        JSON.stringify({
          tree: [{ path: 'logo.png', type: 'blob', sha: expectedSha256 }],
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/git/blobs') && method === 'POST') {
      blobUploads.push(url);
      return new Response(JSON.stringify({ sha: 'c'.repeat(64) }), { status: 201 });
    }
    if (url.endsWith('/git/trees') && method === 'POST') {
      return new Response(JSON.stringify({ sha: 'd'.repeat(64) }), { status: 201 });
    }
    if (url.endsWith('/git/commits') && method === 'POST') {
      return new Response(JSON.stringify({ sha: 'e'.repeat(64) }), { status: 201 });
    }
    if (url.endsWith('/git/refs/heads/main') && method === 'PATCH') {
      return new Response(JSON.stringify({ ref: 'refs/heads/main' }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: 'Unexpected call' }), { status: 500 });
  }) as typeof fetch;

  try {
    await fs.writeFile(path.join(tempRoot, 'logo.png'), binaryBytes);
    await fs.writeFile(path.join(tempRoot, 'README.md'), '# SHA-256 Repo');

    const result = await pushProjectToGitHub({
      token: 'gho_test',
      owner: 'guru',
      repo: 'sha256-repo',
      workspaceRoot: tempRoot,
      fetchFn: mockFetch,
    });

    assert.equal(result.commitSha, 'e'.repeat(64));
    assert.equal(blobUploads.length, 0);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

