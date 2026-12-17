import test from 'node:test';
import assert from 'node:assert/strict';
import sodium from 'libsodium-wrappers';
import {
  buildAssetLinksPayload,
  buildOpensslSubject,
  encryptGitHubSecret,
  generatePermanentKeystore,
  getGitHubAndroidSigningStatus,
  inspectKeystoreBuffer,
  normalizeSha1Fingerprint,
  normalizeSha256Fingerprint,
  parseFingerprintOutput,
  sanitizeAlias,
  sanitizeCertificatePem,
  sanitizePublicApkUrl,
  upsertGitHubActionsSecrets,
} from './androidSigning';

test('sanitizeAlias accepts valid alias and rejects invalid characters', () => {
  assert.equal(sanitizeAlias('guruadminpro'), 'guruadminpro');
  assert.equal(sanitizeAlias('sman1-cilamaya.key_1'), 'sman1-cilamaya.key_1');
  assert.throws(() => sanitizeAlias('bad alias!'));
});

test('buildOpensslSubject sanitizes slashes and builds valid DN', () => {
  const subj = buildOpensslSubject({
    commonName: 'GURU ADMIN / PRO',
    country: 'id',
  });
  assert.equal(
    subj,
    '/CN=GURU ADMIN PRO/OU=SMAN 1 CILAMAYA/O=SMAN 1 CILAMAYA/L=Karawang/ST=Jawa Barat/C=ID',
  );
});

test('parseFingerprintOutput extracts uppercase colon-separated fingerprint', () => {
  const parsed = parseFingerprintOutput('sha256 Fingerprint=aa:bb:cc:dd:ee:ff');
  assert.equal(parsed, 'AA:BB:CC:DD:EE:FF');
  assert.equal(parseFingerprintOutput('unrelated output'), null);
});

test('normalizeSha256Fingerprint, normalizeSha1Fingerprint, and buildAssetLinksPayload validate and format cleanly', () => {
  const raw64 = 'aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899';
  const expected =
    'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99';
  assert.equal(normalizeSha256Fingerprint(raw64), expected);
  assert.equal(normalizeSha256Fingerprint('too-short'), null);

  assert.equal(
    normalizeSha1Fingerprint('0123456789abcdef0123456789abcdef01234567'),
    '01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67',
  );

  const assetLinks = buildAssetLinksPayload('id.sch.guruadminpro.app', [
    raw64,
    expected,
  ]);
  assert.equal(assetLinks[0]?.target.package_name, 'id.sch.guruadminpro.app');
  assert.deepEqual(assetLinks[0]?.target.sha256_cert_fingerprints, [expected]);
});

test('sanitizePublicApkUrl permits public https URLs and blocks insecure/private URLs', () => {
  assert.equal(
    sanitizePublicApkUrl('https://example.sch.id/downloads/GURU-ADMIN-PRO.apk'),
    'https://example.sch.id/downloads/GURU-ADMIN-PRO.apk',
  );
  assert.equal(sanitizePublicApkUrl('   '), null);
  assert.throws(() => sanitizePublicApkUrl('http://example.sch.id/app.apk'));
  assert.throws(() => sanitizePublicApkUrl('https://localhost/app.apk'));
  assert.throws(() => sanitizePublicApkUrl('https://127.0.0.1/app.apk'));
  assert.throws(() => sanitizePublicApkUrl('https://192.168.1.10/app.apk'));
  assert.throws(() => sanitizePublicApkUrl('javascript:alert(1)'));
});

test('generatePermanentKeystore creates valid PKCS12 keystore, PEM cert, and matching SHA-256', async () => {
  const generated = await generatePermanentKeystore({
    alias: 'guruadminpro',
    password: 'StrongPassword123',
  });

  assert.equal(generated.format, 'PKCS12');
  assert.equal(generated.alias, 'guruadminpro');
  assert.match(generated.sha256Fingerprint, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  assert.match(generated.sha1Fingerprint, /^([0-9A-F]{2}:){19}[0-9A-F]{2}$/);
  assert.match(generated.certificatePem, /-----BEGIN CERTIFICATE-----/);
  assert.ok(sanitizeCertificatePem(generated.certificatePem));

  const inspected = await inspectKeystoreBuffer(
    Buffer.from(generated.keystoreBase64, 'base64'),
    'StrongPassword123',
  );
  assert.equal(inspected.format, 'PKCS12');
  assert.equal(inspected.sha256Fingerprint, generated.sha256Fingerprint);
  assert.equal(inspected.certificatePem, generated.certificatePem);

  await assert.rejects(() =>
    inspectKeystoreBuffer(
      Buffer.from(generated.keystoreBase64, 'base64'),
      'WrongPassword999',
    ),
  );
});

test('encryptGitHubSecret produces valid libsodium sealed box decryptable by keypair', async () => {
  await sodium.ready;
  const kp = sodium.crypto_box_keypair();
  const pubBase64 = sodium.to_base64(
    kp.publicKey,
    sodium.base64_variants.ORIGINAL,
  );
  const encryptedBase64 = await encryptGitHubSecret(pubBase64, 'super-secret-val');
  const decrypted = sodium.crypto_box_seal_open(
    sodium.from_base64(encryptedBase64, sodium.base64_variants.ORIGINAL),
    kp.publicKey,
    kp.privateKey,
  );
  assert.equal(sodium.to_string(decrypted), 'super-secret-val');
});

test('upsertGitHubActionsSecrets and getGitHubAndroidSigningStatus interact cleanly with GitHub API', async () => {
  await sodium.ready;
  const kp = sodium.crypto_box_keypair();
  const pubBase64 = sodium.to_base64(
    kp.publicKey,
    sodium.base64_variants.ORIGINAL,
  );

  const stored = new Map<string, string>();
  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/actions/secrets/public-key')) {
      return new Response(JSON.stringify({ key_id: 'kid-1', key: pubBase64 }), {
        status: 200,
      });
    }
    if (init?.method === 'PUT' && url.includes('/actions/secrets/')) {
      const name = url.split('/').pop()!;
      stored.set(name, String(init.body || ''));
      return new Response(null, { status: 204 });
    }
    if (url.includes('/actions/secrets?per_page=100')) {
      return new Response(
        JSON.stringify({
          secrets: Array.from(stored.keys()).map((name) => ({
            name,
            updated_at: '2026-12-14T00:00:00Z',
          })),
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
  }) as typeof fetch;

  const saved = await upsertGitHubActionsSecrets({
    token: 'ghp_test',
    owner: 'sman1cilamaya',
    repo: 'guru-admin-pro',
    secrets: {
      ANDROID_KEYSTORE_BASE64: 'BASE64DATA',
      ANDROID_KEYSTORE_PASSWORD: 'PASS',
      ANDROID_KEY_ALIAS: 'guruadminpro',
      ANDROID_KEY_PASSWORD: 'PASS',
    },
    fetchFn: mockFetch,
  });
  assert.equal(saved.length, 4);

  const status = await getGitHubAndroidSigningStatus({
    token: 'ghp_test',
    owner: 'sman1cilamaya',
    repo: 'guru-admin-pro',
    fetchFn: mockFetch,
  });
  assert.equal(status.configured, true);
  assert.equal(status.hasAdiRegistration, false);

  stored.delete('ANDROID_KEY_PASSWORD');
  const statusWithoutSeparateKeyPass = await getGitHubAndroidSigningStatus({
    token: 'ghp_test',
    owner: 'sman1cilamaya',
    repo: 'guru-admin-pro',
    fetchFn: mockFetch,
  });
  assert.equal(statusWithoutSeparateKeyPass.configured, true);
  assert.equal(statusWithoutSeparateKeyPass.hasKeyPassword, false);
});
