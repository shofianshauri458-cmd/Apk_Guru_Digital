import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Award,
  CheckSquare,
  FileSpreadsheet,
  FileText,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  Trophy,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  ExtracurricularAssignment,
  ExtracurricularGradeRecord,
  ExtracurricularName,
  ExtracurricularPredicate,
  SchoolClass,
  SchoolIdentity,
  SemesterType,
  Student,
  Teacher,
  UserAccount,
} from '../types';
import {
  EXTRACURRICULAR_OPTIONS,
  EXTRACURRICULAR_PREDICATES,
  buildDefaultExtracurricularDescription,
  buildExtracurricularGradeId,
  computeExtracurricularGradeStats,
  computeExtracurricularPredicateFromScore,
  filterExtracurricularAssignments,
  resolveExtracurricularCoachName,
  sortClassesByLevelAndName,
  sortStudentsByClassOrder,
  validateScoreInput,
} from '../utils/calculations';
import { exportOfficialPdf, exportToExcel } from '../utils/documents';

interface ExtracurricularViewProps {
  assignments: ExtracurricularAssignment[];
  extracurricularGrades: ExtracurricularGradeRecord[];
  teachers: Teacher[];
  students: Student[];
  classes: SchoolClass[];
  school: SchoolIdentity;
  currentUser: UserAccount;
  canManageCoaches: boolean;
  canGrade: boolean;
  onAssignCoach: (params: {
    extracurricular: ExtracurricularName | string;
    teacherId: string;
    coachName?: string;
    academicYear: string;
    semester: SemesterType;
    scheduleNote?: string;
  }) => void;
  onDeactivateCoach: (assignmentId: string) => void;
  onDeleteCoach: (assignmentId: string) => void;
  onClearAll: () => void;
  onSaveGrades: (
    records: Array<{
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
  ) => void;
  onDeleteGrade: (gradeId: string) => void;
  onClearGradesForScope: (scope: {
    extracurricular: string;
    academicYear: string;
    semester: SemesterType;
  }) => void;
}

interface EkskulGradeDraft {
  studentId: string;
  score: string;
  predicate: ExtracurricularPredicate;
  description: string;
}

const MANUAL_COACH_VALUE = '__MANUAL__';

function predicateToneClass(predicate: ExtracurricularPredicate): string {
  switch (predicate) {
    case 'Sangat Baik':
      return 'text-emerald-700 dark:text-emerald-300 border-emerald-500/40 bg-emerald-500/10';
    case 'Baik':
      return 'text-blue-700 dark:text-blue-300 border-blue-500/40 bg-blue-500/10';
    case 'Cukup':
      return 'text-amber-700 dark:text-amber-300 border-amber-500/40 bg-amber-500/10';
    case 'Kurang':
      return 'text-rose-700 dark:text-rose-300 border-rose-500/40 bg-rose-500/10';
  }
}

export const ExtracurricularView: React.FC<ExtracurricularViewProps> = ({
  assignments,
  extracurricularGrades,
  teachers,
  students,
  classes,
  school,
  currentUser,
  canManageCoaches,
  canGrade,
  onAssignCoach,
  onDeactivateCoach,
  onDeleteCoach,
  onClearAll,
  onSaveGrades,
  onDeleteGrade,
  onClearGradesForScope,
}) => {
  const [activeTab, setActiveTab] = useState<'coaches' | 'grading'>(
    canManageCoaches ? 'coaches' : 'grading'
  );

  const activeTeachers = useMemo(() => teachers.filter((t) => t.isActive), [teachers]);
  const sortedClasses = useMemo(() => sortClassesByLevelAndName(classes), [classes]);
  const activeStudents = useMemo(
    () => sortStudentsByClassOrder(students.filter((s) => s.status === 'Aktif'), classes),
    [students, classes]
  );

  // Coach assignment state
  const [selectedEkskul, setSelectedEkskul] = useState<string>(EXTRACURRICULAR_OPTIONS[0]);
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(
    activeTeachers[0]?.id ?? MANUAL_COACH_VALUE
  );
  const [manualCoachName, setManualCoachName] = useState('');
  const [academicYear, setAcademicYear] = useState(school.activeYear);
  const [semester, setSemester] = useState<SemesterType>(school.activeSemester);
  const [scheduleNote, setScheduleNote] = useState('');
  const [formError, setFormError] = useState('');

  // Coach filters
  const [filterEkskul, setFilterEkskul] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'ACTIVE' | 'ARCHIVE'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  // Extracurricular grading state
  const [gradeEkskul, setGradeEkskul] = useState<string>(EXTRACURRICULAR_OPTIONS[0]);
  const [gradeClassFilter, setGradeClassFilter] = useState<string>('ALL');
  const [gradeYear, setGradeYear] = useState(school.activeYear);
  const [gradeSemester, setGradeSemester] = useState<SemesterType>(school.activeSemester);
  const [gradeSearch, setGradeSearch] = useState('');
  const [gradeDrafts, setGradeDrafts] = useState<Record<string, EkskulGradeDraft>>({});
  const [enrolledIds, setEnrolledIds] = useState<string[]>([]);
  const [gradeError, setGradeError] = useState('');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [modalClassFilter, setModalClassFilter] = useState<string>('ALL');
  const [modalSearch, setModalSearch] = useState('');
  const [modalSelection, setModalSelection] = useState<Set<string>>(new Set());
  const [confirmClearGradesOpen, setConfirmClearGradesOpen] = useState(false);

  useEffect(() => {
    if (selectedTeacherId === MANUAL_COACH_VALUE) return;
    if (activeTeachers.length === 0) {
      setSelectedTeacherId(MANUAL_COACH_VALUE);
      return;
    }
    if (!activeTeachers.some((t) => t.id === selectedTeacherId)) {
      setSelectedTeacherId(activeTeachers[0].id);
    }
  }, [activeTeachers, selectedTeacherId]);

  const activeByEkskul = useMemo(() => {
    const map = new Map<string, ExtracurricularAssignment>();
    for (const item of assignments) {
      if (item.isActive && !map.has(item.extracurricular)) {
        map.set(item.extracurricular, item);
      }
    }
    return map;
  }, [assignments]);

  const filledCount = useMemo(
    () => EXTRACURRICULAR_OPTIONS.filter((opt) => activeByEkskul.has(opt)).length,
    [activeByEkskul]
  );

  const filteredAssignments = useMemo(
    () =>
      filterExtracurricularAssignments(assignments, teachers, {
        extracurricular: filterEkskul,
        status: filterStatus,
        query: searchQuery,
      }),
    [assignments, teachers, filterEkskul, filterStatus, searchQuery]
  );

  const getClassName = (classId: string) => classes.find((c) => c.id === classId)?.name ?? '-';

  // Count saved grades per extracurricular in current grading year & semester
  const gradeCountByEkskul = useMemo(() => {
    const counts = new Map<string, number>();
    for (const g of extracurricularGrades) {
      if (g.academicYear === gradeYear && g.semester === gradeSemester) {
        counts.set(g.extracurricular, (counts.get(g.extracurricular) ?? 0) + 1);
      }
    }
    return counts;
  }, [extracurricularGrades, gradeYear, gradeSemester]);

  const scopedSavedGrades = useMemo(
    () =>
      extracurricularGrades.filter(
        (g) =>
          g.extracurricular === gradeEkskul &&
          g.academicYear === gradeYear &&
          g.semester === gradeSemester
      ),
    [extracurricularGrades, gradeEkskul, gradeYear, gradeSemester]
  );

  // Sync grading drafts & enrolled student list when scope or saved records change
  useEffect(() => {
    const nextDrafts: Record<string, EkskulGradeDraft> = {};
    const ids: string[] = [];
    for (const rec of scopedSavedGrades) {
      ids.push(rec.studentId);
      nextDrafts[rec.studentId] = {
        studentId: rec.studentId,
        score: rec.score !== null && rec.score !== undefined ? String(rec.score) : '',
        predicate: rec.predicate,
        description: rec.description ?? '',
      };
    }
    setEnrolledIds(ids);
    setGradeDrafts(nextDrafts);
    setGradeError('');
  }, [scopedSavedGrades]);

  const activeCoachForGradeEkskul = useMemo(() => {
    const matched =
      assignments.find(
        (a) =>
          a.isActive &&
          a.extracurricular === gradeEkskul &&
          a.academicYear === gradeYear &&
          a.semester === gradeSemester
      ) ?? activeByEkskul.get(gradeEkskul);
    return matched ? resolveExtracurricularCoachName(matched, teachers) : 'Belum ditetapkan';
  }, [assignments, activeByEkskul, gradeEkskul, gradeYear, gradeSemester, teachers]);

  const enrolledStudentsOrdered = useMemo(() => {
    const idSet = new Set(enrolledIds);
    const studentMap = new Map(students.map((s) => [s.id, s]));
    const list = Array.from(idSet)
      .map((id) => studentMap.get(id))
      .filter((s): s is Student => Boolean(s));
    return sortStudentsByClassOrder(list, classes);
  }, [enrolledIds, students, classes]);

  const visibleGradeRows = useMemo(() => {
    const q = gradeSearch.trim().toLowerCase();
    return enrolledStudentsOrdered
      .filter((st) => {
        if (gradeClassFilter !== 'ALL' && st.classId !== gradeClassFilter) return false;
        if (!q) return true;
        const draft = gradeDrafts[st.id];
        return (
          st.fullName.toLowerCase().includes(q) ||
          getClassName(st.classId).toLowerCase().includes(q) ||
          (draft?.description ?? '').toLowerCase().includes(q)
        );
      })
      .map((st) => {
        const draft = gradeDrafts[st.id] ?? {
          studentId: st.id,
          score: '',
          predicate: 'Baik' as ExtracurricularPredicate,
          description: '',
        };
        const parsedScore = validateScoreInput(draft.score);
        return {
          student: st,
          draft,
          parsedScore: parsedScore.valid ? parsedScore.parsed : null,
          savedRecord: scopedSavedGrades.find((g) => g.studentId === st.id),
        };
      });
  }, [enrolledStudentsOrdered, gradeClassFilter, gradeSearch, gradeDrafts, scopedSavedGrades, classes]);

  const liveGradeStats = useMemo(
    () =>
      computeExtracurricularGradeStats(
        visibleGradeRows.map((row) => ({
          predicate: row.draft.predicate,
          score: row.parsedScore,
        }))
      ),
    [visibleGradeRows]
  );

  // Modal available students
  const modalCandidates = useMemo(() => {
    const enrolledSet = new Set(enrolledIds);
    const q = modalSearch.trim().toLowerCase();
    return activeStudents.filter((s) => {
      if (enrolledSet.has(s.id)) return false;
      if (modalClassFilter !== 'ALL' && s.classId !== modalClassFilter) return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        getClassName(s.classId).toLowerCase().includes(q) ||
        s.nis.toLowerCase().includes(q)
      );
    });
  }, [activeStudents, enrolledIds, modalClassFilter, modalSearch, classes]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const isManual = selectedTeacherId === MANUAL_COACH_VALUE;
    const chosenTeacher = isManual
      ? undefined
      : activeTeachers.find((t) => t.id === selectedTeacherId);
    const coachName = isManual ? manualCoachName.trim() : chosenTeacher?.fullName ?? '';

    if (!selectedEkskul.trim()) {
      setFormError('Silakan pilih nama ekstrakurikuler terlebih dahulu.');
      return;
    }
    if ((!chosenTeacher && !isManual) || !coachName) {
      setFormError('Silakan pilih guru pembina atau isi nama pembina/pelatih.');
      return;
    }

    setFormError('');
    onAssignCoach({
      extracurricular: selectedEkskul,
      teacherId: chosenTeacher?.id ?? '',
      coachName,
      academicYear: academicYear.trim() || school.activeYear,
      semester,
      scheduleNote: scheduleNote.trim(),
    });
    setScheduleNote('');
    if (isManual) setManualCoachName('');
  };

  const handleExportCoachesPdf = () => {
    const rows = filteredAssignments.map((item, idx) => [
      idx + 1,
      item.extracurricular,
      resolveExtracurricularCoachName(item, teachers),
      `${item.academicYear} (${item.semester})`,
      item.scheduleNote || '-',
      item.isActive ? 'Aktif' : 'Arsip',
    ]);
    void exportOfficialPdf({
      school,
      title: 'DAFTAR PEMBINA EKSTRAKURIKULER',
      subtitle: `Tahun Pelajaran ${school.activeYear} · Semester ${school.activeSemester}`,
      headers: ['No', 'Ekstrakurikuler', 'Pembina / Pelatih', 'Periode', 'Jadwal / Keterangan', 'Status'],
      rows,
      fileName: `Pembina_Ekstrakurikuler_${school.activeYear.replace(/\//g, '-')}.pdf`,
      signature: school.reportSignature,
    });
  };

  const handleExportCoachesExcel = () => {
    const rows = filteredAssignments.map((item, idx) => ({
      No: idx + 1,
      Ekstrakurikuler: item.extracurricular,
      'Pembina / Pelatih': resolveExtracurricularCoachName(item, teachers),
      'Tahun Pelajaran': item.academicYear,
      Semester: item.semester,
      'Jadwal / Keterangan': item.scheduleNote || '-',
      Status: item.isActive ? 'Aktif' : 'Arsip',
      'Tanggal Ditetapkan': new Date(item.assignedAt).toLocaleDateString('id-ID'),
    }));
    void exportToExcel(
      'Pembina Ekskul',
      `Pembina_Ekstrakurikuler_${school.activeYear.replace(/\//g, '-')}.xlsx`,
      rows
    );
  };

  const handleOpenAddParticipants = () => {
    setModalClassFilter(gradeClassFilter);
    setModalSearch('');
    setModalSelection(new Set());
    setAddModalOpen(true);
  };

  const handleToggleModalStudent = (studentId: string) => {
    setModalSelection((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  };

  const handleSelectAllModalCandidates = () => {
    setModalSelection((prev) => {
      const next = new Set(prev);
      const allSelected =
        modalCandidates.length > 0 && modalCandidates.every((s) => next.has(s.id));
      if (allSelected) {
        for (const s of modalCandidates) next.delete(s.id);
      } else {
        for (const s of modalCandidates) next.add(s.id);
      }
      return next;
    });
  };

  const handleConfirmAddParticipants = () => {
    if (modalSelection.size === 0) {
      setAddModalOpen(false);
      return;
    }
    const addedIds = Array.from(modalSelection);
    setEnrolledIds((prev) => Array.from(new Set([...prev, ...addedIds])));
    setGradeDrafts((prev) => {
      const next = { ...prev };
      for (const sid of addedIds) {
        if (!next[sid]) {
          next[sid] = {
            studentId: sid,
            score: '',
            predicate: 'Baik',
            description: buildDefaultExtracurricularDescription(gradeEkskul, 'Baik'),
          };
        }
      }
      return next;
    });
    setAddModalOpen(false);
  };

  const handleScoreChange = (studentId: string, rawVal: string) => {
    const parsed = validateScoreInput(rawVal);
    setGradeDrafts((prev) => {
      const current = prev[studentId] ?? {
        studentId,
        score: '',
        predicate: 'Baik' as ExtracurricularPredicate,
        description: '',
      };
      const nextPredicate =
        rawVal.trim() !== '' && parsed.valid && parsed.parsed !== null
          ? computeExtracurricularPredicateFromScore(parsed.parsed)
          : current.predicate;
      return {
        ...prev,
        [studentId]: {
          ...current,
          score: rawVal,
          predicate: nextPredicate,
        },
      };
    });
    if (gradeError) setGradeError('');
  };

  const handlePredicateChange = (studentId: string, predicate: ExtracurricularPredicate) => {
    setGradeDrafts((prev) => {
      const current = prev[studentId] ?? {
        studentId,
        score: '',
        predicate: 'Baik' as ExtracurricularPredicate,
        description: '',
      };
      return {
        ...prev,
        [studentId]: {
          ...current,
          predicate,
        },
      };
    });
  };

  const handleDescriptionChange = (studentId: string, description: string) => {
    setGradeDrafts((prev) => {
      const current = prev[studentId] ?? {
        studentId,
        score: '',
        predicate: 'Baik' as ExtracurricularPredicate,
        description: '',
      };
      return {
        ...prev,
        [studentId]: {
          ...current,
          description,
        },
      };
    });
  };

  const handleFillAutoDescriptions = () => {
    setGradeDrafts((prev) => {
      const next = { ...prev };
      for (const row of visibleGradeRows) {
        const current = next[row.student.id] ?? row.draft;
        next[row.student.id] = {
          ...current,
          description: buildDefaultExtracurricularDescription(gradeEkskul, current.predicate),
        };
      }
      return next;
    });
  };

  const handleRemoveParticipant = (studentId: string) => {
    const savedId = buildExtracurricularGradeId(studentId, gradeEkskul, gradeYear, gradeSemester);
    const hasSaved = scopedSavedGrades.some((g) => g.id === savedId);
    setEnrolledIds((prev) => prev.filter((id) => id !== studentId));
    setGradeDrafts((prev) => {
      const next = { ...prev };
      delete next[studentId];
      return next;
    });
    if (hasSaved) {
      onDeleteGrade(savedId);
    }
  };

  const handleSaveGradesAll = () => {
    if (!gradeEkskul.trim()) {
      setGradeError('Silakan pilih bidang ekstrakurikuler terlebih dahulu.');
      return;
    }
    if (enrolledStudentsOrdered.length === 0) {
      setGradeError('Belum ada peserta ekstrakurikuler yang ditambahkan untuk dinilai.');
      return;
    }

    const payload: Array<{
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
    }> = [];

    for (const st of enrolledStudentsOrdered) {
      const d = gradeDrafts[st.id] ?? {
        studentId: st.id,
        score: '',
        predicate: 'Baik' as ExtracurricularPredicate,
        description: '',
      };
      const check = validateScoreInput(d.score);
      if (!check.valid) {
        setGradeError(`Nilai untuk ${st.fullName} tidak valid: ${check.error}`);
        return;
      }
      payload.push({
        studentId: st.id,
        classId: st.classId,
        extracurricular: gradeEkskul,
        coachName:
          activeCoachForGradeEkskul !== 'Belum ditetapkan' ? activeCoachForGradeEkskul : undefined,
        academicYear: gradeYear.trim() || school.activeYear,
        semester: gradeSemester,
        score: check.parsed,
        predicate: d.predicate,
        description:
          d.description.trim() ||
          buildDefaultExtracurricularDescription(gradeEkskul, d.predicate),
        recordedBy: currentUser.fullName,
      });
    }

    setGradeError('');
    onSaveGrades(payload);
  };

  const handleExportGradesPdf = () => {
    const rows = visibleGradeRows.map((row, idx) => [
      idx + 1,
      row.student.fullName,
      getClassName(row.student.classId),
      row.parsedScore !== null ? row.parsedScore : '-',
      row.draft.predicate,
      row.draft.description.trim() || '-',
    ]);
    void exportOfficialPdf({
      school,
      title: `DAFTAR PENILAIAN EKSTRAKURIKULER — ${gradeEkskul.toUpperCase()}`,
      subtitle: `Tahun Pelajaran ${gradeYear} · Semester ${gradeSemester} · Pembina: ${activeCoachForGradeEkskul}`,
      headers: ['No', 'Nama Siswa', 'Kelas', 'Nilai', 'Predikat', 'Deskripsi Capaian'],
      rows,
      fileName: `Nilai_Ekskul_${gradeEkskul.replace(/\s+/g, '_')}_${gradeYear.replace(/\//g, '-')}.pdf`,
      preparedBy:
        activeCoachForGradeEkskul !== 'Belum ditetapkan'
          ? activeCoachForGradeEkskul
          : currentUser.fullName,
      signature: school.reportSignature,
    });
  };

  const handleExportGradesExcel = () => {
    const rows = visibleGradeRows.map((row, idx) => ({
      No: idx + 1,
      'Nama Siswa': row.student.fullName,
      Kelas: getClassName(row.student.classId),
      Ekstrakurikuler: gradeEkskul,
      Pembina: activeCoachForGradeEkskul,
      'Tahun Pelajaran': gradeYear,
      Semester: gradeSemester,
      Nilai: row.parsedScore !== null ? row.parsedScore : '',
      Predikat: row.draft.predicate,
      'Deskripsi Capaian': row.draft.description.trim() || '-',
    }));
    void exportToExcel(
      'Penilaian Ekskul',
      `Nilai_Ekskul_${gradeEkskul.replace(/\s+/g, '_')}_${gradeYear.replace(/\//g, '-')}.xlsx`,
      rows
    );
  };

  const totalPeriodSavedCount = useMemo(
    () =>
      extracurricularGrades.filter(
        (g) => g.academicYear === gradeYear && g.semester === gradeSemester
      ).length,
    [extracurricularGrades, gradeYear, gradeSemester]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <Trophy className="w-6 h-6 text-amber-500 shrink-0" />
            <span>Pembina &amp; Penilaian Ekstrakurikuler</span>
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Kelola penetapan pembina dan penilaian siswa untuk 15 bidang ekstrakurikuler sekolah.
          </p>
        </div>

        {/* Mode Tabs */}
        <div
          role="tablist"
          aria-label="Submenu Pembina Ekstrakurikuler"
          className="inline-flex p-1 rounded-2xl glass-surface self-start gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'coaches'}
            onClick={() => setActiveTab('coaches')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'coaches'
                ? 'btn-theme-primary shadow-sm'
                : 'text-slate-700 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-800/60'
            }`}
          >
            <UserCheck className="w-4 h-4" />
            <span>Penetapan Pembina</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'grading'}
            onClick={() => {
              setGradeEkskul(selectedEkskul);
              setActiveTab('grading');
            }}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'grading'
                ? 'btn-theme-primary shadow-sm'
                : 'text-slate-700 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-800/60'
            }`}
          >
            <Award className="w-4 h-4" />
            <span>Penilaian Ekskul</span>
            {totalPeriodSavedCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-white/20 text-[10px] font-mono tabular-nums">
                {totalPeriodSavedCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {activeTab === 'coaches' ? (
        <>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {filteredAssignments.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleExportCoachesPdf}
                  className="px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-red-500" />
                  <span>Export PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportCoachesExcel}
                  className="px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                  <span>Export Excel</span>
                </button>
              </>
            )}
            {canManageCoaches && assignments.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                className="px-4 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Kosongkan Pembina</span>
              </button>
            )}
          </div>

          {canManageCoaches && (
            <form onSubmit={handleSubmit} className="glass-surface rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Tetapkan Pembina Ekstrakurikuler
                </h2>
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Terisi Aktif:{' '}
                  <span className="font-mono text-blue-600 dark:text-blue-400">
                    {filledCount}/{EXTRACURRICULAR_OPTIONS.length}
                  </span>{' '}
                  bidang
                </span>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
                >
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <div>
                  <label htmlFor="ekskul-select" className="block text-xs font-semibold mb-1">
                    Pilih Ekstrakurikuler *
                  </label>
                  <select
                    id="ekskul-select"
                    value={selectedEkskul}
                    onChange={(e) => {
                      setSelectedEkskul(e.target.value);
                      if (formError) setFormError('');
                    }}
                    className="w-full px-3 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                  >
                    {EXTRACURRICULAR_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="ekskul-teacher" className="block text-xs font-semibold mb-1">
                    Pilih Guru / Pembina *
                  </label>
                  <select
                    id="ekskul-teacher"
                    value={selectedTeacherId}
                    onChange={(e) => {
                      setSelectedTeacherId(e.target.value);
                      if (formError) setFormError('');
                    }}
                    className="w-full px-3 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                  >
                    {activeTeachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName}
                      </option>
                    ))}
                    <option value={MANUAL_COACH_VALUE}>+ Input Nama Pembina Manual</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="ekskul-year" className="block text-xs font-semibold mb-1">
                    Tahun Pelajaran
                  </label>
                  <input
                    id="ekskul-year"
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
                  />
                </div>

                <div>
                  <label htmlFor="ekskul-sem" className="block text-xs font-semibold mb-1">
                    Semester
                  </label>
                  <select
                    id="ekskul-sem"
                    value={semester}
                    onChange={(e) => setSemester(e.target.value as SemesterType)}
                    className="w-full px-3 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                  >
                    <option value="Ganjil">Ganjil</option>
                    <option value="Genap">Genap</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="ekskul-schedule" className="block text-xs font-semibold mb-1">
                    Jadwal / Keterangan
                  </label>
                  <input
                    id="ekskul-schedule"
                    value={scheduleNote}
                    onChange={(e) => setScheduleNote(e.target.value)}
                    placeholder="Contoh: Sabtu, 15.00 WIB"
                    className="w-full px-3 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                  />
                </div>
              </div>

              {selectedTeacherId === MANUAL_COACH_VALUE && (
                <div className="max-w-md">
                  <label htmlFor="ekskul-coach-manual" className="block text-xs font-semibold mb-1">
                    Nama Pembina / Pelatih Eksternal *
                  </label>
                  <input
                    id="ekskul-coach-manual"
                    value={manualCoachName}
                    onChange={(e) => {
                      setManualCoachName(e.target.value);
                      if (formError) setFormError('');
                    }}
                    placeholder="Masukkan nama lengkap pembina atau pelatih..."
                    className="w-full px-3 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                  />
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Menyimpan pembina baru pada ekstrakurikuler dan periode yang sama akan mengarsipkan pembina sebelumnya secara otomatis.
                </p>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer shrink-0"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>Simpan Pembina Ekskul</span>
                </button>
              </div>
            </form>
          )}

          {/* Ringkasan 15 Bidang Ekstrakurikuler */}
          <div className="glass-surface rounded-2xl p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Daftar 15 Bidang Ekstrakurikuler
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {canManageCoaches
                  ? 'Klik salah satu bidang untuk memilih di formulir.'
                  : 'Status pembina aktif saat ini.'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {EXTRACURRICULAR_OPTIONS.map((ekskul) => {
                const activeItem = activeByEkskul.get(ekskul);
                const coach = activeItem
                  ? resolveExtracurricularCoachName(activeItem, teachers)
                  : 'Belum ditetapkan';
                const isSelected = canManageCoaches && selectedEkskul === ekskul;

                return (
                  <button
                    key={ekskul}
                    type="button"
                    disabled={!canManageCoaches}
                    onClick={() => {
                      if (!canManageCoaches) return;
                      setSelectedEkskul(ekskul);
                    }}
                    className={`text-left px-3.5 py-2.5 rounded-xl border transition-colors ${
                      isSelected
                        ? 'bg-blue-600/12 border-blue-500/60 dark:bg-blue-500/20'
                        : 'bg-white/60 dark:bg-slate-900/45 border-slate-200/80 dark:border-slate-700/60 hover:bg-white/90 dark:hover:bg-slate-800/60'
                    } ${canManageCoaches ? 'cursor-pointer' : 'cursor-default'}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {ekskul}
                      </span>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          activeItem ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                        }`}
                      >
                        {activeItem ? 'Aktif' : 'Kosong'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 truncate mt-0.5">
                      {coach}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Filter & Riwayat Pembina */}
          <div className="glass-surface rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200/70 dark:border-slate-700/60 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Riwayat &amp; Status Pembina Ekstrakurikuler
              </h2>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    aria-label="Cari pembina ekstrakurikuler"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari pembina atau ekskul..."
                    className="w-full sm:w-52 pl-9 pr-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs"
                  />
                </div>

                <select
                  id="ekskul-filter-select"
                  aria-label="Filter berdasarkan ekstrakurikuler"
                  value={filterEkskul}
                  onChange={(e) => setFilterEkskul(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs font-medium"
                >
                  <option value="ALL">Semua Ekstrakurikuler (15)</option>
                  {EXTRACURRICULAR_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>

                <select
                  id="ekskul-status-filter"
                  aria-label="Filter status pembina"
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value as 'ALL' | 'ACTIVE' | 'ARCHIVE')}
                  className="px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs font-medium"
                >
                  <option value="ALL">Semua Status</option>
                  <option value="ACTIVE">Aktif</option>
                  <option value="ARCHIVE">Arsip</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200/70 dark:border-slate-700/60 text-xs text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-semibold">No</th>
                    <th className="px-5 py-3 font-semibold">Ekstrakurikuler</th>
                    <th className="px-5 py-3 font-semibold">Pembina / Pelatih</th>
                    <th className="px-5 py-3 font-semibold">Periode</th>
                    <th className="px-5 py-3 font-semibold">Jadwal / Keterangan</th>
                    <th className="px-5 py-3 font-semibold">Status</th>
                    <th className="px-5 py-3 font-semibold">Tanggal Ditetapkan</th>
                    {canManageCoaches && <th className="px-5 py-3 font-semibold text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/50">
                  {filteredAssignments.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canManageCoaches ? 8 : 7}
                        className="px-5 py-8 text-center text-slate-500 dark:text-slate-400"
                      >
                        Belum ada data penetapan pembina ekstrakurikuler.
                      </td>
                    </tr>
                  ) : (
                    filteredAssignments.map((item, idx) => (
                      <tr key={item.id}>
                        <td className="px-5 py-3 font-mono text-xs text-slate-500 tabular-nums">{idx + 1}</td>
                        <td className="px-5 py-3 font-semibold text-slate-900 dark:text-white">
                          {item.extracurricular}
                        </td>
                        <td className="px-5 py-3">{resolveExtracurricularCoachName(item, teachers)}</td>
                        <td className="px-5 py-3 font-mono text-xs whitespace-nowrap">
                          {item.academicYear} · {item.semester}
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-300">
                          {item.scheduleNote || '-'}
                        </td>
                        <td className="px-5 py-3 text-xs font-semibold">
                          <span
                            className={
                              item.isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                            }
                          >
                            {item.isActive ? 'Aktif' : 'Arsip'}
                          </span>
                        </td>
                        <td className="px-5 py-3 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                          {new Date(item.assignedAt).toLocaleDateString('id-ID')}
                        </td>
                        {canManageCoaches && (
                          <td className="px-5 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {item.isActive && (
                                <button
                                  type="button"
                                  onClick={() => onDeactivateCoach(item.id)}
                                  title="Arsipkan penetapan"
                                  aria-label={`Arsipkan ${item.extracurricular}`}
                                  className="p-1.5 rounded-lg hover:bg-amber-500/15 text-amber-600 dark:text-amber-400 cursor-pointer"
                                >
                                  <Archive className="w-4 h-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onDeleteCoach(item.id)}
                                title="Hapus catatan"
                                aria-label={`Hapus ${item.extracurricular}`}
                                className="p-1.5 rounded-lg hover:bg-red-500/15 text-red-600 dark:text-red-400 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        /* TAB: PENILAIAN EKSKUL */
        <>
          {/* Scope & Actions Card */}
          <div className="glass-surface rounded-2xl p-5 space-y-4">
            <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
              <div className="shrink-0">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Award className="w-5 h-5 theme-accent-text shrink-0" />
                  <span>Penilaian Siswa Ekstrakurikuler</span>
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  Pembina Aktif ({gradeEkskul}):{' '}
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {activeCoachForGradeEkskul}
                  </span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canGrade && (
                  <button
                    type="button"
                    onClick={handleOpenAddParticipants}
                    className="px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:border-blue-500/50 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4 theme-accent-text" />
                    <span>Tambah Peserta Ekskul</span>
                  </button>
                )}
                {canGrade && visibleGradeRows.length > 0 && (
                  <button
                    type="button"
                    onClick={handleFillAutoDescriptions}
                    className="px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:border-amber-500/50 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    <span>Deskripsi Otomatis</span>
                  </button>
                )}
                {visibleGradeRows.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={handleExportGradesPdf}
                      className="px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileText className="w-4 h-4 text-red-500" />
                      <span>Export PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportGradesExcel}
                      className="px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                      <span>Export Excel</span>
                    </button>
                  </>
                )}
                {canGrade && scopedSavedGrades.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearGradesOpen(true)}
                    className="px-3.5 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Kosongkan Nilai</span>
                  </button>
                )}
                {canGrade && (
                  <button
                    type="button"
                    onClick={handleSaveGradesAll}
                    className="btn-theme-primary px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>Simpan Penilaian Ekskul</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label htmlFor="ekskul-grade-select" className="block text-xs font-semibold mb-1">
                  Bidang Ekstrakurikuler
                </label>
                <select
                  id="ekskul-grade-select"
                  value={gradeEkskul}
                  onChange={(e) => setGradeEkskul(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                >
                  {EXTRACURRICULAR_OPTIONS.map((opt) => {
                    const cnt = gradeCountByEkskul.get(opt) ?? 0;
                    return (
                      <option key={opt} value={opt}>
                        {cnt > 0 ? `${opt} (${cnt} dinilai)` : opt}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label htmlFor="ekskul-grade-class" className="block text-xs font-semibold mb-1">
                  Filter Kelas
                </label>
                <select
                  id="ekskul-grade-class"
                  value={gradeClassFilter}
                  onChange={(e) => setGradeClassFilter(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                >
                  <option value="ALL">Semua Kelas</option>
                  {sortedClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="ekskul-grade-year" className="block text-xs font-semibold mb-1">
                  Tahun Pelajaran
                </label>
                <input
                  id="ekskul-grade-year"
                  value={gradeYear}
                  onChange={(e) => setGradeYear(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
                />
              </div>

              <div>
                <label htmlFor="ekskul-grade-sem" className="block text-xs font-semibold mb-1">
                  Semester
                </label>
                <select
                  id="ekskul-grade-sem"
                  value={gradeSemester}
                  onChange={(e) => setGradeSemester(e.target.value as SemesterType)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                >
                  <option value="Ganjil">Ganjil</option>
                  <option value="Genap">Genap</option>
                </select>
              </div>

              <div>
                <label htmlFor="ekskul-grade-search" className="block text-xs font-semibold mb-1">
                  Cari Peserta
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="ekskul-grade-search"
                    type="search"
                    value={gradeSearch}
                    onChange={(e) => setGradeSearch(e.target.value)}
                    placeholder="Nama siswa / catatan..."
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="glass-surface rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Peserta Ekskul</p>
              <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {liveGradeStats.total}
              </p>
            </div>
            <div className="glass-surface rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Predikat Sangat Baik</p>
              <p className="font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {liveGradeStats.sangatBaik}
              </p>
            </div>
            <div className="glass-surface rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Predikat Baik</p>
              <p className="font-mono text-2xl font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                {liveGradeStats.baik}
              </p>
            </div>
            <div className="glass-surface rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {liveGradeStats.averageScore !== null ? 'Rata-rata Nilai Angka' : 'Cukup / Kurang'}
              </p>
              <p className="font-mono text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                {liveGradeStats.averageScore !== null
                  ? liveGradeStats.averageScore
                  : liveGradeStats.cukup + liveGradeStats.kurang}
              </p>
            </div>
          </div>

          {gradeError && (
            <div
              role="alert"
              className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-sm text-red-700 dark:text-red-300"
            >
              {gradeError}
            </div>
          )}

          {/* Grading Table */}
          <div className="glass-surface rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200/80 dark:border-slate-700/70 text-xs text-slate-500">
                  <tr>
                    <th className="px-4 py-3.5 font-semibold">No</th>
                    <th className="px-4 py-3.5 font-semibold">Nama Siswa</th>
                    <th className="px-3 py-3.5 font-semibold">Kelas</th>
                    <th className="px-3 py-3.5 font-semibold text-center">Nilai (0–100)</th>
                    <th className="px-3 py-3.5 font-semibold">Predikat</th>
                    <th className="px-4 py-3.5 font-semibold">Deskripsi Capaian / Catatan Pembina</th>
                    {canGrade && <th className="px-4 py-3.5 font-semibold text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/50">
                  {visibleGradeRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canGrade ? 7 : 6}
                        className="px-5 py-10 text-center space-y-3"
                      >
                        <p className="text-sm text-slate-600 dark:text-slate-300">
                          {enrolledStudentsOrdered.length === 0
                            ? `Belum ada peserta terdaftar untuk penilaian ${gradeEkskul} (${gradeYear} · ${gradeSemester}).`
                            : 'Tidak ada peserta yang cocok dengan filter kelas atau pencarian.'}
                        </p>
                        {canGrade && enrolledStudentsOrdered.length === 0 && (
                          <div className="flex justify-center">
                            <button
                              type="button"
                              onClick={handleOpenAddParticipants}
                              className="btn-theme-primary px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                            >
                              <Plus className="w-4 h-4" />
                              <span>Tambah Peserta Ekskul</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ) : (
                    visibleGradeRows.map(({ student, draft }, idx) => (
                      <tr key={student.id}>
                        <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white min-w-[180px]">
                          {student.fullName}
                        </td>
                        <td className="px-3 py-3 text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {getClassName(student.classId)}
                        </td>
                        <td className="px-3 py-2 text-center align-top">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            disabled={!canGrade}
                            aria-label={`Nilai ${student.fullName}`}
                            placeholder="0–100"
                            value={draft.score}
                            onChange={(e) => handleScoreChange(student.id, e.target.value)}
                            className="w-24 px-2.5 py-2 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-center font-mono text-xs tabular-nums"
                          />
                        </td>
                        <td className="px-3 py-2 align-top">
                          <select
                            disabled={!canGrade}
                            aria-label={`Predikat ${student.fullName}`}
                            value={draft.predicate}
                            onChange={(e) =>
                              handlePredicateChange(
                                student.id,
                                e.target.value as ExtracurricularPredicate
                              )
                            }
                            className={`px-2.5 py-2 rounded-lg border text-xs font-semibold ${predicateToneClass(
                              draft.predicate
                            )}`}
                          >
                            {EXTRACURRICULAR_PREDICATES.map((pred) => (
                              <option
                                key={pred}
                                value={pred}
                                className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              >
                                {pred}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-2 min-w-[280px] align-top">
                          <textarea
                            rows={2}
                            disabled={!canGrade}
                            aria-label={`Deskripsi ${student.fullName}`}
                            placeholder={`Catatan keaktifan & capaian ${gradeEkskul}...`}
                            value={draft.description}
                            onChange={(e) => handleDescriptionChange(student.id, e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs leading-relaxed resize-y"
                          />
                        </td>
                        {canGrade && (
                          <td className="px-4 py-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleRemoveParticipant(student.id)}
                              title="Hapus peserta dari penilaian"
                              aria-label={`Hapus penilaian ${student.fullName}`}
                              className="p-1.5 rounded-lg hover:bg-red-500/15 text-red-600 dark:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Add Participants Modal */}
      {addModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Tambah Peserta ${gradeEkskul}`}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAddModalOpen(false);
          }}
        >
          <section className="glass-surface max-w-2xl w-full max-h-[85vh] rounded-3xl p-5 sm:p-6 flex flex-col gap-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Tambah Peserta — {gradeEkskul}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Pilih siswa aktif yang mengikuti kegiatan ekstrakurikuler pada semester {gradeSemester} ({gradeYear}).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label="Tutup modal tambah peserta"
                className="p-2 rounded-xl border border-slate-300/70 dark:border-slate-700 hover:bg-white/70 dark:hover:bg-slate-800/70 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <select
                aria-label="Filter kelas peserta"
                value={modalClassFilter}
                onChange={(e) => setModalClassFilter(e.target.value)}
                className="px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs font-medium"
              >
                <option value="ALL">Semua Kelas</option>
                {sortedClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  aria-label="Cari siswa untuk ditambahkan"
                  value={modalSearch}
                  onChange={(e) => setModalSearch(e.target.value)}
                  placeholder="Cari nama atau NIS siswa..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs"
                />
              </div>
              {modalCandidates.length > 0 && (
                <button
                  type="button"
                  onClick={handleSelectAllModalCandidates}
                  className="px-3 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer hover:bg-white/70 dark:hover:bg-slate-800/70"
                >
                  <CheckSquare className="w-3.5 h-3.5 theme-accent-text" />
                  <span>
                    {modalCandidates.every((s) => modalSelection.has(s.id))
                      ? 'Batal Pilih Semua'
                      : 'Pilih Semua'}
                  </span>
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto rounded-2xl border border-slate-200/70 dark:border-slate-700/60 divide-y divide-slate-200/60 dark:divide-slate-700/50 bg-white/45 dark:bg-slate-900/40">
              {modalCandidates.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Semua siswa pada filter ini sudah masuk daftar atau belum ada data siswa aktif.
                </p>
              ) : (
                modalCandidates.map((student) => {
                  const checked = modalSelection.has(student.id);
                  return (
                    <label
                      key={student.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 cursor-pointer hover:bg-white/70 dark:hover:bg-slate-800/60"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleModalStudent(student.id)}
                          className="w-4 h-4 rounded accent-blue-600"
                        />
                        <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {student.fullName}
                        </span>
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                        {getClassName(student.classId)}
                      </span>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                {modalSelection.size} siswa dipilih
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmAddParticipants}
                  disabled={modalSelection.size === 0}
                  className="btn-theme-primary px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  Tambahkan ke Penilaian
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Confirm Clear Coaches Modal */}
      {confirmClearOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Kosongkan Semua Data Pembina Ekstrakurikuler?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Seluruh penetapan dan riwayat pembina ekstrakurikuler ({assignments.length} catatan) akan dihapus permanen.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="px-4 py-2 rounded-xl border text-sm cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClearOpen(false);
                  onClearAll();
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold cursor-pointer"
              >
                Ya, Kosongkan Semua
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Clear Extracurricular Grades Modal */}
      {confirmClearGradesOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Kosongkan Penilaian {gradeEkskul}?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Seluruh data penilaian untuk {gradeEkskul} pada {gradeYear} semester {gradeSemester} ({scopedSavedGrades.length} siswa) akan dihapus.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearGradesOpen(false)}
                className="px-4 py-2 rounded-xl border text-sm cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClearGradesOpen(false);
                  onClearGradesForScope({
                    extracurricular: gradeEkskul,
                    academicYear: gradeYear,
                    semester: gradeSemester,
                  });
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold cursor-pointer"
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
