import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAdiRegistrationTemplate, copyTextToClipboard } from './clipboard';

test('buildAdiRegistrationTemplate produces valid commented properties content', () => {
  const output = buildAdiRegistrationTemplate({
    packageId: 'id.sch.guruadminpro.app',
    sha256Fingerprint: 'AA:BB:CC:DD',
  });

  assert.match(output, /Package Name\s*:\s*id\.sch\.guruadminpro\.app/);
  assert.match(output, /SHA-256\s*:\s*AA:BB:CC:DD/);
  assert.match(output, /^id\.sch\.guruadminpro\.app=/m);
});

test('copyTextToClipboard returns false on empty string', async () => {
  const result = await copyTextToClipboard('');
  assert.equal(result, false);
});

test('copyTextToClipboard uses navigator.clipboard when available', async () => {
  const prevNavigator = globalThis.navigator;
  let written = '';
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        writeText: async (txt: string) => {
          written = txt;
        },
      },
    },
  });

  try {
    const ok = await copyTextToClipboard('Rahasia123!');
    assert.equal(ok, true);
    assert.equal(written, 'Rahasia123!');
  } finally {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: prevNavigator,
    });
  }
});

test('copyTextToClipboard falls back to document.execCommand when clipboard API rejects', async () => {
  const prevNavigator = globalThis.navigator;
  const prevDocument = globalThis.document;

  let removed = false;
  let selectedRange: [number, number] | null = null;
  const fakeTextarea = {
    value: '',
    style: {} as Record<string, string>,
    setAttribute: () => {},
    focus: () => {},
    select: () => {},
    setSelectionRange: (start: number, end: number) => {
      selectedRange = [start, end];
    },
    remove: () => {
      removed = true;
    },
  };

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        writeText: async () => {
          throw new Error('Clipboard permission denied in iframe');
        },
      },
    },
  });

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      activeElement: null,
      body: {
        appendChild: () => {},
      },
      createElement: () => fakeTextarea,
      execCommand: (cmd: string) => cmd === 'copy',
    },
  });

  try {
    const ok = await copyTextToClipboard('KeystorePass!99');
    assert.equal(ok, true);
    assert.equal(fakeTextarea.value, 'KeystorePass!99');
    assert.deepEqual(selectedRange, [0, 'KeystorePass!99'.length]);
    assert.equal(removed, true);
  } finally {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: prevNavigator,
    });
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: prevDocument,
    });
  }
});
