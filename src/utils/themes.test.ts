import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APP_THEMES,
  DEFAULT_APP_THEME_ID,
  getAppTheme,
  isValidAppThemeId,
  resolveAppThemeId,
} from './themes';

test('APP_THEMES contains distinct IDs with Biru Akademik default', () => {
  const ids = APP_THEMES.map((t) => t.id);
  assert.equal(new Set(ids).size, APP_THEMES.length);
  assert.equal(DEFAULT_APP_THEME_ID, 'azure');
  assert.ok(ids.includes('azure'));
  assert.ok(ids.includes('emerald'));
  assert.ok(ids.includes('indigo'));
});

test('resolveAppThemeId falls back safely on unknown or empty theme IDs', () => {
  assert.equal(isValidAppThemeId('emerald'), true);
  assert.equal(isValidAppThemeId('unknown-theme'), false);
  assert.equal(resolveAppThemeId('rose'), 'rose');
  assert.equal(resolveAppThemeId('invalid'), DEFAULT_APP_THEME_ID);
  assert.equal(resolveAppThemeId(null), DEFAULT_APP_THEME_ID);
});

test('getAppTheme returns complete metadata for each theme', () => {
  const theme = getAppTheme('amber');
  assert.equal(theme.id, 'amber');
  assert.equal(theme.name, 'Emas Nusantara');
  assert.ok(theme.previewFrom.startsWith('#'));
  assert.ok(theme.previewTo.startsWith('#'));
});
