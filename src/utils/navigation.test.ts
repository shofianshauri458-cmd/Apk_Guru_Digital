import assert from 'node:assert/strict';
import test from 'node:test';
import type { NavSection } from '../types';
import {
  NAV_LABELS,
  canAccessNavSection,
  peekBackTarget,
  pickMobileDockSecondaryTarget,
  popNavHistory,
  pushNavHistory,
  resolveSafeNavSection,
} from './navigation.ts';

const ALL_VISIBLE = new Set<NavSection>(Object.keys(NAV_LABELS) as NavSection[]);

test('pushNavHistory skips no-op navigation and consecutive duplicates while capping size', () => {
  assert.deepEqual(pushNavHistory([], 'dashboard', 'dashboard'), []);

  const h1 = pushNavHistory([], 'dashboard', 'students');
  assert.deepEqual(h1, ['dashboard']);

  // Duplicate tail check
  assert.deepEqual(pushNavHistory(h1, 'dashboard', 'grades'), ['dashboard']);

  const h2 = pushNavHistory(h1, 'students', 'grades');
  assert.deepEqual(h2, ['dashboard', 'students']);

  const capped = pushNavHistory(['dashboard', 'school', 'users'], 'teachers', 'students', 3);
  assert.deepEqual(capped, ['school', 'users', 'teachers']);
});

test('popNavHistory navigates back through stack and skips hidden or current sections', () => {
  const restricted = new Set<NavSection>(['dashboard', 'attendance', 'settings']);
  const first = popNavHistory(['dashboard', 'users', 'students'], 'settings', restricted);
  assert.equal(first.target, 'dashboard');
  assert.deepEqual(first.nextHistory, []);

  const chain = popNavHistory(['dashboard', 'attendance'], 'settings', restricted);
  assert.equal(chain.target, 'attendance');
  assert.deepEqual(chain.nextHistory, ['dashboard']);

  const second = popNavHistory(chain.nextHistory, chain.target!, restricted);
  assert.equal(second.target, 'dashboard');
  assert.deepEqual(second.nextHistory, []);
});

test('popNavHistory falls back to dashboard when deep section has empty stack and returns null at root', () => {
  assert.deepEqual(popNavHistory([], 'grades', ALL_VISIBLE), {
    target: 'dashboard',
    nextHistory: [],
  });
  assert.deepEqual(popNavHistory([], 'dashboard', ALL_VISIBLE), {
    target: null,
    nextHistory: [],
  });
  assert.equal(peekBackTarget(['dashboard'], 'teachers', ALL_VISIBLE), 'dashboard');
  assert.equal(peekBackTarget([], 'dashboard', ALL_VISIBLE), null);
});

test('settings section is strictly restricted to admin and never picked by mobile dock for non-admin', () => {
  assert.equal(canAccessNavSection('settings', true, true), true);
  assert.equal(canAccessNavSection('settings', false, true), false);
  assert.equal(canAccessNavSection('grades', false, true), true);

  const guruVisible = new Set<NavSection>(['dashboard', 'master-data', 'reports']);
  assert.equal(resolveSafeNavSection('settings', guruVisible), 'dashboard');
  assert.deepEqual(pickMobileDockSecondaryTarget(guruVisible), {
    target: 'reports',
    label: 'Laporan',
    kind: 'reports',
  });

  const minimalGuruVisible = new Set<NavSection>(['dashboard', 'master-data']);
  assert.deepEqual(pickMobileDockSecondaryTarget(minimalGuruVisible), {
    target: 'master-data',
    label: 'Master',
    kind: 'master-data',
  });
});
