import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  CalendarCheck,
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  Database,
  FileSpreadsheet,
  FileText,
  Filter,
  GraduationCap,
  Layers,
  Moon,
  Palette,
  RotateCcw,
  School,
  Settings,
  Shield,
  Sun,
  TrendingUp,
  Trophy,
  UserCheck,
  Users,
} from 'lucide-react';
import type { AppDatabase, AppThemeId, NavSection, UserAccount } from '../types';
import { computeDashboardAnalytics } from '../utils/calculations';
import { APP_THEMES, getAppTheme } from '../utils/themes';
import {
  AnimatedAttendanceBars,
  AnimatedDonutChart,
  type DonutSegment,
} from './DashboardCharts';

interface DashboardViewProps {
  db: AppDatabase;
  currentUser: UserAccount;
  appTheme: AppThemeId;
  isDark: boolean;
  onChangeAppTheme: (theme: AppThemeId) => void;
  onToggleDark: () => void;
  onNavigate: (section: NavSection) => void;
  onMarkNotificationsRead: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  db,
  currentUser,
  appTheme,
  isDark,
  onChangeAppTheme,
  onToggleDark,
  onNavigate,
  onMarkNotificationsRead,
}) => {
  const today = new Date().toISOString().slice(0, 10);
  const activeThemeMeta = getAppTheme(appTheme);

  // Global Dashboard Filters (Kelas, Semester, Tahun Ajaran)
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [semesterFilter, setSemesterFilter] = useState<string>('ALL');
  const [yearFilter, setYearFilter] = useState<string>('ALL');

  // Interactive Chart View Modes
  const [studentChartMode, setStudentChartMode] = useState<'class' | 'level'>('class');
  const [gradeDonutMode, setGradeDonutMode] = useState<'status' | 'predicate'>('status');
  const [barsReady, setBarsReady] = useState(false);

  const analytics = useMemo(
    () =>
      computeDashboardAnalytics({
        teachers: db.teachers,
        classes: db.classes,
        students: db.students,
        attendance: db.attendance,
        grades: db.grades,
        activeYear: db.school.activeYear,
        filters: {
          classId: classFilter,
          semester: semesterFilter,
          academicYear: yearFilter,
        },
        today,
      }),
    [
      db.teachers,
      db.classes,
      db.students,
      db.attendance,
      db.grades,
      db.school.activeYear,
      classFilter,
      semesterFilter,
      yearFilter,
      today,
    ]
  );

  // Reset orphaned classFilter if selected class no longer exists under selected academic year
  useEffect(() => {
    if (
      classFilter !== 'ALL' &&
      !analytics.availableClasses.some((c) => c.id === classFilter)
    ) {
      setClassFilter('ALL');
    }
  }, [analytics.availableClasses, classFilter]);

  // Unique signature to smoothly re-trigger chart animations whenever database or filters update
  const chartAnimationKey = [
    classFilter,
    semesterFilter,
    yearFilter,
    studentChartMode,
    gradeDonutMode,
    analytics.studentCount,
    analytics.attendanceStats.total,
    analytics.gradeAnalytics.stats.count,
    analytics.classCount,
  ].join('|');

  useEffect(() => {
    setBarsReady(false);
    const raf = window.requestAnimationFrame(() => setBarsReady(true));
    return () => window.cancelAnimationFrame(raf);
  }, [chartAnimationKey]);

  const studentsByLevel = useMemo(() => {
    const levels: Array<'X' | 'XI' | 'XII'> = ['X', 'XI', 'XII'];
    return levels.map((lvl) => {
      const items = analytics.studentsPerClass.filter((c) => c.gradeLevel === lvl);
      return {
        level: lvl,
        classCount: items.length,
        activeCount: items.reduce((sum, x) => sum + x.activeCount, 0),
        maleCount: items.reduce((sum, x) => sum + x.maleCount, 0),
        femaleCount: items.reduce((sum, x) => sum + x.femaleCount, 0),
        capacity: items.reduce((sum, x) => sum + x.capacity, 0),
      };
    });
  }, [analytics.studentsPerClass]);

  const attendanceDonutSegments: DonutSegment[] = useMemo(
    () => [
      {
        key: 'H',
        label: 'Hadir (H)',
        value: analytics.attendanceStats.H,
        color: '#10b981',
        glow: 'rgba(16, 185, 129, 0.5)',
        pillTextClass: 'text-emerald-300',
        dotBgClass: 'bg-emerald-400',
      },
      {
        key: 'T',
        label: 'Terlambat (T)',
        value: analytics.attendanceStats.T,
        color: '#06b6d4',
        glow: 'rgba(6, 182, 212, 0.5)',
        pillTextClass: 'text-cyan-300',
        dotBgClass: 'bg-cyan-400',
      },
      {
        key: 'I',
        label: 'Izin (I)',
        value: analytics.attendanceStats.I,
        color: '#3b82f6',
        glow: 'rgba(59, 130, 246, 0.5)',
        pillTextClass: 'text-blue-300',
        dotBgClass: 'bg-blue-400',
      },
      {
        key: 'S',
        label: 'Sakit (S)',
        value: analytics.attendanceStats.S,
        color: '#a855f7',
        glow: 'rgba(168, 85, 247, 0.5)',
        pillTextClass: 'text-purple-300',
        dotBgClass: 'bg-purple-400',
      },
      {
        key: 'A',
        label: 'Alpa (A)',
        value: analytics.attendanceStats.A,
        color: '#f97316',
        glow: 'rgba(249, 115, 22, 0.5)',
        pillTextClass: 'text-orange-300',
        dotBgClass: 'bg-orange-400',
      },
    ],
    [analytics.attendanceStats]
  );

  const gradeStatusSegments: DonutSegment[] = useMemo(() => {
    if (gradeDonutMode === 'predicate') {
      const predConfig: Record<
        'A' | 'B' | 'C' | 'D',
        { label: string; color: string; glow: string; pillTextClass: string; dotBgClass: string }
      > = {
        A: {
          label: 'Predikat A (Sangat Baik)',
          color: '#10b981',
          glow: 'rgba(16, 185, 129, 0.5)',
          pillTextClass: 'text-emerald-300',
          dotBgClass: 'bg-emerald-400',
        },
        B: {
          label: 'Predikat B (Baik)',
          color: '#06b6d4',
          glow: 'rgba(6, 182, 212, 0.5)',
          pillTextClass: 'text-cyan-300',
          dotBgClass: 'bg-cyan-400',
        },
        C: {
          label: 'Predikat C (Cukup)',
          color: '#a855f7',
          glow: 'rgba(168, 85, 247, 0.5)',
          pillTextClass: 'text-purple-300',
          dotBgClass: 'bg-purple-400',
        },
        D: {
          label: 'Predikat D (Bimbingan)',
          color: '#f97316',
          glow: 'rgba(249, 115, 22, 0.5)',
          pillTextClass: 'text-orange-300',
          dotBgClass: 'bg-orange-400',
        },
      };
      return analytics.gradeAnalytics.predicateDistribution.map((p) => ({
        key: p.predicate,
        value: p.count,
        ...predConfig[p.predicate],
      }));
    }

    return [
      {
        key: 'PASSED',
        label: `Tuntas (≥ KKM ${db.school.gradingFormula.kkm})`,
        value: analytics.gradePassedCount,
        color: '#10b981',
        glow: 'rgba(16, 185, 129, 0.5)',
        pillTextClass: 'text-emerald-300',
        dotBgClass: 'bg-emerald-400',
      },
      {
        key: 'REMEDIAL',
        label: `Belum Tuntas (< KKM ${db.school.gradingFormula.kkm})`,
        value: analytics.gradeFailedCount,
        color: '#f97316',
        glow: 'rgba(249, 115, 22, 0.5)',
        pillTextClass: 'text-orange-300',
        dotBgClass: 'bg-orange-400',
      },
    ];
  }, [
    gradeDonutMode,
    analytics.gradeAnalytics.predicateDistribution,
    analytics.gradePassedCount,
    analytics.gradeFailedCount,
    db.school.gradingFormula.kkm,
  ]);

  const unreadCount = db.notifications.filter((n) => !n.read).length;
  const isAdmin = currentUser.role === 'admin';
  const hasActiveFilter =
    classFilter !== 'ALL' || semesterFilter !== 'ALL' || yearFilter !== 'ALL';

  const maxClassCapacity = Math.max(
    1,
    ...analytics.studentsPerClass.map((c) => Math.max(c.activeCount, c.capacity))
  );
  const maxLevelStudents = Math.max(
    1,
    ...studentsByLevel.map((l) => l.activeCount)
  );

  const rawMenus: Array<{
    id: NavSection;
    label: string;
    desc: string;
    icon: React.ReactNode;
    accentClass: string;
    visible: boolean;
  }> = [
    { id: 'master-data', label: 'Master Data Sheets', desc: 'Satu Google Sheets HP & Laptop', icon: <Database className="w-5 h-5" />, accentClass: 'bg-cyan-500/20 text-cyan-300', visible: true },
    { id: 'school', label: 'Identitas Sekolah', desc: 'Profil & logo sekolah', icon: <School className="w-5 h-5" />, accentClass: 'bg-blue-500/20 text-blue-300', visible: isAdmin || currentUser.permissions.canManageSchool },
    { id: 'users', label: 'Data User & Akses', desc: 'Akun admin, guru & izin', icon: <Shield className="w-5 h-5" />, accentClass: 'bg-purple-500/20 text-purple-300', visible: isAdmin || currentUser.permissions.canManageUsers },
    { id: 'teachers', label: 'Data Guru', desc: 'Profil pendidik & mapel', icon: <UserCheck className="w-5 h-5" />, accentClass: 'bg-emerald-500/20 text-emerald-300', visible: isAdmin || currentUser.permissions.canManageTeachers },
    { id: 'classes', label: 'Data Kelas', desc: 'Tingkat, rombel & kapasitas', icon: <Layers className="w-5 h-5" />, accentClass: 'bg-orange-500/20 text-orange-300', visible: isAdmin || currentUser.permissions.canManageClasses },
    { id: 'homeroom', label: 'Wali Kelas', desc: 'Penetapan wali kelas aktif', icon: <UserCheck className="w-5 h-5" />, accentClass: 'bg-cyan-500/20 text-cyan-300', visible: isAdmin || currentUser.permissions.canManageClasses },
    { id: 'extracurricular', label: 'Pembina & Nilai Ekskul', desc: 'Pembina & penilaian 15 ekskul', icon: <Trophy className="w-5 h-5" />, accentClass: 'bg-amber-500/20 text-amber-300', visible: isAdmin || currentUser.permissions.canManageClasses || currentUser.permissions.canManageTeachers || currentUser.permissions.canInputGrades },
    { id: 'students', label: 'Data Siswa', desc: 'Induk siswa & riwayat', icon: <GraduationCap className="w-5 h-5" />, accentClass: 'bg-blue-500/20 text-blue-300', visible: isAdmin || currentUser.permissions.canManageStudents },
    { id: 'class-roster', label: 'Siswa Per Kelas', desc: 'Roster & pindah kelas', icon: <Users className="w-5 h-5" />, accentClass: 'bg-purple-500/20 text-purple-300', visible: true },
    { id: 'attendance', label: 'Absensi Sekali Klik', desc: 'Rekam kehadiran H/S/I/A/T', icon: <CalendarCheck className="w-5 h-5" />, accentClass: 'bg-emerald-500/20 text-emerald-300', visible: isAdmin || currentUser.permissions.canInputAttendance },
    { id: 'grades', label: 'Penilaian Siswa', desc: 'NH1-3, PTS, PAS & Rumus', icon: <ClipboardList className="w-5 h-5" />, accentClass: 'bg-orange-500/20 text-orange-300', visible: isAdmin || currentUser.permissions.canInputGrades },
    { id: 'import-export', label: 'Import & Export', desc: 'XLSX, CSV & Template', icon: <FileSpreadsheet className="w-5 h-5" />, accentClass: 'bg-cyan-500/20 text-cyan-300', visible: isAdmin || currentUser.permissions.canExportData },
    { id: 'lesson-docs', label: 'Perangkat Ajar', desc: 'Modul Ajar, Prota, RPP', icon: <BookOpen className="w-5 h-5" />, accentClass: 'bg-purple-500/20 text-purple-300', visible: isAdmin || currentUser.permissions.canManageDocs },
    { id: 'reports', label: 'Pusat Laporan', desc: 'Cetak PDF, Excel, Word', icon: <FileText className="w-5 h-5" />, accentClass: 'bg-blue-500/20 text-blue-300', visible: isAdmin || currentUser.permissions.canViewReports },
    { id: 'settings', label: 'Pengaturan', desc: 'Tema, backup & sinkron', icon: <Settings className="w-5 h-5" />, accentClass: 'bg-emerald-500/20 text-emerald-300', visible: isAdmin },
  ];
  const quickMenus = rawMenus.filter((m) => m.visible);

  return (
    <div className="navy-glass-stage rounded-3xl p-3.5 sm:p-6 space-y-4 sm:space-y-6 text-slate-100 animate-glass-enter">
      {/* Dark Navy Glassmorphism Hero Header */}
      <section className="navy-glass-card rounded-3xl p-4 sm:p-7 space-y-4 sm:space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 sm:gap-5">
          <div className="flex items-start sm:items-center gap-3.5 sm:gap-4 min-w-0">
            {db.school.logoUrl && (
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl p-1.5 navy-glass-well shrink-0 flex items-center justify-center">
                <img
                  src={db.school.logoUrl}
                  alt={`Logo ${db.school.name}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-xl object-cover bg-white"
                />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-semibold text-cyan-300 tracking-wide truncate">
                {db.school.name || 'Nama Sekolah Belum Diisi'} · TA {db.school.activeYear} · Semester {db.school.activeSemester}
              </p>
              <h1 className="font-display text-xl sm:text-2xl lg:text-3xl font-bold text-white mt-1 tracking-tight">
                Selamat Datang, {currentUser.fullName}
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
                {currentUser.role === 'admin'
                  ? 'Administrator Sekolah · Panel Analitik Akademik Real-Time'
                  : 'Guru Mata Pelajaran / Wali Kelas'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="px-4 py-2.5 min-h-[44px] rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:brightness-110 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap shadow-[0_10px_24px_-10px_rgba(6,182,212,0.7)] transition-all cursor-pointer"
            >
              <CalendarCheck className="w-4 h-4 shrink-0" />
              <span>Input Absensi Hari Ini</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="navy-glass-well px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold text-slate-100 hover:bg-white/10 transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <FileText className="w-4 h-4 text-purple-300 shrink-0" />
              <span>Pusat Laporan</span>
            </button>
          </div>
        </div>

        {/* Live Theme & Mode Controls */}
        <div className="pt-3.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-cyan-300" />
              <span>Aksen:</span>
              <span className="text-white">{activeThemeMeta.name}</span>
            </span>
            <div className="flex items-center gap-2" role="radiogroup" aria-label="Pilih tema warna aplikasi">
              {APP_THEMES.map((theme) => {
                const selected = appTheme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={`Tema ${theme.name}`}
                    title={theme.name}
                    onClick={() => onChangeAppTheme(theme.id)}
                    className={`w-6 h-6 rounded-full transition-transform cursor-pointer border border-white/70 shadow-sm ${
                      selected
                        ? 'scale-110 ring-2 ring-offset-2 ring-cyan-300 ring-offset-[#08132b]'
                        : 'opacity-80 hover:opacity-100 hover:scale-105'
                    }`}
                    style={{
                      background: `linear-gradient(135deg, ${theme.previewFrom}, ${theme.previewTo})`,
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-300">
            <button
              type="button"
              onClick={onToggleDark}
              className="navy-glass-well px-3 py-1.5 min-h-[36px] rounded-xl font-semibold flex items-center gap-1.5 hover:bg-white/10 transition-all cursor-pointer whitespace-nowrap"
            >
              {isDark ? <Sun className="w-3.5 h-3.5 text-orange-300" /> : <Moon className="w-3.5 h-3.5 text-cyan-300" />}
              <span>{isDark ? 'Mode Terang' : 'Mode Dark Navy'}</span>
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="font-semibold text-cyan-300 hover:underline whitespace-nowrap cursor-pointer"
              >
                Pengaturan
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Interactive Filter Bar: Kelas, Semester, Tahun Ajaran */}
      <section
        className="navy-glass-card rounded-2xl sm:rounded-3xl p-3.5 sm:p-4"
        aria-label="Filter Data Dashboard"
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <span className="w-8 h-8 rounded-xl bg-cyan-500/20 text-cyan-300 flex items-center justify-center shrink-0">
              <Filter className="w-4 h-4" />
            </span>
            <div>
              <p className="font-display text-sm font-bold text-white">Filter Data Grafik</p>
              <p className="text-[11px] text-slate-300/80">
                Seluruh kartu &amp; grafik diperbarui otomatis sesuai filter dan database
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 lg:flex lg:flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter kelas dashboard"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="navy-glass-well px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs font-semibold text-white cursor-pointer"
            >
              <option value="ALL" className="bg-slate-900 text-slate-100">
                Semua Kelas
              </option>
              {analytics.availableClasses.map((cls) => (
                <option key={cls.id} value={cls.id} className="bg-slate-900 text-slate-100">
                  {cls.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter semester dashboard"
              value={semesterFilter}
              onChange={(e) => setSemesterFilter(e.target.value)}
              className="navy-glass-well px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs font-semibold text-white cursor-pointer"
            >
              <option value="ALL" className="bg-slate-900 text-slate-100">
                Semua Semester
              </option>
              <option value="Ganjil" className="bg-slate-900 text-slate-100">
                Semester Ganjil
              </option>
              <option value="Genap" className="bg-slate-900 text-slate-100">
                Semester Genap
              </option>
            </select>

            <select
              aria-label="Filter tahun ajaran dashboard"
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="navy-glass-well px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs font-semibold text-white cursor-pointer"
            >
              <option value="ALL" className="bg-slate-900 text-slate-100">
                Semua Tahun Ajaran
              </option>
              {analytics.availableYears.map((yr) => (
                <option key={yr} value={yr} className="bg-slate-900 text-slate-100">
                  TA {yr}
                </option>
              ))}
            </select>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setClassFilter('ALL');
                  setSemesterFilter('ALL');
                  setYearFilter('ALL');
                }}
                className="navy-glass-well px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs font-semibold text-orange-300 hover:bg-white/10 flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Kartu Statistik: Jumlah Guru, Siswa, dan Kelas */}
      <section
        className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4"
        aria-label="Kartu Statistik Jumlah Guru, Siswa, dan Kelas"
      >
        <div className="navy-glass-card rounded-2xl sm:rounded-3xl p-4 sm:p-5 space-y-2.5 border border-blue-400/25">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-blue-200">Jumlah Guru</p>
            <span className="w-9 h-9 rounded-xl bg-blue-500/20 text-blue-300 flex items-center justify-center shrink-0">
              <UserCheck className="w-4 h-4" />
            </span>
          </div>
          <p className="font-mono text-2xl sm:text-4xl font-bold text-white tabular-nums tracking-tight">
            {analytics.teacherCount}
          </p>
          <p className="text-[11px] sm:text-xs text-slate-300/80 pt-2 border-t border-white/10 tabular-nums truncate">
            Total terdaftar: {analytics.totalTeacherCount} guru
          </p>
        </div>

        <div className="navy-glass-card rounded-2xl sm:rounded-3xl p-4 sm:p-5 space-y-2.5 border border-cyan-400/25">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-cyan-200">Jumlah Siswa</p>
            <span className="w-9 h-9 rounded-xl bg-cyan-500/20 text-cyan-300 flex items-center justify-center shrink-0">
              <GraduationCap className="w-4 h-4" />
            </span>
          </div>
          <p className="font-mono text-2xl sm:text-4xl font-bold text-white tabular-nums tracking-tight">
            {analytics.studentCount}
          </p>
          <p className="text-[11px] sm:text-xs text-slate-300/80 pt-2 border-t border-white/10 tabular-nums truncate">
            L: {analytics.maleCount} · P: {analytics.femaleCount}
          </p>
        </div>

        <div className="navy-glass-card rounded-2xl sm:rounded-3xl p-4 sm:p-5 space-y-2.5 border border-purple-400/25 col-span-2 sm:col-span-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-purple-200">Jumlah Kelas</p>
            <span className="w-9 h-9 rounded-xl bg-purple-500/20 text-purple-300 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </span>
          </div>
          <p className="font-mono text-2xl sm:text-4xl font-bold text-white tabular-nums tracking-tight">
            {analytics.classCount}
          </p>
          <p className="text-[11px] sm:text-xs text-slate-300/80 pt-2 border-t border-white/10 tabular-nums truncate">
            Wali kelas aktif: {analytics.homeroomCount} rombel
          </p>
        </div>
      </section>

      {/* Donut Charts Row: Kehadiran Siswa & Status Nilai Siswa */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        {/* Donut 1: Kehadiran Siswa */}
        <div className="navy-glass-card rounded-3xl p-4 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
                <CalendarCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                <span>Donut Kehadiran Siswa</span>
              </h2>
              <p className="text-xs text-slate-300/80 mt-0.5 tabular-nums truncate">
                Total {analytics.attendanceStats.total} catatan · Hari ini {analytics.todayAttendanceStats.presentRate}% hadir
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="text-xs font-semibold text-cyan-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Kelola Absensi
            </button>
          </div>

          <AnimatedDonutChart
            segments={attendanceDonutSegments}
            centerValue={`${analytics.attendanceStats.presentRate}%`}
            centerLabel="Tingkat Hadir"
            emptyText="Belum ada data kehadiran siswa pada filter yang dipilih."
            emptyActionLabel="Catat Absensi Sekarang"
            onEmptyAction={() => onNavigate('attendance')}
            animationKey={`att|${chartAnimationKey}`}
            ariaLabel="Donut chart kehadiran siswa"
          />
        </div>

        {/* Donut 2: Status Nilai Siswa */}
        <div className="navy-glass-card rounded-3xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
                <Award className="w-5 h-5 text-orange-400 shrink-0" />
                <span>Donut Status Nilai Siswa</span>
              </h2>
              <p className="text-xs text-slate-300/80 mt-0.5 font-mono tabular-nums truncate">
                Rata-rata: {analytics.gradeAnalytics.stats.average} · Tertinggi: {analytics.gradeAnalytics.stats.highest}
              </p>
            </div>

            <div
              className="flex items-center gap-1 p-1 rounded-xl navy-glass-well shrink-0"
              role="tablist"
              aria-label="Mode donut status nilai"
            >
              <button
                type="button"
                role="tab"
                aria-selected={gradeDonutMode === 'status'}
                onClick={() => setGradeDonutMode('status')}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  gradeDonutMode === 'status'
                    ? 'bg-gradient-to-r from-emerald-500 to-cyan-500 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Tuntas KKM
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={gradeDonutMode === 'predicate'}
                onClick={() => setGradeDonutMode('predicate')}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  gradeDonutMode === 'predicate'
                    ? 'bg-gradient-to-r from-purple-500 to-blue-500 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Predikat A–D
              </button>
            </div>
          </div>

          <AnimatedDonutChart
            segments={gradeStatusSegments}
            centerValue={`${analytics.gradeAnalytics.stats.passRate}%`}
            centerLabel={gradeDonutMode === 'status' ? 'Tuntas KKM' : 'Kelulusan KKM'}
            emptyText="Belum ada data nilai siswa pada filter yang dipilih."
            emptyActionLabel="Input Penilaian Siswa"
            onEmptyAction={() => onNavigate('grades')}
            animationKey={`grade|${chartAnimationKey}`}
            ariaLabel="Donut chart status nilai siswa"
          />
        </div>
      </section>

      {/* Grafik Jumlah Siswa Per Kelas */}
      <section
        className="navy-glass-card rounded-3xl p-4 sm:p-6 space-y-4 sm:space-y-5"
        aria-label="Grafik Jumlah Siswa Per Kelas"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-cyan-400 shrink-0" />
              <span>Grafik Jumlah Siswa Per Kelas</span>
            </h2>
            <p className="text-xs text-slate-300/80 mt-0.5 tabular-nums">
              {analytics.studentCount} siswa aktif pada {analytics.classCount} kelas · Laki-laki {analytics.maleCount} · Perempuan {analytics.femaleCount}
            </p>
          </div>

          <div
            className="flex items-center gap-1 p-1 rounded-xl navy-glass-well self-start sm:self-auto"
            role="tablist"
            aria-label="Mode grafik jumlah siswa"
          >
            <button
              type="button"
              role="tab"
              aria-selected={studentChartMode === 'class'}
              onClick={() => setStudentChartMode('class')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                studentChartMode === 'class'
                  ? 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Per Kelas
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={studentChartMode === 'level'}
              onClick={() => setStudentChartMode('level')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                studentChartMode === 'level'
                  ? 'bg-gradient-to-r from-purple-500 to-blue-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Per Tingkat
            </button>
          </div>
        </div>

        {analytics.studentsPerClass.length === 0 ? (
          <div className="py-8 text-center space-y-3">
            <p className="text-xs sm:text-sm text-slate-300/80">
              Belum ada kelas dan siswa pada filter yang dipilih.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('classes')}
              className="navy-glass-well px-4 py-2.5 min-h-[44px] rounded-xl text-xs font-semibold text-cyan-300 cursor-pointer"
            >
              Kelola Data Kelas
            </button>
          </div>
        ) : studentChartMode === 'class' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
              <span className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-sm bg-gradient-to-r from-cyan-400 to-blue-500 inline-block" />
                <span>Laki-laki (L)</span>
              </span>
              <span className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-sm bg-gradient-to-r from-purple-500 to-violet-400 inline-block" />
                <span>Perempuan (P)</span>
              </span>
              <span className="text-slate-400">· Lebar batang mengikuti kapasitas kelas</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {analytics.studentsPerClass.map((cls) => {
                const malePct = barsReady ? (cls.maleCount / maxClassCapacity) * 100 : 0;
                const femalePct = barsReady ? (cls.femaleCount / maxClassCapacity) * 100 : 0;
                const fillRate =
                  cls.capacity > 0
                    ? Math.min(100, Math.round((cls.activeCount / cls.capacity) * 100))
                    : 0;
                return (
                  <div key={cls.classId} className="navy-glass-well rounded-2xl p-3.5 sm:p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-white truncate">{cls.className}</span>
                      <span className="font-mono text-cyan-300 tabular-nums shrink-0">
                        {cls.activeCount}/{cls.capacity} ({fillRate}%)
                      </span>
                    </div>
                    <div className="w-full h-3.5 rounded-full bg-black/45 p-0.5 flex overflow-hidden">
                      {cls.maleCount > 0 && (
                        <div
                          className="h-full bg-gradient-to-r from-cyan-400 to-blue-500 rounded-l-full transition-all duration-500 ease-out"
                          style={{ width: `${malePct}%` }}
                          title={`Laki-laki: ${cls.maleCount}`}
                        />
                      )}
                      {cls.femaleCount > 0 && (
                        <div
                          className={`h-full bg-gradient-to-r from-purple-500 to-violet-400 transition-all duration-500 ease-out ${
                            cls.maleCount === 0 ? 'rounded-l-full' : ''
                          } rounded-r-full`}
                          style={{ width: `${femalePct}%` }}
                          title={`Perempuan: ${cls.femaleCount}`}
                        />
                      )}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-300/80 font-mono tabular-nums">
                      <span>L: {cls.maleCount} · P: {cls.femaleCount}</span>
                      <span>Tingkat {cls.gradeLevel}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            {studentsByLevel.map((lvl, idx) => {
              const pct = barsReady
                ? Math.max(lvl.activeCount > 0 ? 8 : 0, Math.round((lvl.activeCount / maxLevelStudents) * 100))
                : 0;
              const barColors = [
                'from-cyan-400 to-blue-500',
                'from-purple-500 to-blue-500',
                'from-emerald-400 to-cyan-500',
              ];
              return (
                <div key={lvl.level} className="navy-glass-well rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-display font-bold text-base text-white">
                      Tingkat {lvl.level}
                    </span>
                    <span className="text-xs font-mono text-slate-300/80 tabular-nums">
                      {lvl.classCount} kelas
                    </span>
                  </div>
                  <p className="font-mono text-3xl font-bold text-white tabular-nums">
                    {lvl.activeCount}
                    <span className="text-xs font-normal text-slate-300/80 ml-1.5">siswa</span>
                  </p>
                  <div className="w-full h-3 rounded-full bg-black/45 p-0.5 overflow-hidden">
                    <div
                      className={`h-full rounded-full bg-gradient-to-r ${barColors[idx % barColors.length]} transition-all duration-500 ease-out`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="text-xs font-mono text-slate-300/80 tabular-nums">
                    L: {lvl.maleCount} · P: {lvl.femaleCount} · Kap: {lvl.capacity}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Grafik Rekap Absensi Harian & Bulanan */}
      <section
        className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5"
        aria-label="Grafik Rekap Absensi Harian dan Bulanan"
      >
        <AnimatedAttendanceBars
          title="Rekap Absensi Harian"
          subtitle="Persentase kehadiran 10 hari terakhir sesuai filter"
          icon={<TrendingUp className="w-5 h-5 text-cyan-400 shrink-0" />}
          series={analytics.dailyAttendance}
          accentVariant="cyan-blue"
          emptyText="Belum ada rekap absensi harian pada filter yang dipilih."
          onNavigateAttendance={() => onNavigate('attendance')}
          animationKey={`daily|${chartAnimationKey}`}
        />

        <AnimatedAttendanceBars
          title="Rekap Absensi Bulanan"
          subtitle="Akumulasi persentase kehadiran per bulan"
          icon={<CalendarRange className="w-5 h-5 text-purple-400 shrink-0" />}
          series={analytics.monthlyAttendance}
          accentVariant="purple-orange"
          emptyText="Belum ada rekap absensi bulanan pada filter yang dipilih."
          onNavigateAttendance={() => onNavigate('attendance')}
          animationKey={`monthly|${chartAnimationKey}`}
        />
      </section>

      {/* Akses Cepat Menu Aplikasi */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-base sm:text-lg font-bold text-white">
            Akses Cepat Menu Aplikasi
          </h2>
          <span className="text-xs text-slate-300/80 tabular-nums">
            {quickMenus.length} modul tersedia
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
          {quickMenus.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className="navy-glass-card rounded-2xl p-3.5 sm:p-4 text-left group cursor-pointer flex flex-col justify-between gap-3 hover:-translate-y-0.5 transition-all"
            >
              <div className="flex items-start justify-between gap-2">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${item.accentClass}`}>
                  {item.icon}
                </div>
                <ArrowUpRight className="w-4 h-4 text-cyan-300 opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div>
                <p className="font-semibold text-xs sm:text-sm text-white">{item.label}</p>
                <p className="text-[11px] sm:text-xs text-slate-300/80 mt-0.5 leading-snug">{item.desc}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Aktivitas Terbaru & Notifikasi */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        <div className="navy-glass-card rounded-3xl p-4 sm:p-6">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <Activity className="w-5 h-5 text-cyan-400" />
              <span>Aktivitas Terbaru</span>
            </h2>
            <span className="text-xs font-mono text-slate-300/80 tabular-nums">
              {Math.min(6, db.activityLogs.length)} catatan
            </span>
          </div>
          {db.activityLogs.length === 0 ? (
            <p className="text-sm text-slate-300/80 py-4">
              Belum ada aktivitas yang tercatat.
            </p>
          ) : (
            <div className="divide-y divide-white/10">
              {db.activityLogs.slice(0, 6).map((log) => (
                <div key={log.id} className="py-3 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white">{log.action}</p>
                    <p className="text-xs text-slate-300/80 mt-0.5">
                      {log.actorName} · {log.module}
                    </p>
                  </div>
                  <span className="text-xs font-mono text-slate-300/80 shrink-0 tabular-nums">
                    {new Date(log.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="navy-glass-card rounded-3xl p-4 sm:p-6">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <Bell className="w-5 h-5 text-purple-400" />
              <span>Notifikasi Sistem ({unreadCount})</span>
            </h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkNotificationsRead}
                className="text-xs font-semibold text-cyan-300 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Tandai Dibaca</span>
              </button>
            )}
          </div>
          {db.notifications.length === 0 ? (
            <p className="text-sm text-slate-300/80 py-4">
              Tidak ada notifikasi baru saat ini.
            </p>
          ) : (
            <div className="divide-y divide-white/10">
              {db.notifications.slice(0, 6).map((notif) => (
                <div
                  key={notif.id}
                  className={`py-3.5 transition-opacity ${notif.read ? 'opacity-60' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-white">{notif.title}</p>
                    {!notif.read && (
                      <span className="text-[11px] font-semibold text-cyan-300 shrink-0">
                        Baru
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-300 mt-1">{notif.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
