import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEV_APPLICATION_ID,
  PRODUCTION_APPLICATION_ID,
  PRODUCTION_FIRESTORE_DB_ID,
  resolveAppVariant,
  sanitizeDiagnosticMessage,
} from './appVariant.ts';

test('resolveAppVariant defaults to strict locked USER production variant', () => {
  const def = resolveAppVariant({});
  assert.equal(def.flavor, 'user');
  assert.equal(def.appName, 'GURU ADMIN PRO');
  assert.equal(def.applicationId, PRODUCTION_APPLICATION_ID);
  assert.equal(def.enableDeveloperTools, false);
  assert.equal(def.enableDebugLogs, false);
  assert.equal(def.useProductionFirestore, true);
  assert.equal(def.storageDbKey, 'guru_admin_pro_db_v1');

  const bogus = resolveAppVariant({ VITE_APP_FLAVOR: 'admin-override' });
  assert.equal(bogus.flavor, 'user');
  assert.equal(bogus.enableDeveloperTools, false);
});

test('resolveAppVariant isolates DEVELOPER variant from production database', () => {
  const dev = resolveAppVariant({ VITE_APP_FLAVOR: 'dev', VITE_APP_VERSION: '1.0.9' });
  assert.equal(dev.flavor, 'dev');
  assert.equal(dev.appName, 'GURU ADMIN PRO DEV');
  assert.equal(dev.applicationId, DEV_APPLICATION_ID);
  assert.equal(dev.appVersion, '1.0.9');
  assert.equal(dev.enableDeveloperTools, true);
  assert.equal(dev.enableDebugLogs, true);
  assert.equal(dev.useProductionFirestore, false);
  assert.equal(dev.storageDbKey, 'guru_admin_pro_dev_db_v1');
  assert.equal(dev.storageSessionKey, 'guru_admin_pro_dev_session_v1');
  assert.equal(dev.devFirestoreDatabaseId, null);

  // Guard: even if someone sets VITE_DEV_FIRESTORE_DB_ID to the prod DB ID, it is blocked
  const blocked = resolveAppVariant({
    VITE_APP_FLAVOR: 'dev',
    VITE_DEV_FIRESTORE_DB_ID: PRODUCTION_FIRESTORE_DB_ID,
  });
  assert.equal(blocked.useProductionFirestore, false);
  assert.equal(blocked.devFirestoreDatabaseId, null);
  assert.ok(blocked.isolationWarning);

  // Separate testing Firestore DB ID is permitted when distinct from production
  const customDevDb = resolveAppVariant({
    VITE_APP_FLAVOR: 'dev',
    VITE_DEV_FIRESTORE_DB_ID: 'guru-admin-pro-dev-sandbox',
  });
  assert.equal(customDevDb.useProductionFirestore, false);
  assert.equal(customDevDb.devFirestoreDatabaseId, 'guru-admin-pro-dev-sandbox');
  assert.equal(customDevDb.isolationWarning, null);
});

test('sanitizeDiagnosticMessage redacts secrets, tokens, emails, and national IDs', () => {
  const raw =
    'Authorization: Bearer secret_token_123 ghp_abcDEF123456 email=guru@sman1.sch.id nip=198501012010011001 password=rahasia';
  const clean = sanitizeDiagnosticMessage(raw);
  assert.doesNotMatch(clean, /secret_token_123/);
  assert.doesNotMatch(clean, /ghp_abcDEF123456/);
  assert.doesNotMatch(clean, /guru@sman1\.sch\.id/);
  assert.doesNotMatch(clean, /198501012010011001/);
  assert.doesNotMatch(clean, /rahasia/);
  assert.match(clean, /Bearer \[REDACTED\]/);
  assert.match(clean, /\[GITHUB_TOKEN_REDACTED\]/);
  assert.match(clean, /\[EMAIL_REDACTED\]/);
  assert.match(clean, /\[ID_REDACTED\]/);
});
