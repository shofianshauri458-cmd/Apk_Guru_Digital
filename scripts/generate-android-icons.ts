import sharp from 'sharp';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface AndroidDensitySpec {
  folder: string;
  launcherSize: number;
  foregroundSize: number;
}

export const ANDROID_DENSITY_SPECS: AndroidDensitySpec[] = [
  { folder: 'mipmap-mdpi', launcherSize: 48, foregroundSize: 108 },
  { folder: 'mipmap-hdpi', launcherSize: 72, foregroundSize: 162 },
  { folder: 'mipmap-xhdpi', launcherSize: 96, foregroundSize: 216 },
  { folder: 'mipmap-xxhdpi', launcherSize: 144, foregroundSize: 324 },
  { folder: 'mipmap-xxxhdpi', launcherSize: 192, foregroundSize: 432 },
];

export const ADAPTIVE_ICON_XML = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`;

const CANDIDATE_LOGO_PATHS = [
  path.resolve(__dirname, '../public/assets/aistudio/WhatsApp_Image_2026-12-12_at_21.51.19_b335706e.jpeg'),
  path.resolve(__dirname, '../src/assets/images/school_emblem_logo_1797125346513.jpg'),
];

export function resolveSchoolLogoPath(): string | null {
  for (const candidate of CANDIDATE_LOGO_PATHS) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function createPaddedSquarePng(
  sourcePath: string,
  canvasSize: number,
  logoScale: number,
  background: { r: number; g: number; b: number; alpha: number },
): Promise<Buffer> {
  const innerSize = Math.max(1, Math.round(canvasSize * logoScale));
  const resizedLogo = await sharp(sourcePath)
    .resize(innerSize, innerSize, {
      fit: 'contain',
      background: { r: 255, g: 255, b: 255, alpha: 0 },
    })
    .png()
    .toBuffer();

  return sharp({
    create: {
      width: canvasSize,
      height: canvasSize,
      channels: 4,
      background,
    },
  })
    .composite([{ input: resizedLogo, gravity: 'center' }])
    .png()
    .toBuffer();
}

async function createRoundLauncherPng(
  sourcePath: string,
  canvasSize: number,
): Promise<Buffer> {
  const squareBuffer = await createPaddedSquarePng(sourcePath, canvasSize, 0.78, {
    r: 255,
    g: 255,
    b: 255,
    alpha: 1,
  });

  const radius = canvasSize / 2;
  const circleMask = Buffer.from(
    `<svg width="${canvasSize}" height="${canvasSize}" xmlns="http://www.w3.org/2000/svg"><circle cx="${radius}" cy="${radius}" r="${radius}" fill="#ffffff" /></svg>`,
  );

  return sharp(squareBuffer)
    .composite([{ input: circleMask, blend: 'dest-in' }])
    .png()
    .toBuffer();
}

async function createSolidBackgroundPng(
  canvasSize: number,
  color: { r: number; g: number; b: number; alpha: number },
): Promise<Buffer> {
  return sharp({
    create: {
      width: canvasSize,
      height: canvasSize,
      channels: 4,
      background: color,
    },
  })
    .png()
    .toBuffer();
}

async function createSplashPng(
  sourcePath: string,
  width: number,
  height: number,
): Promise<Buffer> {
  const minSide = Math.min(width, height);
  const badgeSize = Math.max(64, Math.round(minSide * 0.28));
  const badgeRadius = Math.round(badgeSize * 0.22);
  const logoSize = Math.round(badgeSize * 0.78);

  const logoBuffer = await sharp(sourcePath)
    .resize(logoSize, logoSize, {
      fit: 'contain',
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    })
    .png()
    .toBuffer();

  const badgeBg = Buffer.from(
    `<svg width="${badgeSize}" height="${badgeSize}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${badgeSize}" height="${badgeSize}" rx="${badgeRadius}" ry="${badgeRadius}" fill="#ffffff" /></svg>`,
  );

  const badgeBuffer = await sharp(badgeBg)
    .composite([{ input: logoBuffer, gravity: 'center' }])
    .png()
    .toBuffer();

  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 10, g: 22, b: 40, alpha: 1 },
    },
  })
    .composite([{ input: badgeBuffer, gravity: 'center' }])
    .png()
    .toBuffer();
}

export async function generateAndroidIcons(
  resDir: string,
  sourcePathOverride?: string,
): Promise<{ mipmapFiles: number; splashFiles: number }> {
  const sourcePath = sourcePathOverride || resolveSchoolLogoPath();
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    throw new Error('Logo SMAN 1 CILAMAYA tidak ditemukan untuk ikon Android.');
  }

  if (!fs.existsSync(resDir)) {
    throw new Error(`Direktori resource Android tidak ditemukan: ${resDir}`);
  }

  let mipmapFiles = 0;
  for (const spec of ANDROID_DENSITY_SPECS) {
    const dirPath = path.join(resDir, spec.folder);
    fs.mkdirSync(dirPath, { recursive: true });

    const [launcherBuf, roundBuf, foregroundBuf, backgroundBuf] = await Promise.all([
      createPaddedSquarePng(sourcePath, spec.launcherSize, 0.86, {
        r: 255,
        g: 255,
        b: 255,
        alpha: 1,
      }),
      createRoundLauncherPng(sourcePath, spec.launcherSize),
      createPaddedSquarePng(sourcePath, spec.foregroundSize, 0.64, {
        r: 255,
        g: 255,
        b: 255,
        alpha: 0,
      }),
      createSolidBackgroundPng(spec.foregroundSize, {
        r: 255,
        g: 255,
        b: 255,
        alpha: 1,
      }),
    ]);

    fs.writeFileSync(path.join(dirPath, 'ic_launcher.png'), launcherBuf);
    fs.writeFileSync(path.join(dirPath, 'ic_launcher_round.png'), roundBuf);
    fs.writeFileSync(path.join(dirPath, 'ic_launcher_foreground.png'), foregroundBuf);
    fs.writeFileSync(path.join(dirPath, 'ic_launcher_background.png'), backgroundBuf);
    mipmapFiles += 4;
  }

  const anydpiDir = path.join(resDir, 'mipmap-anydpi-v26');
  fs.mkdirSync(anydpiDir, { recursive: true });
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher.xml'), ADAPTIVE_ICON_XML, 'utf8');
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher_round.xml'), ADAPTIVE_ICON_XML, 'utf8');
  mipmapFiles += 2;

  let splashFiles = 0;
  const entries = fs.readdirSync(resDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('drawable')) continue;
    const splashPath = path.join(resDir, entry.name, 'splash.png');
    if (!fs.existsSync(splashPath)) continue;

    const meta = await sharp(splashPath).metadata();
    const width = meta.width || 480;
    const height = meta.height || 800;
    const splashBuf = await createSplashPng(sourcePath, width, height);
    fs.writeFileSync(splashPath, splashBuf);
    splashFiles += 1;
  }

  return { mipmapFiles, splashFiles };
}

async function runCli() {
  const argDir = process.argv[2];
  const targetResDir = path.resolve(
    process.cwd(),
    argDir || 'android/app/src/main/res',
  );

  if (!fs.existsSync(targetResDir)) {
    console.log(
      `Direktori Android res belum tersedia (${targetResDir}). Jalankan "npx cap add android" terlebih dahulu.`,
    );
    return;
  }

  const result = await generateAndroidIcons(targetResDir);
  console.log(
    `Ikon SMAN 1 CILAMAYA berhasil diterapkan ke Android (${result.mipmapFiles} file launcher, ${result.splashFiles} file splash) di ${targetResDir}`,
  );
}

const isMainModule =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule) {
  runCli().catch((err) => {
    console.error('Gagal menghasilkan ikon Android:', err);
    process.exit(1);
  });
}
