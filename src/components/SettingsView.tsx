import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Cloud,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AppDatabase, AppThemeId, SyncConflict, UserAccount } from '../types';
import type { CloudSyncStatus } from '../hooks/useAppDatabase';
import { generateSalt, hashPassword, verifyUserPassword } from '../utils/auth';
import { copyTextToClipboard } from '../utils/clipboard';
import { NATIVE_BUILD_TARGETS } from '../utils/platform';
import { downloadBlob } from '../utils/documents';
import { APP_THEMES, getAppTheme } from '../utils/themes';
import { AppCertificateAndDistributionPanel } from './AppCertificateAndDistributionPanel';
import { GitHubIntegrationCard } from './GitHubIntegrationCard';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  db: AppDatabase;
  currentUser: UserAccount;
  isDark: boolean;
  appTheme: AppThemeId;
  isOnline: boolean;
  isFirebaseConnected?: boolean;
  firebaseUserEmail?: string | null;
  cloudSyncStatus?: CloudSyncStatus;
  syncConflicts: SyncConflict[];
  onToggleTheme: () => void;
  onChangeAppTheme: (theme: AppThemeId) => void;
  onSyncNow: () => void;
  onConnectGoogleSync?: () => void;
  onOpenMasterData?: () => void;
  onSimulateConflict: () => void;
  onResolveConflict: (id: string, choice: 'local' | 'remote') => void;
  onRestoreJson: (jsonText: string) => boolean;
  onResetSeed: () => void;
  onClearAllData?: () => void;
  onUpdateSubjects: (subjects: string[]) => void;
  onSyncSubjectsFromTeachers?: () => void;
  onChangeOwnPassword: (newHash: string, newSalt: string) => void;
  onUpdateProfileName: (fullName: string, phone: string) => void;
  onNotify?: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  db,
  currentUser,
  isDark,
  appTheme,
  isOnline,
  isFirebaseConnected = false,
  firebaseUserEmail = null,
  cloudSyncStatus = 'idle',
  syncConflicts,
  onToggleTheme,
  onChangeAppTheme,
  onSyncNow,
  onConnectGoogleSync,
  onOpenMasterData,
  onSimulateConflict,
  onResolveConflict,
  onRestoreJson,
  onResetSeed,
  onClearAllData,
  onUpdateSubjects,
  onSyncSubjectsFromTeachers,
  onChangeOwnPassword,
  onUpdateProfileName,
  onNotify,
}) => {
  const [profileName, setProfileName] = useState(currentUser.fullName);
  const [profilePhone, setProfilePhone] = useState(currentUser.phone);
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [showOldPass, setShowOldPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [copiedNewPass, setCopiedNewPass] = useState(false);
  const [passMsg, setPassMsg] = useState('');
  const [newSubject, setNewSubject] = useState('');
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [confirmClearSubjects, setConfirmClearSubjects] = useState(false);
  const [confirmClearAllData, setConfirmClearAllData] = useState(false);

  useEffect(() => {
    setProfileName(currentUser.fullName);
    setProfilePhone(currentUser.phone);
  }, [currentUser.fullName, currentUser.phone]);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileName.trim()) return;
    onUpdateProfileName(profileName.trim(), profilePhone.trim());
  };

  const handleChangePass = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassMsg('');
    const ok = await verifyUserPassword(currentUser, oldPass);
    if (!ok) {
      setPassMsg('Password lama tidak cocok.');
      return;
    }
    if (newPass.length < 6) {
      setPassMsg('Password baru minimal 6 karakter.');
      return;
    }
    const salt = generateSalt();
    const hash = await hashPassword(newPass, salt);
    onChangeOwnPassword(hash, salt);
    setOldPass('');
    setNewPass('');
    setPassMsg('Password Anda berhasil diperbarui.');
  };

  const handleBackupDownload = async () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    await downloadBlob(blob, `Backup_GURU_ADMIN_PRO_${new Date().toISOString().slice(0, 10)}.json`);
  };

  const handleRestoreUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    onRestoreJson(text);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Pengaturan Aplikasi, Tema &amp; Sinkronisasi
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Pilih tema warna aplikasi, mode Terang/Gelap, profil akun, daftar mata pelajaran, serta backup dan restore database sekolah.
        </p>
      </div>

      {/* Appearance & Theme Gallery */}
      <section className="glossy-v4-panel rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Palette className="w-5 h-5 theme-accent-text" />
              <span>Tema Aplikasi & Mode Tampilan</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              Tema aktif: <span className="font-semibold text-slate-900 dark:text-white">{getAppTheme(appTheme).name}</span> · Mode {isDark ? 'Gelap (Dark)' : 'Terang (Light)'}
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="btn-theme-primary px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 self-start sm:self-auto cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{isDark ? 'Ganti ke Light Mode' : 'Ganti ke Dark Mode'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5" role="radiogroup" aria-label="Pilih tema warna utama aplikasi">
          {APP_THEMES.map((theme) => {
            const active = appTheme === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChangeAppTheme(theme.id)}
                className={`glossy-v4-well rounded-2xl p-4 text-left transition-all cursor-pointer flex items-center justify-between gap-3 ${
                  active ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white dark:ring-offset-slate-900' : 'hover:brightness-105'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="w-10 h-10 rounded-xl shrink-0 border border-white/80 shadow-sm"
                    style={{
                      background: `linear-gradient(135deg, ${theme.previewFrom}, ${theme.previewTo})`,
                    }}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{theme.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{theme.tagline}</p>
                  </div>
                </div>
                {active && (
                  <span className="w-6 h-6 rounded-full theme-accent-soft border flex items-center justify-center shrink-0">
                    <Check className="w-3.5 h-3.5" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Conflict Alert Panel */}
      {syncConflicts.length > 0 && (
        <div className="rounded-2xl bg-amber-500/15 border border-amber-500/40 p-5 space-y-3">
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-bold text-sm">
            <AlertTriangle className="w-5 h-5" />
            <span>Konflik Perubahan Data Terdeteksi</span>
          </div>
          {syncConflicts.map((c) => (
            <div key={c.id} className="space-y-3 text-xs">
              <p className="font-semibold text-slate-900 dark:text-white">
                {c.entityType} — {c.entityLabel}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-white/70 dark:bg-slate-900/60">
                  <p className="font-semibold">Versi Lokal ({new Date(c.localUpdatedAt).toLocaleTimeString('id-ID')})</p>
                  <p className="text-slate-600 dark:text-slate-300 mt-1">{c.localSummary}</p>
                </div>
                <div className="p-3 rounded-xl bg-white/70 dark:bg-slate-900/60">
                  <p className="font-semibold">Versi Server ({new Date(c.remoteUpdatedAt).toLocaleTimeString('id-ID')})</p>
                  <p className="text-slate-600 dark:text-slate-300 mt-1">{c.remoteSummary}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => onResolveConflict(c.id, 'local')} className="px-3.5 py-2 rounded-xl bg-blue-600 text-white font-semibold">
                  Pertahankan Versi Lokal
                </button>
                <button type="button" onClick={() => onResolveConflict(c.id, 'remote')} className="px-3.5 py-2 rounded-xl bg-slate-800 text-white font-semibold">
                  Gunakan Versi Server
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Profile & Password */}
        <section className="glass-surface rounded-2xl p-6 space-y-5">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Profil Saya & Keamanan Akun
          </h2>
          <form onSubmit={handleSaveProfile} className="space-y-3">
            <div>
              <label htmlFor="prof-name" className="block text-xs font-semibold mb-1">Nama Lengkap</label>
              <input id="prof-name" value={profileName} onChange={(e) => setProfileName(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm" />
            </div>
            <div>
              <label htmlFor="prof-phone" className="block text-xs font-semibold mb-1">Nomor HP</label>
              <input id="prof-phone" value={profilePhone} onChange={(e) => setProfilePhone(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono" />
            </div>
            <button type="submit" className="btn-theme-primary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer">
              Perbarui Profil
            </button>
          </form>

          <form onSubmit={handleChangePass} className="pt-4 border-t border-slate-200/70 dark:border-slate-700/60 space-y-3">
            <p className="text-xs font-semibold flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 theme-accent-text" />
              <span>Ganti Kata Sandi</span>
            </p>
            {passMsg && <p className="text-xs theme-accent-text">{passMsg}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="relative">
                <input
                  type={showOldPass ? 'text' : 'password'}
                  aria-label="Password lama"
                  value={oldPass}
                  onChange={(e) => setOldPass(e.target.value)}
                  autoComplete="current-password"
                  spellCheck={false}
                  placeholder="Password lama"
                  className="w-full pl-3 pr-9 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowOldPass((p) => !p)}
                  aria-label="Tampilkan atau sembunyikan password lama"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showOldPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <div className="relative">
                <input
                  type={showNewPass ? 'text' : 'password'}
                  aria-label="Password baru"
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                  autoComplete="new-password"
                  spellCheck={false}
                  placeholder="Password baru"
                  className={`w-full pl-3 ${newPass ? 'pr-16' : 'pr-9'} py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono`}
                />
                <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                  {newPass && (
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyTextToClipboard(newPass);
                        if (ok) {
                          setCopiedNewPass(true);
                          setTimeout(() => setCopiedNewPass(false), 2000);
                          onNotify?.('Password baru disalin ke clipboard.', 'info');
                        } else {
                          onNotify?.('Browser memblokir salin otomatis. Blok teks password lalu tekan Ctrl+C.', 'error');
                        }
                      }}
                      aria-label="Salin password baru"
                      className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {copiedNewPass ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowNewPass((p) => !p)}
                    aria-label="Tampilkan atau sembunyikan password baru"
                    className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
            <button type="submit" className="px-4 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold cursor-pointer">
              Simpan Password Baru
            </button>
          </form>
        </section>

        {/* Sync & Backup */}
        <section className="glass-surface rounded-2xl p-6 space-y-5">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Database & Sinkronisasi Cloud
          </h2>

          <div className="p-4 rounded-xl bg-white/60 dark:bg-slate-900/50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold flex items-center gap-1.5">
                <Cloud className="w-4 h-4 theme-accent-text" />
                <span>Auto-Sync Cloud Real-Time (Laptop ↔ HP)</span>
              </span>
              <span className="font-mono text-slate-600 dark:text-slate-300">
                {!isOnline
                  ? 'Offline'
                  : cloudSyncStatus === 'syncing'
                  ? 'Menyimpan...'
                  : isFirebaseConnected
                  ? `Aktif (${firebaseUserEmail ?? 'Google'})`
                  : 'Belum Terhubung Google'}{' '}
                · Antrean: {db.pendingSyncCount}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
              {isFirebaseConnected
                ? 'Setiap perubahan di Windows/Laptop otomatis tersimpan ke Firebase Cloud dan langsung diperbarui ke HP secara real-time tanpa perlu menarik data dari Google Sheets.'
                : 'Hubungkan akun Google Anda sekali agar setiap perubahan tersimpan otomatis dan langsung tersinkron antara Laptop dan HP.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={onSyncNow} className="btn-theme-primary px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
                <RefreshCw className={`w-3.5 h-3.5 ${cloudSyncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                <span>Sinkronkan Sekarang</span>
              </button>
              {onConnectGoogleSync && !isFirebaseConnected && (
                <button
                  type="button"
                  onClick={onConnectGoogleSync}
                  disabled={!isOnline}
                  className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Cloud className="w-3.5 h-3.5" />
                  <span>Aktifkan Auto-Sync Google</span>
                </button>
              )}
              {onOpenMasterData && (
                <button
                  type="button"
                  onClick={onOpenMasterData}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>Master Data Google Sheets</span>
                </button>
              )}
              <button type="button" onClick={onSimulateConflict} className="px-3.5 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold">
                Uji Kontrol Konflik
              </button>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white/60 dark:bg-slate-900/50 space-y-3">
            <p className="text-xs font-semibold flex items-center gap-1.5">
              <Database className="w-4 h-4 text-blue-600" />
              <span>Backup & Restore Database Lokal</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={handleBackupDownload} className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1.5">
                <Download className="w-3.5 h-3.5" />
                <span>Backup JSON</span>
              </button>
              <label className="px-3.5 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Restore JSON</span>
                <input type="file" accept=".json,application/json" onChange={handleRestoreUpload} className="hidden" />
              </label>
              {currentUser.role === 'admin' && (
                <>
                  <button type="button" onClick={onResetSeed} className="px-3.5 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Data Awal</span>
                  </button>
                  {onClearAllData && (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAllData(true)}
                      className="px-3.5 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Kosongkan Semua Data</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </section>

        {/* Subject Configuration */}
        {currentUser.role === 'admin' && (
          <section className="glass-surface rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Pengaturan Mata Pelajaran
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                {db.school.subjects.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearSubjects(true)}
                    className="px-3 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Kosongkan Mapel</span>
                  </button>
                )}
                {onSyncSubjectsFromTeachers && (
                  <button
                    type="button"
                    onClick={onSyncSubjectsFromTeachers}
                    className="px-3 py-1.5 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 theme-accent-text" />
                    <span>Sinkronkan dari Data Guru</span>
                  </button>
                )}
              </div>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                aria-label="Tambah mata pelajaran baru"
                value={newSubject}
                onChange={(e) => setNewSubject(e.target.value)}
                placeholder="Nama mata pelajaran baru..."
                className="flex-1 px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  const trimmed = newSubject.trim();
                  if (!trimmed || db.school.subjects.includes(trimmed)) return;
                  onUpdateSubjects([...db.school.subjects, trimmed]);
                  setNewSubject('');
                }}
                className="btn-theme-primary px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah</span>
              </button>
            </div>
            <div className="divide-y divide-slate-200/60 dark:divide-slate-700/50 max-h-56 overflow-y-auto">
              {db.school.subjects.length === 0 ? (
                <p className="py-4 text-xs text-slate-500 dark:text-slate-400">
                  Belum ada mata pelajaran. Tambahkan di sini atau tambahkan guru baru pada menu Data Guru.
                </p>
              ) : (
                db.school.subjects.map((subj) => (
                  <div key={subj} className="py-2 flex items-center justify-between text-sm">
                    <span>{subj}</span>
                    <button
                      type="button"
                      aria-label={`Hapus mata pelajaran ${subj}`}
                      onClick={() => onUpdateSubjects(db.school.subjects.filter((s) => s !== subj))}
                      className="p-1.5 rounded-lg hover:bg-red-500/10 text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        )}



        {/* Android APK, Developer Certificate & PWA Distribution */}
        <section className="glass-surface rounded-2xl p-6 space-y-5 lg:col-span-2">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Smartphone className="w-5 h-5 theme-accent-text" />
                <span>Aplikasi Android (.APK), Sertifikat Developer &amp; Distribusi HP</span>
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                Pasang langsung sebagai aplikasi mandiri (PWA Offline), buat sertifikat developer permanen, dan sebarkan link atau file installer APK resmi ke semua pengguna HP.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <PWAInstallButton />
              {typeof window !== 'undefined' && window.self !== window.top && (
                <a
                  href={window.location.origin}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2.5 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-white dark:hover:bg-slate-800 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 theme-accent-text" />
                  <span>Buka Tab Penuh</span>
                </a>
              )}
            </div>
          </div>

          <AppCertificateAndDistributionPanel
            currentUser={currentUser}
            school={db.school}
            onNotify={onNotify}
          />

          <div className="grid grid-cols-1 gap-4">
            {NATIVE_BUILD_TARGETS.map((target) => (
              <div
                key={target.id}
                className="rounded-xl p-4 bg-white/60 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/60 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold theme-accent-text flex items-center gap-1.5">
                      <Smartphone className="w-4 h-4" />
                      <span>{target.platformLabel}</span>
                    </span>
                    <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded theme-accent-soft whitespace-nowrap shrink-0">
                      {target.packageFormat}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {target.runtimeLabel}
                  </p>
                  <pre className="mt-2 p-2.5 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] whitespace-pre-wrap break-words leading-relaxed">
                    {target.commands.join('\n')}
                  </pre>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Output: <span className="font-mono">{target.outputHint}</span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyTextToClipboard(target.commands.join('\n'));
                    if (ok) {
                      setCopiedTarget(target.id);
                      setTimeout(() => setCopiedTarget(null), 2000);
                      onNotify?.('Perintah build disalin ke clipboard.', 'info');
                    } else {
                      onNotify?.('Salin otomatis diblokir browser. Blok perintah lalu tekan Ctrl+C.', 'error');
                    }
                  }}
                  className="w-full sm:w-fit py-2 px-4 rounded-lg border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  {copiedTarget === target.id ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedTarget === target.id ? 'Perintah Disalin' : 'Salin Perintah Build Android (.APK)'}</span>
                </button>
              </div>
            ))}
          </div>
        </section>

        {currentUser.role === 'admin' && (
          <GitHubIntegrationCard db={db} onRestoreJson={onRestoreJson} />
        )}

        {/* About App */}
        <section className="glass-surface rounded-2xl p-6 space-y-2 lg:col-span-2">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Tentang Aplikasi
          </h2>
          <p className="text-sm font-semibold text-blue-700 dark:text-blue-300">
            GURU ADMIN PRO · Aplikasi Administrasi Guru SMA
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Mendukung manajemen sekolah multiuser (Admin & Guru), identitas sekolah & kop laporan resmi, absensi sekali klik, penilaian berbobot dinamis, pusat perangkat pembelajaran DOCX/PDF, import/export Excel & CSV, serta sinkronisasi offline-first dan Firebase Firestore.
          </p>
        </section>
      </div>

      {/* Confirm Clear Subjects Modal */}
      {confirmClearSubjects && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Kosongkan Daftar Mata Pelajaran?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Seluruh daftar mata pelajaran sekolah ({db.school.subjects.length} mapel) akan dikosongkan.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmClearSubjects(false)} className="px-4 py-2 rounded-xl border text-sm">
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClearSubjects(false);
                  onUpdateSubjects([]);
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold"
              >
                Ya, Kosongkan Mapel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Clear All Database Records Modal */}
      {confirmClearAllData && onClearAllData && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-red-600 dark:text-red-400">
              Kosongkan Seluruh Data Sekolah?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Seluruh data guru, kelas, wali kelas, siswa, absensi, nilai, perangkat ajar, mata pelajaran, notifikasi, dan riwayat aktivitas akan dikosongkan. Akun aktif Anda (<span className="font-semibold">{currentUser.fullName}</span>) tetap dipertahankan.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmClearAllData(false)} className="px-4 py-2 rounded-xl border text-sm">
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClearAllData(false);
                  onClearAllData();
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold"
              >
                Ya, Kosongkan Semua Data
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
