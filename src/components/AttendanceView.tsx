import React, { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, CheckCheck, History, Pencil, Printer, Save, Search, Trash2, X } from 'lucide-react';
import type {
  AttendanceCode,
  AttendanceRecord,
  SchoolClass,
  SchoolIdentity,
  Student,
  UserAccount,
} from '../types';
import { buildAttendanceId, computeAttendanceStats } from '../utils/calculations';
import { exportOfficialPdf } from '../utils/documents';

interface AttendanceViewProps {
  classes: SchoolClass[];
  students: Student[];
  attendance: AttendanceRecord[];
  school: SchoolIdentity;
  currentUser: UserAccount;
  onSaveBatch: (
    items: Array<{
      studentId: string;
      classId: string;
      date: string;
      status: AttendanceCode;
      note: string;
      recordedBy: string;
      academicYear: string;
      semester: SchoolIdentity['activeSemester'];
    }>
  ) => void;
  onUpdateRecord: (params: {
    id: string;
    date: string;
    status: AttendanceCode;
    note: string;
    recordedBy: string;
  }) => void;
  onDeleteRecords: (ids: string[]) => void;
  onDeleteByDate: (classId: string, date: string) => void;
  onClearAllAttendance?: () => void;
}

const CODES: Array<{ code: AttendanceCode; label: string; activeStyle: string; badgeStyle: string }> = [
  {
    code: 'H',
    label: 'Hadir',
    activeStyle: 'bg-emerald-600 text-white border-emerald-600',
    badgeStyle: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  },
  {
    code: 'S',
    label: 'Sakit',
    activeStyle: 'bg-amber-500 text-white border-amber-500',
    badgeStyle: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  },
  {
    code: 'I',
    label: 'Izin',
    activeStyle: 'bg-sky-600 text-white border-sky-600',
    badgeStyle: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
  },
  {
    code: 'A',
    label: 'Alpa',
    activeStyle: 'bg-red-600 text-white border-red-600',
    badgeStyle: 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30',
  },
  {
    code: 'T',
    label: 'Terlambat',
    activeStyle: 'bg-indigo-600 text-white border-indigo-600',
    badgeStyle: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
  },
];

type DeleteConfirmState =
  | { type: 'single'; record: AttendanceRecord; studentName: string }
  | { type: 'date'; classId: string; date: string; count: number }
  | { type: 'batch'; ids: string[]; label: string }
  | { type: 'all'; count: number }
  | null;

export const AttendanceView: React.FC<AttendanceViewProps> = ({
  classes,
  students,
  attendance,
  school,
  currentUser,
  onSaveBatch,
  onUpdateRecord,
  onDeleteRecords,
  onDeleteByDate,
  onClearAllAttendance,
}) => {
  const allowedClasses = useMemo(() => {
    if (currentUser.role === 'admin' || currentUser.permissions.allowedClassIds.length === 0) {
      return classes;
    }
    return classes.filter((c) => currentUser.permissions.allowedClassIds.includes(c.id));
  }, [classes, currentUser]);

  const [tab, setTab] = useState<'input' | 'history' | 'recap'>('input');
  const [selectedClassId, setSelectedClassId] = useState(allowedClasses[0]?.id ?? '');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [recapScope, setRecapScope] = useState<'daily' | 'monthly' | 'semester'>('monthly');
  const [recapMonth, setRecapMonth] = useState(() => new Date().toISOString().slice(0, 7));

  // History / Edit & Delete filters & modals
  const [historyMonth, setHistoryMonth] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [editingRecord, setEditingRecord] = useState<{
    id: string;
    studentName: string;
    date: string;
    status: AttendanceCode;
    note: string;
  } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmState>(null);

  useEffect(() => {
    if (allowedClasses.length === 0) {
      if (selectedClassId !== '') setSelectedClassId('');
    } else if (!allowedClasses.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(allowedClasses[0].id);
    }
  }, [allowedClasses, selectedClassId]);

  const classStudents = useMemo(
    () => students.filter((s) => s.classId === selectedClassId && s.status === 'Aktif'),
    [students, selectedClassId]
  );

  const studentMap = useMemo(
    () => new Map(students.map((s) => [s.id, s])),
    [students]
  );

  const [drafts, setDrafts] = useState<Record<string, { status: AttendanceCode; note: string }>>({});

  useEffect(() => {
    const next: Record<string, { status: AttendanceCode; note: string }> = {};
    for (const st of classStudents) {
      const existing = attendance.find((a) => a.id === buildAttendanceId(st.id, date));
      next[st.id] = {
        status: existing?.status ?? 'H',
        note: existing?.note ?? '',
      };
    }
    setDrafts(next);
  }, [classStudents, attendance, date]);

  const savedForSelectedDate = useMemo(
    () => attendance.filter((a) => a.classId === selectedClassId && a.date === date),
    [attendance, selectedClassId, date]
  );

  const alreadySavedCount = useMemo(
    () => classStudents.filter((st) => attendance.some((a) => a.id === buildAttendanceId(st.id, date))).length,
    [classStudents, attendance, date]
  );

  const canModify =
    currentUser.role === 'admin' ||
    (currentUser.permissions.canInputAttendance &&
      (alreadySavedCount === 0 || currentUser.permissions.canEditSavedAttendance));

  const canEditOrDeleteSaved =
    currentUser.role === 'admin' ||
    (currentUser.permissions.canInputAttendance && currentUser.permissions.canEditSavedAttendance);

  const setAllStatus = (code: AttendanceCode) => {
    if (!canModify) return;
    setDrafts((prev) => {
      const updated = { ...prev };
      for (const st of classStudents) {
        updated[st.id] = { status: code, note: prev[st.id]?.note ?? '' };
      }
      return updated;
    });
  };

  const handleSaveAll = () => {
    if (!canModify || classStudents.length === 0) return;
    const items = classStudents.map((st) => ({
      studentId: st.id,
      classId: selectedClassId,
      date,
      status: drafts[st.id]?.status ?? 'H',
      note: drafts[st.id]?.note ?? '',
      recordedBy: currentUser.fullName,
      academicYear: school.activeYear,
      semester: school.activeSemester,
    }));
    onSaveBatch(items);
  };

  const draftStats = useMemo(() => {
    const counts = { H: 0, S: 0, I: 0, A: 0, T: 0 };
    for (const st of classStudents) {
      const status = drafts[st.id]?.status ?? 'H';
      counts[status]++;
    }
    const total = classStudents.length;
    const rate = total === 0 ? 0 : Math.round(((counts.H + counts.T) / total) * 1000) / 10;
    return { ...counts, total, rate };
  }, [classStudents, drafts]);

  const filteredHistoryRecords = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return attendance
      .filter((a) => {
        if (selectedClassId && a.classId !== selectedClassId) return false;
        if (historyMonth && !a.date.startsWith(historyMonth)) return false;
        if (q) {
          const stName = (studentMap.get(a.studentId)?.fullName ?? '').toLowerCase();
          const codeMeta = CODES.find((c) => c.code === a.status);
          const statusLabel = (codeMeta?.label ?? '').toLowerCase();
          const match =
            stName.includes(q) ||
            a.note.toLowerCase().includes(q) ||
            a.date.includes(q) ||
            a.status.toLowerCase() === q ||
            statusLabel.includes(q);
          if (!match) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const dateCmp = b.date.localeCompare(a.date);
        if (dateCmp !== 0) return dateCmp;
        const nameA = studentMap.get(a.studentId)?.fullName ?? a.studentId;
        const nameB = studentMap.get(b.studentId)?.fullName ?? b.studentId;
        return nameA.localeCompare(nameB, 'id');
      });
  }, [attendance, selectedClassId, historyMonth, historySearch, studentMap]);

  const recapRecords = useMemo(() => {
    return attendance.filter((a) => {
      if (a.classId !== selectedClassId) return false;
      if (recapScope === 'daily') return a.date === date;
      if (recapScope === 'monthly') return a.date.startsWith(recapMonth);
      return a.academicYear === school.activeYear && a.semester === school.activeSemester;
    });
  }, [attendance, selectedClassId, recapScope, date, recapMonth, school]);

  const recapClassStats = useMemo(() => computeAttendanceStats(recapRecords), [recapRecords]);

  const handlePrintRecap = async () => {
    const clsName = classes.find((c) => c.id === selectedClassId)?.name ?? '';
    await exportOfficialPdf({
      school,
      title: `REKAP ABSENSI SISWA KELAS ${clsName}`,
      subtitle: `Periode ${recapScope === 'daily' ? date : recapScope === 'monthly' ? recapMonth : `Semester ${school.activeSemester} ${school.activeYear}`}`,
      headers: ['No', 'Nama Siswa', 'Hadir', 'Sakit', 'Izin', 'Alpa', 'Terlambat', '% Hadir'],
      rows: classStudents.map((st, i) => {
        const stRec = recapRecords.filter((r) => r.studentId === st.id);
        const s = computeAttendanceStats(stRec);
        return [i + 1, st.fullName, s.H, s.S, s.I, s.A, s.T, `${s.presentRate}%`];
      }),
      fileName: `Rekap_Absensi_${clsName.replace(/\s+/g, '_')}.pdf`,
      preparedBy: currentUser.fullName,
    });
  };

  const openEditModal = (rec: AttendanceRecord) => {
    if (!canEditOrDeleteSaved) return;
    const stName = studentMap.get(rec.studentId)?.fullName ?? rec.studentId;
    setEditingRecord({
      id: rec.id,
      studentName: stName,
      date: rec.date,
      status: rec.status,
      note: rec.note,
    });
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecord || !canEditOrDeleteSaved) return;
    onUpdateRecord({
      id: editingRecord.id,
      date: editingRecord.date,
      status: editingRecord.status,
      note: editingRecord.note,
      recordedBy: currentUser.fullName,
    });
    setEditingRecord(null);
  };

  const handleConfirmDelete = () => {
    if (!deleteConfirm || !canEditOrDeleteSaved) return;
    if (deleteConfirm.type === 'single') {
      onDeleteRecords([deleteConfirm.record.id]);
    } else if (deleteConfirm.type === 'date') {
      onDeleteByDate(deleteConfirm.classId, deleteConfirm.date);
    } else if (deleteConfirm.type === 'batch') {
      onDeleteRecords(deleteConfirm.ids);
    } else if (deleteConfirm.type === 'all') {
      onClearAllAttendance?.();
    }
    setDeleteConfirm(null);
  };

  const getCodeMeta = (code: AttendanceCode) =>
    CODES.find((c) => c.code === code) ?? CODES[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Absensi Siswa Per Kelas Sekali Klik
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Atur, edit, dan hapus data kehadiran H / S / I / A / T dengan pencegahan duplikasi per tanggal.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEditOrDeleteSaved && onClearAllAttendance && attendance.length > 0 && (
            <button
              type="button"
              onClick={() => setDeleteConfirm({ type: 'all', count: attendance.length })}
              className="px-3.5 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Kosongkan Absensi</span>
            </button>
          )}
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 w-fit">
            <button
              type="button"
              onClick={() => setTab('input')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'input' ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Input Absensi
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                tab === 'history' ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Riwayat & Edit/Hapus</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('recap')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'recap' ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Rekap & Statistik
            </button>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="glass-surface rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label htmlFor="att-class" className="block text-xs font-semibold mb-1">Pilih Kelas</label>
          <select
            id="att-class"
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
          >
            {allowedClasses.length === 0 ? (
              <option value="">-- Belum ada kelas --</option>
            ) : (
              allowedClasses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))
            )}
          </select>
        </div>
        {tab === 'input' ? (
          <div>
            <label htmlFor="att-date" className="block text-xs font-semibold mb-1">Tanggal Absensi</label>
            <input
              id="att-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
            />
          </div>
        ) : tab === 'history' ? (
          <div>
            <label htmlFor="att-history-month" className="block text-xs font-semibold mb-1">Filter Bulan (Opsional)</label>
            <div className="flex gap-2">
              <input
                id="att-history-month"
                type="month"
                value={historyMonth}
                onChange={(e) => setHistoryMonth(e.target.value)}
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
              />
              {historyMonth && (
                <button
                  type="button"
                  onClick={() => setHistoryMonth('')}
                  className="px-3 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold hover:bg-white/60 dark:hover:bg-slate-800/60"
                >
                  Semua
                </button>
              )}
            </div>
          </div>
        ) : (
          <div>
            <label htmlFor="att-scope" className="block text-xs font-semibold mb-1">Periode Rekap</label>
            <select
              id="att-scope"
              value={recapScope}
              onChange={(e) => setRecapScope(e.target.value as 'daily' | 'monthly' | 'semester')}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
            >
              <option value="daily">Harian ({date})</option>
              <option value="monthly">Bulanan</option>
              <option value="semester">Semester ({school.activeSemester})</option>
            </select>
          </div>
        )}
        <div className="flex items-end">
          {tab === 'input' ? (
            <div className="w-full px-4 py-2.5 rounded-xl bg-blue-600/10 text-xs flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-300">
                {alreadySavedCount > 0 ? `Tersimpan: ${alreadySavedCount} siswa (mode edit)` : 'Status: Belum direkam'}
              </span>
              <span className="font-mono font-bold text-blue-700 dark:text-blue-300 tabular-nums">
                {draftStats.rate}% Hadir
              </span>
            </div>
          ) : tab === 'history' ? (
            <div className="w-full relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Cari riwayat absensi"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Cari siswa, tanggal, catatan..."
                className="w-full pl-9 pr-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
              />
            </div>
          ) : (
            <div className="w-full flex gap-2">
              {recapScope === 'monthly' && (
                <input
                  type="month"
                  aria-label="Pilih bulan rekap"
                  value={recapMonth}
                  onChange={(e) => setRecapMonth(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
                />
              )}
              <button
                type="button"
                onClick={handlePrintRecap}
                className="px-4 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak PDF</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {tab === 'input' ? (
        <>
          {/* One-Click Bulk Action Toolbar */}
          <div className="glass-surface rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!canModify}
                onClick={() => setAllStatus('H')}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <CheckCheck className="w-4 h-4" />
                <span>HADIR SEMUA</span>
              </button>
              <button type="button" disabled={!canModify} onClick={() => setAllStatus('S')} className="px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 text-xs font-semibold">SAKIT</button>
              <button type="button" disabled={!canModify} onClick={() => setAllStatus('I')} className="px-3 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-800 dark:text-sky-300 text-xs font-semibold">IZIN</button>
              <button type="button" disabled={!canModify} onClick={() => setAllStatus('A')} className="px-3 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-800 dark:text-red-300 text-xs font-semibold">ALPA</button>
              <button type="button" disabled={!canModify} onClick={() => setAllStatus('T')} className="px-3 py-2 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-800 dark:text-indigo-300 text-xs font-semibold">TERLAMBAT</button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {savedForSelectedDate.length > 0 && canModify && (
                <button
                  type="button"
                  onClick={() =>
                    setDeleteConfirm({
                      type: 'date',
                      classId: selectedClassId,
                      date,
                      count: savedForSelectedDate.length,
                    })
                  }
                  className="px-4 py-2.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Hapus Absensi Tanggal Ini</span>
                </button>
              )}
              <button
                type="button"
                disabled={!canModify || classStudents.length === 0}
                onClick={handleSaveAll}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                <span>{alreadySavedCount > 0 ? 'Simpan Perubahan Absensi' : 'Simpan Absensi Sekali Klik'}</span>
              </button>
            </div>
          </div>

          {!canModify && alreadySavedCount > 0 && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
              Absensi tanggal ini sudah tersimpan dan akun Anda tidak memiliki izin mengedit atau menghapus absensi tersimpan.
            </div>
          )}

          {/* Student List */}
          <div className="glass-surface rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200/80 dark:border-slate-700/70 text-xs text-slate-500">
                  <tr>
                    <th className="px-4 py-3.5 font-semibold">No</th>
                    <th className="px-4 py-3.5 font-semibold">Nama Siswa</th>
                    <th className="px-4 py-3.5 font-semibold">Status Kehadiran (H/S/I/A/T)</th>
                    <th className="px-4 py-3.5 font-semibold">Catatan Keterangan</th>
                    <th className="px-4 py-3.5 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/50">
                  {classStudents.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                        Tidak ada siswa aktif di kelas ini.
                      </td>
                    </tr>
                  ) : (
                    classStudents.map((st, idx) => {
                      const current = drafts[st.id] ?? { status: 'H', note: '' };
                      const savedRecord = attendance.find((a) => a.id === buildAttendanceId(st.id, date));
                      return (
                        <tr key={st.id}>
                          <td className="px-4 py-3 font-mono text-xs tabular-nums">{idx + 1}</td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-semibold text-slate-900 dark:text-white">{st.fullName}</p>
                              {savedRecord && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                                  Tersimpan
                                </span>
                              )}
                            </div>
                            <p className="font-mono text-xs text-slate-500">{st.nis || st.id}</p>
                          </td>
                          <td className="px-4 py-3">
                            <div className="inline-flex items-center gap-1.5">
                              {CODES.map((c) => (
                                <button
                                  key={c.code}
                                  type="button"
                                  disabled={!canModify}
                                  aria-label={`Set ${st.fullName} ${c.label}`}
                                  onClick={() =>
                                    setDrafts((prev) => ({
                                      ...prev,
                                      [st.id]: { ...current, status: c.code },
                                    }))
                                  }
                                  className={`w-9 h-9 rounded-lg text-xs font-bold border transition-colors ${
                                    current.status === c.code
                                      ? c.activeStyle
                                      : 'bg-white/70 dark:bg-slate-900/60 border-slate-300/70 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white'
                                  }`}
                                >
                                  {c.code}
                                </button>
                              ))}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <input
                              type="text"
                              disabled={!canModify}
                              aria-label={`Catatan absensi ${st.fullName}`}
                              value={current.note}
                              onChange={(e) =>
                                setDrafts((prev) => ({
                                  ...prev,
                                  [st.id]: { ...current, note: e.target.value },
                                }))
                              }
                              placeholder="Keterangan opsional..."
                              className="w-full min-w-[170px] px-3 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs"
                            />
                          </td>
                          <td className="px-4 py-3 text-right">
                            {savedRecord ? (
                              <button
                                type="button"
                                disabled={!canModify}
                                aria-label={`Hapus absensi ${st.fullName}`}
                                onClick={() =>
                                  setDeleteConfirm({
                                    type: 'single',
                                    record: savedRecord,
                                    studentName: st.fullName,
                                  })
                                }
                                className="p-2 rounded-lg text-red-600 hover:bg-red-500/15 disabled:opacity-40 transition-colors"
                                title="Hapus absensi tanggal ini"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : tab === 'history' ? (
        <div className="space-y-4">
          <div className="glass-surface rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="text-sm text-slate-600 dark:text-slate-300">
              Menampilkan <span className="font-mono font-bold text-slate-900 dark:text-white">{filteredHistoryRecords.length}</span> catatan absensi tersimpan
            </div>
            {filteredHistoryRecords.length > 0 && canEditOrDeleteSaved && (
              <button
                type="button"
                onClick={() =>
                  setDeleteConfirm({
                    type: 'batch',
                    ids: filteredHistoryRecords.map((r) => r.id),
                    label: `${filteredHistoryRecords.length} catatan absensi yang sedang tampil`,
                  })
                }
                className="px-4 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-1.5 w-fit"
              >
                <Trash2 className="w-4 h-4" />
                <span>Hapus Semua Hasil Filter ({filteredHistoryRecords.length})</span>
              </button>
            )}
          </div>

          <div className="glass-surface rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200/80 dark:border-slate-700/70 text-xs text-slate-500">
                  <tr>
                    <th className="px-4 py-3.5 font-semibold">Tanggal</th>
                    <th className="px-4 py-3.5 font-semibold">Nama Siswa</th>
                    <th className="px-4 py-3.5 font-semibold">Status</th>
                    <th className="px-4 py-3.5 font-semibold">Catatan</th>
                    <th className="px-4 py-3.5 font-semibold hidden md:table-cell">Dicatat Oleh</th>
                    <th className="px-4 py-3.5 font-semibold text-right">Edit / Hapus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/50">
                  {filteredHistoryRecords.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-slate-500 dark:text-slate-400">
                        Belum ada catatan absensi tersimpan untuk filter yang dipilih.
                      </td>
                    </tr>
                  ) : (
                    filteredHistoryRecords.map((rec) => {
                      const st = studentMap.get(rec.studentId);
                      const studentName = st?.fullName ?? rec.studentId;
                      const meta = getCodeMeta(rec.status);
                      return (
                        <tr key={rec.id}>
                          <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">{rec.date}</td>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900 dark:text-white">{studentName}</p>
                            {st?.nis && <p className="font-mono text-[11px] text-slate-500">{st.nis}</p>}
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold ${meta.badgeStyle}`}>
                              <span className="font-mono font-bold">{rec.status}</span>
                              <span>· {meta.label}</span>
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                            {rec.note || <span className="text-slate-400">-</span>}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500 hidden md:table-cell">
                            {rec.recordedBy}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={!canEditOrDeleteSaved}
                                aria-label={`Edit absensi ${studentName} ${rec.date}`}
                                onClick={() => openEditModal(rec)}
                                className="px-2.5 py-1.5 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 disabled:opacity-40 text-blue-700 dark:text-blue-300 text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                disabled={!canEditOrDeleteSaved}
                                aria-label={`Hapus absensi ${studentName} ${rec.date}`}
                                onClick={() =>
                                  setDeleteConfirm({
                                    type: 'single',
                                    record: rec,
                                    studentName,
                                  })
                                }
                                className="px-2.5 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 disabled:opacity-40 text-red-700 dark:text-red-300 text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Hapus</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
            <div className="glass-surface rounded-xl p-4">
              <p className="text-xs text-slate-500">Hadir (H)</p>
              <p className="font-mono text-2xl font-bold text-emerald-600 tabular-nums">{recapClassStats.H}</p>
            </div>
            <div className="glass-surface rounded-xl p-4">
              <p className="text-xs text-slate-500">Sakit (S)</p>
              <p className="font-mono text-2xl font-bold text-amber-600 tabular-nums">{recapClassStats.S}</p>
            </div>
            <div className="glass-surface rounded-xl p-4">
              <p className="text-xs text-slate-500">Izin (I)</p>
              <p className="font-mono text-2xl font-bold text-sky-600 tabular-nums">{recapClassStats.I}</p>
            </div>
            <div className="glass-surface rounded-xl p-4">
              <p className="text-xs text-slate-500">Alpa (A)</p>
              <p className="font-mono text-2xl font-bold text-red-600 tabular-nums">{recapClassStats.A}</p>
            </div>
            <div className="glass-surface rounded-xl p-4">
              <p className="text-xs text-slate-500">Terlambat (T)</p>
              <p className="font-mono text-2xl font-bold text-indigo-600 tabular-nums">{recapClassStats.T}</p>
            </div>
            <div className="glass-surface rounded-xl p-4">
              <p className="text-xs text-slate-500">% Kehadiran</p>
              <p className="font-mono text-2xl font-bold text-blue-700 dark:text-blue-300 tabular-nums">{recapClassStats.presentRate}%</p>
            </div>
          </div>

          <div className="glass-surface rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200/80 dark:border-slate-700/70 text-xs text-slate-500">
                  <tr>
                    <th className="px-5 py-3.5 font-semibold">Nama Siswa</th>
                    <th className="px-5 py-3.5 font-semibold text-right">H</th>
                    <th className="px-5 py-3.5 font-semibold text-right">S</th>
                    <th className="px-5 py-3.5 font-semibold text-right">I</th>
                    <th className="px-5 py-3.5 font-semibold text-right">A</th>
                    <th className="px-5 py-3.5 font-semibold text-right">T</th>
                    <th className="px-5 py-3.5 font-semibold text-right">% Kehadiran</th>
                    <th className="px-5 py-3.5 font-semibold text-right">Kelola</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/50">
                  {classStudents.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-5 py-8 text-center text-slate-500 dark:text-slate-400">
                        Tidak ada siswa aktif di kelas ini untuk direkap.
                      </td>
                    </tr>
                  ) : (
                    classStudents.map((st) => {
                      const stRecords = recapRecords.filter((r) => r.studentId === st.id);
                      const s = computeAttendanceStats(stRecords);
                      const dailyRecord = recapScope === 'daily' ? stRecords[0] : undefined;
                      return (
                        <tr key={st.id}>
                          <td className="px-5 py-3 font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                            <CalendarCheck className="w-4 h-4 text-blue-600 shrink-0" />
                            <span>{st.fullName}</span>
                          </td>
                          <td className="px-5 py-3 text-right font-mono tabular-nums">{s.H}</td>
                          <td className="px-5 py-3 text-right font-mono tabular-nums">{s.S}</td>
                          <td className="px-5 py-3 text-right font-mono tabular-nums">{s.I}</td>
                          <td className="px-5 py-3 text-right font-mono tabular-nums">{s.A}</td>
                          <td className="px-5 py-3 text-right font-mono tabular-nums">{s.T}</td>
                          <td className="px-5 py-3 text-right font-mono font-bold text-blue-700 dark:text-blue-300 tabular-nums">
                            {s.presentRate}%
                          </td>
                          <td className="px-5 py-3 text-right">
                            {dailyRecord && canEditOrDeleteSaved ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label={`Edit rekap ${st.fullName}`}
                                  onClick={() => openEditModal(dailyRecord)}
                                  className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-500/15"
                                  title="Edit absensi"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Hapus rekap ${st.fullName}`}
                                  onClick={() =>
                                    setDeleteConfirm({
                                      type: 'single',
                                      record: dailyRecord,
                                      studentName: st.fullName,
                                    })
                                  }
                                  className="p-1.5 rounded-lg text-red-600 hover:bg-red-500/15"
                                  title="Hapus absensi"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setHistorySearch(st.fullName);
                                  setTab('history');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-slate-500/10 hover:bg-slate-500/20 text-xs font-semibold text-slate-700 dark:text-slate-300"
                              >
                                Riwayat ({stRecords.length})
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Edit Attendance Modal */}
      {editingRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleEditSubmit}
            className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Edit Data Absensi
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {editingRecord.studentName}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal edit absensi"
                onClick={() => setEditingRecord(null)}
                className="p-1.5 rounded-lg hover:bg-slate-500/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label htmlFor="edit-att-date" className="block text-xs font-semibold mb-1">
                Tanggal Absensi
              </label>
              <input
                id="edit-att-date"
                type="date"
                required
                value={editingRecord.date}
                onChange={(e) =>
                  setEditingRecord((prev) => (prev ? { ...prev, date: e.target.value } : prev))
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
              />
            </div>

            <div>
              <span className="block text-xs font-semibold mb-2">Status Kehadiran</span>
              <div className="grid grid-cols-5 gap-1.5">
                {CODES.map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() =>
                      setEditingRecord((prev) => (prev ? { ...prev, status: c.code } : prev))
                    }
                    className={`py-2 rounded-xl text-xs font-bold border transition-colors ${
                      editingRecord.status === c.code
                        ? c.activeStyle
                        : 'bg-white/70 dark:bg-slate-900/60 border-slate-300/70 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <div>{c.code}</div>
                    <div className="text-[10px] font-normal">{c.label}</div>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="edit-att-note" className="block text-xs font-semibold mb-1">
                Catatan Keterangan
              </label>
              <input
                id="edit-att-note"
                type="text"
                value={editingRecord.note}
                onChange={(e) =>
                  setEditingRecord((prev) => (prev ? { ...prev, note: e.target.value } : prev))
                }
                placeholder="Keterangan opsional..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                className="px-4 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-sm"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-1.5"
              >
                <Save className="w-4 h-4" />
                <span>Simpan Perubahan</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              {deleteConfirm.type === 'all' ? 'Kosongkan Semua Data Absensi?' : 'Hapus Data Absensi?'}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {deleteConfirm.type === 'single'
                ? `Data absensi ${deleteConfirm.studentName} pada tanggal ${deleteConfirm.record.date} akan dihapus dari rekap & grafik kehadiran.`
                : deleteConfirm.type === 'date'
                  ? `Seluruh data absensi tanggal ${deleteConfirm.date} pada kelas ini (${deleteConfirm.count} data siswa) akan dihapus.`
                  : deleteConfirm.type === 'all'
                    ? `Seluruh rekaman absensi siswa (${deleteConfirm.count} catatan di semua kelas) akan dikosongkan seketika.`
                    : `Sebanyak ${deleteConfirm.label} akan dihapus permanen dari daftar absensi.`}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirm(null)}
                className="px-4 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-sm"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                <span>Ya, Hapus</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
