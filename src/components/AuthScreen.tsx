import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import { Check, Download, ExternalLink, Eye, EyeOff, GraduationCap, KeyRound, Lock, LogIn, Mail, Moon, Share2, ShieldCheck, Sun, UserPlus } from 'lucide-react';
import type { AppDatabase, AppThemeId, UserAccount, UserRole } from '../types';
import { DEFAULT_GURU_PERMISSIONS, findUserByIdentifier, generateSalt, hashPassword, validatePortalUser, verifyUserPassword } from '../utils/auth';
import { generateInternalId } from '../utils/calculations';
import { copyTextToClipboard } from '../utils/clipboard';
import { tryParseJsonResponse } from '../utils/http';
import { APP_THEMES } from '../utils/themes';
import { APP_VARIANT } from '../config/appVariant';
import {
  getLastGoogleRedirectError,
  isEmbeddedIframe,
  isUnauthorizedDomainError,
  signInWithGoogleFirebaseWithFallback,
  waitForGoogleRedirectOrCurrentUser,
} from '../lib/firebase';
import { ensureFirebaseUserMembership, fetchFullSchoolFromFirestore } from '../lib/firebaseSync';
import { PWAInstallButton } from './PWAInstallButton';

const PENDING_GOOGLE_ROLE_KEY = 'guru_admin_pro_pending_google_role_v1';

interface AuthScreenProps {
  db: AppDatabase;
  isDark: boolean;
  appTheme: AppThemeId;
  onToggleTheme: () => void;
  onChangeAppTheme: (theme: AppThemeId) => void;
  onLoginSuccess: (user: UserAccount, remember: boolean) => void;
  onRegisterUser: (user: UserAccount) => void;
  onResetPasswordRequest: (userId: string, newHash: string, newSalt: string) => void;
  onApplySyncedDb?: (nextDb: AppDatabase, source: 'firebase' | 'sheets' | 'restore') => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  db,
  isDark,
  appTheme,
  onToggleTheme,
  onChangeAppTheme,
  onLoginSuccess,
  onRegisterUser,
  onResetPasswordRequest,
  onApplySyncedDb,
}) => {
  const [portalRole, setPortalRole] = useState<UserRole>('guru');
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSelectPortalRole = (role: UserRole) => {
    setPortalRole(role);
    setMode('login');
    setIdentifier('');
    setPassword('');
    setErrorMsg('');
    setSuccessMsg('');
  };

  // Registration state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regNip, setRegNip] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regCode, setRegCode] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');

  // Forgot password state
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');

  // Public mobile distribution state
  const [publicApkUrl, setPublicApkUrl] = useState<string | null>(null);
  const [publicCertSha256, setPublicCertSha256] = useState<string | null>(null);
  const [sharedCopied, setSharedCopied] = useState(false);
  const [showOpenFullTab, setShowOpenFullTab] = useState(false);

  const latestDbRef = useRef(db);
  latestDbRef.current = db;
  const onLoginSuccessRef = useRef(onLoginSuccess);
  onLoginSuccessRef.current = onLoginSuccess;
  const onApplySyncedDbRef = useRef(onApplySyncedDb);
  onApplySyncedDbRef.current = onApplySyncedDb;

  const completeGoogleFirebaseLogin = useCallback(
    async (fbUser: FirebaseUser, targetRole: UserRole) => {
      const currentDb = latestDbRef.current;
      const emailNorm = (fbUser.email ?? '').trim().toLowerCase();

      let activeUsers = currentDb.users;
      try {
        const membership = await ensureFirebaseUserMembership(fbUser, currentDb.school.id, currentDb.users);
        if (membership.isAdmin || membership.isActiveMember) {
          const remote = await fetchFullSchoolFromFirestore(
            currentDb.school.id,
            currentDb,
            fbUser,
            membership.isAdmin,
          );
          if (remote.exists) {
            activeUsers = remote.database.users;
            onApplySyncedDbRef.current?.(remote.database, 'firebase');
          }
        }
      } catch {
        // Fallback to local users if offline or cloud not initialized yet
      }

      const existing =
        activeUsers.find(
          (u) => u.email.trim().toLowerCase() === emailNorm && u.role === targetRole
        ) ??
        activeUsers.find((u) => u.email.trim().toLowerCase() === emailNorm);

      const portalCheck = validatePortalUser(existing, targetRole);
      if (!portalCheck.ok) {
        setErrorMsg(
          portalCheck.reason === 'not-found'
            ? `Email Google (${fbUser.email || '-'}) belum terdaftar sebagai ${
                targetRole === 'admin' ? 'Akun Admin' : 'Akun Guru'
              } di database sekolah.`
            : portalCheck.message
        );
        return;
      }
      onLoginSuccessRef.current(portalCheck.user, true);
    },
    [],
  );

  useEffect(() => {
    let active = true;
    const pendingRoleRaw =
      typeof window !== 'undefined' ? sessionStorage.getItem(PENDING_GOOGLE_ROLE_KEY) : null;
    if (!pendingRoleRaw && typeof window !== 'undefined' && isEmbeddedIframe()) {
      return;
    }

    void (async () => {
      try {
        const recoveredUser = await waitForGoogleRedirectOrCurrentUser();
        const redirectErr = getLastGoogleRedirectError();
        if (typeof window !== 'undefined') {
          sessionStorage.removeItem(PENDING_GOOGLE_ROLE_KEY);
        }
        if (!active) return;
        if (!recoveredUser) {
          if (pendingRoleRaw && redirectErr) {
            if (isUnauthorizedDomainError(redirectErr)) {
              const host = typeof window !== 'undefined' ? window.location.hostname : '';
              setErrorMsg(
                `Domain "${host || 'aplikasi ini'}" belum terdaftar di Authorized Domains Firebase Auth. Silakan masuk menggunakan form Email/NIP dan kata sandi Anda di bawah.`
              );
            } else {
              const msg = redirectErr instanceof Error ? redirectErr.message : '';
              if (msg) setErrorMsg(msg);
            }
          }
          return;
        }
        const targetRole: UserRole = pendingRoleRaw === 'admin' ? 'admin' : 'guru';
        setPortalRole(targetRole);
        setBusy(true);
        await completeGoogleFirebaseLogin(recoveredUser, targetRole);
      } catch (err) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : '';
        if (msg) setErrorMsg(msg);
      } finally {
        if (active) setBusy(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [completeGoogleFirebaseLogin]);

  useEffect(() => {
    let active = true;
    fetch('/api/public/distribution', { cache: 'no-store' })
      .then((r) =>
        tryParseJsonResponse<{
          effectiveDownloadUrl?: string | null;
          sha256Fingerprint?: string | null;
        }>(r),
      )
      .then((data) => {
        if (!active || !data) return;
        setPublicApkUrl(data.effectiveDownloadUrl || null);
        setPublicCertSha256(data.sha256Fingerprint || null);
      })
      .catch(() => {
        // Ignore offline errors
      });
    return () => {
      active = false;
    };
  }, []);

  const handleShareAppLink = async () => {
    const shareUrl = typeof window !== 'undefined' ? window.location.origin : '/';
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'GURU ADMIN PRO',
          text: 'Pasang aplikasi GURU ADMIN PRO di HP Anda:',
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    const ok = await copyTextToClipboard(shareUrl);
    if (ok) {
      setSharedCopied(true);
      setTimeout(() => setSharedCopied(false), 2000);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    if (!identifier.trim() || !password) {
      setErrorMsg('Masukkan Email / NIP / Nomor HP dan kata sandi Anda.');
      return;
    }

    setBusy(true);
    try {
      const candidate = findUserByIdentifier(db.users, identifier, portalRole);
      const portalCheck = validatePortalUser(candidate, portalRole);
      if (!portalCheck.ok) {
        setErrorMsg(portalCheck.message);
        return;
      }
      const valid = await verifyUserPassword(portalCheck.user, password);
      if (!valid) {
        setErrorMsg('Kata sandi salah. Pastikan huruf besar dan kecil sesuai atau hubungi Admin sekolah.');
        return;
      }
      onLoginSuccess(portalCheck.user, remember);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Terjadi kesalahan saat memverifikasi akun.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!regName.trim() || !regEmail.trim() || !regPhone.trim() || !regPassword) {
      setErrorMsg('Nama lengkap, Email, Nomor HP, dan Password wajib diisi.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(regEmail.trim())) {
      setErrorMsg('Format alamat email tidak valid.');
      return;
    }
    if (regPassword.length < 6) {
      setErrorMsg('Kata sandi minimal 6 karakter.');
      return;
    }
    if (regPassword !== regConfirm) {
      setErrorMsg('Konfirmasi kata sandi tidak cocok.');
      return;
    }
    if (regCode.trim().toUpperCase() !== db.school.invitationCode.trim().toUpperCase()) {
      setErrorMsg('Kode undangan sekolah salah. Hubungi Administrator sekolah untuk mendapatkan kode resmi.');
      return;
    }
    if (findUserByIdentifier(db.users, regEmail) || (regNip.trim() && findUserByIdentifier(db.users, regNip))) {
      setErrorMsg('Email atau NIP sudah terdaftar di sistem sekolah.');
      return;
    }

    setBusy(true);
    try {
      const salt = generateSalt();
      const passwordHash = await hashPassword(regPassword, salt);
      const now = new Date().toISOString();
      const newUser: UserAccount = {
        id: generateInternalId('USR'),
        fullName: regName.trim(),
        email: regEmail.trim().toLowerCase(),
        nip: regNip.trim(),
        phone: regPhone.trim(),
        username: regEmail.trim().split('@')[0],
        role: 'guru',
        status: 'pending',
        passwordHash,
        passwordSalt: salt,
        permissions: DEFAULT_GURU_PERMISSIONS,
        createdAt: now,
        updatedAt: now,
      };
      onRegisterUser(newUser);
      setSuccessMsg('Pendaftaran berhasil dikirim! Akun Anda berstatus Menunggu Persetujuan Admin.');
      setRegName('');
      setRegEmail('');
      setRegNip('');
      setRegPhone('');
      setRegCode('');
      setRegPassword('');
      setRegConfirm('');
      setMode('login');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengirim pendaftaran.');
    } finally {
      setBusy(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const user = findUserByIdentifier(db.users, forgotIdentifier, 'guru');
      if (!user) {
        setErrorMsg('Akun Guru dengan Email / NIP / No HP tersebut tidak ditemukan.');
        return;
      }
      if (user.role !== 'guru') {
        setErrorMsg('Reset sandi mandiri hanya berlaku untuk Akun Guru. Hubungi Administrator utama untuk reset akun Admin.');
        return;
      }
      if (forgotNewPassword.length < 6) {
        setErrorMsg('Password baru minimal 6 karakter.');
        return;
      }
      const salt = generateSalt();
      const hash = await hashPassword(forgotNewPassword, salt);
      onResetPasswordRequest(user.id, hash, salt);
      setSuccessMsg('Password Guru berhasil diatur ulang. Silakan login menggunakan password baru Anda.');
      setForgotIdentifier('');
      setForgotNewPassword('');
      setMode('login');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui kata sandi.');
    }
  };

  const handleGoogleLogin = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setShowOpenFullTab(false);
    setBusy(true);
    let isRedirecting = false;
    try {
      if (typeof window !== 'undefined') {
        sessionStorage.setItem(PENDING_GOOGLE_ROLE_KEY, portalRole);
      }
      const outcome = await signInWithGoogleFirebaseWithFallback();
      if (outcome.status === 'redirecting') {
        isRedirecting = true;
        setSuccessMsg('Mengalihkan ke halaman masuk Google...');
        return;
      }
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem(PENDING_GOOGLE_ROLE_KEY);
      }
      await completeGoogleFirebaseLogin(outcome.user, portalRole);
    } catch (err) {
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem(PENDING_GOOGLE_ROLE_KEY);
      }
      const rawMsg = err instanceof Error ? err.message : '';
      if (rawMsg.includes('apk-webview-google-blocked')) {
        setErrorMsg(
          'Login Google langsung di dalam aplikasi APK diblokir oleh kebijakan keamanan browser/WebView perangkat. Silakan masuk menggunakan form Email/NIP dan kata sandi Anda di bawah, atau buka aplikasi Web/PWA di Chrome HP untuk masuk dengan Google.'
        );
      } else if (
        rawMsg.includes('iframe-google-blocked') ||
        (isEmbeddedIframe() &&
          (isUnauthorizedDomainError(err) ||
            rawMsg.includes('popup-blocked') ||
            rawMsg.includes('operation-not-supported')))
      ) {
        setShowOpenFullTab(true);
        setErrorMsg(
          'Login Google tidak dapat dibuka di dalam tampilan pratinjau/iframe. Ketuk "Buka di Tab Browser Penuh" di bawah, atau masuk menggunakan form Email/NIP dan kata sandi Anda.'
        );
      } else if (isUnauthorizedDomainError(err)) {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setErrorMsg(
          `Domain "${host || 'aplikasi ini'}" belum terdaftar di Authorized Domains Firebase Auth Console. Silakan masuk menggunakan form Email/NIP dan kata sandi Anda di bawah (sinkronisasi data tetap bisa memakai Mode Bridge Apps Script), atau tambahkan domain ini di Firebase Console > Authentication > Settings > Authorized domains.`
        );
      } else if (
        rawMsg.includes('popup-blocked') ||
        rawMsg.includes('operation-not-supported') ||
        rawMsg.includes('cancelled-popup-request') ||
        rawMsg.includes('web-storage-unsupported')
      ) {
        setErrorMsg(
          'Browser HP memblokir popup/redirect Login Google. Izinkan popup & pengalihan untuk situs ini atau masuk menggunakan form Email/NIP dan kata sandi Anda.'
        );
      } else if (rawMsg.includes('popup-closed-by-user')) {
        setErrorMsg('Login Google dibatalkan. Anda tetap dapat masuk menggunakan email/NIP dan kata sandi.');
      } else {
        setErrorMsg(rawMsg || 'Login Google gagal. Silakan masuk menggunakan kata sandi akun Anda.');
      }
    } finally {
      if (!isRedirecting) {
        setBusy(false);
      }
    }
  };

  const fullTabUrl =
    typeof window !== 'undefined' && /^https?:\/\//i.test(window.location.href)
      ? window.location.href
      : null;

  return (
    <div className="min-h-screen flex flex-col justify-between p-4 sm:p-8">
      <div className="max-w-6xl w-full mx-auto flex items-center justify-between">
        <div className="flex items-center gap-3">
          {db.school.logoUrl && (
            <img
              src={db.school.logoUrl}
              alt={`Logo ${db.school.name || 'Sekolah'}`}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover bg-white border border-white/60 shadow-sm"
            />
          )}
          <div>
            <span className="font-display font-bold text-lg text-slate-900 dark:text-white tracking-tight">
              {APP_VARIANT.appName}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap justify-end">
          <div className="hidden sm:flex items-center gap-1.5 glass-surface px-2.5 py-1.5 rounded-xl" role="radiogroup" aria-label="Pilih tema warna">
            {APP_THEMES.map((theme) => (
              <button
                key={theme.id}
                type="button"
                role="radio"
                aria-checked={appTheme === theme.id}
                aria-label={`Tema ${theme.name}`}
                title={theme.name}
                onClick={() => onChangeAppTheme(theme.id)}
                className={`w-4 h-4 rounded-full transition-transform cursor-pointer border border-white/80 ${
                  appTheme === theme.id ? 'scale-125 ring-2 ring-slate-800 dark:ring-white' : 'opacity-75 hover:opacity-100'
                }`}
                style={{ background: `linear-gradient(135deg, ${theme.previewFrom}, ${theme.previewTo})` }}
              />
            ))}
          </div>
          <PWAInstallButton compact />
          {publicApkUrl && (
            <a
              href={publicApkUrl}
              title={publicCertSha256 ? `Unduh APK Resmi (SHA-256: ${publicCertSha256})` : 'Unduh APK Android Resmi'}
              className="glass-surface px-3 py-2 rounded-xl text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5 hover:bg-white/90 dark:hover:bg-slate-800/80 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Unduh APK</span>
            </a>
          )}
          <button
            type="button"
            onClick={handleShareAppLink}
            aria-label="Bagikan link aplikasi ke HP lain"
            className="glass-surface px-3 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 hover:bg-white/90 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
          >
            {sharedCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Share2 className="w-3.5 h-3.5 theme-accent-text" />}
            <span className="hidden sm:inline">{sharedCopied ? 'Link Disalin' : 'Bagikan'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
            className="glass-surface px-3.5 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-2 hover:bg-white/90 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 theme-accent-text" />}
            <span>{isDark ? 'Mode Terang' : 'Mode Gelap'}</span>
          </button>
        </div>
      </div>

      <main className="max-w-5xl w-full mx-auto my-6 sm:my-8 grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-stretch">
        <section className="lg:col-span-5 glass-surface rounded-3xl p-5 sm:p-8 flex flex-col justify-between">
          <div className="space-y-6">
            <div className="flex items-center gap-4">
              {db.school.logoUrl && (
                <img
                  src={db.school.logoUrl}
                  alt={`Logo ${db.school.name || 'Sekolah'}`}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-2xl object-cover bg-white p-1 border border-blue-100 dark:border-slate-700 shadow-sm"
                />
              )}
              <div>
                <p className="text-xs font-medium text-blue-700 dark:text-blue-300">
                  {db.school.level || 'SMA'} · {db.school.status} · NPSN {db.school.npsn || '-'}
                </p>
                <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white leading-tight">
                  {db.school.name || 'Nama Sekolah Belum Diisi'}
                </h1>
              </div>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Platform administrasi guru SMA terpadu untuk pengelolaan absensi sekali klik, penilaian akademik berbobot dinamis, perangkat pembelajaran, dan pelaporan resmi ber-kop sekolah.
            </p>

            <div className="space-y-3 pt-2 border-t border-slate-200/70 dark:border-slate-700/60 text-sm text-slate-700 dark:text-slate-200">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Tahun Pelajaran</span>
                <span className="font-semibold tabular-nums">{db.school.activeYear}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Semester Aktif</span>
                <span className="font-semibold">{db.school.activeSemester}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Kode Undangan Guru</span>
                <span className="font-mono font-semibold text-blue-700 dark:text-blue-300">
                  {db.school.invitationCode}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-200/70 dark:border-slate-700/60 space-y-2">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Pemisahan Portal Akun Sekolah
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Pilih <strong>Akun Guru</strong> untuk absensi, penilaian, perangkat ajar &amp; laporan, atau <strong>Akun Admin</strong> untuk manajemen user, data induk &amp; pengaturan sistem.
            </p>
          </div>
        </section>

        <section className="lg:col-span-7 glass-surface rounded-3xl p-5 sm:p-8 min-w-0">
          {/* Portal Switcher: Akun Guru vs Akun Admin */}
          <div
            role="tablist"
            aria-label="Pilih Portal Akun"
            className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-800/80 mb-4"
          >
            <button
              type="button"
              role="tab"
              aria-selected={portalRole === 'guru'}
              onClick={() => handleSelectPortalRole('guru')}
              className={`px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                portalRole === 'guru'
                  ? 'btn-theme-primary shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <GraduationCap className="w-4 h-4 shrink-0" />
              <span>Akun Guru</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={portalRole === 'admin'}
              onClick={() => handleSelectPortalRole('admin')}
              className={`px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                portalRole === 'admin'
                  ? 'btn-theme-primary shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Akun Admin</span>
            </button>
          </div>

          {portalRole === 'guru' && (
            <div
              role="tablist"
              aria-label="Mode akses akun guru"
              className="flex flex-wrap sm:flex-nowrap items-center gap-0.5 sm:gap-2 p-1 rounded-xl bg-slate-200/60 dark:bg-slate-800/70 mb-6 w-full sm:w-fit max-w-full"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => {
                  setMode('login');
                  setErrorMsg('');
                }}
                className={`flex-auto sm:flex-initial px-1.5 sm:px-4 py-2 rounded-lg text-[11px] sm:text-xs font-semibold text-center transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                Masuk Akun
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => {
                  setMode('register');
                  setErrorMsg('');
                }}
                className={`flex-auto sm:flex-initial px-1.5 sm:px-4 py-2 rounded-lg text-[11px] sm:text-xs font-semibold text-center transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'register'
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                Daftar Guru Baru
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'forgot'}
                onClick={() => {
                  setMode('forgot');
                  setErrorMsg('');
                }}
                className={`flex-auto sm:flex-initial px-1.5 sm:px-4 py-2 rounded-lg text-[11px] sm:text-xs font-semibold text-center transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'forgot'
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                Lupa Password
              </button>
            </div>
          )}

          {errorMsg && (
            <div role="alert" className="mb-4 rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-sm text-red-700 dark:text-red-300 space-y-2.5">
              <p>{errorMsg}</p>
              {showOpenFullTab && fullTabUrl && (
                <a
                  href={fullTabUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Buka di Tab Browser Penuh</span>
                </a>
              )}
            </div>
          )}
          {successMsg && (
            <div role="status" className="mb-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
              {successMsg}
            </div>
          )}

          {(portalRole === 'admin' || mode === 'login') && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  {portalRole === 'admin' ? 'Masuk Akun Administrator' : 'Masuk Akun Guru'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {portalRole === 'admin'
                    ? 'Khusus Administrator sekolah untuk mengelola data induk, user, serta pengaturan aplikasi.'
                    : 'Gunakan Email, NIP, atau Nomor HP Guru yang telah disetujui oleh Admin sekolah.'}
                </p>
              </div>

              <div>
                <label htmlFor="login-identifier" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  {portalRole === 'admin' ? 'Username / Email / NIP Admin' : 'Email Guru / NIP / Nomor HP'}
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-identifier"
                    type="text"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={
                      portalRole === 'admin'
                        ? 'Masukkan username / email admin'
                        : 'nama@sekolah.sch.id / NIP / 0812...'
                    }
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  Kata Sandi
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi"
                    className="w-full pl-10 pr-11 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Ingat sesi login</span>
                </label>
              </div>

              <div className="pt-2 space-y-3">
                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={busy}
                  className="w-full py-3 px-4 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-900 dark:text-white border border-slate-300/80 dark:border-slate-700 text-sm font-bold flex items-center justify-center gap-3 transition-shadow shadow-sm cursor-pointer"
                >
                  <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"/>
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.13 0-5.78-2.11-6.73-4.96H1.15v3.14C3.15 21.32 7.23 24 12 24z"/>
                    <path fill="#FBBC05" d="M5.27 14.24c-.25-.72-.38-1.49-.38-2.24s.13-1.52.38-2.24V6.62H1.15C.42 8.12 0 9.8 0 12s.42 3.88 1.15 5.38l4.12-3.14z"/>
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.23 0 3.15 2.68 1.15 6.62l4.12 3.14c.95-2.85 3.6-4.96 6.73-4.96z"/>
                  </svg>
                  <span>
                    {portalRole === 'admin'
                      ? 'Masuk dengan Google (Akun Admin)'
                      : 'Masuk dengan Google (Akun Guru)'}
                  </span>
                </button>

                <div className="relative flex py-1 items-center">
                  <div className="flex-grow border-t border-slate-300 dark:border-slate-700"></div>
                  <span className="flex-shrink mx-4 text-xs text-slate-500 dark:text-slate-400 font-medium">atau dengan password</span>
                  <div className="flex-grow border-t border-slate-300 dark:border-slate-700"></div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="btn-theme-primary w-full py-2.5 px-4 rounded-xl disabled:opacity-60 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>
                    {busy
                      ? 'Memverifikasi...'
                      : portalRole === 'admin'
                      ? 'Masuk sebagai Admin'
                      : 'Masuk sebagai Guru'}
                  </span>
                </button>
              </div>
            </form>
          )}

          {portalRole === 'guru' && mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  Pendaftaran Guru Baru
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Akun baru memerlukan persetujuan Administrator sekolah sebelum dapat mengakses data.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Nama Lengkap *
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Nama & gelar"
                    className="w-full px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Email *
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="guru@sekolah.sch.id"
                    className="w-full px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-nip" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    NIP (Opsional)
                  </label>
                  <input
                    id="reg-nip"
                    type="text"
                    value={regNip}
                    onChange={(e) => setRegNip(e.target.value)}
                    placeholder="Kosongkan jika belum ada"
                    className="w-full px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="reg-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Nomor HP *
                  </label>
                  <input
                    id="reg-phone"
                    type="tel"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="0812xxxxxxxx"
                    className="w-full px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="reg-pass" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Password *
                  </label>
                  <input
                    id="reg-pass"
                    type="password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="reg-confirm" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Konfirmasi Password *
                  </label>
                  <input
                    id="reg-confirm"
                    type="password"
                    value={regConfirm}
                    onChange={(e) => setRegConfirm(e.target.value)}
                    placeholder="Ulangi password"
                    className="w-full px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="reg-code" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Kode Undangan Sekolah *
                </label>
                <input
                  id="reg-code"
                  type="text"
                  value={regCode}
                  onChange={(e) => setRegCode(e.target.value)}
                  placeholder="Masukkan kode undangan dari Admin sekolah"
                  className="w-full px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <UserPlus className="w-4 h-4" />
                <span>Daftar &amp; Ajukan Persetujuan</span>
              </button>
            </form>
          )}

          {portalRole === 'guru' && mode === 'forgot' && (
            <form onSubmit={handleForgotSubmit} className="space-y-4">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  Atur Ulang Kata Sandi
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Masukkan Email, NIP, atau Nomor HP akun Anda untuk menyetel password baru.
                </p>
              </div>
              <div>
                <label htmlFor="forgot-id" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Email / NIP / Nomor HP
                </label>
                <input
                  id="forgot-id"
                  type="text"
                  value={forgotIdentifier}
                  onChange={(e) => setForgotIdentifier(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                />
              </div>
              <div>
                <label htmlFor="forgot-pass" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Password Baru
                </label>
                <input
                  id="forgot-pass"
                  type="password"
                  value={forgotNewPassword}
                  onChange={(e) => setForgotNewPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <KeyRound className="w-4 h-4" />
                <span>Simpan Password Baru</span>
              </button>
            </form>
          )}
        </section>
      </main>

      <footer className="max-w-6xl w-full mx-auto text-center text-xs text-slate-500 dark:text-slate-400">
        GURU ADMIN PRO · {db.school.name || 'Nama Sekolah Belum Diisi'} · Tahun Pelajaran {db.school.activeYear}
      </footer>
    </div>
  );
};
