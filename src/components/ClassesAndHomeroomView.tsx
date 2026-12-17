import React, { useEffect, useMemo, useState } from 'react';
import { Edit2, Plus, Search, Trash2, UserCheck } from 'lucide-react';
import type { SchoolClass, SchoolIdentity, SemesterType, Student, Teacher, WaliKelasAssignment } from '../types';
import { formatClassToastLabel, generateInternalId, validateClassPayload } from '../utils/calculations';

interface ClassesViewProps {
  mode: 'classes' | 'homeroom';
  classes: SchoolClass[];
  teachers: Teacher[];
  students: Student[];
  waliKelasHistory: WaliKelasAssignment[];
  school: SchoolIdentity;
  canEdit: boolean;
  onAddClass: (cls: SchoolClass) => void;
  onUpdateClass: (cls: SchoolClass) => void;
  onDeleteClass: (classId: string) => void;
  onClearClasses?: () => void;
  onAssignHomeroom: (params: {
    classId: string;
    teacherId: string;
    academicYear: string;
    semester: SemesterType;
  }) => void;
  onClearHomeroom?: () => void;
}

export const ClassesAndHomeroomView: React.FC<ClassesViewProps> = ({
  mode,
  classes,
  teachers,
  students,
  waliKelasHistory,
  school,
  canEdit,
  onAddClass,
  onUpdateClass,
  onDeleteClass,
  onClearClasses,
  onAssignHomeroom,
  onClearHomeroom,
}) => {
  const [query, setQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState<'ALL' | 'X' | 'XI' | 'XII'>('ALL');

  // Class form
  const [editingClass, setEditingClass] = useState<SchoolClass | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [gradeLevel, setGradeLevel] = useState<'X' | 'XI' | 'XII'>('X');
  const [className, setClassName] = useState('');
  const [major, setMajor] = useState('');
  const [academicYear, setAcademicYear] = useState(school.activeYear);
  const [capacity, setCapacity] = useState(36);
  const [homeroomTeacherId, setHomeroomTeacherId] = useState(teachers[0]?.id ?? '');
  const [formError, setFormError] = useState('');
  const [confirmClearClasses, setConfirmClearClasses] = useState(false);
  const [confirmClearHomeroom, setConfirmClearHomeroom] = useState(false);

  // Homeroom assignment form
  const activeTeachers = useMemo(() => teachers.filter((t) => t.isActive), [teachers]);
  const [selectedClassId, setSelectedClassId] = useState(classes[0]?.id ?? '');
  const [selectedTeacherId, setSelectedTeacherId] = useState(activeTeachers[0]?.id ?? '');
  const [assignYear, setAssignYear] = useState(school.activeYear);
  const [assignSemester, setAssignSemester] = useState<SemesterType>(school.activeSemester);

  useEffect(() => {
    if (classes.length === 0) {
      if (selectedClassId !== '') setSelectedClassId('');
    } else if (!classes.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(classes[0].id);
    }
  }, [classes, selectedClassId]);

  useEffect(() => {
    if (activeTeachers.length === 0) {
      if (selectedTeacherId !== '') setSelectedTeacherId('');
    } else if (!activeTeachers.some((t) => t.id === selectedTeacherId)) {
      setSelectedTeacherId(activeTeachers[0].id);
    }
  }, [activeTeachers, selectedTeacherId]);

  useEffect(() => {
    if (homeroomTeacherId && !activeTeachers.some((t) => t.id === homeroomTeacherId)) {
      setHomeroomTeacherId('');
    }
  }, [activeTeachers, homeroomTeacherId]);

  const filteredClasses = useMemo(() => {
    const q = query.trim().toLowerCase();
    return classes.filter((c) => {
      if (levelFilter !== 'ALL' && c.gradeLevel !== levelFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.gradeLevel.toLowerCase().includes(q) ||
        c.major.toLowerCase().includes(q) ||
        c.academicYear.toLowerCase().includes(q)
      );
    });
  }, [classes, query, levelFilter]);

  const openCreate = () => {
    setEditingClass(null);
    setGradeLevel('X');
    setClassName('');
    setMajor('');
    setAcademicYear(school.activeYear);
    setCapacity(36);
    setHomeroomTeacherId(teachers[0]?.id ?? '');
    setFormError('');
    setShowForm(true);
  };

  const openEdit = (cls: SchoolClass) => {
    setEditingClass(cls);
    setGradeLevel(cls.gradeLevel);
    setClassName(cls.name);
    setMajor(cls.major);
    setAcademicYear(cls.academicYear);
    setCapacity(cls.capacity);
    setHomeroomTeacherId(cls.homeroomTeacherId);
    setFormError('');
    setShowForm(true);
  };

  const handleSaveClass = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateClassPayload({ gradeLevel, name: className });
    if (!check.valid) {
      setFormError(check.error ?? 'Data kelas belum lengkap.');
      return;
    }
    setFormError('');
    const trimmedMajor = major.trim();
    const now = new Date().toISOString();
    if (editingClass) {
      onUpdateClass({
        ...editingClass,
        gradeLevel,
        major: trimmedMajor,
        name: check.normalizedName,
        academicYear: academicYear.trim(),
        capacity: Number(capacity) || 36,
        homeroomTeacherId,
        version: editingClass.version + 1,
        updatedAt: now,
      });
    } else {
      onAddClass({
        id: generateInternalId('CLS'),
        gradeLevel,
        major: trimmedMajor,
        name: check.normalizedName,
        academicYear: academicYear.trim(),
        capacity: Number(capacity) || 36,
        homeroomTeacherId,
        version: 1,
        updatedAt: now,
      });
    }
    setShowForm(false);
  };

  const handleAssignSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassId || !selectedTeacherId) return;
    onAssignHomeroom({
      classId: selectedClassId,
      teacherId: selectedTeacherId,
      academicYear: assignYear,
      semester: assignSemester,
    });
  };

  const getTeacherName = (id: string) => teachers.find((t) => t.id === id)?.fullName ?? 'Belum ditetapkan';
  const getClassName = (id: string) => classes.find((c) => c.id === id)?.name ?? id;

  if (mode === 'homeroom') {
    const hasHomeroomData = waliKelasHistory.length > 0 || classes.some((c) => Boolean(c.homeroomTeacherId));
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Penetapan Wali Kelas
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Satu kelas hanya dapat memiliki satu wali kelas aktif dalam periode tahun pelajaran dan semester yang sama.
            </p>
          </div>
          {canEdit && onClearHomeroom && hasHomeroomData && (
            <button
              type="button"
              onClick={() => setConfirmClearHomeroom(true)}
              className="px-4 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2 self-start cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Kosongkan Wali Kelas</span>
            </button>
          )}
        </div>

        {canEdit && (
          <form onSubmit={handleAssignSubmit} className="glass-surface rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Tetapkan Wali Kelas Aktif
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label htmlFor="wk-class" className="block text-xs font-semibold mb-1">Pilih Kelas</label>
                <select id="wk-class" value={selectedClassId} onChange={(e) => setSelectedClassId(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm">
                  {classes.length === 0 ? (
                    <option value="">-- Belum ada kelas --</option>
                  ) : (
                    classes.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label htmlFor="wk-teacher" className="block text-xs font-semibold mb-1">Pilih Guru</label>
                <select id="wk-teacher" value={selectedTeacherId} onChange={(e) => setSelectedTeacherId(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm">
                  {activeTeachers.length === 0 ? (
                    <option value="">-- Belum ada guru aktif --</option>
                  ) : (
                    activeTeachers.map((t) => (
                      <option key={t.id} value={t.id}>{t.fullName}</option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label htmlFor="wk-year" className="block text-xs font-semibold mb-1">Tahun Pelajaran</label>
                <input id="wk-year" value={assignYear} onChange={(e) => setAssignYear(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono" />
              </div>
              <div>
                <label htmlFor="wk-sem" className="block text-xs font-semibold mb-1">Semester</label>
                <select id="wk-sem" value={assignSemester} onChange={(e) => setAssignSemester(e.target.value as SemesterType)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm">
                  <option value="Ganjil">Ganjil</option>
                  <option value="Genap">Genap</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!selectedClassId || !selectedTeacherId}
                className="px-5 py-2.5 rounded-xl bg-blue-600 disabled:opacity-50 hover:bg-blue-700 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
              >
                <UserCheck className="w-4 h-4" />
                <span>Simpan Penetapan Wali Kelas</span>
              </button>
            </div>
          </form>
        )}

        <div className="glass-surface rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200/70 dark:border-slate-700/60">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Riwayat & Status Wali Kelas
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200/70 dark:border-slate-700/60 text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-semibold">Kelas</th>
                  <th className="px-5 py-3 font-semibold">Guru Wali Kelas</th>
                  <th className="px-5 py-3 font-semibold">Periode</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3 font-semibold">Tanggal Ditetapkan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/50">
                {waliKelasHistory.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-slate-500 dark:text-slate-400">
                      Belum ada riwayat penetapan wali kelas.
                    </td>
                  </tr>
                ) : (
                  waliKelasHistory.map((item) => (
                    <tr key={item.id}>
                      <td className="px-5 py-3 font-semibold text-slate-900 dark:text-white">{getClassName(item.classId)}</td>
                      <td className="px-5 py-3">{getTeacherName(item.teacherId)}</td>
                      <td className="px-5 py-3 font-mono text-xs">{item.academicYear} · {item.semester}</td>
                      <td className="px-5 py-3 text-xs font-semibold">
                        <span className={item.isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}>
                          {item.isActive ? 'Aktif' : 'Arsip'}
                        </span>
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-500 tabular-nums">
                        {new Date(item.assignedAt).toLocaleDateString('id-ID')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {confirmClearHomeroom && onClearHomeroom && (
          <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Kosongkan Semua Penetapan Wali Kelas?
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Seluruh penetapan wali kelas aktif pada setiap kelas dan riwayat wali kelas ({waliKelasHistory.length} catatan) akan dikosongkan.
              </p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setConfirmClearHomeroom(false)} className="px-4 py-2 rounded-xl border text-sm">
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClearHomeroom(false);
                    onClearHomeroom();
                  }}
                  className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold"
                >
                  Ya, Kosongkan Semua
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Data Kelas (X, XI, XII)
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Kelola rombongan belajar, jurusan/peminatan, kapasitas ruang, dan wali kelas.
          </p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2 self-start">
            {onClearClasses && classes.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearClasses(true)}
                className="px-4 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Kosongkan Kelas</span>
              </button>
            )}
            <button
              type="button"
              onClick={openCreate}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Kelas</span>
            </button>
          </div>
        )}
      </div>

      <div className="glass-surface rounded-2xl p-4 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            aria-label="Cari kelas"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama kelas, tingkat, atau jurusan..."
            className="w-full pl-10 pr-4 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
          />
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 w-fit">
          {(['ALL', 'X', 'XI', 'XII'] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setLevelFilter(lvl)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                levelFilter === lvl ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {lvl === 'ALL' ? 'Semua Tingkat' : `Kelas ${lvl}`}
            </button>
          ))}
        </div>
      </div>

      {showForm && (
        <form onSubmit={handleSaveClass} className="glass-surface rounded-2xl p-6 space-y-4">
          <h2 className="font-display text-lg font-bold">
            {editingClass ? `Edit Kelas: ${editingClass.name}` : 'Tambah Kelas Baru'}
          </h2>
          {formError && (
            <div role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs font-medium text-red-700 dark:text-red-300">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label htmlFor="c-lvl" className="block text-xs font-semibold mb-1">Tingkat *</label>
              <select id="c-lvl" value={gradeLevel} onChange={(e) => setGradeLevel(e.target.value as 'X' | 'XI' | 'XII')} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm">
                <option value="X">Kelas X</option>
                <option value="XI">Kelas XI</option>
                <option value="XII">Kelas XII</option>
              </select>
            </div>
            <div>
              <label htmlFor="c-name" className="block text-xs font-semibold mb-1">Nama Kelas *</label>
              <input
                id="c-name"
                value={className}
                onChange={(e) => {
                  setClassName(e.target.value);
                  if (formError) setFormError('');
                }}
                placeholder="Contoh: X.1 (atau XI.1, XII.1)"
                className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
              />
            </div>
            <div>
              <label htmlFor="c-major" className="block text-xs font-semibold mb-1">Jurusan / Peminatan (Opsional)</label>
              <input id="c-major" value={major} onChange={(e) => setMajor(e.target.value)} placeholder="Opsional (misal: Peminatan / Umum)" className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm" />
            </div>
            <div>
              <label htmlFor="c-year" className="block text-xs font-semibold mb-1">Tahun Pelajaran</label>
              <input id="c-year" value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono" />
            </div>
            <div>
              <label htmlFor="c-cap" className="block text-xs font-semibold mb-1">Kapasitas Siswa</label>
              <input id="c-cap" type="number" min={1} max={100} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono" />
            </div>
            <div>
              <label htmlFor="c-wk" className="block text-xs font-semibold mb-1">Wali Kelas</label>
              <select id="c-wk" value={homeroomTeacherId} onChange={(e) => setHomeroomTeacherId(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm">
                <option value="">-- Belum Ditentukan --</option>
                {teachers.filter((t) => t.isActive).map((t) => (
                  <option key={t.id} value={t.id}>{t.fullName}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 rounded-xl border text-sm">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold">Simpan Kelas</button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredClasses.length === 0 ? (
          <div className="md:col-span-2 glass-surface rounded-2xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Belum ada data kelas yang sesuai dengan filter atau pencarian saat ini.
          </div>
        ) : (
          filteredClasses.map((cls) => {
            const enrolledCount = students.filter((s) => s.classId === cls.id && s.status === 'Aktif').length;
            return (
              <div key={cls.id} className="glass-surface rounded-2xl p-5 flex flex-col justify-between gap-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-blue-700 dark:text-blue-300 font-semibold">
                      Tingkat {cls.gradeLevel}{cls.major ? ` · ${cls.major}` : ''}
                    </p>
                    <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                      {cls.name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Wali Kelas: {getTeacherName(cls.homeroomTeacherId)}
                    </p>
                  </div>
                  <span className="font-mono text-sm font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                    {enrolledCount}/{cls.capacity} siswa
                  </span>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-200/70 dark:border-slate-700/60 text-xs">
                  <span className="font-mono text-slate-500">TA {cls.academicYear}</span>
                  {canEdit && (
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={() => openEdit(cls)} className="px-2.5 py-1.5 rounded-lg bg-blue-600/10 text-blue-700 dark:text-blue-300 font-semibold inline-flex items-center gap-1">
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button type="button" onClick={() => onDeleteClass(cls.id)} aria-label={`Hapus ${formatClassToastLabel(cls.name)}`} className="p-1.5 rounded-lg hover:bg-red-500/10 text-red-600">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {confirmClearClasses && onClearClasses && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Kosongkan Semua Data Kelas?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Seluruh data kelas ({classes.length} kelas) dan riwayat penetapan wali kelas akan dikosongkan. Data siswa akan dilepas dari rombel tanpa menghapus riwayat akademiknya.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmClearClasses(false)} className="px-4 py-2 rounded-xl border text-sm">
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClearClasses(false);
                  onClearClasses();
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold"
              >
                Ya, Kosongkan Semua
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
