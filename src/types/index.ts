export type UserRole = 'admin' | 'guru';
export type UserStatus = 'active' | 'pending' | 'inactive';
export type SemesterType = 'Ganjil' | 'Genap';
export type Gender = 'L' | 'P';
export type StudentStatus = 'Aktif' | 'Pindah' | 'Lulus' | 'Nonaktif';
export type AttendanceCode = 'H' | 'S' | 'I' | 'A' | 'T';
export type AppThemeId = 'azure' | 'emerald' | 'indigo' | 'amber' | 'rose' | 'slate';

export type NavSection =
  | 'dashboard'
  | 'school'
  | 'users'
  | 'teachers'
  | 'classes'
  | 'homeroom'
  | 'extracurricular'
  | 'students'
  | 'class-roster'
  | 'attendance'
  | 'grades'
  | 'lesson-docs'
  | 'reports'
  | 'master-data'
  | 'import-export'
  | 'settings'
  | 'developer-tools';

export interface MasterSheetBinding {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  syncMode?: 'oauth' | 'apps-script';
  webAppUrl?: string;
  lastPushedAt?: string;
  lastPulledAt?: string;
  deviceLabel?: string;
}

export interface GradingFormula {
  dailyWeight: number; // e.g. 40
  ptsWeight: number;   // e.g. 30
  pasWeight: number;   // e.g. 30
  kkm: number;         // e.g. 75
  dailyMode: 'entered' | 'all3' | 'all4';
  predicateA: number;  // >= 90
  predicateB: number;  // >= 80
  predicateC: number;  // >= 70
}

export interface ReportSignatureConfig {
  city: string;
  dateLabel?: string;
  leftTopText: string;
  leftTitle: string;
  leftName: string;
  leftNip: string;
  leftSignatureUrl?: string;
  rightTitle: string;
  rightName: string;
  rightNip: string;
  rightSignatureUrl?: string;
}

export interface SchoolIdentity {
  id: string;
  name: string;
  npsn: string;
  nss: string;
  level: string;
  status: 'Negeri' | 'Swasta';
  address: string;
  village: string;
  district: string;
  city: string;
  province: string;
  postalCode: string;
  email: string;
  phone: string;
  website: string;
  principalName: string;
  principalNip: string;
  activeYear: string;
  activeSemester: SemesterType;
  logoUrl: string;
  invitationCode: string;
  gradingFormula: GradingFormula;
  subjects: string[];
  attendanceLateNoteRequired: boolean;
  reportFooterCity: string;
  reportSignature?: ReportSignatureConfig;
  version: number;
  updatedAt: string;
}

export interface UserPermissions {
  canManageSchool: boolean;
  canManageUsers: boolean;
  canManageTeachers: boolean;
  canManageClasses: boolean;
  canManageStudents: boolean;
  canInputAttendance: boolean;
  canEditSavedAttendance: boolean;
  canInputGrades: boolean;
  canManageDocs: boolean;
  canViewReports: boolean;
  canExportData: boolean;
  allowedClassIds: string[];
  allowedSubjects: string[];
}

export interface UserAccount {
  id: string;
  fullName: string;
  email: string;
  nip: string;
  phone: string;
  username: string;
  role: UserRole;
  status: UserStatus;
  passwordHash: string;
  passwordSalt: string;
  teacherId?: string;
  permissions: UserPermissions;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Teacher {
  id: string;
  nip: string;
  nuptk: string;
  fullName: string;
  birthPlace: string;
  birthDate: string;
  gender: Gender;
  address: string;
  phone: string;
  email: string;
  lastEducation: string;
  employmentStatus: 'PNS' | 'PPPK' | 'GTY' | 'Honorer';
  subject: string;
  position: string;
  photoUrl: string;
  username: string;
  isActive: boolean;
  version: number;
  updatedAt: string;
}

export interface SchoolClass {
  id: string;
  gradeLevel: 'X' | 'XI' | 'XII';
  major: string;
  name: string;
  academicYear: string;
  capacity: number;
  homeroomTeacherId: string;
  version: number;
  updatedAt: string;
}

export interface WaliKelasAssignment {
  id: string;
  classId: string;
  teacherId: string;
  academicYear: string;
  semester: SemesterType;
  isActive: boolean;
  assignedAt: string;
  endedAt?: string;
}

export type ExtracurricularName =
  | 'Voli Putra'
  | 'Voli Putri'
  | 'Basket Putra'
  | 'Basket Putri'
  | 'Futsal Putra'
  | 'Futsal Putri'
  | 'Pramuka'
  | 'PMR'
  | 'Paskibra'
  | 'English Club'
  | 'Sepakbola'
  | 'Bulutangkis'
  | 'Gulat'
  | 'OSIS'
  | 'MPK';

export interface ExtracurricularAssignment {
  id: string;
  extracurricular: ExtracurricularName | string;
  teacherId: string;
  coachName?: string;
  academicYear: string;
  semester: SemesterType;
  scheduleNote?: string;
  isActive: boolean;
  assignedAt: string;
  endedAt?: string;
}

export type ExtracurricularPredicate = 'Sangat Baik' | 'Baik' | 'Cukup' | 'Kurang';

export interface ExtracurricularGradeRecord {
  id: string; // `${studentId}_${extracurricular}_${academicYear}_${semester}`
  studentId: string;
  classId: string;
  extracurricular: ExtracurricularName | string;
  coachName?: string;
  academicYear: string;
  semester: SemesterType;
  score: number | null;
  predicate: ExtracurricularPredicate;
  description: string;
  recordedBy: string;
  version: number;
  updatedAt: string;
}

export interface StudentAcademicEvent {
  id: string;
  date: string;
  type: 'Masuk' | 'Pindah Kelas' | 'Kenaikan' | 'Status';
  description: string;
}

export interface Student {
  id: string; // Mandatory unique internal ID (even if NIS & NISN are empty)
  nis: string; // Optional
  nisn: string; // Optional
  fullName: string;
  gender: Gender;
  birthPlace: string;
  birthDate: string;
  address: string;
  parentName: string;
  parentPhone: string;
  parentEmail: string;
  classId: string;
  entryYear: string;
  status: StudentStatus;
  photoUrl: string;
  academicHistory: StudentAcademicEvent[];
  version: number;
  updatedAt: string;
}

export interface AttendanceRecord {
  id: string; // `${studentId}_${date}` to prevent duplicates
  studentId: string;
  classId: string;
  date: string; // YYYY-MM-DD
  status: AttendanceCode;
  note: string;
  recordedBy: string;
  academicYear: string;
  semester: SemesterType;
  version: number;
  updatedAt: string;
}

export interface GradeRecord {
  id: string; // `${studentId}_${subject}_${academicYear}_${semester}`
  studentId: string;
  classId: string;
  subject: string;
  teacherId: string;
  academicYear: string;
  semester: SemesterType;
  nh1: number | null;
  nh2: number | null;
  nh3: number | null;
  nh4?: number | null;
  pts: number | null;
  pas: number | null;
  finalScore: number;
  predicate: 'A' | 'B' | 'C' | 'D';
  passed: boolean;
  version: number;
  updatedAt: string;
}

export type LessonDocCategory =
  | 'Kalender Pendidikan'
  | 'Program Tahunan (Prota)'
  | 'Program Semester (Promes)'
  | 'Capaian Pembelajaran (CP)'
  | 'Tujuan Pembelajaran (TP)'
  | 'Alur Tujuan Pembelajaran (ATP)'
  | 'Modul Ajar'
  | 'RPP'
  | 'KKTP'
  | 'Jurnal Mengajar'
  | 'Daftar Hadir'
  | 'Kisi-kisi Soal'
  | 'Soal Evaluasi'
  | 'Analisis Hasil Penilaian'
  | 'Program Remedial'
  | 'Program Pengayaan'
  | 'Dokumen Pendukung Lainnya';

export interface LessonDocument {
  id: string;
  title: string;
  category: LessonDocCategory;
  academicYear: string;
  semester: SemesterType;
  subject: string;
  teacherId: string;
  teacherName: string;
  fileName: string;
  fileType: 'DOCX' | 'PDF' | 'XLSX' | 'TXT';
  fileSizeKb: number;
  contentText: string;
  htmlPreview?: string;
  base64Data?: string;
  version: number;
  updatedAt: string;
}

export interface ActivityLog {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  module: string;
  action: string;
  type: 'auth' | 'data' | 'system' | 'sync';
  createdAt: string;
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  level: 'info' | 'warning' | 'success';
  read: boolean;
  createdAt: string;
}

export interface SyncConflict {
  id: string;
  entityType: string;
  entityLabel: string;
  localSummary: string;
  remoteSummary: string;
  localUpdatedAt: string;
  remoteUpdatedAt: string;
}

export interface AppDatabase {
  school: SchoolIdentity;
  users: UserAccount[];
  teachers: Teacher[];
  classes: SchoolClass[];
  waliKelasHistory: WaliKelasAssignment[];
  extracurricularAssignments: ExtracurricularAssignment[];
  extracurricularGrades: ExtracurricularGradeRecord[];
  students: Student[];
  attendance: AttendanceRecord[];
  grades: GradeRecord[];
  lessonDocuments: LessonDocument[];
  activityLogs: ActivityLog[];
  notifications: AppNotification[];
  pendingSyncCount: number;
  lastSyncedAt: string;
}
