import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generatePermanentKeystore } from './androidSigning';
import {
  claimDistributionPasscode,
  getDistributionAuthStatus,
  issueDistributionBearerToken,
  verifyDistributionBearerToken,
  verifyDistributionPasscode,
} from './distributionAuth';
import {
  getAssetLinksForServer,
  getPublicDistributionSummary,
  resolveLocalApkFile,
  savePublicDistributionConfig,
} from './distributionStore';

test('distributionStore saves public metadata, serves assetlinks, and detects local APK', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'guru-dist-'));
  try {
    const generated = await generatePermanentKeystore({
      alias: 'guruadminpro',
      password: 'TestPassword123',
    });

    await savePublicDistributionConfig(
      {
        versionName: '1.0.9',
        sha256Fingerprint: generated.sha256Fingerprint,
        sha1Fingerprint: generated.sha1Fingerprint,
        subject: generated.subject,
        alias: generated.alias,
        certificatePem: generated.certificatePem,
        apkDownloadUrl: 'https://files.example.sch.id/GURU-ADMIN-PRO.apk',
        adiRegistrationProperties: 'id.sch.guruadminpro.app=GOOGLE_TOKEN_ABC123\r\n',
        releaseNotes: 'Rilis resmi sekolah',
      },
      tmpDir,
    );

    const summary = await getPublicDistributionSummary(tmpDir);
    assert.equal(summary.packageId, 'id.sch.guruadminpro.app');
    assert.equal(summary.versionName, '1.0.9');
    assert.equal(summary.sha256Fingerprint, generated.sha256Fingerprint);
    assert.equal(summary.hasPublicCert, true);
    assert.equal(summary.certificateUrl, '/api/public/certificate.pem');
    assert.equal(summary.effectiveDownloadUrl, '/downloads/GURU-ADMIN-PRO.apk');
    assert.equal(summary.hasDirectApkFile, false);
    assert.equal(summary.hasAdiRegistration, true);
    assert.equal(summary.adiRegistrationUrl, '/.well-known/adi-registration.properties');
    assert.equal(summary.adiRegistrationProperties, 'id.sch.guruadminpro.app=GOOGLE_TOKEN_ABC123');

    await assert.rejects(() =>
      savePublicDistributionConfig(
        { adiRegistrationProperties: 'bad\0token' },
        tmpDir,
      ),
    );
    await assert.rejects(() =>
      savePublicDistributionConfig(
        { adiRegistrationProperties: 'x'.repeat(8193) },
        tmpDir,
      ),
    );

    const assetLinks = await getAssetLinksForServer(tmpDir);
    assert.deepEqual(assetLinks[0]?.target.sha256_cert_fingerprints, [
      generated.sha256Fingerprint,
    ]);

    await fs.mkdir(path.join(tmpDir, 'public', 'downloads'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(tmpDir, 'public', 'downloads', 'GURU-ADMIN-PRO.apk'),
      Buffer.from('PK_MOCK_APK'),
    );
    const localApk = await resolveLocalApkFile(tmpDir);
    assert.ok(localApk?.endsWith('GURU-ADMIN-PRO.apk'));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('distributionAuth supports one-time claim, scrypt verification, and Bearer token verification', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'guru-auth-'));
  const prevEnv = process.env['ADMIN_DISTRIBUTION_PASSCODE'];
  delete process.env['ADMIN_DISTRIBUTION_PASSCODE'];
  try {
    const initial = await getDistributionAuthStatus(tmpDir);
    assert.equal(initial.needsFirstRunClaim, true);

    await claimDistributionPasscode('KunciSekolah2026', tmpDir);

    const afterClaim = await getDistributionAuthStatus(tmpDir);
    assert.equal(afterClaim.needsFirstRunClaim, false);
    assert.equal(afterClaim.claimed, true);

    // Second claim must fail
    await assert.rejects(() =>
      claimDistributionPasscode('AnotherPass123', tmpDir),
    );

    assert.equal(
      await verifyDistributionPasscode('KunciSekolah2026', tmpDir),
      true,
    );
    assert.equal(await verifyDistributionPasscode('WrongPass', tmpDir), false);

    const token = issueDistributionBearerToken();
    assert.equal(verifyDistributionBearerToken(`Bearer ${token}`), true);
    assert.equal(verifyDistributionBearerToken(`Bearer invalid.token`), false);
    assert.equal(verifyDistributionBearerToken(undefined), false);
  } finally {
    if (prevEnv !== undefined) {
      process.env['ADMIN_DISTRIBUTION_PASSCODE'] = prevEnv;
    }
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
