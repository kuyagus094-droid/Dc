import React, { useState } from 'react';
import { KeyRound, LogOut, Moon, ShieldCheck, Sun, UserCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';

interface AccountSettingsViewProps {
  token: string;
  envManaged: boolean;
  dark: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
  onUnauthorized: () => void;
}

export const AccountSettingsView: React.FC<AccountSettingsViewProps> = ({
  token,
  envManaged,
  dark,
  onToggleTheme,
  onLogout,
  onUnauthorized,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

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
      setFeedback({ type: 'success', text: 'Owner passcode updated successfully.' });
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
            <h3 className="font-display font-semibold text-base">Update Owner Passcode</h3>
          </div>

          {envManaged ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
              Your owner passcode is currently controlled by the <code className="font-mono text-xs">ADMIN_PASSWORD</code> environment secret. Update it in your hosting environment or Secrets panel.
            </p>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Current Passcode
                </label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  placeholder="Enter current passcode"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  New Passcode (min. 8 characters)
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  placeholder="Enter new passcode"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Confirm New Passcode
                </label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  placeholder="Repeat new passcode"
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
                  <span>{saving ? 'Updating...' : 'Save New Passcode'}</span>
                </button>
              </div>
            </>
          )}
        </form>

        {/* Security & Sessions Card */}
        <section className="lg:col-span-5 bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
            <UserCheck className="w-4 h-4 text-[#5865F2] dark:text-[#7C88FF]" />
            <h3 className="font-display font-semibold text-base">Session & Vault Security</h3>
          </div>

          <div className="space-y-3 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            <div className="flex items-center justify-between py-1.5 border-b border-zinc-100 dark:border-white/[0.05]">
              <span>Credential Encryption</span>
              <span className="font-mono text-zinc-900 dark:text-zinc-100">AES-256-GCM</span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-zinc-100 dark:border-white/[0.05]">
              <span>Passcode Hashing</span>
              <span className="font-mono text-zinc-900 dark:text-zinc-100">scrypt (64-byte)</span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-zinc-100 dark:border-white/[0.05]">
              <span>Browser Token Storage</span>
              <span className="font-mono text-zinc-900 dark:text-zinc-100">In-Memory Only</span>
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
    </div>
  );
};
