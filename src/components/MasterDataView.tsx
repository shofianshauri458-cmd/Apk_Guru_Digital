import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  Cloud,
  Code2,
  Copy,
  Database,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  Laptop,
  Link2,
  PlusCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Unlink,
} from 'lucide-react';
import type { CloudSyncStatus } from '../hooks/useAppDatabase';
import type { AppDatabase, MasterSheetBinding, UserAccount } from '../types';
import {
  clearWorkspaceAccessToken,
  consumeGoogleRedirectResult,
  formatGoogleAuthErrorMessage,
  getLastGoogleRedirectError,
  getWorkspaceAccessToken,
  getWorkspaceUserEmail,
  isUnauthorizedDomainError,
  signInWithGoogleWorkspaceWithFallback,
  subscribeFirebaseAuth,
} from '../lib/firebase';
import {
  ALL_MASTER_TAB_NAMES,
  buildSafeSpreadsheetUrl,
  createMasterSpreadsheet,
  detectDeviceLabel,
  extractSpreadsheetId,
  findMasterSpreadsheet,
  generateMasterAppsScriptCode,
  getSpreadsheetMetadata,
  isSafeSpreadsheetUrl,
  isValidAppsScriptWebAppUrl,
  loadStoredMasterBinding,
  MASTER_SPREADSHEET_NAME,
  pullMasterDatabaseFromSheet,
  pullMasterViaAppsScript,
  pushMasterDatabaseToSheet,
  pushMasterViaAppsScript,
  saveStoredMasterBinding,
  testAppsScriptConnection,
  WorkspaceApiError,
} from '../lib/googleSheetsMaster';

interface MasterDataViewProps {
  db: AppDatabase;
  currentUser: UserAccount;
  isOnline: boolean;
  isFirebaseConnected?: boolean;
  firebaseUserEmail?: string | null;
  cloudSyncStatus?: CloudSyncStatus;
  onConnectGoogleSync?: () => void;
  onRestoreJson: (jsonText: string) => boolean;
  onSyncLogged?: (action: string) => void;
  notify: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

type ConfirmActionType = 'create' | 'push' | 'pull' | null;
type SyncTabMode = 'oauth' | 'apps-script';

const GoogleSignInButton: React.FC<{ onClick: () => void; disabled?: boolean; label?: string }> = ({
  onClick,
  disabled,
  label = 'Sign in with Google',
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className="gsi-material-button"
  >
    <div className="gsi-material-button-state" />
    <div className="gsi-material-button-content-wrapper">
      <div className="gsi-material-button-icon">
        <svg
          version="1.1"
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 48 48"
          style={{ display: 'block' }}
        >
          <path
            fill="#EA4335"
            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
          />
          <path
            fill="#4285F4"
            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
          />
          <path
            fill="#FBBC05"
            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
          />
          <path
            fill="#34A853"
            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
          />
          <path fill="none" d="M0 0h48v48H0z" />
        </svg>
      </div>
      <span className="gsi-material-button-contents">{label}</span>
      <span style={{ display: 'none' }}>{label}</span>
    </div>
  </button>
);

export const MasterDataView: React.FC<MasterDataViewProps> = ({
  db,
  currentUser,
  isOnline,
  isFirebaseConnected = false,
  firebaseUserEmail = null,
  cloudSyncStatus = 'idle',
  onConnectGoogleSync,
  onRestoreJson,
  onSyncLogged,
  notify,
}) => {
  const initialBinding = loadStoredMasterBinding();
  const [googleEmail, setGoogleEmail] = useState<string | null>(() => getWorkspaceUserEmail());
  const [accessToken, setAccessToken] = useState<string | null>(() => getWorkspaceAccessToken());
  const [binding, setBinding] = useState<MasterSheetBinding | null>(initialBinding);
  const [syncTab, setSyncTab] = useState<SyncTabMode>(
    initialBinding?.syncMode === 'apps-script' ? 'apps-script' : 'oauth'
  );
  const [manualInput, setManualInput] = useState('');
  const [webAppUrlInput, setWebAppUrlInput] = useState(initialBinding?.webAppUrl ?? '');
  const [showScriptGuide, setShowScriptGuide] = useState(false);
  const [domainBlockedHost, setDomainBlockedHost] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedBridgeUrl, setCopiedBridgeUrl] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedHost, setCopiedHost] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmActionType>(null);

  const deviceLabel = detectDeviceLabel();
  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';

  useEffect(() => {
    const unsubscribe = subscribeFirebaseAuth((fbUser) => {
      setGoogleEmail(fbUser?.email ?? getWorkspaceUserEmail());
      setAccessToken(getWorkspaceAccessToken());
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (sessionStorage.getItem('guru_admin_pro_pending_workspace_sync_v1') !== '1') return;

    let active = true;
    void (async () => {
      try {
        const redirectedUser = await consumeGoogleRedirectResult();
        const redirectErr = getLastGoogleRedirectError();
        sessionStorage.removeItem('guru_admin_pro_pending_workspace_sync_v1');
        if (!active) return;

        const freshToken = getWorkspaceAccessToken();
        if (freshToken) {
          const resolvedEmail = redirectedUser?.email ?? getWorkspaceUserEmail();
          setGoogleEmail(resolvedEmail);
          setAccessToken(freshToken);
          notify(
            `Terhubung dengan Google (${resolvedEmail ?? 'Akun Google'}).`,
            'success'
          );
          const found = await findMasterSpreadsheet(freshToken, MASTER_SPREADSHEET_NAME);
          if (active && found) {
            setBinding({ ...found, syncMode: 'oauth' });
            saveStoredMasterBinding({ ...found, syncMode: 'oauth' });
            notify(`Master Spreadsheet "${found.spreadsheetTitle}" ditemukan dan ditautkan.`, 'info');
          }
        } else if (redirectErr) {
          if (isUnauthorizedDomainError(redirectErr)) {
            setDomainBlockedHost(currentHost || 'domain-ini');
          }
          const friendlyMsg = formatGoogleAuthErrorMessage(redirectErr);
          setErrorMsg(friendlyMsg);
          notify(friendlyMsg, 'error');
        }
      } catch (err) {
        if (!active) return;
        const friendlyMsg = formatGoogleAuthErrorMessage(err);
        setErrorMsg(friendlyMsg);
        notify(friendlyMsg, 'error');
      }
    })();

    return () => {
      active = false;
    };
  }, [currentHost, notify]);

  const persistBinding = (next: MasterSheetBinding | null) => {
    setBinding(next);
    saveStoredMasterBinding(next);
    if (next?.webAppUrl) {
      setWebAppUrlInput(next.webAppUrl);
    }
  };

  const handleApiError = (err: unknown, fallbackMsg: string) => {
    if (err instanceof WorkspaceApiError && err.status === 401) {
      clearWorkspaceAccessToken();
      setAccessToken(null);
    }
    const msg = err instanceof Error ? err.message : fallbackMsg;
    setErrorMsg(msg);
    notify(msg, 'error');
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setDomainBlockedHost(null);
    setBusyAction('auth');
    let isRedirecting = false;
    try {
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('guru_admin_pro_pending_workspace_sync_v1', '1');
      }
      const outcome = await signInWithGoogleWorkspaceWithFallback();
      if (outcome.status === 'redirecting') {
        isRedirecting = true;
        notify('Mengalihkan ke halaman izin Google Drive & Sheets...', 'info');
        return;
      }
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('guru_admin_pro_pending_workspace_sync_v1');
      }
      const resolvedEmail = outcome.email ?? getWorkspaceUserEmail();
      setGoogleEmail(resolvedEmail);
      setAccessToken(outcome.accessToken);
      notify(
        `Terhubung dengan Google (${resolvedEmail ?? 'Akun Google'})${outcome.authVia === 'gis' ? ' via OAuth Langsung' : ''}.`,
        'success'
      );

      const found = await findMasterSpreadsheet(outcome.accessToken, MASTER_SPREADSHEET_NAME);
      if (found) {
        persistBinding({ ...found, syncMode: 'oauth' });
        notify(`Master Spreadsheet "${found.spreadsheetTitle}" ditemukan dan ditautkan.`, 'info');
      }
    } catch (err) {
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('guru_admin_pro_pending_workspace_sync_v1');
      }
      if (isUnauthorizedDomainError(err)) {
        setDomainBlockedHost(currentHost || 'domain-ini');
      }
      const friendlyMsg = formatGoogleAuthErrorMessage(err);
      setErrorMsg(friendlyMsg);
      notify(friendlyMsg, 'error');
    } finally {
      if (!isRedirecting) {
        setBusyAction(null);
      }
    }
  };

  const handleConnectAppsScript = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const trimmed = webAppUrlInput.trim();
    if (!isValidAppsScriptWebAppUrl(trimmed)) {
      setErrorMsg(
        'URL Web App Apps Script tidak valid. Tempel link lengkap yang berawalan https://script.google.com/macros/s/... dan berakhiran /exec.'
      );
      return;
    }

    setBusyAction('bridge-test');
    try {
      const connectedBinding = await testAppsScriptConnection(trimmed);
      persistBinding(connectedBinding);
      setDomainBlockedHost(null);
      notify(
        `Berhasil terhubung ke Master Spreadsheet "${connectedBinding.spreadsheetTitle}" via Bridge Apps Script!`,
        'success'
      );
    } catch (err) {
      handleApiError(err, 'Gagal menghubungkan ke Web App Google Apps Script.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyAppsScriptCode = async () => {
    try {
      await navigator.clipboard?.writeText(generateMasterAppsScriptCode());
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2500);
      notify('Kode Bridge Apps Script (Code.gs) berhasil disalin!', 'success');
    } catch {
      notify('Gagal menyalin otomatis. Silakan buka panduan kode dan salin manual.', 'error');
    }
  };

  const handleSearchExistingMaster = async () => {
    if (!accessToken) return;
    setErrorMsg('');
    setBusyAction('search');
    try {
      const found = await findMasterSpreadsheet(accessToken, MASTER_SPREADSHEET_NAME);
      if (found) {
        persistBinding({ ...found, syncMode: 'oauth' });
        notify(`Master Spreadsheet "${found.spreadsheetTitle}" berhasil ditemukan.`, 'success');
      } else {
        notify(
          `Belum ditemukan file "${MASTER_SPREADSHEET_NAME}" di Google Drive akun ini. Anda dapat membuat baru atau menautkan lewat URL.`,
          'info'
        );
      }
    } catch (err) {
      handleApiError(err, 'Gagal mencari Master Spreadsheet di Google Drive.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleBindByUrlOrId = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const extractedId = extractSpreadsheetId(manualInput);
    if (!extractedId) {
      setErrorMsg('URL atau ID Google Spreadsheet tidak valid. Tempel link lengkap Google Sheets atau ID spreadsheet-nya.');
      return;
    }

    if (!accessToken) {
      const nextBinding: MasterSheetBinding = {
        spreadsheetId: extractedId,
        spreadsheetTitle: MASTER_SPREADSHEET_NAME,
        spreadsheetUrl: buildSafeSpreadsheetUrl(extractedId),
        syncMode: 'oauth',
      };
      persistBinding(nextBinding);
      setManualInput('');
      notify('ID Spreadsheet disimpan. Klik "Sign in with Google" atau gunakan Mode Bridge Apps Script untuk sinkronisasi.', 'info');
      return;
    }

    setBusyAction('bind');
    try {
      const meta = await getSpreadsheetMetadata(accessToken, extractedId);
      const nextBinding: MasterSheetBinding = {
        spreadsheetId: meta.spreadsheetId,
        spreadsheetTitle: meta.properties?.title || MASTER_SPREADSHEET_NAME,
        spreadsheetUrl: buildSafeSpreadsheetUrl(meta.spreadsheetId),
        syncMode: 'oauth',
      };
      persistBinding(nextBinding);
      setManualInput('');
      notify(`Terhubung ke spreadsheet "${nextBinding.spreadsheetTitle}".`, 'success');
    } catch (err) {
      handleApiError(err, 'Gagal memverifikasi Google Spreadsheet tersebut.');
    } finally {
      setBusyAction(null);
    }
  };

  const executeConfirmedCreate = async () => {
    setConfirmAction(null);
    if (!accessToken) return;
    setErrorMsg('');
    setBusyAction('create');
    try {
      const created = await createMasterSpreadsheet(accessToken, MASTER_SPREADSHEET_NAME);
      const pushed = await pushMasterDatabaseToSheet(accessToken, created.spreadsheetId, db, deviceLabel);
      persistBinding({
        spreadsheetId: created.spreadsheetId,
        spreadsheetTitle: pushed.spreadsheetTitle,
        spreadsheetUrl: pushed.spreadsheetUrl,
        lastPushedAt: pushed.syncedAt,
        deviceLabel,
        syncMode: 'oauth',
      });
      onSyncLogged?.(`Membuat & mengirim Master Data ke Google Spreadsheet (${pushed.spreadsheetTitle})`);
      notify('Master Spreadsheet baru berhasil dibuat dan seluruh data langsung tersinkron!', 'success');
    } catch (err) {
      handleApiError(err, 'Gagal membuat Master Spreadsheet baru.');
    } finally {
      setBusyAction(null);
    }
  };

  const executeConfirmedPush = async () => {
    setConfirmAction(null);
    if (!binding) return;
    const isBridge = binding.syncMode === 'apps-script' && Boolean(binding.webAppUrl);
    if (!isBridge && !accessToken) return;

    setErrorMsg('');
    setBusyAction('push');
    try {
      if (isBridge && binding.webAppUrl) {
        const pushed = await pushMasterViaAppsScript(binding.webAppUrl, db, deviceLabel);
        persistBinding({
          ...binding,
          spreadsheetId: pushed.spreadsheetId,
          spreadsheetTitle: pushed.spreadsheetTitle,
          spreadsheetUrl: pushed.spreadsheetUrl,
          lastPushedAt: pushed.syncedAt,
          deviceLabel,
          syncMode: 'apps-script',
          webAppUrl: binding.webAppUrl,
        });
        onSyncLogged?.(`Mengirim seluruh Master Data via Bridge Apps Script dari ${deviceLabel}`);
        notify('Seluruh data berhasil dikirim ke Master Google Spreadsheet!', 'success');
      } else if (accessToken) {
        const pushed = await pushMasterDatabaseToSheet(accessToken, binding.spreadsheetId, db, deviceLabel);
        persistBinding({
          ...binding,
          spreadsheetTitle: pushed.spreadsheetTitle,
          spreadsheetUrl: pushed.spreadsheetUrl,
          lastPushedAt: pushed.syncedAt,
          deviceLabel,
          syncMode: 'oauth',
        });
        onSyncLogged?.(`Mengirim seluruh Master Data ke Google Spreadsheet dari ${deviceLabel}`);
        notify('Seluruh data berhasil dikirim & diperbarui di Master Google Spreadsheet!', 'success');
      }
    } catch (err) {
      handleApiError(err, 'Gagal mengirim Master Data ke Google Spreadsheet.');
    } finally {
      setBusyAction(null);
    }
  };

  const executeConfirmedPull = async () => {
    setConfirmAction(null);
    if (!binding) return;
    const isBridge = binding.syncMode === 'apps-script' && Boolean(binding.webAppUrl);
    if (!isBridge && !accessToken) return;

    setErrorMsg('');
    setBusyAction('pull');
    try {
      const pulled =
        isBridge && binding.webAppUrl
          ? await pullMasterViaAppsScript(binding.webAppUrl)
          : await pullMasterDatabaseFromSheet(accessToken as string, binding.spreadsheetId);

      const ok = onRestoreJson(pulled.jsonText);
      if (ok) {
        const now = new Date().toISOString();
        const pulledSpreadsheetId =
          'spreadsheetId' in pulled && typeof pulled.spreadsheetId === 'string' && pulled.spreadsheetId
            ? pulled.spreadsheetId
            : binding.spreadsheetId;
        persistBinding({
          ...binding,
          spreadsheetId: pulledSpreadsheetId,
          spreadsheetTitle: pulled.spreadsheetTitle,
          spreadsheetUrl: pulled.spreadsheetUrl || binding.spreadsheetUrl,
          lastPulledAt: now,
          deviceLabel: pulled.deviceLabel ?? binding.deviceLabel,
        });
        onSyncLogged?.(`Menarik seluruh Master Data dari Google Spreadsheet ke ${deviceLabel}`);
        notify('Seluruh data perangkat ini berhasil disinkronkan dari Master Google Spreadsheet!', 'success');
      }
    } catch (err) {
      handleApiError(err, 'Gagal mengambil Master Data dari Google Spreadsheet.');
    } finally {
      setBusyAction(null);
    }
  };

  const summaryItems = [
    { label: 'Identitas Sekolah', count: 1, detail: db.school.name },
    { label: 'Data Guru', count: db.teachers.length, detail: 'Pendidik & Mapel' },
    { label: 'Data Kelas', count: db.classes.length, detail: 'Rombel X, XI, XII' },
    { label: 'Wali Kelas', count: db.waliKelasHistory.length, detail: 'Aktif & Riwayat' },
    { label: 'Data Siswa', count: db.students.length, detail: 'Induk & Rombel' },
    { label: 'Absensi Siswa', count: db.attendance.length, detail: 'Kehadiran H/S/I/A/T' },
    { label: 'Nilai Siswa', count: db.grades.length, detail: 'NH1-3, PTS, PAS' },
    { label: 'Perangkat Ajar', count: db.lessonDocuments.length, detail: 'Modul, Prota, RPP' },
    { label: 'Pengguna Sistem', count: db.users.length, detail: 'Admin & Guru' },
  ];

  const hasValidToken = Boolean(accessToken);
  const isAppsScriptConnected = Boolean(binding?.syncMode === 'apps-script' && binding.webAppUrl);
  const canSyncNow = Boolean(binding && (isAppsScriptConnected || hasValidToken));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <Database className="w-6 h-6 theme-accent-text" />
            <span>Master Data Google Spreadsheet</span>
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Satu pusat Master Data untuk semua entitas sekolah agar HP dan Laptop terhubung ke satu Google Spreadsheet yang sama.
          </p>
        </div>

        <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl glossy-v4-well text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0">
          {deviceLabel.includes('HP') ? (
            <Smartphone className="w-4 h-4 theme-accent-text" />
          ) : (
            <Laptop className="w-4 h-4 theme-accent-text" />
          )}
          <span>Perangkat Aktif: {deviceLabel}</span>
          <span className="text-slate-400">·</span>
          <span className={isOnline ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600'}>
            {isOnline ? 'Online' : 'Offline'}
          </span>
        </div>
      </div>

      {/* Real-Time Cloud Auto-Sync Banner (Windows/Laptop <-> HP) */}
      <section className="glossy-v4-panel rounded-2xl p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4 border border-emerald-500/25">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 flex items-center justify-center shrink-0">
            <Cloud className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                Auto-Sync Cloud Real-Time (Laptop / Windows ↔ HP)
              </h2>
              <span
                className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold ${
                  isFirebaseConnected
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                }`}
              >
                {!isOnline
                  ? 'Mode Offline'
                  : cloudSyncStatus === 'syncing'
                  ? 'Menyimpan Perubahan...'
                  : isFirebaseConnected
                  ? 'Otomatis Aktif'
                  : 'Belum Terhubung Google'}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {isFirebaseConnected
                ? `Terhubung sebagai ${firebaseUserEmail ?? 'Akun Google'}. Setiap perubahan data di Laptop otomatis tersimpan ke cloud dan langsung muncul di HP tanpa perlu tarik data manual dari Google Sheets.`
                : 'Klik hubungkan akun Google agar perubahan data di Windows/Laptop langsung otomatis tersimpan dan tampil real-time di HP dengan akun sekolah yang sama.'}
            </p>
          </div>
        </div>

        {onConnectGoogleSync && !isFirebaseConnected && (
          <button
            type="button"
            onClick={onConnectGoogleSync}
            disabled={!isOnline}
            className="btn-theme-primary px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 shrink-0 disabled:opacity-50 cursor-pointer"
          >
            <Cloud className="w-4 h-4" />
            <span>Aktifkan Auto-Sync Google</span>
          </button>
        )}
      </section>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-2xl bg-red-500/10 border border-red-500/30 px-4 py-3.5 text-sm text-red-700 dark:text-red-300 space-y-2.5"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{errorMsg}</span>
          </div>

          {domainBlockedHost && (
            <div className="pl-7 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSyncTab('apps-script');
                  setShowScriptGuide(true);
                  setErrorMsg('');
                }}
                className="btn-theme-primary px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>Gunakan Mode Bridge Apps Script (Bebas Error Domain)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(domainBlockedHost);
                  setCopiedHost(true);
                  setTimeout(() => setCopiedHost(false), 2000);
                  notify(`Hostname "${domainBlockedHost}" disalin untuk didaftarkan di Firebase Auth.`, 'info');
                }}
                className="glossy-v4-well px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 text-slate-800 dark:text-slate-100 cursor-pointer"
              >
                {copiedHost ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>Salin Domain: {domainBlockedHost}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Step 1 & Step 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 glossy-v4-panel rounded-2xl p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              1. Koneksi Google Spreadsheet (HP & Laptop)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
              Pilih metode koneksi untuk menghubungkan HP dan Laptop ke satu Google Spreadsheet yang sama.
            </p>
          </div>

          {/* Connection Mode Switcher */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl glossy-v4-well">
            <button
              type="button"
              onClick={() => setSyncTab('oauth')}
              className={`py-2 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                syncTab === 'oauth'
                  ? 'btn-theme-primary shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Login Google OAuth</span>
            </button>
            <button
              type="button"
              onClick={() => setSyncTab('apps-script')}
              className={`py-2 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                syncTab === 'apps-script'
                  ? 'btn-theme-primary shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>Bridge Apps Script</span>
            </button>
          </div>

          {syncTab === 'oauth' ? (
            <>
              {!hasValidToken ? (
                <div className="p-4 rounded-xl theme-accent-soft border space-y-3">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {googleEmail
                      ? `Akun ${googleEmail} perlu otorisasi ulang Google Sheets & Drive untuk sesi browser ini.`
                      : 'Hubungkan akun Google Anda untuk akses langsung ke Google Drive & Spreadsheet.'}
                  </p>
                  <GoogleSignInButton
                    onClick={handleGoogleSignIn}
                    disabled={busyAction !== null || !isOnline}
                    label={busyAction === 'auth' ? 'Menghubungkan...' : 'Sign in with Google'}
                  />
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    Jika muncul kendala <span className="font-mono">auth/unauthorized-domain</span> di HP, Laptop, atau aplikasi APK Android, beralihlah ke tab{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setSyncTab('apps-script');
                        setShowScriptGuide(true);
                      }}
                      className="font-semibold theme-accent-text hover:underline cursor-pointer"
                    >
                      Bridge Apps Script
                    </button>{' '}
                    yang bebas batas domain.
                  </p>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                        Google Sheets & Drive Terhubung
                      </p>
                      <p className="text-xs text-slate-700 dark:text-slate-200 font-mono mt-0.5">
                        {googleEmail ?? 'Akun Google Aktif'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      disabled={busyAction !== null}
                      className="px-3 py-1.5 rounded-lg border border-emerald-500/40 text-xs font-semibold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/10 cursor-pointer"
                    >
                      Ganti Akun
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleSearchExistingMaster}
                      disabled={busyAction !== null || !isOnline}
                      className="glossy-v4-well px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Search className="w-3.5 h-3.5 theme-accent-text" />
                      <span>{busyAction === 'search' ? 'Mencari...' : 'Cari Master di Drive'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmAction('create')}
                      disabled={busyAction !== null || !isOnline}
                      className="btn-theme-primary px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                    >
                      <PlusCircle className="w-3.5 h-3.5" />
                      <span>Buat Master Baru</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Manual URL/ID Binding for Cross-Device Linking */}
              <form onSubmit={handleBindByUrlOrId} className="pt-4 border-t border-slate-200/70 dark:border-slate-700/60 space-y-2.5">
                <label htmlFor="master-sheet-url" className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Atau Tautkan Menggunakan Link / ID Google Spreadsheet
                </label>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Tempel link Google Sheets yang sudah ada agar perangkat ini mengarah ke file Master yang sama.
                </p>
                <div className="flex gap-2">
                  <input
                    id="master-sheet-url"
                    type="text"
                    value={manualInput}
                    onChange={(e) => setManualInput(e.target.value)}
                    placeholder="https://docs.google.com/spreadsheets/d/..."
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busyAction !== null}
                    className="btn-theme-primary px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Tautkan</span>
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 space-y-2">
                <div className="flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                      Direkomendasikan untuk HP, Laptop, APK &amp; Desktop
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      Menghubungkan seluruh perangkat ke satu Google Spreadsheet lewat Web App Apps Script tanpa terkena error <span className="font-mono">auth/unauthorized-domain</span>.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCopyAppsScriptCode}
                    className="glossy-v4-well px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 text-slate-800 dark:text-slate-100 cursor-pointer"
                  >
                    {copiedScript ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 theme-accent-text" />}
                    <span>{copiedScript ? 'Kode Disalin!' : 'Salin Kode Code.gs'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowScriptGuide((v) => !v)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold theme-accent-text hover:underline cursor-pointer"
                  >
                    {showScriptGuide ? 'Tutup Panduan' : 'Lihat Langkah Pasang (1 Menit)'}
                  </button>
                </div>
              </div>

              {showScriptGuide && (
                <ol className="p-3.5 rounded-xl glossy-v4-well list-decimal list-inside text-[11px] text-slate-700 dark:text-slate-300 space-y-1.5 leading-relaxed">
                  <li>Buat 1 Google Spreadsheet kosong di akun Google Anda (misal beri nama <strong>{MASTER_SPREADSHEET_NAME}</strong>).</li>
                  <li>Buka menu <strong>Ekstensi &rarr; Apps Script</strong>, hapus isi bawaan, lalu tempel kode hasil tombol <strong>Salin Kode Code.gs</strong>.</li>
                  <li>Klik <strong>Terapkan (Deploy) &rarr; Deployment baru &rarr; Jenis: Aplikasi Web</strong>.</li>
                  <li>Atur <strong>Jalankan sebagai: Saya (Me)</strong> dan <strong>Yang memiliki akses: Siapa saja (Anyone)</strong>, lalu klik Terapkan &amp; izinkan akses.</li>
                  <li>Salin <strong>URL Aplikasi Web (.../exec)</strong> lalu tempel di kolom bawah ini pada Laptop dan HP Anda.</li>
                </ol>
              )}

              <form onSubmit={handleConnectAppsScript} className="space-y-2.5">
                <label htmlFor="apps-script-webapp-url" className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                  URL Web App Google Apps Script (.../exec)
                </label>
                <input
                  id="apps-script-webapp-url"
                  type="url"
                  value={webAppUrlInput}
                  onChange={(e) => setWebAppUrlInput(e.target.value)}
                  placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                  className="w-full px-3 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs font-mono"
                />
                <button
                  type="submit"
                  disabled={busyAction !== null || !isOnline}
                  className="btn-theme-primary w-full py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {busyAction === 'bridge-test' ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Link2 className="w-3.5 h-3.5" />
                  )}
                  <span>{busyAction === 'bridge-test' ? 'Menguji Koneksi Bridge...' : 'Uji & Hubungkan ke Master Spreadsheet'}</span>
                </button>
              </form>
            </div>
          )}
        </section>

        {/* Step 2: Active Master Spreadsheet & Sync Controls */}
        <section className="lg:col-span-7 glossy-v4-panel rounded-2xl p-6 space-y-5 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  2. Status &amp; Sinkronisasi Master Spreadsheet
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  Semua tab terstruktur ({ALL_MASTER_TAB_NAMES.length} sheet) dikelola otomatis dalam satu file Master Google Spreadsheet.
                </p>
              </div>
              {binding && (
                <button
                  type="button"
                  onClick={() => {
                    persistBinding(null);
                    setWebAppUrlInput('');
                    notify('Tautan spreadsheet pada perangkat ini dilepas.', 'info');
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-300/70 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5 hover:bg-red-500/10 hover:text-red-600 cursor-pointer"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>Lepas Tautan</span>
                </button>
              )}
            </div>

            {binding ? (
              <div className="p-4 rounded-xl glossy-v4-well space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Spreadsheet Master Tertaut ·{' '}
                      <span className="font-semibold theme-accent-text">
                        {isAppsScriptConnected ? 'Mode Bridge Apps Script' : 'Mode Google OAuth'}
                      </span>
                    </p>
                    <p className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 truncate mt-0.5">
                      <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="truncate">{binding.spreadsheetTitle}</span>
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      ID: {binding.spreadsheetId}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 shrink-0">
                    {binding.webAppUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(binding.webAppUrl ?? '');
                          setCopiedBridgeUrl(true);
                          setTimeout(() => setCopiedBridgeUrl(false), 2000);
                          notify('URL Bridge Apps Script disalin. Tempel URL ini di HP/Laptop lain agar langsung terhubung!', 'info');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-white/70 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {copiedBridgeUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedBridgeUrl ? 'Bridge Disalin' : 'Salin Link Bridge'}</span>
                      </button>
                    )}

                    {binding.spreadsheetUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(binding.spreadsheetUrl);
                          setCopiedUrl(true);
                          setTimeout(() => setCopiedUrl(false), 2000);
                          notify('Link Master Spreadsheet disalin ke clipboard.', 'info');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-white/70 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedUrl ? 'Disalin' : 'Salin Link Sheets'}</span>
                      </button>
                    )}

                    {isSafeSpreadsheetUrl(binding.spreadsheetUrl) && (
                      <a
                        href={binding.spreadsheetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Buka Sheets</span>
                      </a>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/60 text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Terakhir Kirim (Push): </span>
                    <span className="font-mono font-semibold">
                      {binding.lastPushedAt
                        ? new Date(binding.lastPushedAt).toLocaleString('id-ID')
                        : 'Belum pernah'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Terakhir Ambil (Pull): </span>
                    <span className="font-mono font-semibold">
                      {binding.lastPulledAt
                        ? new Date(binding.lastPulledAt).toLocaleString('id-ID')
                        : 'Belum pernah'}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2">
                <FileSpreadsheet className="w-8 h-8 theme-accent-text mx-auto opacity-80" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Belum ada Master Spreadsheet yang ditautkan di perangkat ini
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Hubungkan lewat <strong>Login Google OAuth</strong> atau gunakan <strong>Bridge Apps Script</strong> di sebelah kiri agar HP dan Laptop langsung tersambung ke satu Spreadsheet.
                </p>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200/70 dark:border-slate-700/60 flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={() => setConfirmAction('push')}
              disabled={!canSyncNow || busyAction !== null || !isOnline}
              className="btn-theme-primary flex-1 py-3 px-4 rounded-xl disabled:opacity-50 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {busyAction === 'push' ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowUpFromLine className="w-4 h-4" />
              )}
              <span>{busyAction === 'push' ? 'Mengirim ke Sheets...' : 'Kirim Data ke Master Sheets'}</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmAction('pull')}
              disabled={!canSyncNow || busyAction !== null || !isOnline}
              className="flex-1 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {busyAction === 'pull' ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowDownToLine className="w-4 h-4" />
              )}
              <span>{busyAction === 'pull' ? 'Mengambil dari Sheets...' : 'Ambil Data dari Master Sheets'}</span>
            </button>
          </div>
        </section>
      </div>

      {/* Unified Master Data Entities Inventory */}
      <section className="glossy-v4-panel rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Cakupan Entitas dalam Satu Master Data
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Setiap kali Anda menekan Kirim Data, seluruh 9 modul data di bawah ini disinkronkan sekaligus ke tab-tab Google Spreadsheet ({currentUser.fullName}).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {summaryItems.map((item) => (
            <div
              key={item.label}
              className="glossy-v4-well rounded-xl p-3.5"
            >
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">{item.label}</p>
              <p className="font-mono text-2xl font-bold theme-accent-text mt-1 tabular-nums">
                {item.count}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{item.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Panduan Sinkron HP & Laptop */}
      <section className="glossy-v4-panel rounded-2xl p-6 space-y-2">
        <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
          Cara Kerja Auto-Sync Laptop / Windows &amp; HP
        </h2>
        <ol className="list-decimal list-inside text-xs text-slate-600 dark:text-slate-300 space-y-1.5 leading-relaxed">
          <li>
            <strong>Auto-Sync Real-Time (Utama):</strong> Masuk dengan Google pada Laptop/Windows dan HP. Setiap perubahan siswa, kelas, absensi, nilai, atau perangkat ajar otomatis disimpan dan langsung muncul di HP tanpa tombol ambil manual.
          </li>
          <li>
            <strong>Auto-Sync Google Sheets (Cadangan):</strong> Jika menautkan <strong>{MASTER_SPREADSHEET_NAME}</strong> via Google OAuth atau URL <strong>Bridge Apps Script</strong> yang sama di Laptop &amp; HP, sistem otomatis mengirim dan menarik perubahan di latar belakang setiap beberapa detik.
          </li>
          <li>
            Gunakan tombol <strong>Kirim Data</strong> atau <strong>Ambil Data</strong> kapan saja hanya jika ingin memaksa penyegaran atau ekspor ulang seluruh {ALL_MASTER_TAB_NAMES.length} tab spreadsheet.
          </li>
        </ol>
      </section>

      {/* Explicit Confirmation Modals before any Google Sheets / Local Database Mutation */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glossy-v4-panel max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              {confirmAction === 'create'
                ? 'Konfirmasi Buat Master Google Spreadsheet'
                : confirmAction === 'push'
                ? 'Konfirmasi Kirim Data ke Master Sheets'
                : 'Konfirmasi Ambil Data dari Master Sheets'}
            </h3>

            {confirmAction === 'create' && (
              <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <p>
                  Aplikasi akan membuat file Google Spreadsheet baru bernama{' '}
                  <strong>{MASTER_SPREADSHEET_NAME}</strong> di Google Drive akun{' '}
                  <span className="font-mono">{googleEmail ?? 'Anda'}</span> dan langsung mengisi seluruh data sekolah saat ini.
                </p>
                <p>
                  Total yang akan ditulis: {db.teachers.length} guru, {db.classes.length} kelas,{' '}
                  {db.students.length} siswa, {db.attendance.length} absensi, {db.grades.length} nilai,{' '}
                  {db.lessonDocuments.length} perangkat ajar.
                </p>
              </div>
            )}

            {confirmAction === 'push' && binding && (
              <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <p>
                  Seluruh tab pada spreadsheet <strong>{binding.spreadsheetTitle}</strong> akan diperbarui dengan data terbaru dari perangkat ini ({deviceLabel}):
                </p>
                <ul className="list-disc list-inside space-y-0.5 text-slate-700 dark:text-slate-200">
                  <li>{db.teachers.length} Data Guru &amp; {db.classes.length} Data Kelas</li>
                  <li>{db.students.length} Data Siswa &amp; {db.waliKelasHistory.length} Riwayat Wali Kelas</li>
                  <li>{db.attendance.length} Rekam Absensi &amp; {db.grades.length} Rekam Nilai</li>
                  <li>{db.lessonDocuments.length} Perangkat Ajar &amp; {db.users.length} Pengguna</li>
                </ul>
              </div>
            )}

            {confirmAction === 'pull' && binding && (
              <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <p>
                  Data pada perangkat ini ({deviceLabel}) akan diperbarui menggunakan snapshot Master Data dari spreadsheet{' '}
                  <strong>{binding.spreadsheetTitle}</strong>.
                </p>
                <p className="text-amber-700 dark:text-amber-300 font-semibold">
                  Pastikan perubahan lokal yang belum dikirim sudah dicadangkan sebelum menimpa database perangkat ini.
                </p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirmAction === 'create') void executeConfirmedCreate();
                  else if (confirmAction === 'push') void executeConfirmedPush();
                  else if (confirmAction === 'pull') void executeConfirmedPull();
                }}
                className={`px-4 py-2 rounded-xl text-white text-xs font-semibold cursor-pointer ${
                  confirmAction === 'pull' ? 'bg-emerald-600 hover:bg-emerald-700' : 'btn-theme-primary'
                }`}
              >
                {confirmAction === 'create'
                  ? 'Ya, Buat & Sinkronkan'
                  : confirmAction === 'push'
                  ? 'Ya, Kirim Sekarang'
                  : 'Ya, Ambil & Terapkan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
