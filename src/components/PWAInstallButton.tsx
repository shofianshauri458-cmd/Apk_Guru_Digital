import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { copyTextToClipboard } from '../utils/clipboard';
import { tryParseJsonResponse } from '../utils/http';

interface PWAInstallButtonProps {
  compact?: boolean;
  onOpenDeploymentGuide?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  onOpenDeploymentGuide,
}) => {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    inAppBrowser,
    privateDevHost,
    platform,
    install,
  } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [apkAvailable, setApkAvailable] = useState(false);
  const [apkVersion, setApkVersion] = useState<string | null>(null);

  useEffect(() => {
    if (!showGuideModal) return;
    let active = true;
    fetch('/api/public/distribution', { cache: 'no-store' })
      .then((r) =>
        tryParseJsonResponse<{
          effectiveDownloadUrl?: string | null;
          versionName?: string;
        }>(r),
      )
      .then((data) => {
        if (!active || !data) return;
        setApkAvailable(Boolean(data.effectiveDownloadUrl));
        setApkVersion(data.versionName || null);
      })
      .catch(() => {
        // Offline / static fallback
      });
    return () => {
      active = false;
    };
  }, [showGuideModal]);

  if (isInstalled) {
    return null;
  }

  const isInIframe =
    typeof window !== 'undefined' && window.self !== window.top;
  const appUrl =
    typeof window !== 'undefined' ? window.location.origin : '/';
  const chromeIntentUrl =
    typeof window !== 'undefined' && window.location.protocol === 'https:'
      ? `intent://${window.location.host}${window.location.pathname}${window.location.search}#Intent;scheme=https;package=com.android.chrome;end`
      : appUrl;

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowGuideModal(true);
  };

  const handleCopyUrl = async () => {
    const ok = await copyTextToClipboard(appUrl);
    if (ok) {
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    }
  };

  const modalContent =
    showGuideModal && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[80] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
            onClick={() => setShowGuideModal(false)}
          >
            <div
              className="glass-surface max-w-md w-full rounded-3xl p-6 space-y-4 my-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  {isIOS || platform === 'android' ? (
                    <Smartphone className="w-5 h-5 text-blue-600" />
                  ) : (
                    <Laptop className="w-5 h-5 text-blue-600" />
                  )}
                  <span>
                    {platform === 'android'
                      ? 'Pasang di Perangkat Android'
                      : isIOS
                        ? 'Pasang di Browser Mobile'
                        : 'Pasang di Laptop / Desktop'}
                  </span>
                </h2>
                <button
                  type="button"
                  onClick={() => setShowGuideModal(false)}
                  aria-label="Tutup panduan instalasi"
                  className="p-1.5 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {privateDevHost && (
                <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-3.5 space-y-1.5">
                  <p className="text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Link Pratinjau Privat Terdeteksi</span>
                  </p>
                  <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                    Link <code className="font-mono">ais-dev-...</code> hanya bisa diakses oleh akun pembuat. Untuk memasang di HP Android lain, bagikan link publik hasil <strong>Publish</strong> atau kirim installer resmi <strong>GURU-ADMIN-PRO.apk</strong>.
                  </p>
                </div>
              )}

              {inAppBrowser && (
                <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-3.5 space-y-2.5">
                  <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                    Anda membuka link dari browser dalam aplikasi (seperti WhatsApp/Instagram). Agar bisa dipasang, buka link ini langsung di <strong>Google Chrome</strong>.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {platform === 'android' && (
                      <a
                        href={chromeIntentUrl}
                        className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Buka di Google Chrome</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={handleCopyUrl}
                      className="px-3 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedUrl ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedUrl ? 'Link Disalin' : 'Salin Link'}</span>
                    </button>
                  </div>
                </div>
              )}

              {isInIframe && !inAppBrowser && (
                <div className="rounded-2xl bg-blue-500/10 border border-blue-500/25 p-3.5 space-y-2.5">
                  <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                    Anda sedang melihat pratinjau di dalam frame. Browser hanya mengizinkan tombol instalasi aplikasi saat dibuka di <strong>tab browser penuh</strong>.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={appUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Buka di Tab Penuh untuk Install</span>
                    </a>
                    <button
                      type="button"
                      onClick={handleCopyUrl}
                      className="px-3 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedUrl ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedUrl ? 'Link Disalin' : 'Salin Link'}</span>
                    </button>
                  </div>
                </div>
              )}

              {platform === 'android' ? (
                <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-200 list-decimal pl-4">
                  <li>
                    Pastikan link dibuka di <strong>Google Chrome</strong> (bukan browser WhatsApp/IG).
                  </li>
                  <li>
                    Ketuk tombol <strong>Install App</strong> atau menu titik tiga (⋮) di pojok kanan atas Chrome &rarr; <strong>Tambahkan ke layar utama / Instal aplikasi</strong>.
                  </li>
                  <li>
                    Jika memasang file <strong>.APK</strong> di HP Android lain: hapus versi lama lebih dulu (bila ada), aktifkan izin <strong>Sumber Tidak Dikenal</strong>, dan nonaktifkan sementara <strong>Pemblokir Otomatis</strong> (HP Samsung).
                  </li>
                </ol>
              ) : (
                <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-200 list-decimal pl-4">
                  <li>
                    Buka link aplikasi di tab penuh menggunakan <strong>Google Chrome</strong> atau <strong>Microsoft Edge</strong>.
                  </li>
                  <li>
                    Klik tombol <strong>Install App</strong> di header aplikasi atau ikon instal di kanan bilah alamat (address bar).
                  </li>
                  <li>
                    {onOpenDeploymentGuide ? (
                      <>
                        Untuk dipasang di HP Android lain tanpa browser, unduh file <strong>GURU-ADMIN-PRO.apk</strong> atau publikasikan link APK dari menu <strong>Pengaturan &rarr; Sertifikat Developer &amp; Distribusi HP</strong>.
                      </>
                    ) : (
                      <>
                        Untuk dipasang di HP Android lain tanpa browser, gunakan file <strong>GURU-ADMIN-PRO.apk</strong> resmi yang dibagikan oleh Administrator sekolah.
                      </>
                    )}
                  </li>
                </ol>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                {apkAvailable && (
                  <a
                    href="/downloads/GURU-ADMIN-PRO.apk"
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      Unduh .APK{apkVersion ? ` (v${apkVersion})` : ''}
                    </span>
                  </a>
                )}
                {onOpenDeploymentGuide && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowGuideModal(false);
                      onOpenDeploymentGuide();
                    }}
                    className="btn-theme-primary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    Sertifikat &amp; Distribusi APK
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowGuideModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label="Pasang Aplikasi ke Perangkat"
        className={
          compact
            ? 'px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shadow-sm transition-colors cursor-pointer'
            : 'px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap shadow-sm transition-colors cursor-pointer'
        }
      >
        <Download className="w-3.5 h-3.5" />
        <span className={compact ? 'hidden md:inline' : ''}>
          {isInstallable ? 'Install App' : 'Install Aplikasi'}
        </span>
      </button>
      {modalContent}
    </>
  );
};
