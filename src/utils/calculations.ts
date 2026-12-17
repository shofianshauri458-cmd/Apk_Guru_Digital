import type {
  AppDatabase,
  AttendanceCode,
  AttendanceRecord,
  ExtracurricularAssignment,
  ExtracurricularGradeRecord,
  ExtracurricularName,
  ExtracurricularPredicate,
  GradeRecord,
  GradingFormula,
  SchoolClass,
  SemesterType,
  Student,
  Teacher,
  UserAccount,
  WaliKelasAssignment,
} from '../types';

export function generateInternalId(prefix: string): string {
  const randomPart = Math.random().toString(36).slice(2, 7).toUpperCase();
  const timePart = Date.now().toString(36).toUpperCase();
  return `${prefix}-${timePart}-${randomPart}`;
}

export function validateGradingFormula(formula: GradingFormula): { valid: boolean; error?: string } {
  const totalWeight = formula.dailyWeight + formula.ptsWeight + formula.pasWeight;
  if (Math.abs(totalWeight - 100) > 0.001) {
    return {
      valid: false,
      error: `Total bobot harus 100% (saat ini ${totalWeight}%).`,
    };
  }
  if (formula.dailyWeight < 0 || formula.ptsWeight < 0 || formula.pasWeight < 0) {
    return { valid: false, error: 'Bobot penilaian tidak boleh bernilai negatif.' };
  }
  if (formula.kkm < 0 || formula.kkm > 100) {
    return { valid: false, error: 'KKM harus berada di antara 0 dan 100.' };
  }
  if (!(formula.predicateA > formula.predicateB && formula.predicateB > formula.predicateC && formula.predicateC >= 0)) {
    return { valid: false, error: 'Batas predikat harus berurutan: A > B > C >= 0.' };
  }
  return { valid: true };
}

export function clampScore(value: number | null): number | null {
  if (value === null || Number.isNaN(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value * 100) / 100));
}

export function validateScoreInput(value: unknown): { valid: boolean; parsed: number | null; error?: string } {
  if (value === '' || value === null || value === undefined) {
    return { valid: true, parsed: null };
  }
  const num = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  if (Number.isNaN(num)) {
    return { valid: false, parsed: null, error: 'Nilai harus berupa angka.' };
  }
  if (num < 0 || num > 100) {
    return { valid: false, parsed: null, error: 'Nilai harus berada di rentang 0 sampai 100.' };
  }
  return { valid: true, parsed: Math.round(num * 100) / 100 };
}

export function computeDailyAverage(
  scores: { nh1: number | null; nh2: number | null; nh3: number | null; nh4?: number | null },
  mode: 'entered' | 'all3' | 'all4'
): number {
  const list = [scores.nh1, scores.nh2, scores.nh3];
  if (mode === 'all3' || mode === 'all4') {
    const sum = list.reduce<number>((acc, val) => acc + (val ?? 0), 0);
    return sum / 3;
  }
  const entered = list.filter((v): v is number => v !== null && !Number.isNaN(v));
  if (entered.length === 0) return 0;
  return entered.reduce((acc, v) => acc + v, 0) / entered.length;
}

export function computeFinalScoreAndPredicate(
  scores: {
    nh1: number | null;
    nh2: number | null;
    nh3: number | null;
    nh4?: number | null;
    pts: number | null;
    pas: number | null;
  },
  formula: GradingFormula
): { finalScore: number; predicate: 'A' | 'B' | 'C' | 'D'; passed: boolean; dailyAvg: number } {
  const dailyAvg = computeDailyAverage(scores, formula.dailyMode);
  const pts = scores.pts ?? 0;
  const pas = scores.pas ?? 0;

  const weighted =
    (dailyAvg * formula.dailyWeight + pts * formula.ptsWeight + pas * formula.pasWeight) / 100;
  const finalScore = Math.round(weighted * 100) / 100;

  let predicate: 'A' | 'B' | 'C' | 'D' = 'D';
  if (finalScore >= formula.predicateA) predicate = 'A';
  else if (finalScore >= formula.predicateB) predicate = 'B';
  else if (finalScore >= formula.predicateC) predicate = 'C';

  return {
    finalScore,
    predicate,
    passed: finalScore >= formula.kkm,
    dailyAvg: Math.round(dailyAvg * 100) / 100,
  };
}

export function recalculateAllGrades(grades: GradeRecord[], formula: GradingFormula): GradeRecord[] {
  return grades.map((grade) => {
    const computed = computeFinalScoreAndPredicate(grade, formula);
    return {
      ...grade,
      finalScore: computed.finalScore,
      predicate: computed.predicate,
      passed: computed.passed,
    };
  });
}

export interface GradeSummaryStats {
  count: number;
  average: number;
  highest: number;
  lowest: number;
  passedCount: number;
  passRate: number;
}

export function computeGradeStats(records: GradeRecord[]): GradeSummaryStats {
  if (records.length === 0) {
    return { count: 0, average: 0, highest: 0, lowest: 0, passedCount: 0, passRate: 0 };
  }
  let sum = 0;
  let highest = -Infinity;
  let lowest = Infinity;
  let passedCount = 0;

  for (const r of records) {
    sum += r.finalScore;
    if (r.finalScore > highest) highest = r.finalScore;
    if (r.finalScore < lowest) lowest = r.finalScore;
    if (r.passed) passedCount++;
  }

  return {
    count: records.length,
    average: Math.round((sum / records.length) * 100) / 100,
    highest,
    lowest,
    passedCount,
    passRate: Math.round((passedCount / records.length) * 1000) / 10,
  };
}

export interface OverallGradeReportRow {
  studentId: string;
  classId: string;
  studentName: string;
  h1: number | '-';
  h2: number | '-';
  h3: number | '-';
  pts: number | '-';
  pas: number | '-';
  finalScore: number | '-';
  ranking: number | '-';
  predicate: 'A' | 'B' | 'C' | 'D' | '-';
  remark: 'Tuntas' | 'Belum Tuntas' | '-';
}

export function buildOverallGradeReportRows(params: {
  students: Student[];
  grades: GradeRecord[];
  subject: string;
  academicYear?: string;
  semester?: SemesterType;
}): OverallGradeReportRow[] {
  const { students, grades, subject, academicYear, semester } = params;
  const studentMap = new Map<string, GradeRecord>();

  for (const g of grades) {
    if (g.subject !== subject) continue;
    if (academicYear && g.academicYear !== academicYear) continue;
    if (semester && g.semester !== semester) continue;
    studentMap.set(g.studentId, g);
  }

  const entries = students.map((student) => {
    const rec = studentMap.get(student.id);
    const scored = Boolean(rec && hasAnyGradeScore(rec));
    const pasNumeric = scored && rec && rec.pas !== null && rec.pas !== undefined ? rec.pas : -Infinity;
    const ptsNumeric = scored && rec && rec.pts !== null && rec.pts !== undefined ? rec.pts : -Infinity;
    const dailySum = scored && rec
      ? (rec.nh1 ?? 0) + (rec.nh2 ?? 0) + (rec.nh3 ?? 0)
      : -Infinity;
    return {
      studentId: student.id,
      classId: student.classId,
      studentName: student.fullName,
      scored,
      numericScore: scored && rec ? rec.finalScore : -Infinity,
      pasNumeric,
      ptsNumeric,
      dailySum,
      h1: scored && rec && rec.nh1 !== null && rec.nh1 !== undefined ? rec.nh1 : ('-' as const),
      h2: scored && rec && rec.nh2 !== null && rec.nh2 !== undefined ? rec.nh2 : ('-' as const),
      h3: scored && rec && rec.nh3 !== null && rec.nh3 !== undefined ? rec.nh3 : ('-' as const),
      pts: scored && rec && rec.pts !== null && rec.pts !== undefined ? rec.pts : ('-' as const),
      pas: scored && rec && rec.pas !== null && rec.pas !== undefined ? rec.pas : ('-' as const),
      finalScore: scored && rec ? rec.finalScore : ('-' as const),
      predicate: scored && rec ? rec.predicate : ('-' as const),
      remark: scored && rec ? (rec.passed ? ('Tuntas' as const) : ('Belum Tuntas' as const)) : ('-' as const),
    };
  });

  entries.sort((a, b) => {
    if (a.scored !== b.scored) return a.scored ? -1 : 1;
    if (a.scored && b.scored) {
      if (b.numericScore !== a.numericScore) return b.numericScore - a.numericScore;
      if (b.pasNumeric !== a.pasNumeric) return b.pasNumeric - a.pasNumeric;
      if (b.ptsNumeric !== a.ptsNumeric) return b.ptsNumeric - a.ptsNumeric;
      if (b.dailySum !== a.dailySum) return b.dailySum - a.dailySum;
    }
    const nameCmp = a.studentName.localeCompare(b.studentName, 'id');
    if (nameCmp !== 0) return nameCmp;
    return a.studentId.localeCompare(b.studentId);
  });

  let scoredIndex = 0;

  return entries.map((item) => {
    let ranking: number | '-' = '-';
    if (item.scored && typeof item.finalScore === 'number') {
      scoredIndex += 1;
      ranking = scoredIndex;
    }

    return {
      studentId: item.studentId,
      classId: item.classId,
      studentName: item.studentName,
      h1: item.h1,
      h2: item.h2,
      h3: item.h3,
      pts: item.pts,
      pas: item.pas,
      finalScore: item.finalScore,
      ranking,
      predicate: item.predicate,
      remark: item.remark,
    };
  });
}

export type SchoolReportCode =
  | 'A_GURU'
  | 'B_SISWA'
  | 'C_SISWA_KELAS'
  | 'D_WALI_KELAS'
  | 'E_ABSEN_HARIAN'
  | 'F_ABSEN_BULANAN'
  | 'G_ABSEN_SEMESTER'
  | 'H_NILAI_HARIAN'
  | 'I_NILAI_PTS'
  | 'J_NILAI_PAS'
  | 'K_REKAP_NILAI'
  | 'L_NILAI_KESELURUHAN'
  | 'M_PERANGKAT'
  | 'N_AKTIVITAS'
  | 'O_NILAI_EKSKUL';

export interface SchoolReportPayload {
  title: string;
  subtitle: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}

export function compareNaturalText(a: string, b: string): number {
  const segA = a.trim().match(/\d+|\D+/g) ?? [];
  const segB = b.trim().match(/\d+|\D+/g) ?? [];
  const len = Math.max(segA.length, segB.length);

  for (let i = 0; i < len; i++) {
    const partA = segA[i];
    const partB = segB[i];
    if (partA === undefined) return -1;
    if (partB === undefined) return 1;

    const isNumA = /^\d+$/.test(partA);
    const isNumB = /^\d+$/.test(partB);

    if (isNumA && isNumB) {
      const diff = Number(partA) - Number(partB);
      if (diff !== 0) return diff;
      if (partA.length !== partB.length) return partA.length - partB.length;
    } else {
      const textCmp = partA.toLowerCase().localeCompare(partB.toLowerCase(), 'id');
      if (textCmp !== 0) return textCmp;
    }
  }
  return 0;
}

export function sortClassesByLevelAndName(classes: SchoolClass[]): SchoolClass[] {
  const gradeOrder: Record<string, number> = { X: 1, XI: 2, XII: 3 };
  return [...classes].sort((a, b) => {
    const diff = (gradeOrder[a.gradeLevel] ?? 9) - (gradeOrder[b.gradeLevel] ?? 9);
    if (diff !== 0) return diff;
    return compareNaturalText(a.name, b.name);
  });
}

export function sortStudentsByClassOrder(students: Student[], classes: SchoolClass[]): Student[] {
  const sortedClasses = sortClassesByLevelAndName(classes);
  const classRank = new Map(sortedClasses.map((c, idx) => [c.id, idx]));
  return [...students].sort((a, b) => {
    const rankA = classRank.get(a.classId) ?? Number.MAX_SAFE_INTEGER;
    const rankB = classRank.get(b.classId) ?? Number.MAX_SAFE_INTEGER;
    if (rankA !== rankB) return rankA - rankB;
    return a.fullName.localeCompare(b.fullName, 'id');
  });
}

export function buildSchoolReportPayload(params: {
  db: Pick<
    AppDatabase,
    'school' | 'teachers' | 'classes' | 'students' | 'attendance' | 'grades' | 'lessonDocuments' | 'activityLogs'
  > & Partial<Pick<AppDatabase, 'extracurricularGrades'>>;
  reportCode: SchoolReportCode;
  selectedClassId: string;
  selectedSubject: string;
  selectedDate: string;
  selectedMonth: string;
  selectedExtracurricular?: string;
}): SchoolReportPayload {
  const { db, reportCode, selectedClassId, selectedSubject, selectedDate, selectedMonth, selectedExtracurricular = 'ALL' } = params;
  const isAllClasses = selectedClassId === 'ALL' && db.classes.length > 0;
  const getClassName = (id: string) => db.classes.find((c) => c.id === id)?.name ?? '-';
  const getTeacherName = (id: string) => db.teachers.find((t) => t.id === id)?.fullName ?? '-';

  const className = isAllClasses ? 'Semua Kelas' : getClassName(selectedClassId);
  const classStudents = isAllClasses
    ? sortStudentsByClassOrder(db.students, db.classes)
    : db.students.filter((s) => s.classId === selectedClassId);

  const filterSubjectGrades = () =>
    db.grades.filter(
      (g) => (isAllClasses || g.classId === selectedClassId) && g.subject === selectedSubject
    );

  const pickStudentGrade = (recs: GradeRecord[], studentId: string): GradeRecord | undefined =>
    recs.find(
      (x) =>
        x.studentId === studentId &&
        x.academicYear === db.school.activeYear &&
        x.semester === db.school.activeSemester
    ) ?? recs.find((x) => x.studentId === studentId);

  switch (reportCode) {
      case 'A_GURU':
        return {
          title: 'LAPORAN DATA GURU',
          subtitle: `Tahun Pelajaran ${db.school.activeYear} · Semester ${db.school.activeSemester}`,
          headers: ['No', 'NIP', 'Nama Lengkap', 'Mapel', 'Jabatan', 'Status'],
          rows: db.teachers.map((t, i) => [
            i + 1,
            t.nip || '-',
            t.fullName,
            t.subject,
            t.position,
            t.isActive ? 'Aktif' : 'Nonaktif',
          ]),
        };
      case 'B_SISWA':
        return {
          title: 'LAPORAN DATA INDUK SISWA',
          subtitle: `Tahun Pelajaran ${db.school.activeYear} · Total ${db.students.length} siswa`,
          headers: ['No', 'ID Internal', 'NIS/NISN', 'Nama Lengkap', 'L/P', 'Kelas', 'Status'],
          rows: db.students.map((s, i) => [
            i + 1,
            s.id,
            formatCombinedNisNisn(s.nis, s.nisn) || '-',
            s.fullName,
            s.gender,
            getClassName(s.classId),
            s.status,
          ]),
        };
      case 'C_SISWA_KELAS':
        if (isAllClasses) {
          return {
            title: 'LAPORAN SISWA SEMUA KELAS',
            subtitle: `Tahun Pelajaran ${db.school.activeYear} · ${db.classes.length} Kelas (${classStudents.length} Siswa)`,
            headers: ['No', 'NIS/NISN', 'Nama Lengkap', 'Kelas', 'L/P', 'Orang Tua', 'Status'],
            rows: classStudents.map((s, i) => [
              i + 1,
              formatCombinedNisNisn(s.nis, s.nisn) || '-',
              s.fullName,
              getClassName(s.classId),
              s.gender,
              s.parentName || '-',
              s.status,
            ]),
          };
        }
        return {
          title: `LAPORAN SISWA KELAS ${className.toUpperCase()}`,
          subtitle: `Tahun Pelajaran ${db.school.activeYear} · Wali Kelas: ${getTeacherName(db.classes.find((c) => c.id === selectedClassId)?.homeroomTeacherId ?? '')}`,
          headers: ['No', 'NIS/NISN', 'Nama Lengkap', 'L/P', 'Orang Tua', 'Status'],
          rows: classStudents.map((s, i) => [
            i + 1,
            formatCombinedNisNisn(s.nis, s.nisn) || '-',
            s.fullName,
            s.gender,
            s.parentName || '-',
            s.status,
          ]),
        };
      case 'D_WALI_KELAS':
        return {
          title: 'LAPORAN PENETAPAN WALI KELAS',
          subtitle: `Tahun Pelajaran ${db.school.activeYear} · Semester ${db.school.activeSemester}`,
          headers: ['No', 'Kelas', 'Tingkat', 'Jurusan', 'Wali Kelas', 'Kapasitas'],
          rows: db.classes.map((c, i) => [
            i + 1,
            c.name,
            c.gradeLevel,
            c.major,
            getTeacherName(c.homeroomTeacherId),
            c.capacity,
          ]),
        };
      case 'E_ABSEN_HARIAN': {
        const recs = db.attendance.filter(
          (a) => (isAllClasses || a.classId === selectedClassId) && a.date === selectedDate
        );
        if (isAllClasses) {
          return {
            title: 'LAPORAN ABSENSI HARIAN — SEMUA KELAS',
            subtitle: `Tanggal ${selectedDate} · ${db.classes.length} Kelas (${classStudents.length} Siswa)`,
            headers: ['No', 'Nama Siswa', 'Kelas', 'Status', 'Keterangan'],
            rows: classStudents.map((s, i) => {
              const r = recs.find((a) => a.studentId === s.id);
              return [i + 1, s.fullName, getClassName(s.classId), r?.status ?? '-', r?.note ?? '-'];
            }),
          };
        }
        return {
          title: `LAPORAN ABSENSI HARIAN KELAS ${className.toUpperCase()}`,
          subtitle: `Tanggal ${selectedDate}`,
          headers: ['No', 'Nama Siswa', 'Status', 'Keterangan'],
          rows: classStudents.map((s, i) => {
            const r = recs.find((a) => a.studentId === s.id);
            return [i + 1, s.fullName, r?.status ?? '-', r?.note ?? '-'];
          }),
        };
      }
      case 'F_ABSEN_BULANAN': {
        const recs = db.attendance.filter(
          (a) => (isAllClasses || a.classId === selectedClassId) && a.date.startsWith(selectedMonth)
        );
        if (isAllClasses) {
          return {
            title: 'LAPORAN ABSENSI BULANAN — SEMUA KELAS',
            subtitle: `Bulan ${selectedMonth} · ${db.classes.length} Kelas (${classStudents.length} Siswa)`,
            headers: ['No', 'Nama Siswa', 'Kelas', 'H', 'S', 'I', 'A', 'T', '% Hadir'],
            rows: classStudents.map((s, i) => {
              const st = computeAttendanceStats(recs.filter((r) => r.studentId === s.id));
              return [i + 1, s.fullName, getClassName(s.classId), st.H, st.S, st.I, st.A, st.T, `${st.presentRate}%`];
            }),
          };
        }
        return {
          title: `LAPORAN ABSENSI BULANAN KELAS ${className.toUpperCase()}`,
          subtitle: `Bulan ${selectedMonth}`,
          headers: ['No', 'Nama Siswa', 'H', 'S', 'I', 'A', 'T', '% Hadir'],
          rows: classStudents.map((s, i) => {
            const st = computeAttendanceStats(recs.filter((r) => r.studentId === s.id));
            return [i + 1, s.fullName, st.H, st.S, st.I, st.A, st.T, `${st.presentRate}%`];
          }),
        };
      }
      case 'G_ABSEN_SEMESTER': {
        const recs = db.attendance.filter(
          (a) =>
            (isAllClasses || a.classId === selectedClassId) &&
            a.semester === db.school.activeSemester
        );
        if (isAllClasses) {
          return {
            title: `LAPORAN ABSENSI SEMESTER ${db.school.activeSemester.toUpperCase()} — SEMUA KELAS`,
            subtitle: `Tahun Pelajaran ${db.school.activeYear} · ${db.classes.length} Kelas (${classStudents.length} Siswa)`,
            headers: ['No', 'Nama Siswa', 'Kelas', 'H', 'S', 'I', 'A', 'T', '% Hadir'],
            rows: classStudents.map((s, i) => {
              const st = computeAttendanceStats(recs.filter((r) => r.studentId === s.id));
              return [i + 1, s.fullName, getClassName(s.classId), st.H, st.S, st.I, st.A, st.T, `${st.presentRate}%`];
            }),
          };
        }
        return {
          title: `LAPORAN ABSENSI SEMESTER ${db.school.activeSemester.toUpperCase()} — ${className.toUpperCase()}`,
          subtitle: `Tahun Pelajaran ${db.school.activeYear}`,
          headers: ['No', 'Nama Siswa', 'H', 'S', 'I', 'A', 'T', '% Hadir'],
          rows: classStudents.map((s, i) => {
            const st = computeAttendanceStats(recs.filter((r) => r.studentId === s.id));
            return [i + 1, s.fullName, st.H, st.S, st.I, st.A, st.T, `${st.presentRate}%`];
          }),
        };
      }
      case 'H_NILAI_HARIAN': {
        const recs = filterSubjectGrades();
        if (isAllClasses) {
          return {
            title: `LAPORAN NILAI HARIAN ${selectedSubject.toUpperCase()} — SEMUA KELAS`,
            subtitle: `Tahun Pelajaran ${db.school.activeYear} · Semester ${db.school.activeSemester} · ${db.classes.length} Kelas (${classStudents.length} Siswa)`,
            headers: ['No', 'Nama Siswa', 'Kelas', 'NH1', 'NH2', 'NH3'],
            rows: classStudents.map((s, i) => {
              const g = pickStudentGrade(recs, s.id);
              return [i + 1, s.fullName, getClassName(s.classId), g?.nh1 ?? '-', g?.nh2 ?? '-', g?.nh3 ?? '-'];
            }),
          };
        }
        return {
          title: `LAPORAN NILAI HARIAN ${selectedSubject.toUpperCase()} — ${className.toUpperCase()}`,
          subtitle: `Tahun Pelajaran ${db.school.activeYear} · Semester ${db.school.activeSemester}`,
          headers: ['No', 'Nama Siswa', 'NH1', 'NH2', 'NH3'],
          rows: classStudents.map((s, i) => {
            const g = pickStudentGrade(recs, s.id);
            return [i + 1, s.fullName, g?.nh1 ?? '-', g?.nh2 ?? '-', g?.nh3 ?? '-'];
          }),
        };
      }
      case 'I_NILAI_PTS': {
        const recs = filterSubjectGrades();
        if (isAllClasses) {
          return {
            title: `LAPORAN NILAI PTS ${selectedSubject.toUpperCase()} — SEMUA KELAS`,
            subtitle: `Tahun Pelajaran ${db.school.activeYear} · Semester ${db.school.activeSemester} · ${db.classes.length} Kelas (${classStudents.length} Siswa)`,
            headers: ['No', 'Nama Siswa', 'Kelas', 'Nilai PTS', 'KKM', 'Status'],
            rows: classStudents.map((s, i) => {
              const g = pickStudentGrade(recs, s.id);
              const hasPts = g?.pts !== null && g?.pts !== undefined;
              return [
                i + 1,
                s.fullName,
                getClassName(s.classId),
                g?.pts ?? '-',
                db.school.gradingFormula.kkm,
                hasPts ? ((g.pts as number) >= db.school.gradingFormula.kkm ? 'Tuntas' : 'Belum') : '-',
              ];
            }),
          };
        }
        return {
          title: `LAPORAN NILAI PTS ${selectedSubject.toUpperCase()} — ${className.toUpperCase()}`,
          subtitle: `Tahun Pelajaran ${db.school.activeYear} · Semester ${db.school.activeSemester}`,
          headers: ['No', 'Nama Siswa', 'Nilai PTS', 'KKM', 'Status'],
          rows: classStudents.map((s, i) => {
            const g = pickStudentGrade(recs, s.id);
            const hasPts = g?.pts !== null && g?.pts !== undefined;
            return [
              i + 1,
              s.fullName,
              g?.pts ?? '-',
              db.school.gradingFormula.kkm,
              hasPts ? ((g.pts as number) >= db.school.gradingFormula.kkm ? 'Tuntas' : 'Belum') : '-',
            ];
          }),
        };
      }
      case 'J_NILAI_PAS': {
        const recs = filterSubjectGrades();
        if (isAllClasses) {
          return {
            title: `LAPORAN NILAI PAS/ASAS ${selectedSubject.toUpperCase()} — SEMUA KELAS`,
            subtitle: `Tahun Pelajaran ${db.school.activeYear} · Semester ${db.school.activeSemester} · ${db.classes.length} Kelas (${classStudents.length} Siswa)`,
            headers: ['No', 'Nama Siswa', 'Kelas', 'Nilai PAS/ASAS', 'KKM', 'Status'],
            rows: classStudents.map((s, i) => {
              const g = pickStudentGrade(recs, s.id);
              const hasPas = g?.pas !== null && g?.pas !== undefined;
              return [
                i + 1,
                s.fullName,
                getClassName(s.classId),
                g?.pas ?? '-',
                db.school.gradingFormula.kkm,
                hasPas ? ((g.pas as number) >= db.school.gradingFormula.kkm ? 'Tuntas' : 'Belum') : '-',
              ];
            }),
          };
        }
        return {
          title: `LAPORAN NILAI PAS/ASAS ${selectedSubject.toUpperCase()} — ${className.toUpperCase()}`,
          subtitle: `Tahun Pelajaran ${db.school.activeYear} · Semester ${db.school.activeSemester}`,
          headers: ['No', 'Nama Siswa', 'Nilai PAS/ASAS', 'KKM', 'Status'],
          rows: classStudents.map((s, i) => {
            const g = pickStudentGrade(recs, s.id);
            const hasPas = g?.pas !== null && g?.pas !== undefined;
            return [
              i + 1,
              s.fullName,
              g?.pas ?? '-',
              db.school.gradingFormula.kkm,
              hasPas ? ((g.pas as number) >= db.school.gradingFormula.kkm ? 'Tuntas' : 'Belum') : '-',
            ];
          }),
        };
      }
      case 'K_REKAP_NILAI': {
        const recs = filterSubjectGrades();
        if (isAllClasses) {
          return {
            title: `LAPORAN REKAP NILAI AKHIR ${selectedSubject.toUpperCase()} — SEMUA KELAS`,
            subtitle: `Bobot Harian ${db.school.gradingFormula.dailyWeight}% · PTS ${db.school.gradingFormula.ptsWeight}% · PAS ${db.school.gradingFormula.pasWeight}% · ${db.classes.length} Kelas (${classStudents.length} Siswa)`,
            headers: ['No', 'Nama Siswa', 'Kelas', 'PTS', 'PAS', 'Nilai Akhir', 'Predikat', 'Keterangan'],
            rows: classStudents.map((s, i) => {
              const g = pickStudentGrade(recs, s.id);
              return [
                i + 1,
                s.fullName,
                getClassName(s.classId),
                g?.pts ?? '-',
                g?.pas ?? '-',
                g?.finalScore ?? '-',
                g?.predicate ?? '-',
                g ? (g.passed ? 'Tuntas' : 'Belum Tuntas') : '-',
              ];
            }),
          };
        }
        return {
          title: `LAPORAN REKAP NILAI AKHIR ${selectedSubject.toUpperCase()} — ${className.toUpperCase()}`,
          subtitle: `Bobot Harian ${db.school.gradingFormula.dailyWeight}% · PTS ${db.school.gradingFormula.ptsWeight}% · PAS ${db.school.gradingFormula.pasWeight}%`,
          headers: ['No', 'Nama Siswa', 'PTS', 'PAS', 'Nilai Akhir', 'Predikat', 'Keterangan'],
          rows: classStudents.map((s, i) => {
            const g = pickStudentGrade(recs, s.id);
            return [
              i + 1,
              s.fullName,
              g?.pts ?? '-',
              g?.pas ?? '-',
              g?.finalScore ?? '-',
              g?.predicate ?? '-',
              g ? (g.passed ? 'Tuntas' : 'Belum Tuntas') : '-',
            ];
          }),
        };
      }
      case 'L_NILAI_KESELURUHAN': {
        const recs = filterSubjectGrades();
        if (isAllClasses) {
          const sortedClasses = sortClassesByLevelAndName(db.classes);
          const knownClassIds = new Set(sortedClasses.map((c) => c.id));
          const orderedOverallRows: OverallGradeReportRow[] = [];

          for (const cls of sortedClasses) {
            const clsStudents = classStudents.filter((s) => s.classId === cls.id);
            if (clsStudents.length === 0) continue;
            orderedOverallRows.push(
              ...buildOverallGradeReportRows({
                students: clsStudents,
                grades: recs,
                subject: selectedSubject,
                academicYear: db.school.activeYear,
                semester: db.school.activeSemester,
              })
            );
          }

          const unassignedStudents = classStudents.filter((s) => !knownClassIds.has(s.classId));
          if (unassignedStudents.length > 0) {
            orderedOverallRows.push(
              ...buildOverallGradeReportRows({
                students: unassignedStudents,
                grades: recs,
                subject: selectedSubject,
                academicYear: db.school.activeYear,
                semester: db.school.activeSemester,
              })
            );
          }

          return {
            title: `LAPORAN NILAI KESELURUHAN ${selectedSubject.toUpperCase()} — SEMUA KELAS`,
            subtitle: `TA ${db.school.activeYear} · Semester ${db.school.activeSemester} · KKM ${db.school.gradingFormula.kkm} · ${db.classes.length} Kelas (${classStudents.length} Siswa)`,
            headers: ['No', 'Nama Siswa', 'Kelas', 'H1', 'H2', 'H3', 'PTS', 'PAS', 'Nilai Akhir', 'Ranking', 'Predikat', 'Keterangan'],
            rows: orderedOverallRows.map((row, idx) => [
              idx + 1,
              row.studentName,
              getClassName(row.classId),
              row.h1,
              row.h2,
              row.h3,
              row.pts,
              row.pas,
              row.finalScore,
              row.ranking,
              row.predicate,
              row.remark,
            ]),
          };
        }
        const overallRows = buildOverallGradeReportRows({
          students: classStudents,
          grades: recs,
          subject: selectedSubject,
          academicYear: db.school.activeYear,
          semester: db.school.activeSemester,
        });
        return {
          title: `LAPORAN NILAI KESELURUHAN ${selectedSubject.toUpperCase()} — ${className.toUpperCase()}`,
          subtitle: `TA ${db.school.activeYear} · Semester ${db.school.activeSemester} · KKM ${db.school.gradingFormula.kkm} (Harian ${db.school.gradingFormula.dailyWeight}%, PTS ${db.school.gradingFormula.ptsWeight}%, PAS ${db.school.gradingFormula.pasWeight}%)`,
          headers: ['No', 'Nama Siswa', 'H1', 'H2', 'H3', 'PTS', 'PAS', 'Nilai Akhir', 'Ranking', 'Predikat', 'Keterangan'],
          rows: overallRows.map((row, idx) => [
            idx + 1,
            row.studentName,
            row.h1,
            row.h2,
            row.h3,
            row.pts,
            row.pas,
            row.finalScore,
            row.ranking,
            row.predicate,
            row.remark,
          ]),
        };
      }
      case 'M_PERANGKAT':
        return {
          title: 'LAPORAN PERANGKAT PEMBELAJARAN GURU',
          subtitle: `Tahun Pelajaran ${db.school.activeYear} · Semester ${db.school.activeSemester}`,
          headers: ['No', 'Judul Dokumen', 'Kategori', 'Mapel', 'Guru Penyusun', 'Format'],
          rows: db.lessonDocuments.map((d, i) => [
            i + 1,
            d.title,
            d.category,
            d.subject,
            d.teacherName,
            d.fileType,
          ]),
        };
      case 'N_AKTIVITAS':
        return {
          title: 'LAPORAN AKTIVITAS PENGGUNA SISTEM',
          subtitle: `Log Audit ${db.school.name}`,
          headers: ['No', 'Waktu', 'Pengguna', 'Peran', 'Modul', 'Aktivitas'],
          rows: db.activityLogs.slice(0, 50).map((l, i) => [
            i + 1,
            new Date(l.createdAt).toLocaleString('id-ID'),
            l.actorName,
            l.actorRole.toUpperCase(),
            l.module,
            l.action,
          ]),
        };
      case 'O_NILAI_EKSKUL': {
        const ekskulFilter = selectedExtracurricular.trim() || 'ALL';
        const studentNameMap = new Map(db.students.map((s) => [s.id, s.fullName]));
        const records = filterExtracurricularGrades(db.extracurricularGrades ?? [], db.students, db.classes, {
          extracurricular: ekskulFilter,
          classId: isAllClasses ? 'ALL' : selectedClassId || 'ALL',
          academicYear: db.school.activeYear,
          semester: db.school.activeSemester,
        });
        const labelEkskul = ekskulFilter === 'ALL' ? 'SEMUA BIDANG EKSTRAKURIKULER' : ekskulFilter.toUpperCase();
        return {
          title: `LAPORAN NILAI EKSTRAKURIKULER — ${labelEkskul}`,
          subtitle: `Tahun Pelajaran ${db.school.activeYear} · Semester ${db.school.activeSemester} · ${isAllClasses || !selectedClassId ? 'Semua Kelas' : `Kelas ${className}`}`,
          headers: ['No', 'Nama Siswa', 'Kelas', 'Ekstrakurikuler', 'Nilai', 'Predikat', 'Deskripsi Capaian'],
          rows: records.map((r, i) => [
            i + 1,
            studentNameMap.get(r.studentId) ?? r.studentId,
            getClassName(r.classId),
            r.extracurricular,
            r.score !== null && r.score !== undefined ? r.score : '-',
            r.predicate,
            r.description || '-',
          ]),
        };
      }
  }
}

export function hasAnyGradeScore(
  grade: Pick<GradeRecord, 'nh1' | 'nh2' | 'nh3' | 'pts' | 'pas'>
): boolean {
  return (
    grade.nh1 !== null ||
    grade.nh2 !== null ||
    grade.nh3 !== null ||
    grade.pts !== null ||
    grade.pas !== null
  );
}

export interface AttendanceStats {
  total: number;
  H: number;
  S: number;
  I: number;
  A: number;
  T: number;
  presentRate: number;
}

export function computeAttendanceStats(records: AttendanceRecord[]): AttendanceStats {
  const counts = { H: 0, S: 0, I: 0, A: 0, T: 0 };
  for (const r of records) {
    if (r.status in counts) {
      counts[r.status]++;
    }
  }
  const total = records.length;
  const presentEffective = counts.H + counts.T;
  const presentRate = total === 0 ? 0 : Math.round((presentEffective / total) * 1000) / 10;
  return { total, ...counts, presentRate };
}

export interface DashboardSummary {
  activeStudents: Student[];
  todayStats: AttendanceStats;
  overallStats: AttendanceStats;
  attendanceTrend: Array<{ date: string; rate: number; count: number }>;
  gradeStats: GradeSummaryStats;
  subjectAverages: Array<{ subject: string; avg: number; passRate: number }>;
}

export function computeDashboardSummary(params: {
  students: Student[];
  attendance: AttendanceRecord[];
  grades: GradeRecord[];
  today?: string;
}): DashboardSummary {
  const today = params.today ?? new Date().toISOString().slice(0, 10);
  const activeStudents = params.students.filter((s) => s.status === 'Aktif');
  const hasStudents = params.students.length > 0;
  const studentIdSet = new Set(params.students.map((s) => s.id));

  const validAttendance = hasStudents
    ? params.attendance.filter((a) => studentIdSet.has(a.studentId))
    : [];
  const validGrades = hasStudents
    ? params.grades.filter((g) => studentIdSet.has(g.studentId) && hasAnyGradeScore(g))
    : [];

  const todayAttendance = validAttendance.filter((a) => a.date === today);
  const todayStats = computeAttendanceStats(todayAttendance);
  const overallStats = computeAttendanceStats(validAttendance);
  const gradeStats = computeGradeStats(validGrades);

  const uniqueDates = Array.from(new Set(validAttendance.map((a) => a.date))).sort().slice(-5);
  const attendanceTrend = uniqueDates.map((d) => {
    const dayRecords = validAttendance.filter((a) => a.date === d);
    const stats = computeAttendanceStats(dayRecords);
    return { date: d.slice(5), rate: stats.presentRate, count: dayRecords.length };
  });

  const subjectsWithGrades = Array.from(new Set(validGrades.map((g) => g.subject)));
  const subjectAverages = subjectsWithGrades.map((subj) => {
    const sGrades = validGrades.filter((g) => g.subject === subj);
    const sStats = computeGradeStats(sGrades);
    return { subject: subj, avg: sStats.average, passRate: sStats.passRate };
  });

  return {
    activeStudents,
    todayStats,
    overallStats,
    attendanceTrend,
    gradeStats,
    subjectAverages,
  };
}

export function buildAttendanceId(studentId: string, date: string): string {
  return `${studentId}_${date}`;
}

export function upsertAttendanceBatch(
  existing: AttendanceRecord[],
  incoming: Array<{
    studentId: string;
    classId: string;
    date: string;
    status: AttendanceCode;
    note: string;
    recordedBy: string;
    academicYear: string;
    semester: SemesterType;
  }>
): AttendanceRecord[] {
  const map = new Map<string, AttendanceRecord>();
  for (const rec of existing) {
    const key = buildAttendanceId(rec.studentId, rec.date);
    map.set(key, rec);
  }
  const now = new Date().toISOString();
  for (const item of incoming) {
    const id = buildAttendanceId(item.studentId, item.date);
    const prev = map.get(id);
    map.set(id, {
      id,
      studentId: item.studentId,
      classId: item.classId,
      date: item.date,
      status: item.status,
      note: item.note.trim(),
      recordedBy: item.recordedBy,
      academicYear: item.academicYear,
      semester: item.semester,
      version: (prev?.version ?? 0) + 1,
      updatedAt: now,
    });
  }
  return Array.from(map.values());
}

export function updateAttendanceRecord(
  existing: AttendanceRecord[],
  params: {
    id: string;
    date: string;
    status: AttendanceCode;
    note: string;
    recordedBy: string;
  }
): AttendanceRecord[] {
  const target = existing.find((rec) => rec.id === params.id);
  if (!target) return existing;

  const cleanDate = params.date.trim() || target.date;
  const nextId = buildAttendanceId(target.studentId, cleanDate);
  const now = new Date().toISOString();
  const updated: AttendanceRecord = {
    ...target,
    id: nextId,
    date: cleanDate,
    status: params.status,
    note: params.note.trim(),
    recordedBy: params.recordedBy,
    version: target.version + 1,
    updatedAt: now,
  };

  return existing
    .filter((rec) => rec.id !== params.id && rec.id !== nextId)
    .concat(updated);
}

export function deleteAttendanceRecords(
  existing: AttendanceRecord[],
  ids: string[]
): AttendanceRecord[] {
  if (ids.length === 0) return existing;
  const idSet = new Set(ids);
  return existing.filter((rec) => !idSet.has(rec.id));
}

export function deleteAttendanceByClassAndDate(
  existing: AttendanceRecord[],
  classId: string,
  date: string
): AttendanceRecord[] {
  return existing.filter((rec) => !(rec.classId === classId && rec.date === date));
}

export function formatCombinedNisNisn(nis?: string, nisn?: string): string {
  const cleanNis = (nis ?? '').trim();
  const cleanNisn = (nisn ?? '').trim();
  if (cleanNis && cleanNisn) return `${cleanNis} / ${cleanNisn}`;
  return cleanNis || cleanNisn || '';
}

export function parseCombinedNisNisn(value: string): { nis: string; nisn: string } {
  const trimmed = value.trim();
  if (!trimmed) return { nis: '', nisn: '' };
  if (trimmed.includes('/')) {
    const slashIdx = trimmed.indexOf('/');
    const rawNis = trimmed.slice(0, slashIdx).trim();
    const rawNisn = trimmed.slice(slashIdx + 1).trim();
    return {
      nis: rawNis === '-' ? '' : rawNis,
      nisn: rawNisn === '-' ? '' : rawNisn,
    };
  }
  return { nis: trimmed === '-' ? '' : trimmed, nisn: '' };
}

export function validateStudentPayload(input: {
  fullName: string;
  nis?: string;
  nisn?: string;
  gender: string;
  status: string;
}): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!input.fullName || input.fullName.trim().length < 2) {
    errors.push('Nama lengkap siswa wajib diisi minimal 2 karakter.');
  }
  if (input.gender !== 'L' && input.gender !== 'P') {
    errors.push('Jenis kelamin harus L atau P.');
  }
  if (!['Aktif', 'Pindah', 'Lulus', 'Nonaktif'].includes(input.status)) {
    errors.push('Status siswa tidak valid.');
  }
  // NIS and NISN are strictly optional and MUST NOT cause validation failure when empty.
  return { valid: errors.length === 0, errors };
}

export function assignHomeroomTeacher(
  classes: SchoolClass[],
  history: WaliKelasAssignment[],
  params: {
    classId: string;
    teacherId: string;
    academicYear: string;
    semester: SemesterType;
  }
): { classes: SchoolClass[]; history: WaliKelasAssignment[] } {
  const now = new Date().toISOString();
  const updatedHistory = history.map((item) => {
    if (
      item.classId === params.classId &&
      item.academicYear === params.academicYear &&
      item.semester === params.semester &&
      item.isActive
    ) {
      return { ...item, isActive: false, endedAt: now };
    }
    return item;
  });

  const newEntry: WaliKelasAssignment = {
    id: generateInternalId('WK'),
    classId: params.classId,
    teacherId: params.teacherId,
    academicYear: params.academicYear,
    semester: params.semester,
    isActive: true,
    assignedAt: now,
  };

  const updatedClasses = classes.map((cls) =>
    cls.id === params.classId
      ? { ...cls, homeroomTeacherId: params.teacherId, version: cls.version + 1, updatedAt: now }
      : cls
  );

  return {
    classes: updatedClasses,
    history: [newEntry, ...updatedHistory],
  };
}

export function buildStudentTemplateRow(defaultClassName = 'X.1'): Record<string, string | number> {
  return {
    'NIS/NISN': '',
    'Nama Siswa': 'Contoh Siswa Baru',
    'Jenis Kelamin': 'L',
    Kelas: defaultClassName,
    'Nama Orang Tua': 'Bapak Budi',
    'No HP Orang Tua': '08123456789',
    'Tahun Masuk': '2026',
    Status: 'Aktif',
  };
}

export function buildStudentExportRow(
  student: Student,
  className: string
): Record<string, string | number> {
  return {
    'NIS/NISN': formatCombinedNisNisn(student.nis, student.nisn),
    'Nama Siswa': student.fullName,
    'Jenis Kelamin': student.gender,
    Kelas: className,
    'Nama Orang Tua': student.parentName,
    'No HP Orang Tua': student.parentPhone,
    'Tahun Masuk': student.entryYear,
    Status: student.status,
    'ID Internal': student.id,
  };
}

export function getNormRowVal(row: Record<string, unknown>, keys: string[]): string {
  const map = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row)) {
    map.set(k.toLowerCase().replace(/[\s_\-/]+/g, '').trim(), v);
  }
  for (const key of keys) {
    const clean = key.toLowerCase().replace(/[\s_\-/]+/g, '').trim();
    if (map.has(clean)) {
      const val = map.get(clean);
      if (val !== undefined && val !== null) {
        return String(val).trim();
      }
    }
  }
  return '';
}

export interface StudentImportValidationResult {
  validRows: Student[];
  errors: Array<{ rowNumber: number; name: string; reason: string }>;
  duplicateCount: number;
}

export function validateStudentImportRows(
  rows: Array<Record<string, unknown>>,
  existingStudents: Student[],
  classes: SchoolClass[]
): StudentImportValidationResult {
  const existingNis = new Set(
    existingStudents.map((s) => s.nis.trim()).filter((v) => v.length > 0)
  );
  const existingNisn = new Set(
    existingStudents.map((s) => s.nisn.trim()).filter((v) => v.length > 0)
  );
  const existingNameClass = new Set(
    existingStudents.map((s) => `${s.fullName.trim().toLowerCase()}__${s.classId}`)
  );

  const classByName = new Map(classes.map((c) => [c.name.trim().toLowerCase(), c.id]));
  const seenInFile = new Set<string>();

  const validRows: Student[] = [];
  const errors: Array<{ rowNumber: number; name: string; reason: string }> = [];
  let duplicateCount = 0;

  rows.forEach((row, index) => {
    const rowNum = index + 2;
    const fullName = getNormRowVal(row, ['Nama Siswa', 'Nama Lengkap', 'Nama', 'nama', 'fullname', 'name']);
    const combinedRaw = getNormRowVal(row, ['NIS/NISN', 'NIS / NISN', 'nis/nisn', 'nisNisn']);
    const parsedIds =
      combinedRaw !== ''
        ? parseCombinedNisNisn(combinedRaw)
        : {
            nis: getNormRowVal(row, ['NIS', 'nis']),
            nisn: getNormRowVal(row, ['NISN', 'nisn']),
          };
    const { nis, nisn } = parsedIds;
    const rawGender = getNormRowVal(row, ['Jenis Kelamin', 'Gender', 'gender']).toUpperCase();
    const gender: 'L' | 'P' = rawGender.startsWith('P') ? 'P' : 'L';
    const className = getNormRowVal(row, ['Kelas', 'Class', 'className', 'kelas']).toLowerCase();
    const classId = classByName.get(className) ?? classes[0]?.id ?? '';
    const statusRaw = getNormRowVal(row, ['Status', 'status']) || 'Aktif';
    const status = (['Aktif', 'Pindah', 'Lulus', 'Nonaktif'].includes(statusRaw)
      ? statusRaw
      : 'Aktif') as Student['status'];

    if (!fullName) {
      errors.push({ rowNumber: rowNum, name: '(Kosong)', reason: 'Kolom Nama Lengkap wajib diisi.' });
      return;
    }

    const fileKey = `${fullName.toLowerCase()}__${classId}`;
    if (
      (nis && existingNis.has(nis)) ||
      (nisn && existingNisn.has(nisn)) ||
      existingNameClass.has(fileKey) ||
      seenInFile.has(fileKey)
    ) {
      duplicateCount++;
      errors.push({
        rowNumber: rowNum,
        name: fullName,
        reason: 'Data ganda terdeteksi (NIS/NISN atau Nama+Kelas sudah ada).',
      });
      return;
    }

    seenInFile.add(fileKey);
    if (nis) existingNis.add(nis);
    if (nisn) existingNisn.add(nisn);

    const now = new Date().toISOString();
    validRows.push({
      id: generateInternalId('SIS'),
      nis,
      nisn,
      fullName,
      gender,
      birthPlace: String(row['Tempat Lahir'] ?? row['birthPlace'] ?? '').trim(),
      birthDate: String(row['Tanggal Lahir'] ?? row['birthDate'] ?? '').trim(),
      address: String(row['Alamat'] ?? row['address'] ?? '').trim(),
      parentName: String(row['Nama Orang Tua'] ?? row['parentName'] ?? '').trim(),
      parentPhone: String(row['No HP Orang Tua'] ?? row['parentPhone'] ?? '').trim(),
      parentEmail: String(row['Email Orang Tua'] ?? row['parentEmail'] ?? '').trim(),
      classId,
      entryYear: String(row['Tahun Masuk'] ?? row['entryYear'] ?? '2026').trim(),
      status,
      photoUrl: '',
      academicHistory: [
        {
          id: generateInternalId('HIS'),
          date: now.slice(0, 10),
          type: 'Masuk',
          description: 'Data diimpor melalui Excel/CSV',
        },
      ],
      version: 1,
      updatedAt: now,
    });
  });

  return { validRows, errors, duplicateCount };
}

export function detectEditConflict(
  localVersion: number,
  localUpdatedAt: string,
  remoteVersion: number,
  remoteUpdatedAt: string
): boolean {
  if (remoteVersion > localVersion) return true;
  if (remoteVersion === localVersion && remoteUpdatedAt !== localUpdatedAt) {
    return new Date(remoteUpdatedAt).getTime() > new Date(localUpdatedAt).getTime();
  }
  return false;
}

export function filterTeachers(
  teachers: Teacher[],
  query: string,
  statusFilter: 'all' | 'active' | 'inactive'
): Teacher[] {
  const q = query.trim().toLowerCase();
  return teachers.filter((t) => {
    if (statusFilter === 'active' && !t.isActive) return false;
    if (statusFilter === 'inactive' && t.isActive) return false;
    if (!q) return true;
    return (
      t.fullName.toLowerCase().includes(q) ||
      t.nip.toLowerCase().includes(q) ||
      t.subject.toLowerCase().includes(q) ||
      t.position.toLowerCase().includes(q)
    );
  });
}

export function validateClassPayload(input: {
  gradeLevel: string;
  name: string;
}): { valid: boolean; normalizedName: string; error?: string } {
  if (!['X', 'XI', 'XII'].includes(input.gradeLevel)) {
    return { valid: false, normalizedName: '', error: 'Tingkat kelas harus X, XI, atau XII.' };
  }
  const normalizedName = input.name.trim();
  if (!normalizedName) {
    return {
      valid: false,
      normalizedName: '',
      error: 'Nama kelas wajib diisi (contoh: X.1).',
    };
  }
  return { valid: true, normalizedName };
}

export function formatClassToastLabel(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'Kelas';
  return /^kelas\s+/i.test(trimmed) ? trimmed : `Kelas ${trimmed}`;
}

export function extractUniqueTeacherSubjects(teachers: Pick<Teacher, 'subject'>[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const t of teachers) {
    const clean = t.subject.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  }
  return result;
}

export function syncSubjectsWithTeachers(params: {
  currentSubjects: string[];
  prevTeachers: Pick<Teacher, 'subject'>[];
  nextTeachers: Pick<Teacher, 'subject'>[];
}): string[] {
  const { currentSubjects, prevTeachers, nextTeachers } = params;

  // When all teachers are removed, clear stale subjects so new teacher data starts clean.
  if (nextTeachers.length === 0) {
    return [];
  }

  const nextTeacherSubjects = extractUniqueTeacherSubjects(nextTeachers);

  // Starting fresh after an empty teacher roster should reflect only the new teachers' subjects.
  if (prevTeachers.length === 0) {
    return nextTeacherSubjects;
  }

  const nextTeacherKeys = new Set(nextTeacherSubjects.map((s) => s.toLowerCase()));
  const prevTeacherKeys = new Set(extractUniqueTeacherSubjects(prevTeachers).map((s) => s.toLowerCase()));

  const kept: string[] = [];
  const keptKeys = new Set<string>();

  for (const subj of currentSubjects) {
    const clean = subj.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (keptKeys.has(key)) continue;

    const stillTaught = nextTeacherKeys.has(key);
    const removedTeacherSubject = prevTeacherKeys.has(key) && !stillTaught;
    if (!removedTeacherSubject) {
      keptKeys.add(key);
      kept.push(clean);
    }
  }

  for (const subj of nextTeacherSubjects) {
    const key = subj.toLowerCase();
    if (!keptKeys.has(key)) {
      keptKeys.add(key);
      kept.push(subj);
    }
  }

  return kept;
}

export function mergeMissingTeacherSubjects(
  currentSubjects: string[],
  teachers: Pick<Teacher, 'subject'>[]
): string[] {
  const merged: string[] = [];
  const seen = new Set<string>();
  for (const raw of [...currentSubjects, ...extractUniqueTeacherSubjects(teachers)]) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(clean);
    }
  }
  return merged;
}

export function pruneUserAllowedSubjects(users: UserAccount[], validSubjects: string[]): UserAccount[] {
  const validKeys = new Set(validSubjects.map((s) => s.trim().toLowerCase()));
  return users.map((u) => {
    const filtered = u.permissions.allowedSubjects.filter((s) => validKeys.has(s.trim().toLowerCase()));
    if (filtered.length === u.permissions.allowedSubjects.length) return u;
    return {
      ...u,
      permissions: {
        ...u.permissions,
        allowedSubjects: filtered,
      },
    };
  });
}

export interface ClassStudentChartItem {
  classId: string;
  className: string;
  gradeLevel: 'X' | 'XI' | 'XII';
  capacity: number;
  activeCount: number;
  totalCount: number;
  maleCount: number;
  femaleCount: number;
}

export function computeStudentsPerClassChart(
  students: Student[],
  classes: SchoolClass[]
): ClassStudentChartItem[] {
  const sortedClasses = sortClassesByLevelAndName(classes);

  return sortedClasses.map((cls) => {
    const classStudents = students.filter((s) => s.classId === cls.id);
    const activeStudents = classStudents.filter((s) => s.status === 'Aktif');
    return {
      classId: cls.id,
      className: cls.name,
      gradeLevel: cls.gradeLevel,
      capacity: cls.capacity,
      activeCount: activeStudents.length,
      totalCount: classStudents.length,
      maleCount: activeStudents.filter((s) => s.gender === 'L').length,
      femaleCount: activeStudents.filter((s) => s.gender === 'P').length,
    };
  });
}

export type AttendanceChartPeriod = 'daily' | 'weekly' | 'monthly' | 'semester';

export interface AttendanceChartPoint {
  key: string;
  label: string;
  fullLabel: string;
  presentRate: number;
  total: number;
  H: number;
  S: number;
  I: number;
  A: number;
  T: number;
}

const SHORT_MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const FULL_MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function getWeekMondayIso(dateIso: string): string {
  const parts = dateIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateIso;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const day = d.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diffToMonday);
  return d.toISOString().slice(0, 10);
}

export function computeAttendanceChartByPeriod(params: {
  attendance: AttendanceRecord[];
  students: Student[];
  period: AttendanceChartPeriod;
  classId?: string;
  academicYear?: string;
  semester?: string;
}): AttendanceChartPoint[] {
  const { attendance, students, period, classId, academicYear, semester } = params;
  if (students.length === 0) return [];
  const studentIdSet = new Set(students.map((s) => s.id));

  const filtered = attendance.filter((a) => {
    if (!studentIdSet.has(a.studentId)) return false;
    if (classId && classId !== 'ALL' && a.classId !== classId) return false;
    if (academicYear && academicYear !== 'ALL' && a.academicYear !== academicYear) return false;
    if (semester && semester !== 'ALL' && a.semester !== semester) return false;
    return true;
  });

  if (filtered.length === 0) return [];

  const buckets = new Map<string, { sortKey: string; label: string; fullLabel: string; records: AttendanceRecord[] }>();

  for (const rec of filtered) {
    let key = rec.date;
    let sortKey = rec.date;
    let label = rec.date;
    let fullLabel = rec.date;

    if (period === 'daily') {
      const [y, m, d] = rec.date.split('-');
      label = d && m ? `${d}/${m}` : rec.date;
      fullLabel = d && m && y ? `${d}/${m}/${y}` : rec.date;
    } else if (period === 'weekly') {
      const mondayIso = getWeekMondayIso(rec.date);
      const [y, m, d] = mondayIso.split('-');
      const endDate = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d) + 6));
      const endD = String(endDate.getUTCDate()).padStart(2, '0');
      const endM = String(endDate.getUTCMonth() + 1).padStart(2, '0');
      key = mondayIso;
      sortKey = mondayIso;
      label = `${d}/${m}`;
      fullLabel = `Minggu ${d}/${m} – ${endD}/${endM}/${y}`;
    } else if (period === 'monthly') {
      const monthKey = rec.date.slice(0, 7); // YYYY-MM
      const [y, m] = monthKey.split('-');
      const monthIdx = Math.max(0, Math.min(11, Number(m) - 1));
      key = monthKey;
      sortKey = monthKey;
      label = `${SHORT_MONTHS_ID[monthIdx] ?? m} '${(y ?? '').slice(-2)}`;
      fullLabel = `${FULL_MONTHS_ID[monthIdx] ?? m} ${y ?? ''}`.trim();
    } else {
      const semRank = rec.semester === 'Ganjil' ? '1' : '2';
      key = `${rec.academicYear}__${rec.semester}`;
      sortKey = `${rec.academicYear}__${semRank}`;
      label = `${rec.semester} ${rec.academicYear.split('/')[0] ?? rec.academicYear}`;
      fullLabel = `Semester ${rec.semester} · TA ${rec.academicYear}`;
    }

    const bucket = buckets.get(key);
    if (bucket) {
      bucket.records.push(rec);
    } else {
      buckets.set(key, { sortKey, label, fullLabel, records: [rec] });
    }
  }

  const limit = period === 'daily' ? 10 : period === 'weekly' ? 8 : period === 'monthly' ? 12 : 8;
  return Array.from(buckets.entries())
    .sort((a, b) => a[1].sortKey.localeCompare(b[1].sortKey))
    .slice(-limit)
    .map(([key, bucket]) => {
      const st = computeAttendanceStats(bucket.records);
      return {
        key,
        label: bucket.label,
        fullLabel: bucket.fullLabel,
        presentRate: st.presentRate,
        total: st.total,
        H: st.H,
        S: st.S,
        I: st.I,
        A: st.A,
        T: st.T,
      };
    });
}

export interface GradeAnalyticsSummary {
  stats: GradeSummaryStats;
  bySubject: Array<{
    subject: string;
    average: number;
    passRate: number;
    count: number;
    dailyAvg: number;
    ptsAvg: number;
    pasAvg: number;
  }>;
  byClass: Array<{
    classId: string;
    className: string;
    average: number;
    passRate: number;
    count: number;
  }>;
  predicateDistribution: Array<{
    predicate: 'A' | 'B' | 'C' | 'D';
    count: number;
    percentage: number;
  }>;
}

export function computeGradesAnalytics(params: {
  grades: GradeRecord[];
  students: Student[];
  classes: SchoolClass[];
  classId?: string;
  subject?: string;
  academicYear?: string;
  semester?: string;
}): GradeAnalyticsSummary {
  const { grades, students, classes, classId, subject, academicYear, semester } = params;
  const studentIdSet = new Set(students.map((s) => s.id));
  const validGrades = students.length
    ? grades.filter((g) => {
        if (!studentIdSet.has(g.studentId) || !hasAnyGradeScore(g)) return false;
        if (classId && classId !== 'ALL' && g.classId !== classId) return false;
        if (subject && subject !== 'ALL' && g.subject !== subject) return false;
        if (academicYear && academicYear !== 'ALL' && g.academicYear !== academicYear) return false;
        if (semester && semester !== 'ALL' && g.semester !== semester) return false;
        return true;
      })
    : [];

  const stats = computeGradeStats(validGrades);

  const subjects = Array.from(new Set(validGrades.map((g) => g.subject)));
  const bySubject = subjects.map((subj) => {
    const list = validGrades.filter((g) => g.subject === subj);
    const st = computeGradeStats(list);
    const dailyValues = list.map((g) => computeDailyAverage(g, 'entered'));
    const ptsList = list.map((g) => g.pts).filter((v): v is number => v !== null && !Number.isNaN(v));
    const pasList = list.map((g) => g.pas).filter((v): v is number => v !== null && !Number.isNaN(v));
    const avgOf = (arr: number[]) =>
      arr.length === 0 ? 0 : Math.round((arr.reduce((s, n) => s + n, 0) / arr.length) * 10) / 10;

    return {
      subject: subj,
      average: st.average,
      passRate: st.passRate,
      count: st.count,
      dailyAvg: avgOf(dailyValues),
      ptsAvg: avgOf(ptsList),
      pasAvg: avgOf(pasList),
    };
  });

  const classMap = new Map(classes.map((c) => [c.id, c.name]));
  const classIdsWithGrades = Array.from(new Set(validGrades.map((g) => g.classId)));
  const byClass = classIdsWithGrades.map((cid) => {
    const list = validGrades.filter((g) => g.classId === cid);
    const st = computeGradeStats(list);
    return {
      classId: cid,
      className: classMap.get(cid) ?? cid,
      average: st.average,
      passRate: st.passRate,
      count: st.count,
    };
  });

  const predCounts: Record<'A' | 'B' | 'C' | 'D', number> = { A: 0, B: 0, C: 0, D: 0 };
  for (const g of validGrades) {
    if (g.predicate in predCounts) {
      predCounts[g.predicate]++;
    }
  }
  const totalCount = validGrades.length;
  const predicateDistribution: GradeAnalyticsSummary['predicateDistribution'] = (['A', 'B', 'C', 'D'] as const).map(
    (predicate) => ({
      predicate,
      count: predCounts[predicate],
      percentage: totalCount === 0 ? 0 : Math.round((predCounts[predicate] / totalCount) * 1000) / 10,
    })
  );

  return {
    stats,
    bySubject,
    byClass,
    predicateDistribution,
  };
}

export interface DashboardFilterOptions {
  classId: string;
  semester: string;
  academicYear: string;
}

export interface DashboardAnalyticsResult {
  availableYears: string[];
  availableClasses: SchoolClass[];
  teacherCount: number;
  totalTeacherCount: number;
  studentCount: number;
  maleCount: number;
  femaleCount: number;
  classCount: number;
  homeroomCount: number;
  attendanceStats: AttendanceStats;
  todayAttendanceStats: AttendanceStats;
  studentsPerClass: ClassStudentChartItem[];
  dailyAttendance: AttendanceChartPoint[];
  monthlyAttendance: AttendanceChartPoint[];
  gradeAnalytics: GradeAnalyticsSummary;
  gradePassedCount: number;
  gradeFailedCount: number;
}

export function computeDashboardAnalytics(params: {
  teachers: Teacher[];
  classes: SchoolClass[];
  students: Student[];
  attendance: AttendanceRecord[];
  grades: GradeRecord[];
  activeYear: string;
  filters: DashboardFilterOptions;
  today?: string;
}): DashboardAnalyticsResult {
  const { teachers, classes, students, attendance, grades, activeYear, filters } = params;
  const today = params.today ?? new Date().toISOString().slice(0, 10);

  const yearSet = new Set<string>();
  if (activeYear.trim()) yearSet.add(activeYear.trim());
  for (const c of classes) if (c.academicYear.trim()) yearSet.add(c.academicYear.trim());
  for (const a of attendance) if (a.academicYear.trim()) yearSet.add(a.academicYear.trim());
  for (const g of grades) if (g.academicYear.trim()) yearSet.add(g.academicYear.trim());
  const availableYears = Array.from(yearSet).sort((a, b) => b.localeCompare(a));

  const yearFilter = filters.academicYear || 'ALL';
  const semFilter = filters.semester || 'ALL';
  const classFilter = filters.classId || 'ALL';

  const classesInYear = classes.filter(
    (c) => yearFilter === 'ALL' || c.academicYear === yearFilter
  );
  const filteredClasses = classesInYear.filter(
    (c) => classFilter === 'ALL' || c.id === classFilter
  );
  const filteredClassIdSet = new Set(filteredClasses.map((c) => c.id));

  const restrictStudentsByClass = classFilter !== 'ALL' || yearFilter !== 'ALL';
  const activeStudents = students.filter((s) => {
    if (s.status !== 'Aktif') return false;
    if (restrictStudentsByClass) return filteredClassIdSet.has(s.classId);
    return true;
  });

  const scopedStudentsForRecords = students.filter((s) => {
    if (restrictStudentsByClass) return filteredClassIdSet.has(s.classId);
    return true;
  });
  const scopedStudentIdSet = new Set(scopedStudentsForRecords.map((s) => s.id));

  const filteredAttendance = attendance.filter((a) => {
    if (!scopedStudentIdSet.has(a.studentId)) return false;
    if (classFilter !== 'ALL' && a.classId !== classFilter) return false;
    if (yearFilter !== 'ALL' && a.academicYear !== yearFilter) return false;
    if (semFilter !== 'ALL' && a.semester !== semFilter) return false;
    return true;
  });

  const attendanceStats = computeAttendanceStats(filteredAttendance);
  const todayAttendanceStats = computeAttendanceStats(
    filteredAttendance.filter((a) => a.date === today)
  );

  const studentsPerClass = computeStudentsPerClassChart(students, filteredClasses);
  const dailyAttendance = computeAttendanceChartByPeriod({
    attendance,
    students: scopedStudentsForRecords,
    period: 'daily',
    classId: classFilter,
    academicYear: yearFilter,
    semester: semFilter,
  });
  const monthlyAttendance = computeAttendanceChartByPeriod({
    attendance,
    students: scopedStudentsForRecords,
    period: 'monthly',
    classId: classFilter,
    academicYear: yearFilter,
    semester: semFilter,
  });

  const gradeAnalytics = computeGradesAnalytics({
    grades,
    students: scopedStudentsForRecords,
    classes: filteredClasses,
    classId: classFilter,
    academicYear: yearFilter,
    semester: semFilter,
  });

  const gradePassedCount = gradeAnalytics.stats.passedCount;
  const gradeFailedCount = Math.max(0, gradeAnalytics.stats.count - gradePassedCount);

  return {
    availableYears,
    availableClasses: classesInYear,
    teacherCount: teachers.filter((t) => t.isActive).length,
    totalTeacherCount: teachers.length,
    studentCount: activeStudents.length,
    maleCount: activeStudents.filter((s) => s.gender === 'L').length,
    femaleCount: activeStudents.filter((s) => s.gender === 'P').length,
    classCount: filteredClasses.length,
    homeroomCount: filteredClasses.filter((c) => Boolean(c.homeroomTeacherId)).length,
    attendanceStats,
    todayAttendanceStats,
    studentsPerClass,
    dailyAttendance,
    monthlyAttendance,
    gradeAnalytics,
    gradePassedCount,
    gradeFailedCount,
  };
}

export const EXTRACURRICULAR_OPTIONS: readonly ExtracurricularName[] = [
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
] as const;

export function resolveExtracurricularCoachName(
  assignment: Pick<ExtracurricularAssignment, 'teacherId' | 'coachName'>,
  teachers: Array<Pick<Teacher, 'id' | 'fullName'>>
): string {
  if (assignment.teacherId) {
    const teacher = teachers.find((t) => t.id === assignment.teacherId);
    if (teacher?.fullName) return teacher.fullName;
  }
  const fallback = (assignment.coachName ?? '').trim();
  return fallback || 'Belum ditetapkan';
}

export function assignExtracurricularCoach(
  existing: ExtracurricularAssignment[],
  params: {
    extracurricular: string;
    teacherId: string;
    coachName?: string;
    academicYear: string;
    semester: SemesterType;
    scheduleNote?: string;
  }
): ExtracurricularAssignment[] {
  const extracurricular = params.extracurricular.trim();
  const teacherId = params.teacherId.trim();
  const coachName = (params.coachName ?? '').trim();
  const academicYear = params.academicYear.trim();
  const scheduleNote = (params.scheduleNote ?? '').trim();

  if (!extracurricular || (!teacherId && !coachName)) {
    return existing;
  }

  const now = new Date().toISOString();
  const archived = existing.map((item) => {
    if (
      item.extracurricular === extracurricular &&
      item.academicYear === academicYear &&
      item.semester === params.semester &&
      item.isActive
    ) {
      return { ...item, isActive: false, endedAt: now };
    }
    return item;
  });

  const nextEntry: ExtracurricularAssignment = {
    id: generateInternalId('EKS'),
    extracurricular,
    teacherId,
    coachName: coachName || undefined,
    academicYear,
    semester: params.semester,
    scheduleNote: scheduleNote || undefined,
    isActive: true,
    assignedAt: now,
  };

  return [nextEntry, ...archived];
}

export function deactivateExtracurricularCoach(
  existing: ExtracurricularAssignment[],
  assignmentId: string
): ExtracurricularAssignment[] {
  const now = new Date().toISOString();
  return existing.map((item) =>
    item.id === assignmentId && item.isActive ? { ...item, isActive: false, endedAt: now } : item
  );
}

export function deleteExtracurricularCoach(
  existing: ExtracurricularAssignment[],
  assignmentId: string
): ExtracurricularAssignment[] {
  return existing.filter((item) => item.id !== assignmentId);
}

export function filterExtracurricularAssignments(
  assignments: ExtracurricularAssignment[],
  teachers: Array<Pick<Teacher, 'id' | 'fullName'>>,
  filters: {
    extracurricular?: string;
    status?: 'ALL' | 'ACTIVE' | 'ARCHIVE';
    query?: string;
  }
): ExtracurricularAssignment[] {
  const targetEkskul = (filters.extracurricular ?? 'ALL').trim();
  const status = filters.status ?? 'ALL';
  const q = (filters.query ?? '').trim().toLowerCase();

  return assignments.filter((item) => {
    if (targetEkskul !== 'ALL' && targetEkskul !== '' && item.extracurricular !== targetEkskul) {
      return false;
    }
    if (status === 'ACTIVE' && !item.isActive) return false;
    if (status === 'ARCHIVE' && item.isActive) return false;
    if (!q) return true;
    const coach = resolveExtracurricularCoachName(item, teachers).toLowerCase();
    return (
      item.extracurricular.toLowerCase().includes(q) ||
      coach.includes(q) ||
      item.academicYear.toLowerCase().includes(q) ||
      (item.scheduleNote ?? '').toLowerCase().includes(q)
    );
  });
}

export function clearTeacherFromExtracurriculars(
  assignments: ExtracurricularAssignment[],
  teachers: Array<Pick<Teacher, 'id' | 'fullName'>>,
  deletedTeacherId?: string
): ExtracurricularAssignment[] {
  const now = new Date().toISOString();
  return assignments.map((item) => {
    if (deletedTeacherId && item.teacherId !== deletedTeacherId) {
      return item;
    }
    if (!item.teacherId) return item;
    const preservedName = resolveExtracurricularCoachName(item, teachers);
    return {
      ...item,
      teacherId: '',
      coachName: preservedName !== 'Belum ditetapkan' ? preservedName : item.coachName,
      isActive: false,
      endedAt: item.endedAt ?? now,
    };
  });
}

export const EXTRACURRICULAR_PREDICATES: readonly ExtracurricularPredicate[] = [
  'Sangat Baik',
  'Baik',
  'Cukup',
  'Kurang',
] as const;

export function computeExtracurricularPredicateFromScore(score: number | null): ExtracurricularPredicate {
  if (score === null || Number.isNaN(score)) return 'Baik';
  if (score >= 90) return 'Sangat Baik';
  if (score >= 80) return 'Baik';
  if (score >= 70) return 'Cukup';
  return 'Kurang';
}

export function buildDefaultExtracurricularDescription(
  extracurricular: string,
  predicate: ExtracurricularPredicate
): string {
  const name = extracurricular.trim() || 'ekstrakurikuler';
  switch (predicate) {
    case 'Sangat Baik':
      return `Sangat aktif, disiplin, dan menunjukkan penguasaan keterampilan serta sikap teladan dalam kegiatan ${name}.`;
    case 'Baik':
      return `Aktif berpartisipasi, tertib, dan mampu mengikuti materi serta latihan kegiatan ${name} dengan baik.`;
    case 'Cukup':
      return `Cukup aktif mengikuti kegiatan ${name}, namun perlu meningkatkan kehadiran dan konsistensi latihan.`;
    case 'Kurang':
      return `Kurang aktif dalam kegiatan ${name}; perlu pembinaan lebih lanjut terkait kehadiran dan partisipasi.`;
  }
}

export function buildExtracurricularGradeId(
  studentId: string,
  extracurricular: string,
  academicYear: string,
  semester: SemesterType
): string {
  return `${studentId}_${extracurricular.trim()}_${academicYear.trim()}_${semester}`;
}

export function upsertExtracurricularGrades(
  existing: ExtracurricularGradeRecord[],
  incoming: Array<{
    studentId: string;
    classId: string;
    extracurricular: string;
    coachName?: string;
    academicYear: string;
    semester: SemesterType;
    score: number | null;
    predicate: ExtracurricularPredicate;
    description: string;
    recordedBy: string;
  }>
): ExtracurricularGradeRecord[] {
  const map = new Map<string, ExtracurricularGradeRecord>();
  for (const rec of existing) {
    const key = buildExtracurricularGradeId(rec.studentId, rec.extracurricular, rec.academicYear, rec.semester);
    map.set(key, rec);
  }
  const now = new Date().toISOString();
  for (const item of incoming) {
    const cleanEkskul = item.extracurricular.trim();
    const cleanYear = item.academicYear.trim();
    if (!item.studentId || !cleanEkskul || !cleanYear) continue;
    const id = buildExtracurricularGradeId(item.studentId, cleanEkskul, cleanYear, item.semester);
    const prev = map.get(id);
    map.set(id, {
      id,
      studentId: item.studentId,
      classId: item.classId,
      extracurricular: cleanEkskul,
      coachName: item.coachName?.trim() || undefined,
      academicYear: cleanYear,
      semester: item.semester,
      score: clampScore(item.score),
      predicate: item.predicate,
      description: item.description.trim(),
      recordedBy: item.recordedBy,
      version: (prev?.version ?? 0) + 1,
      updatedAt: now,
    });
  }
  return Array.from(map.values());
}

export function deleteExtracurricularGrade(
  existing: ExtracurricularGradeRecord[],
  gradeId: string
): ExtracurricularGradeRecord[] {
  return existing.filter((item) => item.id !== gradeId);
}

export function clearExtracurricularGradesForScope(
  existing: ExtracurricularGradeRecord[],
  scope: {
    extracurricular: string;
    academicYear: string;
    semester: SemesterType;
  }
): ExtracurricularGradeRecord[] {
  const cleanEkskul = scope.extracurricular.trim();
  const cleanYear = scope.academicYear.trim();
  return existing.filter(
    (item) =>
      !(
        item.extracurricular === cleanEkskul &&
        item.academicYear === cleanYear &&
        item.semester === scope.semester
      )
  );
}

export function filterExtracurricularGrades(
  records: ExtracurricularGradeRecord[],
  students: Array<Pick<Student, 'id' | 'fullName' | 'classId'>>,
  classes: SchoolClass[],
  filters: {
    extracurricular?: string;
    classId?: string;
    academicYear?: string;
    semester?: string;
    predicate?: string;
    query?: string;
  }
): ExtracurricularGradeRecord[] {
  const ekskul = (filters.extracurricular ?? 'ALL').trim();
  const classId = (filters.classId ?? 'ALL').trim();
  const academicYear = (filters.academicYear ?? 'ALL').trim();
  const semester = (filters.semester ?? 'ALL').trim();
  const predicate = (filters.predicate ?? 'ALL').trim();
  const q = (filters.query ?? '').trim().toLowerCase();

  const studentMap = new Map(students.map((s) => [s.id, s]));
  const sortedClasses = sortClassesByLevelAndName(classes);
  const classRank = new Map(sortedClasses.map((c, idx) => [c.id, idx]));

  return records
    .filter((rec) => {
      if (ekskul !== 'ALL' && ekskul !== '' && rec.extracurricular !== ekskul) return false;
      if (classId !== 'ALL' && classId !== '' && rec.classId !== classId) return false;
      if (academicYear !== 'ALL' && academicYear !== '' && rec.academicYear !== academicYear) return false;
      if (semester !== 'ALL' && semester !== '' && rec.semester !== semester) return false;
      if (predicate !== 'ALL' && predicate !== '' && rec.predicate !== predicate) return false;
      if (!q) return true;
      const studentName = (studentMap.get(rec.studentId)?.fullName ?? '').toLowerCase();
      return (
        studentName.includes(q) ||
        rec.extracurricular.toLowerCase().includes(q) ||
        rec.description.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      const rankA = classRank.get(a.classId) ?? Number.MAX_SAFE_INTEGER;
      const rankB = classRank.get(b.classId) ?? Number.MAX_SAFE_INTEGER;
      if (rankA !== rankB) return rankA - rankB;
      const nameA = studentMap.get(a.studentId)?.fullName ?? a.studentId;
      const nameB = studentMap.get(b.studentId)?.fullName ?? b.studentId;
      return nameA.localeCompare(nameB, 'id');
    });
}

export interface ExtracurricularGradeStats {
  total: number;
  sangatBaik: number;
  baik: number;
  cukup: number;
  kurang: number;
  averageScore: number | null;
}

export function computeExtracurricularGradeStats(
  records: Array<Pick<ExtracurricularGradeRecord, 'predicate' | 'score'>>
): ExtracurricularGradeStats {
  let sangatBaik = 0;
  let baik = 0;
  let cukup = 0;
  let kurang = 0;
  let scoreSum = 0;
  let scoreCount = 0;

  for (const r of records) {
    if (r.predicate === 'Sangat Baik') sangatBaik++;
    else if (r.predicate === 'Baik') baik++;
    else if (r.predicate === 'Cukup') cukup++;
    else if (r.predicate === 'Kurang') kurang++;

    if (typeof r.score === 'number' && !Number.isNaN(r.score)) {
      scoreSum += r.score;
      scoreCount++;
    }
  }

  return {
    total: records.length,
    sangatBaik,
    baik,
    cukup,
    kurang,
    averageScore: scoreCount > 0 ? Math.round((scoreSum / scoreCount) * 10) / 10 : null,
  };
}



