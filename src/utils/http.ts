export interface ParseJsonOptions {
  htmlFallbackMessage?: string;
  emptyFallbackMessage?: string;
  invalidJsonMessage?: string;
}

export function looksLikeHtmlPayload(text: string, contentType?: string | null): boolean {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml+xml')) {
    return true;
  }
  const trimmed = text.trimStart().toLowerCase();
  return (
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<head') ||
    trimmed.startsWith('<body') ||
    trimmed.startsWith('<?xml')
  );
}

export async function parseJsonResponse<T>(
  response: Response,
  options?: ParseJsonOptions,
): Promise<T> {
  const text = await response.text();
  const contentType = response.headers?.get?.('content-type') ?? null;

  if (!text.trim()) {
    throw new Error(
      options?.emptyFallbackMessage ||
        `Respons server kosong (HTTP ${response.status}).`,
    );
  }

  if (looksLikeHtmlPayload(text, contentType)) {
    throw new Error(
      options?.htmlFallbackMessage ||
        `Server mengembalikan halaman HTML, bukan data JSON (HTTP ${response.status}). Pastikan endpoint backend aktif atau URL tujuan sudah benar.`,
    );
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(
      options?.invalidJsonMessage ||
        `Respons server bukan format JSON yang valid (HTTP ${response.status}).`,
    );
  }
}

export async function tryParseJsonResponse<T>(
  response: Response,
): Promise<T | null> {
  if (!response.ok) return null;
  try {
    const text = await response.text();
    const contentType = response.headers?.get?.('content-type') ?? null;
    if (!text.trim() || looksLikeHtmlPayload(text, contentType)) {
      return null;
    }
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
