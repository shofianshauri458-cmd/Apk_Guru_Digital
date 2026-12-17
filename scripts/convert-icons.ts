import sharp from 'sharp';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function convertIcons() {
  const sourcePath = path.resolve(__dirname, '../public/assets/aistudio/WhatsApp_Image_2026-12-12_at_21.51.19_b335706e.jpeg');
  if (!fs.existsSync(sourcePath)) {
    console.error('Source icon JPEG not found at:', sourcePath);
    return;
  }

  const targets = [
    { path: path.resolve(__dirname, '../public/pwa-512x512.png'), size: 512, scale: 0.88 },
    { path: path.resolve(__dirname, '../public/pwa-192x192.png'), size: 192, scale: 0.88 },
    { path: path.resolve(__dirname, '../public/pwa-maskable-512x512.png'), size: 512, scale: 0.76 },
    { path: path.resolve(__dirname, '../public/apple-touch-icon.png'), size: 180, scale: 0.88 },
    { path: path.resolve(__dirname, '../public/favicon.ico'), size: 64, scale: 0.92 },
    { path: path.resolve(__dirname, '../favicon.ico'), size: 64, scale: 0.92 },
  ];

  for (const t of targets) {
    const innerSize = Math.round(t.size * t.scale);
    const logoBuffer = await sharp(sourcePath)
      .resize(innerSize, innerSize, {
        fit: 'contain',
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      })
      .png()
      .toBuffer();

    await sharp({
      create: {
        width: t.size,
        height: t.size,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      },
    })
      .composite([{ input: logoBuffer, gravity: 'center' }])
      .png()
      .toFile(t.path);
    console.log(`Generated valid PNG icon: ${t.path} (${t.size}x${t.size})`);
  }
}

convertIcons().catch((err) => {
  console.error('Failed to convert icons:', err);
  process.exit(1);
});
