import React from 'react';
import {
  Activity,
  ArrowRight,
  Bot,
  Cpu,
  Megaphone,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
  UserPlus,
  Users,
  Vote,
  Zap,
} from 'lucide-react';
import type { ActivityLog, BotStatus, CommandSummary, NavSection } from '../types';

interface DashboardViewProps {
  botStatus: BotStatus | null;
  commands: CommandSummary[];
  logs: ActivityLog[];
  busyAction: string | null;
  onBotAction: (action: 'connect' | 'disconnect' | 'restart') => void;
  onNavigate: (section: NavSection) => void;
}

function formatUptime(ms: number): string {
  if (!ms || ms <= 0) return '0s';
  const totalSec = Math.floor(ms / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const parts: string[] = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0 || d > 0) parts.push(`${h}h`);
  if (m > 0 || h > 0 || d > 0) parts.push(`${m}m`);
  parts.push(`${s}s`);
  return parts.join(' ');
}

function formatShortTime(sqliteOrIso: string): string {
  if (!sqliteOrIso) return '';
  return sqliteOrIso.length >= 19 ? sqliteOrIso.slice(11, 19) : sqliteOrIso;
}

function getModuleIcon(name: string) {
  switch (name) {
    case 'gpt':
    case 'sacred':
      return Sparkles;
    case 'welcome':
      return UserPlus;
    case 'poll':
      return Vote;
    case 'announce':
      return Megaphone;
    case 'userinfo':
      return Cpu;
    case 'rules':
    case 'warnings':
      return ShieldAlert;
    default:
      return Terminal;
  }
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  botStatus,
  commands,
  logs,
  busyAction,
  onBotAction,
  onNavigate,
}) => {
  const status = botStatus?.status || 'offline';
  const isOnline = status === 'online';
  const isBusy = Boolean(busyAction) || status === 'connecting' || status === 'reconnecting';

  const totalCommandRuns = commands.reduce((sum, cmd) => sum + (cmd.usage_count || 0), 0);
  const activeCount = botStatus?.activeCommandCount ?? commands.filter((c) => c.enabled).length;
  const totalCount = botStatus?.commandCount ?? commands.length;

  const aiLabel =
    botStatus?.config.ai_provider === 'sacred_hasdata'
      ? 'Sacred AI'
      : botStatus?.config.ai_provider === 'chatgpt_mcp' ||
          botStatus?.config.ai_provider === 'gemini' ||
          !botStatus?.config.ai_provider
        ? 'GPT'
        : botStatus.config.ai_provider;

  const topCommands = [...commands].sort((a, b) => b.usage_count - a.usage_count).slice(0, 6);
  const moduleItems = commands.filter((c) => c.name !== 'help').slice(0, 9);

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Unboxed Server Overview Hero Row (matching reference screenshot) */}
      <section className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
          <div className="w-12 h-12 rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-200 dark:border-white/[0.08] shrink-0">
            <img
              src={botStatus?.botAvatarUrl || '/src/assets/images/sacred_bot_avatar_1796389500584.jpg'}
              alt={botStatus?.config.bot_name || 'Sacred AI Bot'}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight truncate">
              {botStatus?.botTag || botStatus?.config.bot_name || 'Sacred AI'}
            </h2>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              <span>Server Overview</span>
              {botStatus?.botId && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{botStatus.botId}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                Prefix{' '}
                <code className="font-mono text-zinc-700 dark:text-zinc-200">
                  {botStatus?.config.prefix
                    ? botStatus.config.allow_no_prefix
                      ? `${botStatus.config.prefix} (Optional)`
                      : botStatus.config.prefix
                    : 'No prefix'}
                </code>
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 min-[420px]:flex min-[420px]:flex-wrap items-center gap-2.5">
          {!isOnline ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onBotAction('connect')}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-50 text-white text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{busyAction === 'connect' || status === 'connecting' ? 'Connecting...' : 'Connect Bot'}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onBotAction('disconnect')}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
              <span>{busyAction === 'disconnect' ? 'Stopping...' : 'Disconnect'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={isBusy || !botStatus?.config.has_token}
            onClick={() => onBotAction('restart')}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#14161A] border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] disabled:opacity-50 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'restart' ? 'animate-spin' : ''}`} />
            <span>Restart</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('messenger')}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#14161A] border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5 text-[#5865F2] dark:text-[#7C88FF]" />
            <span>Messenger</span>
          </button>
        </div>
      </section>

      {botStatus?.lastError && (
        <div className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300 space-y-1.5">
          <div>Gateway error: {botStatus.lastError}</div>
          {botStatus.lastError.toLowerCase().includes('disallowed intents') && (
            <div className="text-zinc-700 dark:text-zinc-300">
              Enable privileged intents in the Discord Developer Portal or switch to Slash-Command Mode inside{' '}
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="text-[#5865F2] dark:text-[#7C88FF] font-medium hover:underline cursor-pointer"
              >
                Bot Settings
              </button>
              .
            </div>
          )}
        </div>
      )}

      {/* 4-Column Stat Cards (matching reference top KPI row) */}
      <section className="grid grid-cols-1 min-[420px]:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="w-8 h-8 rounded-lg bg-[#5865F2]/12 text-[#5865F2] dark:text-[#7C88FF] flex items-center justify-center">
              <Users className="w-4 h-4" />
            </span>
            <span className="font-mono tabular-nums text-[11px] text-zinc-500 dark:text-zinc-400">
              {botStatus?.guildCount ?? 0} server{(botStatus?.guildCount ?? 0) === 1 ? '' : 's'}
            </span>
          </div>
          <p className="font-display font-bold tabular-nums fluid-kpi text-zinc-950 dark:text-white">
            {botStatus?.userCount ?? 0}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">Members Reached</p>
        </div>

        <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="w-8 h-8 rounded-lg bg-violet-500/12 text-violet-500 dark:text-violet-400 flex items-center justify-center">
              <Cpu className="w-4 h-4" />
            </span>
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
              /commands
            </span>
          </div>
          <p className="font-display font-bold tabular-nums fluid-kpi text-zinc-950 dark:text-white">
            {activeCount}
            <span className="text-base font-normal text-zinc-400 dark:text-zinc-500">/{totalCount}</span>
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">Active Modules</p>
        </div>

        <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="w-8 h-8 rounded-lg bg-amber-500/12 text-amber-500 dark:text-amber-400 flex items-center justify-center">
              <Terminal className="w-4 h-4" />
            </span>
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">All time</span>
          </div>
          <p className="font-display font-bold tabular-nums fluid-kpi text-zinc-950 dark:text-white">
            {totalCommandRuns}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">Commands Used</p>
        </div>

        <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="w-8 h-8 rounded-lg bg-emerald-500/12 text-emerald-500 dark:text-emerald-400 flex items-center justify-center">
              <Zap className="w-4 h-4" />
            </span>
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 capitalize">{status}</span>
          </div>
          <p className="font-display font-bold tabular-nums fluid-kpi text-zinc-950 dark:text-white">
            {isOnline && botStatus && botStatus.ping >= 0 ? `${botStatus.ping} ms` : '—'}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">Gateway Latency</p>
        </div>
      </section>

      {/* Middle Bento Row: Module Health (7 cols) + Recent Activity (5 cols) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        {/* Module Health Grid */}
        <div className="lg:col-span-7 bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5 flex flex-col min-w-0">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="font-display font-semibold text-sm sm:text-base">Module Health</h3>
            <button
              type="button"
              onClick={() => onNavigate('commands')}
              className="text-xs font-medium text-[#5865F2] dark:text-[#7C88FF] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Manage</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {moduleItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
              No command modules found.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 flex-1 content-start">
              {moduleItems.map((cmd) => {
                const Icon = getModuleIcon(cmd.name);
                return (
                  <button
                    key={cmd.name}
                    type="button"
                    onClick={() =>
                      onNavigate(
                        cmd.name === 'welcome'
                          ? 'settings'
                          : cmd.name === 'rules' || cmd.name === 'warnings'
                            ? 'moderation'
                            : 'commands'
                      )
                    }
                    className="min-h-[46px] px-3 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#191B20] hover:bg-zinc-100 dark:hover:bg-[#1F2229] border border-zinc-200/60 dark:border-white/[0.04] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className="w-7 h-7 rounded-lg bg-[#5865F2]/12 text-[#5865F2] dark:text-[#7C88FF] flex items-center justify-center shrink-0">
                        <Icon className="w-3.5 h-3.5" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-medium text-zinc-900 dark:text-zinc-100 capitalize truncate">
                          {cmd.name}
                        </span>
                        <span className="block text-[11px] text-zinc-500 dark:text-zinc-500 font-mono tabular-nums">
                          {cmd.usage_count} runs
                        </span>
                      </span>
                    </span>
                    <span
                      title={cmd.enabled ? 'Enabled' : 'Disabled'}
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        cmd.enabled ? 'bg-emerald-500' : 'bg-zinc-400 dark:bg-zinc-600'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Activity Feed */}
        <div className="lg:col-span-5 bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5 flex flex-col min-w-0">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="font-display font-semibold text-sm sm:text-base">Recent Activity</h3>
            <button
              type="button"
              onClick={() => onNavigate('logs')}
              className="text-xs font-medium text-[#5865F2] dark:text-[#7C88FF] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>View all</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {logs.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
              No activity events recorded yet.
            </div>
          ) : (
            <div className="space-y-3 flex-1">
              {logs.slice(0, 6).map((entry) => (
                <div key={entry.id} className="flex items-start gap-2.5 text-xs">
                  <span
                    className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 mt-0.5 ${
                      entry.level === 'error'
                        ? 'bg-red-500/15 text-red-500'
                        : entry.level === 'warn'
                          ? 'bg-amber-500/15 text-amber-500'
                          : entry.level === 'success'
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-[#5865F2]/15 text-[#5865F2] dark:text-[#7C88FF]'
                    }`}
                  >
                    {entry.level === 'success' ? (
                      <Plus className="w-3 h-3" />
                    ) : (
                      <Activity className="w-3 h-3" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-zinc-800 dark:text-zinc-200 leading-snug break-words line-clamp-2">
                      {entry.message}
                    </p>
                    <p className="text-[11px] text-zinc-400 dark:text-zinc-500 font-mono tabular-nums mt-0.5">
                      {formatShortTime(entry.created_at)} · {entry.category}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Bottom Bento Row: Bot & Server Info (5 cols) + Top Commands (7 cols) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        {/* Bot Configuration Summary Table */}
        <div className="lg:col-span-5 bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5 flex flex-col min-w-0">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="font-display font-semibold text-sm sm:text-base">Bot &amp; Server Info</h3>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="text-xs font-medium text-[#5865F2] dark:text-[#7C88FF] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Configure</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <dl className="divide-y divide-zinc-100 dark:divide-white/[0.05] text-xs flex-1">
            <div className="py-2.5 flex items-center justify-between gap-3">
              <dt className="text-zinc-500 dark:text-zinc-400">Default AI</dt>
              <dd className="font-medium text-zinc-900 dark:text-zinc-100">{aiLabel}</dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <dt className="text-zinc-500 dark:text-zinc-400">Command Prefix</dt>
              <dd className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                {botStatus?.config.prefix
                  ? botStatus.config.allow_no_prefix
                    ? `${botStatus.config.prefix} · Optional`
                    : botStatus.config.prefix
                  : 'No prefix'}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <dt className="text-zinc-500 dark:text-zinc-400">Auto-Welcome</dt>
              <dd
                className={`font-medium ${
                  botStatus?.config.welcome_enabled
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                {botStatus?.config.welcome_enabled ? 'Enabled' : 'Disabled'}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <dt className="text-zinc-500 dark:text-zinc-400">Message Content Intent</dt>
              <dd className="font-medium text-zinc-900 dark:text-zinc-100">
                {botStatus?.config.message_content_intent ? 'Enabled' : 'Slash-Only'}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <dt className="text-zinc-500 dark:text-zinc-400">Server Members Intent</dt>
              <dd className="font-medium text-zinc-900 dark:text-zinc-100">
                {botStatus?.config.server_members_intent ? 'Enabled' : 'Disabled'}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <dt className="text-zinc-500 dark:text-zinc-400">Strict Rules Guard</dt>
              <dd>
                <button
                  type="button"
                  onClick={() => onNavigate('moderation')}
                  className="font-medium text-[#5865F2] dark:text-[#7C88FF] hover:underline cursor-pointer"
                >
                  3-Warn Mute · NSFW Ban
                </button>
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <dt className="text-zinc-500 dark:text-zinc-400">Session Uptime</dt>
              <dd className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                {isOnline && botStatus ? formatUptime(botStatus.uptimeMs) : '0s'}
              </dd>
            </div>
          </dl>
        </div>

        {/* Active Command Usage */}
        <div className="lg:col-span-7 bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5 flex flex-col min-w-0">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="font-display font-semibold text-sm sm:text-base">Top Discord Commands</h3>
            <button
              type="button"
              onClick={() => onNavigate('commands')}
              className="text-xs font-medium text-[#5865F2] dark:text-[#7C88FF] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>All commands</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-zinc-100 dark:divide-white/[0.05] flex-1">
            {topCommands.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                No commands loaded yet.
              </div>
            ) : (
              topCommands.map((cmd) => (
                <div key={cmd.name} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <code className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                        /{cmd.name}
                      </code>
                      <span className="text-zinc-400" aria-hidden="true">·</span>
                      <span className="capitalize text-zinc-500 dark:text-zinc-400">{cmd.category}</span>
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">{cmd.description}</p>
                  </div>
                  <span className="font-mono tabular-nums text-xs text-zinc-600 dark:text-zinc-300 shrink-0">
                    {cmd.usage_count} runs
                  </span>
                </div>
              ))
            )}
          </div>

          {!botStatus?.config.has_token && (
            <div className="mt-3 pt-3 border-t border-zinc-100 dark:border-white/[0.06] flex flex-col min-[420px]:flex-row min-[420px]:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                <Bot className="w-4 h-4 text-[#5865F2] dark:text-[#7C88FF] shrink-0" />
                <span>Add your Discord Bot Token to go online</span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="text-xs font-medium text-[#5865F2] dark:text-[#7C88FF] hover:underline whitespace-nowrap cursor-pointer"
              >
                Open Bot Settings →
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
