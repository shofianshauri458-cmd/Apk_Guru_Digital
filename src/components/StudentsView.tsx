import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Edit2, History, Plus, Printer, Search, Trash2, Upload, X } from 'lucide-react';
import type { Gender, SchoolClass, SchoolIdentity, Student, StudentStatus } from '../types';
import {
  formatCombinedNisNisn,
  generateInternalId,
  parseCombinedNisNisn,
  validateStudentPayload,
} from '../utils/calculations';
import { exportOfficialPdf } from '../utils/documents';

interface StudentsViewProps {
  students: Student[];
  classes: SchoolClass[];
  school: SchoolIdentity;
  canEdit: boolean;
  onAdd: (student: Student) => void;
  onUpdate: (student: Student) => void;
  onDelete: (id: string) => void;
  onClearAll?: () => void;
}

export const StudentsView: React.FC<StudentsViewProps> = ({
  students,
  classes,
  school,
  canEdit,
  onAdd,
  onUpdate,
  onDelete,
  onClearAll,
}) => {
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [query, setQuery] = useState('');
  const [classFilter, setClassFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | StudentStatus>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [historyTarget, setHistoryTarget] = useState<Student | null>(null);
  const [transferTarget, setTransferTarget] = useState<Student | null>(null);
  const [transferClassId, setTransferClassId] = useState('');

  // Form fields
  const [nisNisn, setNisNisn] = useState('');
  const [fullName, setFullName] = useState('');
  const [gender, setGender] = useState<Gender>('L');
  const [birthPlace, setBirthPlace] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [address, setAddress] = useState('');
  const [parentName, setParentName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [classId, setClassId] = useState(classes[0]?.id ?? '');
  const [entryYear, setEntryYear] = useState('2026');
  const [status, setStatus] = useState<StudentStatus>('Aktif');
  const [photoUrl, setPhotoUrl] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (classFilter !== 'ALL' && !classes.some((c) => c.id === classFilter)) {
      setClassFilter('ALL');
    }
    if (classes.length === 0) {
      if (classId !== '') setClassId('');
    } else if (classId && !classes.some((c) => c.id === classId)) {
      setClassId(classes[0].id);
    }
  }, [classes, classFilter, classId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students.filter((s) => {
      if (classFilter !== 'ALL' && s.classId !== classFilter) return false;
      if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.nis.toLowerCase().includes(q) ||
        s.nisn.toLowerCase().includes(q) ||
        formatCombinedNisNisn(s.nis, s.nisn).toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q)
      );
    });
  }, [students, query, classFilter, statusFilter]);

  const getClassName = (cId: string) => classes.find((c) => c.id === cId)?.name ?? 'Tanpa Kelas';

  const openCreate = () => {
    setEditingStudent(null);
    setNisNisn('');
    setFullName('');
    setGender('L');
    setBirthPlace('');
    setBirthDate('');
    setAddress('');
    setParentName('');
    setParentPhone('');
    setParentEmail('');
    setClassId(classes[0]?.id ?? '');
    setEntryYear('2026');
    setStatus('Aktif');
    setPhotoUrl('');
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (s: Student) => {
    setEditingStudent(s);
    setNisNisn(formatCombinedNisNisn(s.nis, s.nisn));
    setFullName(s.fullName);
    setGender(s.gender);
    setBirthPlace(s.birthPlace);
    setBirthDate(s.birthDate);
    setAddress(s.address);
    setParentName(s.parentName);
    setParentPhone(s.parentPhone);
    setParentEmail(s.parentEmail);
    setClassId(s.classId);
    setEntryYear(s.entryYear);
    setStatus(s.status);
    setPhotoUrl(s.photoUrl);
    setFormError('');
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const { nis, nisn } = parseCombinedNisNisn(nisNisn);
    const check = validateStudentPayload({ fullName, nis, nisn, gender, status });
    if (!check.valid) {
      setFormError(check.errors.join(' '));
      return;
    }

    const now = new Date().toISOString();
    if (editingStudent) {
      onUpdate({
        ...editingStudent,
        nis,
        nisn,
        fullName: fullName.trim(),
        gender,
        birthPlace: birthPlace.trim(),
        birthDate,
        address: address.trim(),
        parentName: parentName.trim(),
        parentPhone: parentPhone.trim(),
        parentEmail: parentEmail.trim(),
        classId,
        entryYear: entryYear.trim(),
        status,
        photoUrl,
        version: editingStudent.version + 1,
        updatedAt: now,
      });
    } else {
      const internalId = generateInternalId('SIS');
      onAdd({
        id: internalId,
        nis,
        nisn,
        fullName: fullName.trim(),
        gender,
        birthPlace: birthPlace.trim(),
        birthDate,
        address: address.trim(),
        parentName: parentName.trim(),
        parentPhone: parentPhone.trim(),
        parentEmail: parentEmail.trim(),
        classId,
        entryYear: entryYear.trim(),
        status,
        photoUrl,
        academicHistory: [
          {
            id: generateInternalId('HIS'),
            date: now.slice(0, 10),
            type: 'Masuk',
            description: `Terdaftar di kelas ${getClassName(classId)} (ID Internal: ${internalId})`,
          },
        ],
        version: 1,
        updatedAt: now,
      });
    }
    setModalOpen(false);
  };

  const handleTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTarget || !transferClassId) return;
    const now = new Date().toISOString();
    onUpdate({
      ...transferTarget,
      classId: transferClassId,
      academicHistory: [
        {
          id: generateInternalId('HIS'),
          date: now.slice(0, 10),
          type: 'Pindah Kelas',
          description: `Pindah dari ${getClassName(transferTarget.classId)} ke ${getClassName(transferClassId)}`,
        },
        ...transferTarget.academicHistory,
      ],
      version: transferTarget.version + 1,
      updatedAt: now,
    });
    setTransferTarget(null);
  };

  const handlePrintPdf = async () => {
    await exportOfficialPdf({
      school,
      title: 'LAPORAN DATA INDUK SISWA',
      subtitle: `Tahun Pelajaran ${school.activeYear} · Total: ${filtered.length} siswa`,
      headers: ['No', 'ID Internal', 'NIS/NISN', 'Nama Lengkap', 'L/P', 'Kelas', 'Status'],
      rows: filtered.map((s, i) => [
        i + 1,
        s.id,
        formatCombinedNisNisn(s.nis, s.nisn) || '-',
        s.fullName,
        s.gender,
        getClassName(s.classId),
        s.status,
      ]),
      fileName: 'Laporan_Data_Siswa.pdf',
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Data Induk Siswa
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Setiap siswa memiliki ID Internal unik. NIS/NISN bersifat opsional sehingga data tetap tersimpan meski belum terbit.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handlePrintPdf}
            className="px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-800/80 border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-2"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak Data Siswa</span>
          </button>
          {canEdit && onClearAll && students.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="px-3.5 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              <span>Kosongkan Siswa</span>
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={openCreate}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Siswa</span>
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="glass-surface rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="relative sm:col-span-2">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            aria-label="Cari siswa"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama, NIS/NISN, atau ID internal..."
            className="w-full pl-10 pr-4 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
          />
        </div>
        <select
          aria-label="Filter berdasarkan kelas"
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
        >
          <option value="ALL">Semua Kelas</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          aria-label="Filter berdasarkan status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | StudentStatus)}
          className="px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
        >
          <option value="ALL">Semua Status</option>
          <option value="Aktif">Aktif</option>
          <option value="Pindah">Pindah</option>
          <option value="Lulus">Lulus</option>
          <option value="Nonaktif">Nonaktif</option>
        </select>
      </div>

      {/* Table */}
      <div className="glass-surface rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200/80 dark:border-slate-700/70 text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Nama Siswa & ID</th>
                <th className="px-5 py-3.5 font-semibold">NIS/NISN</th>
                <th className="px-5 py-3.5 font-semibold">Kelas</th>
                <th className="px-5 py-3.5 font-semibold">Orang Tua</th>
                <th className="px-5 py-3.5 font-semibold">Status</th>
                <th className="px-5 py-3.5 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/50">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-500 dark:text-slate-400">
                    Belum ada data siswa yang sesuai dengan pencarian atau filter kelas saat ini.
                  </td>
                </tr>
              ) : (
                filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-white/40 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-slate-900 dark:text-white">{s.fullName}</p>
                      <p className="font-mono text-xs text-slate-500">
                        {s.id} · {s.gender === 'L' ? 'Laki-laki' : 'Perempuan'}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                      {formatCombinedNisNisn(s.nis, s.nisn) || '-'}
                    </td>
                    <td className="px-5 py-3.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {getClassName(s.classId)}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                      <div>{s.parentName || '-'}</div>
                      <div className="font-mono">{s.parentPhone || '-'}</div>
                    </td>
                    <td className="px-5 py-3.5 text-xs font-semibold">
                      <span className={s.status === 'Aktif' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600'}>
                        {s.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setHistoryTarget(s)}
                          aria-label={`Riwayat akademik ${s.fullName}`}
                          className="p-2 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                        >
                          <History className="w-4 h-4" />
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setTransferTarget(s);
                                setTransferClassId(s.classId);
                              }}
                              aria-label={`Pindah kelas ${s.fullName}`}
                              className="p-2 rounded-lg hover:bg-blue-500/10 text-blue-700 dark:text-blue-300"
                            >
                              <ArrowRightLeft className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEdit(s)}
                              aria-label={`Edit siswa ${s.fullName}`}
                              className="p-2 rounded-lg hover:bg-blue-500/10 text-blue-700 dark:text-blue-300"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDelete(s.id)}
                              aria-label={`Hapus siswa ${s.fullName}`}
                              className="p-2 rounded-lg hover:bg-red-500/10 text-red-600"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Student Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="glass-surface max-w-3xl w-full rounded-3xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold">
                {editingStudent ? `Edit Siswa (${editingStudent.id})` : 'Tambah Siswa Baru'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Tutup form siswa" className="p-1.5 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>
            {formError && <p className="text-sm text-red-600">{formError}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="sm:col-span-2">
                <label htmlFor="s-name" className="block text-xs font-semibold mb-1">Nama Lengkap *</label>
                <input id="s-name" value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm" />
              </div>
              <div>
                <label htmlFor="s-gender" className="block text-xs font-semibold mb-1">Jenis Kelamin</label>
                <select id="s-gender" value={gender} onChange={(e) => setGender(e.target.value as Gender)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm">
                  <option value="L">Laki-laki</option>
                  <option value="P">Perempuan</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="s-nis-nisn" className="block text-xs font-semibold mb-1">NIS/NISN (Opsional)</label>
                <input id="s-nis-nisn" value={nisNisn} onChange={(e) => setNisNisn(e.target.value)} placeholder="Contoh: 241001 / 0081234501 (boleh kosong)" className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono" />
              </div>
              <div>
                <label htmlFor="s-class" className="block text-xs font-semibold mb-1">Kelas</label>
                <select id="s-class" value={classId} onChange={(e) => setClassId(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm">
                  <option value="">-- Belum Ditempatkan --</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="s-bplace" className="block text-xs font-semibold mb-1">Tempat Lahir</label>
                <input id="s-bplace" value={birthPlace} onChange={(e) => setBirthPlace(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm" />
              </div>
              <div>
                <label htmlFor="s-bdate" className="block text-xs font-semibold mb-1">Tanggal Lahir</label>
                <input id="s-bdate" type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm" />
              </div>
              <div>
                <label htmlFor="s-entry" className="block text-xs font-semibold mb-1">Tahun Masuk</label>
                <input id="s-entry" value={entryYear} onChange={(e) => setEntryYear(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono" />
              </div>

              <div>
                <label htmlFor="s-pname" className="block text-xs font-semibold mb-1">Nama Orang Tua</label>
                <input id="s-pname" value={parentName} onChange={(e) => setParentName(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm" />
              </div>
              <div>
                <label htmlFor="s-pphone" className="block text-xs font-semibold mb-1">No. HP Orang Tua</label>
                <input id="s-pphone" value={parentPhone} onChange={(e) => setParentPhone(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono" />
              </div>
              <div>
                <label htmlFor="s-pemail" className="block text-xs font-semibold mb-1">Email Orang Tua</label>
                <input id="s-pemail" type="email" value={parentEmail} onChange={(e) => setParentEmail(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm" />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="s-addr" className="block text-xs font-semibold mb-1">Alamat</label>
                <input id="s-addr" value={address} onChange={(e) => setAddress(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm" />
              </div>
              <div>
                <label htmlFor="s-status" className="block text-xs font-semibold mb-1">Status Siswa</label>
                <select id="s-status" value={status} onChange={(e) => setStatus(e.target.value as StudentStatus)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm">
                  <option value="Aktif">Aktif</option>
                  <option value="Pindah">Pindah</option>
                  <option value="Lulus">Lulus</option>
                  <option value="Nonaktif">Nonaktif</option>
                </select>
              </div>
            </div>

            <div>
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{photoUrl ? 'Foto Siswa Terpilih (Ganti)' : 'Upload Foto Siswa (Opsional)'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    const r = new FileReader();
                    r.onload = () => setPhotoUrl(String(r.result));
                    r.readAsDataURL(f);
                  }}
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl border text-sm">Batal</button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold">Simpan Siswa</button>
            </div>
          </form>
        </div>
      )}

      {/* Transfer Class Modal */}
      {transferTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleTransferSubmit} className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold">Pindah Kelas: {transferTarget.fullName}</h3>
            <div>
              <label htmlFor="tr-class" className="block text-xs font-semibold mb-1">Kelas Tujuan</label>
              <select id="tr-class" value={transferClassId} onChange={(e) => setTransferClassId(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm">
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setTransferTarget(null)} className="px-4 py-2 rounded-xl border text-sm">Batal</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold">Pindahkan</button>
            </div>
          </form>
        </div>
      )}

      {/* Academic History Modal */}
      {historyTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-surface max-w-lg w-full rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Riwayat Siswa: {historyTarget.fullName}</h3>
              <button type="button" onClick={() => setHistoryTarget(null)} aria-label="Tutup riwayat" className="p-1.5 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 max-h-72 overflow-y-auto">
              {historyTarget.academicHistory.map((ev) => (
                <div key={ev.id} className="p-3 rounded-xl bg-white/60 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/60 text-xs">
                  <div className="flex justify-between font-semibold">
                    <span>{ev.type}</span>
                    <span className="font-mono text-slate-500">{ev.date}</span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300 mt-1">{ev.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {/* Confirm Clear All Students Modal */}
      {confirmClearAll && onClearAll && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Kosongkan Semua Data Siswa?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Seluruh data siswa ({students.length} siswa) beserta rekapan absensi dan nilai di Dashboard akan dikosongkan seketika.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmClearAll(false)} className="px-4 py-2 rounded-xl border text-sm">
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClearAll(false);
                  onClearAll();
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
