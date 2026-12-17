export function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isGitHubRateLimitText(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes('secondary rate limit') ||
    lower.includes('rate limit') ||
    lower.includes('abuse detection') ||
    lower.includes('too many requests')
  );
}

export function parseRetryAfterMs(headers: Headers): number | null {
  const retryAfter = headers.get('retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter.trim());
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.round(seconds * 1000);
    }
    const dateMs = Date.parse(retryAfter);
    if (Number.isFinite(dateMs)) {
      return Math.max(0, dateMs - Date.now());
    }
  }

  const remaining = headers.get('x-ratelimit-remaining');
  const reset = headers.get('x-ratelimit-reset');
  if (remaining === '0' && reset) {
    const resetSec = Number(reset.trim());
    if (Number.isFinite(resetSec)) {
      return Math.max(0, resetSec * 1000 - Date.now());
    }
  }

  return null;
}

export function formatGitHubRateLimitMessage(retryAfterMs?: number | null): string {
  if (retryAfterMs && retryAfterMs > 0) {
    const totalSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
    if (totalSeconds >= 60) {
      const minutes = Math.ceil(totalSeconds / 60);
      return `GitHub membatasi permintaan sementara (Secondary Rate Limit). Silakan tunggu sekitar ${minutes} menit sebelum mencoba lagi.`;
    }
    return `GitHub membatasi permintaan sementara (Secondary Rate Limit). Silakan tunggu sekitar ${totalSeconds} detik lalu coba lagi.`;
  }
  return 'GitHub membatasi permintaan sementara (Secondary Rate Limit). Tunggu 1–2 menit lalu coba lagi, dan hindari menekan tombol berulang kali secara bersamaan.';
}

export class GitHubApiError extends Error {
  status: number;
  isRateLimit: boolean;
  retryAfterMs: number | null;

  constructor(
    message: string,
    status: number,
    options?: { isRateLimit?: boolean; retryAfterMs?: number | null },
  ) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
    this.isRateLimit = Boolean(options?.isRateLimit);
    this.retryAfterMs = options?.retryAfterMs ?? null;
  }
}

export async function readGitHubError(
  resp: Response,
  fallback: string,
): Promise<GitHubApiError> {
  const retryAfterMs = parseRetryAfterMs(resp.headers);
  let rawMessage = '';
  try {
    const text = await resp.text();
    if (text.trim()) {
      try {
        const parsed = JSON.parse(text) as { message?: unknown };
        rawMessage =
          typeof parsed.message === 'string' ? parsed.message : text;
      } catch {
        rawMessage = text;
      }
    }
  } catch {
    // Ignore read failure
  }

  const rateLimited =
    resp.status === 429 ||
    (resp.status === 403 &&
      (retryAfterMs !== null || isGitHubRateLimitText(rawMessage)));

  if (rateLimited) {
    return new GitHubApiError(
      formatGitHubRateLimitMessage(retryAfterMs),
      429,
      { isRateLimit: true, retryAfterMs },
    );
  }

  return new GitHubApiError(rawMessage || fallback, resp.status, {
    isRateLimit: false,
    retryAfterMs,
  });
}

export async function fetchGitHubWithRetry(
  url: string,
  init?: RequestInit,
  options?: {
    fetchFn?: typeof fetch;
    maxRetries?: number;
    maxAutoWaitMs?: number;
    sleepFn?: (ms: number) => Promise<void>;
  },
): Promise<Response> {
  const fetchFn = options?.fetchFn ?? globalThis.fetch;
  const maxRetries = options?.maxRetries ?? 2;
  const maxAutoWaitMs = options?.maxAutoWaitMs ?? 12_000;
  const sleepFn = options?.sleepFn ?? sleep;

  for (let attempt = 0; ; attempt += 1) {
    const resp = await fetchFn(url, init);
    if (resp.status !== 403 && resp.status !== 429) {
      return resp;
    }

    const cloned = resp.clone();
    const retryAfterMs = parseRetryAfterMs(cloned.headers);
    const bodyText = await cloned.text().catch(() => '');
    const isRateLimited =
      resp.status === 429 ||
      retryAfterMs !== null ||
      isGitHubRateLimitText(bodyText);

    if (!isRateLimited || attempt >= maxRetries) {
      return resp;
    }

    const waitMs =
      retryAfterMs !== null
        ? retryAfterMs
        : Math.min(8_000, 2_000 * (attempt + 1));

    if (waitMs > maxAutoWaitMs) {
      return resp;
    }

    await sleepFn(waitMs);
  }
}
