import React, { useEffect, useState } from 'react';
import { AlertTriangle, Database, KeyRound, LogOut, Moon, RefreshCw, RotateCcw, ShieldCheck, Sun, UserCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';

interface DbSyncStatus {
  mode: 'postgresql' | 'sqlite';
  connected: boolean;
  host: string;
  lastSyncedAt: string | null;
  lastError: string | null;
  lastByteSize: number;
  pendingSync: boolean;
}

interface AccountSettingsViewProps {
  token: string;
  envManaged: boolean;
  dark: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
  onDatabaseReset?: () => void;
  onUnauthorized: () => void;
}

export const AccountSettingsView: React.FC<AccountSettingsViewProps> = ({
  token,
  envManaged,
  dark,
  onToggleTheme,
  onLogout,
  onDatabaseReset,
  onUnauthorized,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [resettingDb, setResettingDb] = useState(false);
  const [syncingDb, setSyncingDb] = useState(false);
  const [dbStatus, setDbStatus] = useState<DbSyncStatus | null>(null);
  const [confirmResetDb, setConfirmResetDb] = useState(false);
  const [includePanelsAndRewards, setIncludePanelsAndRewards] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    apiRequest<DbSyncStatus>('/api/auth/db-status', { token, onUnauthorized })
      .then((st) => setDbStatus(st))
      .catch(() => {});
  }, [token]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (newPassword.length < 8) {
      setFeedback({ type: 'error', text: 'New passcode must be at least 8 characters long.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ type: 'error', text: 'New passcodes do not match.' });
      return;
    }

    setSaving(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        token,
        body: { currentPassword, newPassword },
        onUnauthorized,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFeedback({ type: 'success', text: 'Password updated successfully.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to update passcode.' });
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeOthers = async () => {
    setRevoking(true);
    setFeedback(null);
    try {
      const data = await apiRequest<{ ok: boolean; revoked: number }>('/api/auth/revoke-sessions', {
        method: 'POST',
        token,
        onUnauthorized,
      });
      setFeedback({
        type: 'success',
        text: `Signed out ${data.revoked} other active session(s). Your current session remains active.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to revoke sessions.' });
    } finally {
      setRevoking(false);
    }
  };

  const handleResetDatabase = async () => {
    setResettingDb(true);
    setFeedback(null);
    try {
      const data = await apiRequest<{
        ok: boolean;
        cleared: {
          messages: number;
          conversations: number;
          activityLogs: number;
          moderationStrikes: number;
          moderationIncidents: number;
          userLevels: number;
          giveaways: number;
          tickets: number;
          rolePanels: number;
          levelRoleRewards: number;
        };
      }>('/api/auth/reset-db', {
        method: 'POST',
        token,
        body: { includePanelsAndRewards },
        onUnauthorized,
      });
      const c = data.cleared;
      const total =
        c.messages +
        c.conversations +
        c.activityLogs +
        c.moderationStrikes +
        c.moderationIncidents +
        c.userLevels +
        c.giveaways +
        c.tickets +
        c.rolePanels +
        c.levelRoleRewards;
      setConfirmResetDb(false);
      setIncludePanelsAndRewards(false);
      onDatabaseReset?.();
      setFeedback({
        type: 'success',
        text: `Database reset complete (${total.toLocaleString()} record${total === 1 ? '' : 's'} cleared). Bot token, AI keys, password, and moderation rules were preserved.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to reset database.' });
    } finally {
      setResettingDb(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncingDb(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ ok: boolean; status: DbSyncStatus }>('/api/auth/sync-db', {
        method: 'POST',
        token,
        onUnauthorized,
      });
      setDbStatus(res.status);
      setFeedback({ type: 'success', text: 'Database synced to PostgreSQL successfully.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to sync to PostgreSQL.' });
    } finally {
      setSyncingDb(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6 max-w-4xl">
      {/* Owner Identity Card */}
      <section className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
          <img
            src="/src/assets/images/owner_admin_avatar_1796389501191.jpg"
            alt="Owner Profile"
            referrerPolicy="no-referrer"
            className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl object-cover shrink-0 border border-zinc-200 dark:border-white/[0.08]"
          />
          <div className="min-w-0">
            <h2 className="font-display font-bold text-lg truncate">Owner Account</h2>
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              <span>Role: Administrator</span>
              <span aria-hidden="true">·</span>
              <span>{envManaged ? 'Env-Managed Passcode' : 'Vault-Managed Passcode'}</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleTheme}
            className="min-h-[44px] px-3.5 sm:px-4 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{dark ? 'Light Theme' : 'Dark Theme'}</span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="min-h-[44px] px-3.5 sm:px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </section>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
        {/* Passcode Update Form */}
        <form
          onSubmit={handleChangePassword}
          className="lg:col-span-7 bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-6 space-y-4"
        >
          <div className="flex items-center gap-2 pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
            <KeyRound className="w-4 h-4 text-[#5865F2] dark:text-[#7C88FF]" />
            <h3 className="font-display font-semibold text-base">Update Password</h3>
          </div>

          {envManaged ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
              Your account password is managed in your hosting settings. Update <code className="font-mono text-xs">ADMIN_PASSWORD</code> there whenever you want to change it.
            </p>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Current Password
                </label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  placeholder="Enter current password"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  New Password (min. 8 characters)
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  placeholder="Enter new password"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  placeholder="Repeat new password"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                />
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{saving ? 'Updating...' : 'Save New Password'}</span>
                </button>
              </div>
            </>
          )}
        </form>

        {/* Security & Sessions Card */}
        <section className="lg:col-span-5 bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
            <UserCheck className="w-4 h-4 text-[#5865F2] dark:text-[#7C88FF]" />
            <h3 className="font-display font-semibold text-base">Session &amp; Security</h3>
          </div>

          <div className="space-y-3 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            <div className="flex items-center justify-between py-1.5 border-b border-zinc-100 dark:border-white/[0.05]">
              <span>Credentials</span>
              <span className="font-medium text-zinc-900 dark:text-zinc-100">Encrypted</span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-zinc-100 dark:border-white/[0.05]">
              <span>Password Protection</span>
              <span className="font-medium text-zinc-900 dark:text-zinc-100">Enabled</span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-zinc-100 dark:border-white/[0.05]">
              <span>Session Token</span>
              <span className="font-medium text-zinc-900 dark:text-zinc-100">Active (Persistent · 30d)</span>
            </div>
          </div>

          <button
            type="button"
            disabled={revoking}
            onClick={handleRevokeOthers}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] text-sm font-medium transition-colors cursor-pointer"
          >
            {revoking ? 'Revoking...' : 'Sign Out Other Devices'}
          </button>
        </section>
      </div>

      {/* Database Maintenance / Reset */}
      <section className="bg-white dark:bg-[#14161A] border border-red-200/80 dark:border-red-900/40 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-red-500" />
            <h3 className="font-display font-semibold text-base">Database Maintenance</h3>
          </div>
          {dbStatus && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-zinc-500 dark:text-zinc-400">
                {dbStatus.mode === 'postgresql'
                  ? `PostgreSQL · ${dbStatus.connected ? 'Synced' : 'Reconnecting'}`
                  : 'Local Storage (set DATABASE_URL for PostgreSQL)'}
              </span>
              {dbStatus.mode === 'postgresql' && (
                <button
                  type="button"
                  onClick={handleSyncNow}
                  disabled={syncingDb}
                  className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-white/[0.1] hover:bg-zinc-50 dark:hover:bg-white/[0.04] inline-flex items-center gap-1 font-medium cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${syncingDb ? 'animate-spin' : ''}`} />
                  <span>{syncingDb ? 'Syncing...' : 'Sync Now'}</span>
                </button>
              )}
            </div>
          )}
        </div>

        <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
          Clear saved conversations, messages, activity logs, moderation warnings &amp; incidents, XP leaderboard,
          giveaways, support tickets, and command usage counters in one click. Your{' '}
          <strong className="font-medium text-zinc-900 dark:text-zinc-100">
            bot token, AI provider keys, owner password, active session, and moderation rules
          </strong>{' '}
          are kept safe.
        </p>

        <label className="inline-flex items-center gap-2.5 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={includePanelsAndRewards}
            onChange={(e) => setIncludePanelsAndRewards(e.target.checked)}
            disabled={resettingDb}
            className="w-4 h-4 accent-red-600"
          />
          <span>Also delete saved Button Role panels and Level Role rewards</span>
        </label>

        {confirmResetDb ? (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>This permanently deletes the selected database records and cannot be undone.</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={resettingDb}
                onClick={() => setConfirmResetDb(false)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#14161A] text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resettingDb}
                onClick={handleResetDatabase}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${resettingDb ? 'animate-spin' : ''}`} />
                <span>{resettingDb ? 'Resetting...' : 'Yes, Reset Database'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div>
            <button
              type="button"
              disabled={resettingDb}
              onClick={() => setConfirmResetDb(true)}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-red-300 dark:border-red-900/70 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Database</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
