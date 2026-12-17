import test from 'node:test';
import assert from 'node:assert/strict';
import {
  consumeOAuthState,
  createOAuthState,
  deleteSessionToken,
  getAppUrl,
  getExpectedOrigin,
  getRedirectUri,
  getSessionToken,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveSessionToken,
} from './oauthHelpers';

test('OAuth state and nonce binding is single-use and rejects mismatched or replayed states', () => {
  const { state, nonce } = createOAuthState();
  assert.ok(state.length >= 32);
  assert.ok(nonce.length >= 32);

  // Wrong nonce fails and consumes state
  const { state: s2, nonce: n2 } = createOAuthState();
  assert.equal(consumeOAuthState(s2, 'wrong-nonce'), false);
  assert.equal(consumeOAuthState(s2, n2), false);

  // Correct state + nonce succeeds once, then replay fails
  assert.equal(consumeOAuthState(state, nonce), true);
  assert.equal(consumeOAuthState(state, nonce), false);
  assert.equal(consumeOAuthState(undefined, nonce), false);
  assert.equal(consumeOAuthState(state, undefined), false);
});

test('Session token store saves, retrieves, and deletes tokens cleanly', () => {
  saveSessionToken('sid-test-1', 'gho_secret_token');
  assert.equal(getSessionToken('sid-test-1'), 'gho_secret_token');
  deleteSessionToken('sid-test-1');
  assert.equal(getSessionToken('sid-test-1'), null);
  assert.equal(getSessionToken(undefined), null);
});

test('App URL, redirect URI, and Origin CSRF checks honor APP_URL and reject invalid placeholders', () => {
  const prevAppUrl = process.env['APP_URL'];
  process.env['APP_URL'] = 'https://example-app.run.app/';
  try {
    assert.equal(getAppUrl(), 'https://example-app.run.app');
    assert.equal(getExpectedOrigin(), 'https://example-app.run.app');
    assert.equal(getRedirectUri('/auth/callback'), 'https://example-app.run.app/auth/callback');
    assert.equal(isAllowedRequestOrigin('https://example-app.run.app'), true);
    assert.equal(isAllowedRequestOrigin('https://evil.example.com'), false);
    assert.equal(isAllowedRequestOrigin(undefined), false);

    process.env['APP_URL'] = 'MY_APP_URL';
    assert.equal(getAppUrl('https://fallback-app.run.app/settings'), 'https://fallback-app.run.app');
    assert.equal(
      getRedirectUri('/auth/callback', 'https://fallback-app.run.app/settings'),
      'https://fallback-app.run.app/auth/callback',
    );
    assert.equal(getAppUrl(), 'http://localhost:3000');
  } finally {
    if (prevAppUrl === undefined) {
      delete process.env['APP_URL'];
    } else {
      process.env['APP_URL'] = prevAppUrl;
    }
  }
});

test('renderOAuthCallbackHtml escapes script-breaking characters and emits safe payload', () => {
  const okHtml = renderOAuthCallbackHtml(true);
  assert.ok(okHtml.includes('OAUTH_AUTH_SUCCESS'));
  assert.ok(okHtml.includes('window.location.origin'));

  const errHtml = renderOAuthCallbackHtml(false, '</script><img src=x>');
  assert.ok(errHtml.includes('OAUTH_AUTH_ERROR'));
  assert.equal(errHtml.includes('</script><img'), false);
});
