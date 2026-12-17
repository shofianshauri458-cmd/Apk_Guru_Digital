import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXTRACURRICULAR_OPTIONS,
  EXTRACURRICULAR_PREDICATES,
  assignExtracurricularCoach,
  assignHomeroomTeacher,
  buildDefaultExtracurricularDescription,
  buildExtracurricularGradeId,
  buildOverallGradeReportRows,
  buildSchoolReportPayload,
  buildStudentExportRow,
  buildStudentTemplateRow,
  clearExtracurricularGradesForScope,
  clearTeacherFromExtracurriculars,
  computeAttendanceChartByPeriod,
  computeAttendanceStats,
  computeDailyAverage,
  computeDashboardAnalytics,
  computeDashboardSummary,
  computeExtracurricularGradeStats,
  computeExtracurricularPredicateFromScore,
  computeFinalScoreAndPredicate,
  computeGradeStats,
  computeGradesAnalytics,
  computeStudentsPerClassChart,
  deactivateExtracurricularCoach,
  deleteAttendanceByClassAndDate,
  deleteAttendanceRecords,
  deleteExtracurricularCoach,
  deleteExtracurricularGrade,
  detectEditConflict,
  filterExtracurricularAssignments,
  filterExtracurricularGrades,
  formatClassToastLabel,
  formatCombinedNisNisn,
  hasAnyGradeScore,
  mergeMissingTeacherSubjects,
  parseCombinedNisNisn,
  resolveExtracurricularCoachName,
  sortClassesByLevelAndName,
  syncSubjectsWithTeachers,
  updateAttendanceRecord,
  upsertAttendanceBatch,
  upsertExtracurricularGrades,
  validateClassPayload,
  validateGradingFormula,
  validateStudentImportRows,
  validateStudentPayload,
} from './calculations';
import type { AttendanceRecord, GradeRecord, GradingFormula, SchoolClass, Student, Teacher, WaliKelasAssignment } from '../types';

const baseFormula: GradingFormula = {
  dailyWeight: 40,
  ptsWeight: 30,
  pasWeight: 30,
  kkm: 75,
  dailyMode: 'entered',
  predicateA: 90,
  predicateB: 80,
  predicateC: 70,
};

test('grading formula validation enforces 100% weight sum and predicate order', () => {
  assert.equal(validateGradingFormula(baseFormula).valid, true);
  assert.equal(
    validateGradingFormula({ ...baseFormula, pasWeight: 20 }).valid,
    false
  );
  assert.equal(
    validateGradingFormula({ ...baseFormula, predicateB: 95 }).valid,
    false
  );
});

test('dynamic grading formula computes final score, predicate, and KKM pass status', () => {
  const scores = { nh1: 80, nh2: 90, nh3: null, nh4: null, pts: 84, pas: 88 };
  const result = computeFinalScoreAndPredicate(scores, baseFormula);
  // dailyAvg = 85; weighted = 85*0.4 + 84*0.3 + 88*0.3 = 34 + 25.2 + 26.4 = 85.6
  assert.equal(result.dailyAvg, 85);
  assert.equal(result.finalScore, 85.6);
  assert.equal(result.predicate, 'B');
  assert.equal(result.passed, true);

  // Changing formula dynamically shifts score
  const heavyPas: GradingFormula = { ...baseFormula, dailyWeight: 20, ptsWeight: 20, pasWeight: 60 };
  const shifted = computeFinalScoreAndPredicate(scores, heavyPas);
  // 85*0.2 + 84*0.2 + 88*0.6 = 17 + 16.8 + 52.8 = 86.6
  assert.equal(shifted.finalScore, 86.6);
});

test('attendance batch upsert prevents duplicate records for same student and date', () => {
  const initial = upsertAttendanceBatch([], [
    {
      studentId: 'SIS-1',
      classId: 'CLS-1',
      date: '2026-12-12',
      status: 'H',
      note: '',
      recordedBy: 'Admin',
      academicYear: '2026/2027',
      semester: 'Ganjil',
    },
  ]);
  const updated = upsertAttendanceBatch(initial, [
    {
      studentId: 'SIS-1',
      classId: 'CLS-1',
      date: '2026-12-12',
      status: 'S',
      note: 'Demam',
      recordedBy: 'Admin',
      academicYear: '2026/2027',
      semester: 'Ganjil',
    },
  ]);
  assert.equal(updated.length, 1);
  assert.equal(updated[0].status, 'S');
  assert.equal(updated[0].note, 'Demam');

  const stats = computeAttendanceStats(updated);
  assert.equal(stats.S, 1);
  assert.equal(stats.presentRate, 0);
});

test('student validation allows empty NIS and NISN without failing', () => {
  const res = validateStudentPayload({
    fullName: 'Budi Santoso',
    nis: '',
    nisn: '',
    gender: 'L',
    status: 'Aktif',
  });
  assert.equal(res.valid, true);
  assert.equal(res.errors.length, 0);
});

test('assignHomeroomTeacher ensures only one active homeroom teacher per class period', () => {
  const classes: SchoolClass[] = [
    {
      id: 'CLS-1',
      gradeLevel: 'X',
      major: 'IPA',
      name: 'X IPA 1',
      academicYear: '2026/2027',
      capacity: 36,
      homeroomTeacherId: 'GUR-1',
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
  ];
  const history: WaliKelasAssignment[] = [
    {
      id: 'WK-1',
      classId: 'CLS-1',
      teacherId: 'GUR-1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      isActive: true,
      assignedAt: '2026-07-01T00:00:00Z',
    },
  ];
  const next = assignHomeroomTeacher(classes, history, {
    classId: 'CLS-1',
    teacherId: 'GUR-2',
    academicYear: '2026/2027',
    semester: 'Ganjil',
  });
  const activeForClass = next.history.filter((h) => h.classId === 'CLS-1' && h.isActive);
  assert.equal(activeForClass.length, 1);
  assert.equal(activeForClass[0].teacherId, 'GUR-2');
  assert.equal(next.classes[0].homeroomTeacherId, 'GUR-2');
});

test('student import validation detects duplicates and accepts optional NIS/NISN', () => {
  const classes: SchoolClass[] = [
    {
      id: 'CLS-1',
      gradeLevel: 'X',
      major: 'Merdeka',
      name: 'X-1',
      academicYear: '2026/2027',
      capacity: 36,
      homeroomTeacherId: 'GUR-1',
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
  ];
  const existing: Student[] = [
    {
      id: 'SIS-1',
      nis: '1001',
      nisn: '009911',
      fullName: 'Siti Aminah',
      gender: 'P',
      birthPlace: 'Bandung',
      birthDate: '2010-01-01',
      address: 'Jl. Merdeka',
      parentName: 'Ahmad',
      parentPhone: '08123',
      parentEmail: '',
      classId: 'CLS-1',
      entryYear: '2026',
      status: 'Aktif',
      photoUrl: '',
      academicHistory: [],
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
  ];

  const report = validateStudentImportRows(
    [
      { 'Nama Siswa': 'Siti Aminah', 'NIS/NISN': '1001', Kelas: 'X-1' },
      { 'NIS/NISN': '', 'Nama Siswa': 'Andi Wijaya', 'Jenis Kelamin': 'L', Kelas: 'X-1' },
      { 'NIS/NISN': '241099 / 0099887766', 'Nama Siswa': 'Dewi Lestari', 'Jenis Kelamin': 'P', Kelas: 'X-1' },
      { 'Nama Siswa': '', Kelas: 'X-1' },
    ],
    existing,
    classes
  );

  assert.equal(report.validRows.length, 2);
  assert.equal(report.validRows[0].fullName, 'Andi Wijaya');
  assert.equal(report.validRows[1].fullName, 'Dewi Lestari');
  assert.equal(report.validRows[1].nis, '241099');
  assert.equal(report.validRows[1].nisn, '0099887766');
  assert.equal(report.duplicateCount, 1);
  assert.equal(report.errors.length, 2);

  const tplKeys = Object.keys(buildStudentTemplateRow('X.1'));
  assert.deepEqual(tplKeys.slice(0, 4), ['NIS/NISN', 'Nama Siswa', 'Jenis Kelamin', 'Kelas']);

  const exportKeys = Object.keys(buildStudentExportRow(existing[0], 'X-1'));
  assert.deepEqual(exportKeys.slice(0, 4), ['NIS/NISN', 'Nama Siswa', 'Jenis Kelamin', 'Kelas']);
});

test('formatCombinedNisNisn and parseCombinedNisNisn merge and split cleanly', () => {
  assert.equal(formatCombinedNisNisn('241001', '0081234501'), '241001 / 0081234501');
  assert.equal(formatCombinedNisNisn('241001', ''), '241001');
  assert.equal(formatCombinedNisNisn('', '0081234501'), '0081234501');
  assert.equal(formatCombinedNisNisn('', ''), '');

  assert.deepEqual(parseCombinedNisNisn('241001 / 0081234501'), { nis: '241001', nisn: '0081234501' });
  assert.deepEqual(parseCombinedNisNisn('241001'), { nis: '241001', nisn: '' });
  assert.deepEqual(parseCombinedNisNisn('/ 0081234501'), { nis: '', nisn: '0081234501' });
  assert.deepEqual(parseCombinedNisNisn('  '), { nis: '', nisn: '' });
});

test('grade summary stats and edit conflict detection work accurately', () => {
  const stats = computeGradeStats([
    {
      id: 'G1',
      studentId: 'S1',
      classId: 'C1',
      subject: 'Matematika',
      teacherId: 'T1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 80,
      nh2: 80,
      nh3: null,
      nh4: null,
      pts: 80,
      pas: 80,
      finalScore: 80,
      predicate: 'B',
      passed: true,
      version: 1,
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'G2',
      studentId: 'S2',
      classId: 'C1',
      subject: 'Matematika',
      teacherId: 'T1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 60,
      nh2: 60,
      nh3: null,
      nh4: null,
      pts: 60,
      pas: 60,
      finalScore: 60,
      predicate: 'D',
      passed: false,
      version: 1,
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ]);

  assert.equal(stats.average, 70);
  assert.equal(stats.highest, 80);
  assert.equal(stats.lowest, 60);
  assert.equal(stats.passRate, 50);

  assert.equal(detectEditConflict(1, '2026-12-01T00:00:00Z', 2, '2026-12-02T00:00:00Z'), true);
  assert.equal(detectEditConflict(2, '2026-12-02T00:00:00Z', 2, '2026-12-02T00:00:00Z'), false);
});

test('class payload validation requires class name and formats toast labels cleanly', () => {
  assert.equal(validateClassPayload({ gradeLevel: 'X', name: '   ' }).valid, false);
  const ok = validateClassPayload({ gradeLevel: 'X', name: '  Kelas X. 1  ' });
  assert.equal(ok.valid, true);
  assert.equal(ok.normalizedName, 'Kelas X. 1');

  assert.equal(formatClassToastLabel('Kelas X. 1'), 'Kelas X. 1');
  assert.equal(formatClassToastLabel('kelas X. 1'), 'kelas X. 1');
  assert.equal(formatClassToastLabel('X.1'), 'Kelas X.1');
});

test('computeDashboardSummary clears all chart and recap stats immediately when students or grades are empty', () => {
  const sampleStudent: Student = {
    id: 'SIS-1',
    nis: '1001',
    nisn: '',
    fullName: 'Raka Pratama',
    gender: 'L',
    birthPlace: '',
    birthDate: '',
    address: '',
    parentName: '',
    parentPhone: '',
    parentEmail: '',
    classId: 'CLS-1',
    entryYear: '2026',
    status: 'Aktif',
    photoUrl: '',
    academicHistory: [],
    version: 1,
    updatedAt: '2026-12-12T00:00:00Z',
  };
  const sampleAttendance: AttendanceRecord[] = [
    {
      id: 'SIS-1_2026-12-12',
      studentId: 'SIS-1',
      classId: 'CLS-1',
      date: '2026-12-12',
      status: 'H',
      note: '',
      recordedBy: 'Admin',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      version: 1,
      updatedAt: '2026-12-12T00:00:00Z',
    },
  ];
  const sampleGrades: GradeRecord[] = [
    {
      id: 'G1',
      studentId: 'SIS-1',
      classId: 'CLS-1',
      subject: 'Matematika',
      teacherId: 'GUR-1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 90,
      nh2: 90,
      nh3: null,
      nh4: null,
      pts: 90,
      pas: 90,
      finalScore: 90,
      predicate: 'A',
      passed: true,
      version: 1,
      updatedAt: '2026-12-12T00:00:00Z',
    },
  ];

  // With populated student & grade data
  const populated = computeDashboardSummary({
    students: [sampleStudent],
    attendance: sampleAttendance,
    grades: sampleGrades,
    today: '2026-12-12',
  });
  assert.equal(populated.activeStudents.length, 1);
  assert.equal(populated.todayStats.presentRate, 100);
  assert.equal(populated.attendanceTrend.length, 1);
  assert.equal(populated.subjectAverages.length, 1);
  assert.equal(populated.gradeStats.average, 90);

  // When all students are empty (even if orphaned attendance/grade records linger)
  const emptyStudents = computeDashboardSummary({
    students: [],
    attendance: sampleAttendance,
    grades: sampleGrades,
    today: '2026-12-12',
  });
  assert.equal(emptyStudents.activeStudents.length, 0);
  assert.equal(emptyStudents.todayStats.total, 0);
  assert.equal(emptyStudents.todayStats.presentRate, 0);
  assert.equal(emptyStudents.overallStats.total, 0);
  assert.equal(emptyStudents.overallStats.presentRate, 0);
  assert.deepEqual(emptyStudents.attendanceTrend, []);
  assert.equal(emptyStudents.gradeStats.average, 0);
  assert.equal(emptyStudents.gradeStats.passRate, 0);
  assert.deepEqual(emptyStudents.subjectAverages, []);

  // When grades are cleared or contain only null components
  const blankGrade: GradeRecord = {
    ...sampleGrades[0],
    nh1: null,
    nh2: null,
    nh3: null,
    nh4: null,
    pts: null,
    pas: null,
    finalScore: 0,
  };
  assert.equal(hasAnyGradeScore(blankGrade), false);
  const emptyGrades = computeDashboardSummary({
    students: [sampleStudent],
    attendance: sampleAttendance,
    grades: [blankGrade],
    today: '2026-12-12',
  });
  assert.equal(emptyGrades.gradeStats.count, 0);
  assert.equal(emptyGrades.gradeStats.average, 0);
  assert.deepEqual(emptyGrades.subjectAverages, []);
});

test('syncSubjectsWithTeachers clears stale initial subjects when all teachers are deleted and follows new teachers', () => {
  const mkTeacher = (id: string, subject: string): Pick<Teacher, 'id' | 'subject'> => ({ id, subject });
  const initialSubjects = ['Matematika', 'Bahasa Indonesia', 'Fisika', 'Kimia', 'Biologi'];
  const initialTeachers = [
    mkTeacher('G1', 'Matematika'),
    mkTeacher('G2', 'Bahasa Indonesia'),
    mkTeacher('G3', 'Fisika'),
  ];

  // 1. Delete all teachers -> subjects become completely empty (no stale initial subjects)
  const afterClear = syncSubjectsWithTeachers({
    currentSubjects: initialSubjects,
    prevTeachers: initialTeachers,
    nextTeachers: [],
  });
  assert.deepEqual(afterClear, []);

  // 2. Add new teacher roster -> subjects reflect ONLY the new teachers
  const newTeacher1 = [mkTeacher('G10', 'PJOK')];
  const afterAdd1 = syncSubjectsWithTeachers({
    currentSubjects: initialSubjects, // even if stale array was still present
    prevTeachers: [],
    nextTeachers: newTeacher1,
  });
  assert.deepEqual(afterAdd1, ['PJOK']);

  // 3. Add a second teacher -> appended cleanly without duplicates
  const newTeachers2 = [mkTeacher('G10', 'PJOK'), mkTeacher('G11', 'Seni Budaya'), mkTeacher('G12', 'pjok')];
  const afterAdd2 = syncSubjectsWithTeachers({
    currentSubjects: afterAdd1,
    prevTeachers: newTeacher1,
    nextTeachers: newTeachers2,
  });
  assert.deepEqual(afterAdd2, ['PJOK', 'Seni Budaya']);

  // 4. Edit teacher's subject -> replaces orphaned subject with updated one
  const editedTeachers = [mkTeacher('G10', 'PJOK'), mkTeacher('G11', 'Prakarya')];
  const afterEdit = syncSubjectsWithTeachers({
    currentSubjects: afterAdd2,
    prevTeachers: newTeachers2,
    nextTeachers: editedTeachers,
  });
  assert.deepEqual(afterEdit, ['PJOK', 'Prakarya']);

  // 5. Delete single teacher -> removes their subject if no other teacher teaches it
  const afterDeleteOne = syncSubjectsWithTeachers({
    currentSubjects: afterEdit,
    prevTeachers: editedTeachers,
    nextTeachers: [mkTeacher('G10', 'PJOK')],
  });
  assert.deepEqual(afterDeleteOne, ['PJOK']);

  // 6. Merge missing subjects preserves order and deduplicates case-insensitively
  assert.deepEqual(
    mergeMissingTeacherSubjects(['PJOK'], [mkTeacher('G1', 'pjok'), mkTeacher('G2', 'Bahasa Arab')]),
    ['PJOK', 'Bahasa Arab']
  );
});

test('computeStudentsPerClassChart aggregates active students and gender breakdown per class', () => {
  const classes: SchoolClass[] = [
    {
      id: 'CLS-11',
      gradeLevel: 'XI',
      major: '',
      name: 'XI.1',
      academicYear: '2026/2027',
      capacity: 36,
      homeroomTeacherId: '',
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
    {
      id: 'CLS-10',
      gradeLevel: 'X',
      major: '',
      name: 'X.1',
      academicYear: '2026/2027',
      capacity: 36,
      homeroomTeacherId: '',
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
  ];
  const mkStu = (id: string, classId: string, gender: 'L' | 'P', status: Student['status'] = 'Aktif'): Student => ({
    id,
    nis: '',
    nisn: '',
    fullName: `Siswa ${id}`,
    gender,
    birthPlace: '',
    birthDate: '',
    address: '',
    parentName: '',
    parentPhone: '',
    parentEmail: '',
    classId,
    entryYear: '2026',
    status,
    photoUrl: '',
    academicHistory: [],
    version: 1,
    updatedAt: '2026-07-01T00:00:00Z',
  });
  const students = [
    mkStu('S1', 'CLS-10', 'L'),
    mkStu('S2', 'CLS-10', 'P'),
    mkStu('S3', 'CLS-10', 'P', 'Pindah'),
    mkStu('S4', 'CLS-11', 'L'),
  ];

  const chart = computeStudentsPerClassChart(students, classes);
  assert.equal(chart.length, 2);
  assert.equal(chart[0].classId, 'CLS-10');
  assert.equal(chart[0].activeCount, 2);
  assert.equal(chart[0].totalCount, 3);
  assert.equal(chart[0].maleCount, 1);
  assert.equal(chart[0].femaleCount, 1);
  assert.equal(chart[1].classId, 'CLS-11');
  assert.equal(chart[1].activeCount, 1);
});

test('computeAttendanceChartByPeriod supports daily, weekly, monthly, and semester views', () => {
  const students: Student[] = [
    {
      id: 'S1',
      nis: '',
      nisn: '',
      fullName: 'Budi',
      gender: 'L',
      birthPlace: '',
      birthDate: '',
      address: '',
      parentName: '',
      parentPhone: '',
      parentEmail: '',
      classId: 'C1',
      entryYear: '2026',
      status: 'Aktif',
      photoUrl: '',
      academicHistory: [],
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
  ];
  const mkAtt = (date: string, status: AttendanceRecord['status'], semester: AttendanceRecord['semester']): AttendanceRecord => ({
    id: `S1_${date}`,
    studentId: 'S1',
    classId: 'C1',
    date,
    status,
    note: '',
    recordedBy: 'Admin',
    academicYear: '2026/2027',
    semester,
    version: 1,
    updatedAt: '2026-12-01T00:00:00Z',
  });

  const records = [
    mkAtt('2026-10-05', 'H', 'Ganjil'),
    mkAtt('2026-10-06', 'A', 'Ganjil'),
    mkAtt('2026-11-16', 'H', 'Ganjil'),
    mkAtt('2027-01-12', 'H', 'Genap'),
  ];

  const daily = computeAttendanceChartByPeriod({ attendance: records, students, period: 'daily' });
  assert.equal(daily.length, 4);
  assert.equal(daily[0].presentRate, 100);
  assert.equal(daily[1].presentRate, 0);

  const weekly = computeAttendanceChartByPeriod({ attendance: records, students, period: 'weekly' });
  assert.equal(weekly.length, 3);
  assert.equal(weekly[0].presentRate, 50);

  const monthly = computeAttendanceChartByPeriod({ attendance: records, students, period: 'monthly' });
  assert.equal(monthly.length, 3);
  assert.equal(monthly[0].H, 1);
  assert.equal(monthly[0].A, 1);

  const semester = computeAttendanceChartByPeriod({ attendance: records, students, period: 'semester' });
  assert.equal(semester.length, 2);
  assert.equal(semester[0].key, '2026/2027__Ganjil');
  assert.equal(semester[1].key, '2026/2027__Genap');
});

test('computeGradesAnalytics computes subject, class, component averages, and predicate distribution', () => {
  const classes: SchoolClass[] = [
    {
      id: 'C1',
      gradeLevel: 'X',
      major: 'Merdeka',
      name: 'X-1',
      academicYear: '2026/2027',
      capacity: 36,
      homeroomTeacherId: '',
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
  ];
  const students: Student[] = [
    {
      id: 'S1',
      nis: '',
      nisn: '',
      fullName: 'Siti',
      gender: 'P',
      birthPlace: '',
      birthDate: '',
      address: '',
      parentName: '',
      parentPhone: '',
      parentEmail: '',
      classId: 'C1',
      entryYear: '2026',
      status: 'Aktif',
      photoUrl: '',
      academicHistory: [],
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
  ];
  const grades: GradeRecord[] = [
    {
      id: 'G1',
      studentId: 'S1',
      classId: 'C1',
      subject: 'Matematika',
      teacherId: 'T1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 90,
      nh2: 90,
      nh3: null,
      nh4: null,
      pts: 92,
      pas: 94,
      finalScore: 92,
      predicate: 'A',
      passed: true,
      version: 1,
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  const analytics = computeGradesAnalytics({ grades, students, classes });
  assert.equal(analytics.stats.average, 92);
  assert.equal(analytics.bySubject[0].dailyAvg, 90);
  assert.equal(analytics.bySubject[0].ptsAvg, 92);
  assert.equal(analytics.bySubject[0].pasAvg, 94);
  assert.equal(analytics.byClass[0].className, 'X-1');
  assert.equal(analytics.predicateDistribution.find((p) => p.predicate === 'A')?.count, 1);
  assert.equal(analytics.predicateDistribution.find((p) => p.predicate === 'A')?.percentage, 100);
});

test('computeDashboardAnalytics filters KPI, donuts, and daily/monthly attendance by class, semester, and year', () => {
  const teachers: Teacher[] = [
    {
      id: 'T1',
      nip: '',
      nuptk: '',
      fullName: 'Pak Budi',
      birthPlace: '',
      birthDate: '',
      gender: 'L',
      address: '',
      phone: '',
      email: '',
      lastEducation: 'S1',
      employmentStatus: 'PNS',
      subject: 'Matematika',
      position: 'Guru',
      photoUrl: '',
      username: 'budi',
      isActive: true,
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
  ];
  const classes: SchoolClass[] = [
    {
      id: 'C1',
      gradeLevel: 'X',
      major: 'Merdeka',
      name: 'X-1',
      academicYear: '2026/2027',
      capacity: 36,
      homeroomTeacherId: 'T1',
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
    {
      id: 'C2',
      gradeLevel: 'XI',
      major: 'IPA',
      name: 'XI-1',
      academicYear: '2025/2026',
      capacity: 36,
      homeroomTeacherId: '',
      version: 1,
      updatedAt: '2025-07-01T00:00:00Z',
    },
  ];
  const mkStudent = (id: string, classId: string, gender: 'L' | 'P'): Student => ({
    id,
    nis: '',
    nisn: '',
    fullName: `Siswa ${id}`,
    gender,
    birthPlace: '',
    birthDate: '',
    address: '',
    parentName: '',
    parentPhone: '',
    parentEmail: '',
    classId,
    entryYear: '2026',
    status: 'Aktif',
    photoUrl: '',
    academicHistory: [],
    version: 1,
    updatedAt: '2026-07-01T00:00:00Z',
  });
  const students = [mkStudent('S1', 'C1', 'L'), mkStudent('S2', 'C2', 'P')];
  const attendance: AttendanceRecord[] = [
    {
      id: 'S1_2026-10-05',
      studentId: 'S1',
      classId: 'C1',
      date: '2026-10-05',
      status: 'H',
      note: '',
      recordedBy: 'Admin',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      version: 1,
      updatedAt: '2026-10-05T00:00:00Z',
    },
    {
      id: 'S2_2026-02-10',
      studentId: 'S2',
      classId: 'C2',
      date: '2026-02-10',
      status: 'A',
      note: '',
      recordedBy: 'Admin',
      academicYear: '2025/2026',
      semester: 'Genap',
      version: 1,
      updatedAt: '2026-02-10T00:00:00Z',
    },
  ];
  const grades: GradeRecord[] = [
    {
      id: 'G1',
      studentId: 'S1',
      classId: 'C1',
      subject: 'Matematika',
      teacherId: 'T1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 88,
      nh2: null,
      nh3: null,
      nh4: null,
      pts: 85,
      pas: 90,
      finalScore: 87.7,
      predicate: 'B',
      passed: true,
      version: 1,
      updatedAt: '2026-10-10T00:00:00Z',
    },
    {
      id: 'G2',
      studentId: 'S2',
      classId: 'C2',
      subject: 'Fisika',
      teacherId: 'T1',
      academicYear: '2025/2026',
      semester: 'Genap',
      nh1: 60,
      nh2: null,
      nh3: null,
      nh4: null,
      pts: 62,
      pas: 64,
      finalScore: 61.8,
      predicate: 'D',
      passed: false,
      version: 1,
      updatedAt: '2026-02-20T00:00:00Z',
    },
  ];

  const all = computeDashboardAnalytics({
    teachers,
    classes,
    students,
    attendance,
    grades,
    activeYear: '2026/2027',
    filters: { classId: 'ALL', semester: 'ALL', academicYear: 'ALL' },
    today: '2026-10-05',
  });
  assert.equal(all.teacherCount, 1);
  assert.equal(all.studentCount, 2);
  assert.equal(all.classCount, 2);
  assert.equal(all.attendanceStats.total, 2);
  assert.equal(all.attendanceStats.presentRate, 50);
  assert.equal(all.gradePassedCount, 1);
  assert.equal(all.gradeFailedCount, 1);
  assert.equal(all.dailyAttendance.length, 2);
  assert.equal(all.monthlyAttendance.length, 2);

  const filteredGanjilC1 = computeDashboardAnalytics({
    teachers,
    classes,
    students,
    attendance,
    grades,
    activeYear: '2026/2027',
    filters: { classId: 'C1', semester: 'Ganjil', academicYear: '2026/2027' },
    today: '2026-10-05',
  });
  assert.equal(filteredGanjilC1.studentCount, 1);
  assert.equal(filteredGanjilC1.classCount, 1);
  assert.equal(filteredGanjilC1.attendanceStats.H, 1);
  assert.equal(filteredGanjilC1.attendanceStats.presentRate, 100);
  assert.equal(filteredGanjilC1.gradePassedCount, 1);
  assert.equal(filteredGanjilC1.gradeFailedCount, 0);
  assert.equal(filteredGanjilC1.dailyAttendance.length, 1);
  assert.equal(filteredGanjilC1.monthlyAttendance.length, 1);
});

test('attendance edit and delete helpers update records cleanly without duplicates', () => {
  const initial = upsertAttendanceBatch([], [
    {
      studentId: 'SIS-1',
      classId: 'CLS-1',
      date: '2026-12-10',
      status: 'H',
      note: '',
      recordedBy: 'Admin',
      academicYear: '2026/2027',
      semester: 'Ganjil',
    },
    {
      studentId: 'SIS-2',
      classId: 'CLS-1',
      date: '2026-12-10',
      status: 'A',
      note: 'Tanpa keterangan',
      recordedBy: 'Admin',
      academicYear: '2026/2027',
      semester: 'Ganjil',
    },
  ]);

  const edited = updateAttendanceRecord(initial, {
    id: 'SIS-2_2026-12-10',
    date: '2026-12-11',
    status: 'I',
    note: 'Izin keluarga',
    recordedBy: 'Admin',
  });
  assert.equal(edited.length, 2);
  const moved = edited.find((r) => r.studentId === 'SIS-2');
  assert.equal(moved?.id, 'SIS-2_2026-12-11');
  assert.equal(moved?.status, 'I');
  assert.equal(moved?.note, 'Izin keluarga');
  assert.equal(moved?.version, 2);

  const afterSingleDelete = deleteAttendanceRecords(edited, ['SIS-1_2026-12-10']);
  assert.equal(afterSingleDelete.length, 1);
  assert.equal(afterSingleDelete[0]?.studentId, 'SIS-2');

  const afterDateDelete = deleteAttendanceByClassAndDate(afterSingleDelete, 'CLS-1', '2026-12-11');
  assert.equal(afterDateDelete.length, 0);
});

test('computeDailyAverage uses 3 daily grade columns (NH1-NH3) in entered and all3 modes', () => {
  assert.equal(computeDailyAverage({ nh1: 90, nh2: 75, nh3: null }, 'entered'), 82.5);
  assert.equal(computeDailyAverage({ nh1: 90, nh2: 75, nh3: null }, 'all3'), 55);
});

test('buildOverallGradeReportRows computes H1-H3, PTS, PAS, finalScore, tied competition ranking, predicate, and remark', () => {
  const sampleStudents: Student[] = [
    {
      id: 'S1',
      nis: '101',
      nisn: '',
      fullName: 'Andi',
      gender: 'L',
      birthPlace: '',
      birthDate: '',
      address: '',
      parentName: '',
      parentPhone: '',
      parentEmail: '',
      classId: 'C1',
      entryYear: '2026',
      status: 'Aktif',
      photoUrl: '',
      academicHistory: [],
      version: 1,
      updatedAt: '',
    },
    {
      id: 'S2',
      nis: '102',
      nisn: '',
      fullName: 'Bima',
      gender: 'L',
      birthPlace: '',
      birthDate: '',
      address: '',
      parentName: '',
      parentPhone: '',
      parentEmail: '',
      classId: 'C1',
      entryYear: '2026',
      status: 'Aktif',
      photoUrl: '',
      academicHistory: [],
      version: 1,
      updatedAt: '',
    },
    {
      id: 'S3',
      nis: '103',
      nisn: '',
      fullName: 'Citra',
      gender: 'P',
      birthPlace: '',
      birthDate: '',
      address: '',
      parentName: '',
      parentPhone: '',
      parentEmail: '',
      classId: 'C1',
      entryYear: '2026',
      status: 'Aktif',
      photoUrl: '',
      academicHistory: [],
      version: 1,
      updatedAt: '',
    },
    {
      id: 'S4',
      nis: '104',
      nisn: '',
      fullName: 'Dina',
      gender: 'P',
      birthPlace: '',
      birthDate: '',
      address: '',
      parentName: '',
      parentPhone: '',
      parentEmail: '',
      classId: 'C1',
      entryYear: '2026',
      status: 'Aktif',
      photoUrl: '',
      academicHistory: [],
      version: 1,
      updatedAt: '',
    },
  ];
  const sampleGrades: GradeRecord[] = [
    {
      id: 'G1',
      studentId: 'S1',
      classId: 'C1',
      subject: 'Matematika',
      teacherId: 'T1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 80,
      nh2: 80,
      nh3: 80,
      pts: 80,
      pas: 80,
      finalScore: 80,
      predicate: 'B',
      passed: true,
      version: 1,
      updatedAt: '',
    },
    {
      id: 'G2',
      studentId: 'S2',
      classId: 'C1',
      subject: 'Matematika',
      teacherId: 'T1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 90,
      nh2: 92,
      nh3: 94,
      pts: 90,
      pas: 92,
      finalScore: 91.4,
      predicate: 'A',
      passed: true,
      version: 1,
      updatedAt: '',
    },
    {
      id: 'G3',
      studentId: 'S3',
      classId: 'C1',
      subject: 'Matematika',
      teacherId: 'T1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 80,
      nh2: 80,
      nh3: 80,
      pts: 80,
      pas: 80,
      finalScore: 80,
      predicate: 'B',
      passed: true,
      version: 1,
      updatedAt: '',
    },
  ];

  const rows = buildOverallGradeReportRows({
    students: sampleStudents,
    grades: sampleGrades,
    subject: 'Matematika',
    academicYear: '2026/2027',
    semester: 'Ganjil',
  });

  assert.equal(rows.length, 4);
  assert.deepEqual(
    rows.map((r) => ({ name: r.studentName, rank: r.ranking, finalScore: r.finalScore, pred: r.predicate })),
    [
      { name: 'Bima', rank: 1, finalScore: 91.4, pred: 'A' },
      { name: 'Andi', rank: 2, finalScore: 80, pred: 'B' },
      { name: 'Citra', rank: 3, finalScore: 80, pred: 'B' },
      { name: 'Dina', rank: '-', finalScore: '-', pred: '-' },
    ]
  );
  const numericRanks = rows.map((r) => r.ranking).filter((r): r is number => typeof r === 'number');
  assert.equal(new Set(numericRanks).size, numericRanks.length);
  assert.equal(rows[0]?.h1, 90);
  assert.equal(rows[0]?.h2, 92);
  assert.equal(rows[0]?.h3, 94);
  assert.equal(rows[0]?.pts, 90);
  assert.equal(rows[0]?.pas, 92);
  assert.equal(rows[0]?.remark, 'Tuntas');
  assert.equal(rows[3]?.remark, '-');
});

test('buildSchoolReportPayload supports ALL classes across H, I, J, K, L grade reports while preserving single-class headers', () => {
  const classes: SchoolClass[] = [
    {
      id: 'C2',
      gradeLevel: 'XI',
      major: 'IPA',
      name: 'XI.1',
      academicYear: '2026/2027',
      capacity: 36,
      homeroomTeacherId: '',
      version: 1,
      updatedAt: '',
    },
    {
      id: 'C1',
      gradeLevel: 'X',
      major: 'Merdeka',
      name: 'X.1',
      academicYear: '2026/2027',
      capacity: 36,
      homeroomTeacherId: '',
      version: 1,
      updatedAt: '',
    },
  ];
  const mkStu = (id: string, fullName: string, classId: string): Student => ({
    id,
    nis: '',
    nisn: '',
    fullName,
    gender: 'L',
    birthPlace: '',
    birthDate: '',
    address: '',
    parentName: '',
    parentPhone: '',
    parentEmail: '',
    classId,
    entryYear: '2026',
    status: 'Aktif',
    photoUrl: '',
    academicHistory: [],
    version: 1,
    updatedAt: '',
  });
  const students = [
    mkStu('S2', 'Budi', 'C2'),
    mkStu('S1', 'Ani', 'C1'),
  ];
  const grades: GradeRecord[] = [
    {
      id: 'G1',
      studentId: 'S1',
      classId: 'C1',
      subject: 'Matematika',
      teacherId: 'T1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 80,
      nh2: 82,
      nh3: 84,
      pts: 80,
      pas: 85,
      finalScore: 82.3,
      predicate: 'B',
      passed: true,
      version: 1,
      updatedAt: '',
    },
    {
      id: 'G2',
      studentId: 'S2',
      classId: 'C2',
      subject: 'Matematika',
      teacherId: 'T1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 92,
      nh2: 94,
      nh3: 90,
      pts: 91,
      pas: 95,
      finalScore: 92.6,
      predicate: 'A',
      passed: true,
      version: 1,
      updatedAt: '',
    },
  ];
  const db = {
    school: {
      id: 'S',
      name: 'SMA Test',
      npsn: '1',
      nss: '1',
      level: 'SMA',
      status: 'Negeri' as const,
      address: '',
      village: '',
      district: '',
      city: 'Karawang',
      province: 'Jawa Barat',
      postalCode: '',
      email: '',
      phone: '',
      website: '',
      principalName: 'Kepsek',
      principalNip: '-',
      activeYear: '2026/2027',
      activeSemester: 'Ganjil' as const,
      logoUrl: '',
      invitationCode: 'TEST',
      gradingFormula: baseFormula,
      subjects: ['Matematika'],
      attendanceLateNoteRequired: false,
      reportFooterCity: 'Karawang',
      version: 1,
      updatedAt: '',
    },
    teachers: [],
    classes,
    students,
    attendance: [],
    grades,
    lessonDocuments: [],
    activityLogs: [],
  };

  // Single class keeps original headers without Kelas column
  const singleOverall = buildSchoolReportPayload({
    db,
    reportCode: 'L_NILAI_KESELURUHAN',
    selectedClassId: 'C1',
    selectedSubject: 'Matematika',
    selectedDate: '2026-12-15',
    selectedMonth: '2026-12',
  });
  assert.equal(singleOverall.title, 'LAPORAN NILAI KESELURUHAN MATEMATIKA — X.1');
  assert.deepEqual(singleOverall.headers.slice(0, 3), ['No', 'Nama Siswa', 'H1']);
  assert.equal(singleOverall.rows.length, 1);

  // ALL classes adds Kelas column, orders X.1 before XI.1 on H-K, and ranks across all classes on L
  const allDaily = buildSchoolReportPayload({
    db,
    reportCode: 'H_NILAI_HARIAN',
    selectedClassId: 'ALL',
    selectedSubject: 'Matematika',
    selectedDate: '2026-12-15',
    selectedMonth: '2026-12',
  });
  assert.equal(allDaily.title, 'LAPORAN NILAI HARIAN MATEMATIKA — SEMUA KELAS');
  assert.deepEqual(allDaily.headers, ['No', 'Nama Siswa', 'Kelas', 'NH1', 'NH2', 'NH3']);
  assert.equal(allDaily.rows[0][1], 'Ani');
  assert.equal(allDaily.rows[0][2], 'X.1');
  assert.equal(allDaily.rows[1][1], 'Budi');
  assert.equal(allDaily.rows[1][2], 'XI.1');

  const allPts = buildSchoolReportPayload({
    db,
    reportCode: 'I_NILAI_PTS',
    selectedClassId: 'ALL',
    selectedSubject: 'Matematika',
    selectedDate: '2026-12-15',
    selectedMonth: '2026-12',
  });
  assert.deepEqual(allPts.headers, ['No', 'Nama Siswa', 'Kelas', 'Nilai PTS', 'KKM', 'Status']);
  assert.equal(allPts.rows.length, 2);

  const allPas = buildSchoolReportPayload({
    db,
    reportCode: 'J_NILAI_PAS',
    selectedClassId: 'ALL',
    selectedSubject: 'Matematika',
    selectedDate: '2026-12-15',
    selectedMonth: '2026-12',
  });
  assert.deepEqual(allPas.headers, ['No', 'Nama Siswa', 'Kelas', 'Nilai PAS/ASAS', 'KKM', 'Status']);
  assert.equal(allPas.rows.length, 2);

  const allRecap = buildSchoolReportPayload({
    db,
    reportCode: 'K_REKAP_NILAI',
    selectedClassId: 'ALL',
    selectedSubject: 'Matematika',
    selectedDate: '2026-12-15',
    selectedMonth: '2026-12',
  });
  assert.deepEqual(allRecap.headers, ['No', 'Nama Siswa', 'Kelas', 'PTS', 'PAS', 'Nilai Akhir', 'Predikat', 'Keterangan']);
  assert.equal(allRecap.rows.length, 2);

  const allOverall = buildSchoolReportPayload({
    db,
    reportCode: 'L_NILAI_KESELURUHAN',
    selectedClassId: 'ALL',
    selectedSubject: 'Matematika',
    selectedDate: '2026-12-15',
    selectedMonth: '2026-12',
  });
  assert.equal(allOverall.title, 'LAPORAN NILAI KESELURUHAN MATEMATIKA — SEMUA KELAS');
  assert.deepEqual(allOverall.headers, ['No', 'Nama Siswa', 'Kelas', 'H1', 'H2', 'H3', 'PTS', 'PAS', 'Nilai Akhir', 'Ranking', 'Predikat', 'Keterangan']);
  assert.equal(allOverall.rows.length, 2);
  // Ordered by class (X.1 before XI.1), each ranked within their class
  assert.equal(allOverall.rows[0][1], 'Ani');
  assert.equal(allOverall.rows[0][2], 'X.1');
  assert.equal(allOverall.rows[0][9], 1);
  assert.equal(allOverall.rows[1][1], 'Budi');
  assert.equal(allOverall.rows[1][2], 'XI.1');
  assert.equal(allOverall.rows[1][9], 1);
});

test('all grade reports (H-L) sort classes naturally from X.1, X.2, X.3 up to X.12', () => {
  const unorderedNames = ['X.12', 'X.2', 'X.10', 'X.1', 'X.11', 'X.3', 'X.9', 'X.4', 'X.8', 'X.5', 'X.7', 'X.6'];
  const classes: SchoolClass[] = unorderedNames.map((name, idx) => ({
    id: `CLS-${idx}`,
    gradeLevel: 'X',
    major: '',
    name,
    academicYear: '2026/2027',
    capacity: 36,
    homeroomTeacherId: '',
    version: 1,
    updatedAt: '',
  }));

  const sorted = sortClassesByLevelAndName(classes);
  assert.deepEqual(
    sorted.map((c) => c.name),
    ['X.1', 'X.2', 'X.3', 'X.4', 'X.5', 'X.6', 'X.7', 'X.8', 'X.9', 'X.10', 'X.11', 'X.12']
  );

  const students: Student[] = classes.map((c, idx) => ({
    id: `SIS-${idx}`,
    nis: '',
    nisn: '',
    fullName: `Siswa ${c.name}`,
    gender: 'L',
    birthPlace: '',
    birthDate: '',
    address: '',
    parentName: '',
    parentPhone: '',
    parentEmail: '',
    classId: c.id,
    entryYear: '2026',
    status: 'Aktif',
    photoUrl: '',
    academicHistory: [],
    version: 1,
    updatedAt: '',
  }));

  const grades: GradeRecord[] = students.map((s, idx) => ({
    id: `GR-${idx}`,
    studentId: s.id,
    classId: s.classId,
    subject: 'Matematika',
    teacherId: 'T1',
    academicYear: '2026/2027',
    semester: 'Ganjil',
    nh1: 80 + (idx % 15),
    nh2: 82,
    nh3: 84,
    pts: 85,
    pas: 86,
    finalScore: 84 + (idx % 10),
    predicate: 'B',
    passed: true,
    version: 1,
    updatedAt: '',
  }));

  const db = {
    school: {
      id: 'S',
      name: 'SMA Test',
      npsn: '1',
      nss: '1',
      level: 'SMA',
      status: 'Negeri' as const,
      address: '',
      village: '',
      district: '',
      city: 'Karawang',
      province: 'Jawa Barat',
      postalCode: '',
      email: '',
      phone: '',
      website: '',
      principalName: 'Kepsek',
      principalNip: '-',
      activeYear: '2026/2027',
      activeSemester: 'Ganjil' as const,
      logoUrl: '',
      invitationCode: 'TEST',
      gradingFormula: baseFormula,
      subjects: ['Matematika'],
      attendanceLateNoteRequired: false,
      reportFooterCity: 'Karawang',
      version: 1,
      updatedAt: '',
    },
    teachers: [],
    classes,
    students,
    attendance: [],
    grades,
    lessonDocuments: [],
    activityLogs: [],
  };

  const expectedClassOrder = ['X.1', 'X.2', 'X.3', 'X.4', 'X.5', 'X.6', 'X.7', 'X.8', 'X.9', 'X.10', 'X.11', 'X.12'];
  for (const code of ['H_NILAI_HARIAN', 'I_NILAI_PTS', 'J_NILAI_PAS', 'K_REKAP_NILAI', 'L_NILAI_KESELURUHAN'] as const) {
    const payload = buildSchoolReportPayload({
      db,
      reportCode: code,
      selectedClassId: 'ALL',
      selectedSubject: 'Matematika',
      selectedDate: '2026-12-15',
      selectedMonth: '2026-12',
    });
    assert.deepEqual(
      payload.rows.map((r) => r[2]),
      expectedClassOrder,
      `Expected natural X.1..X.12 order for ${code}`
    );
  }
});

test('EXTRACURRICULAR_OPTIONS exposes all 15 requested extracurriculars and coach assignment helpers manage active/archive state', () => {
  assert.deepEqual([...EXTRACURRICULAR_OPTIONS], [
    'Voli Putra',
    'Voli Putri',
    'Basket Putra',
    'Basket Putri',
    'Futsal Putra',
    'Futsal Putri',
    'Pramuka',
    'PMR',
    'Paskibra',
    'English Club',
    'Sepakbola',
    'Bulutangkis',
    'Gulat',
    'OSIS',
    'MPK',
  ]);

  const teachers = [
    { id: 'G1', fullName: 'Pak Budi' },
    { id: 'G2', fullName: 'Bu Siti' },
  ];

  // Assign first coach for Voli Putra
  let list = assignExtracurricularCoach([], {
    extracurricular: 'Voli Putra',
    teacherId: 'G1',
    coachName: 'Pak Budi',
    academicYear: '2026/2027',
    semester: 'Ganjil',
    scheduleNote: 'Selasa 15.30',
  });
  assert.equal(list.length, 1);
  assert.equal(list[0].isActive, true);
  assert.equal(resolveExtracurricularCoachName(list[0], teachers), 'Pak Budi');

  // Re-assigning Voli Putra in same period archives previous and adds new active record
  list = assignExtracurricularCoach(list, {
    extracurricular: 'Voli Putra',
    teacherId: 'G2',
    coachName: 'Bu Siti',
    academicYear: '2026/2027',
    semester: 'Ganjil',
  });
  assert.equal(list.length, 2);
  assert.equal(list[0].isActive, true);
  assert.equal(list[0].teacherId, 'G2');
  assert.equal(list[1].isActive, false);
  assert.ok(list[1].endedAt);

  // Assign external/manual coach for Gulat
  list = assignExtracurricularCoach(list, {
    extracurricular: 'Gulat',
    teacherId: '',
    coachName: 'Pelatih Dedi',
    academicYear: '2026/2027',
    semester: 'Ganjil',
  });
  assert.equal(list.length, 3);
  assert.equal(resolveExtracurricularCoachName(list[0], teachers), 'Pelatih Dedi');

  // Filter by dropdown value & status
  const activeVoli = filterExtracurricularAssignments(list, teachers, {
    extracurricular: 'Voli Putra',
    status: 'ACTIVE',
  });
  assert.equal(activeVoli.length, 1);
  assert.equal(activeVoli[0].teacherId, 'G2');

  const gulatSearch = filterExtracurricularAssignments(list, teachers, {
    extracurricular: 'ALL',
    query: 'dedi',
  });
  assert.equal(gulatSearch.length, 1);
  assert.equal(gulatSearch[0].extracurricular, 'Gulat');

  // Deactivate & delete
  const archived = deactivateExtracurricularCoach(list, list[0].id);
  assert.equal(archived[0].isActive, false);

  const deletedTeacherCleaned = clearTeacherFromExtracurriculars(archived, teachers, 'G2');
  const g2Entry = deletedTeacherCleaned.find((x) => x.coachName === 'Bu Siti');
  assert.equal(g2Entry?.teacherId, '');
  assert.equal(g2Entry?.isActive, false);

  const afterDelete = deleteExtracurricularCoach(deletedTeacherCleaned, deletedTeacherCleaned[0].id);
  assert.equal(afterDelete.length, 2);
});

test('extracurricular grading helpers upsert without duplicates, compute predicates, filter, summarize, and build O_NILAI_EKSKUL report', () => {
  assert.deepEqual([...EXTRACURRICULAR_PREDICATES], ['Sangat Baik', 'Baik', 'Cukup', 'Kurang']);
  assert.equal(computeExtracurricularPredicateFromScore(95), 'Sangat Baik');
  assert.equal(computeExtracurricularPredicateFromScore(84), 'Baik');
  assert.equal(computeExtracurricularPredicateFromScore(73), 'Cukup');
  assert.equal(computeExtracurricularPredicateFromScore(60), 'Kurang');
  assert.equal(computeExtracurricularPredicateFromScore(null), 'Baik');

  assert.ok(buildDefaultExtracurricularDescription('Pramuka', 'Sangat Baik').includes('Pramuka'));

  const classes: SchoolClass[] = [
    {
      id: 'C1',
      gradeLevel: 'X',
      major: '',
      name: 'X.1',
      academicYear: '2026/2027',
      capacity: 36,
      homeroomTeacherId: '',
      version: 1,
      updatedAt: '',
    },
    {
      id: 'C2',
      gradeLevel: 'XI',
      major: '',
      name: 'XI.1',
      academicYear: '2026/2027',
      capacity: 36,
      homeroomTeacherId: '',
      version: 1,
      updatedAt: '',
    },
  ];
  const students: Student[] = [
    {
      id: 'S1',
      nis: '101',
      nisn: '',
      fullName: 'Adinda Putri',
      gender: 'P',
      birthPlace: '',
      birthDate: '',
      address: '',
      parentName: '',
      parentPhone: '',
      parentEmail: '',
      classId: 'C1',
      entryYear: '2026',
      status: 'Aktif',
      photoUrl: '',
      academicHistory: [],
      version: 1,
      updatedAt: '',
    },
    {
      id: 'S2',
      nis: '102',
      nisn: '',
      fullName: 'Bagas Pratama',
      gender: 'L',
      birthPlace: '',
      birthDate: '',
      address: '',
      parentName: '',
      parentPhone: '',
      parentEmail: '',
      classId: 'C2',
      entryYear: '2025',
      status: 'Aktif',
      photoUrl: '',
      academicHistory: [],
      version: 1,
      updatedAt: '',
    },
  ];

  // Upsert initial batch
  let grades = upsertExtracurricularGrades([], [
    {
      studentId: 'S1',
      classId: 'C1',
      extracurricular: 'Pramuka',
      coachName: 'Pak Budi',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      score: 92,
      predicate: 'Sangat Baik',
      description: 'Aktif latihan dan lomba',
      recordedBy: 'Admin',
    },
    {
      studentId: 'S2',
      classId: 'C2',
      extracurricular: 'Pramuka',
      coachName: 'Pak Budi',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      score: 82,
      predicate: 'Baik',
      description: 'Tertib mengikuti latihan',
      recordedBy: 'Admin',
    },
  ]);
  assert.equal(grades.length, 2);
  assert.equal(grades[0].id, buildExtracurricularGradeId('S1', 'Pramuka', '2026/2027', 'Ganjil'));

  // Upsert same student/ekskul/year/semester updates version without creating duplicate
  grades = upsertExtracurricularGrades(grades, [
    {
      studentId: 'S1',
      classId: 'C1',
      extracurricular: 'Pramuka',
      coachName: 'Pak Budi',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      score: 95,
      predicate: 'Sangat Baik',
      description: 'Juara 1 Jambore',
      recordedBy: 'Admin',
    },
  ]);
  assert.equal(grades.length, 2);
  const s1Updated = grades.find((g) => g.studentId === 'S1');
  assert.equal(s1Updated?.score, 95);
  assert.equal(s1Updated?.version, 2);

  // Filter & stats
  const filtered = filterExtracurricularGrades(grades, students, classes, {
    extracurricular: 'Pramuka',
    academicYear: '2026/2027',
    semester: 'Ganjil',
  });
  assert.equal(filtered.length, 2);
  assert.equal(filtered[0].studentId, 'S1'); // X.1 ordered before XI.1

  const stats = computeExtracurricularGradeStats(filtered);
  assert.equal(stats.total, 2);
  assert.equal(stats.sangatBaik, 1);
  assert.equal(stats.baik, 1);
  assert.equal(stats.averageScore, 88.5);

  // Report payload O_NILAI_EKSKUL
  const report = buildSchoolReportPayload({
    db: {
      school: {
        id: 'S',
        name: 'SMA Test',
        npsn: '1',
        nss: '1',
        level: 'SMA',
        status: 'Negeri',
        address: '',
        village: '',
        district: '',
        city: 'Karawang',
        province: 'Jawa Barat',
        postalCode: '',
        email: '',
        phone: '',
        website: '',
        principalName: 'Kepsek',
        principalNip: '-',
        activeYear: '2026/2027',
        activeSemester: 'Ganjil',
        logoUrl: '',
        invitationCode: 'TEST',
        gradingFormula: baseFormula,
        subjects: [],
        attendanceLateNoteRequired: false,
        reportFooterCity: 'Karawang',
        version: 1,
        updatedAt: '',
      },
      teachers: [],
      classes,
      students,
      attendance: [],
      grades: [],
      extracurricularGrades: grades,
      lessonDocuments: [],
      activityLogs: [],
    },
    reportCode: 'O_NILAI_EKSKUL',
    selectedClassId: 'ALL',
    selectedSubject: '',
    selectedDate: '2026-12-15',
    selectedMonth: '2026-12',
    selectedExtracurricular: 'Pramuka',
  });
  assert.equal(report.title, 'LAPORAN NILAI EKSTRAKURIKULER — PRAMUKA');
  assert.equal(report.rows.length, 2);
  assert.equal(report.rows[0][1], 'Adinda Putri');
  assert.equal(report.rows[0][4], 95);
  assert.equal(report.rows[0][5], 'Sangat Baik');

  // Delete single and clear scope
  const afterSingleDel = deleteExtracurricularGrade(grades, grades[1].id);
  assert.equal(afterSingleDel.length, 1);
  const afterScopeClear = clearExtracurricularGradesForScope(afterSingleDel, {
    extracurricular: 'Pramuka',
    academicYear: '2026/2027',
    semester: 'Ganjil',
  });
  assert.equal(afterScopeClear.length, 0);
});




