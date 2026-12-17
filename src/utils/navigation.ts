import type { NavSection } from '../types';

export const NAV_LABELS: Record<NavSection, string> = {
  dashboard: 'Dashboard',
  'master-data': 'Master Data Sheets',
  school: 'Identitas Sekolah',
  users: 'Data User & Akses',
  teachers: 'Data Guru',
  classes: 'Data Kelas',
  homeroom: 'Wali Kelas',
  extracurricular: 'Pembina Ekskul',
  students: 'Data Siswa',
  'class-roster': 'Siswa Per Kelas',
  attendance: 'Absensi Sekali Klik',
  grades: 'Penilaian Siswa',
  'import-export': 'Import & Export',
  'lesson-docs': 'Perangkat Ajar',
  reports: 'Pusat Laporan',
  settings: 'Pengaturan',
  'developer-tools': 'Developer Tools',
};

export function pushNavHistory(
  history: NavSection[],
  current: NavSection,
  target: NavSection,
  maxLength = 30
): NavSection[] {
  if (current === target) return history;
  if (history[history.length - 1] === current) return history;
  const next = [...history, current];
  return next.length > maxLength ? next.slice(next.length - maxLength) : next;
}

export function popNavHistory(
  history: NavSection[],
  current: NavSection,
  visibleIds: Set<NavSection>
): { target: NavSection | null; nextHistory: NavSection[] } {
  const copy = [...history];
  while (copy.length > 0) {
    const candidate = copy.pop()!;
    if (candidate !== current && visibleIds.has(candidate)) {
      return { target: candidate, nextHistory: copy };
    }
  }
  if (current !== 'dashboard' && visibleIds.has('dashboard')) {
    return { target: 'dashboard', nextHistory: [] };
  }
  return { target: null, nextHistory: [] };
}

export function peekBackTarget(
  history: NavSection[],
  current: NavSection,
  visibleIds: Set<NavSection>
): NavSection | null {
  return popNavHistory(history, current, visibleIds).target;
}

export function isAdminOnlySection(section: NavSection): boolean {
  return section === 'settings';
}

export function canAccessNavSection(
  section: NavSection,
  isAdmin: boolean,
  hasPermission = true
): boolean {
  if (isAdminOnlySection(section)) {
    return isAdmin;
  }
  return isAdmin || hasPermission;
}

export function resolveSafeNavSection(
  section: NavSection,
  visibleIds: Set<NavSection>
): NavSection {
  return visibleIds.has(section) ? section : 'dashboard';
}

export function pickMobileDockSecondaryTarget(
  visibleIds: Set<NavSection>
): { target: NavSection; label: string; kind: 'grades' | 'reports' | 'settings' | 'master-data' } {
  if (visibleIds.has('grades')) {
    return { target: 'grades', label: 'Nilai', kind: 'grades' };
  }
  if (visibleIds.has('reports')) {
    return { target: 'reports', label: 'Laporan', kind: 'reports' };
  }
  if (visibleIds.has('settings')) {
    return { target: 'settings', label: 'Setelan', kind: 'settings' };
  }
  return { target: 'master-data', label: 'Master', kind: 'master-data' };
}
