import type { AppDatabase, UserAccount } from '../types';
import { reconcileAdminAccounts } from './auth';

const DEVICE_ID_STORAGE_KEY = 'guru_admin_pro_device_id_v1';

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'DEV-SERVER';
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const rand = Math.random().toString(36).slice(2, 10).toUpperCase();
    const time = Date.now().toString(36).toUpperCase();
    const created = `DEV-${time}-${rand}`;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return `DEV-${Date.now().toString(36).toUpperCase()}`;
  }
}

function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 2654435761);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/**
 * Converts any application record ID (which may contain spaces or '/' like
 * 'SIS-1001_Bahasa Indonesia_2026/2027_Ganjil') into a deterministic,
 * Firestore-safe document ID matching ^[a-zA-Z0-9_-]+$ and length <= 120.
 */
export function toFirestoreDocId(rawId: string): string {
  const trimmed = rawId.trim();
  if (/^[a-zA-Z0-9_-]{1,120}$/.test(trimmed)) {
    return trimmed;
  }
  const safePrefix = trimmed
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96);
  const hash = fnv1aHex(trimmed).slice(0, 12);
  return safePrefix ? `${safePrefix}__${hash}` : `DOC__${hash}`;
}

/**
 * Computes a deterministic fingerprint over all business data in AppDatabase.
 * Excludes transient sync/session metadata (pendingSyncCount, lastSyncedAt,
 * users[].lastLoginAt, school.version, school.updatedAt) so metadata-only
 * refreshes never trigger echo pushes.
 */
export function computeDatabaseContentHash(db: AppDatabase): string {
  const normalized = {
    school: {
      id: db.school.id,
      name: db.school.name,
      npsn: db.school.npsn,
      nss: db.school.nss,
      level: db.school.level,
      status: db.school.status,
      address: db.school.address,
      village: db.school.village,
      district: db.school.district,
      city: db.school.city,
      province: db.school.province,
      postalCode: db.school.postalCode,
      email: db.school.email,
      phone: db.school.phone,
      website: db.school.website,
      principalName: db.school.principalName,
      principalNip: db.school.principalNip,
      activeYear: db.school.activeYear,
      activeSemester: db.school.activeSemester,
      logoUrl: db.school.logoUrl,
      invitationCode: db.school.invitationCode,
      gradingFormula: db.school.gradingFormula,
      subjects: db.school.subjects,
      attendanceLateNoteRequired: db.school.attendanceLateNoteRequired,
      reportFooterCity: db.school.reportFooterCity,
      reportSignature: db.school.reportSignature ?? null,
    },
    users: [...db.users]
      .map((u) => ({
        id: u.id,
        fullName: u.fullName,
        email: u.email,
        nip: u.nip,
        phone: u.phone,
        username: u.username,
        role: u.role,
        status: u.status,
        teacherId: u.teacherId ?? '',
        permissions: u.permissions,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    teachers: [...db.teachers].sort((a, b) => a.id.localeCompare(b.id)),
    classes: [...db.classes].sort((a, b) => a.id.localeCompare(b.id)),
    waliKelasHistory: [...(db.waliKelasHistory ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
    extracurricularAssignments: [...(db.extracurricularAssignments ?? [])].sort((a, b) =>
      a.id.localeCompare(b.id),
    ),
    extracurricularGrades: [...(db.extracurricularGrades ?? [])].sort((a, b) =>
      a.id.localeCompare(b.id),
    ),
    students: [...db.students].sort((a, b) => a.id.localeCompare(b.id)),
    attendance: [...db.attendance].sort((a, b) => a.id.localeCompare(b.id)),
    grades: [...db.grades].sort((a, b) => a.id.localeCompare(b.id)),
    lessonDocuments: [...db.lessonDocuments]
      .map((d) => ({
        id: d.id,
        title: d.title,
        category: d.category,
        academicYear: d.academicYear,
        semester: d.semester,
        subject: d.subject,
        teacherId: d.teacherId,
        teacherName: d.teacherName,
        fileName: d.fileName,
        fileType: d.fileType,
        fileSizeKb: d.fileSizeKb,
        contentText: d.contentText,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  };

  return fnv1aHex(JSON.stringify(normalized));
}

export type RemoteSyncUser = Omit<UserAccount, 'passwordHash' | 'passwordSalt'>;

/**
 * Merges synced user accounts from Firestore (which intentionally omit
 * passwordHash/passwordSalt) with existing local credential hashes so local
 * email/password login continues working across syncs.
 */
export function mergeSchoolUsersWithLocalAuth(
  remoteUsers: RemoteSyncUser[],
  localUsers: UserAccount[],
  seedUsers: UserAccount[],
): UserAccount[] {
  const byId = new Map(localUsers.map((u) => [u.id, u]));
  const byEmail = new Map(
    localUsers.map((u) => [(u.email ?? '').trim().toLowerCase(), u]),
  );
  const seedByEmail = new Map(
    seedUsers.map((u) => [(u.email ?? '').trim().toLowerCase(), u]),
  );

  const merged: UserAccount[] = remoteUsers.map((ru) => {
    const emailNorm = (ru.email ?? '').trim().toLowerCase();
    const localMatch = byId.get(ru.id) ?? byEmail.get(emailNorm);
    const seedMatch = seedByEmail.get(emailNorm);
    return {
      ...ru,
      passwordHash: localMatch?.passwordHash || seedMatch?.passwordHash || '',
      passwordSalt: localMatch?.passwordSalt || seedMatch?.passwordSalt || '',
      lastLoginAt: localMatch?.lastLoginAt ?? ru.lastLoginAt,
    };
  });

  return reconcileAdminAccounts(merged, seedUsers);
}

export interface RemoteAcceptCheckParams {
  localHash: string;
  remoteHash: string;
  localRevision: number;
  remoteRevision: number;
  localPendingSyncCount: number;
  isLocalSeedUnmodified: boolean;
  remoteDeviceId?: string;
  localDeviceId: string;
}

export function shouldAcceptRemoteSnapshot(params: RemoteAcceptCheckParams): boolean {
  if (!params.remoteHash || params.remoteHash === params.localHash) {
    return false;
  }
  if (
    params.remoteDeviceId &&
    params.remoteDeviceId === params.localDeviceId &&
    params.localRevision >= params.remoteRevision
  ) {
    return false;
  }
  if (params.isLocalSeedUnmodified && params.localPendingSyncCount === 0) {
    return true;
  }
  if (params.remoteRevision > params.localRevision) {
    return true;
  }
  if (params.localPendingSyncCount === 0) {
    return true;
  }
  return false;
}
