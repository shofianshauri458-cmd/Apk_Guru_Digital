import { useCallback, useEffect, useRef, useState } from 'react';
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
import { APP_VARIANT, recordDevDiagnostic } from '../config/appVariant';
import { signOutFirebase, subscribeFirebaseAuth, syncSchoolSnapshotToFirestore } from '../lib/firebase';
import {
  loadStoredMasterBinding,
  pushMasterViaAppsScript,
  pullMasterViaAppsScript,
  detectDeviceLabel,
  saveStoredMasterBinding,
} from '../lib/googleSheetsMaster';

const DB_STORAGE_KEY = APP_VARIANT.storageDbKey;
const SESSION_STORAGE_KEY = APP_VARIANT.storageSessionKey;
const THEME_STORAGE_KEY = 'guru_admin_pro_theme_v1';
const APP_THEME_STORAGE_KEY = 'guru_admin_pro_app_theme_v1';

interface StoredSession {
  userId: string;
  remember: boolean;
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
    const seed = createSeedDatabase();
    const reconciledUsers = reconcileAdminAccounts(parsed.users, seed.users);
    const teachersList = Array.isArray(parsed.teachers) ? parsed.teachers : [];
    const currentSubjects = Array.isArray(parsed.school.subjects) ? parsed.school.subjects : [];
    const isStaleSeedSubjects =
      teachersList.length === 0 &&
      JSON.stringify(currentSubjects) === JSON.stringify(seed.school.subjects);
    const syncedSubjects = isStaleSeedSubjects
      ? []
      : mergeMissingTeacherSubjects(currentSubjects, teachersList);
    return {
      ...parsed,
      school: { ...parsed.school, subjects: syncedSubjects },
      users: reconciledUsers,
      extracurricularAssignments: Array.isArray(parsed.extracurricularAssignments)
        ? parsed.extracurricularAssignments
        : [],
      extracurricularGrades: Array.isArray(parsed.extracurricularGrades)
        ? parsed.extracurricularGrades
        : [],
    };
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
  const [firebaseUserEmail, setFirebaseUserEmail] = useState<string | null>(null);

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
      setFirebaseUserEmail(fbUser?.email ?? null);
      setFirebaseAuthReady(true);
    });
    return unsubscribe;
  }, []);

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

  const updateDb = useCallback(
    (
      updater: (prev: AppDatabase) => AppDatabase,
      audit?: { module: string; action: string; type?: ActivityLog['type'] }
    ) => {
      setDb((prev) => {
        const next = updater(prev);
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
              createdAt: new Date().toISOString(),
            }
          : null;

        return {
          ...next,
          pendingSyncCount: next.pendingSyncCount + 1,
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

  const runSyncNow = useCallback(async () => {
    if (!isOnline) {
      notify('Perangkat sedang offline. Antrean sinkronisasi akan dijalankan otomatis saat terhubung.', 'info');
      return;
    }
    try {
      const result = await syncSchoolSnapshotToFirestore(db);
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
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Gagal sinkronisasi ke cloud.';
      let friendly = raw;
      if (raw.startsWith('{')) {
        try {
          const parsed = JSON.parse(raw) as { error?: string };
          if (parsed.error) {
            friendly = parsed.error.includes('permission') || parsed.error.includes('PERMISSION_DENIED')
              ? 'Sinkronisasi Firestore ditolak izin akun. Pastikan login dengan Google terverifikasi atau gunakan Master Data Google Sheets.'
              : parsed.error;
          }
        } catch {
          // keep raw fallback
        }
      }
      recordDevDiagnostic('error', 'SyncManager', friendly);
      notify(friendly, 'error');
    }
  }, [currentUser, db, isOnline, notify]);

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
    (jsonText: string): boolean => {
      try {
        const parsed = JSON.parse(jsonText) as AppDatabase;
        if (!parsed.school || !Array.isArray(parsed.students) || !Array.isArray(parsed.teachers)) {
          notify('Format file backup JSON tidak valid.', 'error');
          return false;
        }
        const seed = createSeedDatabase();
        const rawUsers = Array.isArray(parsed.users) ? parsed.users : [];
        const reconciledUsers = reconcileAdminAccounts(rawUsers, seed.users);
        const teachersList = Array.isArray(parsed.teachers) ? parsed.teachers : [];
        const currentSubjects = Array.isArray(parsed.school.subjects) ? parsed.school.subjects : [];
        const isStaleSeedSubjects =
          teachersList.length === 0 &&
          JSON.stringify(currentSubjects) === JSON.stringify(seed.school.subjects);
        const syncedSubjects = isStaleSeedSubjects
          ? []
          : mergeMissingTeacherSubjects(currentSubjects, teachersList);
        const nextDb: AppDatabase = {
          ...seed,
          ...parsed,
          school: {
            ...seed.school,
            ...parsed.school,
            gradingFormula: parsed.school.gradingFormula ?? seed.school.gradingFormula,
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
        setDb(nextDb);

        if (currentUserId && !reconciledUsers.some((u) => u.id === currentUserId && u.status === 'active')) {
          const fallbackAdmin = reconciledUsers.find((u) => u.role === 'admin' && u.status === 'active');
          setCurrentUserId(fallbackAdmin?.id ?? null);
        }
        notify('Restore database berhasil diterapkan.', 'success');
        return true;
      } catch {
        notify('Gagal membaca file backup JSON.', 'error');
        return false;
      }
    },
    [currentUserId, notify]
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

  // Automatic Background Sync (Auto-Push & Auto-Pull Polling) for HP <-> Laptop cross-device consistency
  const isSyncingRef = useRef(false);

  useEffect(() => {
    if (!isOnline) return;
    const binding = loadStoredMasterBinding();
    if (!binding || !binding.webAppUrl) return;
    const webAppUrl = binding.webAppUrl;

    const timer = setTimeout(async () => {
      if (isSyncingRef.current) return;
      isSyncingRef.current = true;
      try {
        const deviceLabel = detectDeviceLabel();
        const pushed = await pushMasterViaAppsScript(webAppUrl, latestDbRef.current, deviceLabel);
        saveStoredMasterBinding({
          ...binding,
          lastPushedAt: pushed.syncedAt,
          deviceLabel,
        });
      } catch {
        // Silent background push error
      } finally {
        isSyncingRef.current = false;
      }
    }, 4000);

    return () => clearTimeout(timer);
  }, [db, isOnline]);

  useEffect(() => {
    if (!isOnline) return;

    const checkRemoteUpdates = async () => {
      if (isSyncingRef.current) return;
      const binding = loadStoredMasterBinding();
      if (!binding || !binding.webAppUrl) return;
      const webAppUrl = binding.webAppUrl;

      isSyncingRef.current = true;
      try {
        const pulled = await pullMasterViaAppsScript(webAppUrl);
        if (pulled.jsonText) {
          try {
            const parsedRemote = JSON.parse(pulled.jsonText) as AppDatabase;
            const remoteVersion = parsedRemote?.school?.version ?? 0;
            const localVersion = latestDbRef.current?.school?.version ?? 0;
            const remoteSyncedAt = pulled.syncedAt ? new Date(pulled.syncedAt).getTime() : 0;
            const localLastSynced = latestDbRef.current?.lastSyncedAt ? new Date(latestDbRef.current.lastSyncedAt).getTime() : 0;

            if (
              remoteVersion > localVersion ||
              (remoteSyncedAt > localLastSynced && pulled.deviceLabel !== detectDeviceLabel())
            ) {
              restoreDatabase(pulled.jsonText);
              notify('Pembaruan data otomatis diterima dari perangkat lain!', 'info');
            }
          } catch {
            // ignore JSON parse
          }
        }
      } catch {
        // Silent background pull error
      } finally {
        isSyncingRef.current = false;
      }
    };

    const intervalId = setInterval(checkRemoteUpdates, 25000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkRemoteUpdates();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleVisibility);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleVisibility);
    };
  }, [isOnline, restoreDatabase, notify]);

  return {
    db,
    updateDb,
    currentUser,
    firebaseAuthReady,
    firebaseUserEmail,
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
    restoreDatabase,
    resetToSeed,
    toast,
    notify,
  };
}

