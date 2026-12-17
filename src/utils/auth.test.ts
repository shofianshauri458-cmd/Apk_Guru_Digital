import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findUserByIdentifier,
  FULL_ADMIN_PERMISSIONS,
  generateInvitationCode,
  generateSalt,
  hashPassword,
  normalizeInvitationCode,
  reconcileAdminAccounts,
  resolveInitialSessionUserId,
  validatePortalUser,
  verifyUserPassword,
} from './auth';
import { createSeedDatabase } from '../data/seed';
import type { UserAccount } from '../types';

test('seed admin credentials authenticate smoothly via email, username, NIP, and phone', async () => {
  const seed = createSeedDatabase();

  for (const id of [
    'admin',
    'ADMIN',
    'admin@sman1nusantara.sch.id',
    'anindiramyshafauziyyah@gmail.com',
    'shofianshauri458@gmail.com',
    'shofian',
    'admin.utama',
    '197901012005011001',
    '081122334455',
  ]) {
    const user = findUserByIdentifier(seed.users, id);
    assert.ok(user, `Expected admin user for identifier "${id}"`);
    assert.equal(user.role, 'admin');
    assert.equal(user.status, 'active');
    const ok = await verifyUserPassword(user, 'Admin123!');
    assert.equal(ok, true, `Expected password Admin123! to verify for "${id}"`);
  }

  const admin = findUserByIdentifier(seed.users, 'admin');
  assert.ok(admin);
  assert.equal(await verifyUserPassword(admin, 'wrongpass'), false);
});

test('hashPassword and verifyUserPassword work consistently for newly updated passwords', async () => {
  const seed = createSeedDatabase();
  const admin = findUserByIdentifier(seed.users, 'admin')!;
  const salt = generateSalt();
  const hash = await hashPassword('NewAdminPass99!', salt);

  const updatedAdmin: UserAccount = { ...admin, passwordHash: hash, passwordSalt: salt };
  assert.equal(await verifyUserPassword(updatedAdmin, 'NewAdminPass99!'), true);
  assert.equal(await verifyUserPassword(updatedAdmin, 'Admin123!'), false);
});

test('findUserByIdentifier prefers active accounts when duplicates exist', () => {
  const seed = createSeedDatabase();
  const admin = findUserByIdentifier(seed.users, 'admin')!;
  const inactiveDup: UserAccount = {
    ...admin,
    id: 'USR-OLD-DUP',
    status: 'inactive',
  };
  const found = findUserByIdentifier([inactiveDup, ...seed.users], 'admin');
  assert.equal(found?.id, admin.id);
  assert.equal(found?.status, 'active');
});

test('reconcileAdminAccounts restores missing or deactivated/corrupted admin accounts', () => {
  const seed = createSeedDatabase();
  const guruOnly = seed.users.filter((u) => u.role === 'guru');

  const restoredFromGuruOnly = reconcileAdminAccounts(guruOnly, seed.users);
  const restoredAdmin = findUserByIdentifier(restoredFromGuruOnly, 'admin');
  const restoredOwner = findUserByIdentifier(restoredFromGuruOnly, 'anindiramyshafauziyyah@gmail.com');
  assert.ok(restoredAdmin);
  assert.ok(restoredOwner);
  assert.equal(restoredAdmin.status, 'active');
  assert.equal(restoredOwner.status, 'active');

  // If all admins in persisted storage were deactivated or lost username/hash, reconcile fixes them
  const corruptedAdmins = seed.users.map((u) =>
    u.role === 'admin'
      ? {
          ...u,
          status: 'inactive' as const,
          username: '',
          passwordHash: '',
          permissions: { ...FULL_ADMIN_PERMISSIONS, canManageUsers: false },
        }
      : u
  );
  const repaired = reconcileAdminAccounts(corruptedAdmins, seed.users);
  const repairedAdmin = findUserByIdentifier(repaired, 'admin')!;
  assert.equal(repairedAdmin.status, 'active');
  assert.ok(repairedAdmin.passwordHash.length > 0);
  assert.equal(repairedAdmin.permissions.canManageUsers, true);
});

test('resolveInitialSessionUserId validates active users, autostart, and rejects stale/inactive sessions', () => {
  const seed = createSeedDatabase();
  const admin = findUserByIdentifier(seed.users, 'admin')!;
  const pending = findUserByIdentifier(seed.users, 'nadia.kusuma')!;

  // Autostart returns active admin
  assert.equal(resolveInitialSessionUserId(seed.users, null, null, '1'), admin.id);

  // Valid localStorage session
  assert.equal(
    resolveInitialSessionUserId(seed.users, JSON.stringify({ userId: admin.id, remember: true }), null, null),
    admin.id
  );

  // Valid sessionStorage fallback when localStorage is empty
  assert.equal(
    resolveInitialSessionUserId(seed.users, null, JSON.stringify({ userId: admin.id, remember: false }), null),
    admin.id
  );

  // Stale or pending userId in localStorage falls back or returns null
  assert.equal(
    resolveInitialSessionUserId(seed.users, JSON.stringify({ userId: pending.id }), null, null),
    null
  );
  assert.equal(
    resolveInitialSessionUserId(seed.users, '{broken-json', JSON.stringify({ userId: admin.id }), null),
    admin.id
  );
  assert.equal(
    resolveInitialSessionUserId(seed.users, JSON.stringify({ userId: 'NON-EXISTENT' }), null, null),
    null
  );
});

test('validatePortalUser strictly separates admin and guru accounts and checks account status', () => {
  const seed = createSeedDatabase();
  const admin = findUserByIdentifier(seed.users, 'admin', 'admin');
  const guru = findUserByIdentifier(seed.users, 'budi.santoso', 'guru');
  const pendingGuru = findUserByIdentifier(seed.users, 'nadia.kusuma', 'guru');

  assert.equal(validatePortalUser(admin, 'admin').ok, true);
  assert.equal(validatePortalUser(guru, 'guru').ok, true);

  const adminInGuruPortal = validatePortalUser(admin, 'guru');
  assert.equal(adminInGuruPortal.ok, false);
  if (!adminInGuruPortal.ok) {
    assert.equal(adminInGuruPortal.reason, 'wrong-portal');
  }

  const guruInAdminPortal = validatePortalUser(guru, 'admin');
  assert.equal(guruInAdminPortal.ok, false);
  if (!guruInAdminPortal.ok) {
    assert.equal(guruInAdminPortal.reason, 'wrong-portal');
  }

  const pendingCheck = validatePortalUser(pendingGuru, 'guru');
  assert.equal(pendingCheck.ok, false);
  if (!pendingCheck.ok) {
    assert.equal(pendingCheck.reason, 'pending');
  }

  const missingCheck = validatePortalUser(undefined, 'admin');
  assert.equal(missingCheck.ok, false);
  if (!missingCheck.ok) {
    assert.equal(missingCheck.reason, 'not-found');
  }
});

test('normalizeInvitationCode and generateInvitationCode format teacher invite codes cleanly', () => {
  assert.equal(normalizeInvitationCode('  cilamaya 2026  '), 'CILAMAYA-2026');
  const code = generateInvitationCode('SMA NEGERI 1 CILAMAYA');
  assert.match(code, /^CILAMAYA-\d{4}$/);
  assert.match(generateInvitationCode(''), /^GURU-\d{4}$/);
});
