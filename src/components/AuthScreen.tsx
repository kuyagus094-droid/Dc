import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { apiRequest } from '../lib/api';

interface AuthScreenProps {
  setupRequired: boolean;
  envManaged: boolean;
  dark: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (token: string) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  setupRequired,
  envManaged,
  dark,
  onToggleTheme,
  onAuthenticated,
}) => {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (setupRequired && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (password.length < (setupRequired ? 8 : 1)) {
      setError(setupRequired ? 'Owner password must be at least 8 characters.' : 'Enter your password.');
      return;
    }

    setLoading(true);
    try {
      const endpoint = setupRequired ? '/api/auth/setup' : '/api/auth/login';
      const data = await apiRequest<{ token: string }>(endpoint, {
        method: 'POST',
        body: { password },
      });
      onAuthenticated(data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 py-10 bg-[#F5F6F8] dark:bg-[#0D0E11] text-zinc-900 dark:text-zinc-100">
      <div className="absolute top-4 right-4 sm:top-5 sm:right-5">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Toggle color theme"
          className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-white dark:bg-[#14161A] border border-zinc-200 dark:border-white/[0.08] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
        >
          {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>

      <div className="w-full max-w-md bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.07] rounded-2xl p-6 sm:p-8 shadow-sm">
        <div className="flex items-center gap-3.5 mb-6">
          <div className="w-12 h-12 rounded-2xl overflow-hidden bg-zinc-900 shrink-0 border border-zinc-200 dark:border-white/10">
            <img
              src="/src/assets/images/sacred_bot_avatar_1796389500584.jpg"
              alt="Sacred AI Console"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight">Sacred AI Console</h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              {setupRequired ? 'Initial Owner Setup' : 'Discord & AI Control Panel'}
            </p>
          </div>
        </div>

        <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed mb-6">
          {setupRequired
            ? 'Create your owner passcode to protect bot credentials, AI provider keys, and live Discord gateway controls.'
            : envManaged
              ? 'Sign in with the owner passcode configured in your server environment.'
              : 'Sign in with your owner passcode to manage your Discord bot, welcome greeter, and AI console.'}
        </p>

        {error && (
          <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              {setupRequired ? 'Create Owner Passcode (min. 8 characters)' : 'Owner Passcode'}
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
                required
                placeholder="Enter passcode"
                className="w-full min-h-[44px] px-3.5 py-2.5 pr-11 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label="Toggle passcode visibility"
                className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {setupRequired && (
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Confirm Passcode
              </label>
              <input
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                placeholder="Repeat passcode"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-60 text-white font-medium text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {setupRequired ? <ShieldCheck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            <span>{loading ? 'Verifying...' : setupRequired ? 'Claim Owner Access' : 'Sign In'}</span>
          </button>
        </form>

        <div className="mt-6 pt-4 border-t border-zinc-100 dark:border-white/[0.06] text-xs text-zinc-500 dark:text-zinc-400 flex items-center justify-between">
          <span>AES-256-GCM Encrypted Vault</span>
          <span>SQLite Persistent State</span>
        </div>
      </div>
    </div>
  );
};
