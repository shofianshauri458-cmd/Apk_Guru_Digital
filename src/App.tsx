import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CalendarCheck,
  Check,
  ClipboardList,
  Database,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Palette,
  RefreshCw,
  School,
  Settings,
  Shield,
  Sun,
  Terminal,
  Trophy,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { APP_VARIANT } from './config/appVariant';
import { useAppDatabase } from './hooks/useAppDatabase';
import type { NavSection } from './types';
import { APP_THEMES, getAppTheme } from './utils/themes';
import {
  assignExtracurricularCoach,
  assignHomeroomTeacher,
  clearExtracurricularGradesForScope,
  clearTeacherFromExtracurriculars,
  deactivateExtracurricularCoach,
  deleteAttendanceByClassAndDate,
  deleteAttendanceRecords,
  deleteExtracurricularCoach,
  deleteExtracurricularGrade,
  extractUniqueTeacherSubjects,
  hasAnyGradeScore,
  mergeMissingTeacherSubjects,
  pruneUserAllowedSubjects,
  recalculateAllGrades,
  syncSubjectsWithTeachers,
  updateAttendanceRecord,
  upsertAttendanceBatch,
  upsertExtracurricularGrades,
} from './utils/calculations';
import {
  NAV_LABELS,
  peekBackTarget,
  pickMobileDockSecondaryTarget,
  popNavHistory,
  pushNavHistory,
  resolveSafeNavSection,
} from './utils/navigation';

const AttendanceView = lazy(() =>
  import('./components/AttendanceView').then((m) => ({ default: m.AttendanceView }))
);
const ClassRosterView = lazy(() =>
  import('./components/ClassRosterView').then((m) => ({ default: m.ClassRosterView }))
);
const ClassesAndHomeroomView = lazy(() =>
  import('./components/ClassesAndHomeroomView').then((m) => ({ default: m.ClassesAndHomeroomView }))
);
const DashboardView = lazy(() =>
  import('./components/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const DeveloperToolsView = lazy(() =>
  import('./components/DeveloperToolsView').then((m) => ({ default: m.DeveloperToolsView }))
);
const ExtracurricularView = lazy(() =>
  import('./components/ExtracurricularView').then((m) => ({ default: m.ExtracurricularView }))
);
const GradesView = lazy(() =>
  import('./components/GradesView').then((m) => ({ default: m.GradesView }))
);
const ImportExportView = lazy(() =>
  import('./components/ImportExportView').then((m) => ({ default: m.ImportExportView }))
);
const LessonDocsView = lazy(() =>
  import('./components/LessonDocsView').then((m) => ({ default: m.LessonDocsView }))
);
const MasterDataView = lazy(() =>
  import('./components/MasterDataView').then((m) => ({ default: m.MasterDataView }))
);
const ReportsCenterView = lazy(() =>
  import('./components/ReportsCenterView').then((m) => ({ default: m.ReportsCenterView }))
);
const SchoolIdentityView = lazy(() =>
  import('./components/SchoolIdentityView').then((m) => ({ default: m.SchoolIdentityView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const StudentsView = lazy(() =>
  import('./components/StudentsView').then((m) => ({ default: m.StudentsView }))
);
const TeachersView = lazy(() =>
  import('./components/TeachersView').then((m) => ({ default: m.TeachersView }))
);
const UsersView = lazy(() =>
  import('./components/UsersView').then((m) => ({ default: m.UsersView }))
);

function ViewLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="glossy-v4-panel rounded-2xl p-8 flex flex-col items-center justify-center gap-3 text-center min-h-[220px]"
    >
      <div className="w-7 h-7 rounded-full border-2 border-blue-500/30 border-t-blue-500 animate-spin" />
      <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
        Memuat modul...
      </p>
    </div>
  );
}

function GuruAdminProApp() {
  const {
    db,
    updateDb,
    currentUser,
    firebaseUserEmail,
    isFirebaseConnected,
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
  } = useAppDatabase();

  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [navHistory, setNavHistory] = useState<NavSection[]>([]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [themePopoverOpen, setThemePopoverOpen] = useState(false);
  const themePopoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!themePopoverOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (themePopoverRef.current && !themePopoverRef.current.contains(event.target as Node)) {
        setThemePopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [themePopoverOpen]);

  useEffect(() => {
    const handleDownloadFeedback = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string; tone?: 'success' | 'error' | 'info' }>).detail;
      if (detail?.message) {
        notify(detail.message, detail.tone ?? 'success');
      }
    };
    window.addEventListener('app:download-feedback', handleDownloadFeedback);
    return () => window.removeEventListener('app:download-feedback', handleDownloadFeedback);
  }, [notify]);

  useEffect(() => {
    if (APP_VARIANT.flavor === 'dev') {
      document.title = `${APP_VARIANT.appName} — Varian Pengembang`;
    }
  }, []);

  const isAdmin = currentUser?.role === 'admin';

  const visibleNavItems = useMemo(() => {
    if (!currentUser) return [];
    const perms = currentUser.permissions;
    const navItems: Array<{ id: NavSection; label: string; icon: React.ReactNode; visible: boolean }> = [
      { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" />, visible: true },
      { id: 'master-data', label: 'Master Data Sheets', icon: <Database className="w-4 h-4" />, visible: true },
      { id: 'school', label: 'Identitas Sekolah', icon: <School className="w-4 h-4" />, visible: isAdmin || perms.canManageSchool },
      { id: 'users', label: 'Data User & Akses', icon: <Shield className="w-4 h-4" />, visible: isAdmin || perms.canManageUsers },
      { id: 'teachers', label: 'Data Guru', icon: <UserCheck className="w-4 h-4" />, visible: isAdmin || perms.canManageTeachers },
      { id: 'classes', label: 'Data Kelas', icon: <Layers className="w-4 h-4" />, visible: isAdmin || perms.canManageClasses },
      { id: 'homeroom', label: 'Wali Kelas', icon: <UserCheck className="w-4 h-4" />, visible: isAdmin || perms.canManageClasses },
      { id: 'extracurricular', label: 'Pembina Ekskul', icon: <Trophy className="w-4 h-4" />, visible: isAdmin || perms.canManageClasses || perms.canManageTeachers || perms.canInputGrades },
      { id: 'students', label: 'Data Siswa', icon: <GraduationCap className="w-4 h-4" />, visible: isAdmin || perms.canManageStudents },
      { id: 'class-roster', label: 'Siswa Per Kelas', icon: <Users className="w-4 h-4" />, visible: true },
      { id: 'attendance', label: 'Absensi Sekali Klik', icon: <CalendarCheck className="w-4 h-4" />, visible: isAdmin || perms.canInputAttendance },
      { id: 'grades', label: 'Penilaian Siswa', icon: <ClipboardList className="w-4 h-4" />, visible: isAdmin || perms.canInputGrades },
      { id: 'import-export', label: 'Import & Export', icon: <FileSpreadsheet className="w-4 h-4" />, visible: isAdmin || perms.canExportData },
      { id: 'lesson-docs', label: 'Perangkat Ajar', icon: <BookOpen className="w-4 h-4" />, visible: isAdmin || perms.canManageDocs },
      { id: 'reports', label: 'Pusat Laporan', icon: <FileText className="w-4 h-4" />, visible: isAdmin || perms.canViewReports },
      { id: 'settings', label: 'Pengaturan', icon: <Settings className="w-4 h-4" />, visible: isAdmin },
      ...(APP_VARIANT.enableDeveloperTools
        ? [{ id: 'developer-tools' as NavSection, label: 'Developer Tools', icon: <Terminal className="w-4 h-4" />, visible: true }]
        : []),
    ];
    return navItems.filter((item) => item.visible);
  }, [currentUser, isAdmin]);

  const visibleIdSet = useMemo(
    () => new Set<NavSection>(visibleNavItems.map((item) => item.id)),
    [visibleNavItems]
  );
  const effectiveActiveNav = currentUser
    ? resolveSafeNavSection(activeNav, visibleIdSet)
    : 'dashboard';

  useEffect(() => {
    if (currentUser && activeNav !== effectiveActiveNav) {
      setActiveNav(effectiveActiveNav);
    }
  }, [activeNav, currentUser, effectiveActiveNav]);

  if (!currentUser) {
    return (
      <AuthScreen
        db={db}
        isDark={isDark}
        appTheme={appTheme}
        onToggleTheme={() => setIsDark((p) => !p)}
        onChangeAppTheme={setAppTheme}
        onLoginSuccess={(user, remember) => {
          loginUser(user, remember);
          setActiveNav('dashboard');
          setNavHistory([]);
          notify(`Selamat datang, ${user.fullName}`);
        }}
        onRegisterUser={(newUser) => {
          updateDb(
            (prev) => ({
              ...prev,
              users: [newUser, ...prev.users],
              notifications: [
                {
                  id: `NOTIF-${Date.now()}`,
                  title: 'Pendaftaran Akun Guru Baru',
                  message: `${newUser.fullName} menunggu persetujuan Admin.`,
                  level: 'warning',
                  read: false,
                  createdAt: new Date().toISOString(),
                },
                ...prev.notifications,
              ],
            }),
            { module: 'Autentikasi', action: `Registrasi akun baru: ${newUser.fullName}`, type: 'auth' }
          );
        }}
        onResetPasswordRequest={(userId, passwordHash, passwordSalt) => {
          updateDb(
            (prev) => ({
              ...prev,
              users: prev.users.map((u) =>
                u.id === userId ? { ...u, passwordHash, passwordSalt, updatedAt: new Date().toISOString() } : u
              ),
            }),
            { module: 'Autentikasi', action: 'Reset kata sandi akun pengguna', type: 'auth' }
          );
        }}
        onApplySyncedDb={applySyncedDatabase}
      />
    );
  }

  const backTarget = peekBackTarget(navHistory, effectiveActiveNav, visibleIdSet);
  const mobileSecondaryNav = pickMobileDockSecondaryTarget(visibleIdSet);

  const scrollTopSafe = () => {
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  };

  const navigateTo = (section: NavSection) => {
    if (!visibleIdSet.has(section)) {
      return;
    }
    if (section !== effectiveActiveNav) {
      setNavHistory((prev) => pushNavHistory(prev, effectiveActiveNav, section));
      setActiveNav(section);
      scrollTopSafe();
    }
    setMobileMenuOpen(false);
  };

  const goBack = () => {
    const { target, nextHistory } = popNavHistory(navHistory, effectiveActiveNav, visibleIdSet);
    if (!target) return;
    setNavHistory(nextHistory);
    setActiveNav(target);
    setMobileMenuOpen(false);
    scrollTopSafe();
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 glass-sidebar z-30 no-print">
        <div className="p-5 flex items-center gap-3 border-b border-slate-200/70 dark:border-slate-700/60">
          {db.school.logoUrl && (
            <img
              src={db.school.logoUrl}
              alt={`Logo ${db.school.name}`}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover bg-white p-0.5 border border-blue-200/70 shrink-0"
            />
          )}
          <div className="min-w-0">
            <p className="font-display font-bold text-sm text-slate-900 dark:text-white truncate">
              {APP_VARIANT.appName}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {db.school.name}
            </p>
          </div>
        </div>

        <nav aria-label="Menu Utama" className="flex-1 overflow-y-auto p-3 space-y-1">
          {visibleNavItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateTo(item.id)}
              className={`w-full px-3.5 py-2.5 rounded-xl text-left text-xs font-semibold flex items-center gap-3 transition-all whitespace-nowrap cursor-pointer ${
                effectiveActiveNav === item.id
                  ? 'nav-item-active'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/60'
              }`}
            >
              {item.icon}
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-200/70 dark:border-slate-700/60 space-y-2">
          <div className="px-3 py-2 rounded-xl bg-white/50 dark:bg-slate-900/50 text-xs">
            <p className="font-semibold text-slate-900 dark:text-white truncate">{currentUser.fullName}</p>
            <p className="text-slate-500 dark:text-slate-400">
              {currentUser.role === 'admin' ? 'Administrator' : 'Guru'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setLogoutConfirmOpen(true)}
            className="w-full px-3.5 py-2 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 flex items-center gap-2 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar Sesi</span>
          </button>
        </div>
      </aside>

      {/* Mobile Bottom-Sheet Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-slate-950/55 backdrop-blur-sm flex items-end"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-full max-h-[84vh] rounded-t-3xl glass-surface border-t border-white/60 dark:border-slate-700/70 flex flex-col p-4 pb-6 shadow-2xl animate-glass-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 rounded-full bg-slate-300/90 dark:bg-slate-600 mx-auto mb-3 shrink-0" />
            <div className="flex items-center justify-between pb-3 border-b border-slate-200/70 dark:border-slate-700/60">
              <div className="min-w-0">
                <p className="font-display font-bold text-base text-slate-900 dark:text-white truncate">
                  Menu Navigasi
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {currentUser.fullName} · {currentUser.role === 'admin' ? 'Administrator' : 'Guru'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Tutup menu"
                className="p-2 rounded-xl min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-white/60 dark:hover:bg-slate-800/60 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav aria-label="Menu Mobile" className="flex-1 overflow-y-auto py-3 grid grid-cols-2 gap-2">
              {visibleNavItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`w-full px-3 py-2.5 min-h-[44px] rounded-xl text-left text-xs font-semibold flex items-center gap-2.5 transition-colors cursor-pointer ${
                    effectiveActiveNav === item.id
                      ? 'nav-item-active'
                      : 'bg-white/50 dark:bg-slate-900/50 text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <span className="shrink-0">{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                </button>
              ))}
            </nav>

            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/60 flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setLogoutConfirmOpen(true);
                }}
                className="flex-1 px-4 py-2.5 min-h-[44px] rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 bg-red-500/10 flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Keluar Sesi</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="px-4 py-2.5 min-h-[44px] rounded-xl text-xs font-semibold border border-slate-300/70 dark:border-slate-700 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen min-w-0 overflow-x-hidden">
        {/* Clean Top Bar (mobile menu trigger moved to bottom bar for thumb reach) */}
        <header className="sticky top-0 z-20 glass-surface border-b border-white/60 dark:border-slate-700/60 px-3.5 sm:px-8 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:gap-4 no-print">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <span className="font-display font-semibold text-sm sm:text-base text-slate-900 dark:text-white truncate">
              {visibleNavItems.find((i) => i.id === effectiveActiveNav)?.label ?? 'Dashboard'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton
              compact
              onOpenDeploymentGuide={isAdmin ? () => navigateTo('settings') : undefined}
            />
            <button
              type="button"
              onClick={runSyncNow}
              aria-label="Sinkronkan data sekarang"
              title={
                !isOnline
                  ? 'Perangkat sedang offline — perubahan tersimpan lokal'
                  : isFirebaseConnected
                  ? `Auto-Sync Real-Time aktif (${firebaseUserEmail ?? 'Google'}). Klik untuk sinkron manual.`
                  : 'Klik untuk sinkronkan atau hubungkan Auto-Sync Google'
              }
              className="px-2.5 sm:px-3 py-2 rounded-xl bg-white/70 dark:bg-slate-900/70 border border-slate-300/60 dark:border-slate-700/70 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer min-h-[40px]"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  cloudSyncStatus === 'syncing'
                    ? 'animate-spin theme-accent-text'
                    : isFirebaseConnected && isOnline
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'theme-accent-text'
                }`}
              />
              <span className="hidden sm:inline">
                {!isOnline
                  ? 'Offline'
                  : cloudSyncStatus === 'syncing'
                  ? 'Menyimpan...'
                  : isFirebaseConnected
                  ? 'Auto-Sync'
                  : 'Sinkron'}
              </span>
            </button>

            <div className="relative" ref={themePopoverRef}>
              <button
                type="button"
                onClick={() => setThemePopoverOpen((p) => !p)}
                aria-label="Pilih tema aplikasi"
                aria-expanded={themePopoverOpen}
                title={`Tema: ${getAppTheme(appTheme).name}`}
                className="px-2.5 py-2 rounded-xl bg-white/70 dark:bg-slate-900/70 border border-slate-300/60 dark:border-slate-700/70 text-xs font-semibold flex items-center gap-1.5 cursor-pointer min-h-[40px]"
              >
                <Palette className="w-4 h-4 theme-accent-text" />
                <span className="hidden md:inline text-slate-700 dark:text-slate-200">Tema</span>
              </button>

              {themePopoverOpen && (
                <div className="absolute right-0 mt-2 w-64 glossy-v4-panel rounded-2xl p-3.5 z-40 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">Tema Aplikasi</span>
                    <button
                      type="button"
                      onClick={() => setIsDark((p) => !p)}
                      className="text-[11px] font-semibold theme-accent-text hover:underline cursor-pointer"
                    >
                      {isDark ? 'Mode Terang' : 'Mode Gelap'}
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {APP_THEMES.map((theme) => {
                      const active = appTheme === theme.id;
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          onClick={() => {
                            setAppTheme(theme.id);
                            setThemePopoverOpen(false);
                          }}
                          className={`w-full px-2.5 py-2 rounded-xl text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            active
                              ? 'theme-accent-soft border font-semibold'
                              : 'hover:bg-white/60 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-4 h-4 rounded-full shrink-0 border border-white/80 shadow-sm"
                              style={{
                                background: `linear-gradient(135deg, ${theme.previewFrom}, ${theme.previewTo})`,
                              }}
                            />
                            <span className="truncate">{theme.name}</span>
                          </span>
                          {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setIsDark((p) => !p)}
              aria-label={isDark ? 'Ganti ke Mode Terang' : 'Ganti ke Mode Gelap'}
              className="p-2 rounded-xl bg-white/70 dark:bg-slate-900/70 border border-slate-300/60 dark:border-slate-700/70 cursor-pointer min-w-[40px] min-h-[40px] flex items-center justify-center"
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 theme-accent-text" />}
            </button>
            <button
              type="button"
              onClick={() => setLogoutConfirmOpen(true)}
              aria-label="Logout"
              className="lg:hidden p-2 rounded-xl bg-red-500/10 text-red-500 dark:text-red-400 min-w-[40px] min-h-[40px] flex items-center justify-center cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>
        <OfflineIndicator />

        <main className="flex-1 p-3.5 sm:p-6 lg:p-8 pb-24 max-w-7xl w-full mx-auto">
          <Suspense fallback={<ViewLoadingFallback />}>
          {effectiveActiveNav === 'dashboard' && (
            <DashboardView
              db={db}
              currentUser={currentUser}
              appTheme={appTheme}
              isDark={isDark}
              onChangeAppTheme={setAppTheme}
              onToggleDark={() => setIsDark((p) => !p)}
              onNavigate={navigateTo}
              onMarkNotificationsRead={() => {
                updateDb((prev) => ({
                  ...prev,
                  notifications: prev.notifications.map((n) => ({ ...n, read: true })),
                }));
                notify('Semua notifikasi ditandai sudah dibaca.', 'info');
              }}
            />
          )}

          {effectiveActiveNav === 'school' && (
            <SchoolIdentityView
              school={db.school}
              canEdit={isAdmin || currentUser.permissions.canManageSchool}
              onSave={(updatedSchool) => {
                updateDb(
                  (prev) => ({ ...prev, school: updatedSchool }),
                  { module: 'Identitas Sekolah', action: `Memperbarui profil ${updatedSchool.name}` }
                );
                notify('Identitas sekolah berhasil diperbarui.');
              }}
            />
          )}

          {effectiveActiveNav === 'users' && (
            <UsersView
              users={db.users}
              classes={db.classes}
              subjects={db.school.subjects}
              activityLogs={db.activityLogs}
              currentUser={currentUser}
              schoolName={db.school.name}
              invitationCode={db.school.invitationCode}
              onUpdateInvitationCode={(nextCode) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    school: {
                      ...prev.school,
                      invitationCode: nextCode,
                      version: prev.school.version + 1,
                      updatedAt: new Date().toISOString(),
                    },
                  }),
                  { module: 'Data User', action: `Memperbarui kode undangan pendaftaran guru (${nextCode})` }
                );
                notify(`Kode undangan guru diperbarui menjadi ${nextCode}.`);
              }}
              onAddUser={(u) => {
                updateDb(
                  (prev) => ({ ...prev, users: [u, ...prev.users] }),
                  { module: 'Data User', action: `Menambah user ${u.fullName} (${u.role})` }
                );
                notify(`Pengguna ${u.fullName} berhasil ditambahkan.`);
              }}
              onUpdateUser={(u) => {
                updateDb(
                  (prev) => ({ ...prev, users: prev.users.map((x) => (x.id === u.id ? u : x)) }),
                  { module: 'Data User', action: `Memperbarui akun & hak akses ${u.fullName}` }
                );
                notify(`Data akun ${u.fullName} diperbarui.`);
              }}
              onDeleteUser={(uid) => {
                updateDb(
                  (prev) => ({ ...prev, users: prev.users.filter((x) => x.id !== uid) }),
                  { module: 'Data User', action: 'Menghapus / menolak pendaftaran pengguna' }
                );
                notify('Pengguna dihapus.', 'info');
              }}
            />
          )}

          {effectiveActiveNav === 'teachers' && (
            <TeachersView
              teachers={db.teachers}
              school={db.school}
              canEdit={isAdmin || currentUser.permissions.canManageTeachers}
              onAdd={(teacher) => {
                updateDb(
                  (prev) => {
                    const nextTeachers = [teacher, ...prev.teachers];
                    const nextSubjects = syncSubjectsWithTeachers({
                      currentSubjects: prev.school.subjects,
                      prevTeachers: prev.teachers,
                      nextTeachers,
                    });
                    return {
                      ...prev,
                      teachers: nextTeachers,
                      school: {
                        ...prev.school,
                        subjects: nextSubjects,
                        version: prev.school.version + 1,
                        updatedAt: new Date().toISOString(),
                      },
                    };
                  },
                  { module: 'Data Guru', action: `Menambah guru ${teacher.fullName} (${teacher.subject})` }
                );
                notify(`Guru ${teacher.fullName} berhasil ditambahkan.`);
              }}
              onUpdate={(teacher) => {
                updateDb(
                  (prev) => {
                    const nextTeachers = prev.teachers.map((t) => (t.id === teacher.id ? teacher : t));
                    const nextSubjects = syncSubjectsWithTeachers({
                      currentSubjects: prev.school.subjects,
                      prevTeachers: prev.teachers,
                      nextTeachers,
                    });
                    return {
                      ...prev,
                      teachers: nextTeachers,
                      school: {
                        ...prev.school,
                        subjects: nextSubjects,
                        version: prev.school.version + 1,
                        updatedAt: new Date().toISOString(),
                      },
                      users: pruneUserAllowedSubjects(prev.users, nextSubjects),
                    };
                  },
                  { module: 'Data Guru', action: `Memperbarui data guru ${teacher.fullName} (${teacher.subject})` }
                );
                notify(`Data guru ${teacher.fullName} diperbarui.`);
              }}
              onDelete={(id) => {
                updateDb(
                  (prev) => {
                    const now = new Date().toISOString();
                    const nextTeachers = prev.teachers.filter((t) => t.id !== id);
                    const nextSubjects = syncSubjectsWithTeachers({
                      currentSubjects: prev.school.subjects,
                      prevTeachers: prev.teachers,
                      nextTeachers,
                    });
                    return {
                      ...prev,
                      teachers: nextTeachers,
                      classes: prev.classes.map((c) =>
                        c.homeroomTeacherId === id ? { ...c, homeroomTeacherId: '', updatedAt: now } : c
                      ),
                      waliKelasHistory: prev.waliKelasHistory.map((w) =>
                        w.teacherId === id && w.isActive ? { ...w, isActive: false, endedAt: now } : w
                      ),
                      extracurricularAssignments: clearTeacherFromExtracurriculars(
                        prev.extracurricularAssignments ?? [],
                        prev.teachers,
                        id
                      ),
                      school: {
                        ...prev.school,
                        subjects: nextSubjects,
                        version: prev.school.version + 1,
                        updatedAt: now,
                      },
                      users: pruneUserAllowedSubjects(prev.users, nextSubjects),
                    };
                  },
                  { module: 'Data Guru', action: `Menghapus data guru (${id})` }
                );
                notify('Data guru & daftar mata pelajaran diperbarui.', 'info');
              }}
              onClearAll={() => {
                updateDb(
                  (prev) => {
                    const now = new Date().toISOString();
                    return {
                      ...prev,
                      teachers: [],
                      classes: prev.classes.map((c) => ({ ...c, homeroomTeacherId: '', updatedAt: now })),
                      waliKelasHistory: prev.waliKelasHistory.map((w) =>
                        w.isActive ? { ...w, isActive: false, endedAt: now } : w
                      ),
                      extracurricularAssignments: clearTeacherFromExtracurriculars(
                        prev.extracurricularAssignments ?? [],
                        prev.teachers
                      ),
                      school: {
                        ...prev.school,
                        subjects: [],
                        version: prev.school.version + 1,
                        updatedAt: now,
                      },
                      users: pruneUserAllowedSubjects(prev.users, []),
                    };
                  },
                  { module: 'Data Guru', action: 'Mengosongkan seluruh data guru dan mata pelajaran terkait' }
                );
                notify('Seluruh data guru dan daftar mapel lama telah dikosongkan.', 'info');
              }}
            />
          )}

          {(effectiveActiveNav === 'classes' || effectiveActiveNav === 'homeroom') && (
            <ClassesAndHomeroomView
              mode={effectiveActiveNav === 'homeroom' ? 'homeroom' : 'classes'}
              classes={db.classes}
              teachers={db.teachers}
              students={db.students}
              waliKelasHistory={db.waliKelasHistory}
              school={db.school}
              canEdit={isAdmin || currentUser.permissions.canManageClasses}
              onAddClass={(cls) => {
                const trimmed = cls.name.trim();
                const label = /^kelas\s+/i.test(trimmed) ? trimmed : `Kelas ${trimmed}`;
                updateDb(
                  (prev) => ({ ...prev, classes: [...prev.classes, cls] }),
                  { module: 'Data Kelas', action: `Menambah ${label}` }
                );
                notify(`${label} berhasil ditambahkan.`);
              }}
              onUpdateClass={(cls) => {
                const trimmed = cls.name.trim();
                const label = /^kelas\s+/i.test(trimmed) ? trimmed : `Kelas ${trimmed}`;
                updateDb(
                  (prev) => ({ ...prev, classes: prev.classes.map((c) => (c.id === cls.id ? cls : c)) }),
                  { module: 'Data Kelas', action: `Memperbarui ${label}` }
                );
                notify(`${label} diperbarui.`);
              }}
              onDeleteClass={(classId) => {
                updateDb(
                  (prev) => ({ ...prev, classes: prev.classes.filter((c) => c.id !== classId) }),
                  { module: 'Data Kelas', action: `Menghapus kelas (${classId})` }
                );
                notify('Kelas dihapus.', 'info');
              }}
              onAssignHomeroom={(params) => {
                updateDb(
                  (prev) => {
                    const next = assignHomeroomTeacher(prev.classes, prev.waliKelasHistory, params);
                    return { ...prev, classes: next.classes, waliKelasHistory: next.history };
                  },
                  { module: 'Wali Kelas', action: `Menetapkan wali kelas untuk ${params.academicYear} ${params.semester}` }
                );
                notify('Penetapan wali kelas aktif berhasil disimpan.');
              }}
            />
          )}

          {effectiveActiveNav === 'extracurricular' && (
            <ExtracurricularView
              assignments={db.extracurricularAssignments ?? []}
              extracurricularGrades={db.extracurricularGrades ?? []}
              teachers={db.teachers}
              students={db.students}
              classes={db.classes}
              school={db.school}
              currentUser={currentUser}
              canManageCoaches={isAdmin || currentUser.permissions.canManageClasses || currentUser.permissions.canManageTeachers}
              canGrade={isAdmin || currentUser.permissions.canInputGrades || currentUser.permissions.canManageClasses || currentUser.permissions.canManageTeachers}
              onAssignCoach={(params) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    extracurricularAssignments: assignExtracurricularCoach(
                      prev.extracurricularAssignments ?? [],
                      params
                    ),
                  }),
                  {
                    module: 'Pembina Ekstrakurikuler',
                    action: `Menetapkan pembina ${params.extracurricular} (${params.academicYear} ${params.semester})`,
                  }
                );
                notify(`Pembina ${params.extracurricular} berhasil disimpan.`);
              }}
              onDeactivateCoach={(assignmentId) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    extracurricularAssignments: deactivateExtracurricularCoach(
                      prev.extracurricularAssignments ?? [],
                      assignmentId
                    ),
                  }),
                  {
                    module: 'Pembina Ekstrakurikuler',
                    action: `Mengarsipkan penetapan pembina ekstrakurikuler (${assignmentId})`,
                  }
                );
                notify('Penetapan pembina diarsipkan.', 'info');
              }}
              onDeleteCoach={(assignmentId) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    extracurricularAssignments: deleteExtracurricularCoach(
                      prev.extracurricularAssignments ?? [],
                      assignmentId
                    ),
                  }),
                  {
                    module: 'Pembina Ekstrakurikuler',
                    action: `Menghapus catatan pembina ekstrakurikuler (${assignmentId})`,
                  }
                );
                notify('Catatan pembina ekstrakurikuler dihapus.', 'info');
              }}
              onClearAll={() => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    extracurricularAssignments: [],
                  }),
                  {
                    module: 'Pembina Ekstrakurikuler',
                    action: 'Mengosongkan seluruh data pembina ekstrakurikuler',
                  }
                );
                notify('Seluruh data pembina ekstrakurikuler dikosongkan.', 'info');
              }}
              onSaveGrades={(records) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    extracurricularGrades: upsertExtracurricularGrades(
                      prev.extracurricularGrades ?? [],
                      records
                    ),
                  }),
                  {
                    module: 'Penilaian Ekstrakurikuler',
                    action: `Menyimpan ${records.length} nilai ekskul ${records[0]?.extracurricular ?? ''}`,
                  }
                );
                notify(`Penilaian ${records.length} peserta ekstrakurikuler berhasil disimpan.`);
              }}
              onDeleteGrade={(gradeId) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    extracurricularGrades: deleteExtracurricularGrade(
                      prev.extracurricularGrades ?? [],
                      gradeId
                    ),
                  }),
                  {
                    module: 'Penilaian Ekstrakurikuler',
                    action: `Menghapus nilai peserta ekstrakurikuler (${gradeId})`,
                  }
                );
                notify('Data peserta ekstrakurikuler dihapus.', 'info');
              }}
              onClearGradesForScope={(scope) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    extracurricularGrades: clearExtracurricularGradesForScope(
                      prev.extracurricularGrades ?? [],
                      scope
                    ),
                  }),
                  {
                    module: 'Penilaian Ekstrakurikuler',
                    action: `Mengosongkan nilai ekskul ${scope.extracurricular} (${scope.academicYear} ${scope.semester})`,
                  }
                );
                notify(`Nilai ekstrakurikuler ${scope.extracurricular} untuk periode ini dikosongkan.`, 'info');
              }}
            />
          )}

          {effectiveActiveNav === 'students' && (
            <StudentsView
              students={db.students}
              classes={db.classes}
              school={db.school}
              canEdit={isAdmin || currentUser.permissions.canManageStudents}
              onAdd={(student) => {
                updateDb(
                  (prev) => ({ ...prev, students: [student, ...prev.students] }),
                  { module: 'Data Siswa', action: `Menambah siswa ${student.fullName} (${student.id})` }
                );
                notify(`Siswa ${student.fullName} berhasil disimpan.`);
              }}
              onUpdate={(student) => {
                updateDb(
                  (prev) => ({ ...prev, students: prev.students.map((s) => (s.id === student.id ? student : s)) }),
                  { module: 'Data Siswa', action: `Memperbarui data siswa ${student.fullName}` }
                );
                notify(`Data siswa ${student.fullName} diperbarui.`);
              }}
              onDelete={(id) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    students: prev.students.filter((s) => s.id !== id),
                    attendance: prev.attendance.filter((a) => a.studentId !== id),
                    grades: prev.grades.filter((g) => g.studentId !== id),
                    extracurricularGrades: (prev.extracurricularGrades ?? []).filter((e) => e.studentId !== id),
                  }),
                  { module: 'Data Siswa', action: `Menghapus siswa (${id})` }
                );
                notify('Data siswa dihapus.', 'info');
              }}
              onClearAll={() => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    students: [],
                    attendance: [],
                    grades: [],
                    extracurricularGrades: [],
                  }),
                  { module: 'Data Siswa', action: 'Mengosongkan seluruh data siswa' }
                );
                notify('Seluruh data siswa dan rekapan terkait dikosongkan.', 'info');
              }}
            />
          )}

          {effectiveActiveNav === 'class-roster' && (
            <ClassRosterView
              classes={db.classes}
              students={db.students}
              canEdit={isAdmin || currentUser.permissions.canManageStudents}
              onUpdateStudent={(student) => {
                updateDb(
                  (prev) => ({ ...prev, students: prev.students.map((s) => (s.id === student.id ? student : s)) }),
                  { module: 'Siswa Per Kelas', action: `Memperbarui rombel siswa ${student.fullName}` }
                );
                notify(`Rombel siswa ${student.fullName} diperbarui.`);
              }}
            />
          )}

          {effectiveActiveNav === 'attendance' && (
            <AttendanceView
              classes={db.classes}
              students={db.students}
              attendance={db.attendance}
              school={db.school}
              currentUser={currentUser}
              onSaveBatch={(items) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    attendance: upsertAttendanceBatch(prev.attendance, items),
                  }),
                  { module: 'Absensi Siswa', action: `Menyimpan absensi ${items.length} siswa (${items[0]?.date ?? ''})` }
                );
                notify(`Absensi ${items.length} siswa berhasil disimpan.`);
              }}
              onUpdateRecord={(params) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    attendance: updateAttendanceRecord(prev.attendance, params),
                  }),
                  { module: 'Absensi Siswa', action: `Mengedit absensi tanggal ${params.date} (${params.status})` }
                );
                notify('Perubahan absensi siswa berhasil disimpan.');
              }}
              onDeleteRecords={(ids) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    attendance: deleteAttendanceRecords(prev.attendance, ids),
                  }),
                  { module: 'Absensi Siswa', action: `Menghapus ${ids.length} catatan absensi` }
                );
                notify(`${ids.length} catatan absensi berhasil dihapus.`, 'info');
              }}
              onDeleteByDate={(classId, date) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    attendance: deleteAttendanceByClassAndDate(prev.attendance, classId, date),
                  }),
                  { module: 'Absensi Siswa', action: `Menghapus seluruh absensi kelas tanggal ${date}` }
                );
                notify(`Seluruh absensi tanggal ${date} berhasil dihapus.`, 'info');
              }}
            />
          )}

          {effectiveActiveNav === 'grades' && (
            <GradesView
              classes={db.classes}
              students={db.students}
              teachers={db.teachers}
              grades={db.grades}
              school={db.school}
              currentUser={currentUser}
              onSaveGrades={(records) => {
                updateDb(
                  (prev) => {
                    const map = new Map(prev.grades.map((g) => [g.id, g]));
                    for (const rec of records) {
                      if (hasAnyGradeScore(rec)) map.set(rec.id, rec);
                      else map.delete(rec.id);
                    }
                    return { ...prev, grades: Array.from(map.values()) };
                  },
                  { module: 'Penilaian Siswa', action: `Menyimpan ${records.length} nilai mapel ${records[0]?.subject ?? ''}` }
                );
                notify(`${records.length} data nilai berhasil disimpan.`);
              }}
              onClearAllGrades={() => {
                updateDb(
                  (prev) => ({ ...prev, grades: [] }),
                  { module: 'Penilaian Siswa', action: 'Mengosongkan seluruh data nilai siswa' }
                );
                notify('Seluruh data nilai siswa dikosongkan.', 'info');
              }}
              onUpdateFormula={(formula) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    school: { ...prev.school, gradingFormula: formula, version: prev.school.version + 1, updatedAt: new Date().toISOString() },
                    grades: recalculateAllGrades(prev.grades, formula),
                  }),
                  { module: 'Penilaian Siswa', action: `Mengubah rumus nilai akhir (Harian ${formula.dailyWeight}%, PTS ${formula.ptsWeight}%, PAS ${formula.pasWeight}%)` }
                );
                notify('Rumus nilai diperbarui dan seluruh nilai dihitung ulang.');
              }}
            />
          )}

          {effectiveActiveNav === 'lesson-docs' && (
            <LessonDocsView
              documents={db.lessonDocuments}
              teachers={db.teachers}
              school={db.school}
              currentUser={currentUser}
              onAdd={(doc) => {
                updateDb(
                  (prev) => ({ ...prev, lessonDocuments: [doc, ...prev.lessonDocuments] }),
                  { module: 'Perangkat Pembelajaran', action: `Menambah ${doc.category}: ${doc.title}` }
                );
                notify('Dokumen perangkat pembelajaran disimpan.');
              }}
              onUpdate={(doc) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    lessonDocuments: prev.lessonDocuments.map((d) => (d.id === doc.id ? doc : d)),
                  }),
                  { module: 'Perangkat Pembelajaran', action: `Memperbarui ${doc.title}` }
                );
                notify('Dokumen diperbarui.');
              }}
              onDelete={(id) => {
                updateDb(
                  (prev) => ({ ...prev, lessonDocuments: prev.lessonDocuments.filter((d) => d.id !== id) }),
                  { module: 'Perangkat Pembelajaran', action: `Menghapus dokumen (${id})` }
                );
                notify('Dokumen dihapus.', 'info');
              }}
            />
          )}

          {effectiveActiveNav === 'reports' && (
            <ReportsCenterView
              db={db}
              currentUser={currentUser}
              onUpdateSignature={(reportSignature) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    school: {
                      ...prev.school,
                      reportFooterCity: reportSignature.city || prev.school.reportFooterCity,
                      reportSignature,
                      version: prev.school.version + 1,
                      updatedAt: new Date().toISOString(),
                    },
                  }),
                  { module: 'Pusat Laporan', action: 'Memperbarui konfigurasi tanda tangan laporan' }
                );
                notify('Pengaturan tanda tangan laporan berhasil disimpan.');
              }}
            />
          )}

          {effectiveActiveNav === 'master-data' && (
            <MasterDataView
              db={db}
              currentUser={currentUser}
              isOnline={isOnline}
              isFirebaseConnected={isFirebaseConnected}
              firebaseUserEmail={firebaseUserEmail}
              cloudSyncStatus={cloudSyncStatus}
              onConnectGoogleSync={connectGoogleRealtimeSync}
              onRestoreJson={restoreDatabase}
              onSyncLogged={(action) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    lastSyncedAt: new Date().toISOString(),
                    pendingSyncCount: 0,
                  }),
                  { module: 'Master Data Sheets', action, type: 'sync' }
                );
              }}
              notify={notify}
            />
          )}

          {effectiveActiveNav === 'import-export' && (
            <ImportExportView
              db={db}
              canWrite={isAdmin || currentUser.permissions.canExportData}
              onCommitStudents={(newStudents) => {
                updateDb(
                  (prev) => ({ ...prev, students: [...newStudents, ...prev.students] }),
                  { module: 'Import Data', action: `Mengimpor ${newStudents.length} siswa baru via Excel/CSV` }
                );
                notify(`${newStudents.length} siswa berhasil diimpor.`);
              }}
              onCommitTeachers={(newTeachers) => {
                updateDb(
                  (prev) => {
                    const nextTeachers = [...newTeachers, ...prev.teachers];
                    const nextSubjects = syncSubjectsWithTeachers({
                      currentSubjects: prev.school.subjects,
                      prevTeachers: prev.teachers,
                      nextTeachers,
                    });
                    return {
                      ...prev,
                      teachers: nextTeachers,
                      school: {
                        ...prev.school,
                        subjects: nextSubjects,
                        version: prev.school.version + 1,
                        updatedAt: new Date().toISOString(),
                      },
                    };
                  },
                  { module: 'Import Data', action: `Mengimpor ${newTeachers.length} guru baru via Excel/CSV` }
                );
                notify(`${newTeachers.length} guru berhasil diimpor & daftar mapel disinkronkan.`);
              }}
              onCommitClasses={(newClasses) => {
                updateDb(
                  (prev) => ({ ...prev, classes: [...prev.classes, ...newClasses] }),
                  { module: 'Import Data', action: `Mengimpor ${newClasses.length} kelas baru via Excel/CSV` }
                );
                notify(`${newClasses.length} kelas berhasil diimpor.`);
              }}
              onCommitGrades={(newGrades) => {
                updateDb(
                  (prev) => {
                    const map = new Map(prev.grades.map((g) => [g.id, g]));
                    for (const g of newGrades) map.set(g.id, g);
                    const nextSubjects = mergeMissingTeacherSubjects(
                      prev.school.subjects,
                      newGrades.map((g) => ({ subject: g.subject }))
                    );
                    return {
                      ...prev,
                      grades: Array.from(map.values()),
                      school: {
                        ...prev.school,
                        subjects: nextSubjects,
                        updatedAt: new Date().toISOString(),
                      },
                    };
                  },
                  { module: 'Import Data', action: `Mengimpor ${newGrades.length} nilai siswa via Excel/CSV` }
                );
                notify(`${newGrades.length} nilai berhasil diimpor.`);
              }}
              onCommitAttendance={(mergedAttendance) => {
                updateDb(
                  (prev) => ({ ...prev, attendance: mergedAttendance }),
                  { module: 'Import Data', action: 'Mengimpor rekaman absensi via Excel/CSV' }
                );
                notify('Data absensi berhasil diimpor.');
              }}
            />
          )}

          {effectiveActiveNav === 'settings' && isAdmin && (
            <SettingsView
              db={db}
              currentUser={currentUser}
              isDark={isDark}
              appTheme={appTheme}
              isOnline={isOnline}
              isFirebaseConnected={isFirebaseConnected}
              firebaseUserEmail={firebaseUserEmail}
              cloudSyncStatus={cloudSyncStatus}
              syncConflicts={syncConflicts}
              onToggleTheme={() => setIsDark((p) => !p)}
              onChangeAppTheme={setAppTheme}
              onSyncNow={runSyncNow}
              onConnectGoogleSync={connectGoogleRealtimeSync}
              onOpenMasterData={() => navigateTo('master-data')}
              onSimulateConflict={simulateConflict}
              onResolveConflict={resolveConflict}
              onRestoreJson={restoreDatabase}
              onResetSeed={resetToSeed}
              onUpdateSubjects={(subjects) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    school: {
                      ...prev.school,
                      subjects,
                      version: prev.school.version + 1,
                      updatedAt: new Date().toISOString(),
                    },
                    users: pruneUserAllowedSubjects(prev.users, subjects),
                  }),
                  { module: 'Pengaturan', action: 'Memperbarui daftar mata pelajaran' }
                );
                notify('Daftar mata pelajaran disimpan.');
              }}
              onSyncSubjectsFromTeachers={() => {
                updateDb(
                  (prev) => {
                    const synced = extractUniqueTeacherSubjects(prev.teachers);
                    return {
                      ...prev,
                      school: {
                        ...prev.school,
                        subjects: synced,
                        version: prev.school.version + 1,
                        updatedAt: new Date().toISOString(),
                      },
                      users: pruneUserAllowedSubjects(prev.users, synced),
                    };
                  },
                  { module: 'Pengaturan', action: 'Menyelaraskan daftar mata pelajaran dengan data guru terbaru' }
                );
                notify('Daftar mata pelajaran diselaraskan dengan data guru terbaru.');
              }}
              onChangeOwnPassword={(passwordHash, passwordSalt) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    users: prev.users.map((u) =>
                      u.id === currentUser.id
                        ? { ...u, passwordHash, passwordSalt, updatedAt: new Date().toISOString() }
                        : u
                    ),
                  }),
                  { module: 'Keamanan', action: 'Mengubah kata sandi akun pribadi', type: 'auth' }
                );
                notify('Password berhasil diperbarui.');
              }}
              onUpdateProfileName={(fullName, phone) => {
                updateDb(
                  (prev) => ({
                    ...prev,
                    users: prev.users.map((u) =>
                      u.id === currentUser.id ? { ...u, fullName, phone, updatedAt: new Date().toISOString() } : u
                    ),
                  }),
                  { module: 'Profil', action: 'Memperbarui profil akun pribadi' }
                );
                notify('Profil akun disimpan.');
              }}
            />
          )}

          {APP_VARIANT.enableDeveloperTools && effectiveActiveNav === 'developer-tools' && (
            <DeveloperToolsView
              onResetSandboxDb={resetToSeed}
              notify={notify}
            />
          )}
          </Suspense>
        </main>
      </div>

      {/* Logout Confirmation Modal */}
      {logoutConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-surface max-w-sm w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Konfirmasi Keluar
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Apakah Anda yakin ingin keluar dari sesi {currentUser.fullName}? Data lokal tetap tersimpan aman.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setLogoutConfirmOpen(false)} className="px-4 py-2 rounded-xl border text-sm">
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  setLogoutConfirmOpen(false);
                  setNavHistory([]);
                  setActiveNav('dashboard');
                  logoutUser();
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold"
              >
                Ya, Keluar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Fixed Bottom Navigation Dock (Thumb-Zone Ergonomics) */}
      <nav
        aria-label="Navigasi Bawah"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 glass-surface border-t border-white/60 dark:border-slate-700/70 px-2 py-1.5 no-print"
      >
        <div className="grid grid-cols-5 items-center gap-1 max-w-lg mx-auto">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label="Buka semua menu"
            aria-expanded={mobileMenuOpen}
            className={`min-h-[44px] py-1 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              mobileMenuOpen
                ? 'nav-item-active'
                : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/60'
            }`}
          >
            <Menu className="w-5 h-5 shrink-0" />
            <span>Menu</span>
          </button>

          <button
            type="button"
            onClick={() => navigateTo('dashboard')}
            aria-current={effectiveActiveNav === 'dashboard' ? 'page' : undefined}
            className={`min-h-[44px] py-1 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              effectiveActiveNav === 'dashboard'
                ? 'nav-item-active'
                : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/60'
            }`}
          >
            <LayoutDashboard className="w-5 h-5 shrink-0" />
            <span>Dashboard</span>
          </button>

          <button
            type="button"
            onClick={() => navigateTo(visibleIdSet.has('attendance') ? 'attendance' : 'class-roster')}
            aria-current={
              effectiveActiveNav === (visibleIdSet.has('attendance') ? 'attendance' : 'class-roster')
                ? 'page'
                : undefined
            }
            className={`min-h-[44px] py-1 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              effectiveActiveNav === (visibleIdSet.has('attendance') ? 'attendance' : 'class-roster')
                ? 'nav-item-active'
                : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/60'
            }`}
          >
            {visibleIdSet.has('attendance') ? (
              <CalendarCheck className="w-5 h-5 shrink-0" />
            ) : (
              <Users className="w-5 h-5 shrink-0" />
            )}
            <span>{visibleIdSet.has('attendance') ? 'Absensi' : 'Kelas'}</span>
          </button>

          <button
            type="button"
            onClick={() => navigateTo(mobileSecondaryNav.target)}
            aria-current={effectiveActiveNav === mobileSecondaryNav.target ? 'page' : undefined}
            className={`min-h-[44px] py-1 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              effectiveActiveNav === mobileSecondaryNav.target
                ? 'nav-item-active'
                : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/60'
            }`}
          >
            {mobileSecondaryNav.kind === 'grades' ? (
              <ClipboardList className="w-5 h-5 shrink-0" />
            ) : mobileSecondaryNav.kind === 'reports' ? (
              <FileText className="w-5 h-5 shrink-0" />
            ) : mobileSecondaryNav.kind === 'settings' ? (
              <Settings className="w-5 h-5 shrink-0" />
            ) : (
              <Database className="w-5 h-5 shrink-0" />
            )}
            <span>{mobileSecondaryNav.label}</span>
          </button>

          <button
            type="button"
            onClick={goBack}
            disabled={!backTarget}
            aria-label={
              backTarget
                ? `Kembali ke halaman sebelumnya: ${NAV_LABELS[backTarget]}`
                : 'Sudah di halaman awal'
            }
            className={`min-h-[44px] py-1 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold whitespace-nowrap transition-colors ${
              backTarget
                ? 'text-slate-700 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-800/60 cursor-pointer'
                : 'text-slate-400 dark:text-slate-600 opacity-50 cursor-not-allowed'
            }`}
          >
            <ArrowLeft className="w-5 h-5 shrink-0" />
            <span>Kembali</span>
          </button>
        </div>
      </nav>

      {/* Back to Previous Page Floating Navigation (Desktop Bottom-Right Corner) */}
      <div className="hidden lg:block fixed bottom-5 right-5 z-40 no-print">
        <button
          type="button"
          onClick={goBack}
          disabled={!backTarget}
          aria-label={
            backTarget
              ? `Kembali ke halaman sebelumnya: ${NAV_LABELS[backTarget]}`
              : 'Kembali ke halaman sebelumnya (sedang di halaman awal)'
          }
          title={backTarget ? `Kembali ke ${NAV_LABELS[backTarget]}` : 'Sudah berada di halaman awal'}
          className={`glossy-v4-panel rounded-2xl px-4 py-2.5 min-h-[44px] text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-all ${
            backTarget
              ? 'text-slate-900 dark:text-white hover:-translate-y-0.5 hover:brightness-105 cursor-pointer'
              : 'text-slate-400 dark:text-slate-500 opacity-60 cursor-not-allowed'
          }`}
        >
          <ArrowLeft className={`w-4 h-4 shrink-0 ${backTarget ? 'theme-accent-text' : ''}`} />
          <span>Kembali</span>
          {backTarget && (
            <span className="hidden sm:inline text-slate-500 dark:text-slate-400 font-medium">
              · {NAV_LABELS[backTarget]}
            </span>
          )}
        </button>
      </div>

      {/* Toast Notification (stacked cleanly above bottom-right Back button) */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-20 right-5 z-50 px-4 py-3 rounded-2xl shadow-lg text-sm font-medium border backdrop-blur-xl max-w-[calc(100vw-2.5rem)] ${
            toast.tone === 'error'
              ? 'bg-red-600 text-white border-red-400'
              : toast.tone === 'info'
              ? 'bg-slate-900/90 text-white border-slate-700'
              : 'btn-theme-primary'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <GuruAdminProApp />
    </ErrorBoundary>
  );
}
