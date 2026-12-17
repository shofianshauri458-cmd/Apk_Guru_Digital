import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeedDatabase } from '../data/seed';
import {
  buildAppsScriptTabsPayload,
  buildMasterSheetValues,
  buildSafeSpreadsheetUrl,
  chunkString,
  extractSpreadsheetId,
  generateMasterAppsScriptCode,
  isSafeSpreadsheetUrl,
  isValidAppsScriptWebAppUrl,
  MASTER_TABS,
  parseMasterSnapshotRows,
  SNAPSHOT_CHUNK_SIZE,
} from './googleSheetsMaster';

test('extractSpreadsheetId parses valid Google Spreadsheet URLs and raw IDs and rejects invalid values', () => {
  const url = 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0';
  assert.equal(extractSpreadsheetId(url), '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms');
  assert.equal(
    extractSpreadsheetId('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'),
    '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'
  );
  assert.equal(extractSpreadsheetId('https://evil.com/?q=abc'), null);
  assert.equal(extractSpreadsheetId('short'), null);
  assert.equal(extractSpreadsheetId(''), null);
});

test('buildSafeSpreadsheetUrl and isSafeSpreadsheetUrl enforce Google Sheets origin', () => {
  const safe = buildSafeSpreadsheetUrl('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms');
  assert.equal(isSafeSpreadsheetUrl(safe), true);
  assert.equal(isSafeSpreadsheetUrl('javascript:alert(1)'), false);
  assert.equal(isSafeSpreadsheetUrl('https://evil.example/spreadsheets/d/123'), false);
});

test('chunkString splits strings cleanly within per-cell limits', () => {
  const payload = 'A'.repeat(SNAPSHOT_CHUNK_SIZE * 2 + 123);
  const chunks = chunkString(payload, SNAPSHOT_CHUNK_SIZE);
  assert.equal(chunks.length, 3);
  assert.equal(chunks.join(''), payload);
});

test('buildMasterSheetValues excludes passwordHash/salt from readable Pengguna tab and round-trips MasterSnapshot', () => {
  const db = createSeedDatabase();
  const syncedAt = '2026-12-12T10:00:00.000Z';
  const ranges = buildMasterSheetValues(db, 'Laptop / Desktop', syncedAt);

  const usersTab = ranges.find((r) => r.range.includes(MASTER_TABS.USERS));
  assert.ok(usersTab, 'Pengguna tab should exist');
  const usersText = JSON.stringify(usersTab.values);
  for (const u of db.users) {
    assert.equal(usersText.includes(u.passwordHash), false, 'passwordHash must never be exposed in Pengguna sheet');
    assert.equal(usersText.includes(u.passwordSalt), false, 'passwordSalt must never be exposed in Pengguna sheet');
  }

  const snapshotTab = ranges.find((r) => r.range.includes(MASTER_TABS.SNAPSHOT));
  assert.ok(snapshotTab, 'MasterSnapshot tab should exist');

  const restored = parseMasterSnapshotRows(snapshotTab.values);
  assert.equal(restored.syncedAt, syncedAt);
  assert.equal(restored.deviceLabel, 'Laptop / Desktop');
  const parsedDb = JSON.parse(restored.jsonText);
  assert.equal(parsedDb.school.name, db.school.name);
  assert.equal(parsedDb.students.length, db.students.length);
  assert.equal(parsedDb.teachers.length, db.teachers.length);
  assert.equal(parsedDb.grades.length, db.grades.length);
});

test('parseMasterSnapshotRows rejects incomplete chunks', () => {
  assert.throws(
    () =>
      parseMasterSnapshotRows([
        ['CHUNK_INDEX', 'TOTAL_CHUNKS', 'SYNCED_AT', 'DEVICE', 'PAYLOAD_CHUNK'],
        [0, 2, '2026-12-12T10:00:00.000Z', 'HP', '{"school":{}'],
      ]),
    /tidak lengkap/i
  );
});

test('Apps Script Bridge URL validator, tab payload builder, and script generator work accurately', () => {
  assert.equal(
    isValidAppsScriptWebAppUrl('https://script.google.com/macros/s/AKfycbx1234567890abcdef/exec'),
    true
  );
  assert.equal(isValidAppsScriptWebAppUrl('https://evil.com/macros/s/abc123/exec'), false);
  assert.equal(isValidAppsScriptWebAppUrl('http://script.google.com/macros/s/AKfycbx1234567890abcdef/exec'), false);

  const db = createSeedDatabase();
  const tabs = buildAppsScriptTabsPayload(db, 'HP / Mobile');
  assert.equal(tabs.length, Object.keys(MASTER_TABS).length);
  assert.ok(tabs.some((t) => t.tabName === MASTER_TABS.SNAPSHOT && t.values.length >= 2));

  const code = generateMasterAppsScriptCode();
  assert.ok(code.includes('function doGet(e)'));
  assert.ok(code.includes('function doPost(e)'));
  assert.ok(code.includes(MASTER_TABS.SNAPSHOT));
});
