import { useCallback, useEffect, useRef, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import { createSeedDatabase } from '../data/seed';
import type {
  ActivityLog,
  AppDatabase,
  AppThemeId,
  SyncConflict,
  UserAccount,
  UserRole,
} from '../types';
import { reconcileAdminAccounts, resolveInitialSessionUserId } from '../utils/auth';
import { generateInternalId, mergeMissingTeacherSubjects } from '../utils/calculations';
import { resolveAppThemeId } from '../utils/themes';
import { computeDatabaseContentHash, getOrCreateDeviceId, shouldAcceptRemoteSnapshot } from '../utils/sync';
import { APP_VARIANT, recordDevDiagnostic } from '../config/appVariant';
import {
  consumeGoogleRedirectResult,
  db as firestoreDb,
  getLastGoogleRedirectError,
  getWorkspaceAccessToken,
  isUnauthorizedDomainError,
  signInWithGoogleFirebaseWithFallback,
  signOutFirebase,
  subscribeFirebaseAuth,
  waitForGoogleRedirectOrCurrentUser,
} from '../lib/firebase';
import {
  checkIsFirebaseAdmin,
  createEmptySyncTracker,
  ensureFirebaseUserMembership,
  fetchFullSchoolFromFirestore,
  subscribeSchoolRealtimeSync,
  syncChangesToFirestore,
  type SyncedStateTracker,
} from '../lib/firebaseSync';
import {
  detectDeviceLabel,
  loadStoredMasterBinding,
  pullMasterDatabaseFromSheet,
  pullMasterViaAppsScript,
  pushMasterDatabaseToSheet,
  pushMasterViaAppsScript,
  saveStoredMasterBinding,
} from '../lib/googleSheetsMaster';

const DB_STORAGE_KEY = APP_VARIANT.storageDbKey;
const SESSION_STORAGE_KEY = APP_VARIANT.storageSessionKey;
const THEME_STORAGE_KEY = 'guru_admin_pro_theme_v1';
const APP_THEME_STORAGE_KEY = 'guru_admin_pro_app_theme_v1';
const PENDING_GOOGLE_SYNC_KEY = 'guru_admin_pro_pending_google_sync_v1';

export type CloudSyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'needs-auth' | 'error';

interface StoredSession {
  userId: string;
  remember: boolean;
}

function normalizeLoadedDatabase(parsed: AppDatabase): AppDatabase {
  const seed = createSeedDatabase();
  const reconciledUsers = reconcileAdminAccounts(
    Array.isArray(parsed.users) ? parsed.users : [],
    seed.users,
  );
  const teachersList = Array.isArray(parsed.teachers) ? parsed.teachers : [];
  const currentSubjects = Array.isArray(parsed.school?.subjects) ? parsed.school.subjects : [];
  const isStaleSeedSubjects =
    teachersList.length === 0 &&
    JSON.stringify(currentSubjects) === JSON.stringify(seed.school.subjects);
  const syncedSubjects = isStaleSeedSubjects
    ? []
    : mergeMissingTeacherSubjects(currentSubjects, teachersList);

  return {
    ...seed,
    ...parsed,
    school: {
      ...seed.school,
      ...parsed.school,
      gradingFormula: parsed.school?.gradingFormula ?? seed.school.gradingFormula,
      subjects: syncedSubjects,
    },
    users: reconciledUsers,
    teachers: teachersList,
    classes: Array.isArray(parsed.classes) ? parsed.classes : [],
    waliKelasHistory: Array.isArray(parsed.waliKelasHistory) ? parsed.waliKelasHistory : [],
    extracurricularAssignments: Array.isArray(parsed.extracurricularAssignments)
      ? parsed.extracurricularAssignments
      : [],
    extracurricularGrades: Array.isArray(parsed.extracurricularGrades)
      ? parsed.extracurricularGrades
      : [],
    students: Array.isArray(parsed.students) ? parsed.students : [],
    attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
    grades: Array.isArray(parsed.grades) ? parsed.grades : [],
    lessonDocuments: Array.isArray(parsed.lessonDocuments) ? parsed.lessonDocuments : [],
    activityLogs: Array.isArray(parsed.activityLogs) ? parsed.activityLogs : [],
    notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
  };
}

function loadInitialDb(): AppDatabase {
  if (typeof window === 'undefined') return createSeedDatabase();
  try {
    const raw = localStorage.getItem(DB_STORAGE_KEY);
    if (!raw) {
      const seed = createSeedDatabase();
      localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw) as AppDatabase;
    if (!parsed || !parsed.school || !Array.isArray(parsed.users)) {
      return createSeedDatabase();
    }
    return normalizeLoadedDatabase(parsed);
  } catch {
    return createSeedDatabase();
  }
}

const THEME_NAVY_INIT_KEY = 'guru_admin_pro_navy_default_v1';

export function useAppDatabase() {
  const [db, setDb] = useState<AppDatabase>(loadInitialDb);
  const [currentUserId, setCurrentUserId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const autostartParam = params.get('autostart');
    const localRaw = localStorage.getItem(SESSION_STORAGE_KEY);
    const tabRaw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    const resolved = resolveInitialSessionUserId(db.users, localRaw, tabRaw, autostartParam);
    if (!resolved && autostartParam !== '1') {
      localStorage.removeItem(SESSION_STORAGE_KEY);
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
    return resolved;
  });

  const [firebaseAuthReady, setFirebaseAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [firebaseUserEmail, setFirebaseUserEmail] = useState<string | null>(null);
  const [isFirebaseAdmin, setIsFirebaseAdmin] = useState(false);
  const [isFirebaseActiveMember, setIsFirebaseActiveMember] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>('idle');

  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    if (!localStorage.getItem(THEME_NAVY_INIT_KEY)) {
      localStorage.setItem(THEME_NAVY_INIT_KEY, '1');
      localStorage.setItem(THEME_STORAGE_KEY, 'dark');
      return true;
    }
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved ? saved === 'dark' : true;
  });

  const [appTheme, setAppTheme] = useState<AppThemeId>(() => {
    if (typeof window === 'undefined') return 'azure';
    return resolveAppThemeId(localStorage.getItem(APP_THEME_STORAGE_KEY));
  });

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncConflicts, setSyncConflicts] = useState<SyncConflict[]>([]);
  const [toast, setToast] = useState<{ id: string; message: string; tone: 'success' | 'error' | 'info' } | null>(null);

  const notify = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'success') => {
    const id = generateInternalId('MSG');
    if (tone === 'error') {
      recordDevDiagnostic('error', 'AppNotify', message);
    }
    setToast({ id, message, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3600);
  }, []);

  const latestDbRef = useRef<AppDatabase>(db);
  latestDbRef.current = db;
  const dirtyDbRef = useRef(false);

  const deviceIdRef = useRef<string>(getOrCreateDeviceId());
  const syncTrackerRef = useRef<SyncedStateTracker>(createEmptySyncTracker());
  const initialSeedHashRef = useRef<string>(computeDatabaseContentHash(createSeedDatabase()));
  const lastPushedFirebaseHashRef = useRef<string>('');
  const lastPushedSheetHashRef = useRef<string>('');
  const isFirestoreSyncingRef = useRef(false);
  const isSheetSyncingRef = useRef(false);

  useEffect(() => {
    dirtyDbRef.current = true;
    const timer = window.setTimeout(() => {
      dirtyDbRef.current = false;
      try {
        localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(latestDbRef.current));
      } catch {
        // Ignore quota exceeded on large attachments
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [db]);

  useEffect(() => {
    const flushPendingDb = () => {
      if (!dirtyDbRef.current) return;
      dirtyDbRef.current = false;
      try {
        localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(latestDbRef.current));
      } catch {
        // Ignore quota exceeded
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flushPendingDb();
    };
    window.addEventListener('pagehide', flushPendingDb);
    window.addEventListener('beforeunload', flushPendingDb);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', flushPendingDb);
      window.removeEventListener('beforeunload', flushPendingDb);
      document.removeEventListener('visibilitychange', handleVisibility);
      flushPendingDb();
    };
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeFirebaseAuth((fbUser) => {
      setFirebaseUser(fbUser);
      setFirebaseUserEmail(fbUser?.email ?? null);
      setFirebaseAuthReady(true);
      if (!fbUser) {
        setIsFirebaseAdmin(false);
        setIsFirebaseActiveMember(false);
        syncTrackerRef.current = createEmptySyncTracker();
        lastPushedFirebaseHashRef.current = '';
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!firebaseAuthReady || !firebaseUser || !firebaseUser.emailVerified || !firestoreDb) {
      return;
    }
    let active = true;
    void ensureFirebaseUserMembership(
      firebaseUser,
      latestDbRef.current.school.id,
      latestDbRef.current.users,
    ).then((res) => {
      if (!active) return;
      setIsFirebaseAdmin(res.isAdmin);
      setIsFirebaseActiveMember(res.isActiveMember);
    });
    return () => {
      active = false;
    };
  }, [firebaseAuthReady, firebaseUser]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem(THEME_STORAGE_KEY, 'light');
    }
  }, [isDark]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', appTheme);
    localStorage.setItem(APP_THEME_STORAGE_KEY, appTheme);
  }, [appTheme]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const currentUser: UserAccount | null =
    db.users.find((u) => u.id === currentUserId && u.status === 'active') ?? null;

  const applySyncedDatabase = useCallback(
    (incomingDb: AppDatabase, source: 'firebase' | 'sheets' | 'restore') => {
      const normalized = normalizeLoadedDatabase(incomingDb);
      const hash = computeDatabaseContentHash(normalized);
      lastPushedFirebaseHashRef.current = hash;
      lastPushedSheetHashRef.current = hash;
      const stamped: AppDatabase = {
        ...normalized,
        pendingSyncCount: 0,
        lastSyncedAt: new Date().toISOString(),
      };
      latestDbRef.current = stamped;
      setDb(stamped);

      if (
        currentUserId &&
        !stamped.users.some((u) => u.id === currentUserId && u.status === 'active')
      ) {
        const fallbackAdmin = stamped.users.find((u) => u.role === 'admin' && u.status === 'active');
        setCurrentUserId(fallbackAdmin?.id ?? null);
      }

      if (source === 'firebase' || source === 'sheets') {
        setCloudSyncStatus('synced');
      }
    },
    [currentUserId],
  );

  const updateDb = useCallback(
    (
      updater: (prev: AppDatabase) => AppDatabase,
      audit?: { module: string; action: string; type?: ActivityLog['type'] }
    ) => {
      setDb((prev) => {
        const next = updater(prev);
        const now = new Date().toISOString();
        const actor = next.users.find((u) => u.id === currentUserId);
        const logEntry: ActivityLog | null = audit
          ? {
              id: generateInternalId('LOG'),
              actorId: actor?.id ?? 'SYSTEM',
              actorName: actor?.fullName ?? 'Sistem Sekolah',
              actorRole: (actor?.role ?? 'admin') as UserRole,
              module: audit.module,
              action: audit.action,
              type: audit.type ?? 'data',
              createdAt: now,
            }
          : null;

        const isSyncAudit = audit?.type === 'sync';
        const nextSchoolVersion =
          isSyncAudit || next.school.version !== prev.school.version
            ? next.school.version
            : prev.school.version + 1;
        const nextSchoolUpdatedAt =
          isSyncAudit || next.school.updatedAt !== prev.school.updatedAt
            ? next.school.updatedAt
            : now;

        return {
          ...next,
          school: {
            ...next.school,
            version: nextSchoolVersion,
            updatedAt: nextSchoolUpdatedAt,
          },
          pendingSyncCount: isSyncAudit ? next.pendingSyncCount : next.pendingSyncCount + 1,
          activityLogs: logEntry ? [logEntry, ...next.activityLogs].slice(0, 200) : next.activityLogs,
        };
      });
    },
    [currentUserId]
  );

  const loginUser = useCallback(
    (user: UserAccount, remember: boolean) => {
      const now = new Date().toISOString();
      setCurrentUserId(user.id);
      const payload: StoredSession = { userId: user.id, remember };
      if (remember) {
        localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
        sessionStorage.removeItem(SESSION_STORAGE_KEY);
      } else {
        sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
        localStorage.removeItem(SESSION_STORAGE_KEY);
      }

      setDb((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === user.id ? { ...u, lastLoginAt: now } : u)),
        activityLogs: [
          {
            id: generateInternalId('LOG'),
            actorId: user.id,
            actorName: user.fullName,
            actorRole: user.role,
            module: 'Autentikasi',
            action: `Login berhasil (${user.role.toUpperCase()})`,
            type: 'auth' as const,
            createdAt: now,
          },
          ...prev.activityLogs,
        ].slice(0, 200),
      }));
    },
    []
  );

  const logoutUser = useCallback(() => {
    if (currentUser) {
      const now = new Date().toISOString();
      setDb((prev) => ({
        ...prev,
        activityLogs: [
          {
            id: generateInternalId('LOG'),
            actorId: currentUser.id,
            actorName: currentUser.fullName,
            actorRole: currentUser.role,
            module: 'Autentikasi',
            action: 'Logout aman dari sesi aktif',
            type: 'auth' as const,
            createdAt: now,
          },
          ...prev.activityLogs,
        ].slice(0, 200),
      }));
    }
    setCurrentUserId(null);
    localStorage.removeItem(SESSION_STORAGE_KEY);
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
    void signOutFirebase().catch(() => {
      // Ignore if not signed into Firebase Google Auth
    });
  }, [currentUser]);

  const executeFirestorePush = useCallback(
    async (fbUser: FirebaseUser, adminFlag: boolean, forceFull = false) => {
      if (isFirestoreSyncingRef.current) return null;
      isFirestoreSyncingRef.current = true;
      setCloudSyncStatus('syncing');
      try {
        const snapshotBefore = latestDbRef.current;
        const hashBefore = computeDatabaseContentHash(snapshotBefore);
        const result = await syncChangesToFirestore(
          snapshotBefore,
          syncTrackerRef.current,
          fbUser,
          adminFlag,
          deviceIdRef.current,
          { forceFull },
        );
        if (result.synced) {
          lastPushedFirebaseHashRef.current = hashBefore;
          const currentAfter = latestDbRef.current;
          const hashAfter = computeDatabaseContentHash(currentAfter);
          if (hashAfter === hashBefore && currentAfter.pendingSyncCount > 0) {
            const now = new Date().toISOString();
            setDb((prev) =>
              computeDatabaseContentHash(prev) === hashBefore
                ? { ...prev, pendingSyncCount: 0, lastSyncedAt: now }
                : prev,
            );
          }
          setCloudSyncStatus('synced');
        } else {
          setCloudSyncStatus(isOnline ? 'needs-auth' : 'offline');
        }
        return result;
      } catch (err) {
        setCloudSyncStatus('error');
        throw err;
      } finally {
        isFirestoreSyncingRef.current = false;
      }
    },
    [isOnline],
  );

  // Real-Time Firestore onSnapshot Listener (Laptop <-> HP instant propagation)
  useEffect(() => {
    if (
      !firestoreDb ||
      !firebaseAuthReady ||
      !firebaseUser ||
      !firebaseUser.emailVerified ||
      (!isFirebaseAdmin && !isFirebaseActiveMember)
    ) {
      return;
    }

    const unsubscribe = subscribeSchoolRealtimeSync({
      schoolId: latestDbRef.current.school.id,
      fbUser: firebaseUser,
      isAdminUser: isFirebaseAdmin,
      localDeviceId: deviceIdRef.current,
      tracker: syncTrackerRef.current,
      getLocalDb: () => latestDbRef.current,
      onEmptyRemoteSchool: () => {
        if (!isOnline || !isFirebaseAdmin) return;
        void executeFirestorePush(firebaseUser, true, true).catch(() => {
          // Will retry on next local edit or manual sync
        });
      },
      onRemoteDatabase: ({ database, remoteRevision, remoteDeviceId, remoteDeviceLabel, remoteHash }) => {
        const local = latestDbRef.current;
        const localHash = computeDatabaseContentHash(local);
        if (remoteHash === localHash) {
          lastPushedFirebaseHashRef.current = remoteHash;
          setCloudSyncStatus('synced');
          if (local.pendingSyncCount > 0) {
            setDb((prev) =>
              computeDatabaseContentHash(prev) === remoteHash
                ? { ...prev, pendingSyncCount: 0, lastSyncedAt: new Date().toISOString() }
                : prev,
            );
          }
          return;
        }

        const shouldAccept = shouldAcceptRemoteSnapshot({
          localHash,
          remoteHash,
          localRevision: syncTrackerRef.current.syncRevision,
          remoteRevision,
          localPendingSyncCount: local.pendingSyncCount,
          isLocalSeedUnmodified: localHash === initialSeedHashRef.current,
          remoteDeviceId,
          localDeviceId: deviceIdRef.current,
        });

        if (shouldAccept) {
          applySyncedDatabase(database, 'firebase');
          if (remoteDeviceId && remoteDeviceId !== deviceIdRef.current) {
            notify(
              `Data diperbarui otomatis dari ${remoteDeviceLabel || 'perangkat lain'}.`,
              'info',
            );
          }
        }
      },
      onError: (err) => {
        const msg = err instanceof Error ? err.message : String(err ?? '');
        recordDevDiagnostic('warn', 'FirestoreSync', msg);
      },
    });

    return unsubscribe;
  }, [
    applySyncedDatabase,
    db.school.id,
    executeFirestorePush,
    firebaseAuthReady,
    firebaseUser,
    isFirebaseActiveMember,
    isFirebaseAdmin,
    isOnline,
    notify,
  ]);

  // Debounced Automatic Push to Firestore when local data changes
  useEffect(() => {
    if (!isOnline) {
      setCloudSyncStatus('offline');
      return;
    }
    if (!firestoreDb) {
      setCloudSyncStatus('idle');
      return;
    }
    if (
      !firebaseAuthReady ||
      !firebaseUser ||
      !firebaseUser.emailVerified ||
      (!isFirebaseAdmin && !isFirebaseActiveMember)
    ) {
      setCloudSyncStatus('needs-auth');
      return;
    }

    const currentHash = computeDatabaseContentHash(db);
    if (currentHash === lastPushedFirebaseHashRef.current && db.pendingSyncCount === 0) {
      setCloudSyncStatus('synced');
      return;
    }

    const timer = window.setTimeout(() => {
      void executeFirestorePush(firebaseUser, isFirebaseAdmin).catch((err) => {
        const msg = err instanceof Error ? err.message : String(err ?? '');
        recordDevDiagnostic('warn', 'FirestoreAutoPush', msg);
      });
    }, 900);

    return () => window.clearTimeout(timer);
  }, [
    db,
    executeFirestorePush,
    firebaseAuthReady,
    firebaseUser,
    isFirebaseActiveMember,
    isFirebaseAdmin,
    isOnline,
  ]);

  const finalizeGoogleCloudSync = useCallback(
    async (fbUser: FirebaseUser) => {
      const membership = await ensureFirebaseUserMembership(
        fbUser,
        latestDbRef.current.school.id,
        latestDbRef.current.users,
      );
      setIsFirebaseAdmin(membership.isAdmin);
      setIsFirebaseActiveMember(membership.isActiveMember);

      if (firestoreDb && (membership.isAdmin || membership.isActiveMember)) {
        const remote = await fetchFullSchoolFromFirestore(
          latestDbRef.current.school.id,
          latestDbRef.current,
          fbUser,
          membership.isAdmin,
          syncTrackerRef.current,
        );
        const local = latestDbRef.current;
        const localHash = computeDatabaseContentHash(local);
        if (remote.exists) {
          const shouldAccept = shouldAcceptRemoteSnapshot({
            localHash,
            remoteHash: remote.remoteHash,
            localRevision: 0,
            remoteRevision: remote.remoteRevision,
            localPendingSyncCount: local.pendingSyncCount,
            isLocalSeedUnmodified: localHash === initialSeedHashRef.current,
            remoteDeviceId: remote.remoteDeviceId,
            localDeviceId: deviceIdRef.current,
          });
          if (shouldAccept) {
            applySyncedDatabase(remote.database, 'firebase');
          } else if (local.pendingSyncCount > 0 || remote.remoteHash !== localHash) {
            await executeFirestorePush(fbUser, membership.isAdmin);
          } else {
            lastPushedFirebaseHashRef.current = remote.remoteHash;
            setCloudSyncStatus('synced');
          }
          notify(
            `Auto-Sync Google aktif (${fbUser.email ?? 'Akun Google'}). Perubahan Laptop ↔ HP kini otomatis.`,
            'success',
          );
        } else if (membership.isAdmin) {
          await executeFirestorePush(fbUser, true, true);
          notify('Auto-Sync Google aktif! Data sekolah awal berhasil diunggah ke cloud.', 'success');
        } else {
          setCloudSyncStatus('needs-auth');
          notify('Terhubung ke Google, menunggu Admin menginisialisasi data sekolah di cloud.', 'info');
        }
      } else {
        setCloudSyncStatus('needs-auth');
        notify('Akun Google terhubung, pastikan email terdaftar & aktif sebagai Guru/Admin untuk sync cloud.', 'info');
      }
    },
    [applySyncedDatabase, executeFirestorePush, notify],
  );

  // Resume Google Auto-Sync or Workspace OAuth automatically when returning from mobile Chrome signInWithRedirect
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hasPendingCloudSync = sessionStorage.getItem(PENDING_GOOGLE_SYNC_KEY) === '1';
    const hasPendingWorkspaceSync =
      sessionStorage.getItem('guru_admin_pro_pending_workspace_sync_v1') === '1';
    if (!hasPendingCloudSync && !hasPendingWorkspaceSync) return;

    let active = true;
    void (async () => {
      try {
        if (!hasPendingCloudSync && hasPendingWorkspaceSync) {
          const wsUser = await consumeGoogleRedirectResult();
          if (active && wsUser && getWorkspaceAccessToken()) {
            notify(
              `Akun Google (${wsUser.email ?? 'Google'}) terhubung. Buka Master Data untuk menyinkronkan Spreadsheet.`,
              'success',
            );
          }
          return;
        }

        const fbUser = await waitForGoogleRedirectOrCurrentUser();
        const redirectErr = getLastGoogleRedirectError();
        sessionStorage.removeItem(PENDING_GOOGLE_SYNC_KEY);
        if (!active) return;
        if (fbUser) {
          setCloudSyncStatus('syncing');
          await finalizeGoogleCloudSync(fbUser);
        } else if (redirectErr) {
          setCloudSyncStatus('error');
          const msg = isUnauthorizedDomainError(redirectErr)
            ? `Domain "${window.location.hostname || 'aplikasi ini'}" belum diizinkan pada Firebase Auth Console. Gunakan Mode Bridge Apps Script untuk sinkronisasi.`
            : redirectErr instanceof Error
              ? redirectErr.message
              : 'Gagal menyelesaikan sinkronisasi Google.';
          notify(msg, 'error');
        }
      } catch (err) {
        if (!active) return;
        setCloudSyncStatus('error');
        notify(
          err instanceof Error ? err.message : 'Gagal menyelesaikan sinkronisasi Auto-Sync Google.',
          'error',
        );
      }
    })();

    return () => {
      active = false;
    };
  }, [finalizeGoogleCloudSync, notify]);

  // Connect Google Sign-In directly from inside the app for instant real-time Laptop <-> HP sync
  const connectGoogleRealtimeSync = useCallback(async () => {
    if (!isOnline) {
      notify('Perangkat sedang offline. Hubungkan internet terlebih dahulu.', 'info');
      return;
    }
    let isRedirecting = false;
    try {
      setCloudSyncStatus('syncing');
      if (typeof window !== 'undefined') {
        sessionStorage.setItem(PENDING_GOOGLE_SYNC_KEY, '1');
      }
      const outcome = await signInWithGoogleFirebaseWithFallback();
      if (outcome.status === 'redirecting') {
        isRedirecting = true;
        notify('Mengalihkan ke halaman masuk Google untuk mengaktifkan Auto-Sync...', 'info');
        return;
      }
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem(PENDING_GOOGLE_SYNC_KEY);
      }
      await finalizeGoogleCloudSync(outcome.user);
    } catch (err) {
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem(PENDING_GOOGLE_SYNC_KEY);
      }
      setCloudSyncStatus('error');
      const rawMsg = err instanceof Error ? err.message : '';
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      let msg = rawMsg || 'Gagal menghubungkan Auto-Sync Google.';
      if (rawMsg.includes('apk-webview-google-blocked')) {
        msg =
          'Login Google di dalam APK WebView diblokir perangkat. Gunakan versi Web/PWA di Chrome HP atau sinkronkan lewat Mode Bridge Apps Script di Master Data.';
      } else if (rawMsg.includes('iframe-google-blocked')) {
        msg =
          'Login Google tidak dapat dibuka di tampilan pratinjau/iframe. Buka aplikasi di tab browser penuh untuk mengaktifkan Auto-Sync Google.';
      } else if (isUnauthorizedDomainError(err)) {
        msg = `Domain "${host || 'aplikasi ini'}" belum terdaftar di Authorized Domains Firebase Auth Console. Gunakan Mode Bridge Apps Script atau buka dari URL resmi aplikasi.`;
      } else if (rawMsg.includes('popup-closed-by-user')) {
        msg = 'Login Google dibatalkan sebelum selesai.';
      }
      notify(msg, 'error');
    } finally {
      if (!isRedirecting && typeof window !== 'undefined') {
        // Ensure no stale redirect flag remains unless navigation was triggered
      }
    }
  }, [finalizeGoogleCloudSync, isOnline, notify]);

  const runSyncNow = useCallback(async () => {
    if (!isOnline) {
      notify('Perangkat sedang offline. Antrean sinkronisasi akan dijalankan otomatis saat terhubung.', 'info');
      return;
    }

    // Also try Google Sheets sync if configured
    const sheetBinding = loadStoredMasterBinding();
    const isAppsScript = Boolean(sheetBinding?.syncMode === 'apps-script' && sheetBinding.webAppUrl);
    const wsToken = getWorkspaceAccessToken();
    const hasSheetSync = Boolean(sheetBinding && (isAppsScript || (sheetBinding.spreadsheetId && wsToken)));

    if (!firebaseUser || !firebaseUser.emailVerified || (!isFirebaseAdmin && !isFirebaseActiveMember)) {
      if (hasSheetSync && sheetBinding) {
        try {
          const deviceLabel = detectDeviceLabel();
          const pushed = isAppsScript && sheetBinding.webAppUrl
            ? await pushMasterViaAppsScript(sheetBinding.webAppUrl, latestDbRef.current, deviceLabel)
            : await pushMasterDatabaseToSheet(wsToken as string, sheetBinding.spreadsheetId, latestDbRef.current, deviceLabel);
          lastPushedSheetHashRef.current = computeDatabaseContentHash(latestDbRef.current);
          saveStoredMasterBinding({ ...sheetBinding, lastPushedAt: pushed.syncedAt, deviceLabel });
          setDb((prev) => ({ ...prev, pendingSyncCount: 0, lastSyncedAt: pushed.syncedAt }));
          notify('Sinkronisasi ke Master Google Sheets berhasil.', 'success');
          return;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Gagal sinkronisasi ke Google Sheets.';
          notify(msg, 'error');
          return;
        }
      }
      await connectGoogleRealtimeSync();
      return;
    }

    try {
      const adminFlag = await checkIsFirebaseAdmin(firebaseUser);
      // First pull latest remote changes, then push local changes
      const remote = await fetchFullSchoolFromFirestore(
        latestDbRef.current.school.id,
        latestDbRef.current,
        firebaseUser,
        adminFlag,
        syncTrackerRef.current,
      );
      const local = latestDbRef.current;
      const localHash = computeDatabaseContentHash(local);
      if (
        remote.exists &&
        shouldAcceptRemoteSnapshot({
          localHash,
          remoteHash: remote.remoteHash,
          localRevision: syncTrackerRef.current.syncRevision,
          remoteRevision: remote.remoteRevision,
          localPendingSyncCount: local.pendingSyncCount,
          isLocalSeedUnmodified: localHash === initialSeedHashRef.current,
          remoteDeviceId: remote.remoteDeviceId,
          localDeviceId: deviceIdRef.current,
        })
      ) {
        applySyncedDatabase(remote.database, 'firebase');
        notify('Data terbaru dari cloud berhasil disinkronkan ke perangkat ini.', 'success');
        return;
      }

      const result = await executeFirestorePush(firebaseUser, adminFlag, true);
      if (result) {
        const now = new Date().toISOString();
        setDb((prev) => ({
          ...prev,
          pendingSyncCount: result.synced ? 0 : prev.pendingSyncCount,
          lastSyncedAt: now,
          activityLogs: [
            {
              id: generateInternalId('LOG'),
              actorId: currentUser?.id ?? 'SYSTEM',
              actorName: currentUser?.fullName ?? 'WorkManager Sync',
              actorRole: currentUser?.role ?? 'admin',
              module: 'Sinkronisasi',
              action: result.message,
              type: 'sync' as const,
              createdAt: now,
            },
            ...prev.activityLogs,
          ].slice(0, 200),
        }));
        notify(result.message, result.synced ? 'success' : 'info');
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Gagal sinkronisasi ke cloud.';
      let friendly = raw;
      if (raw.startsWith('{')) {
        try {
          const parsed = JSON.parse(raw) as { error?: string };
          if (parsed.error) {
            friendly = parsed.error.includes('permission') || parsed.error.includes('PERMISSION_DENIED')
              ? 'Sinkronisasi Firestore ditolak izin akun. Pastikan email terdaftar aktif sebagai Guru/Admin.'
              : parsed.error;
          }
        } catch {
          // keep raw fallback
        }
      }
      recordDevDiagnostic('error', 'SyncManager', friendly);
      notify(friendly, 'error');
    }
  }, [
    applySyncedDatabase,
    connectGoogleRealtimeSync,
    currentUser,
    executeFirestorePush,
    firebaseUser,
    isFirebaseActiveMember,
    isFirebaseAdmin,
    isOnline,
    notify,
  ]);

  const simulateConflict = useCallback(() => {
    const now = new Date().toISOString();
    setSyncConflicts([
      {
        id: generateInternalId('CONF'),
        entityType: 'Identitas Sekolah / Pengaturan Nilai',
        entityLabel: db.school.name,
        localSummary: `Bobot Harian ${db.school.gradingFormula.dailyWeight}%, PTS ${db.school.gradingFormula.ptsWeight}%, PAS ${db.school.gradingFormula.pasWeight}%`,
        remoteSummary: 'Perubahan dari perangkat lain: KKM 78 & Semester Genap',
        localUpdatedAt: db.school.updatedAt,
        remoteUpdatedAt: now,
      },
    ]);
    notify('Konflik penyuntingan bersamaan terdeteksi! Silakan pilih resolusi.', 'info');
  }, [db.school, notify]);

  const resolveConflict = useCallback(
    (conflictId: string, choice: 'local' | 'remote') => {
      setSyncConflicts((prev) => prev.filter((c) => c.id !== conflictId));
      const now = new Date().toISOString();
      if (choice === 'remote') {
        updateDb(
          (prev) => ({
            ...prev,
            school: {
              ...prev.school,
              gradingFormula: { ...prev.school.gradingFormula, kkm: 78 },
              version: prev.school.version + 1,
              updatedAt: now,
            },
          }),
          { module: 'Sinkronisasi', action: 'Konflik diselesaikan menggunakan versi server', type: 'sync' }
        );
        notify('Versi server diterapkan.', 'success');
      } else {
        updateDb(
          (prev) => ({
            ...prev,
            school: {
              ...prev.school,
              version: prev.school.version + 1,
              updatedAt: now,
            },
          }),
          { module: 'Sinkronisasi', action: 'Konflik diselesaikan dengan mempertahankan versi lokal', type: 'sync' }
        );
        notify('Versi lokal dipertahankan.', 'success');
      }
    },
    [notify, updateDb]
  );

  const restoreDatabase = useCallback(
    (jsonText: string, options?: { silent?: boolean }): boolean => {
      try {
        const parsed = JSON.parse(jsonText) as AppDatabase;
        if (!parsed.school || !Array.isArray(parsed.students) || !Array.isArray(parsed.teachers)) {
          if (!options?.silent) notify('Format file backup JSON tidak valid.', 'error');
          return false;
        }
        applySyncedDatabase(parsed, 'restore');
        if (!options?.silent) notify('Restore database berhasil diterapkan.', 'success');
        return true;
      } catch {
        if (!options?.silent) notify('Gagal membaca file backup JSON.', 'error');
        return false;
      }
    },
    [applySyncedDatabase, notify]
  );

  const resetToSeed = useCallback(() => {
    const seed = createSeedDatabase();
    setDb(seed);
    if (currentUserId && !seed.users.some((u) => u.id === currentUserId && u.status === 'active')) {
      const fallbackAdmin = seed.users.find((u) => u.role === 'admin' && u.status === 'active');
      setCurrentUserId(fallbackAdmin?.id ?? null);
    }
    notify('Database dikembalikan ke data awal sekolah.', 'info');
  }, [currentUserId, notify]);

  // Automatic Background Sync for Google Sheets (Supports BOTH Apps Script AND OAuth modes)
  useEffect(() => {
    if (!isOnline) return;
    const binding = loadStoredMasterBinding();
    if (!binding) return;

    const isAppsScript = Boolean(binding.syncMode === 'apps-script' && binding.webAppUrl);
    const wsToken = getWorkspaceAccessToken();
    if (!isAppsScript && (!binding.spreadsheetId || !wsToken)) return;

    const currentHash = computeDatabaseContentHash(db);
    if (currentHash === lastPushedSheetHashRef.current) return;

    const timer = window.setTimeout(async () => {
      if (isSheetSyncingRef.current) return;
      const latestBinding = loadStoredMasterBinding();
      if (!latestBinding) return;

      const snapshot = latestDbRef.current;
      const snapshotHash = computeDatabaseContentHash(snapshot);
      if (snapshotHash === lastPushedSheetHashRef.current) return;

      isSheetSyncingRef.current = true;
      try {
        const deviceLabel = detectDeviceLabel();
        const pushed =
          latestBinding.syncMode === 'apps-script' && latestBinding.webAppUrl
            ? await pushMasterViaAppsScript(latestBinding.webAppUrl, snapshot, deviceLabel)
            : await pushMasterDatabaseToSheet(
                getWorkspaceAccessToken() as string,
                latestBinding.spreadsheetId,
                snapshot,
                deviceLabel,
              );

        lastPushedSheetHashRef.current = snapshotHash;
        saveStoredMasterBinding({
          ...latestBinding,
          lastPushedAt: pushed.syncedAt,
          deviceLabel,
        });
        setDb((prev) =>
          computeDatabaseContentHash(prev) === snapshotHash
            ? { ...prev, pendingSyncCount: 0, lastSyncedAt: pushed.syncedAt }
            : prev,
        );
      } catch {
        // Silent background push error; keeps pendingSyncCount for retry
      } finally {
        isSheetSyncingRef.current = false;
      }
    }, 2800);

    return () => window.clearTimeout(timer);
  }, [db, isOnline]);

  useEffect(() => {
    if (!isOnline) return;

    const checkRemoteSheetUpdates = async () => {
      if (isSheetSyncingRef.current) return;
      const binding = loadStoredMasterBinding();
      if (!binding) return;

      const isAppsScript = Boolean(binding.syncMode === 'apps-script' && binding.webAppUrl);
      const wsToken = getWorkspaceAccessToken();
      if (!isAppsScript && (!binding.spreadsheetId || !wsToken)) return;

      isSheetSyncingRef.current = true;
      try {
        const pulled =
          isAppsScript && binding.webAppUrl
            ? await pullMasterViaAppsScript(binding.webAppUrl)
            : await pullMasterDatabaseFromSheet(wsToken as string, binding.spreadsheetId);

        if (!pulled.jsonText) return;
        const parsedRemote = JSON.parse(pulled.jsonText) as AppDatabase;
        const normalizedRemote = normalizeLoadedDatabase(parsedRemote);
        const remoteHash = computeDatabaseContentHash(normalizedRemote);
        const local = latestDbRef.current;
        const localHash = computeDatabaseContentHash(local);

        if (remoteHash === localHash) {
          lastPushedSheetHashRef.current = remoteHash;
          return;
        }

        const pulledAt = pulled.syncedAt ?? '';
        const isEchoOfOurOwnPush = Boolean(pulledAt && binding.lastPushedAt && pulledAt === binding.lastPushedAt);
        if (isEchoOfOurOwnPush) {
          return;
        }

        const shouldAccept = shouldAcceptRemoteSnapshot({
          localHash,
          remoteHash,
          localRevision: local.school?.version ?? 0,
          remoteRevision: normalizedRemote.school?.version ?? 0,
          localPendingSyncCount: local.pendingSyncCount,
          isLocalSeedUnmodified: localHash === initialSeedHashRef.current,
          localDeviceId: deviceIdRef.current,
        });

        if (shouldAccept) {
          applySyncedDatabase(normalizedRemote, 'sheets');
          saveStoredMasterBinding({
            ...binding,
            lastPulledAt: new Date().toISOString(),
            deviceLabel: pulled.deviceLabel ?? binding.deviceLabel,
          });
          notify(
            `Pembaruan data otomatis diterima dari ${pulled.deviceLabel || 'perangkat lain'}!`,
            'info',
          );
        }
      } catch {
        // Silent background pull error
      } finally {
        isSheetSyncingRef.current = false;
      }
    };

    const intervalId = window.setInterval(() => {
      void checkRemoteSheetUpdates();
    }, 10000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkRemoteSheetUpdates();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleVisibility);
    window.addEventListener('online', handleVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleVisibility);
      window.removeEventListener('online', handleVisibility);
    };
  }, [applySyncedDatabase, isOnline, notify]);

  return {
    db,
    updateDb,
    currentUser,
    firebaseAuthReady,
    firebaseUser,
    firebaseUserEmail,
    isFirebaseConnected: Boolean(
      firebaseUser && firebaseUser.emailVerified && (isFirebaseAdmin || isFirebaseActiveMember),
    ),
    cloudSyncStatus,
    loginUser,
    logoutUser,
    isDark,
    setIsDark,
    appTheme,
    setAppTheme,
    isOnline,
    syncConflicts,
    simulateConflict,
    resolveConflict,
    runSyncNow,
    connectGoogleRealtimeSync,
    applySyncedDatabase,
    restoreDatabase,
    resetToSeed,
    toast,
    notify,
  };
}
