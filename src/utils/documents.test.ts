import test from 'node:test';
import assert from 'node:assert/strict';
import { blobToBase64, executeDownloadWithDeps, sanitizeFileName, sanitizeHtmlPreview } from './documents';

test('sanitizeFileName removes unsafe path characters while keeping readable extensions', () => {
  assert.equal(sanitizeFileName('Template / Modul: Ajar?.docx'), 'Template___Modul__Ajar_.docx');
  assert.equal(sanitizeFileName('Export_students_2026-2027.xlsx'), 'Export_students_2026-2027.xlsx');
  assert.equal(sanitizeFileName('   '), 'dokumen');
});

test('sanitizeHtmlPreview strips scripts, iframes, inline event handlers, and javascript URIs', () => {
  const dirty =
    '<p>Materi <strong>Aljabar</strong></p><script>alert(1)</script><iframe src="https://evil.test"></iframe><a href="javascript:alert(2)" onclick="steal()">Klik</a><img src="x" onerror="xss()" />';
  const clean = sanitizeHtmlPreview(dirty);
  assert.equal(clean.includes('<script'), false);
  assert.equal(clean.includes('<iframe'), false);
  assert.equal(clean.includes('onclick'), false);
  assert.equal(clean.includes('onerror'), false);
  assert.equal(clean.includes('javascript:'), false);
  assert.equal(clean.includes('<strong>Aljabar</strong>'), true);
});

test('blobToBase64 encodes UTF-8 and binary blobs accurately', async () => {
  const textBlob = new Blob(['Halo SMA 1 Cilamaya'], { type: 'text/plain' });
  const encodedText = await blobToBase64(textBlob);
  assert.equal(Buffer.from(encodedText, 'base64').toString('utf8'), 'Halo SMA 1 Cilamaya');

  const binaryBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00, 0x7f]);
  const binBlob = new Blob([binaryBytes], { type: 'application/octet-stream' });
  const encodedBin = await blobToBase64(binBlob);
  assert.deepEqual(Array.from(Buffer.from(encodedBin, 'base64')), Array.from(binaryBytes));
});

test('executeDownloadWithDeps writes to Documents + Cache and invokes native Share inside APK', async () => {
  const calls: string[] = [];
  const blob = new Blob(['test,csv,row'], { type: 'text/csv' });

  const result = await executeDownloadWithDeps(
    blob,
    'Template Siswa.csv',
    {
      isNativePlatform: () => true,
      writeDocumentsFile: async (name, data) => {
        calls.push(`docs:${name}:${data.length > 0}`);
        return `file:///storage/emulated/0/Documents/GURU-ADMIN-PRO/${name}`;
      },
      writeCacheFile: async (name, data) => {
        calls.push(`cache:${name}:${data.length > 0}`);
        return `file:///data/user/0/id.sch.guruadminpro.app/cache/${name}`;
      },
      shareFile: async ({ fileName, uri }) => {
        calls.push(`share:${fileName}:${uri}`);
      },
    },
    () => {
      calls.push('web-fallback-should-not-run');
    }
  );

  assert.equal(result.ok, true);
  assert.equal(result.mode, 'native');
  assert.equal(result.fileName, 'Template_Siswa.csv');
  assert.equal(result.savedLocation, 'Documents/GURU-ADMIN-PRO/Template_Siswa.csv');
  assert.deepEqual(calls, [
    'docs:Template_Siswa.csv:true',
    'cache:Template_Siswa.csv:true',
    'share:Template_Siswa.csv:file:///data/user/0/id.sch.guruadminpro.app/cache/Template_Siswa.csv',
  ]);
});

test('executeDownloadWithDeps falls back to Cache + Share if Documents write fails and handles Share cancel gracefully', async () => {
  const blob = new Blob(['pdf-bytes'], { type: 'application/pdf' });

  const result = await executeDownloadWithDeps(blob, 'Laporan_A.pdf', {
    isNativePlatform: () => true,
    writeDocumentsFile: async () => {
      throw new Error('Scoped storage permission denied');
    },
    writeCacheFile: async (name) => `file:///cache/${name}`,
    shareFile: async () => {
      throw new Error('Share canceled');
    },
  });

  assert.equal(result.ok, true);
  assert.equal(result.mode, 'native');
  assert.equal(result.fileName, 'Laporan_A.pdf');
  assert.equal(result.savedLocation, 'file:///cache/Laporan_A.pdf');
});

test('executeDownloadWithDeps uses web downloader when not running in native APK', async () => {
  let webCalledWith = '';
  const blob = new Blob(['{}'], { type: 'application/json' });

  const result = await executeDownloadWithDeps(
    blob,
    'Backup_2026.json',
    {
      isNativePlatform: () => false,
      writeCacheFile: async () => {
        throw new Error('Native should not be called on web');
      },
      shareFile: async () => {
        throw new Error('Native should not be called on web');
      },
    },
    (_b, name) => {
      webCalledWith = name;
    }
  );

  assert.equal(result.ok, true);
  assert.equal(result.mode, 'web');
  assert.equal(webCalledWith, 'Backup_2026.json');
});
