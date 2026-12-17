import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Search, Trash2, UserMinus, UserPlus } from 'lucide-react';
import type { SchoolClass, Student } from '../types';
import { formatCombinedNisNisn, generateInternalId } from '../utils/calculations';

interface ClassRosterViewProps {
  classes: SchoolClass[];
  students: Student[];
  canEdit: boolean;
  onUpdateStudent: (student: Student) => void;
  onClearClassRoster?: (classId: string) => void;
}

export const ClassRosterView: React.FC<ClassRosterViewProps> = ({
  classes,
  students,
  canEdit,
  onUpdateStudent,
  onClearClassRoster,
}) => {
  const [selectedClassId, setSelectedClassId] = useState(classes[0]?.id ?? '');
  const [search, setSearch] = useState('');
  const [studentToAdd, setStudentToAdd] = useState('');
  const [confirmClearRoster, setConfirmClearRoster] = useState(false);

  useEffect(() => {
    if (classes.length === 0) {
      if (selectedClassId !== '') setSelectedClassId('');
    } else if (!classes.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(classes[0].id);
    }
  }, [classes, selectedClassId]);

  const selectedClass = classes.find((c) => c.id === selectedClassId);

  const roster = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (s.classId !== selectedClassId) return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.nis.toLowerCase().includes(q) ||
        s.nisn.toLowerCase().includes(q)
      );
    });
  }, [students, selectedClassId, search]);

  const maleCount = roster.filter((s) => s.gender === 'L').length;
  const femaleCount = roster.filter((s) => s.gender === 'P').length;
  const unassignedStudents = students.filter((s) => s.classId !== selectedClassId);

  const handleAssignToClass = () => {
    const target = students.find((s) => s.id === studentToAdd);
    if (!target || !selectedClass) return;
    const now = new Date().toISOString();
    onUpdateStudent({
      ...target,
      classId: selectedClass.id,
      academicHistory: [
        {
          id: generateInternalId('HIS'),
          date: now.slice(0, 10),
          type: 'Pindah Kelas',
          description: `Dimasukkan ke kelas ${selectedClass.name}`,
        },
        ...target.academicHistory,
      ],
      version: target.version + 1,
      updatedAt: now,
    });
    setStudentToAdd('');
  };

  const handleRemoveFromClass = (student: Student) => {
    const now = new Date().toISOString();
    onUpdateStudent({
      ...student,
      classId: '',
      academicHistory: [
        {
          id: generateInternalId('HIS'),
          date: now.slice(0, 10),
          type: 'Status',
          description: `Dikeluarkan dari rombel ${selectedClass?.name ?? ''} (riwayat nilai & absensi tetap tersimpan)`,
        },
        ...student.academicHistory,
      ],
      version: student.version + 1,
      updatedAt: now,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Data Siswa Per Kelas
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Lihat komposisi Laki-laki & Perempuan per rombel, tambahkan atau keluarkan siswa dari kelas tanpa menghapus riwayat akademiknya.
          </p>
        </div>
        {canEdit && onClearClassRoster && selectedClass && roster.length > 0 && (
          <button
            type="button"
            onClick={() => setConfirmClearRoster(true)}
            className="px-4 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2 self-start cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>Kosongkan Rombel</span>
          </button>
        )}
      </div>

      <div className="glass-surface rounded-2xl p-4 grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
        <div>
          <label htmlFor="roster-class" className="block text-xs font-semibold mb-1">Pilih Kelas</label>
          <select
            id="roster-class"
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
          >
            {classes.length === 0 ? (
              <option value="">-- Belum ada kelas --</option>
            ) : (
              classes.map((c) => (
                <option key={c.id} value={c.id}>{c.name}{c.major ? ` (${c.major})` : ''}</option>
              ))
            )}
          </select>
        </div>
        <div>
          <label htmlFor="roster-search" className="block text-xs font-semibold mb-1">Cari Nama Siswa</label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="roster-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ketik nama siswa..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
            />
          </div>
        </div>
        <div className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-blue-600/10 text-sm">
          <div>
            <span className="text-xs text-slate-600 dark:text-slate-300 block">Total Siswa</span>
            <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">{roster.length}</span>
          </div>
          <div>
            <span className="text-xs text-slate-600 dark:text-slate-300 block">Laki-laki</span>
            <span className="font-mono font-bold text-blue-700 dark:text-blue-300 tabular-nums">{maleCount}</span>
          </div>
          <div>
            <span className="text-xs text-slate-600 dark:text-slate-300 block">Perempuan</span>
            <span className="font-mono font-bold text-sky-700 dark:text-sky-300 tabular-nums">{femaleCount}</span>
          </div>
        </div>
      </div>

      {canEdit && (
        <div className="glass-surface rounded-2xl p-4 flex flex-col sm:flex-row gap-3 items-end">
          <div className="flex-1 w-full">
            <label htmlFor="roster-add-student" className="block text-xs font-semibold mb-1">
              Tambahkan / Pindahkan Siswa ke Kelas {selectedClass?.name}
            </label>
            <select
              id="roster-add-student"
              value={studentToAdd}
              onChange={(e) => setStudentToAdd(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
            >
              <option value="">-- Pilih siswa dari kelas lain atau belum ditempatkan --</option>
              {unassignedStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} ({classes.find((c) => c.id === s.classId)?.name || 'Tanpa Kelas'})
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={!studentToAdd}
            onClick={handleAssignToClass}
            className="px-4 py-2.5 rounded-xl bg-blue-600 disabled:opacity-50 hover:bg-blue-700 text-white text-sm font-semibold flex items-center gap-2 whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            <span>Masukkan ke Kelas</span>
          </button>
        </div>
      )}

      <div className="glass-surface rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200/80 dark:border-slate-700/70 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3.5 font-semibold">No</th>
                <th className="px-5 py-3.5 font-semibold">ID · NIS/NISN</th>
                <th className="px-5 py-3.5 font-semibold">Nama Lengkap</th>
                <th className="px-5 py-3.5 font-semibold">L/P</th>
                <th className="px-5 py-3.5 font-semibold">Status</th>
                {canEdit && <th className="px-5 py-3.5 font-semibold text-right">Aksi Rombel</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/50">
              {roster.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 6 : 5} className="px-5 py-8 text-center text-slate-500">
                    Belum ada siswa di kelas ini.
                  </td>
                </tr>
              ) : (
                roster.map((s, idx) => (
                  <tr key={s.id}>
                    <td className="px-5 py-3 font-mono text-xs tabular-nums">{idx + 1}</td>
                    <td className="px-5 py-3 font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                      {s.id} · {formatCombinedNisNisn(s.nis, s.nisn) || '-'}
                    </td>
                    <td className="px-5 py-3 font-semibold text-slate-900 dark:text-white">{s.fullName}</td>
                    <td className="px-5 py-3 font-mono text-xs">{s.gender}</td>
                    <td className="px-5 py-3 text-xs">{s.status}</td>
                    {canEdit && (
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <select
                            aria-label={`Pindah kelas cepat ${s.fullName}`}
                            value={s.classId}
                            onChange={(e) => {
                              const nextCid = e.target.value;
                              if (!nextCid || nextCid === s.classId) return;
                              const now = new Date().toISOString();
                              onUpdateStudent({
                                ...s,
                                classId: nextCid,
                                academicHistory: [
                                  {
                                    id: generateInternalId('HIS'),
                                    date: now.slice(0, 10),
                                    type: 'Pindah Kelas',
                                    description: `Pindah ke ${classes.find((c) => c.id === nextCid)?.name ?? nextCid}`,
                                  },
                                  ...s.academicHistory,
                                ],
                                version: s.version + 1,
                                updatedAt: now,
                              });
                            }}
                            className="px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs"
                          >
                            {classes.map((c) => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                          <ArrowRightLeft className="w-3.5 h-3.5 text-slate-400" />
                          <button
                            type="button"
                            onClick={() => handleRemoveFromClass(s)}
                            aria-label={`Keluarkan ${s.fullName} dari kelas`}
                            className="px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <UserMinus className="w-3.5 h-3.5" />
                            <span>Keluarkan</span>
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

      {confirmClearRoster && onClearClassRoster && selectedClass && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Kosongkan Rombel {selectedClass.name}?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Seluruh siswa di kelas {selectedClass.name} ({students.filter((s) => s.classId === selectedClass.id).length} siswa) akan dikeluarkan dari rombel ini tanpa menghapus data induk atau riwayat akademiknya.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmClearRoster(false)} className="px-4 py-2 rounded-xl border text-sm">
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClearRoster(false);
                  onClearClassRoster(selectedClass.id);
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold"
              >
                Ya, Kosongkan Rombel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
