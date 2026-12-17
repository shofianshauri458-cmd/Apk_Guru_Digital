import type { UserAccount, UserPermissions, UserRole } from '../types';

export const DEFAULT_GURU_PERMISSIONS: UserPermissions = {
  canManageSchool: false,
  canManageUsers: false,
  canManageTeachers: false,
  canManageClasses: false,
  canManageStudents: false,
  canInputAttendance: true,
  canEditSavedAttendance: true,
  canInputGrades: true,
  canManageDocs: true,
  canViewReports: true,
  canExportData: true,
  allowedClassIds: [],
  allowedSubjects: [],
};

export const FULL_ADMIN_PERMISSIONS: UserPermissions = {
  canManageSchool: true,
  canManageUsers: true,
  canManageTeachers: true,
  canManageClasses: true,
  canManageStudents: true,
  canInputAttendance: true,
  canEditSavedAttendance: true,
  canInputGrades: true,
  canManageDocs: true,
  canViewReports: true,
  canExportData: true,
  allowedClassIds: [],
  allowedSubjects: [],
};

export function generateSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPassword(password: string, salt: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(`${salt}::${password}`);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return seedHashSync(password, salt);
}

// Deterministic synchronous hash for initial seed records and non-HTTPS fallback
export function seedHashSync(password: string, salt: string): string {
  let h1 = 0xdeadbeef ^ salt.length;
  let h2 = 0x41c6ce57 ^ password.length;
  const input = `${salt}::${password}`;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 'SEED$' + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

export async function verifyUserPassword(user: UserAccount, password: string): Promise<boolean> {
  if (!user.passwordHash || !user.passwordSalt) return false;
  if (user.passwordHash.startsWith('SEED$')) {
    return seedHashSync(password, user.passwordSalt) === user.passwordHash;
  }
  const computed = await hashPassword(password, user.passwordSalt);
  return computed === user.passwordHash;
}

export function findUserByIdentifier(
  users: UserAccount[],
  identifier: string,
  preferredRole?: UserRole
): UserAccount | undefined {
  const normalized = identifier.trim().toLowerCase();
  if (!normalized) return undefined;
  const normalizedPhone = normalized.replace(/[\s-]+/g, '');

  const matches = users.filter((u) => {
    const email = (u.email ?? '').trim().toLowerCase();
    const nip = (u.nip ?? '').trim().toLowerCase();
    const phone = (u.phone ?? '').replace(/[\s-]+/g, '');
    const username = (u.username ?? '').trim().toLowerCase();
    return (
      email === normalized ||
      (nip.length > 0 && nip === normalized) ||
      (phone.length > 0 && phone === normalizedPhone) ||
      (username.length > 0 && username === normalized)
    );
  });

  if (matches.length === 0) return undefined;
  if (preferredRole) {
    const exactActive = matches.find((u) => u.role === preferredRole && u.status === 'active');
    if (exactActive) return exactActive;
    const exactRole = matches.find((u) => u.role === preferredRole);
    if (exactRole) return exactRole;
  }
  return matches.find((u) => u.status === 'active') ?? matches[0];
}

export type PortalValidationResult =
  | { ok: true; user: UserAccount }
  | { ok: false; reason: 'not-found' | 'pending' | 'inactive' | 'wrong-portal'; message: string };

export function validatePortalUser(
  user: UserAccount | undefined,
  portalRole: UserRole
): PortalValidationResult {
  if (!user) {
    return {
      ok: false,
      reason: 'not-found',
      message:
        portalRole === 'admin'
          ? 'Akun Admin tidak ditemukan. Periksa Email, Username, NIP, atau Nomor HP Admin Anda.'
          : 'Akun Guru tidak ditemukan. Periksa Email, NIP, atau Nomor HP Anda.',
    };
  }
  if (user.role !== portalRole) {
    return {
      ok: false,
      reason: 'wrong-portal',
      message:
        portalRole === 'admin'
          ? 'Akses ditolak. Akun ini terdaftar sebagai Guru, silakan masuk melalui tab Akun Guru.'
          : 'Akun ini merupakan Akun Admin. Silakan pindah ke tab Akun Admin.',
    };
  }
  if (user.status === 'pending') {
    return {
      ok: false,
      reason: 'pending',
      message: 'Akun Anda masih menunggu persetujuan Admin sekolah sebelum dapat mengakses data.',
    };
  }
  if (user.status === 'inactive') {
    return {
      ok: false,
      reason: 'inactive',
      message: 'Akun ini sedang dinonaktifkan oleh Administrator sekolah.',
    };
  }
  return { ok: true, user };
}

export function reconcileAdminAccounts(users: UserAccount[], seedUsers: UserAccount[]): UserAccount[] {
  const seedAdmins = seedUsers.filter((u) => u.role === 'admin');
  const seedAdminByEmail = new Map(seedAdmins.map((u) => [u.email.trim().toLowerCase(), u]));
  const existingEmails = new Set(users.map((u) => (u.email ?? '').trim().toLowerCase()));

  const missingAdmins = seedAdmins.filter(
    (u) => !existingEmails.has(u.email.trim().toLowerCase())
  );

  const merged = [...missingAdmins, ...users].map((u) => {
    const seedAdmin = seedAdminByEmail.get((u.email ?? '').trim().toLowerCase());
    if (!seedAdmin) return u;
    return {
      ...u,
      username: u.username?.trim() ? u.username : seedAdmin.username,
      passwordHash: u.passwordHash?.trim() ? u.passwordHash : seedAdmin.passwordHash,
      passwordSalt: u.passwordSalt?.trim() ? u.passwordSalt : seedAdmin.passwordSalt,
      permissions: u.role === 'admin' ? FULL_ADMIN_PERMISSIONS : u.permissions,
    };
  });

  const hasActiveAdmin = merged.some((u) => u.role === 'admin' && u.status === 'active');
  if (hasActiveAdmin) return merged;

  return merged.map((u) =>
    u.role === 'admin'
      ? { ...u, status: 'active' as const, permissions: FULL_ADMIN_PERMISSIONS }
      : u
  );
}

export function resolveInitialSessionUserId(
  users: UserAccount[],
  localSessionRaw: string | null,
  tabSessionRaw: string | null,
  autostartParam: string | null
): string | null {
  if (autostartParam === '1') {
    return users.find((u) => u.role === 'admin' && u.status === 'active')?.id ?? null;
  }

  for (const raw of [localSessionRaw, tabSessionRaw]) {
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as { userId?: string };
      if (!parsed?.userId) continue;
      const matched = users.find((u) => u.id === parsed.userId && u.status === 'active');
      if (matched) return matched.id;
    } catch {
      // Ignore malformed session payload and try fallback
    }
  }
  return null;
}

export function normalizeInvitationCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '-');
}

export function generateInvitationCode(schoolName?: string): string {
  const tokens = (schoolName ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !['SMA', 'SMK', 'SMP', 'NEGERI', 'SWASTA', 'SEKOLAH'].includes(word));
  const prefix = (tokens[tokens.length - 1] || 'GURU').slice(0, 8);
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${suffix}`;
}


