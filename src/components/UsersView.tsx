import React, { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, RefreshCw, Shield, Trash2, UserCheck, UserPlus, UserX, X } from 'lucide-react';
import type { ActivityLog, SchoolClass, UserAccount, UserPermissions, UserRole, UserStatus } from '../types';
import { DEFAULT_GURU_PERMISSIONS, findUserByIdentifier, FULL_ADMIN_PERMISSIONS, generateInvitationCode, generateSalt, hashPassword, normalizeInvitationCode } from '../utils/auth';
import { copyTextToClipboard } from '../utils/clipboard';
import { generateInternalId } from '../utils/calculations';

interface UsersViewProps {
  users: UserAccount[];
  classes: SchoolClass[];
  subjects: string[];
  activityLogs: ActivityLog[];
  currentUser: UserAccount;
  schoolName?: string;
  invitationCode?: string;
  onUpdateInvitationCode?: (nextCode: string) => void;
  onAddUser: (user: UserAccount) => void;
  onUpdateUser: (user: UserAccount) => void;
  onDeleteUser: (userId: string) => void;
  onClearOtherUsers?: () => void;
  onClearLogs?: () => void;
}

export const UsersView: React.FC<UsersViewProps> = ({
  users,
  classes,
  subjects,
  activityLogs,
  currentUser,
  schoolName,
  invitationCode = '',
  onUpdateInvitationCode,
  onAddUser,
  onUpdateUser,
  onDeleteUser,
  onClearOtherUsers,
  onClearLogs,
}) => {
  const [tab, setTab] = useState<'list' | 'pending' | 'logs'>('list');
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  // Invitation code management state
  const [editingInviteCode, setEditingInviteCode] = useState(false);
  const [inviteCodeInput, setInviteCodeInput] = useState(invitationCode);
  const [inviteCodeError, setInviteCodeError] = useState('');
  const [inviteCodeCopied, setInviteCodeCopied] = useState(false);

  useEffect(() => {
    setInviteCodeInput(invitationCode);
  }, [invitationCode]);

  // Add user form
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [nip, setNip] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>('guru');
  const [password, setPassword] = useState('Guru123!');
  const [formError, setFormError] = useState('');

  // Reset password modal
  const [resetTarget, setResetTarget] = useState<UserAccount | null>(null);
  const [newPassword, setNewPassword] = useState('');

  // Delete user modal
  const [deleteTarget, setDeleteTarget] = useState<UserAccount | null>(null);
  const [actionError, setActionError] = useState('');
  const [confirmClearUsers, setConfirmClearUsers] = useState(false);
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);

  const pendingUsers = users.filter((u) => u.status === 'pending');

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedNip = nip.trim();
    const trimmedPhone = phone.trim();

    if (!trimmedName || !trimmedEmail || !password) {
      setFormError('Nama lengkap, Email, dan Password wajib diisi.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError('Format alamat email tidak valid.');
      return;
    }
    if (password.length < 6) {
      setFormError('Password awal minimal 6 karakter.');
      return;
    }
    if (
      findUserByIdentifier(users, trimmedEmail) ||
      (trimmedNip && findUserByIdentifier(users, trimmedNip))
    ) {
      setFormError('Email atau NIP sudah terdaftar pada pengguna lain.');
      return;
    }
    const salt = generateSalt();
    const passwordHash = await hashPassword(password, salt);
    const now = new Date().toISOString();
    onAddUser({
      id: generateInternalId('USR'),
      fullName: trimmedName,
      email: trimmedEmail,
      nip: trimmedNip,
      phone: trimmedPhone,
      username: trimmedEmail.split('@')[0],
      role,
      status: 'active',
      passwordHash,
      passwordSalt: salt,
      permissions: role === 'admin' ? FULL_ADMIN_PERMISSIONS : DEFAULT_GURU_PERMISSIONS,
      createdAt: now,
      updatedAt: now,
    });
    setFullName('');
    setEmail('');
    setNip('');
    setPhone('');
    setRole('guru');
    setPassword('Guru123!');
    setFormError('');
    setShowAddForm(false);
  };

  const handleApprove = (user: UserAccount) => {
    onUpdateUser({ ...user, status: 'active', updatedAt: new Date().toISOString() });
  };

  const handleToggleStatus = (user: UserAccount) => {
    const activeAdmins = users.filter((u) => u.role === 'admin' && u.status === 'active');
    if (user.role === 'admin' && user.status === 'active' && activeAdmins.length <= 1) {
      return;
    }
    const nextStatus: UserStatus = user.status === 'active' ? 'inactive' : 'active';
    onUpdateUser({ ...user, status: nextStatus, updatedAt: new Date().toISOString() });
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget || newPassword.length < 6) return;
    const salt = generateSalt();
    const passwordHash = await hashPassword(newPassword, salt);
    onUpdateUser({
      ...resetTarget,
      passwordHash,
      passwordSalt: salt,
      updatedAt: new Date().toISOString(),
    });
    setResetTarget(null);
    setNewPassword('');
  };

  const togglePerm = (permKey: keyof UserPermissions) => {
    if (!editingUser) return;
    const currentVal = editingUser.permissions[permKey];
    if (typeof currentVal === 'boolean') {
      setEditingUser({
        ...editingUser,
        permissions: { ...editingUser.permissions, [permKey]: !currentVal },
      });
    }
  };

  const toggleClassAccess = (classId: string) => {
    if (!editingUser) return;
    const exists = editingUser.permissions.allowedClassIds.includes(classId);
    const next = exists
      ? editingUser.permissions.allowedClassIds.filter((id) => id !== classId)
      : [...editingUser.permissions.allowedClassIds, classId];
    setEditingUser({
      ...editingUser,
      permissions: { ...editingUser.permissions, allowedClassIds: next },
    });
  };

  const toggleSubjectAccess = (subj: string) => {
    if (!editingUser) return;
    const exists = editingUser.permissions.allowedSubjects.includes(subj);
    const next = exists
      ? editingUser.permissions.allowedSubjects.filter((s) => s !== subj)
      : [...editingUser.permissions.allowedSubjects, subj];
    setEditingUser({
      ...editingUser,
      permissions: { ...editingUser.permissions, allowedSubjects: next },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Manajemen User & Hak Akses
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Kelola akun Admin & Guru, persetujuan pendaftaran baru, izin kelas/mapel, dan riwayat aktivitas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start">
          {onClearOtherUsers && users.length > 1 && (
            <button
              type="button"
              onClick={() => setConfirmClearUsers(true)}
              className="px-4 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Kosongkan Pengguna</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Buat Akun Guru / User</span>
          </button>
        </div>
      </div>

      {actionError && (
        <div role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError('')} aria-label="Tutup pesan error" className="p-1 rounded-lg hover:bg-red-500/10">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Guru Registration Invitation Code Card */}
      <section
        aria-label="Kode Undangan Pendaftaran Guru"
        className="glass-surface rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
      >
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 theme-accent-text shrink-0" />
              <span>Kode Undangan Pendaftaran Guru</span>
            </span>
            {!editingInviteCode && (
              <code className="px-2.5 py-1 rounded-lg bg-blue-600/10 dark:bg-blue-500/20 border border-blue-500/30 font-mono text-xs font-bold text-blue-700 dark:text-blue-300 select-all">
                {invitationCode || 'Belum diatur'}
              </code>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Bagikan kode ini kepada guru yang mendaftar melalui menu <strong>Daftar Guru Baru</strong> pada halaman login.
          </p>
          {inviteCodeError && (
            <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
              {inviteCodeError}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!editingInviteCode ? (
            <>
              <button
                type="button"
                onClick={async () => {
                  if (!invitationCode) return;
                  const ok = await copyTextToClipboard(invitationCode);
                  if (ok) {
                    setInviteCodeCopied(true);
                    setTimeout(() => setInviteCodeCopied(false), 2000);
                  }
                }}
                disabled={!invitationCode}
                className="px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-white dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                {inviteCodeCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Kode Disalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 theme-accent-text" />
                    <span>Salin Kode</span>
                  </>
                )}
              </button>
              {onUpdateInvitationCode && (
                <button
                  type="button"
                  onClick={() => {
                    setInviteCodeInput(invitationCode);
                    setInviteCodeError('');
                    setEditingInviteCode(true);
                  }}
                  className="px-3.5 py-2 rounded-xl btn-theme-primary text-xs font-semibold cursor-pointer"
                >
                  Ubah Kode
                </button>
              )}
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const normalized = normalizeInvitationCode(inviteCodeInput);
                if (normalized.length < 4) {
                  setInviteCodeError('Kode undangan minimal 4 karakter.');
                  return;
                }
                setInviteCodeError('');
                onUpdateInvitationCode?.(normalized);
                setEditingInviteCode(false);
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="text"
                aria-label="Kode Undangan Pendaftaran Guru"
                value={inviteCodeInput}
                onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
                placeholder="Contoh: CILAMAYA-2026"
                className="px-3 py-2 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-slate-300/80 dark:border-slate-700 text-xs font-mono font-semibold uppercase w-44"
              />
              <button
                type="button"
                onClick={() => setInviteCodeInput(generateInvitationCode(schoolName))}
                title="Buat kode acak baru"
                className="px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Acak</span>
              </button>
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl btn-theme-primary text-xs font-semibold cursor-pointer"
              >
                Simpan
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingInviteCode(false);
                  setInviteCodeError('');
                  setInviteCodeInput(invitationCode);
                }}
                className="px-3 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
            </form>
          )}
        </div>
      </section>

      <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 w-fit max-w-full overflow-x-auto">
        <button
          type="button"
          onClick={() => { setTab('list'); setActionError(''); }}
          className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap ${
            tab === 'list' ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          Daftar Pengguna ({users.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('pending')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap ${
            tab === 'pending' ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          Menunggu Persetujuan ({pendingUsers.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('logs')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap ${
            tab === 'logs' ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          Riwayat Login & Aktivitas
        </button>
      </div>

      {showAddForm && (
        <form onSubmit={handleCreateUser} className="glass-surface rounded-2xl p-6 space-y-4">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Buat Akun Guru / Pengguna Baru
          </h2>
          {formError && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{formError}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="new-u-name" className="block text-xs font-semibold mb-1">Nama Lengkap *</label>
              <input id="new-u-name" value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm" />
            </div>
            <div>
              <label htmlFor="new-u-email" className="block text-xs font-semibold mb-1">Email *</label>
              <input id="new-u-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm" />
            </div>
            <div>
              <label htmlFor="new-u-nip" className="block text-xs font-semibold mb-1">NIP (Opsional)</label>
              <input id="new-u-nip" value={nip} onChange={(e) => setNip(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono" />
            </div>
            <div>
              <label htmlFor="new-u-phone" className="block text-xs font-semibold mb-1">Nomor HP</label>
              <input id="new-u-phone" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono" />
            </div>
            <div>
              <label htmlFor="new-u-role" className="block text-xs font-semibold mb-1">Peran</label>
              <select id="new-u-role" value={role} onChange={(e) => setRole(e.target.value as UserRole)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm">
                <option value="guru">Guru</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <div>
              <label htmlFor="new-u-pass" className="block text-xs font-semibold mb-1">Password Awal *</label>
              <input id="new-u-pass" type="text" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono" />
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setShowAddForm(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold">Simpan Pengguna</button>
          </div>
        </form>
      )}

      {tab === 'list' && (
        <div className="glass-surface rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200/80 dark:border-slate-700/70 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Pengguna</th>
                  <th className="px-5 py-3.5 font-semibold">Identitas Login</th>
                  <th className="px-5 py-3.5 font-semibold">Peran & Status</th>
                  <th className="px-5 py-3.5 font-semibold">Login Terakhir</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/50">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-white/40 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-slate-900 dark:text-white">{u.fullName}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-600 dark:text-slate-300">
                      <div>NIP: {u.nip || '-'}</div>
                      <div>HP: {u.phone || '-'}</div>
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        {u.role === 'admin' ? 'Admin' : 'Guru'}
                      </span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className={u.status === 'active' ? 'text-emerald-600 dark:text-emerald-400 font-medium' : u.status === 'pending' ? 'text-amber-600 font-medium' : 'text-red-600 font-medium'}>
                        {u.status === 'active' ? 'Aktif' : u.status === 'pending' ? 'Menunggu' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs font-mono text-slate-500 tabular-nums">
                      {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString('id-ID') : 'Belum pernah'}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingUser(u)}
                          className="px-2.5 py-1.5 rounded-lg bg-blue-600/10 text-blue-700 dark:text-blue-300 text-xs font-semibold hover:bg-blue-600/20"
                        >
                          Atur Izin
                        </button>
                        <button
                          type="button"
                          onClick={() => setResetTarget(u)}
                          aria-label={`Reset password ${u.fullName}`}
                          className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                        >
                          <KeyRound className="w-4 h-4" />
                        </button>
                        {u.id !== currentUser.id && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleToggleStatus(u)}
                              aria-label={u.status === 'active' ? `Nonaktifkan ${u.fullName}` : `Aktifkan ${u.fullName}`}
                              className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                              title={u.status === 'active' ? 'Nonaktifkan Akun' : 'Aktifkan Akun'}
                            >
                              {u.status === 'active' ? <UserX className="w-4 h-4 text-amber-600" /> : <UserCheck className="w-4 h-4 text-emerald-600" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const activeAdmins = users.filter((x) => x.role === 'admin' && x.status === 'active');
                                if (u.role === 'admin' && u.status === 'active' && activeAdmins.length <= 1) {
                                  setActionError('Tidak dapat menghapus Admin aktif terakhir.');
                                  return;
                                }
                                setActionError('');
                                setDeleteTarget(u);
                              }}
                              aria-label={`Hapus ${u.fullName}`}
                              className="p-1.5 rounded-lg hover:bg-red-500/10 text-red-600 dark:text-red-400"
                              title="Hapus Akun Pengguna"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'pending' && (
        <div className="glass-surface rounded-2xl p-6">
          {pendingUsers.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Tidak ada pendaftaran baru yang menunggu persetujuan.
            </p>
          ) : (
            <div className="space-y-3">
              {pendingUsers.map((u) => (
                <div key={u.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-white/60 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/60">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">{u.fullName}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {u.email} · HP {u.phone} · NIP {u.nip || '-'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleApprove(u)}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Check className="w-4 h-4" />
                      <span>Setujui Akun</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteUser(u.id)}
                      className="px-3.5 py-2 rounded-xl bg-red-600/10 hover:bg-red-600/20 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-1.5"
                    >
                      <X className="w-4 h-4" />
                      <span>Tolak</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'logs' && (
        <div className="glass-surface rounded-2xl p-6 space-y-4">
          {onClearLogs && activityLogs.length > 0 && (
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-slate-700/60">
              <span className="text-xs text-slate-600 dark:text-slate-300">
                Total <span className="font-mono font-bold text-slate-900 dark:text-white">{activityLogs.length}</span> catatan aktivitas
              </span>
              <button
                type="button"
                onClick={() => setConfirmClearLogs(true)}
                className="px-3.5 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Kosongkan Riwayat</span>
              </button>
            </div>
          )}
          {activityLogs.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Belum ada aktivitas sistem yang tercatat.
            </p>
          ) : (
            <div className="divide-y divide-slate-200/60 dark:divide-slate-700/50">
              {activityLogs.map((log) => (
                <div key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white">{log.action}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {log.actorName} ({log.actorRole.toUpperCase()}) · {log.module}
                    </p>
                  </div>
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    {new Date(log.createdAt).toLocaleString('id-ID')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Permissions Edit Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-surface max-w-2xl w-full rounded-3xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-blue-600" />
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Atur Hak Akses: {editingUser.fullName}
                </h3>
              </div>
              <button type="button" onClick={() => setEditingUser(null)} aria-label="Tutup dialog" className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="edit-user-role" className="block text-xs font-semibold mb-1">Peran Akun</label>
                {(() => {
                  const activeAdminCount = users.filter((u) => u.role === 'admin' && u.status === 'active').length;
                  const lockRoleDemotion = editingUser.role === 'admin' && editingUser.status === 'active' && activeAdminCount <= 1;
                  return (
                    <>
                      <select
                        id="edit-user-role"
                        value={editingUser.role}
                        disabled={lockRoleDemotion}
                        onChange={(e) => {
                          const nextRole = e.target.value as UserRole;
                          setEditingUser({
                            ...editingUser,
                            role: nextRole,
                            permissions: nextRole === 'admin' ? FULL_ADMIN_PERMISSIONS : editingUser.permissions,
                          });
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm disabled:opacity-60"
                      >
                        <option value="guru">Guru</option>
                        <option value="admin">Admin</option>
                      </select>
                      {lockRoleDemotion && (
                        <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
                          Minimal harus ada 1 akun Admin aktif.
                        </p>
                      )}
                    </>
                  );
                })()}
              </div>
              <div>
                <label htmlFor="edit-user-name" className="block text-xs font-semibold mb-1">Nama Lengkap</label>
                <input
                  id="edit-user-name"
                  value={editingUser.fullName}
                  onChange={(e) => setEditingUser({ ...editingUser, fullName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                />
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">Izin Modul</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {(
                  [
                    ['canInputAttendance', 'Input Absensi Siswa'],
                    ['canEditSavedAttendance', 'Edit Absensi Tersimpan'],
                    ['canInputGrades', 'Input & Edit Nilai Siswa'],
                    ['canManageDocs', 'Kelola Perangkat Pembelajaran'],
                    ['canViewReports', 'Lihat & Cetak Laporan'],
                    ['canExportData', 'Export & Import Excel/CSV'],
                    ['canManageStudents', 'Kelola Data Siswa'],
                    ['canManageClasses', 'Kelola Kelas & Wali Kelas'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 p-2 rounded-lg bg-white/50 dark:bg-slate-900/40 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editingUser.permissions[key])}
                      onChange={() => togglePerm(key)}
                      className="rounded text-blue-600"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>

            {editingUser.role === 'guru' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <p className="text-xs font-semibold mb-2">Batasi Kelas (Kosong = Semua)</p>
                  <div className="space-y-1.5 text-xs">
                    {classes.map((cls) => (
                      <label key={cls.id} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editingUser.permissions.allowedClassIds.includes(cls.id)}
                          onChange={() => toggleClassAccess(cls.id)}
                        />
                        <span>{cls.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-xs font-semibold mb-2">Batasi Mata Pelajaran (Kosong = Semua)</p>
                  <div className="space-y-1.5 text-xs max-h-36 overflow-y-auto">
                    {subjects.map((subj) => (
                      <label key={subj} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editingUser.permissions.allowedSubjects.includes(subj)}
                          onChange={() => toggleSubjectAccess(subj)}
                        />
                        <span>{subj}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingUser(null)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm">
                Batal
              </button>
              <button
                type="button"
                disabled={!editingUser.fullName.trim()}
                onClick={() => {
                  onUpdateUser({ ...editingUser, fullName: editingUser.fullName.trim(), updatedAt: new Date().toISOString() });
                  setEditingUser(null);
                }}
                className="px-4 py-2 rounded-xl bg-blue-600 disabled:opacity-50 text-white text-sm font-semibold"
              >
                Simpan Hak Akses
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleResetPassword} className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold">Reset Password: {resetTarget.fullName}</h3>
            <div>
              <label htmlFor="admin-reset-pass" className="block text-xs font-semibold mb-1">Password Baru (min. 6 karakter)</label>
              <input
                id="admin-reset-pass"
                type="text"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setResetTarget(null)} className="px-4 py-2 rounded-xl border text-sm">Batal</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold">Terapkan Password</button>
            </div>
          </form>
        </div>
      )}

      {/* Delete User Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-red-600 dark:text-red-400">Konfirmasi Hapus Pengguna</h3>
            <p className="text-sm text-slate-700 dark:text-slate-300">
              Apakah Anda yakin ingin menghapus akun <span className="font-semibold">{deleteTarget.fullName}</span> ({deleteTarget.email})? Tindakan ini akan menghapus akun secara permanen dari sistem.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteUser(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold"
              >
                Hapus Permanen
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Confirm Clear Other Users Modal */}
      {confirmClearUsers && onClearOtherUsers && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Kosongkan Akun Pengguna Lain?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Seluruh akun pengguna dan pendaftaran tertunda selain akun aktif Anda (<span className="font-semibold">{currentUser.fullName}</span>) akan dihapus agar Anda tetap dapat mengakses sistem.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmClearUsers(false)} className="px-4 py-2 rounded-xl border text-sm">
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClearUsers(false);
                  onClearOtherUsers();
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold"
              >
                Ya, Kosongkan Pengguna
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Clear Logs Modal */}
      {confirmClearLogs && onClearLogs && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Kosongkan Riwayat Aktivitas?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Seluruh log login dan riwayat aktivitas sistem ({activityLogs.length} catatan) akan dikosongkan.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmClearLogs(false)} className="px-4 py-2 rounded-xl border text-sm">
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClearLogs(false);
                  onClearLogs();
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold"
              >
                Ya, Kosongkan Riwayat
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
