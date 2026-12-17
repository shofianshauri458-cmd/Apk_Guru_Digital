import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Database,
  RefreshCw,
  Server,
  ShieldAlert,
  Smartphone,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  APP_VARIANT,
  clearDevDiagnostics,
  getDevDiagnostics,
  readNativeAppFlavor,
  recordDevDiagnostic,
  subscribeDevDiagnostics,
  type DevDiagnosticEntry,
  type NativeAppVariantInfo,
} from '../config/appVariant';
import { getDatabaseStatus, type DatabaseStatusInfo } from '../lib/firebase';

interface DeveloperToolsViewProps {
  onResetSandboxDb: () => void;
  notify: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

interface ServerHealthState {
  status: 'idle' | 'loading' | 'ok' | 'error';
  httpStatus?: number;
  latencyMs?: number;
  message: string;
  serverTime?: string;
  uptimeSeconds?: number;
  nodeVersion?: string;
  environmentMode?: string;
  checks?: {
    githubOAuthConfigured: boolean;
    productionDatabaseIsolated: boolean;
    secretsRedacted: boolean;
  };
}

export const DeveloperToolsView: React.FC<DeveloperToolsViewProps> = ({
  onResetSandboxDb,
  notify,
}) => {
  const [nativeInfo, setNativeInfo] = useState<NativeAppVariantInfo | null>(null);
  const [dbStatus, setDbStatus] = useState<DatabaseStatusInfo | null>(null);
  const [checkingDb, setCheckingDb] = useState(false);
  const [serverHealth, setServerHealth] = useState<ServerHealthState>({
    status: 'idle',
    message: 'Belum diuji pada sesi ini.',
  });
  const [logs, setLogs] = useState<DevDiagnosticEntry[]>(() => getDevDiagnostics());
  const [levelFilter, setLevelFilter] = useState<'all' | 'error' | 'warn' | 'info'>('all');

  const refreshDatabaseStatus = async () => {
    setCheckingDb(true);
    try {
      const status = await getDatabaseStatus();
      setDbStatus(status);
      recordDevDiagnostic(
        'info',
        'DbStatusCheck',
        `Mode database: ${status.mode}, key=${status.storageDbKey}, prodBlocked=${status.productionDatabaseBlocked}`,
      );
    } finally {
      setCheckingDb(false);
    }
  };

  const checkServerConnection = async () => {
    setServerHealth({ status: 'loading', message: 'Memeriksa endpoint /api/dev/health...' });
    const started = performance.now();
    try {
      const resp = await fetch('/api/dev/health', {
        headers: {
          'x-app-flavor': APP_VARIANT.flavor,
        },
      });
      const latencyMs = Math.round(performance.now() - started);
      if (!resp.ok) {
        const errPayload = (await resp.json().catch(() => ({}))) as { error?: string };
        const msg = errPayload.error || `Server menolak pemeriksaan (HTTP ${resp.status}).`;
        recordDevDiagnostic('warn', 'ServerHealth', msg);
        setServerHealth({
          status: 'error',
          httpStatus: resp.status,
          latencyMs,
          message: msg,
        });
        return;
      }

      const data = (await resp.json()) as {
        ok: boolean;
        serverTime: string;
        uptimeSeconds: number;
        nodeVersion: string;
        environmentMode: string;
        checks: {
          githubOAuthConfigured: boolean;
          productionDatabaseIsolated: boolean;
          secretsRedacted: boolean;
        };
      };
      recordDevDiagnostic(
        'info',
        'ServerHealth',
        `Koneksi server OK (${latencyMs} ms, mode=${data.environmentMode}).`,
      );
      setServerHealth({
        status: 'ok',
        httpStatus: resp.status,
        latencyMs,
        message: 'Server merespons normal dan isolasi produksi aktif.',
        serverTime: data.serverTime,
        uptimeSeconds: data.uptimeSeconds,
        nodeVersion: data.nodeVersion,
        environmentMode: data.environmentMode,
        checks: data.checks,
      });
    } catch (err) {
      const latencyMs = Math.round(performance.now() - started);
      const msg = err instanceof Error ? err.message : 'Gagal terhubung ke server backend.';
      recordDevDiagnostic('error', 'ServerHealth', msg);
      setServerHealth({
        status: 'error',
        latencyMs,
        message: msg,
      });
    }
  };

  useEffect(() => {
    void readNativeAppFlavor().then((info) => {
      setNativeInfo(info);
      if (info) {
        recordDevDiagnostic(
          'info',
          'NativeBridge',
          `Android BuildConfig terdeteksi: flavor=${info.flavor}, id=${info.applicationId}, v${info.versionName} (${info.versionCode})`,
        );
      }
    });
    void refreshDatabaseStatus();
    return subscribeDevDiagnostics(() => {
      setLogs(getDevDiagnostics());
    });
  }, []);

  const filteredLogs = logs.filter((entry) =>
    levelFilter === 'all' ? true : entry.level === levelFilter,
  );

  const handleCopyLogs = async () => {
    const text = filteredLogs
      .map((l) => `[${l.timestamp}] [${l.level.toUpperCase()}] [${l.source}] ${l.message}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text || 'Tidak ada log diagnostik.');
      notify('Log diagnostik tersanitasi disalin ke clipboard.', 'info');
    } catch {
      notify('Gagal menyalin log diagnostik.', 'error');
    }
  };

  return (
    <div className="space-y-6 animate-glass-enter">
      {/* Isolation Banner */}
      <div className="glass-surface rounded-2xl p-5 border border-amber-400/50 bg-amber-50/70 dark:bg-amber-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300 shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display font-bold text-base text-slate-900 dark:text-white">
              Developer Tools — {APP_VARIANT.appName}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
              Varian pengembang ini berjalan terisolasi pada Application ID{' '}
              <code className="font-mono font-semibold">{APP_VARIANT.applicationId}</code>.
              Akses ke database produksi sekolah diblokir secara permanen.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            onResetSandboxDb();
            recordDevDiagnostic('info', 'SandboxReset', 'Database pengujian lokal dikembalikan ke data seed.');
          }}
          className="px-3.5 py-2 rounded-xl border border-amber-400/70 bg-white/80 dark:bg-slate-900/70 text-xs font-semibold text-amber-800 dark:text-amber-200 hover:brightness-105 cursor-pointer shrink-0"
        >
          Reset Database Uji
        </button>
      </div>

      {/* Top Diagnostic Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* 1. App Version & Flavor Info */}
        <section className="glass-surface rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-4 h-4 theme-accent-text" />
            <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white">
              Informasi Versi & Varian
            </h3>
          </div>
          <dl className="space-y-2 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">Nama Aplikasi</dt>
              <dd className="font-semibold text-slate-900 dark:text-white">{APP_VARIANT.appName}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">Flavor Aktif</dt>
              <dd className="font-mono font-semibold text-amber-600 dark:text-amber-300">
                {nativeInfo?.flavor || APP_VARIANT.flavor}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">Application ID</dt>
              <dd className="font-mono text-slate-800 dark:text-slate-200 truncate">
                {nativeInfo?.applicationId || APP_VARIANT.applicationId}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">Versi Aplikasi</dt>
              <dd className="font-mono text-slate-800 dark:text-slate-200">
                v{nativeInfo?.versionName || APP_VARIANT.appVersion}
                {nativeInfo ? ` (code ${nativeInfo.versionCode})` : ' (Web)'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400">Runtime Bridge</dt>
              <dd className="text-slate-800 dark:text-slate-200">
                {nativeInfo ? 'Android Capacitor Kotlin' : 'Web Browser / PWA'}
              </dd>
            </div>
          </dl>
        </section>

        {/* 2. Server Connectivity Check */}
        <section className="glass-surface rounded-2xl p-5 space-y-3 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Server className="w-4 h-4 theme-accent-text" />
                <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                  Koneksi Server Backend
                </h3>
              </div>
              {serverHealth.status === 'ok' && (
                <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {serverHealth.latencyMs} ms
                </span>
              )}
              {serverHealth.status === 'error' && (
                <span className="text-[11px] font-semibold text-red-600 dark:text-red-400 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Gagal
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">{serverHealth.message}</p>
            {serverHealth.status === 'ok' && (
              <dl className="space-y-1.5 text-xs pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Node Runtime</dt>
                  <dd className="font-mono text-slate-800 dark:text-slate-200">
                    {serverHealth.nodeVersion}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Uptime Server</dt>
                  <dd className="font-mono text-slate-800 dark:text-slate-200">
                    {serverHealth.uptimeSeconds} detik
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">OAuth GitHub</dt>
                  <dd className="text-slate-800 dark:text-slate-200">
                    {serverHealth.checks?.githubOAuthConfigured ? 'Terkonfigurasi' : 'Belum Diatur'}
                  </dd>
                </div>
              </dl>
            )}
          </div>
          <button
            type="button"
            onClick={checkServerConnection}
            disabled={serverHealth.status === 'loading'}
            className="w-full px-3.5 py-2 rounded-xl btn-theme-primary text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>{serverHealth.status === 'loading' ? 'Memeriksa...' : 'Uji Koneksi Server'}</span>
          </button>
        </section>

        {/* 3. Database Isolation Status Check */}
        <section className="glass-surface rounded-2xl p-5 space-y-3 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Database className="w-4 h-4 theme-accent-text" />
                <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                  Status Database Uji
                </h3>
              </div>
              {dbStatus?.productionDatabaseBlocked && (
                <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                  Terisolasi
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {dbStatus?.label || 'Memuat status isolasi database...'}
            </p>
            {dbStatus && (
              <dl className="space-y-1.5 text-xs pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">DB Produksi</dt>
                  <dd className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {dbStatus.productionDatabaseBlocked ? 'Diblokir Aman' : 'Aktif'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Storage Lokal</dt>
                  <dd className="font-mono text-slate-800 dark:text-slate-200 truncate">
                    {dbStatus.storageDbKey}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Firestore Uji</dt>
                  <dd className="font-mono text-slate-800 dark:text-slate-200 truncate">
                    {dbStatus.firestoreDatabaseId || 'Sandbox Lokal'}
                  </dd>
                </div>
              </dl>
            )}
          </div>
          <button
            type="button"
            onClick={refreshDatabaseStatus}
            disabled={checkingDb}
            className="w-full px-3.5 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 bg-white/70 dark:bg-slate-900/70 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingDb ? 'animate-spin' : ''}`} />
            <span>{checkingDb ? 'Memeriksa...' : 'Periksa Status Database'}</span>
          </button>
        </section>
      </div>

      {/* 4. Sanitized Error & Diagnostic Log */}
      <section className="glass-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Terminal className="w-4 h-4 theme-accent-text" />
            <div>
              <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                Log Error & Diagnostik (Tersanitasi)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Token, kata sandi, API key, email, dan nomor identitas otomatis disensor ([REDACTED]).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <select
              aria-label="Filter level log diagnostik"
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value as 'all' | 'error' | 'warn' | 'info')}
              className="px-2.5 py-1.5 rounded-xl border border-slate-300/70 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 text-xs"
            >
              <option value="all">Semua Level ({logs.length})</option>
              <option value="error">Error</option>
              <option value="warn">Peringatan</option>
              <option value="info">Info</option>
            </select>
            <button
              type="button"
              onClick={() =>
                recordDevDiagnostic(
                  'info',
                  'SelfTest',
                  'Uji sensor log: Bearer tok_test_123 email=demo@sman1.sch.id password=rahasia',
                )
              }
              className="px-3 py-1.5 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold hover:bg-white/70 dark:hover:bg-slate-800/70 cursor-pointer"
            >
              Uji Redaksi Log
            </button>
            <button
              type="button"
              onClick={handleCopyLogs}
              className="px-3 py-1.5 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-white/70 dark:hover:bg-slate-800/70 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Salin</span>
            </button>
            <button
              type="button"
              onClick={() => {
                clearDevDiagnostics();
                notify('Log diagnostik dibersihkan.', 'info');
              }}
              className="px-3 py-1.5 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Bersihkan</span>
            </button>
          </div>
        </div>

        <div className="rounded-xl bg-slate-950 text-slate-100 p-3.5 font-mono text-[11px] max-h-72 overflow-y-auto space-y-1.5 border border-slate-800">
          {filteredLogs.length === 0 ? (
            <p className="text-slate-400">Belum ada catatan diagnostik pada filter ini.</p>
          ) : (
            filteredLogs.map((entry) => (
              <div key={entry.id} className="leading-relaxed break-words">
                <span className="text-slate-500">[{entry.timestamp.slice(11, 19)}]</span>{' '}
                <span
                  className={
                    entry.level === 'error'
                      ? 'text-red-400 font-semibold'
                      : entry.level === 'warn'
                        ? 'text-amber-300 font-semibold'
                        : 'text-sky-300 font-semibold'
                  }
                >
                  [{entry.level.toUpperCase()}]
                </span>{' '}
                <span className="text-emerald-300">[{entry.source}]</span>{' '}
                <span>{entry.message}</span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
