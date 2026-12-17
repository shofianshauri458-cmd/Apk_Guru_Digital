import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  KeyRound,
  Lock,
  Share2,
  ShieldCheck,
  Smartphone,
  Unlock,
  Upload,
} from 'lucide-react';
import type { SchoolIdentity, UserAccount } from '../types';
import { buildAdiRegistrationTemplate, copyTextToClipboard } from '../utils/clipboard';
import { downloadBlob } from '../utils/documents';
import { parseJsonResponse, tryParseJsonResponse } from '../utils/http';
import { PWAInstallButton } from './PWAInstallButton';

export interface PublicDistributionInfo {
  packageId: string;
  appName: string;
  versionName: string;
  sha256Fingerprint: string | null;
  sha1Fingerprint: string | null;
  subject: string | null;
  alias: string | null;
  certificatePem: string | null;
  apkDownloadUrl: string | null;
  adiRegistrationProperties?: string | null;
  releaseNotes: string | null;
  updatedAt: string | null;
  hasDirectApkFile: boolean;
  localApkUrl: string | null;
  effectiveDownloadUrl: string | null;
  hasPublicCert: boolean;
  certificateUrl: string | null;
  assetLinksUrl: string;
  hasAdiRegistration?: boolean;
  adiRegistrationUrl?: string;
}

interface GeneratedCertBundle {
  packageId: string;
  format: string;
  alias: string;
  password?: string;
  keystoreBase64?: string;
  certificatePem: string | null;
  sha256Fingerprint: string | null;
  sha1Fingerprint: string | null;
  subject: string | null;
  validityDays?: number;
  assetLinksJson: unknown;
}

interface AdminLockStatus {
  envPasscodeConfigured: boolean;
  claimed: boolean;
  needsFirstRunClaim: boolean;
  authenticated: boolean;
}

interface AppCertificateAndDistributionPanelProps {
  currentUser: UserAccount;
  school: SchoolIdentity;
  onNotify?: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Gagal membaca file keystore.'));
    reader.readAsDataURL(file);
  });
}

export const AppCertificateAndDistributionPanel: React.FC<
  AppCertificateAndDistributionPanelProps
> = ({ currentUser, school, onNotify }) => {
  const [distribution, setDistribution] =
    useState<PublicDistributionInfo | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Admin certificate generator state
  const [orgName, setOrgName] = useState(school.name || 'SMAN 1 CILAMAYA');
  const [locality, setLocality] = useState(school.city || 'Karawang');
  const [stateName, setStateName] = useState(school.province || 'Jawa Barat');
  const [aliasInput, setAliasInput] = useState('guruadminpro');
  const [validityDays, setValidityDays] = useState('10000');
  const [customPassword, setCustomPassword] = useState('');
  const [showCustomPass, setShowCustomPass] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [certResult, setCertResult] = useState<GeneratedCertBundle | null>(null);
  const [showGeneratedPass, setShowGeneratedPass] = useState(false);
  const [certError, setCertError] = useState('');

  // Inspect existing keystore state
  const [inspectFile, setInspectFile] = useState<File | null>(null);
  const [inspectPassword, setInspectPassword] = useState('');
  const [showInspectPass, setShowInspectPass] = useState(false);
  const [inspectAlias, setInspectAlias] = useState('guruadminpro');
  const [inspecting, setInspecting] = useState(false);

  // ADI Ownership helper state
  const [adiSnippet, setAdiSnippet] = useState('');

  // Admin server publication auth & form state (Bearer token stored strictly in React memory)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminStatus, setAdminStatus] = useState<AdminLockStatus | null>(null);
  const [adminPasscode, setAdminPasscode] = useState('');
  const [showAdminPasscode, setShowAdminPasscode] = useState(false);
  const [adminAuthBusy, setAdminAuthBusy] = useState(false);
  const [adminAuthError, setAdminAuthError] = useState('');

  const [pubApkUrl, setPubApkUrl] = useState('');
  const [pubVersion, setPubVersion] = useState('1.0.0');
  const [pubSha256, setPubSha256] = useState('');
  const [pubSha1, setPubSha1] = useState('');
  const [pubSubject, setPubSubject] = useState('');
  const [pubAlias, setPubAlias] = useState('');
  const [pubCertPem, setPubCertPem] = useState('');
  const [pubAdiProps, setPubAdiProps] = useState('');
  const [pubNotes, setPubNotes] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [publishMsg, setPublishMsg] = useState('');
  const [publishError, setPublishError] = useState('');

  const isAdmin = currentUser.role === 'admin';
  const appUrl =
    typeof window !== 'undefined' ? window.location.origin : '';
  const isPrivatePreview =
    typeof window !== 'undefined' && /^ais-dev-/i.test(window.location.hostname);

  const loadDistribution = useCallback(async () => {
    try {
      const resp = await fetch('/api/public/distribution', {
        cache: 'no-store',
      });
      const data = await tryParseJsonResponse<PublicDistributionInfo>(resp);
      if (!data) return;
      setDistribution(data);
      setPubApkUrl(data.apkDownloadUrl || '');
      setPubVersion(data.versionName || '1.0.0');
      setPubSha256(data.sha256Fingerprint || '');
      setPubSha1(data.sha1Fingerprint || '');
      setPubSubject(data.subject || '');
      setPubAlias(data.alias || '');
      setPubCertPem(data.certificatePem || '');
      setPubAdiProps(data.adiRegistrationProperties || '');
      setPubNotes(data.releaseNotes || '');
    } catch {
      // Offline / static environment fallback
    }
  }, []);

  const loadAdminStatus = useCallback(
    async (tokenOverride?: string | null) => {
      if (!isAdmin) return;
      const effectiveToken = tokenOverride ?? adminToken;
      try {
        const resp = await fetch('/api/android/admin/status', {
          headers: effectiveToken
            ? { Authorization: `Bearer ${effectiveToken}` }
            : undefined,
        });
        const data = await tryParseJsonResponse<AdminLockStatus>(resp);
        if (!data) return;
        setAdminStatus(data);
      } catch {
        // Ignore offline errors
      }
    },
    [adminToken, isAdmin],
  );

  useEffect(() => {
    void loadDistribution();
    void loadAdminStatus();
  }, [loadDistribution, loadAdminStatus]);

  const copyText = async (key: string, text: string, label?: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
      if (label && onNotify) onNotify(`${label} disalin ke clipboard.`, 'info');
      return;
    }
    onNotify?.(
      'Browser memblokir salin otomatis. Klik langsung pada teks/kolom lalu tekan Ctrl+C (Salin).',
      'error',
    );
  };

  const handleShareApp = async () => {
    const shareTitle = 'GURU ADMIN PRO — Aplikasi Administrasi Guru';
    const shareText = distribution?.effectiveDownloadUrl
      ? `Pasang aplikasi GURU ADMIN PRO di HP Anda melalui link ini atau unduh APK resmi (${appUrl}/downloads/GURU-ADMIN-PRO.apk):`
      : 'Buka dan pasang aplikasi GURU ADMIN PRO langsung di HP Anda:';
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: appUrl,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await copyText('share-url', appUrl, 'Link aplikasi');
  };

  const handleGenerateCertificate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCertError('');
    if (customPassword.trim() && customPassword.trim().length < 8) {
      setCertError('Password keystore custom minimal 8 karakter (atau kosongkan untuk otomatis).');
      return;
    }
    setGenerating(true);
    try {
      const resp = await fetch('/api/android/certificate/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          alias: aliasInput.trim() || 'guruadminpro',
          password: customPassword.trim() || undefined,
          validityDays: Number(validityDays) || 10000,
          schoolName: orgName.trim() || 'SMAN 1 CILAMAYA',
          locality: locality.trim() || 'Karawang',
          state: stateName.trim() || 'Jawa Barat',
        }),
      });
      const data = await parseJsonResponse<
        GeneratedCertBundle & { error?: string }
      >(resp, {
        htmlFallbackMessage:
          'Server generator sertifikat (/api) tidak aktif pada mode hosting statis ini. Jalankan melalui server aplikasi penuh (npm run dev / npm start).',
      });
      if (!resp.ok) {
        setCertError(data.error || 'Gagal membuat sertifikat developer.');
        return;
      }
      setCertResult(data);
      setShowGeneratedPass(false);
      setPubSha256(data.sha256Fingerprint || '');
      setPubSha1(data.sha1Fingerprint || '');
      setPubSubject(data.subject || '');
      setPubAlias(data.alias || '');
      setPubCertPem(data.certificatePem || '');
      onNotify?.('Sertifikat developer permanen berhasil dibuat & disalin ke formulir publikasi!');
    } catch (err) {
      setCertError(
        err instanceof Error
          ? err.message
          : 'Tidak dapat terhubung ke server untuk membuat sertifikat.',
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleInspectKeystore = async (e: React.FormEvent) => {
    e.preventDefault();
    setCertError('');
    if (!inspectFile || !inspectPassword) {
      setCertError('Pilih file .keystore / .p12 dan masukkan passwordnya.');
      return;
    }
    setInspecting(true);
    try {
      const keystoreBase64 = await readFileAsBase64(inspectFile);
      const resp = await fetch('/api/android/certificate/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          keystoreBase64,
          password: inspectPassword,
          alias: inspectAlias.trim() || 'guruadminpro',
        }),
      });
      const data = await parseJsonResponse<
        GeneratedCertBundle & { error?: string }
      >(resp, {
        htmlFallbackMessage:
          'Server pemeriksa keystore (/api) tidak aktif pada mode hosting statis ini. Jalankan melalui server aplikasi penuh.',
      });
      if (!resp.ok) {
        setCertError(data.error || 'Gagal membaca sertifikat keystore.');
        return;
      }
      setCertResult({
        ...data,
        keystoreBase64,
        password: inspectPassword,
      });
      setInspectPassword('');
      setPubSha256(data.sha256Fingerprint || '');
      setPubSha1(data.sha1Fingerprint || '');
      setPubSubject(data.subject || '');
      setPubAlias(data.alias || '');
      setPubCertPem(data.certificatePem || '');
      onNotify?.('Sertifikat keystore berhasil diverifikasi & diterapkan ke formulir publikasi.');
    } catch (err) {
      setCertError(
        err instanceof Error ? err.message : 'Gagal membaca file keystore.',
      );
    } finally {
      setInspecting(false);
    }
  };

  const applyCertToPublicationForm = (cert: GeneratedCertBundle) => {
    setPubSha256(cert.sha256Fingerprint || '');
    setPubSha1(cert.sha1Fingerprint || '');
    setPubSubject(cert.subject || '');
    setPubAlias(cert.alias || '');
    setPubCertPem(cert.certificatePem || '');
    setPublishMsg('');
    setPublishError('');
    onNotify?.('Data publik sertifikat disalin ke formulir publikasi server.', 'info');
  };

  const handleDownloadKeystore = async () => {
    if (!certResult?.keystoreBase64) return;
    const bytes = base64ToUint8Array(certResult.keystoreBase64);
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], {
      type: 'application/x-pkcs12',
    });
    await downloadBlob(blob, 'guru-admin-pro-release.keystore');
  };

  const handleDownloadPem = async () => {
    if (!certResult?.certificatePem) return;
    const blob = new Blob([`${certResult.certificatePem}\n`], {
      type: 'application/x-pem-file',
    });
    await downloadBlob(blob, 'guru-admin-pro-cert.pem');
  };

  const handleDownloadAssetLinks = async () => {
    if (!certResult?.assetLinksJson) return;
    const blob = new Blob(
      [`${JSON.stringify(certResult.assetLinksJson, null, 2)}\n`],
      { type: 'application/json' },
    );
    await downloadBlob(blob, 'assetlinks.json');
  };

  const handleDownloadSigningGuide = async () => {
    if (!certResult) return;
    const lines = [
      'GURU ADMIN PRO — RINGKASAN SERTIFIKAT DEVELOPER ANDROID',
      '======================================================',
      `Package ID        : ${certResult.packageId}`,
      `Format Keystore   : ${certResult.format}`,
      `Alias             : ${certResult.alias}`,
      `Subject           : ${certResult.subject || '-'}`,
      `SHA-256           : ${certResult.sha256Fingerprint || '-'}`,
      `SHA-1             : ${certResult.sha1Fingerprint || '-'}`,
      '',
      'CATATAN KEAMANAN:',
      '- Simpan file guru-admin-pro-release.keystore dan passwordnya secara aman & terpisah.',
      '- Jangan pernah mengunggah keystore atau password ke repositori publik.',
      '- Untuk build otomatis via GitHub Actions (.github/workflows/build-native-apps.yml):',
      '  Tambahkan ke Settings -> Secrets and variables -> Actions -> Repository secrets:',
      '    1) ANDROID_KEYSTORE_BASE64   = <hasil tombol Salin Base64 Keystore (GitHub)>',
      '    2) ANDROID_KEYSTORE_PASSWORD = <password keystore Anda>',
      `    3) ANDROID_KEY_ALIAS         = ${certResult.alias}`,
      '    4) ANDROID_KEY_PASSWORD      = <sama dengan password keystore>',
      '- Untuk membuild APK release lokal di Android Studio / Gradle:',
      '  ANDROID_KEYSTORE_PATH=android-signing/release.keystore',
      `  ANDROID_KEY_ALIAS=${certResult.alias}`,
      '  ANDROID_KEYSTORE_PASSWORD=<password-keystore-anda>',
      '  ANDROID_KEY_PASSWORD=<password-key-anda>',
      '',
      'VERIFIKASI PUBLIK:',
      '- Unggah file assetlinks.json ke domain Anda di /.well-known/assetlinks.json',
      '- Atau gunakan tombol Publikasikan Sertifikat di Pengaturan Aplikasi.',
    ];
    const blob = new Blob([`${lines.join('\n')}\n`], {
      type: 'text/plain;charset=utf-8',
    });
    await downloadBlob(blob, 'panduan-sertifikat-guru-admin-pro.txt');
  };

  const handleFillAdiTemplate = () => {
    const template = buildAdiRegistrationTemplate({
      packageId: 'id.sch.guruadminpro.app',
      sha256Fingerprint:
        certResult?.sha256Fingerprint || distribution?.sha256Fingerprint || null,
    });
    setAdiSnippet(template);
    onNotify?.('Template adi-registration.properties siap diedit dan diunduh.', 'info');
  };

  const handleDownloadAdi = async () => {
    const existing = adiSnippet.trim();
    const content = existing
      ? `${existing}\n`
      : buildAdiRegistrationTemplate({
          packageId: 'id.sch.guruadminpro.app',
          sha256Fingerprint:
            certResult?.sha256Fingerprint || distribution?.sha256Fingerprint || null,
        });
    if (!existing) {
      setAdiSnippet(content);
    }
    const blob = new Blob([content], {
      type: 'text/plain;charset=utf-8',
    });
    const res = await downloadBlob(blob, 'adi-registration.properties');
    if (res.ok) {
      onNotify?.(
        existing
          ? 'File adi-registration.properties berhasil diunduh.'
          : 'Template file kepemilikan adi-registration.properties berhasil dibuat & diunduh.',
        'success',
      );
    }
  };

  const handleUnlockPublication = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminAuthError('');
    if (!adminPasscode.trim()) {
      setAdminAuthError('Masukkan kunci publikasi admin.');
      return;
    }
    setAdminAuthBusy(true);
    try {
      const endpoint = adminStatus?.needsFirstRunClaim
        ? '/api/android/admin/claim'
        : '/api/android/admin/login';
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: adminPasscode.trim() }),
      });
      const data = await parseJsonResponse<{
        ok?: boolean;
        token?: string;
        error?: string;
      }>(resp, {
        htmlFallbackMessage:
          'Layanan autentikasi publikasi server (/api) tidak aktif pada mode statis ini.',
      });
      if (!resp.ok || !data.token) {
        setAdminAuthError(data.error || 'Kunci publikasi tidak valid.');
        return;
      }
      setAdminToken(data.token);
      setAdminPasscode('');
      await loadAdminStatus(data.token);
      onNotify?.('Akses publikasi server terbuka.');
    } catch (err) {
      setAdminAuthError(
        err instanceof Error ? err.message : 'Gagal terhubung ke server.',
      );
    } finally {
      setAdminAuthBusy(false);
    }
  };

  const handlePublishDistribution = async (e: React.FormEvent) => {
    e.preventDefault();
    setPublishError('');
    setPublishMsg('');
    if (!adminToken) {
      setPublishError('Buka kunci publikasi server terlebih dahulu.');
      return;
    }
    setPublishing(true);
    try {
      const resp = await fetch('/api/android/distribution', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          apkDownloadUrl: pubApkUrl.trim(),
          versionName: pubVersion.trim() || '1.0.0',
          sha256Fingerprint: pubSha256.trim(),
          sha1Fingerprint: pubSha1.trim(),
          subject: pubSubject.trim(),
          alias: pubAlias.trim(),
          certificatePem: pubCertPem.trim(),
          adiRegistrationProperties: pubAdiProps.trim(),
          releaseNotes: pubNotes.trim(),
        }),
      });
      const data = await parseJsonResponse<{
        ok?: boolean;
        distribution?: PublicDistributionInfo;
        error?: string;
      }>(resp, {
        htmlFallbackMessage:
          'Server publikasi distribusi (/api) tidak aktif pada mode hosting statis ini.',
      });
      if (!resp.ok || !data.distribution) {
        if (resp.status === 401) setAdminToken(null);
        setPublishError(data.error || 'Gagal mempublikasikan informasi distribusi.');
        return;
      }
      setDistribution(data.distribution);
      setPublishMsg(
        'Sertifikat publik, link distribusi, dan verifikasi ADI berhasil dipublikasikan ke server (/.well-known/assetlinks.json, /.well-known/adi-registration.properties & /api/public/distribution).',
      );
      onNotify?.('Distribusi publik & sertifikat berhasil diperbarui.');
    } catch (err) {
      setPublishError(
        err instanceof Error
          ? err.message
          : 'Kesalahan jaringan saat menyimpan konfigurasi distribusi.',
      );
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Public Sharing & Mobile Download Panel (All Users) */}
      <div className="rounded-2xl p-5 bg-white/65 dark:bg-slate-900/55 border border-slate-200/70 dark:border-slate-700/60 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Share2 className="w-4 h-4 theme-accent-text" />
                <span>Sebar Luaskan &amp; Unduh Aplikasi untuk Semua Pengguna HP</span>
              </h3>
              <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded theme-accent-soft">
                id.sch.guruadminpro.app
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
              Bagikan link aplikasi agar guru dan admin lain dapat langsung memasang di HP Android/iOS, atau unduh file APK resmi bertanda tangan sertifikat developer.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={handleShareApp}
              className="px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Bagikan Link</span>
            </button>
          </div>
        </div>

        {isPrivatePreview && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-800 dark:text-amber-300">
            Anda sedang membuka link pratinjau privat (<span className="font-mono">ais-dev-...</span>). Untuk disebarkan ke semua pengguna HP tanpa akun pengembang, gunakan link publik hasil <strong>Publish</strong> atau tautkan file <strong>GURU-ADMIN-PRO.apk</strong> di panel admin di bawah.
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded-xl p-3.5 bg-white/70 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 space-y-2">
            <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
              Link Akses &amp; Instalasi Langsung (Web / PWA)
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                aria-label="Link publik aplikasi"
                value={appUrl}
                className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-900 border border-slate-300/60 dark:border-slate-700 font-mono text-xs text-slate-800 dark:text-slate-200"
              />
              <button
                type="button"
                onClick={() => copyText('pub-url', appUrl, 'Link aplikasi')}
                className="px-3 py-1.5 rounded-lg border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
              >
                {copiedKey === 'pub-url' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedKey === 'pub-url' ? 'Disalin' : 'Salin'}</span>
              </button>
            </div>
          </div>

          <div className="rounded-xl p-3.5 bg-white/70 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 theme-accent-text" />
                <span>Installer Android (.APK) &amp; Sertifikat Publik</span>
              </p>
              <div className="flex items-center gap-1.5">
                {distribution?.hasPublicCert && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                    <ShieldCheck className="w-3 h-3" />
                    <span>Sertifikat Aktif</span>
                  </span>
                )}
                {distribution?.versionName && (
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    v{distribution.versionName}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {distribution?.effectiveDownloadUrl && (
                <a
                  href="/downloads/GURU-ADMIN-PRO.apk"
                  className="btn-theme-primary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh GURU-ADMIN-PRO.apk</span>
                </a>
              )}
              {distribution?.hasPublicCert && (
                <a
                  href="/api/public/certificate.pem"
                  className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Award className="w-3.5 h-3.5" />
                  <span>Unduh Sertifikat (.pem)</span>
                </a>
              )}
              {distribution?.sha256Fingerprint && (
                <a
                  href="/.well-known/assetlinks.json"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-white dark:hover:bg-slate-800"
                >
                  <ExternalLink className="w-3.5 h-3.5 theme-accent-text" />
                  <span>assetlinks.json</span>
                </a>
              )}
              {distribution?.hasAdiRegistration && (
                <a
                  href="/.well-known/adi-registration.properties"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-500/20"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>adi-registration.properties</span>
                </a>
              )}
            </div>

            {!distribution?.effectiveDownloadUrl && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {distribution?.hasPublicCert
                  ? 'Sertifikat developer permanen sudah aktif & dipublikasikan. Pengguna HP bisa langsung klik Install App (PWA Offline) atau Anda dapat menautkan link GURU-ADMIN-PRO.apk di bawah.'
                  : 'Link APK langsung belum dipublikasikan di server. Admin dapat membuat sertifikat developer dan menautkan URL APK di bawah, atau pengguna HP bisa langsung memakai tombol Install App.'}
              </p>
            )}

            {distribution?.sha256Fingerprint && (
              <div className="pt-1 flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="font-mono truncate">
                  SHA-256: {distribution.sha256Fingerprint}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      'pub-sha256',
                      distribution.sha256Fingerprint || '',
                      'SHA-256 sertifikat',
                    )
                  }
                  className="text-blue-600 dark:text-blue-400 font-semibold shrink-0 cursor-pointer"
                >
                  {copiedKey === 'pub-sha256' ? 'Disalin' : 'Salin'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Google Play Protect & Public Distribution Guidance */}
        <div className="rounded-xl p-4 bg-blue-500/10 border border-blue-500/25 space-y-2 text-xs text-slate-700 dark:text-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>Cara Mengatasi Blokir &ldquo;Developer Tidak Terverifikasi&rdquo; (Google Play Protect)</span>
            </p>
            <a
              href="https://play.google.com/console"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
            >
              <span>Buka Google Play Console</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
            Sertifikat lokal atau generator tidak otomatis mendaftarkan aplikasi ke database Google. Agar semua orang dapat memasang tanpa blokir keamanan Android, pilih salah satu jalur resmi berikut:
          </p>
          <ol className="list-decimal pl-4 space-y-1 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
            <li>
              <strong>Sebarkan via Web / PWA (Bebas Blokir Play Protect):</strong> Gunakan tombol <strong>Publish</strong> untuk mendapatkan URL publik, lalu bagikan link tersebut agar guru dan pengguna bisa klik <strong>Install App</strong> langsung dari Chrome/Safari tanpa perlu memasang file <code className="font-mono">.apk</code>.
            </li>
            <li>
              <strong>Daftarkan ke Google Play Console / Android Developer Console (untuk APK &amp; Play Store):</strong> Login ke akun developer Google Anda, daftarkan Package ID <code className="font-mono font-semibold">id.sch.guruadminpro.app</code> beserta <strong>SHA-256</strong> aktif, lalu tempel token resmi <code className="font-mono">adi-registration.properties</code> dari Google ke kolom Publikasi Server di bawah (tayang di <code className="font-mono">/.well-known/adi-registration.properties</code>) atau unggah file <code className="font-mono">GURU-ADMIN-PRO.aab</code> hasil build GitHub Actions ke Google Play Store.
            </li>
          </ol>
        </div>
      </div>

      {/* 2. Admin-Only Developer Certificate Generator & Publication */}
      {isAdmin && (
        <div className="rounded-2xl p-5 bg-white/65 dark:bg-slate-900/55 border border-slate-200/70 dark:border-slate-700/60 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
                <span>Sertifikat Developer Android Permanen (Khusus Admin)</span>
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                Buat sertifikat signing permanen (PKCS12 / RSA 2048-bit), unduh sertifikat publik <code className="font-mono">.pem</code> &amp; <code className="font-mono">assetlinks.json</code>, serta publikasikan link APK agar bisa dipasang di semua HP pengguna tanpa error tanda tangan.
              </p>
            </div>
            <a
              href="/.well-known/assetlinks.json"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto hover:bg-white dark:hover:bg-slate-800"
            >
              <ExternalLink className="w-3.5 h-3.5 theme-accent-text" />
              <span>Cek assetlinks.json</span>
            </a>
          </div>

          {certError && (
            <div
              role="alert"
              className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-700 dark:text-red-300"
            >
              {certError}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Form A: Generate Permanent Keystore */}
            <form
              onSubmit={handleGenerateCertificate}
              className="rounded-xl p-4 bg-white/70 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 space-y-3"
            >
              <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Award className="w-4 h-4 theme-accent-text" />
                <span>1. Buat Sertifikat Developer Baru</span>
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="cert-org"
                    className="block text-[11px] font-semibold mb-1"
                  >
                    Nama Sekolah / Organisasi
                  </label>
                  <input
                    id="cert-org"
                    type="text"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="SMAN 1 CILAMAYA"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cert-alias"
                    className="block text-[11px] font-semibold mb-1"
                  >
                    Alias Keystore
                  </label>
                  <input
                    id="cert-alias"
                    type="text"
                    value={aliasInput}
                    onChange={(e) => setAliasInput(e.target.value)}
                    placeholder="guruadminpro"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-xs font-mono"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cert-city"
                    className="block text-[11px] font-semibold mb-1"
                  >
                    Kota / Kabupaten
                  </label>
                  <input
                    id="cert-city"
                    type="text"
                    value={locality}
                    onChange={(e) => setLocality(e.target.value)}
                    placeholder="Karawang"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cert-state"
                    className="block text-[11px] font-semibold mb-1"
                  >
                    Provinsi
                  </label>
                  <input
                    id="cert-state"
                    type="text"
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    placeholder="Jawa Barat"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cert-days"
                    className="block text-[11px] font-semibold mb-1"
                  >
                    Masa Berlaku (Hari)
                  </label>
                  <input
                    id="cert-days"
                    type="number"
                    min={365}
                    max={20000}
                    value={validityDays}
                    onChange={(e) => setValidityDays(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-xs font-mono"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cert-pass"
                    className="block text-[11px] font-semibold mb-1"
                  >
                    Password (Opsional / Auto)
                  </label>
                  <div className="relative">
                    <input
                      id="cert-pass"
                      type={showCustomPass ? 'text' : 'password'}
                      value={customPassword}
                      onChange={(e) => setCustomPassword(e.target.value)}
                      autoComplete="new-password"
                      spellCheck={false}
                      placeholder="Kosongkan = acak 24 karakter"
                      className={`w-full pl-3 ${customPassword ? 'pr-14' : 'pr-8'} py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-xs font-mono`}
                    />
                    <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                      {customPassword && (
                        <button
                          type="button"
                          onClick={() =>
                            copyText('custom-pass', customPassword, 'Password keystore')
                          }
                          aria-label="Salin password keystore custom"
                          className="p-0.5 rounded text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                        >
                          {copiedKey === 'custom-pass' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowCustomPass((p) => !p)}
                        aria-label="Tampilkan atau sembunyikan password keystore"
                        className="p-0.5 rounded text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showCustomPass ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={generating}
                className="btn-theme-primary w-full py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <KeyRound className="w-4 h-4" />
                <span>
                  {generating
                    ? 'Membuat Sertifikat RSA 2048-bit...'
                    : 'Buat Sertifikat Developer Permanen'}
                </span>
              </button>
            </form>

            {/* Form B: Inspect Existing Keystore + ADI File */}
            <div className="space-y-4">
              <form
                onSubmit={handleInspectKeystore}
                className="rounded-xl p-4 bg-white/70 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 space-y-2.5"
              >
                <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Upload className="w-4 h-4 theme-accent-text" />
                  <span>2. Periksa Sertifikat / Keystore yang Sudah Ada</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="file"
                    accept=".keystore,.p12,.pfx"
                    aria-label="Pilih file keystore atau sertifikat"
                    onChange={(e) => setInspectFile(e.target.files?.[0] || null)}
                    className="text-xs file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-600/10 file:text-blue-700 dark:file:text-blue-300 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={inspectAlias}
                    onChange={(e) => setInspectAlias(e.target.value)}
                    placeholder="Alias (guruadminpro)"
                    aria-label="Alias keystore yang diperiksa"
                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-xs font-mono"
                  />
                </div>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      type={showInspectPass ? 'text' : 'password'}
                      value={inspectPassword}
                      onChange={(e) => setInspectPassword(e.target.value)}
                      autoComplete="current-password"
                      spellCheck={false}
                      placeholder="Password keystore..."
                      aria-label="Password keystore yang diperiksa"
                      className="w-full pl-3 pr-8 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowInspectPass((p) => !p)}
                      aria-label="Tampilkan atau sembunyikan password pemeriksaan keystore"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showInspectPass ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={inspecting}
                    className="px-3.5 py-1.5 rounded-lg border border-slate-300/70 dark:border-slate-700 text-xs font-semibold hover:bg-white dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                  >
                    {inspecting ? 'Memeriksa...' : 'Cek Fingerprint'}
                  </button>
                </div>
              </form>

              <div className="rounded-xl p-4 bg-white/70 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 space-y-2.5">
                <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <FileCode2 className="w-4 h-4 theme-accent-text" />
                  <span>File Kepemilikan Google Play / ADI (adi-registration.properties)</span>
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Tempel token verifikasi <strong>asli</strong> yang diterbitkan oleh Google Play Console / Android Developer Console. Tombol <em>Isi Contoh Template</em> hanya membuat kerangka komentar agar Anda tahu formatnya.
                </p>
                <textarea
                  rows={3}
                  value={adiSnippet}
                  onChange={(e) => setAdiSnippet(e.target.value)}
                  spellCheck={false}
                  placeholder="Tempel isi adi-registration.properties asli dari Google Android Developer Console..."
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-xs font-mono"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadAdi}
                    className="btn-theme-primary px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh adi-registration.properties</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleFillAdiTemplate}
                    className="px-3 py-1.5 rounded-lg border border-slate-300/70 dark:border-slate-700 text-xs font-semibold hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Isi Contoh Template
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Generated / Inspected Certificate Result Card */}
          {certResult && (
            <div className="rounded-xl p-4 bg-emerald-500/10 border border-emerald-500/35 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    Sertifikat Developer Siap ({certResult.format} · Alias: {certResult.alias})
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => applyCertToPublicationForm(certResult)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                >
                  Terapkan ke Formulir Publikasi Server
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                <div className="p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/70 space-y-1">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    SHA-256 Fingerprint
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <code className="font-mono text-[11px] break-all">
                      {certResult.sha256Fingerprint}
                    </code>
                    {certResult.sha256Fingerprint && (
                      <button
                        type="button"
                        onClick={() =>
                          copyText(
                            'gen-sha256',
                            certResult.sha256Fingerprint || '',
                            'SHA-256',
                          )
                        }
                        className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                        aria-label="Salin SHA-256"
                      >
                        {copiedKey === 'gen-sha256' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/70 space-y-1">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    SHA-1 Fingerprint &amp; Subject
                  </p>
                  <code className="block font-mono text-[11px] break-all">
                    {certResult.sha1Fingerprint}
                  </code>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                    {certResult.subject}
                  </p>
                </div>
              </div>

              {certResult.password && (
                <div className="p-3 rounded-lg bg-amber-500/15 border border-amber-500/35 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-1 flex-1 min-w-[220px]">
                    <p className="font-bold text-amber-900 dark:text-amber-200">
                      Password Keystore (Ditampilkan Sekali — Server Tidak Menyimpan Password Ini!)
                    </p>
                    <input
                      type={showGeneratedPass ? 'text' : 'password'}
                      readOnly
                      value={certResult.password}
                      onClick={(e) => e.currentTarget.select()}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label="Password keystore yang baru dibuat"
                      className="w-full sm:w-80 px-2.5 py-1.5 rounded-lg bg-white/90 dark:bg-slate-900 border border-amber-500/40 font-mono text-xs text-slate-900 dark:text-slate-100 select-all"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowGeneratedPass((p) => !p)}
                      className="px-2.5 py-1.5 rounded-lg border border-amber-500/40 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      {showGeneratedPass ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                      <span>{showGeneratedPass ? 'Sembunyikan' : 'Tampilkan'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          'gen-pass',
                          certResult.password || '',
                          'Password keystore',
                        )
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === 'gen-pass' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedKey === 'gen-pass' ? 'Disalin' : 'Salin Password'}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                {certResult.keystoreBase64 && (
                  <>
                    <button
                      type="button"
                      onClick={handleDownloadKeystore}
                      className="btn-theme-primary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Unduh Keystore (.keystore)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          'gen-ks-b64',
                          certResult.keystoreBase64 || '',
                          'Base64 Keystore (ANDROID_KEYSTORE_BASE64)',
                        )
                      }
                      className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedKey === 'gen-ks-b64' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {copiedKey === 'gen-ks-b64'
                          ? 'Base64 Disalin'
                          : 'Salin Base64 Keystore (GitHub)'}
                      </span>
                    </button>
                  </>
                )}
                {certResult.certificatePem && (
                  <button
                    type="button"
                    onClick={handleDownloadPem}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh Sertifikat Publik (.pem)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDownloadAssetLinks}
                  className="px-3.5 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh assetlinks.json</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSigningGuide}
                  className="px-3.5 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh Panduan (.txt)</span>
                </button>
              </div>

              {certResult.keystoreBase64 && (
                <div className="p-3 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-emerald-500/25 space-y-2 text-xs">
                  <p className="font-bold text-slate-900 dark:text-white">
                    4 Repository Secrets untuk GitHub Actions (<span className="font-mono">Settings &rarr; Secrets and variables &rarr; Actions</span>):
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-950/60">
                      <code className="font-mono text-[11px] font-semibold">ANDROID_KEYSTORE_BASE64</code>
                      <button
                        type="button"
                        onClick={() =>
                          copyText('gh-sec-b64', certResult.keystoreBase64 || '', 'ANDROID_KEYSTORE_BASE64')
                        }
                        className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 cursor-pointer shrink-0"
                      >
                        {copiedKey === 'gh-sec-b64' ? 'Disalin' : 'Salin'}
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-950/60">
                      <code className="font-mono text-[11px] font-semibold">ANDROID_KEY_ALIAS ({certResult.alias})</code>
                      <button
                        type="button"
                        onClick={() =>
                          copyText('gh-sec-alias', certResult.alias || 'guruadminpro', 'ANDROID_KEY_ALIAS')
                        }
                        className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 cursor-pointer shrink-0"
                      >
                        {copiedKey === 'gh-sec-alias' ? 'Disalin' : 'Salin'}
                      </button>
                    </div>
                    {certResult.password && (
                      <>
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-950/60">
                          <code className="font-mono text-[11px] font-semibold">ANDROID_KEYSTORE_PASSWORD</code>
                          <button
                            type="button"
                            onClick={() =>
                              copyText('gh-sec-kspass', certResult.password || '', 'ANDROID_KEYSTORE_PASSWORD')
                            }
                            className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 cursor-pointer shrink-0"
                          >
                            {copiedKey === 'gh-sec-kspass' ? 'Disalin' : 'Salin'}
                          </button>
                        </div>
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-950/60">
                          <code className="font-mono text-[11px] font-semibold">ANDROID_KEY_PASSWORD</code>
                          <button
                            type="button"
                            onClick={() =>
                              copyText('gh-sec-kpass', certResult.password || '', 'ANDROID_KEY_PASSWORD')
                            }
                            className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 cursor-pointer shrink-0"
                          >
                            {copiedKey === 'gh-sec-kpass' ? 'Disalin' : 'Salin'}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Server Publication Section (Authenticated) */}
          <div className="rounded-xl p-4 bg-white/70 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                {adminToken ? (
                  <Unlock className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Lock className="w-4 h-4 text-amber-600" />
                )}
                <span>3. Publikasikan Sertifikat Publik &amp; Link APK untuk Semua HP</span>
              </p>
              {adminToken && (
                <button
                  type="button"
                  onClick={() => setAdminToken(null)}
                  className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  Kunci Kembali
                </button>
              )}
            </div>

            {!adminToken ? (
              <form onSubmit={handleUnlockPublication} className="space-y-2.5">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {adminStatus?.needsFirstRunClaim
                    ? 'Tetapkan Kunci Publikasi Server pertama kali (minimal 6 karakter) untuk mengaktifkan publikasi link APK & /.well-known/assetlinks.json di server ini.'
                    : 'Masukkan Kunci Publikasi Server untuk mempublikasikan atau memperbarui link unduhan APK resmi dan sertifikat publik.'}
                </p>
                {adminAuthError && (
                  <p className="text-xs text-red-600 dark:text-red-400">
                    {adminAuthError}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <div className="relative flex-1 min-w-[220px]">
                    <input
                      type={showAdminPasscode ? 'text' : 'password'}
                      value={adminPasscode}
                      onChange={(e) => setAdminPasscode(e.target.value)}
                      autoComplete="current-password"
                      spellCheck={false}
                      placeholder={
                        adminStatus?.needsFirstRunClaim
                          ? 'Buat kunci publikasi baru (min. 6 karakter)'
                          : 'Masukkan kunci publikasi admin'
                      }
                      aria-label="Kunci publikasi server"
                      className="w-full pl-3 pr-9 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPasscode((p) => !p)}
                      aria-label="Tampilkan atau sembunyikan kunci publikasi server"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showAdminPasscode ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={adminAuthBusy}
                    className="btn-theme-primary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {adminAuthBusy
                      ? 'Memverifikasi...'
                      : adminStatus?.needsFirstRunClaim
                        ? 'Simpan & Buka Kunci'
                        : 'Buka Kunci Publikasi'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handlePublishDistribution} className="space-y-3">
                {publishError && (
                  <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                    {publishError}
                  </div>
                )}
                {publishMsg && (
                  <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                    {publishMsg}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="pub-apk-url"
                      className="block text-[11px] font-semibold mb-1"
                    >
                      Link Unduh APK Publik (HTTPS)
                    </label>
                    <input
                      id="pub-apk-url"
                      type="url"
                      value={pubApkUrl}
                      onChange={(e) => setPubApkUrl(e.target.value)}
                      placeholder="https://github.com/<user>/<repo>/releases/latest/download/GURU-ADMIN-PRO.apk"
                      className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-xs font-mono"
                    />
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                      Contoh link GitHub Releases: <span className="font-mono">https://github.com/OWNER/REPO/releases/latest/download/GURU-ADMIN-PRO.apk</span>
                    </p>
                  </div>
                  <div>
                    <label
                      htmlFor="pub-version"
                      className="block text-[11px] font-semibold mb-1"
                    >
                      Versi Aplikasi APK
                    </label>
                    <input
                      id="pub-version"
                      type="text"
                      value={pubVersion}
                      onChange={(e) => setPubVersion(e.target.value)}
                      placeholder="1.0.0"
                      className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="pub-sha256"
                      className="block text-[11px] font-semibold mb-1"
                    >
                      SHA-256 Sertifikat Publik (untuk assetlinks.json)
                    </label>
                    <input
                      id="pub-sha256"
                      type="text"
                      value={pubSha256}
                      onChange={(e) => setPubSha256(e.target.value)}
                      placeholder="AA:BB:CC:..."
                      className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="pub-notes"
                      className="block text-[11px] font-semibold mb-1"
                    >
                      Catatan Rilis Pengguna HP (Opsional)
                    </label>
                    <input
                      id="pub-notes"
                      type="text"
                      value={pubNotes}
                      onChange={(e) => setPubNotes(e.target.value)}
                      placeholder="Rilis resmi sekolah untuk Android 8.0+"
                      className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="pub-pem"
                    className="block text-[11px] font-semibold mb-1"
                  >
                    Sertifikat Publik X.509 (.pem) (Opsional — bukan private key!)
                  </label>
                  <textarea
                    id="pub-pem"
                    rows={3}
                    value={pubCertPem}
                    onChange={(e) => setPubCertPem(e.target.value)}
                    placeholder="-----BEGIN CERTIFICATE-----&#10;...&#10;-----END CERTIFICATE-----"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-[11px] font-mono"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-adi"
                    className="block text-[11px] font-semibold mb-1"
                  >
                    Token Kepemilikan Google ADI (<span className="font-mono">/.well-known/adi-registration.properties</span>) (Opsional)
                  </label>
                  <textarea
                    id="pub-adi"
                    rows={2}
                    value={pubAdiProps}
                    onChange={(e) => setPubAdiProps(e.target.value)}
                    spellCheck={false}
                    placeholder="id.sch.guruadminpro.app=<TOKEN_RESMI_DARI_GOOGLE_PLAY_CONSOLE>"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-[11px] font-mono"
                  />
                </div>

                <button
                  type="submit"
                  disabled={publishing}
                  className="btn-theme-primary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {publishing
                    ? 'Mempublikasikan...'
                    : 'Publikasikan Sertifikat & Link Unduh HP'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
