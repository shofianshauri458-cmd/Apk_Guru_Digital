import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import { createSeedDatabase } from '../data/seed';
import type {
  AppDatabase,
  AttendanceRecord,
  ExtracurricularAssignment,
  ExtracurricularGradeRecord,
  GradeRecord,
  LessonDocument,
  SchoolClass,
  SchoolIdentity,
  Student,
  Teacher,
  UserAccount,
  WaliKelasAssignment,
} from '../types';
import { detectDeviceLabel } from './googleSheetsMaster';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  computeDatabaseContentHash,
  mergeSchoolUsersWithLocalAuth,
  toFirestoreDocId,
  type RemoteSyncUser,
} from '../utils/sync';

export const BOOTSTRAP_ADMIN_EMAILS = new Set([
  'shofianshauri458@gmail.com',
  'anindiramyshafauziyyah@gmail.com',
]);

export interface SyncedStateTracker {
  docs: Map<string, string>;
  owners: Map<string, string>;
  schoolOwnerId: string | null;
  schoolExists: boolean;
  syncRevision: number;
}

export function createEmptySyncTracker(): SyncedStateTracker {
  return {
    docs: new Map(),
    owners: new Map(),
    schoolOwnerId: null,
    schoolExists: false,
    syncRevision: 0,
  };
}

function clamp(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.length <= maxLen ? value : value.slice(0, maxLen);
}

function nonEmpty(value: unknown, fallback: string, maxLen: number): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  const chosen = trimmed || fallback;
  return chosen.length <= maxLen ? chosen : chosen.slice(0, maxLen);
}

function isFirestoreId(value: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(value);
}

function timestampToIso(value: unknown, fallback = new Date().toISOString()): string {
  if (typeof value === 'string' && value.trim()) return value;
  if (value && typeof value === 'object' && 'toDate' in value) {
    try {
      const d = (value as { toDate: () => Date }).toDate();
      if (d instanceof Date && !Number.isNaN(d.getTime())) {
        return d.toISOString();
      }
    } catch {
      // ignore
    }
  }
  return fallback;
}

export function isBootstrapAdminEmail(email: string | null | undefined): boolean {
  const norm = (email ?? '').trim().toLowerCase();
  return Boolean(norm && BOOTSTRAP_ADMIN_EMAILS.has(norm));
}

export async function checkIsFirebaseAdmin(fbUser: FirebaseUser | null): Promise<boolean> {
  if (!fbUser || !fbUser.emailVerified) return false;
  if (isBootstrapAdminEmail(fbUser.email)) return true;
  if (!db) return false;
  try {
    const snap = await getDoc(doc(db, 'admins', fbUser.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function ensureFirebaseUserMembership(
  fbUser: FirebaseUser,
  schoolId: string,
  localUsers: UserAccount[],
): Promise<{ isAdmin: boolean; isActiveMember: boolean; matchedAccount: RemoteSyncUser | null }> {
  const isAdmin = await checkIsFirebaseAdmin(fbUser);
  if (!db || !fbUser.emailVerified || !fbUser.email) {
    return { isAdmin, isActiveMember: isAdmin, matchedAccount: null };
  }

  const emailNorm = fbUser.email.trim().toLowerCase();
  let matchedRemote: RemoteSyncUser | null = null;

  try {
    const q = query(
      collection(db, 'schoolUsers'),
      where('email', '==', emailNorm),
      limit(5),
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      const data = d.data();
      if ((data.email ?? '').toString().trim().toLowerCase() === emailNorm) {
        matchedRemote = docToSchoolUser(data);
        break;
      }
    }
  } catch {
    // Fallback to local users if query fails before initial sync
  }

  const localMatch =
    localUsers.find((u) => u.email.trim().toLowerCase() === emailNorm && u.status === 'active') ??
    localUsers.find((u) => u.email.trim().toLowerCase() === emailNorm);

  const resolvedStatus = isAdmin
    ? 'active'
    : matchedRemote?.status ?? (localMatch?.status === 'active' ? 'pending' : localMatch?.status ?? 'pending');

  const userRef = doc(db, 'users', fbUser.uid);
  try {
    const existingSnap = await getDoc(userRef);
    const accountId = matchedRemote?.id ?? localMatch?.id;
    const validAccountId = accountId && isFirestoreId(accountId) ? accountId : undefined;

    if (!existingSnap.exists()) {
      const canActivateFromDirectory =
        isAdmin || (matchedRemote !== null && matchedRemote.status === 'active' && validAccountId !== undefined);
      if (canActivateFromDirectory || resolvedStatus === 'pending') {
        const payload: Record<string, unknown> = {
          uid: fbUser.uid,
          fullName: nonEmpty(matchedRemote?.fullName ?? localMatch?.fullName ?? fbUser.displayName, 'Pengguna Sekolah', 120),
          email: emailNorm,
          nip: clamp(matchedRemote?.nip ?? localMatch?.nip, 40),
          phone: clamp(matchedRemote?.phone ?? localMatch?.phone, 32),
          role: isAdmin ? 'admin' : 'guru',
          status: canActivateFromDirectory ? 'active' : 'pending',
          schoolId: isFirestoreId(schoolId) ? schoolId : 'SMAN1-SYNC',
          updatedAt: serverTimestamp(),
        };
        if (validAccountId) {
          payload.accountId = validAccountId;
        }
        await setDoc(userRef, payload);
        return {
          isAdmin,
          isActiveMember: isAdmin || canActivateFromDirectory,
          matchedAccount: matchedRemote,
        };
      }
      return { isAdmin, isActiveMember: isAdmin, matchedAccount: matchedRemote };
    }

    const existingData = existingSnap.data();
    const currentlyActive = existingData?.status === 'active';
    if (isAdmin && (!currentlyActive || existingData?.role !== 'admin')) {
      await updateDoc(userRef, {
        role: 'admin',
        status: 'active',
        updatedAt: serverTimestamp(),
      });
      return { isAdmin, isActiveMember: true, matchedAccount: matchedRemote };
    }
    return {
      isAdmin,
      isActiveMember: isAdmin || currentlyActive,
      matchedAccount: matchedRemote,
    };
  } catch {
    return {
      isAdmin,
      isActiveMember: isAdmin || matchedRemote?.status === 'active',
      matchedAccount: matchedRemote,
    };
  }
}

function serializeSchoolDoc(
  school: SchoolIdentity,
  ownerId: string,
  syncRevision: number,
  deviceId: string,
  deviceLabel: string,
): Record<string, unknown> {
  const safeSubjects = Array.isArray(school.subjects)
    ? school.subjects
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => clamp(s.trim(), 100))
        .slice(0, 150)
    : [];

  const sig = school.reportSignature;
  const safeSig = sig
    ? {
        city: clamp(sig.city, 100),
        dateLabel: clamp(sig.dateLabel ?? '', 60),
        leftTopText: clamp(sig.leftTopText, 120),
        leftTitle: clamp(sig.leftTitle, 120),
        leftName: clamp(sig.leftName, 120),
        leftNip: clamp(sig.leftNip, 40),
        leftSignatureUrl: clamp(sig.leftSignatureUrl ?? '', 120000),
        rightTitle: clamp(sig.rightTitle, 120),
        rightName: clamp(sig.rightName, 120),
        rightNip: clamp(sig.rightNip, 40),
        rightSignatureUrl: clamp(sig.rightSignatureUrl ?? '', 120000),
      }
    : undefined;

  const payload: Record<string, unknown> = {
    id: nonEmpty(school.id, 'SMAN1-SYNC', 64),
    name: nonEmpty(school.name, 'Sekolah Menengah Atas', 160),
    npsn: clamp(school.npsn, 32),
    nss: clamp(school.nss, 32),
    level: clamp(school.level || 'SMA', 32),
    status: school.status === 'Swasta' ? 'Swasta' : 'Negeri',
    address: clamp(school.address, 300),
    village: clamp(school.village, 100),
    district: clamp(school.district, 100),
    city: clamp(school.city, 100),
    province: clamp(school.province, 100),
    postalCode: clamp(school.postalCode, 16),
    email: clamp(school.email, 120),
    phone: clamp(school.phone, 32),
    website: clamp(school.website, 200),
    principalName: clamp(school.principalName, 120),
    principalNip: clamp(school.principalNip, 40),
    activeYear: nonEmpty(school.activeYear, '2026/2027', 20),
    activeSemester: school.activeSemester === 'Genap' ? 'Genap' : 'Ganjil',
    logoUrl: typeof school.logoUrl === 'string' && school.logoUrl.length <= 145000 ? school.logoUrl : '',
    invitationCode: clamp(school.invitationCode, 40),
    gradingFormula: {
      dailyWeight: Number(school.gradingFormula?.dailyWeight ?? 40),
      ptsWeight: Number(school.gradingFormula?.ptsWeight ?? 30),
      pasWeight: Number(school.gradingFormula?.pasWeight ?? 30),
      kkm: Number(school.gradingFormula?.kkm ?? 75),
      dailyMode: school.gradingFormula?.dailyMode ?? 'entered',
      predicateA: Number(school.gradingFormula?.predicateA ?? 90),
      predicateB: Number(school.gradingFormula?.predicateB ?? 80),
      predicateC: Number(school.gradingFormula?.predicateC ?? 70),
    },
    subjects: safeSubjects,
    attendanceLateNoteRequired: Boolean(school.attendanceLateNoteRequired),
    reportFooterCity: clamp(school.reportFooterCity, 100),
    version: Number(school.version ?? 1),
    syncRevision,
    lastSyncDeviceId: clamp(deviceId, 128),
    lastSyncDeviceLabel: clamp(deviceLabel, 64),
    ownerId,
  };

  if (safeSig) {
    payload.reportSignature = safeSig;
  }

  return payload;
}

function serializeSchoolUser(user: RemoteSyncUser | UserAccount, schoolId: string, ownerId: string): Record<string, unknown> {
  return {
    id: nonEmpty(user.id, 'USR-1', 64),
    schoolId,
    ownerId,
    fullName: nonEmpty(user.fullName, 'Pengguna', 120),
    email: nonEmpty((user.email ?? '').toLowerCase(), 'user@sekolah.sch.id', 120),
    nip: clamp(user.nip, 40),
    phone: clamp(user.phone, 32),
    username: clamp(user.username, 80),
    role: user.role === 'admin' ? 'admin' : 'guru',
    status: user.status === 'active' || user.status === 'inactive' ? user.status : 'pending',
    teacherId: clamp(user.teacherId ?? '', 64),
    permissions: {
      canManageSchool: Boolean(user.permissions?.canManageSchool),
      canManageUsers: Boolean(user.permissions?.canManageUsers),
      canManageTeachers: Boolean(user.permissions?.canManageTeachers),
      canManageClasses: Boolean(user.permissions?.canManageClasses),
      canManageStudents: Boolean(user.permissions?.canManageStudents),
      canInputAttendance: Boolean(user.permissions?.canInputAttendance),
      canEditSavedAttendance: Boolean(user.permissions?.canEditSavedAttendance),
      canInputGrades: Boolean(user.permissions?.canInputGrades),
      canManageDocs: Boolean(user.permissions?.canManageDocs),
      canViewReports: Boolean(user.permissions?.canViewReports),
      canExportData: Boolean(user.permissions?.canExportData),
      allowedClassIds: Array.isArray(user.permissions?.allowedClassIds)
        ? user.permissions.allowedClassIds.slice(0, 100)
        : [],
      allowedSubjects: Array.isArray(user.permissions?.allowedSubjects)
        ? user.permissions.allowedSubjects.slice(0, 150)
        : [],
    },
    createdAt: clamp(user.createdAt, 40),
  };
}

function serializeTeacher(t: Teacher, schoolId: string, ownerId: string): Record<string, unknown> {
  return {
    id: nonEmpty(t.id, 'GRU-1', 64),
    schoolId,
    ownerId,
    nip: clamp(t.nip, 40),
    nuptk: clamp(t.nuptk, 40),
    fullName: nonEmpty(t.fullName, 'Guru', 120),
    birthPlace: clamp(t.birthPlace, 100),
    birthDate: clamp(t.birthDate, 20),
    gender: t.gender === 'P' ? 'P' : 'L',
    address: clamp(t.address, 300),
    phone: clamp(t.phone, 32),
    email: clamp(t.email, 120),
    lastEducation: clamp(t.lastEducation, 100),
    employmentStatus:
      t.employmentStatus === 'PPPK' || t.employmentStatus === 'GTY' || t.employmentStatus === 'Honorer'
        ? t.employmentStatus
        : 'PNS',
    subject: nonEmpty(t.subject, 'Umum', 100),
    position: clamp(t.position, 100),
    username: clamp(t.username, 80),
    isActive: Boolean(t.isActive),
    version: Number(t.version ?? 1),
  };
}

function serializeClass(c: SchoolClass, schoolId: string, ownerId: string): Record<string, unknown> {
  return {
    id: nonEmpty(c.id, 'KLS-1', 64),
    schoolId,
    ownerId,
    gradeLevel: c.gradeLevel === 'XI' || c.gradeLevel === 'XII' ? c.gradeLevel : 'X',
    major: clamp(c.major, 80),
    name: nonEmpty(c.name, 'Kelas', 60),
    academicYear: nonEmpty(c.academicYear, '2026/2027', 20),
    capacity: Math.min(100, Math.max(1, Number(c.capacity ?? 36))),
    homeroomTeacherId: clamp(c.homeroomTeacherId, 64),
    version: Number(c.version ?? 1),
  };
}

function serializeWaliKelas(w: WaliKelasAssignment, schoolId: string, ownerId: string): Record<string, unknown> | null {
  if (!isFirestoreId(w.id) || !isFirestoreId(w.classId) || !isFirestoreId(w.teacherId)) {
    return null;
  }
  return {
    id: clamp(w.id, 96),
    schoolId,
    ownerId,
    classId: w.classId,
    teacherId: w.teacherId,
    academicYear: nonEmpty(w.academicYear, '2026/2027', 20),
    semester: w.semester === 'Genap' ? 'Genap' : 'Ganjil',
    isActive: Boolean(w.isActive),
    assignedAt: nonEmpty(w.assignedAt, new Date().toISOString().slice(0, 10), 40),
    endedAt: clamp(w.endedAt ?? '', 40),
  };
}

function serializeEkskulAssignment(
  ea: ExtracurricularAssignment,
  schoolId: string,
  ownerId: string,
): Record<string, unknown> | null {
  if (!isFirestoreId(ea.id)) return null;
  return {
    id: clamp(ea.id, 96),
    schoolId,
    ownerId,
    extracurricular: nonEmpty(ea.extracurricular, 'Ekstrakurikuler', 80),
    teacherId: clamp(ea.teacherId, 64),
    coachName: clamp(ea.coachName ?? '', 120),
    academicYear: nonEmpty(ea.academicYear, '2026/2027', 20),
    semester: ea.semester === 'Genap' ? 'Genap' : 'Ganjil',
    scheduleNote: clamp(ea.scheduleNote ?? '', 240),
    isActive: Boolean(ea.isActive),
    assignedAt: nonEmpty(ea.assignedAt, new Date().toISOString().slice(0, 10), 40),
    endedAt: clamp(ea.endedAt ?? '', 40),
  };
}

function serializeEkskulGrade(
  eg: ExtracurricularGradeRecord,
  schoolId: string,
  ownerId: string,
): Record<string, unknown> | null {
  if (!isFirestoreId(eg.studentId) || !isFirestoreId(eg.classId)) return null;
  const predicate =
    eg.predicate === 'Sangat Baik' || eg.predicate === 'Cukup' || eg.predicate === 'Kurang'
      ? eg.predicate
      : 'Baik';
  return {
    id: nonEmpty(eg.id, `${eg.studentId}_ekskul`, 180),
    schoolId,
    ownerId,
    studentId: eg.studentId,
    classId: eg.classId,
    extracurricular: nonEmpty(eg.extracurricular, 'Ekstrakurikuler', 80),
    coachName: clamp(eg.coachName ?? '', 120),
    academicYear: nonEmpty(eg.academicYear, '2026/2027', 20),
    semester: eg.semester === 'Genap' ? 'Genap' : 'Ganjil',
    score: typeof eg.score === 'number' ? Math.min(100, Math.max(0, eg.score)) : null,
    predicate,
    description: clamp(eg.description, 500),
    recordedBy: clamp(eg.recordedBy, 120),
    version: Number(eg.version ?? 1),
  };
}

function serializeStudent(s: Student, schoolId: string, ownerId: string): Record<string, unknown> {
  return {
    id: nonEmpty(s.id, 'SIS-1', 64),
    schoolId,
    ownerId,
    nis: clamp(s.nis, 32),
    nisn: clamp(s.nisn, 32),
    fullName: nonEmpty(s.fullName, 'Siswa', 120),
    gender: s.gender === 'P' ? 'P' : 'L',
    birthPlace: clamp(s.birthPlace, 100),
    birthDate: clamp(s.birthDate, 20),
    address: clamp(s.address, 300),
    parentName: clamp(s.parentName, 120),
    parentPhone: clamp(s.parentPhone, 32),
    parentEmail: clamp(s.parentEmail, 120),
    classId: clamp(s.classId, 64),
    entryYear: clamp(s.entryYear, 16),
    status:
      s.status === 'Pindah' || s.status === 'Lulus' || s.status === 'Nonaktif' ? s.status : 'Aktif',
    version: Number(s.version ?? 1),
  };
}

function serializeAttendance(a: AttendanceRecord, schoolId: string, ownerId: string): Record<string, unknown> | null {
  if (!isFirestoreId(a.studentId) || !isFirestoreId(a.classId)) return null;
  const status = a.status === 'S' || a.status === 'I' || a.status === 'A' || a.status === 'T' ? a.status : 'H';
  return {
    id: nonEmpty(a.id, `${a.studentId}_${a.date}`, 120),
    schoolId,
    ownerId,
    studentId: a.studentId,
    classId: a.classId,
    date: nonEmpty(a.date, new Date().toISOString().slice(0, 10), 16),
    status,
    note: clamp(a.note, 240),
    recordedBy: clamp(a.recordedBy, 120),
    academicYear: clamp(a.academicYear, 20),
    semester: a.semester === 'Genap' ? 'Genap' : 'Ganjil',
    version: Number(a.version ?? 1),
  };
}

function serializeGrade(g: GradeRecord, schoolId: string, ownerId: string): Record<string, unknown> | null {
  if (!isFirestoreId(g.studentId) || !isFirestoreId(g.classId)) return null;
  const clampScore = (v: number | null | undefined) =>
    typeof v === 'number' && !Number.isNaN(v) ? Math.min(100, Math.max(0, v)) : null;
  return {
    id: nonEmpty(g.id, `${g.studentId}_nilai`, 180),
    schoolId,
    ownerId,
    studentId: g.studentId,
    classId: g.classId,
    subject: nonEmpty(g.subject, 'Mata Pelajaran', 100),
    teacherId: clamp(g.teacherId, 64),
    academicYear: nonEmpty(g.academicYear, '2026/2027', 20),
    semester: g.semester === 'Genap' ? 'Genap' : 'Ganjil',
    nh1: clampScore(g.nh1),
    nh2: clampScore(g.nh2),
    nh3: clampScore(g.nh3),
    nh4: clampScore(g.nh4),
    pts: clampScore(g.pts),
    pas: clampScore(g.pas),
    finalScore: Math.min(100, Math.max(0, Number(g.finalScore ?? 0))),
    predicate: g.predicate === 'A' || g.predicate === 'B' || g.predicate === 'C' ? g.predicate : 'D',
    passed: Boolean(g.passed),
    version: Number(g.version ?? 1),
  };
}

function serializeLessonDoc(d: LessonDocument, schoolId: string, ownerId: string): Record<string, unknown> {
  return {
    id: nonEmpty(d.id, 'DOC-1', 64),
    schoolId,
    ownerId,
    title: nonEmpty(d.title, 'Perangkat Ajar', 180),
    category: nonEmpty(d.category, 'Modul Ajar', 80),
    subject: nonEmpty(d.subject, 'Umum', 100),
    academicYear: nonEmpty(d.academicYear, '2026/2027', 20),
    semester: d.semester === 'Genap' ? 'Genap' : 'Ganjil',
    teacherId: clamp(d.teacherId, 64),
    teacherName: clamp(d.teacherName, 120),
    fileName: clamp(d.fileName, 200),
    fileType: d.fileType === 'PDF' || d.fileType === 'XLSX' || d.fileType === 'TXT' ? d.fileType : 'DOCX',
    fileSizeKb: Math.max(0, Number(d.fileSizeKb ?? 0)),
    contentText: clamp(d.contentText, 25000),
    version: Number(d.version ?? 1),
  };
}

function docToSchoolUser(data: DocumentData): RemoteSyncUser {
  return {
    id: String(data.id ?? ''),
    fullName: String(data.fullName ?? ''),
    email: String(data.email ?? ''),
    nip: String(data.nip ?? ''),
    phone: String(data.phone ?? ''),
    username: String(data.username ?? ''),
    role: data.role === 'admin' ? 'admin' : 'guru',
    status: data.status === 'active' || data.status === 'inactive' ? data.status : 'pending',
    teacherId: data.teacherId ? String(data.teacherId) : undefined,
    permissions: data.permissions ?? createSeedDatabase().users[0].permissions,
    createdAt: String(data.createdAt ?? new Date().toISOString()),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function docToTeacher(data: DocumentData, localMap: Map<string, Teacher>): Teacher {
  const id = String(data.id ?? '');
  const local = localMap.get(id);
  return {
    id,
    nip: String(data.nip ?? ''),
    nuptk: String(data.nuptk ?? ''),
    fullName: String(data.fullName ?? ''),
    birthPlace: String(data.birthPlace ?? ''),
    birthDate: String(data.birthDate ?? ''),
    gender: data.gender === 'P' ? 'P' : 'L',
    address: String(data.address ?? ''),
    phone: String(data.phone ?? ''),
    email: String(data.email ?? ''),
    lastEducation: String(data.lastEducation ?? ''),
    employmentStatus:
      data.employmentStatus === 'PPPK' || data.employmentStatus === 'GTY' || data.employmentStatus === 'Honorer'
        ? data.employmentStatus
        : 'PNS',
    subject: String(data.subject ?? ''),
    position: String(data.position ?? ''),
    photoUrl: local?.photoUrl ?? '',
    username: String(data.username ?? ''),
    isActive: data.isActive !== false,
    version: Number(data.version ?? 1),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function docToClass(data: DocumentData): SchoolClass {
  return {
    id: String(data.id ?? ''),
    gradeLevel: data.gradeLevel === 'XI' || data.gradeLevel === 'XII' ? data.gradeLevel : 'X',
    major: String(data.major ?? ''),
    name: String(data.name ?? ''),
    academicYear: String(data.academicYear ?? ''),
    capacity: Number(data.capacity ?? 36),
    homeroomTeacherId: String(data.homeroomTeacherId ?? ''),
    version: Number(data.version ?? 1),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function docToWaliKelas(data: DocumentData): WaliKelasAssignment {
  return {
    id: String(data.id ?? ''),
    classId: String(data.classId ?? ''),
    teacherId: String(data.teacherId ?? ''),
    academicYear: String(data.academicYear ?? ''),
    semester: data.semester === 'Genap' ? 'Genap' : 'Ganjil',
    isActive: Boolean(data.isActive),
    assignedAt: String(data.assignedAt ?? ''),
    endedAt: data.endedAt ? String(data.endedAt) : undefined,
  };
}

function docToEkskulAssignment(data: DocumentData): ExtracurricularAssignment {
  return {
    id: String(data.id ?? ''),
    extracurricular: String(data.extracurricular ?? ''),
    teacherId: String(data.teacherId ?? ''),
    coachName: data.coachName ? String(data.coachName) : undefined,
    academicYear: String(data.academicYear ?? ''),
    semester: data.semester === 'Genap' ? 'Genap' : 'Ganjil',
    scheduleNote: data.scheduleNote ? String(data.scheduleNote) : undefined,
    isActive: Boolean(data.isActive),
    assignedAt: String(data.assignedAt ?? ''),
    endedAt: data.endedAt ? String(data.endedAt) : undefined,
  };
}

function docToEkskulGrade(data: DocumentData): ExtracurricularGradeRecord {
  const pred = data.predicate;
  return {
    id: String(data.id ?? ''),
    studentId: String(data.studentId ?? ''),
    classId: String(data.classId ?? ''),
    extracurricular: String(data.extracurricular ?? ''),
    coachName: data.coachName ? String(data.coachName) : undefined,
    academicYear: String(data.academicYear ?? ''),
    semester: data.semester === 'Genap' ? 'Genap' : 'Ganjil',
    score: typeof data.score === 'number' ? data.score : null,
    predicate:
      pred === 'Sangat Baik' || pred === 'Cukup' || pred === 'Kurang' ? pred : 'Baik',
    description: String(data.description ?? ''),
    recordedBy: String(data.recordedBy ?? ''),
    version: Number(data.version ?? 1),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function docToStudent(data: DocumentData, localMap: Map<string, Student>): Student {
  const id = String(data.id ?? '');
  const local = localMap.get(id);
  const st = data.status;
  return {
    id,
    nis: String(data.nis ?? ''),
    nisn: String(data.nisn ?? ''),
    fullName: String(data.fullName ?? ''),
    gender: data.gender === 'P' ? 'P' : 'L',
    birthPlace: String(data.birthPlace ?? ''),
    birthDate: String(data.birthDate ?? ''),
    address: String(data.address ?? ''),
    parentName: String(data.parentName ?? ''),
    parentPhone: String(data.parentPhone ?? ''),
    parentEmail: String(data.parentEmail ?? ''),
    classId: String(data.classId ?? ''),
    entryYear: String(data.entryYear ?? ''),
    status: st === 'Pindah' || st === 'Lulus' || st === 'Nonaktif' ? st : 'Aktif',
    photoUrl: local?.photoUrl ?? '',
    academicHistory: local?.academicHistory ?? [],
    version: Number(data.version ?? 1),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function docToAttendance(data: DocumentData): AttendanceRecord {
  const st = data.status;
  return {
    id: String(data.id ?? ''),
    studentId: String(data.studentId ?? ''),
    classId: String(data.classId ?? ''),
    date: String(data.date ?? ''),
    status: st === 'S' || st === 'I' || st === 'A' || st === 'T' ? st : 'H',
    note: String(data.note ?? ''),
    recordedBy: String(data.recordedBy ?? ''),
    academicYear: String(data.academicYear ?? ''),
    semester: data.semester === 'Genap' ? 'Genap' : 'Ganjil',
    version: Number(data.version ?? 1),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function docToGrade(data: DocumentData): GradeRecord {
  const pred = data.predicate;
  return {
    id: String(data.id ?? ''),
    studentId: String(data.studentId ?? ''),
    classId: String(data.classId ?? ''),
    subject: String(data.subject ?? ''),
    teacherId: String(data.teacherId ?? ''),
    academicYear: String(data.academicYear ?? ''),
    semester: data.semester === 'Genap' ? 'Genap' : 'Ganjil',
    nh1: typeof data.nh1 === 'number' ? data.nh1 : null,
    nh2: typeof data.nh2 === 'number' ? data.nh2 : null,
    nh3: typeof data.nh3 === 'number' ? data.nh3 : null,
    nh4: typeof data.nh4 === 'number' ? data.nh4 : null,
    pts: typeof data.pts === 'number' ? data.pts : null,
    pas: typeof data.pas === 'number' ? data.pas : null,
    finalScore: Number(data.finalScore ?? 0),
    predicate: pred === 'A' || pred === 'B' || pred === 'C' ? pred : 'D',
    passed: Boolean(data.passed),
    version: Number(data.version ?? 1),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function docToLessonDoc(data: DocumentData, localMap: Map<string, LessonDocument>): LessonDocument {
  const id = String(data.id ?? '');
  const local = localMap.get(id);
  const ft = data.fileType;
  return {
    id,
    title: String(data.title ?? ''),
    category: (data.category ?? 'Modul Ajar') as LessonDocument['category'],
    academicYear: String(data.academicYear ?? ''),
    semester: data.semester === 'Genap' ? 'Genap' : 'Ganjil',
    subject: String(data.subject ?? ''),
    teacherId: String(data.teacherId ?? ''),
    teacherName: String(data.teacherName ?? ''),
    fileName: String(data.fileName ?? ''),
    fileType: ft === 'PDF' || ft === 'XLSX' || ft === 'TXT' ? ft : 'DOCX',
    fileSizeKb: Number(data.fileSizeKb ?? 0),
    contentText: String(data.contentText ?? ''),
    htmlPreview: local?.htmlPreview,
    base64Data: local?.base64Data,
    version: Number(data.version ?? 1),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

interface WriteOperation {
  kind: 'set' | 'delete';
  collectionName: string;
  docId: string;
  key: string;
  serializedJson: string;
  ownerId: string;
  data?: Record<string, unknown>;
}

function sortById<T extends { id: string }>(arr: T[]): T[] {
  return [...arr].sort((a, b) => a.id.localeCompare(b.id));
}

function assembleDatabaseFromSlices(
  localDb: AppDatabase,
  schoolData: DocumentData | null,
  collections: {
    schoolUsers: DocumentData[];
    teachers: DocumentData[];
    classes: DocumentData[];
    waliKelasHistory: DocumentData[];
    extracurricularAssignments: DocumentData[];
    extracurricularGrades: DocumentData[];
    students: DocumentData[];
    attendance: DocumentData[];
    grades: DocumentData[];
    lessonDocuments: DocumentData[];
  },
): AppDatabase {
  const seed = createSeedDatabase();
  const teacherLocalMap = new Map(localDb.teachers.map((t) => [t.id, t]));
  const studentLocalMap = new Map(localDb.students.map((s) => [s.id, s]));
  const lessonLocalMap = new Map(localDb.lessonDocuments.map((d) => [d.id, d]));

  const school: SchoolIdentity = schoolData
    ? {
        ...localDb.school,
        id: String(schoolData.id ?? localDb.school.id),
        name: String(schoolData.name ?? localDb.school.name),
        npsn: String(schoolData.npsn ?? localDb.school.npsn),
        nss: String(schoolData.nss ?? localDb.school.nss),
        level: String(schoolData.level ?? localDb.school.level),
        status: schoolData.status === 'Swasta' ? 'Swasta' : 'Negeri',
        address: String(schoolData.address ?? localDb.school.address),
        village: String(schoolData.village ?? localDb.school.village),
        district: String(schoolData.district ?? localDb.school.district),
        city: String(schoolData.city ?? localDb.school.city),
        province: String(schoolData.province ?? localDb.school.province),
        postalCode: String(schoolData.postalCode ?? localDb.school.postalCode),
        email: String(schoolData.email ?? localDb.school.email),
        phone: String(schoolData.phone ?? localDb.school.phone),
        website: String(schoolData.website ?? localDb.school.website),
        principalName: String(schoolData.principalName ?? localDb.school.principalName),
        principalNip: String(schoolData.principalNip ?? localDb.school.principalNip),
        activeYear: String(schoolData.activeYear ?? localDb.school.activeYear),
        activeSemester: schoolData.activeSemester === 'Genap' ? 'Genap' : 'Ganjil',
        logoUrl:
          typeof schoolData.logoUrl === 'string' && schoolData.logoUrl.length > 0
            ? schoolData.logoUrl
            : localDb.school.logoUrl,
        invitationCode: String(schoolData.invitationCode ?? localDb.school.invitationCode),
        gradingFormula: schoolData.gradingFormula ?? localDb.school.gradingFormula,
        subjects: Array.isArray(schoolData.subjects) ? schoolData.subjects : localDb.school.subjects,
        attendanceLateNoteRequired:
          typeof schoolData.attendanceLateNoteRequired === 'boolean'
            ? schoolData.attendanceLateNoteRequired
            : localDb.school.attendanceLateNoteRequired,
        reportFooterCity: String(schoolData.reportFooterCity ?? localDb.school.reportFooterCity),
        reportSignature: schoolData.reportSignature ?? localDb.school.reportSignature,
        version: Number(schoolData.version ?? localDb.school.version ?? 1),
        updatedAt: timestampToIso(schoolData.updatedAt, localDb.school.updatedAt),
      }
    : localDb.school;

  const remoteUsers = collections.schoolUsers.map(docToSchoolUser);
  const mergedUsers =
    remoteUsers.length > 0
      ? mergeSchoolUsersWithLocalAuth(remoteUsers, localDb.users, seed.users)
      : localDb.users;

  return {
    ...localDb,
    school,
    users: mergedUsers,
    teachers: sortById(collections.teachers.map((d) => docToTeacher(d, teacherLocalMap))),
    classes: sortById(collections.classes.map(docToClass)),
    waliKelasHistory: sortById(collections.waliKelasHistory.map(docToWaliKelas)),
    extracurricularAssignments: sortById(
      collections.extracurricularAssignments.map(docToEkskulAssignment),
    ),
    extracurricularGrades: sortById(collections.extracurricularGrades.map(docToEkskulGrade)),
    students: sortById(collections.students.map((d) => docToStudent(d, studentLocalMap))),
    attendance: sortById(collections.attendance.map(docToAttendance)),
    grades: sortById(collections.grades.map(docToGrade)),
    lessonDocuments: sortById(
      collections.lessonDocuments.map((d) => docToLessonDoc(d, lessonLocalMap)),
    ),
    pendingSyncCount: 0,
    lastSyncedAt: new Date().toISOString(),
  };
}

function recordCollectionIntoTracker(
  tracker: SyncedStateTracker,
  collectionName: string,
  docs: Array<{ id: string; data: DocumentData }>,
  schoolId: string,
  fbUid: string,
  serializer: (data: DocumentData) => Record<string, unknown> | null,
): void {
  const prefix = `${collectionName}/`;
  for (const existingKey of Array.from(tracker.docs.keys())) {
    if (existingKey.startsWith(prefix)) {
      tracker.docs.delete(existingKey);
      tracker.owners.delete(existingKey);
    }
  }
  for (const docItem of docs) {
    const key = `${collectionName}/${docItem.id}`;
    const owner = typeof docItem.data.ownerId === 'string' && docItem.data.ownerId ? docItem.data.ownerId : fbUid;
    tracker.owners.set(key, owner);
    const normalized = serializer({ ...docItem.data, schoolId, ownerId: owner });
    if (normalized) {
      tracker.docs.set(key, JSON.stringify(normalized));
    }
  }
}

export async function fetchFullSchoolFromFirestore(
  schoolId: string,
  localDb: AppDatabase,
  fbUser: FirebaseUser,
  isAdminUser: boolean,
  tracker?: SyncedStateTracker,
): Promise<{
  exists: boolean;
  database: AppDatabase;
  remoteRevision: number;
  remoteDeviceId?: string;
  remoteHash: string;
}> {
  if (!db) {
    return {
      exists: false,
      database: localDb,
      remoteRevision: 0,
      remoteHash: computeDatabaseContentHash(localDb),
    };
  }

  const fbUid = fbUser.uid;
  const emailNorm = (fbUser.email ?? '').trim().toLowerCase();
  const schoolRef = doc(db, 'schools', schoolId);

  let schoolSnap;
  try {
    schoolSnap = await getDoc(schoolRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `schools/${schoolId}`);
  }

  if (!schoolSnap.exists()) {
    return {
      exists: false,
      database: localDb,
      remoteRevision: 0,
      remoteHash: computeDatabaseContentHash(localDb),
    };
  }

  const schoolData = schoolSnap.data();
  const safeSchoolId = isFirestoreId(schoolId) ? schoolId : 'SMAN1-SYNC';

  const fetchCollection = async (colName: string, rowLimit: number, customQuery?: Query<DocumentData>) => {
    try {
      const q = customQuery ?? query(collection(db!, colName), where('schoolId', '==', safeSchoolId), limit(rowLimit));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, colName);
    }
  };

  const schoolUsersQuery = isAdminUser
    ? query(collection(db, 'schoolUsers'), where('schoolId', '==', safeSchoolId), limit(500))
    : query(collection(db, 'schoolUsers'), where('email', '==', emailNorm), limit(5));

  const [
    schoolUsersDocs,
    teachersDocs,
    classesDocs,
    waliDocs,
    ekskulAssignDocs,
    ekskulGradesDocs,
    studentsDocs,
    attendanceDocs,
    gradesDocs,
    lessonDocs,
  ] = await Promise.all([
    fetchCollection('schoolUsers', 500, schoolUsersQuery),
    fetchCollection('teachers', 500),
    fetchCollection('classes', 300),
    fetchCollection('waliKelasHistory', 500),
    fetchCollection('extracurricularAssignments', 500),
    fetchCollection('extracurricularGrades', 2500),
    fetchCollection('students', 2500),
    fetchCollection('attendance', 5000),
    fetchCollection('grades', 5000),
    fetchCollection('lessonDocuments', 1000),
  ]);

  const assembled = assembleDatabaseFromSlices(localDb, schoolData, {
    schoolUsers: schoolUsersDocs.map((d) => d.data),
    teachers: teachersDocs.map((d) => d.data),
    classes: classesDocs.map((d) => d.data),
    waliKelasHistory: waliDocs.map((d) => d.data),
    extracurricularAssignments: ekskulAssignDocs.map((d) => d.data),
    extracurricularGrades: ekskulGradesDocs.map((d) => d.data),
    students: studentsDocs.map((d) => d.data),
    attendance: attendanceDocs.map((d) => d.data),
    grades: gradesDocs.map((d) => d.data),
    lessonDocuments: lessonDocs.map((d) => d.data),
  });

  if (tracker) {
    tracker.schoolExists = true;
    tracker.schoolOwnerId = typeof schoolData.ownerId === 'string' ? schoolData.ownerId : fbUid;
    tracker.syncRevision = Number(schoolData.syncRevision ?? 0);
    const sPayload = serializeSchoolDoc(
      assembled.school,
      tracker.schoolOwnerId ?? fbUid,
      tracker.syncRevision,
      String(schoolData.lastSyncDeviceId ?? ''),
      String(schoolData.lastSyncDeviceLabel ?? ''),
    );
    tracker.docs.set(`schools/${safeSchoolId}`, JSON.stringify(sPayload));

    if (isAdminUser) {
      recordCollectionIntoTracker(tracker, 'schoolUsers', schoolUsersDocs, safeSchoolId, fbUid, (d) =>
        serializeSchoolUser(docToSchoolUser(d), safeSchoolId, String(d.ownerId)),
      );
      recordCollectionIntoTracker(tracker, 'teachers', teachersDocs, safeSchoolId, fbUid, (d) =>
        serializeTeacher(docToTeacher(d, new Map()), safeSchoolId, String(d.ownerId)),
      );
      recordCollectionIntoTracker(tracker, 'classes', classesDocs, safeSchoolId, fbUid, (d) =>
        serializeClass(docToClass(d), safeSchoolId, String(d.ownerId)),
      );
      recordCollectionIntoTracker(tracker, 'waliKelasHistory', waliDocs, safeSchoolId, fbUid, (d) =>
        serializeWaliKelas(docToWaliKelas(d), safeSchoolId, String(d.ownerId)),
      );
      recordCollectionIntoTracker(tracker, 'extracurricularAssignments', ekskulAssignDocs, safeSchoolId, fbUid, (d) =>
        serializeEkskulAssignment(docToEkskulAssignment(d), safeSchoolId, String(d.ownerId)),
      );
      recordCollectionIntoTracker(tracker, 'students', studentsDocs, safeSchoolId, fbUid, (d) =>
        serializeStudent(docToStudent(d, new Map()), safeSchoolId, String(d.ownerId)),
      );
    }
    recordCollectionIntoTracker(tracker, 'extracurricularGrades', ekskulGradesDocs, safeSchoolId, fbUid, (d) =>
      serializeEkskulGrade(docToEkskulGrade(d), safeSchoolId, String(d.ownerId)),
    );
    recordCollectionIntoTracker(tracker, 'attendance', attendanceDocs, safeSchoolId, fbUid, (d) =>
      serializeAttendance(docToAttendance(d), safeSchoolId, String(d.ownerId)),
    );
    recordCollectionIntoTracker(tracker, 'grades', gradesDocs, safeSchoolId, fbUid, (d) =>
      serializeGrade(docToGrade(d), safeSchoolId, String(d.ownerId)),
    );
    recordCollectionIntoTracker(tracker, 'lessonDocuments', lessonDocs, safeSchoolId, fbUid, (d) =>
      serializeLessonDoc(docToLessonDoc(d, new Map()), safeSchoolId, String(d.ownerId)),
    );
  }

  return {
    exists: true,
    database: assembled,
    remoteRevision: Number(schoolData.syncRevision ?? 0),
    remoteDeviceId: typeof schoolData.lastSyncDeviceId === 'string' ? schoolData.lastSyncDeviceId : undefined,
    remoteHash: computeDatabaseContentHash(assembled),
  };
}

export interface SyncPushResult {
  synced: boolean;
  writtenCount: number;
  deletedCount: number;
  revision: number;
  message: string;
}

export async function syncChangesToFirestore(
  database: AppDatabase,
  tracker: SyncedStateTracker,
  fbUser: FirebaseUser,
  isAdminUser: boolean,
  deviceId: string,
  options?: { forceFull?: boolean },
): Promise<SyncPushResult> {
  if (!db) {
    return {
      synced: false,
      writtenCount: 0,
      deletedCount: 0,
      revision: tracker.syncRevision,
      message: 'Mode sandbox aktif — perubahan disimpan lokal.',
    };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      synced: false,
      writtenCount: 0,
      deletedCount: 0,
      revision: tracker.syncRevision,
      message: 'Perangkat sedang offline. Perubahan tersimpan aman di database lokal.',
    };
  }
  if (!fbUser || !fbUser.emailVerified) {
    return {
      synced: false,
      writtenCount: 0,
      deletedCount: 0,
      revision: tracker.syncRevision,
      message: 'Masuk dengan Google terverifikasi untuk mengaktifkan sinkronisasi otomatis.',
    };
  }

  const fbUid = fbUser.uid;
  const schoolId = isFirestoreId(database.school.id) ? database.school.id : 'SMAN1-SYNC';
  const deviceLabel = detectDeviceLabel();
  const forceFull = Boolean(options?.forceFull);

  // Ensure school document existence & ownerId is known before writing
  if (!tracker.schoolExists) {
    try {
      const snap = await getDoc(doc(db, 'schools', schoolId));
      if (snap.exists()) {
        const d = snap.data();
        tracker.schoolExists = true;
        tracker.schoolOwnerId = typeof d.ownerId === 'string' && d.ownerId ? d.ownerId : fbUid;
        tracker.syncRevision = Math.max(tracker.syncRevision, Number(d.syncRevision ?? 0));
      }
    } catch {
      // Ignore transient check failure
    }
  }

  if (!tracker.schoolExists && !isAdminUser) {
    return {
      synced: false,
      writtenCount: 0,
      deletedCount: 0,
      revision: tracker.syncRevision,
      message: 'Menunggu Admin menginisialisasi data sekolah di cloud sebelum sinkronisasi Guru.',
    };
  }

  const desiredRecords = new Map<string, { collectionName: string; docId: string; ownerId: string; data: Record<string, unknown>; json: string }>();

  const registerRecord = (collectionName: string, rawId: string, build: (ownerId: string) => Record<string, unknown> | null) => {
    const docId = toFirestoreDocId(rawId);
    const key = `${collectionName}/${docId}`;
    const ownerId = tracker.owners.get(key) ?? fbUid;
    const payload = build(ownerId);
    if (!payload) return;
    desiredRecords.set(key, {
      collectionName,
      docId,
      ownerId,
      data: payload,
      json: JSON.stringify(payload),
    });
  };

  if (isAdminUser) {
    for (const u of database.users) {
      registerRecord('schoolUsers', u.id, (ownerId) => serializeSchoolUser(u, schoolId, ownerId));
    }
    for (const t of database.teachers) {
      registerRecord('teachers', t.id, (ownerId) => serializeTeacher(t, schoolId, ownerId));
    }
    for (const c of database.classes) {
      registerRecord('classes', c.id, (ownerId) => serializeClass(c, schoolId, ownerId));
    }
    for (const w of database.waliKelasHistory ?? []) {
      registerRecord('waliKelasHistory', w.id, (ownerId) => serializeWaliKelas(w, schoolId, ownerId));
    }
    for (const ea of database.extracurricularAssignments ?? []) {
      registerRecord('extracurricularAssignments', ea.id, (ownerId) => serializeEkskulAssignment(ea, schoolId, ownerId));
    }
    for (const s of database.students) {
      registerRecord('students', s.id, (ownerId) => serializeStudent(s, schoolId, ownerId));
    }
  }

  for (const eg of database.extracurricularGrades ?? []) {
    registerRecord('extracurricularGrades', eg.id, (ownerId) => serializeEkskulGrade(eg, schoolId, ownerId));
  }
  for (const a of database.attendance) {
    registerRecord('attendance', a.id, (ownerId) => serializeAttendance(a, schoolId, ownerId));
  }
  for (const g of database.grades) {
    registerRecord('grades', g.id, (ownerId) => serializeGrade(g, schoolId, ownerId));
  }
  for (const d of database.lessonDocuments) {
    const docId = toFirestoreDocId(d.id);
    const key = `lessonDocuments/${docId}`;
    const existingOwner = tracker.owners.get(key);
    // Non-admin Gurus can only update/create their own lesson documents per rules
    if (!isAdminUser && existingOwner && existingOwner !== fbUid) {
      continue;
    }
    registerRecord('lessonDocuments', d.id, (ownerId) => serializeLessonDoc(d, schoolId, ownerId));
  }

  const nextRevision = tracker.syncRevision + 1;
  const schoolKey = `schools/${schoolId}`;
  const schoolOwnerId = tracker.schoolOwnerId ?? fbUid;
  const schoolPayload = serializeSchoolDoc(
    database.school,
    schoolOwnerId,
    nextRevision,
    deviceId,
    deviceLabel,
  );
  const schoolJsonComparable = JSON.stringify({ ...schoolPayload, syncRevision: 0, lastSyncDeviceId: '', lastSyncDeviceLabel: '' });
  const prevSchoolRaw = tracker.docs.get(schoolKey);
  let prevSchoolComparable = '';
  if (prevSchoolRaw) {
    try {
      const parsed = JSON.parse(prevSchoolRaw) as Record<string, unknown>;
      prevSchoolComparable = JSON.stringify({ ...parsed, syncRevision: 0, lastSyncDeviceId: '', lastSyncDeviceLabel: '' });
    } catch {
      prevSchoolComparable = '';
    }
  }

  const ops: WriteOperation[] = [];
  for (const [key, rec] of desiredRecords.entries()) {
    const prevJson = tracker.docs.get(key);
    if (forceFull || prevJson !== rec.json) {
      ops.push({
        kind: 'set',
        collectionName: rec.collectionName,
        docId: rec.docId,
        key,
        serializedJson: rec.json,
        ownerId: rec.ownerId,
        data: rec.data,
      });
    }
  }

  // Deletes for records previously known to exist in Firestore that were removed locally
  const deletableCollections = isAdminUser
    ? new Set([
        'schoolUsers',
        'teachers',
        'classes',
        'waliKelasHistory',
        'extracurricularAssignments',
        'extracurricularGrades',
        'students',
        'attendance',
        'grades',
        'lessonDocuments',
      ])
    : new Set(['lessonDocuments']);

  for (const oldKey of tracker.docs.keys()) {
    if (oldKey === schoolKey || desiredRecords.has(oldKey)) continue;
    const slashIdx = oldKey.indexOf('/');
    if (slashIdx <= 0) continue;
    const colName = oldKey.slice(0, slashIdx);
    const docId = oldKey.slice(slashIdx + 1);
    if (!deletableCollections.has(colName)) continue;
    if (!isAdminUser && colName === 'lessonDocuments' && tracker.owners.get(oldKey) !== fbUid) {
      continue;
    }
    ops.push({
      kind: 'delete',
      collectionName: colName,
      docId,
      key: oldKey,
      serializedJson: '',
      ownerId: tracker.owners.get(oldKey) ?? fbUid,
    });
  }

  const schoolIdentityChanged =
    isAdminUser && (!tracker.schoolExists || forceFull || schoolJsonComparable !== prevSchoolComparable);

  if (ops.length === 0 && !schoolIdentityChanged) {
    return {
      synced: true,
      writtenCount: 0,
      deletedCount: 0,
      revision: tracker.syncRevision,
      message: 'Semua data sudah tersinkron otomatis dengan cloud.',
    };
  }

  // Include school revision stamp so other devices receive the updated revision immediately
  if (isAdminUser) {
    ops.push({
      kind: 'set',
      collectionName: 'schools',
      docId: schoolId,
      key: schoolKey,
      serializedJson: JSON.stringify(schoolPayload),
      ownerId: schoolOwnerId,
      data: schoolPayload,
    });
  }

  // Commit in batches of 400 (well under Firestore's 500 ops limit)
  const CHUNK_SIZE = 400;
  let writtenCount = 0;
  let deletedCount = 0;

  try {
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const chunk = ops.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, op.collectionName, op.docId);
        if (op.kind === 'delete') {
          batch.delete(ref);
          deletedCount += 1;
        } else if (op.data) {
          batch.set(ref, { ...op.data, updatedAt: serverTimestamp() });
          writtenCount += 1;
        }
      }
      await batch.commit();
    }

    if (!isAdminUser && tracker.schoolExists && ops.length > 0) {
      await updateDoc(doc(db, 'schools', schoolId), {
        syncRevision: nextRevision,
        lastSyncDeviceId: clamp(deviceId, 128),
        lastSyncDeviceLabel: clamp(deviceLabel, 64),
        updatedAt: serverTimestamp(),
      });
      writtenCount += 1;
    }
  } catch (err) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    const msg = err instanceof Error ? err.message : String(err ?? '');
    if (
      code === 'unavailable' ||
      msg.includes('client is offline') ||
      msg.includes('Could not reach Cloud Firestore backend')
    ) {
      return {
        synced: false,
        writtenCount: 0,
        deletedCount: 0,
        revision: tracker.syncRevision,
        message: 'Koneksi cloud terputus sementara. Perubahan tersimpan lokal dan akan dikirim ulang otomatis.',
      };
    }
    handleFirestoreError(err, OperationType.WRITE, `schools/${schoolId}`);
  }

  // Update tracker only after commit succeeded
  tracker.schoolExists = true;
  tracker.schoolOwnerId = schoolOwnerId;
  tracker.syncRevision = nextRevision;
  tracker.docs.set(schoolKey, JSON.stringify(schoolPayload));
  for (const op of ops) {
    if (op.kind === 'delete') {
      tracker.docs.delete(op.key);
      tracker.owners.delete(op.key);
    } else {
      tracker.docs.set(op.key, op.serializedJson);
      tracker.owners.set(op.key, op.ownerId);
    }
  }

  return {
    synced: true,
    writtenCount,
    deletedCount,
    revision: nextRevision,
    message: 'Sinkronisasi otomatis ke cloud berhasil.',
  };
}

export interface RealtimeSyncSubscriptionParams {
  schoolId: string;
  fbUser: FirebaseUser;
  isAdminUser: boolean;
  localDeviceId: string;
  tracker: SyncedStateTracker;
  getLocalDb: () => AppDatabase;
  onRemoteDatabase: (payload: {
    database: AppDatabase;
    remoteRevision: number;
    remoteDeviceId?: string;
    remoteDeviceLabel?: string;
    remoteHash: string;
  }) => void;
  onEmptyRemoteSchool: () => void;
  onError: (err: unknown) => void;
}

export function subscribeSchoolRealtimeSync(params: RealtimeSyncSubscriptionParams): Unsubscribe {
  if (!db || !params.fbUser.emailVerified) {
    return () => {};
  }

  const safeSchoolId = isFirestoreId(params.schoolId) ? params.schoolId : 'SMAN1-SYNC';
  const emailNorm = (params.fbUser.email ?? '').trim().toLowerCase();
  const fbUid = params.fbUser.uid;
  const { tracker } = params;

  let schoolData: DocumentData | null = null;
  let schoolHasSnapshot = false;
  const slices = {
    schoolUsers: [] as DocumentData[],
    teachers: [] as DocumentData[],
    classes: [] as DocumentData[],
    waliKelasHistory: [] as DocumentData[],
    extracurricularAssignments: [] as DocumentData[],
    extracurricularGrades: [] as DocumentData[],
    students: [] as DocumentData[],
    attendance: [] as DocumentData[],
    grades: [] as DocumentData[],
    lessonDocuments: [] as DocumentData[],
  };

  const settled = new Set<string>();
  const expectedKeys = [
    'schools',
    'schoolUsers',
    'teachers',
    'classes',
    'waliKelasHistory',
    'extracurricularAssignments',
    'extracurricularGrades',
    'students',
    'attendance',
    'grades',
    'lessonDocuments',
  ];

  let emptyBootstrapTriggered = false;
  let coalesceTimer: number | null = null;
  let disposed = false;

  const flushSnapshots = () => {
    if (disposed) return;
    if (!expectedKeys.every((k) => settled.has(k))) {
      return;
    }

    if (!schoolHasSnapshot || !schoolData) {
      tracker.schoolExists = false;
      if (params.isAdminUser && !emptyBootstrapTriggered) {
        emptyBootstrapTriggered = true;
        params.onEmptyRemoteSchool();
      }
      return;
    }

    tracker.schoolExists = true;
    tracker.schoolOwnerId = typeof schoolData.ownerId === 'string' ? schoolData.ownerId : fbUid;
    tracker.syncRevision = Math.max(tracker.syncRevision, Number(schoolData.syncRevision ?? 0));

    const assembled = assembleDatabaseFromSlices(params.getLocalDb(), schoolData, slices);
    const sPayload = serializeSchoolDoc(
      assembled.school,
      tracker.schoolOwnerId ?? fbUid,
      Number(schoolData.syncRevision ?? 0),
      String(schoolData.lastSyncDeviceId ?? ''),
      String(schoolData.lastSyncDeviceLabel ?? ''),
    );
    tracker.docs.set(`schools/${safeSchoolId}`, JSON.stringify(sPayload));

    params.onRemoteDatabase({
      database: assembled,
      remoteRevision: Number(schoolData.syncRevision ?? 0),
      remoteDeviceId: typeof schoolData.lastSyncDeviceId === 'string' ? schoolData.lastSyncDeviceId : undefined,
      remoteDeviceLabel: typeof schoolData.lastSyncDeviceLabel === 'string' ? schoolData.lastSyncDeviceLabel : undefined,
      remoteHash: computeDatabaseContentHash(assembled),
    });
  };

  const scheduleFlush = () => {
    if (disposed) return;
    if (coalesceTimer !== null) {
      window.clearTimeout(coalesceTimer);
    }
    coalesceTimer = window.setTimeout(() => {
      coalesceTimer = null;
      flushSnapshots();
    }, 220);
  };

  const unsubscribers: Unsubscribe[] = [];

  unsubscribers.push(
    onSnapshot(
      doc(db, 'schools', safeSchoolId),
      (snap) => {
        schoolHasSnapshot = snap.exists();
        schoolData = snap.exists() ? snap.data() : null;
        settled.add('schools');
        scheduleFlush();
      },
      (err) => params.onError(err),
    ),
  );

  const subscribeCol = <K extends keyof typeof slices>(
    key: K,
    q: Query<DocumentData>,
    trackSerializer: (d: DocumentData) => Record<string, unknown> | null,
    trackThisCollection = true,
  ) => {
    const unsub = onSnapshot(
      q,
      (snap) => {
        const docsList = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
        slices[key] = docsList.map((d) => d.data);
        if (trackThisCollection) {
          recordCollectionIntoTracker(tracker, key, docsList, safeSchoolId, fbUid, trackSerializer);
        }
        settled.add(key);
        scheduleFlush();
      },
      (err) => params.onError(err),
    );
    unsubscribers.push(unsub);
  };

  const schoolUsersQ = params.isAdminUser
    ? query(collection(db, 'schoolUsers'), where('schoolId', '==', safeSchoolId), limit(500))
    : query(collection(db, 'schoolUsers'), where('email', '==', emailNorm), limit(5));

  subscribeCol(
    'schoolUsers',
    schoolUsersQ,
    (d) => serializeSchoolUser(docToSchoolUser(d), safeSchoolId, String(d.ownerId)),
    params.isAdminUser,
  );
  subscribeCol(
    'teachers',
    query(collection(db, 'teachers'), where('schoolId', '==', safeSchoolId), limit(500)),
    (d) => serializeTeacher(docToTeacher(d, new Map()), safeSchoolId, String(d.ownerId)),
    params.isAdminUser,
  );
  subscribeCol(
    'classes',
    query(collection(db, 'classes'), where('schoolId', '==', safeSchoolId), limit(300)),
    (d) => serializeClass(docToClass(d), safeSchoolId, String(d.ownerId)),
    params.isAdminUser,
  );
  subscribeCol(
    'waliKelasHistory',
    query(collection(db, 'waliKelasHistory'), where('schoolId', '==', safeSchoolId), limit(500)),
    (d) => serializeWaliKelas(docToWaliKelas(d), safeSchoolId, String(d.ownerId)),
    params.isAdminUser,
  );
  subscribeCol(
    'extracurricularAssignments',
    query(collection(db, 'extracurricularAssignments'), where('schoolId', '==', safeSchoolId), limit(500)),
    (d) => serializeEkskulAssignment(docToEkskulAssignment(d), safeSchoolId, String(d.ownerId)),
    params.isAdminUser,
  );
  subscribeCol(
    'extracurricularGrades',
    query(collection(db, 'extracurricularGrades'), where('schoolId', '==', safeSchoolId), limit(2500)),
    (d) => serializeEkskulGrade(docToEkskulGrade(d), safeSchoolId, String(d.ownerId)),
    true,
  );
  subscribeCol(
    'students',
    query(collection(db, 'students'), where('schoolId', '==', safeSchoolId), limit(2500)),
    (d) => serializeStudent(docToStudent(d, new Map()), safeSchoolId, String(d.ownerId)),
    params.isAdminUser,
  );
  subscribeCol(
    'attendance',
    query(collection(db, 'attendance'), where('schoolId', '==', safeSchoolId), limit(5000)),
    (d) => serializeAttendance(docToAttendance(d), safeSchoolId, String(d.ownerId)),
    true,
  );
  subscribeCol(
    'grades',
    query(collection(db, 'grades'), where('schoolId', '==', safeSchoolId), limit(5000)),
    (d) => serializeGrade(docToGrade(d), safeSchoolId, String(d.ownerId)),
    true,
  );
  subscribeCol(
    'lessonDocuments',
    query(collection(db, 'lessonDocuments'), where('schoolId', '==', safeSchoolId), limit(1000)),
    (d) => serializeLessonDoc(docToLessonDoc(d, new Map()), safeSchoolId, String(d.ownerId)),
    true,
  );

  return () => {
    disposed = true;
    if (coalesceTimer !== null) {
      window.clearTimeout(coalesceTimer);
    }
    for (const unsub of unsubscribers) {
      unsub();
    }
  };
}
