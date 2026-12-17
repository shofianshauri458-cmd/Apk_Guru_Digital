import test from 'node:test';
import assert from 'node:assert/strict';
import {
  looksLikeHtmlPayload,
  parseJsonResponse,
  tryParseJsonResponse,
} from './http';

test('looksLikeHtmlPayload detects doctype, html tags, and text/html content-type', () => {
  assert.equal(looksLikeHtmlPayload('<!doctype html><html></html>', 'text/html'), true);
  assert.equal(looksLikeHtmlPayload('  <HTML><BODY>Err</BODY></HTML>', 'application/json'), true);
  assert.equal(looksLikeHtmlPayload('{"ok":true}', 'application/json'), false);
});

test('parseJsonResponse throws friendly Indonesian message instead of SyntaxError on <!doctype html>', async () => {
  const resp = new Response('<!doctype html><html><body>SPA</body></html>', {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });

  await assert.rejects(
    () =>
      parseJsonResponse(resp, {
        htmlFallbackMessage: 'Server mengembalikan HTML.',
      }),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.equal(err.message, 'Server mengembalikan HTML.');
      return true;
    },
  );
});

test('parseJsonResponse parses valid JSON payloads cleanly', async () => {
  const resp = new Response(JSON.stringify({ ok: true, count: 3 }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

  const data = await parseJsonResponse<{ ok: boolean; count: number }>(resp);
  assert.deepEqual(data, { ok: true, count: 3 });
});

test('tryParseJsonResponse returns null when HTML SPA fallback is returned with 200 OK', async () => {
  const resp = new Response('<!doctype html><html></html>', {
    status: 200,
    headers: { 'content-type': 'text/html' },
  });

  const data = await tryParseJsonResponse(resp);
  assert.equal(data, null);
});
