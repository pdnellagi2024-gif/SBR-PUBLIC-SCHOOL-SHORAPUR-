import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Copy,
  Edit3,
  KeyRound,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { UserRole } from '../../types/school';

interface AccountRow {
  id: number;
  role: UserRole;
  code: string;
  full_name: string;
  subtitle: string;
  mobile: string;
  guardian_phone?: string;
  email: string;
  status: string;
  must_change_password?: boolean;
}

interface RecoveryRow {
  id: number;
  role: UserRole;
  user_id: number;
  user_code: string;
  user_name: string;
  contact_type: string;
  contact_value: string;
  status: string;
  attempts: number;
  max_attempts: number;
  expires_at: string;
  used: number;
  created_at: string;
}

interface AuditLogRow {
  id: number;
  admin_code: string;
  admin_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  summary: string;
  created_at: string;
}

export function AccountPasswordModule() {
  const [tab, setTab] = useState<'accounts' | 'recovery' | 'audit'>('accounts');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [search, setSearch] = useState('');
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [requests, setRequests] = useState<RecoveryRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Issued OTP banner
  const [issuedOtp, setIssuedOtp] = useState<{
    otpCode: string;
    userCode: string;
    userName: string;
    expiresAt: string;
  } | null>(null);

  // Edit Contact Modal
  const [editingAccount, setEditingAccount] = useState<AccountRow | null>(null);
  const [editMobile, setEditMobile] = useState('');
  const [editGuardianPhone, setEditGuardianPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editStatus, setEditStatus] = useState('Active');
  const [savingContact, setSavingContact] = useState(false);

  // Reset Password Modal
  const [resetTarget, setResetTarget] = useState<AccountRow | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (roleFilter !== 'all') params.set('role', roleFilter);
      if (search.trim()) params.set('search', search.trim());
      const [accRes, recRes, audRes] = await Promise.all([
        apiRequest<{ accounts: AccountRow[] }>(`/api/admin/accounts?${params.toString()}`),
        apiRequest<{ requests: RecoveryRow[] }>('/api/admin/accounts/recovery-requests'),
        apiRequest<{ logs: AuditLogRow[] }>('/api/admin/audit-logs'),
      ]);
      setAccounts(accRes.accounts || []);
      setRequests(recRes.requests || []);
      setAuditLogs(audRes.logs || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load account management data.');
    } finally {
      setLoading(false);
    }
  }, [roleFilter, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openContactEditor = (acc: AccountRow) => {
    setEditingAccount(acc);
    setEditMobile(acc.mobile || '');
    setEditGuardianPhone(acc.guardian_phone || '');
    setEditEmail(acc.email || '');
    setEditStatus(acc.status || 'Active');
    setError(null);
    setSuccess(null);
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccount) return;
    setSavingContact(true);
    setError(null);
    try {
      await apiRequest('/api/admin/accounts/contact', {
        method: 'PUT',
        body: {
          role: editingAccount.role,
          user_id: editingAccount.id,
          mobile: editMobile.trim(),
          guardian_phone: editGuardianPhone.trim(),
          email: editEmail.trim(),
          status: editStatus,
        },
      });
      setSuccess(`Updated contact and account status for ${editingAccount.full_name}.`);
      setEditingAccount(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update contact details.');
    } finally {
      setSavingContact(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setError(null);
    const minLen = resetTarget.role === 'admin' ? 8 : 6;
    if (newPassword.length < minLen) {
      setError(`Password must be at least ${minLen} characters.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/accounts/reset-password', {
        method: 'POST',
        body: {
          role: resetTarget.role,
          user_id: resetTarget.id,
          newPassword,
        },
      });
      setSuccess(
        res.message || `Password reset securely for ${resetTarget.full_name} (${resetTarget.code}).`
      );
      setResetTarget(null);
      setNewPassword('');
      setConfirmPassword('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleResetTeacherPermanentFormat = async () => {
    if (!resetTarget || resetTarget.role !== 'teacher') return;
    setError(null);
    setSavingPassword(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/accounts/reset-password', {
        method: 'POST',
        body: {
          role: 'teacher',
          user_id: resetTarget.id,
        },
      });
      setSuccess(
        res.message ||
          `Permanent password format synced for ${resetTarget.full_name} (${resetTarget.code}).`
      );
      setResetTarget(null);
      setNewPassword('');
      setConfirmPassword('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sync teacher password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleApproveRecovery = async (reqId: number) => {
    setError(null);
    setSuccess(null);
    try {
      const res = await apiRequest<{
        otpCode: string;
        expiresAt: string;
        userCode: string;
        userName: string;
      }>(`/api/admin/accounts/approve-recovery/${reqId}`, { method: 'POST' });
      setIssuedOtp(res);
      setSuccess(`Generated one-time 6-digit recovery code for ${res.userName} (${res.userCode}).`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate recovery code.');
    }
  };

  const pendingRecoveryCount = requests.filter(
    (r) => r.status === 'Pending Admin Approval' && r.used === 0
  ).length;

  return (
    <div className="space-y-5">
      {/* Header & Tabs */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                Account & Password Management
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Update registered mobile numbers and emails, reset passwords securely, approve
                Forgot Password recovery codes, and inspect admin audit logs.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 self-start cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('accounts')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs sm:text-sm font-semibold cursor-pointer ${
              tab === 'accounts'
                ? 'bg-white text-blue-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Accounts ({accounts.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('recovery')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs sm:text-sm font-semibold cursor-pointer ${
              tab === 'recovery'
                ? 'bg-white text-blue-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Recovery Requests</span>
            {pendingRecoveryCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-600 text-white text-[10px] font-bold">
                {pendingRecoveryCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs sm:text-sm font-semibold cursor-pointer ${
              tab === 'audit'
                ? 'bg-white text-blue-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            <span>Audit Logs ({auditLogs.length})</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
          {error}
        </div>
      )}
      {success && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <span>{success}</span>
        </div>
      )}

      {issuedOtp && (
        <div className="p-4 sm:p-5 rounded-xl bg-blue-950 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-amber-300">
              One-Time Recovery Code (Valid 15 Minutes)
            </p>
            <p className="mt-1 text-sm text-blue-100">
              Share securely with <span className="font-bold text-white">{issuedOtp.userName}</span>{' '}
              ({issuedOtp.userCode}) after verifying their identity:
            </p>
            <p className="mt-2 text-2xl sm:text-3xl font-mono font-extrabold tracking-[0.25em] text-amber-300">
              {issuedOtp.otpCode}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigator.clipboard?.writeText(issuedOtp.otpCode)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy Code</span>
            </button>
            <button
              type="button"
              onClick={() => setIssuedOtp(null)}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: ACCOUNTS DIRECTORY */}
      {tab === 'accounts' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, login ID, mobile, or email..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="all">All Roles</option>
              <option value="student">Students</option>
              <option value="teacher">Teachers</option>
              <option value="admin">Administrators</option>
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {loading ? (
              <div className="p-8 text-center text-sm text-slate-500">Loading accounts...</div>
            ) : accounts.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No matching accounts found.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {accounts.slice(0, 120).map((acc) => (
                  <div
                    key={`${acc.role}-${acc.id}`}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">{acc.full_name}</span>
                        <span className="text-xs font-mono text-slate-500">{acc.code}</span>
                        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 text-[11px] font-semibold capitalize">
                          {acc.role}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                            acc.status === 'Active'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {acc.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        {acc.subtitle}
                        {acc.mobile && ` · Mobile: ${acc.mobile}`}
                        {acc.guardian_phone && ` · Parent: ${acc.guardian_phone}`}
                        {acc.email && ` · Email: ${acc.email}`}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openContactEditor(acc)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit Contact</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setResetTarget(acc);
                          setNewPassword('');
                          setConfirmPassword('');
                          setError(null);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-blue-950 text-white text-xs font-semibold cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                        <span>Reset Password</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: RECOVERY REQUESTS */}
      {tab === 'recovery' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {requests.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No Forgot Password recovery requests have been submitted yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {requests.map((r) => (
                <div
                  key={r.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{r.user_name}</span>
                      <span className="text-xs font-mono text-slate-500">{r.user_code}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold capitalize">
                        {r.role}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          r.status === 'Completed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : r.status === 'Approved'
                            ? 'bg-blue-50 text-blue-700'
                            : r.status === 'Pending Admin Approval'
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {r.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Contact ({r.contact_type}): {r.contact_value} · Requested:{' '}
                      {r.created_at.slice(0, 16)} · Attempts: {r.attempts}/{r.max_attempts}
                    </p>
                  </div>

                  {r.status !== 'Completed' && (
                    <button
                      type="button"
                      onClick={() => handleApproveRecovery(r.id)}
                      className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold shrink-0 cursor-pointer"
                    >
                      {r.status === 'Approved'
                        ? 'Re-Issue 6-Digit Code'
                        : 'Approve & Generate 6-Digit Code'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: AUDIT LOGS */}
      {tab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {auditLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No administrative audit entries recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {auditLogs.map((log) => (
                <div key={log.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 font-mono text-[11px] font-semibold">
                        {log.action}
                      </span>
                      <span className="text-xs text-slate-500">
                        by <span className="font-semibold text-slate-700">{log.admin_name}</span> (
                        {log.admin_code})
                      </span>
                    </div>
                    <p className="text-sm text-slate-800 mt-1">{log.summary}</p>
                  </div>
                  <span className="text-xs font-mono text-slate-400 shrink-0">
                    {log.created_at.slice(0, 16)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Edit Contact Modal */}
      {editingAccount && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveContact}
            className="w-full max-w-md bg-white rounded-xl border border-slate-200 p-5 space-y-4 shadow-lg"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Edit Account Contact</h3>
                <p className="text-xs text-slate-500">
                  {editingAccount.full_name} ({editingAccount.code})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingAccount(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {editingAccount.role === 'student' ? 'Student Mobile Number' : 'Mobile Number'}
              </label>
              <input
                type="tel"
                value={editMobile}
                onChange={(e) => setEditMobile(e.target.value)}
                placeholder="10-digit mobile number"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            {editingAccount.role === 'student' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Parent / Guardian Mobile Number
                </label>
                <input
                  type="tel"
                  value={editGuardianPhone}
                  onChange={(e) => setEditGuardianPhone(e.target.value)}
                  placeholder="10-digit parent mobile number"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Email Address
              </label>
              <input
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                placeholder="email@example.com"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            {editingAccount.role !== 'admin' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Account Status
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
            )}

            <div className="flex gap-2.5 pt-1">
              <button
                type="submit"
                disabled={savingContact}
                className="flex-1 py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
              >
                {savingContact ? 'Saving...' : 'Save Contact Details'}
              </button>
              <button
                type="button"
                onClick={() => setEditingAccount(null)}
                className="py-2.5 px-4 rounded-lg bg-slate-100 text-slate-700 text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleResetPassword}
            className="w-full max-w-md bg-white rounded-xl border border-slate-200 p-5 space-y-4 shadow-lg"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Set New Password</h3>
                <p className="text-xs text-slate-500">
                  {resetTarget.full_name} ({resetTarget.code})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded-lg">
              For security, existing passwords are encrypted and never displayed.
              {resetTarget.role === 'teacher'
                ? ' Teacher accounts permanently use the official school format (first 4 letters of name in CAPITAL letters + @2026) and do not require password changes on login.'
                : ' Setting a new password will immediately sign out any previous sessions for this account.'}
            </p>

            {resetTarget.role === 'teacher' ? (
              <div className="space-y-3">
                <div className="p-3.5 rounded-lg bg-blue-50 border border-blue-200 space-y-1.5">
                  <p className="text-xs font-semibold text-blue-950">
                    Permanent Teacher Password Format
                  </p>
                  <p className="text-[11px] text-blue-900 leading-relaxed">
                    Re-syncs this teacher account to the permanent school format (First 4 letters of
                    name in CAPITAL letters + <span className="font-mono font-semibold">@2026</span>
                    ). The teacher can log in directly with no password change prompt.
                  </p>
                </div>
                <div className="flex gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={savingPassword}
                    onClick={() => void handleResetTeacherPermanentFormat()}
                    className="flex-1 py-2.5 px-4 rounded-lg bg-slate-900 hover:bg-blue-950 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                  >
                    {savingPassword ? 'Syncing...' : 'Sync Permanent Password'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setResetTarget(null)}
                    className="py-2.5 px-4 rounded-lg bg-slate-100 text-slate-700 text-sm font-medium cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    New Password (min {resetTarget.role === 'admin' ? 8 : 6} chars)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={resetTarget.role === 'admin' ? 8 : 6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Confirm New Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={resetTarget.role === 'admin' ? 8 : 6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>

                <div className="flex gap-2.5 pt-1">
                  <button
                    type="submit"
                    disabled={savingPassword}
                    className="flex-1 py-2.5 px-4 rounded-lg bg-slate-900 hover:bg-blue-950 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                  >
                    {savingPassword ? 'Updating...' : 'Reset Password'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setResetTarget(null)}
                    className="py-2.5 px-4 rounded-lg bg-slate-100 text-slate-700 text-sm font-medium cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
