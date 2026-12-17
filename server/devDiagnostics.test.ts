import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSanitizedDevHealthReport,
  isDevHealthAllowed,
} from './devDiagnostics.ts';

test('isDevHealthAllowed blocks requests when server is locked to user/production or client header is missing/user', () => {
  assert.equal(isDevHealthAllowed({ serverFlavorEnv: 'user', appFlavorHeader: 'dev' }), false);
  assert.equal(isDevHealthAllowed({ serverFlavorEnv: 'production', appFlavorHeader: 'dev' }), false);
  assert.equal(isDevHealthAllowed({ serverFlavorEnv: '', appFlavorHeader: 'user' }), false);
  assert.equal(isDevHealthAllowed({ serverFlavorEnv: '', appFlavorHeader: '' }), false);
  assert.equal(isDevHealthAllowed({ serverFlavorEnv: '', appFlavorHeader: 'dev' }), true);
  assert.equal(isDevHealthAllowed({ serverFlavorEnv: 'dev', appFlavorHeader: 'dev' }), true);
});

test('buildSanitizedDevHealthReport omits all secrets, tokens, and credentials', () => {
  const report = buildSanitizedDevHealthReport({
    NODE_ENV: 'test',
    GITHUB_CLIENT_ID: 'client-id-secret',
    GITHUB_CLIENT_SECRET: 'super-secret-value',
    ANDROID_KEYSTORE_PASSWORD: 'keystore-password-secret',
  } as NodeJS.ProcessEnv);

  const serialized = JSON.stringify(report);
  assert.doesNotMatch(serialized, /client-id-secret/);
  assert.doesNotMatch(serialized, /super-secret-value/);
  assert.doesNotMatch(serialized, /keystore-password-secret/);
  assert.equal(report.ok, true);
  assert.equal(report.checks.githubOAuthConfigured, true);
  assert.equal(report.checks.productionDatabaseIsolated, true);
  assert.equal(report.checks.secretsRedacted, true);
});
