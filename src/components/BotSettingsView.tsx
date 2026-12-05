import React, { useEffect, useState } from 'react';
import {
  Copy,
  ExternalLink,
  Play,
  RefreshCw,
  Save,
  Send,
  Shield,
  Square,
  Trash2,
  UserCheck,
  UserPlus,
  Video,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AIProviderConfig, BotStatus } from '../types';

interface BotSettingsViewProps {
  token: string;
  botStatus: BotStatus | null;
  providers: AIProviderConfig[];
  busyAction: string | null;
  onBotStatusChange: (status: BotStatus) => void;
  onBotAction: (action: 'connect' | 'disconnect' | 'restart') => void;
  onUnauthorized: () => void;
}

interface DiscordChannelOption {
  id: string;
  name: string;
  guildId: string;
  guildName: string;
}

const DEFAULT_WELCOME_MSG =
  'Welcome {user} to **{server}**! Say hi in chat and type `/help` to explore commands. You are member **#{memberCount}**!';

const DEFAULT_WELCOME_VIDEO_URL =
  'https://drive.google.com/file/d/1U3ufqSdv4Jr-uhZchWTu6aPPRMWWbBqS/view?usp=drivesdk';

export const BotSettingsView: React.FC<BotSettingsViewProps> = ({
  token,
  botStatus,
  providers,
  busyAction,
  onBotStatusChange,
  onBotAction,
  onUnauthorized,
}) => {
  const cfg = botStatus?.config;

  const [botTokenInput, setBotTokenInput] = useState('');
  const [adminUserIds, setAdminUserIds] = useState(cfg?.admin_user_ids ?? '902566344434794498');
  const [botName, setBotName] = useState(cfg?.bot_name || 'Sacred AI');
  const [prefix, setPrefix] = useState(cfg?.prefix ?? '!');
  const [allowNoPrefix, setAllowNoPrefix] = useState(cfg?.allow_no_prefix ?? true);
  const [applicationId, setApplicationId] = useState(cfg?.application_id || '');
  const [aiProvider, setAiProvider] = useState(
    cfg?.ai_provider && cfg.ai_provider !== 'gemini' ? cfg.ai_provider : providers[0]?.provider_key || 'chatgpt_mcp'
  );
  const [statusText, setStatusText] = useState(cfg?.status_text || '');
  const [autoReconnect, setAutoReconnect] = useState(cfg?.auto_reconnect ?? true);
  const [respondToMentions, setRespondToMentions] = useState(cfg?.respond_to_mentions ?? true);
  const [messageContentIntent, setMessageContentIntent] = useState(cfg?.message_content_intent ?? true);
  const [serverMembersIntent, setServerMembersIntent] = useState(cfg?.server_members_intent ?? false);

  // Welcome System State
  const [welcomeEnabled, setWelcomeEnabled] = useState(cfg?.welcome_enabled ?? false);
  const [welcomeChannelId, setWelcomeChannelId] = useState(cfg?.welcome_channel_id || '');
  const [welcomeMessage, setWelcomeMessage] = useState(cfg?.welcome_message || DEFAULT_WELCOME_MSG);
  const [welcomeDmEnabled, setWelcomeDmEnabled] = useState(cfg?.welcome_dm_enabled ?? false);
  const [welcomeVideoUrl, setWelcomeVideoUrl] = useState(cfg?.welcome_video_url ?? DEFAULT_WELCOME_VIDEO_URL);
  const [channels, setChannels] = useState<DiscordChannelOption[]>([]);
  const [testingWelcome, setTestingWelcome] = useState(false);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  useEffect(() => {
    if (!cfg) return;
    setAdminUserIds(cfg.admin_user_ids || '');
    setBotName(cfg.bot_name);
    setPrefix(cfg.prefix ?? '');
    setAllowNoPrefix(cfg.allow_no_prefix ?? true);
    setApplicationId(cfg.application_id);
    setAiProvider(
      cfg.ai_provider && cfg.ai_provider !== 'gemini' ? cfg.ai_provider : providers[0]?.provider_key || 'chatgpt_mcp'
    );
    setStatusText(cfg.status_text);
    setAutoReconnect(cfg.auto_reconnect);
    setRespondToMentions(cfg.respond_to_mentions);
    setMessageContentIntent(cfg.message_content_intent ?? true);
    setServerMembersIntent(cfg.server_members_intent ?? false);
    setWelcomeEnabled(cfg.welcome_enabled ?? false);
    setWelcomeChannelId(cfg.welcome_channel_id || '');
    setWelcomeMessage(cfg.welcome_message || DEFAULT_WELCOME_MSG);
    setWelcomeDmEnabled(cfg.welcome_dm_enabled ?? false);
    setWelcomeVideoUrl(cfg.welcome_video_url ?? '');
  }, [cfg?.updated_at]);

  useEffect(() => {
    if (botStatus?.status !== 'online') {
      setChannels([]);
      return;
    }
    apiRequest<{ channels: DiscordChannelOption[] }>('/api/bot/channels', {
      token,
      onUnauthorized,
    })
      .then((res) => setChannels(res.channels || []))
      .catch(() => setChannels([]));
  }, [botStatus?.status, botStatus?.guildCount, token]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await apiRequest<BotStatus>('/api/bot/config', {
        method: 'PUT',
        token,
        body: {
          bot_name: botName,
          prefix,
          allow_no_prefix: allowNoPrefix,
          application_id: applicationId,
          ai_provider: aiProvider,
          status_text: statusText,
          auto_reconnect: autoReconnect,
          respond_to_mentions: respondToMentions,
          message_content_intent: messageContentIntent,
          server_members_intent: serverMembersIntent,
          welcome_enabled: welcomeEnabled,
          welcome_channel_id: welcomeChannelId,
          welcome_message: welcomeMessage,
          welcome_dm_enabled: welcomeDmEnabled,
          welcome_video_url: welcomeVideoUrl,
          admin_user_ids: adminUserIds,
          token: botTokenInput.trim() || undefined,
        },
        onUnauthorized,
      });
      onBotStatusChange(updated);
      setBotTokenInput('');
      setFeedback({ type: 'success', text: 'Bot and welcome configuration encrypted and saved.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save configuration.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveWelcome = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await apiRequest<BotStatus>('/api/bot/config', {
        method: 'PUT',
        token,
        body: {
          welcome_enabled: welcomeEnabled,
          server_members_intent: serverMembersIntent,
          welcome_channel_id: welcomeChannelId,
          welcome_message: welcomeMessage,
          welcome_dm_enabled: welcomeDmEnabled,
          welcome_video_url: welcomeVideoUrl,
        },
        onUnauthorized,
      });
      onBotStatusChange(updated);
      const intentChanged =
        (cfg?.server_members_intent ?? false) !== serverMembersIntent && botStatus?.status === 'online';
      setFeedback({
        type: 'success',
        text: intentChanged
          ? 'Welcome settings saved! Click Restart Bot above to apply the Server Members Intent change.'
          : 'Welcome settings saved.',
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save welcome settings.' });
    } finally {
      setSaving(false);
    }
  };

  const handleTestWelcome = async () => {
    setTestingWelcome(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ ok: boolean; channelName: string; guildName: string }>(
        '/api/bot/welcome/test',
        {
          method: 'POST',
          token,
          body: { channel_id: welcomeChannelId },
          onUnauthorized,
        }
      );
      setFeedback({
        type: 'success',
        text: `Sent a test welcome card to #${res.channelName} in ${res.guildName}.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to send test welcome card.' });
    } finally {
      setTestingWelcome(false);
    }
  };

  const handleClearToken = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await apiRequest<BotStatus>('/api/bot/config', {
        method: 'PUT',
        token,
        body: { clear_token: true },
        onUnauthorized,
      });
      onBotStatusChange(updated);
      setFeedback({ type: 'success', text: 'Cleared stored Discord bot token from encrypted vault.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to clear token.' });
    } finally {
      setSaving(false);
    }
  };

  const handleConnectSlashOnly = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await apiRequest<BotStatus>('/api/bot/config', {
        method: 'PUT',
        token,
        body: { message_content_intent: false, server_members_intent: false },
        onUnauthorized,
      });
      onBotStatusChange(updated);
      setMessageContentIntent(false);
      setServerMembersIntent(false);
      onBotAction('connect');
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to switch mode.' });
    } finally {
      setSaving(false);
    }
  };

  const insertPlaceholder = (tag: string) => {
    setWelcomeMessage((prev) => (prev ? `${prev} ${tag}` : tag));
  };

  const cleanAppId = applicationId.replace(/[^\d]/g, '') || botStatus?.botId || '';
  const inviteUrl = cleanAppId
    ? `https://discord.com/oauth2/authorize?client_id=${cleanAppId}&permissions=1374389660676&scope=bot%20applications.commands`
    : '';

  const isOnline = botStatus?.status === 'online';
  const isBusy = Boolean(busyAction) || botStatus?.status === 'connecting' || botStatus?.status === 'reconnecting';

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Gateway Connection Status Bar */}
      <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-display font-bold text-lg">Discord Bot Connection</h2>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            <span>Status: <strong className="capitalize text-zinc-800 dark:text-zinc-200">{botStatus?.status || 'offline'}</strong></span>
            {botStatus?.botTag && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">Account: <strong className="text-zinc-800 dark:text-zinc-200">{botStatus.botTag}</strong></span>
              </>
            )}
            {botStatus?.botId && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono break-all">ID: {botStatus.botId}</span>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 min-[420px]:flex min-[420px]:flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isOnline || isBusy}
            onClick={() => onBotAction('connect')}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-45 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-4 h-4" />
            <span>Connect Bot</span>
          </button>

          <button
            type="button"
            disabled={!isOnline || isBusy}
            onClick={() => onBotAction('disconnect')}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-45 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Square className="w-4 h-4" />
            <span>Disconnect Bot</span>
          </button>

          <button
            type="button"
            disabled={isBusy || !cfg?.has_token}
            onClick={() => onBotAction('restart')}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] disabled:opacity-45 text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${busyAction === 'restart' ? 'animate-spin' : ''}`} />
            <span>Restart Bot</span>
          </button>
        </div>
      </div>

      {botStatus?.lastError && (
        <div className="px-4 py-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300 space-y-2.5">
          <div className="break-words">
            <strong>Connection error:</strong> {botStatus.lastError}
          </div>
          {botStatus.lastError.toLowerCase().includes('disallowed intents') && (
            <div className="pt-2 border-t border-red-200/70 dark:border-red-900/70 space-y-2 text-zinc-700 dark:text-zinc-200">
              <p>
                Discord rejected the connection because a privileged intent (<strong>Message Content Intent</strong> or{' '}
                <strong>Server Members Intent</strong>) is currently turned off in your Discord Developer Portal. You have two options:
              </p>
              <ol className="list-decimal list-inside space-y-1">
                <li>
                  Open{' '}
                  <a
                    href="https://discord.com/developers/applications"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#5865F2] dark:text-[#7C88FF] underline font-medium"
                  >
                    Discord Developer Portal
                  </a>{' '}
                  → select your app → <strong>Bot</strong> → scroll to <strong>Privileged Gateway Intents</strong> → enable{' '}
                  <strong>Message Content Intent</strong> (and <strong>Server Members Intent</strong> for auto-welcome) →{' '}
                  <strong>Save Changes</strong>, then click <strong>Connect Bot</strong>.
                </li>
                <li>
                  Or connect immediately using Slash Commands (<code>/gpt</code>, <code>/sacred</code>, <code>/welcome</code>,{' '}
                  <code>/poll</code>, <code>/userinfo</code>, <code>/clear</code>, <code>/help</code>) without privileged intents:
                </li>
              </ol>
              <div>
                <button
                  type="button"
                  disabled={saving || isBusy}
                  onClick={handleConnectSlashOnly}
                  className="min-h-[44px] w-full sm:w-auto px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-50 text-white text-xs font-medium transition-colors cursor-pointer"
                >
                  Connect in Slash-Command Mode
                </button>
              </div>
            </div>
          )}
        </div>
      )}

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

      {/* Bot Credentials & Preferences Form */}
      <form
        onSubmit={handleSave}
        className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-6 space-y-5 sm:space-y-6"
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
          <div className="lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 inline-flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-[#5865F2] dark:text-[#7C88FF]" />
                <span>Discord Bot Token</span>
              </label>
              <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                {cfg?.has_token
                  ? `Encrypted (${cfg.token_source === 'env' ? 'env' : 'vault'} · ${cfg.token_hint})`
                  : 'No token stored'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="password"
                value={botTokenInput}
                onChange={(e) => setBotTokenInput(e.target.value)}
                autoComplete="off"
                placeholder={
                  cfg?.has_token
                    ? 'Leave blank to keep stored token, or paste new token'
                    : 'Paste your Discord Bot Token'
                }
                className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
              />
              {cfg?.token_source === 'vault' && (
                <button
                  type="button"
                  onClick={handleClearToken}
                  disabled={saving}
                  aria-label="Remove stored token"
                  title="Remove stored token"
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-red-50 dark:hover:bg-red-950/50 text-zinc-500 hover:text-red-600 transition-colors shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1.5">
              Tokens are encrypted with AES-256-GCM in SQLite and never returned to browser code.
            </p>
          </div>

          <div className="lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 inline-flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-[#5865F2] dark:text-[#7C88FF]" />
                <span>Admin Discord User ID(s)</span>
              </label>
              <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                {adminUserIds.trim()
                  ? `${adminUserIds.split(/[\s,]+/).filter(Boolean).length} admin ID(s)`
                  : 'No admin ID set'}
              </span>
            </div>
            <input
              type="text"
              value={adminUserIds}
              onChange={(e) => setAdminUserIds(e.target.value)}
              placeholder="e.g. 902566344434794498 (separate multiple IDs with commas)"
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
            />
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1.5">
              Discord accounts matching these User IDs gain admin access to commands where <strong className="font-medium">Admin Only</strong> is set to <code className="font-mono">true</code>.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Bot Name
            </label>
            <input
              type="text"
              value={botName}
              onChange={(e) => setBotName(e.target.value)}
              required
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Bot Prefix <span className="text-zinc-400 font-normal">(Optional)</span>
            </label>
            <input
              type="text"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              maxLength={8}
              placeholder="Optional (e.g. ! — leave blank for no prefix)"
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Discord Application ID
            </label>
            <input
              type="text"
              value={applicationId}
              onChange={(e) => setApplicationId(e.target.value)}
              placeholder="e.g. 1234567890123456789"
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Default AI Provider
            </label>
            <select
              value={aiProvider}
              onChange={(e) => setAiProvider(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
            >
              {providers
                .filter((p) => p.provider_key !== 'gemini')
                .map((p) => (
                  <option key={p.provider_key} value={p.provider_key}>
                    {p.display_name} ({p.model_name})
                  </option>
                ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Discord Presence Activity Text
            </label>
            <input
              type="text"
              value={statusText}
              onChange={(e) => setStatusText(e.target.value)}
              placeholder="AI Assistant Ready"
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
            />
          </div>

          <div className="lg:col-span-2 flex flex-col sm:flex-row sm:flex-wrap gap-2 sm:gap-x-6 sm:gap-y-2 pt-1">
            <label className="min-h-[44px] sm:min-h-0 py-1 inline-flex items-center gap-3 cursor-pointer select-none text-sm">
              <input
                type="checkbox"
                checked={autoReconnect}
                onChange={(e) => setAutoReconnect(e.target.checked)}
                className="w-4 h-4 accent-[#5865F2] shrink-0"
              />
              <span>Auto-reconnect on gateway disconnect</span>
            </label>

            <label className="min-h-[44px] sm:min-h-0 py-1 inline-flex items-center gap-3 cursor-pointer select-none text-sm">
              <input
                type="checkbox"
                checked={respondToMentions}
                onChange={(e) => setRespondToMentions(e.target.checked)}
                className="w-4 h-4 accent-[#5865F2] shrink-0"
              />
              <span>Respond to @bot mentions in Discord channels</span>
            </label>

            <label className="min-h-[44px] sm:min-h-0 py-1 inline-flex items-center gap-3 cursor-pointer select-none text-sm">
              <input
                type="checkbox"
                checked={allowNoPrefix}
                onChange={(e) => setAllowNoPrefix(e.target.checked)}
                className="w-4 h-4 accent-[#5865F2] shrink-0"
              />
              <span>Allow commands without prefix (No-Prefix Mode — e.g. type <code className="font-mono text-xs">help</code> or <code className="font-mono text-xs">sacred</code> directly)</span>
            </label>

            <label className="min-h-[44px] sm:min-h-0 py-1 inline-flex items-center gap-3 cursor-pointer select-none text-sm">
              <input
                type="checkbox"
                checked={messageContentIntent}
                onChange={(e) => setMessageContentIntent(e.target.checked)}
                className="w-4 h-4 accent-[#5865F2] shrink-0"
              />
              <span>Enable Message Content Intent (required for chat &amp; no-prefix commands)</span>
            </label>
          </div>
        </div>

        <div className="flex items-center justify-end pt-4 border-t border-zinc-100 dark:border-white/[0.06]">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save Configuration'}</span>
          </button>
        </div>
      </form>

      {/* Welcome & Member Greeting Card */}
      <form
        onSubmit={handleSaveWelcome}
        className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-zinc-100 dark:border-white/[0.06]">
          <div className="min-w-0">
            <h3 className="font-display font-bold text-base sm:text-lg inline-flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#5865F2] dark:text-[#7C88FF]" />
              <span>Welcome &amp; Member Greeting</span>
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Automatically greet new members joining your server, or use <code className="font-mono">/welcome</code> anytime.
            </p>
          </div>

          <label className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-2.5 cursor-pointer select-none shrink-0">
            <input
              type="checkbox"
              checked={welcomeEnabled}
              onChange={(e) => {
                const next = e.target.checked;
                setWelcomeEnabled(next);
                if (next) setServerMembersIntent(true);
              }}
              className="w-4 h-4 accent-[#5865F2] shrink-0"
            />
            <span className="text-sm font-medium">Auto-Welcome New Members</span>
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Welcome Channel {channels.length > 0 ? '(Connected Servers)' : '(Optional Channel ID)'}
            </label>
            {channels.length > 0 ? (
              <select
                value={welcomeChannelId}
                onChange={(e) => setWelcomeChannelId(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
              >
                <option value="">Auto-detect (#welcome / #general / System Channel)</option>
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    #{ch.name} — {ch.guildName}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={welcomeChannelId}
                onChange={(e) => setWelcomeChannelId(e.target.value)}
                placeholder="Auto-detect, or paste Discord Channel ID"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
              />
            )}
          </div>

          <div className="flex flex-col justify-end gap-2">
            <label className="min-h-[44px] sm:min-h-0 py-1 inline-flex items-center gap-3 cursor-pointer select-none text-sm">
              <input
                type="checkbox"
                checked={serverMembersIntent}
                onChange={(e) => setServerMembersIntent(e.target.checked)}
                className="w-4 h-4 accent-[#5865F2] shrink-0"
              />
              <span>Enable Server Members Intent (required for auto-join detection)</span>
            </label>

            <label className="min-h-[44px] sm:min-h-0 py-1 inline-flex items-center gap-3 cursor-pointer select-none text-sm">
              <input
                type="checkbox"
                checked={welcomeDmEnabled}
                onChange={(e) => setWelcomeDmEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#5865F2] shrink-0"
              />
              <span>Also send a friendly Welcome DM to joining members</span>
            </label>
          </div>

          <div className="lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Welcome Message Template
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {['{user}', '{username}', '{server}', '{memberCount}'].map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => insertPlaceholder(tag)}
                    className="px-2 py-1 rounded-lg bg-zinc-100 dark:bg-white/[0.06] hover:bg-[#5865F2]/15 text-[11px] font-mono text-[#5865F2] dark:text-[#7C88FF] transition-colors cursor-pointer"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              rows={3}
              value={welcomeMessage}
              onChange={(e) => setWelcomeMessage(e.target.value)}
              placeholder={DEFAULT_WELCOME_MSG}
              className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
            />
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1.5">
              Tip: Enable <strong>Server Members Intent</strong> under <strong>Bot → Privileged Gateway Intents</strong> in the Discord Developer Portal for automatic join triggers.
            </p>
          </div>

          <div className="lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 inline-flex items-center gap-1.5">
                <Video className="w-3.5 h-3.5 text-[#5865F2] dark:text-[#7C88FF]" />
                <span>Welcome Video URL (Google Drive or Direct MP4)</span>
              </label>
              <button
                type="button"
                onClick={() => setWelcomeVideoUrl(DEFAULT_WELCOME_VIDEO_URL)}
                className="text-[11px] text-[#5865F2] dark:text-[#7C88FF] hover:underline cursor-pointer"
              >
                Use Default Video
              </button>
            </div>
            <input
              type="url"
              value={welcomeVideoUrl}
              onChange={(e) => setWelcomeVideoUrl(e.target.value)}
              placeholder="https://drive.google.com/file/d/... or direct .mp4 URL (leave blank to send card only)"
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
            />
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1.5">
              Downloads and caches the actual MP4 file so Discord sends the video directly inside every welcome message (under 24 MB).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 min-[420px]:flex min-[420px]:flex-wrap items-center justify-end gap-2.5 pt-4 border-t border-zinc-100 dark:border-white/[0.06]">
          <button
            type="button"
            disabled={!isOnline || testingWelcome || saving}
            onClick={handleTestWelcome}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] disabled:opacity-45 text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-4 h-4 text-[#5865F2] dark:text-[#7C88FF]" />
            <span>{testingWelcome ? 'Sending...' : 'Send Test Welcome'}</span>
          </button>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save Welcome Settings'}</span>
          </button>
        </div>
      </form>

      {/* OAuth2 Invite Generator */}
      {inviteUrl && (
        <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="min-w-0">
            <h3 className="font-display font-semibold text-sm">Server OAuth2 Invite Link</h3>
            <p className="font-mono text-xs text-zinc-500 dark:text-zinc-400 break-all sm:truncate mt-1">{inviteUrl}</p>
          </div>
          <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(inviteUrl).then(() => {
                  setCopiedInvite(true);
                  setTimeout(() => setCopiedInvite(false), 1600);
                });
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedInvite ? 'Copied' : 'Copy Link'}</span>
            </button>
            <a
              href={inviteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium inline-flex items-center justify-center gap-1.5"
            >
              <span>Invite Bot</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
};
