import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Printer, Save, SlidersHorizontal, Trash2 } from 'lucide-react';
import type {
  GradeRecord,
  GradingFormula,
  SchoolClass,
  SchoolIdentity,
  Student,
  Teacher,
  UserAccount,
} from '../types';
import {
  computeFinalScoreAndPredicate,
  computeGradeStats,
  hasAnyGradeScore,
  sortClassesByLevelAndName,
  sortStudentsByClassOrder,
  validateGradingFormula,
  validateScoreInput,
} from '../utils/calculations';
import { exportOfficialPdf } from '../utils/documents';

interface GradesViewProps {
  classes: SchoolClass[];
  students: Student[];
  teachers: Teacher[];
  grades: GradeRecord[];
  school: SchoolIdentity;
  currentUser: UserAccount;
  onSaveGrades: (records: GradeRecord[]) => void;
  onUpdateFormula: (formula: GradingFormula) => void;
  onClearAllGrades?: () => void;
}

interface ScoreDraft {
  nh1: string;
  nh2: string;
  nh3: string;
  pts: string;
  pas: string;
}

export const GradesView: React.FC<GradesViewProps> = ({
  classes,
  students,
  teachers,
  grades,
  school,
  currentUser,
  onSaveGrades,
  onUpdateFormula,
  onClearAllGrades,
}) => {
  const [confirmClearGrades, setConfirmClearGrades] = useState(false);
  const allowedClasses = useMemo(() => {
    const base =
      currentUser.role === 'admin' || currentUser.permissions.allowedClassIds.length === 0
        ? classes
        : classes.filter((c) => currentUser.permissions.allowedClassIds.includes(c.id));
    return sortClassesByLevelAndName(base);
  }, [classes, currentUser]);

  const allowedSubjects = useMemo(() => {
    if (currentUser.role === 'admin' || currentUser.permissions.allowedSubjects.length === 0) {
      return school.subjects;
    }
    return school.subjects.filter((s) => currentUser.permissions.allowedSubjects.includes(s));
  }, [school.subjects, currentUser]);

  const [selectedClassId, setSelectedClassId] = useState(allowedClasses[0]?.id ?? '');
  const [selectedSubject, setSelectedSubject] = useState(allowedSubjects[0] ?? school.subjects[0] ?? '');
  const [selectedTeacherId, setSelectedTeacherId] = useState(
    currentUser.teacherId || teachers.find((t) => t.subject === (allowedSubjects[0] ?? school.subjects[0] ?? ''))?.id || teachers[0]?.id || ''
  );

  useEffect(() => {
    if (allowedClasses.length === 0) {
      if (selectedClassId !== '') setSelectedClassId('');
    } else if (selectedClassId !== 'ALL' && !allowedClasses.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(allowedClasses[0].id);
    }
  }, [allowedClasses, selectedClassId]);

  useEffect(() => {
    if (allowedSubjects.length === 0) {
      if (selectedSubject !== '') setSelectedSubject('');
    } else if (!allowedSubjects.includes(selectedSubject)) {
      setSelectedSubject(allowedSubjects[0]);
    }
  }, [allowedSubjects, selectedSubject]);

  useEffect(() => {
    if (teachers.length === 0) {
      if (selectedTeacherId !== '') setSelectedTeacherId('');
      return;
    }
    const matchingSubjectTeacher = teachers.find(
      (t) => t.subject.trim().toLowerCase() === selectedSubject.trim().toLowerCase()
    );
    if (matchingSubjectTeacher) {
      if (selectedTeacherId !== matchingSubjectTeacher.id) {
        setSelectedTeacherId(matchingSubjectTeacher.id);
      }
      return;
    }
    if (!teachers.some((t) => t.id === selectedTeacherId)) {
      setSelectedTeacherId(teachers[0].id);
    }
  }, [teachers, selectedSubject, selectedTeacherId]);

  // Admin Formula Config panel
  const [showFormula, setShowFormula] = useState(false);
  const [formulaDraft, setFormulaDraft] = useState<GradingFormula>(school.gradingFormula);
  const [formulaError, setFormulaError] = useState('');

  useEffect(() => {
    setFormulaDraft(school.gradingFormula);
  }, [school.gradingFormula]);

  const isAllClasses = selectedClassId === 'ALL' && allowedClasses.length > 0;
  const getClassName = (classId: string) => classes.find((c) => c.id === classId)?.name ?? '-';

  const classStudents = useMemo(() => {
    const active = students.filter((s) => s.status === 'Aktif');
    if (isAllClasses) {
      const allowedSet = new Set(allowedClasses.map((c) => c.id));
      return sortStudentsByClassOrder(
        active.filter((s) => allowedSet.has(s.classId)),
        allowedClasses
      );
    }
    return active.filter((s) => s.classId === selectedClassId);
  }, [students, selectedClassId, isAllClasses, allowedClasses]);

  const [drafts, setDrafts] = useState<Record<string, ScoreDraft>>({});
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    const next: Record<string, ScoreDraft> = {};
    for (const st of classStudents) {
      const rec = grades.find(
        (g) =>
          g.studentId === st.id &&
          g.subject === selectedSubject &&
          g.academicYear === school.activeYear &&
          g.semester === school.activeSemester
      );
      next[st.id] = {
        nh1: rec?.nh1 !== null && rec?.nh1 !== undefined ? String(rec.nh1) : '',
        nh2: rec?.nh2 !== null && rec?.nh2 !== undefined ? String(rec.nh2) : '',
        nh3: rec?.nh3 !== null && rec?.nh3 !== undefined ? String(rec.nh3) : '',
        pts: rec?.pts !== null && rec?.pts !== undefined ? String(rec.pts) : '',
        pas: rec?.pas !== null && rec?.pas !== undefined ? String(rec.pas) : '',
      };
    }
    setDrafts(next);
    setValidationError('');
  }, [classStudents, grades, selectedSubject, school.activeYear, school.activeSemester]);

  const liveComputedRows = useMemo(() => {
    return classStudents.map((st) => {
      const d = drafts[st.id] ?? { nh1: '', nh2: '', nh3: '', pts: '', pas: '' };
      const nh1 = validateScoreInput(d.nh1).parsed;
      const nh2 = validateScoreInput(d.nh2).parsed;
      const nh3 = validateScoreInput(d.nh3).parsed;
      const pts = validateScoreInput(d.pts).parsed;
      const pas = validateScoreInput(d.pas).parsed;
      const calc = computeFinalScoreAndPredicate(
        { nh1, nh2, nh3, pts, pas },
        school.gradingFormula
      );
      return { student: st, d, parsed: { nh1, nh2, nh3, pts, pas }, calc };
    });
  }, [classStudents, drafts, school.gradingFormula]);

  const summaryStats = useMemo(() => {
    const fakeRecords: GradeRecord[] = liveComputedRows
      .filter((row) => hasAnyGradeScore(row.parsed))
      .map((row) => ({
        id: row.student.id,
        studentId: row.student.id,
        classId: row.student.classId || selectedClassId,
        subject: selectedSubject,
        teacherId: selectedTeacherId,
        academicYear: school.activeYear,
        semester: school.activeSemester,
        ...row.parsed,
        finalScore: row.calc.finalScore,
        predicate: row.calc.predicate,
        passed: row.calc.passed,
        version: 1,
        updatedAt: '',
      }));
    return computeGradeStats(fakeRecords);
  }, [liveComputedRows, selectedClassId, selectedSubject, selectedTeacherId, school]);

  const handleScoreChange = (studentId: string, field: keyof ScoreDraft, val: string) => {
    setDrafts((prev) => ({
      ...prev,
      [studentId]: { ...(prev[studentId] ?? { nh1: '', nh2: '', nh3: '', pts: '', pas: '' }), [field]: val },
    }));
  };

  const handleSaveAll = () => {
    if (!selectedClassId || !selectedSubject) {
      setValidationError('Pilih kelas dan mata pelajaran terlebih dahulu sebelum menyimpan nilai.');
      return;
    }
    for (const st of classStudents) {
      const d = drafts[st.id];
      if (!d) continue;
      for (const field of ['nh1', 'nh2', 'nh3', 'pts', 'pas'] as const) {
        const res = validateScoreInput(d[field]);
        if (!res.valid) {
          setValidationError(`Nilai ${field.toUpperCase()} untuk ${st.fullName} tidak valid: ${res.error}`);
          return;
        }
      }
    }

    setValidationError('');
    const now = new Date().toISOString();
    const toSave: GradeRecord[] = liveComputedRows.map((row) => {
      const id = `${row.student.id}_${selectedSubject}_${school.activeYear}_${school.activeSemester}`;
      const existing = grades.find((g) => g.id === id);
      return {
        id,
        studentId: row.student.id,
        classId: row.student.classId || selectedClassId,
        subject: selectedSubject,
        teacherId: selectedTeacherId,
        academicYear: school.activeYear,
        semester: school.activeSemester,
        nh1: row.parsed.nh1,
        nh2: row.parsed.nh2,
        nh3: row.parsed.nh3,
        pts: row.parsed.pts,
        pas: row.parsed.pas,
        finalScore: row.calc.finalScore,
        predicate: row.calc.predicate,
        passed: row.calc.passed,
        version: (existing?.version ?? 0) + 1,
        updatedAt: now,
      };
    });
    onSaveGrades(toSave);
  };

  const handleFormulaSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateGradingFormula(formulaDraft);
    if (!check.valid) {
      setFormulaError(check.error || 'Rumus tidak valid.');
      return;
    }
    setFormulaError('');
    onUpdateFormula(formulaDraft);
    setShowFormula(false);
  };

  const handlePrintPdf = async () => {
    const clsName = isAllClasses ? 'SEMUA KELAS' : getClassName(selectedClassId);
    const teacherName = teachers.find((t) => t.id === selectedTeacherId)?.fullName ?? currentUser.fullName;
    const headers = isAllClasses
      ? ['No', 'Nama Siswa', 'Kelas', 'NH1', 'NH2', 'NH3', 'PTS', 'PAS', 'Akhir', 'Pred', 'Ket']
      : ['No', 'Nama Siswa', 'NH1', 'NH2', 'NH3', 'PTS', 'PAS', 'Akhir', 'Pred', 'Ket'];
    const rows = liveComputedRows.map((r, i) =>
      isAllClasses
        ? [
            i + 1,
            r.student.fullName,
            getClassName(r.student.classId),
            r.parsed.nh1 ?? '-',
            r.parsed.nh2 ?? '-',
            r.parsed.nh3 ?? '-',
            r.parsed.pts ?? '-',
            r.parsed.pas ?? '-',
            r.calc.finalScore,
            r.calc.predicate,
            r.calc.passed ? 'Tuntas' : 'Belum',
          ]
        : [
            i + 1,
            r.student.fullName,
            r.parsed.nh1 ?? '-',
            r.parsed.nh2 ?? '-',
            r.parsed.nh3 ?? '-',
            r.parsed.pts ?? '-',
            r.parsed.pas ?? '-',
            r.calc.finalScore,
            r.calc.predicate,
            r.calc.passed ? 'Tuntas' : 'Belum',
          ]
    );
    await exportOfficialPdf({
      school,
      title: isAllClasses
        ? `DAFTAR NILAI ${selectedSubject.toUpperCase()} — SEMUA KELAS`
        : `DAFTAR NILAI ${selectedSubject.toUpperCase()} — KELAS ${clsName}`,
      subtitle: `Tahun Pelajaran ${school.activeYear} · Semester ${school.activeSemester} · KKM ${school.gradingFormula.kkm}`,
      headers,
      rows,
      fileName: `Daftar_Nilai_${selectedSubject.replace(/\s+/g, '_')}_${isAllClasses ? 'Semua_Kelas' : clsName.replace(/\s+/g, '_')}.pdf`,
      preparedBy: teacherName,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Penilaian Akademik Siswa
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Rumus aktif: Harian {school.gradingFormula.dailyWeight}% + PTS {school.gradingFormula.ptsWeight}% + PAS {school.gradingFormula.pasWeight}% · KKM {school.gradingFormula.kkm}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {currentUser.role === 'admin' && (
            <button
              type="button"
              onClick={() => setShowFormula((p) => !p)}
              className="px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-800/80 border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-2"
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Atur Rumus Nilai</span>
            </button>
          )}
          <button
            type="button"
            onClick={handlePrintPdf}
            className="px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-800/80 border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-2"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak Daftar Nilai</span>
          </button>
          {onClearAllGrades && grades.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClearGrades(true)}
              className="px-3.5 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              <span>Kosongkan Nilai</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleSaveAll}
            className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center gap-2"
          >
            <Save className="w-4 h-4" />
            <span>Simpan Nilai</span>
          </button>
        </div>
      </div>

      {/* Dynamic Formula Configuration (Admin) */}
      {showFormula && currentUser.role === 'admin' && (
        <form onSubmit={handleFormulaSubmit} className="glass-surface rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Calculator className="w-5 h-5 text-blue-600" />
            <h2 className="font-display text-lg font-bold">Konfigurasi Rumus Nilai Akhir (Admin)</h2>
          </div>
          {formulaError && <p className="text-sm text-red-600">{formulaError}</p>}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label htmlFor="f-daily" className="block text-xs font-semibold mb-1">Bobot Harian (%)</label>
              <input id="f-daily" type="number" min={0} max={100} value={formulaDraft.dailyWeight} onChange={(e) => setFormulaDraft({ ...formulaDraft, dailyWeight: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border text-sm font-mono" />
            </div>
            <div>
              <label htmlFor="f-pts" className="block text-xs font-semibold mb-1">Bobot PTS (%)</label>
              <input id="f-pts" type="number" min={0} max={100} value={formulaDraft.ptsWeight} onChange={(e) => setFormulaDraft({ ...formulaDraft, ptsWeight: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border text-sm font-mono" />
            </div>
            <div>
              <label htmlFor="f-pas" className="block text-xs font-semibold mb-1">Bobot PAS/ASAS (%)</label>
              <input id="f-pas" type="number" min={0} max={100} value={formulaDraft.pasWeight} onChange={(e) => setFormulaDraft({ ...formulaDraft, pasWeight: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border text-sm font-mono" />
            </div>
            <div>
              <label htmlFor="f-kkm" className="block text-xs font-semibold mb-1">KKM Sekolah</label>
              <input id="f-kkm" type="number" min={0} max={100} value={formulaDraft.kkm} onChange={(e) => setFormulaDraft({ ...formulaDraft, kkm: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border text-sm font-mono" />
            </div>
            <div>
              <label htmlFor="f-mode" className="block text-xs font-semibold mb-1">Rata-rata Harian</label>
              <select
                id="f-mode"
                value={formulaDraft.dailyMode === 'all4' ? 'all3' : formulaDraft.dailyMode}
                onChange={(e) => setFormulaDraft({ ...formulaDraft, dailyMode: e.target.value as 'entered' | 'all3' })}
                className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border text-sm"
              >
                <option value="entered">Hanya nilai yang diisi</option>
                <option value="all3">Bagi 3 (NH1–NH3)</option>
              </select>
            </div>
            <div>
              <label htmlFor="f-a" className="block text-xs font-semibold mb-1">Batas Predikat A</label>
              <input id="f-a" type="number" value={formulaDraft.predicateA} onChange={(e) => setFormulaDraft({ ...formulaDraft, predicateA: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border text-sm font-mono" />
            </div>
            <div>
              <label htmlFor="f-b" className="block text-xs font-semibold mb-1">Batas Predikat B</label>
              <input id="f-b" type="number" value={formulaDraft.predicateB} onChange={(e) => setFormulaDraft({ ...formulaDraft, predicateB: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border text-sm font-mono" />
            </div>
            <div>
              <label htmlFor="f-c" className="block text-xs font-semibold mb-1">Batas Predikat C</label>
              <input id="f-c" type="number" value={formulaDraft.predicateC} onChange={(e) => setFormulaDraft({ ...formulaDraft, predicateC: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border text-sm font-mono" />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowFormula(false)} className="px-4 py-2 rounded-xl border text-sm">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold">Terapkan & Hitung Ulang</button>
          </div>
        </form>
      )}

      {/* Selectors */}
      <div className="glass-surface rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label htmlFor="g-class" className="block text-xs font-semibold mb-1">Kelas</label>
          <select id="g-class" value={selectedClassId} onChange={(e) => setSelectedClassId(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm">
            {allowedClasses.length === 0 ? (
              <option value="">-- Belum ada kelas --</option>
            ) : (
              <>
                {allowedClasses.length > 1 && <option value="ALL">Semua Kelas</option>}
                {allowedClasses.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </>
            )}
          </select>
        </div>
        <div>
          <label htmlFor="g-subj" className="block text-xs font-semibold mb-1">Mata Pelajaran</label>
          <select id="g-subj" value={selectedSubject} onChange={(e) => setSelectedSubject(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm">
            {allowedSubjects.length === 0 ? (
              <option value="">-- Belum ada mata pelajaran --</option>
            ) : (
              allowedSubjects.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))
            )}
          </select>
        </div>
        <div>
          <label htmlFor="g-teacher" className="block text-xs font-semibold mb-1">Guru Mata Pelajaran</label>
          <select id="g-teacher" value={selectedTeacherId} onChange={(e) => setSelectedTeacherId(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm">
            {teachers.length === 0 ? (
              <option value="">-- Belum ada guru --</option>
            ) : (
              teachers.map((t) => (
                <option key={t.id} value={t.id}>{t.fullName}</option>
              ))
            )}
          </select>
        </div>
      </div>

      {/* Live Statistics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="glass-surface rounded-xl p-4">
          <p className="text-xs text-slate-500">{isAllClasses ? 'Rata-rata Semua Kelas' : 'Rata-rata Kelas'}</p>
          <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{summaryStats.average}</p>
        </div>
        <div className="glass-surface rounded-xl p-4">
          <p className="text-xs text-slate-500">Nilai Tertinggi</p>
          <p className="font-mono text-2xl font-bold text-emerald-600 tabular-nums">{summaryStats.highest}</p>
        </div>
        <div className="glass-surface rounded-xl p-4">
          <p className="text-xs text-slate-500">Nilai Terendah</p>
          <p className="font-mono text-2xl font-bold text-amber-600 tabular-nums">{summaryStats.lowest}</p>
        </div>
        <div className="glass-surface rounded-xl p-4">
          <p className="text-xs text-slate-500">Ketuntasan (KKM {school.gradingFormula.kkm})</p>
          <p className="font-mono text-2xl font-bold text-blue-700 dark:text-blue-300 tabular-nums">{summaryStats.passRate}%</p>
        </div>
      </div>

      {validationError && (
        <div role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {validationError}
        </div>
      )}

      {/* Spreadsheet Grade Table */}
      <div className="glass-surface rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200/80 dark:border-slate-700/70 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3.5 font-semibold">Nama Siswa</th>
                {isAllClasses && <th className="px-3 py-3.5 font-semibold">Kelas</th>}
                <th className="px-2 py-3.5 font-semibold text-center">NH 1</th>
                <th className="px-2 py-3.5 font-semibold text-center">NH 2</th>
                <th className="px-2 py-3.5 font-semibold text-center">NH 3</th>
                <th className="px-2 py-3.5 font-semibold text-center">PTS</th>
                <th className="px-2 py-3.5 font-semibold text-center">PAS</th>
                <th className="px-4 py-3.5 font-semibold text-right">Nilai Akhir</th>
                <th className="px-3 py-3.5 font-semibold text-center">Predikat</th>
                <th className="px-4 py-3.5 font-semibold">Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/50">
              {liveComputedRows.length === 0 ? (
                <tr>
                  <td colSpan={isAllClasses ? 10 : 9} className="px-5 py-8 text-center text-slate-500 dark:text-slate-400">
                    Belum ada siswa aktif di kelas ini. Tambahkan siswa atau pilih kelas yang memiliki siswa aktif.
                  </td>
                </tr>
              ) : (
                liveComputedRows.map(({ student, d, calc }) => (
                  <tr key={student.id}>
                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white min-w-[180px]">
                      {student.fullName}
                    </td>
                    {isAllClasses && (
                      <td className="px-3 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {getClassName(student.classId)}
                      </td>
                    )}
                    {(['nh1', 'nh2', 'nh3', 'pts', 'pas'] as const).map((field) => (
                      <td key={field} className="px-1.5 py-2">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          aria-label={`${field.toUpperCase()} ${student.fullName}`}
                          value={d[field]}
                          onChange={(e) => handleScoreChange(student.id, field, e.target.value)}
                          className="w-16 px-2 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-center font-mono text-xs tabular-nums"
                        />
                      </td>
                    ))}
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                      {calc.finalScore}
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono font-bold text-blue-700 dark:text-blue-300">
                      {calc.predicate}
                    </td>
                    <td className="px-4 py-2.5 text-xs font-semibold">
                      <span className={calc.passed ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                        {calc.passed ? 'Tuntas' : 'Belum Tuntas'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      {confirmClearGrades && onClearAllGrades && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Kosongkan Semua Data Nilai?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Seluruh data nilai siswa yang tersimpan ({grades.length} data) dan diagram perkembangan nilai di Dashboard akan dikosongkan seketika.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmClearGrades(false)} className="px-4 py-2 rounded-xl border text-sm">
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClearGrades(false);
                  onClearAllGrades();
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold"
              >
                Ya, Kosongkan Nilai
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
