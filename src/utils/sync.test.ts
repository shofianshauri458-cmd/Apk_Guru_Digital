import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeedDatabase } from '../data/seed';
import {
  computeDatabaseContentHash,
  mergeSchoolUsersWithLocalAuth,
  shouldAcceptRemoteSnapshot,
  toFirestoreDocId,
} from './sync';

test('toFirestoreDocId preserves valid IDs and safely encodes IDs with slashes or spaces', () => {
  assert.equal(toFirestoreDocId('SIS-1001_2026-12-16'), 'SIS-1001_2026-12-16');

  const gradeId = 'SIS-1001_Bahasa Indonesia_2026/2027_Ganjil';
  const encoded = toFirestoreDocId(gradeId);
  assert.match(encoded, /^[a-zA-Z0-9_-]{1,120}$/);
  assert.equal(encoded.includes('/'), false);
  assert.equal(encoded.includes(' '), false);
  assert.equal(encoded, toFirestoreDocId(gradeId));

  const otherEncoded = toFirestoreDocId('SIS-1001_Bahasa_Indonesia_2026_2027_Ganjil');
  assert.notEqual(encoded, otherEncoded);
});

test('computeDatabaseContentHash ignores transient sync metadata and detects business data changes', () => {
  const db1 = createSeedDatabase();
  const hash1 = computeDatabaseContentHash(db1);

  const db2 = {
    ...db1,
    pendingSyncCount: 5,
    lastSyncedAt: '2026-12-20T00:00:00.000Z',
    school: {
      ...db1.school,
      version: 99,
      updatedAt: '2026-12-20T00:00:00.000Z',
    },
    users: db1.users.map((u) => ({ ...u, lastLoginAt: '2026-12-20T00:00:00.000Z' })),
  };
  assert.equal(computeDatabaseContentHash(db2), hash1);

  const db3 = {
    ...db1,
    students: [
      ...db1.students,
      {
        ...db1.students[0],
        id: 'SIS-9999',
        fullName: 'Siswa Baru',
      },
    ],
  };
  assert.notEqual(computeDatabaseContentHash(db3), hash1);
});

test('shouldAcceptRemoteSnapshot avoids echo loops and accepts remote edits cleanly', () => {
  assert.equal(
    shouldAcceptRemoteSnapshot({
      localHash: 'abc',
      remoteHash: 'abc',
      localRevision: 2,
      remoteRevision: 3,
      localPendingSyncCount: 0,
      isLocalSeedUnmodified: false,
      remoteDeviceId: 'DEV-OTHER',
      localDeviceId: 'DEV-ME',
    }),
    false,
  );

  assert.equal(
    shouldAcceptRemoteSnapshot({
      localHash: 'abc',
      remoteHash: 'def',
      localRevision: 1,
      remoteRevision: 2,
      localPendingSyncCount: 0,
      isLocalSeedUnmodified: true,
      remoteDeviceId: 'DEV-LAPTOP',
      localDeviceId: 'DEV-HP',
    }),
    true,
  );

  assert.equal(
    shouldAcceptRemoteSnapshot({
      localHash: 'abc',
      remoteHash: 'def',
      localRevision: 5,
      remoteRevision: 4,
      localPendingSyncCount: 2,
      isLocalSeedUnmodified: false,
      remoteDeviceId: 'DEV-LAPTOP',
      localDeviceId: 'DEV-HP',
    }),
    false,
  );
});

test('mergeSchoolUsersWithLocalAuth preserves local credential hashes and bootstrap admins', () => {
  const seed = createSeedDatabase();
  const remoteUsers = seed.users
    .filter((u) => u.role === 'guru')
    .map(({ passwordHash: _ph, passwordSalt: _ps, ...rest }) => ({
      ...rest,
      fullName: `${rest.fullName} (Updated)`,
    }));

  const merged = mergeSchoolUsersWithLocalAuth(remoteUsers, seed.users, seed.users);
  const guru1 = merged.find((u) => u.id === 'USR-GURU-1');
  assert.equal(guru1?.fullName, 'Budi Santoso, S.Pd., M.Mat. (Updated)');
  assert.equal(guru1?.passwordHash, seed.users.find((u) => u.id === 'USR-GURU-1')?.passwordHash);
  assert.ok(merged.some((u) => u.email === 'shofianshauri458@gmail.com' && u.role === 'admin'));
});
