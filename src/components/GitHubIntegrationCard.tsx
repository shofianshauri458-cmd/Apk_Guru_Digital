import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderGit2,
  GitBranch,
  KeyRound,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Smartphone,
  Upload,
} from 'lucide-react';
import type { AppDatabase } from '../types';
import { isSafeGitHubUrl, isTrustedOAuthOrigin } from '../lib/oauthOrigin';
import { copyTextToClipboard } from '../utils/clipboard';
import { tryParseJsonResponse } from '../utils/http';

interface GitHubUser {
  login: string;
  name: string;
  avatarUrl: string;
  htmlUrl: string;
}

interface GitHubRepo {
  id: number;
  name: string;
  owner: string;
  fullName: string;
  isPrivate: boolean;
  defaultBranch: string;
  htmlUrl: string;
  updatedAt: string;
}

interface WorkflowArtifact {
  id: number;
  name: string;
  sizeInBytes: number;
}

interface WorkflowRun {
  id: number;
  status: string;
  conclusion: string | null;
  htmlUrl: string;
  createdAt: string;
  artifacts?: WorkflowArtifact[];
}

interface LatestApkRelease {
  tagName: string;
  htmlUrl: string;
  apkName: string;
  apkUrl: string;
  assetId: number;
  sizeInBytes: number;
  updatedAt: string;
  sha256Fingerprint?: string | null;
  signingMode?: string | null;
  adiStatus?: string | null;
}

interface AndroidSigningStatus {
  configured: boolean;
  hasKeystore: boolean;
  hasKeystorePassword: boolean;
  hasKeyAlias: boolean;
  hasKeyPassword: boolean;
  hasAdiRegistration: boolean;
  updatedAt: string | null;
}

interface GeneratedKeystorePreview {
  packageId: string;
  alias: string;
  password: string;
  keystoreBase64: string;
  sha256Fingerprint: string | null;
  sha1Fingerprint: string | null;
  subject: string | null;
}

interface KeystorePublicMetadata {
  packageId: string;
  alias: string;
  sha256Fingerprint: string | null;
  sha1Fingerprint: string | null;
  subject: string | null;
  updatedAt: string;
}

interface GitHubIntegrationCardProps {
  db: AppDatabase;
  onRestoreJson: (jsonText: string) => boolean;
}

const SELECTED_REPO_KEY = 'guru_admin_pro_github_repo_v1';
const KEYSTORE_META_PREFIX = 'guru_admin_pro_keystore_meta_v1:';

function readStoredKeystoreMeta(repoFullName: string): KeystorePublicMetadata | null {
  if (typeof window === 'undefined' || !repoFullName) return null;
  try {
    const raw = localStorage.getItem(`${KEYSTORE_META_PREFIX}${repoFullName}`);
    if (!raw) return null;
    return JSON.parse(raw) as KeystorePublicMetadata;
  } catch {
    return null;
  }
}

function writeStoredKeystoreMeta(repoFullName: string, meta: KeystorePublicMetadata): void {
  if (typeof window === 'undefined' || !repoFullName) return;
  try {
    localStorage.setItem(`${KEYSTORE_META_PREFIX}${repoFullName}`, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

export const GitHubIntegrationCard: React.FC<GitHubIntegrationCardProps> = ({
  db,
  onRestoreJson,
}) => {
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [connected, setConnected] = useState(false);
  const [ghUser, setGhUser] = useState<GitHubUser | null>(null);
  const [connecting, setConnecting] = useState(false);

  const [repos, setRepos] = useState<GitHubRepo[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [selectedFullName, setSelectedFullName] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return localStorage.getItem(SELECTED_REPO_KEY) || '';
  });

  const [showCreateRepo, setShowCreateRepo] = useState(false);
  const [newRepoName, setNewRepoName] = useState('guru-admin-pro-backup');
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);

  const [busyAction, setBusyAction] = useState<
    | 'backup'
    | 'restore'
    | 'create'
    | 'dispatch'
    | 'push'
    | 'keygen'
    | 'keyupload'
    | 'adi'
    | null
  >(null);
  const [statusMsg, setStatusMsg] = useState<{
    tone: 'success' | 'error' | 'info';
    text: string;
    linkUrl?: string | null;
  } | null>(null);

  const [workflowAvailable, setWorkflowAvailable] = useState(false);
  const [workflowRuns, setWorkflowRuns] = useState<WorkflowRun[]>([]);
  const [latestRelease, setLatestRelease] = useState<LatestApkRelease | null>(null);
  const [rateLimitPausedUntil, setRateLimitPausedUntil] = useState(0);
  const [signingStatus, setSigningStatus] = useState<AndroidSigningStatus | null>(null);
  const [signingPackageId, setSigningPackageId] = useState('id.sch.guruadminpro.app');
  const [generatedKeystore, setGeneratedKeystore] =
    useState<GeneratedKeystorePreview | null>(null);
  const [keystoreMeta, setKeystoreMeta] = useState<KeystorePublicMetadata | null>(null);
  const [confirmRegenerateKeystore, setConfirmRegenerateKeystore] = useState(false);
  const [showImportKeystore, setShowImportKeystore] = useState(false);
  const [importKeystoreBase64, setImportKeystoreBase64] = useState('');
  const [importKeystoreName, setImportKeystoreName] = useState('');
  const [importKeystorePass, setImportKeystorePass] = useState('');
  const [importKeyAlias, setImportKeyAlias] = useState('guruadminpro');
  const [adiContent, setAdiContent] = useState('');
  const [adiFileName, setAdiFileName] = useState('');
  const [serverHomepageUrl, setServerHomepageUrl] = useState<string>('');
  const [serverCallbackUrl, setServerCallbackUrl] = useState<string>('');
  const [copiedCallback, setCopiedCallback] = useState(false);
  const [copiedHomepage, setCopiedHomepage] = useState(false);
  const [copiedApkLink, setCopiedApkLink] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const oauthMessageReceivedRef = useRef(false);

  const browserOrigin =
    typeof window !== 'undefined' &&
    /^https?:\/\/[^/\s]+/i.test(window.location.origin) &&
    window.location.origin !== 'null'
      ? window.location.origin
      : '';
  const homepageUrl = serverHomepageUrl || browserOrigin || 'http://localhost:3000';
  const callbackUrl = serverCallbackUrl || `${homepageUrl}/auth/callback`;
  const hasOriginMismatch = Boolean(
    browserOrigin && serverHomepageUrl && browserOrigin !== serverHomepageUrl,
  );

  const selectedRepo = repos.find((r) => r.fullName === selectedFullName) || null;

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const fetchRepos = useCallback(async () => {
    setLoadingRepos(true);
    try {
      const resp = await fetch('/api/github/repos', { credentials: 'include' });
      if (!resp.ok) return;
      const data = (await resp.json()) as { repos: GitHubRepo[] };
      const list = data.repos || [];
      setRepos(list);
      setSelectedFullName((prev) => {
        if (prev && list.some((r) => r.fullName === prev)) return prev;
        return list[0]?.fullName || '';
      });
    } catch {
      // Ignore transient network errors
    } finally {
      setLoadingRepos(false);
    }
  }, []);

  const fetchStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const resp = await fetch('/api/auth/status', { credentials: 'include' });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        connected: boolean;
        configured: boolean;
        homepageUrl?: string;
        callbackUrl?: string;
        user: GitHubUser | null;
      };
      if (data.homepageUrl && /^https?:\/\//i.test(data.homepageUrl)) {
        setServerHomepageUrl(data.homepageUrl);
      }
      if (data.callbackUrl && /^https?:\/\//i.test(data.callbackUrl)) {
        setServerCallbackUrl(data.callbackUrl);
      }
      setConfigured(data.configured);
      setConnected(data.connected);
      setGhUser(data.user);
      if (data.connected) {
        void fetchRepos();
      } else {
        setRepos([]);
      }
    } catch {
      // Ignore when offline
    } finally {
      setLoadingStatus(false);
    }
  }, [fetchRepos]);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  useEffect(() => {
    if (typeof window !== 'undefined' && selectedFullName) {
      localStorage.setItem(SELECTED_REPO_KEY, selectedFullName);
    }
  }, [selectedFullName]);

  const fetchWorkflows = useCallback(async (repo: GitHubRepo | null) => {
    if (!repo) {
      setWorkflowAvailable(false);
      setWorkflowRuns([]);
      setLatestRelease(null);
      return;
    }
    try {
      const resp = await fetch(
        `/api/github/workflows?owner=${encodeURIComponent(repo.owner)}&repo=${encodeURIComponent(repo.name)}`,
        { credentials: 'include' },
      );
      if (resp.status === 429) {
        const errData = await tryParseJsonResponse<{ error?: string }>(resp);
        setRateLimitPausedUntil(Date.now() + 90_000);
        setStatusMsg({
          tone: 'error',
          text:
            errData?.error ||
            'GitHub membatasi permintaan sementara (Secondary Rate Limit). Polling dijeda otomatis selama 90 detik.',
        });
        return;
      }
      if (!resp.ok) return;
      const data = await tryParseJsonResponse<{
        available: boolean;
        runs: WorkflowRun[];
        latestRelease?: LatestApkRelease | null;
      }>(resp);
      if (!data) return;
      setRateLimitPausedUntil(0);
      setWorkflowAvailable(Boolean(data.available));
      setWorkflowRuns(data.runs || []);
      setLatestRelease(data.latestRelease ?? null);
    } catch {
      setWorkflowAvailable(false);
      setWorkflowRuns([]);
      setLatestRelease(null);
    }
  }, []);

  const fetchSigningStatus = useCallback(async (repo: GitHubRepo | null) => {
    if (!repo) {
      setSigningStatus(null);
      return;
    }
    try {
      const resp = await fetch(
        `/api/github/android-signing/status?owner=${encodeURIComponent(repo.owner)}&repo=${encodeURIComponent(repo.name)}`,
        { credentials: 'include' },
      );
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        packageId?: string;
        status?: AndroidSigningStatus;
      };
      if (data.packageId) setSigningPackageId(data.packageId);
      if (data.status) setSigningStatus(data.status);
    } catch {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    setConfirmRegenerateKeystore(false);
    if (!selectedFullName) {
      setKeystoreMeta(null);
      return;
    }
    setKeystoreMeta(readStoredKeystoreMeta(selectedFullName));
  }, [selectedFullName]);

  useEffect(() => {
    if (!selectedFullName || !latestRelease?.sha256Fingerprint) return;
    setKeystoreMeta((prev) => {
      const next: KeystorePublicMetadata = {
        packageId: prev?.packageId || signingPackageId || 'id.sch.guruadminpro.app',
        alias: prev?.alias || 'guruadminpro',
        sha256Fingerprint: latestRelease.sha256Fingerprint ?? prev?.sha256Fingerprint ?? null,
        sha1Fingerprint: prev?.sha1Fingerprint ?? null,
        subject: prev?.subject ?? null,
        updatedAt: latestRelease.updatedAt || new Date().toISOString(),
      };
      writeStoredKeystoreMeta(selectedFullName, next);
      return next;
    });
  }, [selectedFullName, latestRelease, signingPackageId]);

  useEffect(() => {
    if (connected && selectedRepo) {
      void fetchWorkflows(selectedRepo);
      void fetchSigningStatus(selectedRepo);
    }
  }, [connected, selectedRepo, fetchWorkflows, fetchSigningStatus]);

  useEffect(() => {
    if (!connected || !selectedRepo) return;
    if (rateLimitPausedUntil > Date.now()) return;
    const hasActiveRun = workflowRuns.some(
      (r) => r.status === 'queued' || r.status === 'in_progress',
    );
    if (!hasActiveRun) return;
    const timer = window.setInterval(() => {
      if (Date.now() < rateLimitPausedUntil) return;
      void fetchWorkflows(selectedRepo);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [connected, selectedRepo, workflowRuns, fetchWorkflows, rateLimitPausedUntil]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        oauthMessageReceivedRef.current = true;
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setStatusMsg({
          tone: 'success',
          text: 'Akun GitHub berhasil terhubung.',
        });
        void fetchStatus();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        oauthMessageReceivedRef.current = true;
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setStatusMsg({
          tone: 'error',
          text: event.data.error || 'Autentikasi GitHub gagal.',
        });
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [fetchStatus, stopPolling]);

  const handleConnect = async () => {
    setStatusMsg(null);
    setConnecting(true);
    oauthMessageReceivedRef.current = false;
    try {
      const response = await fetch('/api/auth/url', { credentials: 'include' });
      const data = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !data.url) {
        setConnecting(false);
        setStatusMsg({
          tone: 'error',
          text: data.error || 'Gagal mendapatkan URL otorisasi GitHub.',
        });
        return;
      }

      const popup = window.open(data.url, 'oauth_popup', 'width=620,height=720');
      if (!popup) {
        setConnecting(false);
        setStatusMsg({
          tone: 'error',
          text: 'Popup diblokir browser. Izinkan popup untuk menyambungkan akun GitHub.',
        });
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        try {
          const statusRes = await fetch('/api/auth/status', { credentials: 'include' });
          if (statusRes.ok) {
            const statusJson = (await statusRes.json()) as { connected: boolean };
            if (statusJson.connected) {
              setStatusMsg({
                tone: 'success',
                text: 'Akun GitHub berhasil terhubung.',
              });
              void fetchStatus();
              return;
            }
          }
          if (!oauthMessageReceivedRef.current) {
            setStatusMsg({
              tone: 'info',
              text: 'Otorisasi GitHub belum selesai. Jika muncul pesan "The redirect_uri is not associated with this application", pastikan Authorization callback URL di GitHub OAuth App sudah sama persis dengan URL di bawah.',
            });
          }
        } catch {
          // Ignore transient close check error
        }
      }, 500);
    } catch (err) {
      setConnecting(false);
      setStatusMsg({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Gagal membuka koneksi GitHub.',
      });
    }
  };

  const handleDisconnect = async () => {
    setStatusMsg(null);
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
      setConnected(false);
      setGhUser(null);
      setRepos([]);
      setWorkflowAvailable(false);
      setWorkflowRuns([]);
      setLatestRelease(null);
      setSigningStatus(null);
      setGeneratedKeystore(null);
      setStatusMsg({ tone: 'info', text: 'Koneksi GitHub diputuskan.' });
    } catch {
      setStatusMsg({ tone: 'error', text: 'Gagal memutuskan sesi GitHub.' });
    }
  };

  const handleCreateRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRepoName.trim()) return;
    setBusyAction('create');
    setStatusMsg(null);
    try {
      const resp = await fetch('/api/github/repos', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newRepoName.trim(),
          isPrivate: newRepoPrivate,
        }),
      });
      const data = (await resp.json()) as { repo?: GitHubRepo; error?: string };
      if (!resp.ok || !data.repo) {
        setStatusMsg({
          tone: 'error',
          text: data.error || 'Gagal membuat repositori baru.',
        });
        return;
      }
      setRepos((prev) => [data.repo!, ...prev]);
      setSelectedFullName(data.repo.fullName);
      setShowCreateRepo(false);
      setStatusMsg({
        tone: 'success',
        text: `Repositori ${data.repo.fullName} berhasil dibuat.`,
        linkUrl: data.repo.htmlUrl,
      });
    } catch {
      setStatusMsg({ tone: 'error', text: 'Kesalahan jaringan saat membuat repositori.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleBackupToGitHub = async () => {
    if (!selectedRepo) return;
    setBusyAction('backup');
    setStatusMsg(null);
    try {
      const resp = await fetch('/api/github/backup', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner: selectedRepo.owner,
          repo: selectedRepo.name,
          branch: selectedRepo.defaultBranch,
          snapshot: db,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        commitUrl?: string | null;
        filePath?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        setStatusMsg({
          tone: 'error',
          text: data.error || 'Gagal mengunggah backup ke GitHub.',
        });
        return;
      }
      setStatusMsg({
        tone: 'success',
        text: `Database berhasil di-backup ke ${selectedRepo.fullName} (${data.filePath}).`,
        linkUrl: data.commitUrl,
      });
    } catch {
      setStatusMsg({ tone: 'error', text: 'Kesalahan jaringan saat backup ke GitHub.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreFromGitHub = async () => {
    if (!selectedRepo) return;
    setBusyAction('restore');
    setStatusMsg(null);
    try {
      const resp = await fetch(
        `/api/github/backup?owner=${encodeURIComponent(selectedRepo.owner)}&repo=${encodeURIComponent(selectedRepo.name)}&branch=${encodeURIComponent(selectedRepo.defaultBranch)}`,
        { credentials: 'include' },
      );
      const data = (await resp.json()) as { jsonText?: string; error?: string };
      if (!resp.ok || !data.jsonText) {
        setStatusMsg({
          tone: 'error',
          text: data.error || 'Backup tidak ditemukan di repositori ini.',
        });
        return;
      }
      const ok = onRestoreJson(data.jsonText);
      if (ok) {
        setStatusMsg({
          tone: 'success',
          text: `Database berhasil dipulihkan dari ${selectedRepo.fullName}.`,
        });
      }
    } catch {
      setStatusMsg({ tone: 'error', text: 'Kesalahan jaringan saat mengambil backup GitHub.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePushProjectToGitHub = async () => {
    if (!selectedRepo) return;
    setBusyAction('push');
    setStatusMsg(null);
    try {
      const resp = await fetch('/api/github/push-project', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner: selectedRepo.owner,
          repo: selectedRepo.name,
          branch: selectedRepo.defaultBranch,
        }),
      });
      const data = await tryParseJsonResponse<{
        ok?: boolean;
        fileCount?: number;
        commitUrl?: string;
        error?: string;
      }>(resp);
      if (!resp.ok || !data?.ok) {
        setStatusMsg({
          tone: 'error',
          text:
            data?.error ||
            'Gagal mengirim kode & workflow APK ke GitHub.',
        });
        return;
      }
      setStatusMsg({
        tone: 'success',
        text: `Kode aplikasi & workflow Android (.APK) (${data.fileCount ?? 0} file) berhasil dikirim ke ${selectedRepo.fullName}. Klik "Jalankan Build" untuk membuat file .APK!`,
        linkUrl: data.commitUrl,
      });
      setTimeout(() => void fetchWorkflows(selectedRepo), 2500);
    } catch {
      setStatusMsg({
        tone: 'error',
        text: 'Kesalahan jaringan saat mengirim kode proyek ke GitHub.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleTriggerWorkflow = async () => {
    if (!selectedRepo) return;
    setBusyAction('dispatch');
    setStatusMsg(null);
    try {
      const resp = await fetch('/api/github/workflows/dispatch', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner: selectedRepo.owner,
          repo: selectedRepo.name,
          ref: selectedRepo.defaultBranch,
          buildVariant: 'both',
          allowTemporaryKeystore: true,
        }),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) {
        setStatusMsg({
          tone: 'error',
          text: data.error || 'Gagal menjalankan workflow GitHub Actions.',
        });
        return;
      }
      setStatusMsg({
        tone: 'success',
        text: signingStatus?.configured
          ? 'Build Android (.APK) dengan Keystore Permanen berhasil dipicu di GitHub Actions.'
          : 'Build Android (.APK) dipicu di GitHub Actions (menggunakan keystore sementara agar APK langsung bisa diinstal).',
      });
      setTimeout(() => void fetchWorkflows(selectedRepo), 2000);
    } catch {
      setStatusMsg({ tone: 'error', text: 'Kesalahan jaringan saat memicu workflow.' });
    } finally {
      setBusyAction(null);
    }
  };

  const copyValue = async (key: string, value: string) => {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedField(key);
      setTimeout(() => setCopiedField(null), 2000);
    }
  };

  const handleGeneratePermanentKeystore = async () => {
    if (!selectedRepo) return;
    setBusyAction('keygen');
    setStatusMsg(null);
    try {
      const resp = await fetch('/api/github/android-signing/generate', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner: selectedRepo.owner,
          repo: selectedRepo.name,
          alias: 'guruadminpro',
          schoolName: db.school.name || 'SMAN 1 CILAMAYA',
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        packageId?: string;
        alias?: string;
        password?: string;
        keystoreBase64?: string;
        sha256Fingerprint?: string;
        sha1Fingerprint?: string;
        subject?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.keystoreBase64) {
        setStatusMsg({
          tone: 'error',
          text: data.error || 'Gagal membuat keystore permanen.',
        });
        return;
      }
      const preview: GeneratedKeystorePreview = {
        packageId: data.packageId || 'id.sch.guruadminpro.app',
        alias: data.alias || 'guruadminpro',
        password: data.password || '',
        keystoreBase64: data.keystoreBase64,
        sha256Fingerprint: data.sha256Fingerprint || null,
        sha1Fingerprint: data.sha1Fingerprint || null,
        subject: data.subject || null,
      };
      setGeneratedKeystore(preview);
      setConfirmRegenerateKeystore(false);
      const nextMeta: KeystorePublicMetadata = {
        packageId: preview.packageId,
        alias: preview.alias,
        sha256Fingerprint: preview.sha256Fingerprint,
        sha1Fingerprint: preview.sha1Fingerprint,
        subject: preview.subject,
        updatedAt: new Date().toISOString(),
      };
      setKeystoreMeta(nextMeta);
      writeStoredKeystoreMeta(selectedRepo.fullName, nextMeta);
      setStatusMsg({
        tone: 'success',
        text: 'Keystore permanen berhasil dibuat dan disimpan ke GitHub Actions Secrets. Unduh cadangan .keystore dan daftarkan SHA-256 di Android Developer Console.',
      });
      void fetchSigningStatus(selectedRepo);
    } catch {
      setStatusMsg({
        tone: 'error',
        text: 'Kesalahan jaringan saat membuat keystore permanen.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleKeystoreFilePick = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]!);
    }
    setImportKeystoreBase64(btoa(binary));
    setImportKeystoreName(file.name);
  };

  const handleUploadExistingKeystore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRepo || !importKeystoreBase64 || !importKeystorePass) return;
    setBusyAction('keyupload');
    setStatusMsg(null);
    try {
      const resp = await fetch('/api/github/android-signing/upload', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner: selectedRepo.owner,
          repo: selectedRepo.name,
          keystoreBase64: importKeystoreBase64,
          keystorePassword: importKeystorePass,
          keyAlias: importKeyAlias || 'guruadminpro',
          keyPassword: importKeystorePass,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        packageId?: string;
        alias?: string;
        sha256Fingerprint?: string | null;
        sha1Fingerprint?: string | null;
        subject?: string | null;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        setStatusMsg({
          tone: 'error',
          text: data.error || 'Gagal mengimpor keystore ke GitHub Secrets.',
        });
        return;
      }
      const preview: GeneratedKeystorePreview = {
        packageId: data.packageId || 'id.sch.guruadminpro.app',
        alias: data.alias || importKeyAlias || 'guruadminpro',
        password: importKeystorePass,
        keystoreBase64: importKeystoreBase64,
        sha256Fingerprint: data.sha256Fingerprint ?? null,
        sha1Fingerprint: data.sha1Fingerprint ?? null,
        subject: data.subject ?? null,
      };
      setGeneratedKeystore(preview);
      const nextMeta: KeystorePublicMetadata = {
        packageId: preview.packageId,
        alias: preview.alias,
        sha256Fingerprint: preview.sha256Fingerprint,
        sha1Fingerprint: preview.sha1Fingerprint,
        subject: preview.subject,
        updatedAt: new Date().toISOString(),
      };
      setKeystoreMeta(nextMeta);
      writeStoredKeystoreMeta(selectedRepo.fullName, nextMeta);
      setImportKeystorePass('');
      setShowImportKeystore(false);
      setStatusMsg({
        tone: 'success',
        text: 'Keystore permanen berhasil diverifikasi dan disimpan ke GitHub Actions Secrets.',
      });
      void fetchSigningStatus(selectedRepo);
    } catch {
      setStatusMsg({
        tone: 'error',
        text: 'Kesalahan jaringan saat mengunggah keystore.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleAdiFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    setAdiContent(text.trim());
    setAdiFileName(file.name);
  };

  const handleSaveAdiProperties = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRepo || !adiContent.trim()) return;
    setBusyAction('adi');
    setStatusMsg(null);
    try {
      const resp = await fetch('/api/github/android-signing/adi', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner: selectedRepo.owner,
          repo: selectedRepo.name,
          content: adiContent.trim(),
        }),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) {
        setStatusMsg({
          tone: 'error',
          text: data.error || 'Gagal menyimpan adi-registration.properties.',
        });
        return;
      }
      setStatusMsg({
        tone: 'success',
        text: 'Kode verifikasi kepemilikan (adi-registration.properties) berhasil didaftarkan ke GitHub Secrets. Jalankan Build APK agar file terpasang di dalam installer.',
      });
      setAdiContent('');
      setAdiFileName('');
      void fetchSigningStatus(selectedRepo);
    } catch {
      setStatusMsg({
        tone: 'error',
        text: 'Kesalahan jaringan saat menyimpan adi-registration.properties.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadKeystoreBackup = () => {
    if (!generatedKeystore) return;
    const raw = atob(generatedKeystore.keystoreBase64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) {
      bytes[i] = raw.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: 'application/x-pkcs12' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'guru-admin-pro-release.keystore';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadKeystoreNotes = () => {
    if (!generatedKeystore) return;
    const summary = [
      'GURU ADMIN PRO — CADANGAN KEYSTORE PERMANEN ANDROID',
      '======================================================',
      `Package Name (App ID) : ${generatedKeystore.packageId}`,
      `Key Alias             : ${generatedKeystore.alias}`,
      `Keystore Password     : ${generatedKeystore.password}`,
      `Key Password          : ${generatedKeystore.password}`,
      `SHA-256 Fingerprint   : ${generatedKeystore.sha256Fingerprint || '-'}`,
      `SHA-1 Fingerprint     : ${generatedKeystore.sha1Fingerprint || '-'}`,
      `Subject               : ${generatedKeystore.subject || '-'}`,
      '',
      'PENTING:',
      '- Simpan file guru-admin-pro-release.keystore dan catatan ini di tempat aman.',
      '- Daftarkan Package Name & SHA-256 Fingerprint di atas pada Android Developer Console.',
    ].join('\n');
    const blob = new Blob([summary], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'guru-admin-pro-keystore-info.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const hasApkArtifact =
    Boolean(latestRelease) ||
    workflowRuns.some((r) => r.artifacts && r.artifacts.length > 0);

  return (
    <section
      id="github-apk-section"
      className="glass-surface rounded-2xl p-6 space-y-4 lg:col-span-2"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FolderGit2 className="w-5 h-5 text-blue-600" />
            <span>Integrasi GitHub (Backup Repositori & Build Actions)</span>
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
            Hubungkan akun GitHub Anda untuk menyimpan cadangan database sekolah ke repositori pribadi, memulihkan data lintas perangkat, dan memantau build Android (.APK).
          </p>
        </div>

        {connected && ghUser ? (
          <div className="flex items-center gap-2 shrink-0">
            {isSafeGitHubUrl(ghUser.htmlUrl) && (
              <a
                href={ghUser.htmlUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-xl bg-white/70 dark:bg-slate-900/60 border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-2"
              >
                <img
                  src={ghUser.avatarUrl}
                  alt={ghUser.login}
                  className="w-5 h-5 rounded-full"
                />
                <span>@{ghUser.login}</span>
                <ExternalLink className="w-3 h-3 text-slate-400" />
              </a>
            )}
            <button
              type="button"
              onClick={handleDisconnect}
              className="px-3 py-2 rounded-xl bg-red-500/10 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Putuskan</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleConnect}
            disabled={connecting || loadingStatus}
            className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 text-white text-xs font-semibold flex items-center gap-2 shrink-0 disabled:opacity-60 transition-colors"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
              <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
            </svg>
            <span>{connecting ? 'Menghubungkan...' : 'Hubungkan dengan GitHub'}</span>
          </button>
        )}
      </div>

      {statusMsg && (
        <div
          role={statusMsg.tone === 'error' ? 'alert' : 'status'}
          className={`rounded-xl px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 border ${
            statusMsg.tone === 'error'
              ? 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
              : statusMsg.tone === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-blue-500/10 border-blue-500/30 text-blue-700 dark:text-blue-300'
          }`}
        >
          <span>{statusMsg.text}</span>
          {isSafeGitHubUrl(statusMsg.linkUrl) && (
            <a
              href={statusMsg.linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline flex items-center gap-1"
            >
              <span>Lihat di GitHub</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      )}

      {/* 4-Step GitHub -> Permanent Keystore -> Android APK Progress Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
        <div
          className={`rounded-xl px-3.5 py-2.5 border flex items-center gap-2.5 ${
            connected
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
              : 'bg-white/50 dark:bg-slate-900/40 border-slate-200/70 dark:border-slate-700/60 text-slate-700 dark:text-slate-300'
          }`}
        >
          <span
            className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${
              connected
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            {connected ? <Check className="w-3.5 h-3.5" /> : '1'}
          </span>
          <div className="min-w-0">
            <p className="font-bold truncate">Hubungkan GitHub</p>
            <p className="text-[11px] opacity-80 truncate">
              {connected ? `Terhubung @${ghUser?.login || 'github'}` : 'OAuth repositori & workflow'}
            </p>
          </div>
        </div>

        <div
          className={`rounded-xl px-3.5 py-2.5 border flex items-center gap-2.5 ${
            signingStatus?.configured
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
              : 'bg-white/50 dark:bg-slate-900/40 border-slate-200/70 dark:border-slate-700/60 text-slate-700 dark:text-slate-300'
          }`}
        >
          <span
            className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${
              signingStatus?.configured
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            {signingStatus?.configured ? <Check className="w-3.5 h-3.5" /> : '2'}
          </span>
          <div className="min-w-0">
            <p className="font-bold truncate">Keystore Permanen</p>
            <p className="text-[11px] opacity-80 truncate">
              {signingStatus?.configured ? 'Secrets GitHub aktif' : 'Wajib untuk Android Console'}
            </p>
          </div>
        </div>

        <div
          className={`rounded-xl px-3.5 py-2.5 border flex items-center gap-2.5 ${
            workflowAvailable
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
              : 'bg-white/50 dark:bg-slate-900/40 border-slate-200/70 dark:border-slate-700/60 text-slate-700 dark:text-slate-300'
          }`}
        >
          <span
            className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${
              workflowAvailable
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            {workflowAvailable ? <Check className="w-3.5 h-3.5" /> : '3'}
          </span>
          <div className="min-w-0">
            <p className="font-bold truncate">Kirim Kode &amp; Workflow</p>
            <p className="text-[11px] opacity-80 truncate">
              {workflowAvailable ? 'Auto-build aktif' : 'Push sumber + workflow APK'}
            </p>
          </div>
        </div>

        <div
          className={`rounded-xl px-3.5 py-2.5 border flex items-center gap-2.5 ${
            hasApkArtifact
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
              : 'bg-white/50 dark:bg-slate-900/40 border-slate-200/70 dark:border-slate-700/60 text-slate-700 dark:text-slate-300'
          }`}
        >
          <span
            className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${
              hasApkArtifact
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            {hasApkArtifact ? <Check className="w-3.5 h-3.5" /> : '4'}
          </span>
          <div className="min-w-0">
            <p className="font-bold truncate">Build &amp; Unduh .APK</p>
            <p className="text-[11px] opacity-80 truncate">
              {hasApkArtifact ? 'Installer APK tersedia' : 'Build otomatis di GitHub'}
            </p>
          </div>
        </div>
      </div>

      {hasOriginMismatch && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 text-xs flex flex-wrap items-center justify-between gap-2">
          <span className="text-amber-900 dark:text-amber-200">
            Domain halaman saat ini (<code className="font-mono">{browserOrigin}</code>) berbeda dengan URL server utama. Agar login popup GitHub berhasil, buka aplikasi pada origin utama.
          </span>
          <a
            href={serverHomepageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold inline-flex items-center gap-1 shrink-0"
          >
            <span>Buka Origin Utama</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      )}

      {configured && !connected && (
        <div className="rounded-xl bg-blue-500/10 border border-blue-500/25 p-3.5 space-y-2.5 text-xs">
          <p className="font-semibold text-slate-800 dark:text-slate-100">
            Pastikan <strong>Authorization callback URL</strong> di{' '}
            <a
              href="https://github.com/settings/developers"
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-blue-700 dark:text-blue-300"
            >
              GitHub OAuth App
            </a>{' '}
            Anda persis sama dengan URL berikut (jika muncul pesan{' '}
            <em>&ldquo;The redirect_uri is not associated with this application&rdquo;</em> — misalnya setelah remix atau berpindah antara Preview &amp; Shared URL):
          </p>
          <div className="space-y-2">
            <div>
              <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Homepage URL:
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-3 py-2 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] break-all select-all">
                  {homepageUrl}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void copyTextToClipboard(homepageUrl.trim()).then((ok) => {
                      if (ok) {
                        setCopiedHomepage(true);
                        setTimeout(() => setCopiedHomepage(false), 2000);
                      }
                    });
                  }}
                  className="px-3 py-2 rounded-lg border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedHomepage ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedHomepage ? 'Disalin' : 'Salin Homepage'}</span>
                </button>
              </div>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Authorization callback URL:
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-3 py-2 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] break-all select-all">
                  {callbackUrl}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void copyTextToClipboard(callbackUrl.trim()).then((ok) => {
                      if (ok) {
                        setCopiedCallback(true);
                        setTimeout(() => setCopiedCallback(false), 2000);
                      }
                    });
                  }}
                  className="px-3 py-2 rounded-lg border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedCallback ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCallback ? 'Disalin' : 'Salin Callback'}</span>
                </button>
              </div>
            </div>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-300">
            Catatan: GitHub OAuth App hanya mengizinkan 1 callback URL aktif. Jika ingin URL Preview dan Shared bekerja bersamaan tanpa mengganti callback, gunakan{' '}
            <a
              href="https://github.com/settings/apps"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-blue-700 dark:text-blue-300"
            >
              GitHub App
            </a>{' '}
            (mendukung hingga 10 callback URL).
          </p>
        </div>
      )}

      {!configured && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 space-y-3 text-xs">
          <p className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4" />
            <span>Konfigurasi GitHub OAuth Diperlukan Sebelum Menyambungkan</span>
          </p>
          <ol className="text-slate-700 dark:text-slate-300 list-decimal pl-4 space-y-1">
            <li>
              Buat OAuth App baru di{' '}
              <a
                href="https://github.com/settings/developers"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold underline text-blue-700 dark:text-blue-300"
              >
                github.com/settings/developers
              </a>
              .
            </li>
            <li>Isi <strong>Homepage URL</strong> dan <strong>Authorization callback URL</strong> persis dengan URL valid di bawah ini (pastikan diawali <code className="font-mono">https://</code> tanpa spasi).</li>
            <li>
              Simpan <code className="font-mono font-semibold">GITHUB_CLIENT_ID</code> dan{' '}
              <code className="font-mono font-semibold">GITHUB_CLIENT_SECRET</code> di{' '}
              <strong>Settings &gt; Secrets</strong>, lalu klik <strong>Hubungkan dengan GitHub</strong>.
            </li>
          </ol>
          <div className="space-y-2">
            <div>
              <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Homepage URL:
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-3 py-2 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] break-all select-all">
                  {homepageUrl}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void copyTextToClipboard(homepageUrl.trim()).then((ok) => {
                      if (ok) {
                        setCopiedHomepage(true);
                        setTimeout(() => setCopiedHomepage(false), 2000);
                      }
                    });
                  }}
                  className="px-3 py-2 rounded-lg border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedHomepage ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedHomepage ? 'Disalin' : 'Salin Homepage'}</span>
                </button>
              </div>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Authorization callback URL:
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-3 py-2 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] break-all select-all">
                  {callbackUrl}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void copyTextToClipboard(callbackUrl.trim()).then((ok) => {
                      if (ok) {
                        setCopiedCallback(true);
                        setTimeout(() => setCopiedCallback(false), 2000);
                      }
                    });
                  }}
                  className="px-3 py-2 rounded-lg border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedCallback ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCallback ? 'Disalin' : 'Salin Callback'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {connected && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
          {/* Repo Selector & Backup/Restore */}
          <div className="p-4 rounded-xl bg-white/60 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/60 space-y-3">
            <div className="flex items-center justify-between">
              <label htmlFor="gh-repo-select" className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <GitBranch className="w-4 h-4 text-blue-600" />
                <span>Repositori Target</span>
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void fetchRepos()}
                  disabled={loadingRepos}
                  className="p-1.5 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                  aria-label="Muat ulang daftar repositori"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingRepos ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowCreateRepo((v) => !v)}
                  className="px-2.5 py-1 rounded-lg bg-blue-500/10 text-blue-700 dark:text-blue-300 text-[11px] font-semibold flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  <span>Repo Baru</span>
                </button>
              </div>
            </div>

            {showCreateRepo && (
              <form onSubmit={handleCreateRepo} className="p-3 rounded-xl bg-white/80 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
                <input
                  type="text"
                  value={newRepoName}
                  onChange={(e) => setNewRepoName(e.target.value)}
                  placeholder="nama-repositori-sekolah"
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-xs font-mono"
                />
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newRepoPrivate}
                      onChange={(e) => setNewRepoPrivate(e.target.checked)}
                    />
                    <span>Repositori Privat</span>
                  </label>
                  <button
                    type="submit"
                    disabled={busyAction === 'create'}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold disabled:opacity-60"
                  >
                    {busyAction === 'create' ? 'Membuat...' : 'Buat di GitHub'}
                  </button>
                </div>
              </form>
            )}

            <select
              id="gh-repo-select"
              value={selectedFullName}
              onChange={(e) => setSelectedFullName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white/90 dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-xs font-mono"
            >
              {repos.length === 0 && <option value="">Belum ada repositori</option>}
              {repos.map((r) => (
                <option key={r.id} value={r.fullName}>
                  {r.fullName} ({r.isPrivate ? 'Privat' : 'Publik'} · {r.defaultBranch})
                </option>
              ))}
            </select>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={!selectedRepo || busyAction !== null}
                onClick={handleBackupToGitHub}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{busyAction === 'backup' ? 'Mengunggah...' : 'Backup Database ke GitHub'}</span>
              </button>
              <button
                type="button"
                disabled={!selectedRepo || busyAction !== null}
                onClick={handleRestoreFromGitHub}
                className="px-3.5 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 disabled:opacity-50 text-xs font-semibold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{busyAction === 'restore' ? 'Mengambil...' : 'Pulihkan dari GitHub'}</span>
              </button>
            </div>
          </div>

          {/* GitHub Actions Native Build Status */}
          <div className="p-4 rounded-xl bg-white/60 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/60 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Smartphone className="w-4 h-4 text-blue-600" />
                <span>GitHub Actions (Build Android .APK)</span>
              </span>
              {selectedRepo && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void fetchWorkflows(selectedRepo)}
                    className="p-1.5 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                    aria-label="Muat ulang status workflow"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={handlePushProjectToGitHub}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 disabled:opacity-50 ${
                      workflowAvailable
                        ? 'border border-slate-300/70 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800'
                        : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                    }`}
                  >
                    <Rocket className="w-3 h-3" />
                    <span>
                      {busyAction === 'push'
                        ? 'Mengirim Kode...'
                        : workflowAvailable
                          ? 'Sinkronkan Ulang Kode'
                          : 'Kirim Kode & Workflow APK'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={!workflowAvailable || busyAction !== null}
                    onClick={handleTriggerWorkflow}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-[11px] font-semibold flex items-center gap-1"
                  >
                    <Play className="w-3 h-3" />
                    <span>{busyAction === 'dispatch' ? 'Memicu...' : 'Jalankan Build'}</span>
                  </button>
                </div>
              )}
            </div>

            {selectedRepo && !signingStatus?.configured && (
              <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-900 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    <strong>Keystore Permanen Belum Aktif:</strong> Build tetap berjalan otomatis agar APK langsung bisa diinstal. Aktifkan Keystore Permanen untuk update APK tanpa uninstall dan rilis Google Play Console.
                  </span>
                </div>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleGeneratePermanentKeystore}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>
                    {busyAction === 'keygen'
                      ? 'Menyimpan...'
                      : 'Buat & Simpan Keystore Permanen'}
                  </span>
                </button>
              </div>
            )}

            {latestRelease && selectedRepo && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-emerald-800 dark:text-emerald-200">
                      Installer .APK Siap Dipasang ({latestRelease.apkName})
                    </p>
                    <p className="text-[11px] text-emerald-700/90 dark:text-emerald-300/90">
                      Ukuran {Math.max(1, Math.round(latestRelease.sizeInBytes / (1024 * 1024)))} MB · {latestRelease.signingMode || 'Signed Universal Release (Android 8.0+)'}
                    </p>
                  </div>
                </div>
                {latestRelease.sha256Fingerprint && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg bg-white/70 dark:bg-slate-900/60 px-2.5 py-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      SHA-256:
                    </span>
                    <code className="font-mono text-[10px] text-slate-900 dark:text-slate-100 break-all flex-1">
                      {latestRelease.sha256Fingerprint}
                    </code>
                    <button
                      type="button"
                      onClick={() =>
                        copyValue('release-sha256', latestRelease.sha256Fingerprint!)
                      }
                      className="px-2 py-1 rounded border border-slate-300/70 dark:border-slate-700 text-[10px] font-semibold inline-flex items-center gap-1 shrink-0"
                    >
                      {copiedField === 'release-sha256' ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedField === 'release-sha256' ? 'Disalin' : 'Salin'}</span>
                    </button>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <a
                    href={`/api/github/release-apk?owner=${encodeURIComponent(selectedRepo.owner)}&repo=${encodeURIComponent(selectedRepo.name)}&assetId=${latestRelease.assetId}`}
                    download={latestRelease.apkName}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh Langsung .APK</span>
                  </a>
                  {!selectedRepo.isPrivate && isSafeGitHubUrl(latestRelease.apkUrl) && (
                    <button
                      type="button"
                      onClick={() => {
                        void copyTextToClipboard(latestRelease.apkUrl).then((ok) => {
                          if (ok) {
                            setCopiedApkLink(true);
                            setTimeout(() => setCopiedApkLink(false), 2000);
                          }
                        });
                      }}
                      className="px-3 py-1.5 rounded-lg border border-emerald-600/40 text-emerald-800 dark:text-emerald-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedApkLink ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedApkLink ? 'Link .APK Disalin' : 'Salin Link .APK'}</span>
                    </button>
                  )}
                  {isSafeGitHubUrl(latestRelease.htmlUrl) && (
                    <a
                      href={latestRelease.htmlUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg border border-slate-300/70 dark:border-slate-700 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <span>Halaman Release</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
            )}

            {!workflowAvailable ? (
              <div className="rounded-lg bg-indigo-500/10 border border-indigo-500/20 p-3 space-y-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <p>
                  Workflow <code className="font-mono font-semibold">build-native-apps.yml</code> belum ada di repositori terpilih.
                </p>
                <p>
                  Klik <strong>Kirim Kode &amp; Workflow APK</strong> di atas untuk mengunggah kode sumber aplikasi beserta konfigurasi Capacitor Android ke repositori <strong>{selectedRepo?.fullName || 'GitHub'}</strong>, lalu jalankan build APK otomatis.
                </p>
              </div>
            ) : workflowRuns.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Workflow siap dijalankan otomatis setiap sinkronisasi kode atau saat klik <strong>Jalankan Build</strong>.
              </p>
            ) : (
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {workflowRuns.map((run) => (
                  <div
                    key={run.id}
                    className="px-3 py-2 rounded-lg bg-white/80 dark:bg-slate-950/50 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold capitalize">
                          {run.conclusion || run.status}
                        </span>
                        <span className="text-slate-500 ml-2 text-[11px]">
                          {new Date(run.createdAt).toLocaleString('id-ID')}
                        </span>
                      </div>
                      {isSafeGitHubUrl(run.htmlUrl) && (
                        <a
                          href={run.htmlUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-600 dark:text-blue-300 font-semibold flex items-center gap-1 shrink-0"
                        >
                          <span>Detail &amp; Artifact</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                    {run.artifacts && run.artifacts.length > 0 && isSafeGitHubUrl(run.htmlUrl) && (
                      <div className="flex flex-wrap gap-1.5">
                        {run.artifacts.map((art) => (
                          <a
                            key={art.id}
                            href={run.htmlUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono text-[10px] font-semibold inline-flex items-center gap-1 hover:bg-emerald-500/25 transition-colors"
                          >
                            <Download className="w-3 h-3" />
                            <span>
                              Artifact {art.name} ({Math.max(1, Math.round(art.sizeInBytes / (1024 * 1024)))} MB)
                            </span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-lg bg-slate-900/5 dark:bg-white/5 border border-slate-200/70 dark:border-slate-700/60 p-3 text-[11px] text-slate-600 dark:text-slate-300 space-y-1.5 leading-relaxed">
              <p className="font-bold text-slate-800 dark:text-slate-100">
                Alur Distribusi &amp; Mengatasi Peringatan &ldquo;Developer Tidak Terverifikasi / Play Protect&rdquo;:
              </p>
              <ol className="list-decimal pl-4 space-y-0.5">
                <li>
                  Pastikan memakai <strong>Keystore Permanen</strong> (bukan keystore sementara). Workflow ini kini menghasilkan <strong>GURU-ADMIN-PRO.apk</strong> (instalasi langsung) dan <strong>GURU-ADMIN-PRO.aab</strong> (siap unggah ke Google Play Store).
                </li>
                <li>
                  Daftarkan Package ID <code className="font-mono font-semibold">{signingPackageId}</code> + <strong>SHA-256 Fingerprint</strong> serta isi <code className="font-mono">adi-registration.properties</code> di <strong>Google Play / Android Developer Console</strong> (dan publikasikan ke <code className="font-mono">/.well-known/adi-registration.properties</code>) agar perangkat Android memverifikasi identitas pengembang secara resmi.
                </li>
                <li>
                  Untuk distribusi instan tanpa blokir APK di HP semua pengguna, bagikan link publik Web/PWA hasil <strong>Publish</strong> agar pengguna bisa memasang langsung via browser.
                </li>
              </ol>
            </div>
          </div>

          {/* Permanent Keystore & Android Developer Console Verification Panel */}
          {selectedRepo && (
            <div className="p-4 rounded-xl bg-white/60 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/60 space-y-4 lg:col-span-2">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>Keystore Permanen &amp; Registrasi Android Developer Console</span>
                  </h3>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                    Tanda tangan digital permanen disimpan terenkripsi di GitHub Actions Secrets agar setiap build otomatis dipercaya perangkat Android guru dan admin sekolah.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                      signingStatus?.configured
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {signingStatus?.configured
                      ? 'Keystore Permanen Aktif'
                      : 'Belum Dikonfigurasi'}
                  </span>
                  <button
                    type="button"
                    onClick={() => void fetchSigningStatus(selectedRepo)}
                    className="p-1.5 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                    aria-label="Periksa ulang status keystore"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-white/80 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-slate-800 dark:text-slate-200">
                      1. Identitas Paket, SHA-256 &amp; Keystore Permanen
                    </p>
                    <a
                      href="https://play.google.com/console"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-semibold text-blue-600 dark:text-blue-300 hover:underline inline-flex items-center gap-1 shrink-0"
                    >
                      <span>Buka Console</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                        Package ID (User):
                      </span>
                      <code className="font-mono text-[11px] font-semibold text-slate-900 dark:text-white flex-1 truncate">
                        {signingPackageId}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyValue('pkg-id', signingPackageId)}
                        className="px-2 py-1 rounded border border-slate-300/70 dark:border-slate-700 text-[10px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {copiedField === 'pkg-id' ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedField === 'pkg-id' ? 'Disalin' : 'Salin'}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                        Package ID (Dev):
                      </span>
                      <code className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300 flex-1 truncate">
                        id.sch.guruadminpro.dev
                      </code>
                      <button
                        type="button"
                        onClick={() => copyValue('pkg-id-dev', 'id.sch.guruadminpro.dev')}
                        className="px-2 py-1 rounded border border-slate-300/70 dark:border-slate-700 text-[10px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {copiedField === 'pkg-id-dev' ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedField === 'pkg-id-dev' ? 'Disalin' : 'Salin'}</span>
                      </button>
                    </div>

                    {(generatedKeystore?.sha256Fingerprint ||
                      keystoreMeta?.sha256Fingerprint ||
                      latestRelease?.sha256Fingerprint) && (
                      <div className="rounded-lg bg-slate-100/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 px-2.5 py-2 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                            SHA-256 Fingerprint Aktif
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              copyValue(
                                'active-sha256',
                                (generatedKeystore?.sha256Fingerprint ||
                                  keystoreMeta?.sha256Fingerprint ||
                                  latestRelease?.sha256Fingerprint)!,
                              )
                            }
                            className="px-2 py-0.5 rounded border border-slate-300/70 dark:border-slate-700 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            {copiedField === 'active-sha256' ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{copiedField === 'active-sha256' ? 'Disalin' : 'Salin SHA-256'}</span>
                          </button>
                        </div>
                        <code className="block font-mono text-[10px] font-semibold text-slate-900 dark:text-slate-100 break-all">
                          {generatedKeystore?.sha256Fingerprint ||
                            keystoreMeta?.sha256Fingerprint ||
                            latestRelease?.sha256Fingerprint}
                        </code>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono">
                    <span className={signingStatus?.hasKeystore ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500'}>
                      {signingStatus?.hasKeystore ? '✓' : '○'} KEYSTORE_BASE64
                    </span>
                    <span className={signingStatus?.hasKeystorePassword ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500'}>
                      {signingStatus?.hasKeystorePassword ? '✓' : '○'} KEYSTORE_PASSWORD
                    </span>
                    <span className={signingStatus?.hasKeyAlias ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500'}>
                      {signingStatus?.hasKeyAlias ? '✓' : '○'} KEY_ALIAS
                    </span>
                    <span className={signingStatus?.hasKeyPassword ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500'}>
                      {signingStatus?.hasKeyPassword ? '✓' : '○'} KEY_PASSWORD
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {!signingStatus?.configured || confirmRegenerateKeystore ? (
                      <>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={handleGeneratePermanentKeystore}
                          className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>
                            {busyAction === 'keygen'
                              ? 'Membuat & Menyimpan...'
                              : confirmRegenerateKeystore
                                ? 'Konfirmasi Buat Keystore Baru'
                                : 'Buat & Simpan Keystore Permanen'}
                          </span>
                        </button>
                        {confirmRegenerateKeystore && (
                          <button
                            type="button"
                            onClick={() => setConfirmRegenerateKeystore(false)}
                            className="px-3 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                          >
                            Batal
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => setConfirmRegenerateKeystore(true)}
                        className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Buat Ulang Keystore Permanen</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowImportKeystore((v) => !v)}
                      className="px-3 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Impor File .keystore</span>
                    </button>
                  </div>

                  {confirmRegenerateKeystore && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
                      Membuat ulang keystore akan mengganti SHA-256 fingerprint. Jika sertifikat baru dibuat, daftarkan ulang SHA-256 baru dan <code>adi-registration.properties</code> ke Android Developer Console.
                    </p>
                  )}

                  {showImportKeystore && (
                    <form
                      onSubmit={handleUploadExistingKeystore}
                      className="mt-2 p-3 rounded-xl bg-slate-100/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2"
                    >
                      <label className="block text-[11px] font-semibold">
                        Pilih file .keystore / .p12 / .jks:
                        <input
                          type="file"
                          accept=".keystore,.p12,.jks"
                          onChange={handleKeystoreFilePick}
                          className="mt-1 block w-full text-[11px]"
                        />
                      </label>
                      {importKeystoreName && (
                        <p className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                          File dipilih: {importKeystoreName}
                        </p>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={importKeyAlias}
                          onChange={(e) => setImportKeyAlias(e.target.value)}
                          placeholder="Alias (cth: guruadminpro)"
                          className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300/70 dark:border-slate-700 text-xs font-mono"
                        />
                        <input
                          type="password"
                          value={importKeystorePass}
                          onChange={(e) => setImportKeystorePass(e.target.value)}
                          placeholder="Password keystore"
                          className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300/70 dark:border-slate-700 text-xs"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={
                          busyAction === 'keyupload' ||
                          !importKeystoreBase64 ||
                          !importKeystorePass
                        }
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50"
                      >
                        {busyAction === 'keyupload'
                          ? 'Memverifikasi...'
                          : 'Verifikasi & Simpan ke GitHub'}
                      </button>
                    </form>
                  )}
                </div>

                {/* Right sub-card: ADI Ownership Verification */}
                <div className="rounded-xl bg-white/80 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-slate-800 dark:text-slate-200">
                      2. Registrasi adi-registration.properties
                    </p>
                    <span
                      className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded ${
                        signingStatus?.hasAdiRegistration
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {signingStatus?.hasAdiRegistration ? 'ADI Terpasang' : 'Belum Diisi'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                    Unggah file <code className="font-mono">adi-registration.properties</code> dari Android Developer Console atau tempel isinya di bawah, lalu jalankan Build APK agar terpasang ke <code className="font-mono">assets/adi-registration.properties</code>.
                  </p>
                  <form onSubmit={handleSaveAdiProperties} className="space-y-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300/70 dark:border-slate-700 text-[11px] font-semibold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{adiFileName ? `File: ${adiFileName}` : 'Pilih File adi-registration.properties'}</span>
                      <input
                        type="file"
                        accept=".properties,.txt"
                        onChange={handleAdiFilePick}
                        className="sr-only"
                      />
                    </label>
                    <textarea
                      rows={3}
                      value={adiContent}
                      onChange={(e) => setAdiContent(e.target.value)}
                      placeholder="Tempel isi adi-registration.properties dari Android Developer Console..."
                      className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300/70 dark:border-slate-700 text-[11px] font-mono"
                    />
                    <button
                      type="submit"
                      disabled={busyAction === 'adi' || !adiContent.trim()}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-slate-900 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      {busyAction === 'adi'
                        ? 'Menyimpan...'
                        : signingStatus?.hasAdiRegistration
                          ? 'Daftarkan Ulang adi-registration.properties'
                          : 'Simpan adi-registration.properties'}
                    </button>
                  </form>
                </div>
              </div>

              {generatedKeystore && (
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-emerald-900 dark:text-emerald-200">
                      Keystore Permanen Siap — Segera Unduh Cadangan &amp; Daftarkan SHA-256 ke Android Developer Console
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleDownloadKeystoreBackup}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Unduh File .keystore</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadKeystoreNotes}
                        className="px-3 py-1.5 rounded-lg border border-emerald-600/40 text-emerald-900 dark:text-emerald-200 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Unduh Catatan SHA-256 (.txt)</span>
                      </button>
                    </div>
                  </div>
                  {generatedKeystore.sha256Fingerprint && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-white/80 dark:bg-slate-900/70 px-3 py-2">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        SHA-256 Fingerprint:
                      </span>
                      <code className="font-mono text-[11px] font-semibold text-slate-900 dark:text-white break-all flex-1">
                        {generatedKeystore.sha256Fingerprint}
                      </code>
                      <button
                        type="button"
                        onClick={() =>
                          copyValue('gen-sha256', generatedKeystore.sha256Fingerprint!)
                        }
                        className="px-2.5 py-1 rounded border border-slate-300/70 dark:border-slate-700 text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        {copiedField === 'gen-sha256' ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedField === 'gen-sha256' ? 'Disalin' : 'Salin SHA-256'}</span>
                      </button>
                    </div>
                  )}
                  <p className="text-[11px] text-emerald-800 dark:text-emerald-300">
                    Alias: <code className="font-mono font-semibold">{generatedKeystore.alias}</code> · Password telah tersimpan terenkripsi di GitHub Secrets dan disertakan dalam file catatan `.txt`.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
