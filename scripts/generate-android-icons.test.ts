import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {
  ANDROID_DENSITY_SPECS,
  generateAndroidIcons,
  resolveSchoolLogoPath,
} from './generate-android-icons';

test('resolveSchoolLogoPath finds SMAN 1 CILAMAYA emblem asset', () => {
  const logoPath = resolveSchoolLogoPath();
  assert.ok(logoPath, 'Expected school emblem JPEG to exist');
  assert.ok(fs.existsSync(logoPath));
});

test('generateAndroidIcons produces all adaptive, round, legacy, and splash assets', async () => {
  const tmpResDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sman1-android-res-'));
  try {
    const drawableDir = path.join(tmpResDir, 'drawable-port-xhdpi');
    fs.mkdirSync(drawableDir, { recursive: true });
    await sharp({
      create: {
        width: 320,
        height: 480,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 1 },
      },
    })
      .png()
      .toFile(path.join(drawableDir, 'splash.png'));

    const summary = await generateAndroidIcons(tmpResDir);
    assert.equal(summary.mipmapFiles, ANDROID_DENSITY_SPECS.length * 4 + 2);
    assert.equal(summary.splashFiles, 1);

    for (const spec of ANDROID_DENSITY_SPECS) {
      const legacyMeta = await sharp(
        path.join(tmpResDir, spec.folder, 'ic_launcher.png'),
      ).metadata();
      const roundMeta = await sharp(
        path.join(tmpResDir, spec.folder, 'ic_launcher_round.png'),
      ).metadata();
      const fgMeta = await sharp(
        path.join(tmpResDir, spec.folder, 'ic_launcher_foreground.png'),
      ).metadata();
      const bgMeta = await sharp(
        path.join(tmpResDir, spec.folder, 'ic_launcher_background.png'),
      ).metadata();

      assert.equal(legacyMeta.width, spec.launcherSize);
      assert.equal(legacyMeta.height, spec.launcherSize);
      assert.equal(roundMeta.width, spec.launcherSize);
      assert.equal(roundMeta.height, spec.launcherSize);
      assert.equal(fgMeta.width, spec.foregroundSize);
      assert.equal(fgMeta.height, spec.foregroundSize);
      assert.equal(bgMeta.width, spec.foregroundSize);
      assert.equal(bgMeta.height, spec.foregroundSize);
    }

    const xmlLauncher = fs.readFileSync(
      path.join(tmpResDir, 'mipmap-anydpi-v26', 'ic_launcher.xml'),
      'utf8',
    );
    const xmlRound = fs.readFileSync(
      path.join(tmpResDir, 'mipmap-anydpi-v26', 'ic_launcher_round.xml'),
      'utf8',
    );
    assert.match(xmlLauncher, /@mipmap\/ic_launcher_foreground/);
    assert.match(xmlLauncher, /@mipmap\/ic_launcher_background/);
    assert.match(xmlRound, /@mipmap\/ic_launcher_foreground/);

    const splashMeta = await sharp(path.join(drawableDir, 'splash.png')).metadata();
    assert.equal(splashMeta.width, 320);
    assert.equal(splashMeta.height, 480);
  } finally {
    fs.rmSync(tmpResDir, { recursive: true, force: true });
  }
});
