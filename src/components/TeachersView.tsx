import React, { useMemo, useState } from 'react';
import { Edit2, Plus, Printer, Search, Trash2, Upload, X } from 'lucide-react';
import type { Gender, SchoolIdentity, Teacher } from '../types';
import { filterTeachers, generateInternalId } from '../utils/calculations';
import { exportOfficialPdf } from '../utils/documents';

interface TeachersViewProps {
  teachers: Teacher[];
  school: SchoolIdentity;
  canEdit: boolean;
  onAdd: (teacher: Teacher) => void;
  onUpdate: (teacher: Teacher) => void;
  onDelete: (id: string) => void;
  onClearAll?: () => void;
}

const emptyTeacher = (defaultSubject = ''): Omit<Teacher, 'id' | 'version' | 'updatedAt'> => ({
  nip: '',
  nuptk: '',
  fullName: '',
  birthPlace: '',
  birthDate: '',
  gender: 'L',
  address: '',
  phone: '',
  email: '',
  lastEducation: 'S1 Pendidikan',
  employmentStatus: 'PNS',
  subject: defaultSubject,
  position: 'Guru Mata Pelajaran',
  photoUrl: '',
  username: '',
  isActive: true,
});

export const TeachersView: React.FC<TeachersViewProps> = ({
  teachers,
  school,
  canEdit,
  onAdd,
  onUpdate,
  onDelete,
  onClearAll,
}) => {
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(() => emptyTeacher(school.subjects[0] ?? ''));
  const [error, setError] = useState('');

  const subjectOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of [...school.subjects, ...teachers.map((t) => t.subject)]) {
      const clean = raw.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(clean);
      }
    }
    return list;
  }, [school.subjects, teachers]);

  const filtered = useMemo(
    () => filterTeachers(teachers, query, statusFilter),
    [teachers, query, statusFilter]
  );

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyTeacher(subjectOptions[0] ?? ''));
    setError('');
    setModalOpen(true);
  };

  const openEdit = (t: Teacher) => {
    setEditingId(t.id);
    setForm({
      nip: t.nip,
      nuptk: t.nuptk,
      fullName: t.fullName,
      birthPlace: t.birthPlace,
      birthDate: t.birthDate,
      gender: t.gender,
      address: t.address,
      phone: t.phone,
      email: t.email,
      lastEducation: t.lastEducation,
      employmentStatus: t.employmentStatus,
      subject: t.subject,
      position: t.position,
      photoUrl: t.photoUrl,
      username: t.username,
      isActive: t.isActive,
    });
    setError('');
    setModalOpen(true);
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setForm((p) => ({ ...p, photoUrl: String(reader.result) }));
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.fullName.trim() || !form.subject.trim()) {
      setError('Nama lengkap dan Mata Pelajaran wajib diisi.');
      return;
    }
    const now = new Date().toISOString();
    const normalizedPayload = {
      ...form,
      fullName: form.fullName.trim(),
      subject: form.subject.trim(),
    };
    if (editingId) {
      const prev = teachers.find((t) => t.id === editingId);
      onUpdate({
        ...normalizedPayload,
        id: editingId,
        version: (prev?.version ?? 1) + 1,
        updatedAt: now,
      });
    } else {
      onAdd({
        ...normalizedPayload,
        id: generateInternalId('GUR'),
        version: 1,
        updatedAt: now,
      });
    }
    setModalOpen(false);
  };

  const handlePrintPdf = async () => {
    await exportOfficialPdf({
      school,
      title: 'LAPORAN DATA GURU DAN TENAGA PENDIDIK',
      subtitle: `Tahun Pelajaran ${school.activeYear} · Semester ${school.activeSemester}`,
      headers: ['No', 'NIP', 'NUPTK', 'Nama Lengkap', 'L/P', 'Mapel', 'Jabatan', 'Status'],
      rows: filtered.map((t, i) => [
        i + 1,
        t.nip || '-',
        t.nuptk || '-',
        t.fullName,
        t.gender,
        t.subject,
        t.position,
        t.isActive ? 'Aktif' : 'Nonaktif',
      ]),
      fileName: 'Laporan_Data_Guru.pdf',
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Data Guru & Pendidik
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Kelola profil pendidik, NIP, NUPTK, mata pelajaran, status kepegawaian, dan cetak direktori guru.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handlePrintPdf}
            className="px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-800/80 border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-2"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak Data Guru</span>
          </button>
          {canEdit && onClearAll && teachers.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="px-3.5 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              <span>Kosongkan Guru</span>
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={openCreate}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Guru</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="glass-surface rounded-2xl p-4 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            aria-label="Cari guru"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama, NIP, mapel, atau jabatan..."
            className="w-full pl-10 pr-4 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
          />
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 w-fit">
          {(['all', 'active', 'inactive'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                statusFilter === status
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {status === 'all' ? 'Semua' : status === 'active' ? 'Aktif' : 'Nonaktif'}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="glass-surface rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200/80 dark:border-slate-700/70 text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Nama Guru</th>
                <th className="px-5 py-3.5 font-semibold">NIP / NUPTK</th>
                <th className="px-5 py-3.5 font-semibold">Mapel & Jabatan</th>
                <th className="px-5 py-3.5 font-semibold">Kontak</th>
                <th className="px-5 py-3.5 font-semibold">Status</th>
                {canEdit && <th className="px-5 py-3.5 font-semibold text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/50">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 6 : 5} className="px-5 py-8 text-center text-slate-500">
                    Tidak ada data guru yang sesuai pencarian.
                  </td>
                </tr>
              ) : (
                filtered.map((t) => (
                  <tr key={t.id} className="hover:bg-white/40 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        {t.photoUrl ? (
                          <img src={t.photoUrl} alt={t.fullName} className="w-9 h-9 rounded-xl object-cover" />
                        ) : (
                          <div className="w-9 h-9 rounded-xl bg-blue-600/15 text-blue-700 dark:text-blue-300 font-bold text-xs flex items-center justify-center shrink-0">
                            {t.fullName.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-white">{t.fullName}</p>
                          <p className="text-xs text-slate-500">
                            {t.lastEducation} · {t.employmentStatus}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                      <div>NIP: {t.nip || '-'}</div>
                      <div>NUPTK: {t.nuptk || '-'}</div>
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      <p className="font-semibold text-slate-800 dark:text-slate-100">{t.subject}</p>
                      <p className="text-slate-500">{t.position}</p>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                      <div className="font-mono">{t.phone || '-'}</div>
                      <div>{t.email || '-'}</div>
                    </td>
                    <td className="px-5 py-3.5 text-xs font-semibold">
                      <span className={t.isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600'}>
                        {t.isActive ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    {canEdit && (
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(t)}
                            aria-label={`Edit guru ${t.fullName}`}
                            className="p-2 rounded-lg hover:bg-blue-500/10 text-blue-700 dark:text-blue-300"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDelete(t.id)}
                            aria-label={`Hapus guru ${t.fullName}`}
                            className="p-2 rounded-lg hover:bg-red-500/10 text-red-600"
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

      {/* Add/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSubmit} className="glass-surface max-w-3xl w-full rounded-3xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                {editingId ? 'Edit Data Guru' : 'Tambah Data Guru Baru'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Tutup form guru" className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="sm:col-span-2">
                <label htmlFor="t-name" className="block text-xs font-semibold mb-1">Nama Lengkap & Gelar *</label>
                <input id="t-name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm" />
              </div>
              <div>
                <label htmlFor="t-gender" className="block text-xs font-semibold mb-1">Jenis Kelamin</label>
                <select id="t-gender" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value as Gender })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm">
                  <option value="L">Laki-laki</option>
                  <option value="P">Perempuan</option>
                </select>
              </div>

              <div>
                <label htmlFor="t-nip" className="block text-xs font-semibold mb-1">NIP</label>
                <input id="t-nip" value={form.nip} onChange={(e) => setForm({ ...form, nip: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono" />
              </div>
              <div>
                <label htmlFor="t-nuptk" className="block text-xs font-semibold mb-1">NUPTK</label>
                <input id="t-nuptk" value={form.nuptk} onChange={(e) => setForm({ ...form, nuptk: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono" />
              </div>
              <div>
                <label htmlFor="t-status-peg" className="block text-xs font-semibold mb-1">Status Kepegawaian</label>
                <select id="t-status-peg" value={form.employmentStatus} onChange={(e) => setForm({ ...form, employmentStatus: e.target.value as Teacher['employmentStatus'] })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm">
                  <option value="PNS">PNS</option>
                  <option value="PPPK">PPPK</option>
                  <option value="GTY">GTY</option>
                  <option value="Honorer">Honorer</option>
                </select>
              </div>

              <div>
                <label htmlFor="t-bplace" className="block text-xs font-semibold mb-1">Tempat Lahir</label>
                <input id="t-bplace" value={form.birthPlace} onChange={(e) => setForm({ ...form, birthPlace: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm" />
              </div>
              <div>
                <label htmlFor="t-bdate" className="block text-xs font-semibold mb-1">Tanggal Lahir</label>
                <input id="t-bdate" type="date" value={form.birthDate} onChange={(e) => setForm({ ...form, birthDate: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm" />
              </div>
              <div>
                <label htmlFor="t-edu" className="block text-xs font-semibold mb-1">Pendidikan Terakhir</label>
                <input id="t-edu" value={form.lastEducation} onChange={(e) => setForm({ ...form, lastEducation: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm" />
              </div>

              <div>
                <label htmlFor="t-subj" className="block text-xs font-semibold mb-1">Mata Pelajaran *</label>
                <input
                  id="t-subj"
                  type="text"
                  list="teacher-subject-options"
                  value={form.subject}
                  onChange={(e) => setForm({ ...form, subject: e.target.value })}
                  placeholder="Ketik atau pilih mata pelajaran..."
                  className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                />
                <datalist id="teacher-subject-options">
                  {subjectOptions.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
                {subjectOptions.length > 0 && (
                  <select
                    aria-label="Pilih cepat mata pelajaran"
                    value={subjectOptions.includes(form.subject) ? form.subject : ''}
                    onChange={(e) => {
                      if (e.target.value) setForm({ ...form, subject: e.target.value });
                    }}
                    className="mt-1.5 w-full px-2.5 py-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/80 border border-slate-300/60 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="">-- Pilih dari daftar mapel --</option>
                    {subjectOptions.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                )}
              </div>
              <div>
                <label htmlFor="t-pos" className="block text-xs font-semibold mb-1">Jabatan</label>
                <input id="t-pos" value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm" />
              </div>
              <div>
                <label htmlFor="t-username" className="block text-xs font-semibold mb-1">Username</label>
                <input id="t-username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono" />
              </div>

              <div>
                <label htmlFor="t-phone" className="block text-xs font-semibold mb-1">Nomor HP</label>
                <input id="t-phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono" />
              </div>
              <div>
                <label htmlFor="t-email" className="block text-xs font-semibold mb-1">Email</label>
                <input id="t-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm" />
              </div>
              <div className="flex items-end">
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer pb-2">
                  <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
                  <span>Status Guru Aktif</span>
                </label>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="t-addr" className="block text-xs font-semibold mb-1">Alamat Lengkap</label>
                <input id="t-addr" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Foto Guru</label>
                <label className="px-3 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer hover:bg-white/60">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{form.photoUrl ? 'Ganti Foto' : 'Pilih Foto'}</span>
                  <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Batal</button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold">Simpan Data Guru</button>
            </div>
          </form>
        </div>
      )}
      {/* Confirm Clear All Teachers Modal */}
      {confirmClearAll && onClearAll && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Kosongkan Semua Data Guru?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Seluruh data guru ({teachers.length} guru) beserta daftar mata pelajaran lama akan dikosongkan agar Anda dapat mengisi daftar guru dan mata pelajaran terbaru dari awal.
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
                Ya, Kosongkan Guru
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
