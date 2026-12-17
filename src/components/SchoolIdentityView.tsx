import React, { useEffect, useState } from 'react';
import { RotateCcw, Save, Trash2, Upload } from 'lucide-react';
import type { SchoolIdentity, SemesterType } from '../types';
import { DEFAULT_LOGO_PATH } from '../data/seed';

interface SchoolIdentityViewProps {
  school: SchoolIdentity;
  canEdit: boolean;
  onSave: (updated: SchoolIdentity) => void;
  onClearSchool?: () => void;
}

export const SchoolIdentityView: React.FC<SchoolIdentityViewProps> = ({ school, canEdit, onSave, onClearSchool }) => {
  const [form, setForm] = useState<SchoolIdentity>(school);
  const [error, setError] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    setForm(school);
  }, [school]);

  const handleChange = <K extends keyof SchoolIdentity>(key: K, value: SchoolIdentity[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024) {
      setError('Ukuran gambar logo maksimal 1 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      handleChange('logoUrl', String(reader.result));
      setError('');
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.npsn.trim() || !form.activeYear.trim()) {
      setError('Nama Sekolah, NPSN, dan Tahun Pelajaran Aktif wajib diisi.');
      return;
    }
    const cleanInvite = form.invitationCode.trim().toUpperCase().replace(/\s+/g, '-');
    if (cleanInvite.length < 4) {
      setError('Kode Undangan Pendaftaran Guru minimal 4 karakter.');
      return;
    }
    setError('');
    onSave({
      ...form,
      invitationCode: cleanInvite,
      version: form.version + 1,
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Identitas Sekolah & Logo Resmi
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Logo dan profil sekolah otomatis tampil pada Dashboard, Kop Surat Laporan, dan seluruh dokumen yang dicetak.
          </p>
        </div>
        {canEdit && onClearSchool && (
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="px-4 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2 self-start cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>Kosongkan Identitas</span>
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Logo Card */}
        <section className="lg:col-span-4 glass-surface rounded-2xl p-6 space-y-5 h-fit">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Logo Sekolah
          </h2>
          <div className="flex flex-col items-center p-6 rounded-2xl bg-white/60 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/60">
            {form.logoUrl ? (
              <img
                src={form.logoUrl}
                alt="Preview Logo Sekolah"
                referrerPolicy="no-referrer"
                className="w-36 h-36 rounded-2xl object-cover bg-white p-1.5 shadow-sm"
              />
            ) : (
              <div className="w-36 h-36 rounded-2xl bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-xs text-slate-500">
                Tanpa Logo
              </div>
            )}
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-3 text-center">
              Digunakan untuk ikon aplikasi, kop laporan PDF/DOCX, dan header Dashboard.
            </p>
          </div>

          {canEdit && (
            <div className="space-y-2.5">
              <label className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors">
                <Upload className="w-4 h-4" />
                <span>Upload / Ganti Logo</span>
                <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleChange('logoUrl', DEFAULT_LOGO_PATH)}
                  className="py-2 px-3 rounded-xl bg-slate-900/5 dark:bg-white/10 hover:bg-slate-900/10 text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Logo Default</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleChange('logoUrl', '')}
                  className="py-2 px-3 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold"
                >
                  Hapus Logo
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Identity Form */}
        <section className="lg:col-span-8 glass-surface rounded-2xl p-6 space-y-5">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Profil & Data Legalitas Sekolah
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="school-name" className="block text-xs font-semibold mb-1">Nama Sekolah *</label>
              <input
                id="school-name"
                type="text"
                disabled={!canEdit}
                value={form.name}
                onChange={(e) => handleChange('name', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
              />
            </div>

            <div>
              <label htmlFor="school-npsn" className="block text-xs font-semibold mb-1">NPSN *</label>
              <input
                id="school-npsn"
                type="text"
                disabled={!canEdit}
                value={form.npsn}
                onChange={(e) => handleChange('npsn', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="school-nss" className="block text-xs font-semibold mb-1">NSS</label>
              <input
                id="school-nss"
                type="text"
                disabled={!canEdit}
                value={form.nss}
                onChange={(e) => handleChange('nss', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
              />
            </div>

            <div>
              <label htmlFor="school-level" className="block text-xs font-semibold mb-1">Jenjang Pendidikan</label>
              <input
                id="school-level"
                type="text"
                disabled={!canEdit}
                value={form.level}
                onChange={(e) => handleChange('level', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
              />
            </div>
            <div>
              <label htmlFor="school-status" className="block text-xs font-semibold mb-1">Status Sekolah</label>
              <select
                id="school-status"
                disabled={!canEdit}
                value={form.status}
                onChange={(e) => handleChange('status', e.target.value as 'Negeri' | 'Swasta')}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
              >
                <option value="Negeri">Negeri</option>
                <option value="Swasta">Swasta</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="school-address" className="block text-xs font-semibold mb-1">Alamat Lengkap</label>
              <input
                id="school-address"
                type="text"
                disabled={!canEdit}
                value={form.address}
                onChange={(e) => handleChange('address', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
              />
            </div>

            <div>
              <label htmlFor="school-village" className="block text-xs font-semibold mb-1">Desa / Kelurahan</label>
              <input
                id="school-village"
                type="text"
                disabled={!canEdit}
                value={form.village}
                onChange={(e) => handleChange('village', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
              />
            </div>
            <div>
              <label htmlFor="school-district" className="block text-xs font-semibold mb-1">Kecamatan</label>
              <input
                id="school-district"
                type="text"
                disabled={!canEdit}
                value={form.district}
                onChange={(e) => handleChange('district', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
              />
            </div>

            <div>
              <label htmlFor="school-city" className="block text-xs font-semibold mb-1">Kabupaten / Kota</label>
              <input
                id="school-city"
                type="text"
                disabled={!canEdit}
                value={form.city}
                onChange={(e) => handleChange('city', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
              />
            </div>
            <div>
              <label htmlFor="school-province" className="block text-xs font-semibold mb-1">Provinsi</label>
              <input
                id="school-province"
                type="text"
                disabled={!canEdit}
                value={form.province}
                onChange={(e) => handleChange('province', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
              />
            </div>

            <div>
              <label htmlFor="school-postal" className="block text-xs font-semibold mb-1">Kode Pos</label>
              <input
                id="school-postal"
                type="text"
                disabled={!canEdit}
                value={form.postalCode}
                onChange={(e) => handleChange('postalCode', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="school-phone" className="block text-xs font-semibold mb-1">Nomor Telepon</label>
              <input
                id="school-phone"
                type="text"
                disabled={!canEdit}
                value={form.phone}
                onChange={(e) => handleChange('phone', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
              />
            </div>

            <div>
              <label htmlFor="school-email" className="block text-xs font-semibold mb-1">Email Sekolah</label>
              <input
                id="school-email"
                type="email"
                disabled={!canEdit}
                value={form.email}
                onChange={(e) => handleChange('email', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
              />
            </div>
            <div>
              <label htmlFor="school-website" className="block text-xs font-semibold mb-1">Website</label>
              <input
                id="school-website"
                type="text"
                disabled={!canEdit}
                value={form.website}
                onChange={(e) => handleChange('website', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
              />
            </div>

            <div>
              <label htmlFor="school-principal" className="block text-xs font-semibold mb-1">Nama Kepala Sekolah</label>
              <input
                id="school-principal"
                type="text"
                disabled={!canEdit}
                value={form.principalName}
                onChange={(e) => handleChange('principalName', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
              />
            </div>
            <div>
              <label htmlFor="school-principal-nip" className="block text-xs font-semibold mb-1">NIP Kepala Sekolah</label>
              <input
                id="school-principal-nip"
                type="text"
                disabled={!canEdit}
                value={form.principalNip}
                onChange={(e) => handleChange('principalNip', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
              />
            </div>

            <div>
              <label htmlFor="school-year" className="block text-xs font-semibold mb-1">Tahun Pelajaran Aktif *</label>
              <input
                id="school-year"
                type="text"
                disabled={!canEdit}
                value={form.activeYear}
                onChange={(e) => handleChange('activeYear', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="school-semester" className="block text-xs font-semibold mb-1">Semester Aktif</label>
              <select
                id="school-semester"
                disabled={!canEdit}
                value={form.activeSemester}
                onChange={(e) => handleChange('activeSemester', e.target.value as SemesterType)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
              >
                <option value="Ganjil">Ganjil</option>
                <option value="Genap">Genap</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="school-invitation-code" className="block text-xs font-semibold mb-1">
                Kode Undangan Pendaftaran Guru *
              </label>
              <input
                id="school-invitation-code"
                type="text"
                disabled={!canEdit}
                value={form.invitationCode}
                onChange={(e) => handleChange('invitationCode', e.target.value.toUpperCase())}
                placeholder="Contoh: CILAMAYA-2026"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono uppercase"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Kode rahasia ini diminta saat guru melakukan pendaftaran mandiri di halaman login.
              </p>
            </div>
          </div>

          {canEdit && (
            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center gap-2 transition-colors"
              >
                <Save className="w-4 h-4" />
                <span>Simpan Identitas Sekolah</span>
              </button>
            </div>
          )}
        </section>
      </form>

      {confirmClear && onClearSchool && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Kosongkan Identitas &amp; Logo Sekolah?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Seluruh isian profil sekolah (Nama, NPSN, NSS, Alamat, Kontak, Kepala Sekolah, Kode Undangan, dan Logo) akan dikosongkan agar Anda dapat mengisi ulang dari awal. Tahun pelajaran dan daftar mata pelajaran tetap dipertahankan.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmClear(false)} className="px-4 py-2 rounded-xl border text-sm">
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClear(false);
                  setError('');
                  onClearSchool();
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold"
              >
                Ya, Kosongkan Identitas
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
