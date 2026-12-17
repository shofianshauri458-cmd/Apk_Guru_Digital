import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fetchGitHubWithRetry,
  formatGitHubRateLimitMessage,
  GitHubApiError,
  readGitHubError,
} from './githubHttp.ts';

test('fetchGitHubWithRetry retries short secondary rate-limit responses and succeeds', async () => {
  let attempts = 0;
  const waits: number[] = [];

  const mockFetch = (async () => {
    attempts += 1;
    if (attempts === 1) {
      return new Response(
        JSON.stringify({ message: 'You have exceeded a secondary rate limit.' }),
        { status: 403, headers: { 'retry-after': '2' } },
      );
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  const resp = await fetchGitHubWithRetry('https://api.github.com/user', undefined, {
    fetchFn: mockFetch,
    sleepFn: async (ms) => {
      waits.push(ms);
    },
  });

  assert.equal(resp.status, 200);
  assert.equal(attempts, 2);
  assert.deepEqual(waits, [2000]);
});

test('fetchGitHubWithRetry stops immediately when retry-after exceeds maxAutoWaitMs and readGitHubError translates cleanly', async () => {
  let attempts = 0;
  const mockFetch = (async () => {
    attempts += 1;
    return new Response(
      JSON.stringify({
        message: 'You have exceeded a secondary rate limit. Please wait a few minutes.',
      }),
      { status: 403, headers: { 'retry-after': '120' } },
    );
  }) as typeof fetch;

  const resp = await fetchGitHubWithRetry('https://api.github.com/user', undefined, {
    fetchFn: mockFetch,
    maxAutoWaitMs: 12_000,
    sleepFn: async () => {},
  });

  assert.equal(attempts, 1);
  const err = await readGitHubError(resp, 'Fallback');
  assert.ok(err instanceof GitHubApiError);
  assert.equal(err.status, 429);
  assert.equal(err.isRateLimit, true);
  assert.match(err.message, /Secondary Rate Limit/i);
  assert.match(err.message, /2 menit/);
});

test('formatGitHubRateLimitMessage formats seconds and generic fallback cleanly', () => {
  assert.match(formatGitHubRateLimitMessage(15_000), /15 detik/);
  assert.match(formatGitHubRateLimitMessage(null), /Tunggu 1–2 menit/);
});
