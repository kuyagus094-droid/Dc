import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Ghost,
  Link2,
  LogOut,
  Plus,
  RefreshCw,
  Save,
  Send,
  SmilePlus,
  StickyNote,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { BotStatus, GuildMetadataItem } from '../types';

type ToolTab = 'ghostping' | 'autorole' | 'goodbye' | 'invites' | 'autoreact' | 'embed' | 'modnotes';

interface AutoReactRule {
  channel_id: string;
  emojis: string[];
}

interface ToolsConfig {
  ghostping_enabled: boolean;
  ghostping_channel_id: string;
  autorole_enabled: boolean;
  autorole_role_id: string;
  autorole_role_name: string;
  autorole_bot_role_id: string;
  autorole_bot_role_name: string;
  goodbye_enabled: boolean;
  goodbye_channel_id: string;
  goodbye_message: string;
  invites_enabled: boolean;
  invites_log_channel_id: string;
  autoreact_rules: AutoReactRule[];
}

interface GhostPingLog {
  id: number;
  channel_id: string;
  author_tag: string;
  mentioned_summary: string;
  content_snippet: string;
  created_at: string;
}

interface InviteStat {
  guild_id: string;
  inviter_id: string;
  inviter_tag: string;
  joins: number;
  leaves: number;
  net: number;
}

interface ModNote {
  id: number;
  target_id: string;
  target_tag: string;
  author_tag: string;
  note: string;
  created_at: string;
}

interface ToolsOverview {
  guilds: GuildMetadataItem[];
  config: ToolsConfig;
  ghostPings: GhostPingLog[];
  inviteLeaderboard: InviteStat[];
  modNotes: ModNote[];
}

interface Props {
  token: string;
  botStatus: BotStatus | null;
  onUnauthorized: () => void;
}

const INPUT_CLS =
  'w-full min-h-[40px] px-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-xs focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]';
const CARD_CLS =
  'bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5';
const PRIMARY_BTN =
  'min-h-[40px] px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-45 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer';
const GHOST_BTN =
  'min-h-[36px] px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] disabled:opacity-45 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer';

export const ServerToolsPanel: React.FC<Props> = ({ token, botStatus, onUnauthorized }) => {
  const [sub, setSub] = useState<ToolTab>('ghostping');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [guilds, setGuilds] = useState<GuildMetadataItem[]>([]);
  const [cfg, setCfg] = useState<ToolsConfig>({
    ghostping_enabled: true,
    ghostping_channel_id: '',
    autorole_enabled: false,
    autorole_role_id: '',
    autorole_role_name: '',
    autorole_bot_role_id: '',
    autorole_bot_role_name: '',
    goodbye_enabled: false,
    goodbye_channel_id: '',
    goodbye_message: '👋 **{username}** has left **{server}**. We now have **{members}** member(s).',
    invites_enabled: true,
    invites_log_channel_id: '',
    autoreact_rules: [],
  });
  const [ghostPings, setGhostPings] = useState<GhostPingLog[]>([]);
  const [inviteLb, setInviteLb] = useState<InviteStat[]>([]);
  const [modNotes, setModNotes] = useState<ModNote[]>([]);

  // Local form states
  const [goodbyeTestCh, setGoodbyeTestCh] = useState('');
  const [reactCh, setReactCh] = useState('');
  const [reactEmojis, setReactEmojis] = useState('❤️ 🔥');

  const [embedCh, setEmbedCh] = useState('');
  const [embedTitle, setEmbedTitle] = useState('');
  const [embedDesc, setEmbedDesc] = useState('');
  const [embedColor, setEmbedColor] = useState('#5865F2');
  const [embedFooter, setEmbedFooter] = useState('');
  const [embedImage, setEmbedImage] = useState('');

  const [noteTarget, setNoteTarget] = useState('');
  const [noteText, setNoteText] = useState('');

  const allChannels = useMemo(
    () =>
      guilds.flatMap((g) =>
        g.channels.map((c) => ({
          id: c.id,
          name: c.name,
          label: guilds.length > 1 ? `#${c.name} — ${g.guildName}` : `#${c.name}`,
        }))
      ),
    [guilds]
  );

  const allRoles = useMemo(
    () =>
      guilds.flatMap((g) =>
        g.roles.map((r) => ({
          id: r.id,
          name: r.name,
          label: guilds.length > 1 ? `@${r.name} — ${g.guildName}` : `@${r.name}`,
          assignable: r.assignable !== false,
        }))
      ),
    [guilds]
  );

  const formatCh = (id: string) => {
    const found = allChannels.find((c) => c.id === id);
    return found ? `#${found.name}` : id ? `Channel (${id})` : 'Same channel';
  };

  const pickSmart = (list: Array<{ id: string; name: string }>, keys: string[]) => {
    const norm = list.map((c) => ({ id: c.id, name: c.name.toLowerCase() }));
    for (const k of keys) {
      const exact = norm.find((c) => c.name === k);
      if (exact) return exact.id;
    }
    for (const k of keys) {
      const part = norm.find((c) => c.name.includes(k));
      if (part) return part.id;
    }
    return norm[0]?.id || '';
  };

  const ok = (text: string) => setFeedback({ type: 'success', text });
  const fail = (err: unknown, fallback: string) =>
    setFeedback({ type: 'error', text: err instanceof Error ? err.message : fallback });

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiRequest<ToolsOverview>('/api/tools/overview', { token, onUnauthorized });
      setGuilds(data.guilds || []);
      setCfg(data.config);
      setGhostPings(data.ghostPings || []);
      setInviteLb(data.inviteLeaderboard || []);
      setModNotes(data.modNotes || []);

      const flat = (data.guilds || []).flatMap((g) => g.channels.map((c) => ({ id: c.id, name: c.name })));
      if (flat.length > 0) {
        setGoodbyeTestCh((p) => p || data.config.goodbye_channel_id || pickSmart(flat, ['goodbye', 'welcome', 'general']));
        setReactCh((p) => p || pickSmart(flat, ['memes', 'announcements', 'updates', 'general']));
        setEmbedCh((p) => p || pickSmart(flat, ['announcements', 'announcement', 'rules', 'general']));
      }
    } catch (err) {
      fail(err, 'Failed to load Server Tools.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [token, botStatus?.connected]);

  const saveCfg = async (patch: Partial<ToolsConfig>, msg = 'Settings saved.') => {
    setSaving(true);
    try {
      const res = await apiRequest<{ config: ToolsConfig }>('/api/tools/config', {
        method: 'PUT',
        token,
        body: patch,
        onUnauthorized,
      });
      setCfg(res.config);
      ok(msg);
    } catch (err) {
      fail(err, 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const ChannelSelect: React.FC<{
    value: string;
    onChange: (v: string) => void;
    emptyLabel?: string;
  }> = ({ value, onChange, emptyLabel = 'Select channel...' }) =>
    allChannels.length > 0 ? (
      <select value={value} onChange={(e) => onChange(e.target.value)} className={INPUT_CLS}>
        <option value="">{emptyLabel}</option>
        {allChannels.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    ) : (
      <select value="" disabled className={`${INPUT_CLS} opacity-60 cursor-not-allowed`}>
        <option value="">Connect bot to load server channels...</option>
      </select>
    );

  const RoleSelect: React.FC<{
    value: string;
    onChange: (id: string, name: string) => void;
    emptyLabel?: string;
  }> = ({ value, onChange, emptyLabel = 'None' }) =>
    allRoles.length > 0 ? (
      <select
        value={value}
        onChange={(e) => {
          const found = allRoles.find((r) => r.id === e.target.value);
          onChange(e.target.value, found?.name || '');
        }}
        className={INPUT_CLS}
      >
        <option value="">{emptyLabel}</option>
        {allRoles.map((r) => (
          <option key={r.id} value={r.id}>
            {r.label}{!r.assignable ? ' (move bot role above)' : ''}
          </option>
        ))}
      </select>
    ) : (
      <select value="" disabled className={`${INPUT_CLS} opacity-60 cursor-not-allowed`}>
        <option value="">Connect bot to load server roles...</option>
      </select>
    );

  const subTabs: Array<{ id: ToolTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'ghostping', label: 'Ghost Ping', icon: Ghost },
    { id: 'autorole', label: 'Auto-Role', icon: UserPlus },
    { id: 'goodbye', label: 'Goodbye', icon: LogOut },
    { id: 'invites', label: 'Invites', icon: Link2 },
    { id: 'autoreact', label: 'Auto-React', icon: SmilePlus },
    { id: 'embed', label: 'Embed Builder', icon: FileText },
    { id: 'modnotes', label: 'Staff Notes', icon: StickyNote },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {subTabs.map((t) => {
            const Icon = t.icon;
            const active = sub === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSub(t.id);
                  setFeedback(null);
                }}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  active
                    ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                    : 'bg-zinc-100 dark:bg-white/[0.05] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-white/[0.09]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
        <button type="button" onClick={load} disabled={loading} className={GHOST_BTN}>
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          <span>Sync</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/50 text-red-800 dark:text-red-200'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 1. GHOST PING DETECTOR */}
      {sub === 'ghostping' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-4 space-y-3.5 ${CARD_CLS}`}>
            <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              <div>
                <h3 className="font-display font-semibold text-sm">Ghost Ping Detector</h3>
                <p className="text-[11px] text-zinc-500">Discord: <span className="font-mono">/ghostping · !gp</span></p>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.ghostping_enabled}
                  onChange={(e) => setCfg({ ...cfg, ghostping_enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>On</span>
              </label>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Alert Channel</label>
              <ChannelSelect
                value={cfg.ghostping_channel_id}
                onChange={(v) => setCfg({ ...cfg, ghostping_channel_id: v })}
                emptyLabel="Alert in the same channel (recommended)"
              />
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                saveCfg(
                  {
                    ghostping_enabled: cfg.ghostping_enabled,
                    ghostping_channel_id: cfg.ghostping_channel_id,
                  },
                  'Ghost ping settings saved.'
                )
              }
              className={PRIMARY_BTN}
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Settings</span>
            </button>
          </div>

          <div className={`lg:col-span-8 space-y-3 ${CARD_CLS}`}>
            <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              <h3 className="font-display font-semibold text-sm">Detected Ghost Pings ({ghostPings.length})</h3>
              {ghostPings.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    await apiRequest('/api/tools/ghostpings', { method: 'DELETE', token, onUnauthorized });
                    setGhostPings([]);
                    ok('Ghost ping logs cleared.');
                  }}
                  className={GHOST_BTN}
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear Logs</span>
                </button>
              )}
            </div>
            {ghostPings.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">No ghost pings detected yet.</p>
            ) : (
              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                {ghostPings.map((g) => (
                  <div
                    key={g.id}
                    className="p-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-amber-500">👻 {g.author_tag}</span>
                      <span className="text-[11px] text-zinc-400">
                        {formatCh(g.channel_id)} · {new Date(g.created_at).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap">{g.content_snippet}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. AUTO-ROLE ON JOIN */}
      {sub === 'autorole' && (
        <div className={`${CARD_CLS} max-w-xl space-y-3.5`}>
          <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
            <div>
              <h3 className="font-display font-semibold text-sm">Auto-Role on Join</h3>
              <p className="text-[11px] text-zinc-500">Discord: <span className="font-mono">/autorole · !joinrole</span></p>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.autorole_enabled}
                onChange={(e) => setCfg({ ...cfg, autorole_enabled: e.target.checked })}
                className="w-4 h-4 accent-[#5865F2]"
              />
              <span>On</span>
            </label>
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">Default Member Role</label>
            <RoleSelect
              value={cfg.autorole_role_id}
              onChange={(id, name) => setCfg({ ...cfg, autorole_role_id: id, autorole_role_name: name })}
              emptyLabel="Select a role for new members..."
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">Default Bot Role (optional)</label>
            <RoleSelect
              value={cfg.autorole_bot_role_id}
              onChange={(id, name) => setCfg({ ...cfg, autorole_bot_role_id: id, autorole_bot_role_name: name })}
              emptyLabel="None (skip bots)"
            />
          </div>
          <p className="text-[11px] text-zinc-500">
            Tip: Make sure the bot&apos;s role is positioned <strong>above</strong> the chosen role in Discord Server Settings → Roles.
          </p>
          <button
            type="button"
            disabled={saving}
            onClick={() =>
              saveCfg(
                {
                  autorole_enabled: cfg.autorole_enabled,
                  autorole_role_id: cfg.autorole_role_id,
                  autorole_role_name: cfg.autorole_role_name,
                  autorole_bot_role_id: cfg.autorole_bot_role_id,
                  autorole_bot_role_name: cfg.autorole_bot_role_name,
                },
                'Auto-Role settings saved.'
              )
            }
            className={PRIMARY_BTN}
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Auto-Role</span>
          </button>
        </div>
      )}

      {/* 3. GOODBYE / LEAVE ALERT */}
      {sub === 'goodbye' && (
        <div className={`${CARD_CLS} max-w-2xl space-y-3.5`}>
          <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
            <div>
              <h3 className="font-display font-semibold text-sm">Goodbye / Leave Alert</h3>
              <p className="text-[11px] text-zinc-500">Discord: <span className="font-mono">/goodbye · !farewell</span></p>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.goodbye_enabled}
                onChange={(e) => setCfg({ ...cfg, goodbye_enabled: e.target.checked })}
                className="w-4 h-4 accent-[#5865F2]"
              />
              <span>On</span>
            </label>
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">Goodbye Channel</label>
            <ChannelSelect
              value={cfg.goodbye_channel_id}
              onChange={(v) => setCfg({ ...cfg, goodbye_channel_id: v })}
              emptyLabel="Auto-detect #goodbye / #welcome / #general"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">
              Goodbye Message ({'{username}'}, {'{user}'}, {'{server}'}, {'{members}'})
            </label>
            <textarea
              rows={3}
              value={cfg.goodbye_message}
              onChange={(e) => setCfg({ ...cfg, goodbye_message: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                saveCfg(
                  {
                    goodbye_enabled: cfg.goodbye_enabled,
                    goodbye_channel_id: cfg.goodbye_channel_id,
                    goodbye_message: cfg.goodbye_message,
                  },
                  'Goodbye settings saved.'
                )
              }
              className={PRIMARY_BTN}
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Settings</span>
            </button>
            <button
              type="button"
              disabled={saving || !(cfg.goodbye_channel_id || goodbyeTestCh)}
              onClick={async () => {
                setSaving(true);
                try {
                  const r = await apiRequest<{ channelName: string }>('/api/tools/goodbye/test', {
                    method: 'POST',
                    token,
                    body: { channel_id: cfg.goodbye_channel_id || goodbyeTestCh },
                    onUnauthorized,
                  });
                  ok(`Test goodbye card sent to #${r.channelName}.`);
                } catch (e) {
                  fail(e, 'Failed to send test goodbye.');
                } finally {
                  setSaving(false);
                }
              }}
              className={GHOST_BTN}
            >
              <Send className="w-3 h-3" />
              <span>Send Test Preview</span>
            </button>
          </div>
        </div>
      )}

      {/* 4. INVITE TRACKER */}
      {sub === 'invites' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-4 space-y-3.5 ${CARD_CLS}`}>
            <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              <div>
                <h3 className="font-display font-semibold text-sm">Invite Tracker</h3>
                <p className="text-[11px] text-zinc-500">Discord: <span className="font-mono">/invites · !inv</span></p>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.invites_enabled}
                  onChange={(e) => setCfg({ ...cfg, invites_enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>On</span>
              </label>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Optional Join Log Channel</label>
              <ChannelSelect
                value={cfg.invites_log_channel_id}
                onChange={(v) => setCfg({ ...cfg, invites_log_channel_id: v })}
                emptyLabel="Track silently (no join messages)"
              />
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                saveCfg(
                  {
                    invites_enabled: cfg.invites_enabled,
                    invites_log_channel_id: cfg.invites_log_channel_id,
                  },
                  'Invite tracker settings saved.'
                )
              }
              className={PRIMARY_BTN}
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Settings</span>
            </button>
          </div>

          <div className={`lg:col-span-8 space-y-3 ${CARD_CLS}`}>
            <h3 className="font-display font-semibold text-sm pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              Top Inviters Leaderboard ({inviteLb.length})
            </h3>
            {inviteLb.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">No invites tracked yet.</p>
            ) : (
              <div className="space-y-1.5">
                {inviteLb.map((row, i) => (
                  <div
                    key={`${row.guild_id}:${row.inviter_id}`}
                    className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] text-xs"
                  >
                    <span className="font-medium">
                      <span className="font-mono text-zinc-400 mr-2">#{i + 1}</span>
                      {row.inviter_tag}
                    </span>
                    <span className="font-mono tabular-nums">
                      <strong className="text-emerald-500">{row.net} active</strong>{' '}
                      <span className="text-[11px] text-zinc-400">({row.joins} in · {row.leaves} left)</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. AUTO-REACT CHANNELS */}
      {sub === 'autoreact' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                const r = await apiRequest<{ config: ToolsConfig }>('/api/tools/autoreact', {
                  method: 'POST',
                  token,
                  body: { channel_id: reactCh, emojis: reactEmojis },
                  onUnauthorized,
                });
                setCfg(r.config);
                ok(`Auto-React saved for ${formatCh(reactCh)}.`);
              } catch (err) {
                fail(err, 'Failed to add Auto-React rule.');
              } finally {
                setSaving(false);
              }
            }}
            className={`lg:col-span-5 space-y-3 ${CARD_CLS}`}
          >
            <div className="pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              <h3 className="font-display font-semibold text-sm">Add Auto-React Channel</h3>
              <p className="text-[11px] text-zinc-500">Discord: <span className="font-mono">/autoreact · !ar</span></p>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Channel</label>
              <ChannelSelect value={reactCh} onChange={setReactCh} />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Emojis (space-separated, up to 6)</label>
              <input
                type="text"
                value={reactEmojis}
                onChange={(e) => setReactEmojis(e.target.value)}
                placeholder="e.g. ❤️ 🔥 👍"
                required
                className={INPUT_CLS}
              />
            </div>
            <button type="submit" disabled={saving || !reactCh || !reactEmojis.trim()} className={PRIMARY_BTN}>
              <Plus className="w-3.5 h-3.5" />
              <span>Save Auto-React</span>
            </button>
          </form>

          <div className={`lg:col-span-7 space-y-3 ${CARD_CLS}`}>
            <h3 className="font-display font-semibold text-sm pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              Active Auto-React Channels ({cfg.autoreact_rules.length})
            </h3>
            {cfg.autoreact_rules.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">No Auto-React channels configured yet.</p>
            ) : (
              <div className="space-y-2">
                {cfg.autoreact_rules.map((r) => (
                  <div
                    key={r.channel_id}
                    className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] text-xs"
                  >
                    <div>
                      <span className="font-semibold">{formatCh(r.channel_id)}</span>
                      <span className="ml-2 text-base">{r.emojis.join(' ')}</span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await apiRequest<{ config: ToolsConfig }>(
                          `/api/tools/autoreact/${r.channel_id}`,
                          { method: 'DELETE', token, onUnauthorized }
                        );
                        setCfg(res.config);
                      }}
                      className="text-zinc-400 hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6. CUSTOM EMBED BUILDER */}
      {sub === 'embed' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            try {
              const r = await apiRequest<{ channelName: string }>('/api/tools/embed/send', {
                method: 'POST',
                token,
                body: {
                  channel_id: embedCh,
                  title: embedTitle,
                  description: embedDesc,
                  color: embedColor,
                  footer: embedFooter,
                  image_url: embedImage,
                },
                onUnauthorized,
              });
              setEmbedTitle('');
              setEmbedDesc('');
              setEmbedFooter('');
              setEmbedImage('');
              ok(`Custom embed posted to #${r.channelName}!`);
            } catch (err) {
              fail(err, 'Failed to send embed.');
            } finally {
              setSaving(false);
            }
          }}
          className={`${CARD_CLS} max-w-2xl space-y-3.5`}
        >
          <div className="pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
            <h3 className="font-display font-semibold text-sm">Custom Embed Builder</h3>
            <p className="text-[11px] text-zinc-500">
              Also works inside Discord with an interactive popup form: <span className="font-mono">/embed</span>
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[11px] text-zinc-500 mb-1">Target Channel</label>
              <ChannelSelect value={embedCh} onChange={setEmbedCh} />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Accent Color</label>
              <input
                type="text"
                value={embedColor}
                onChange={(e) => setEmbedColor(e.target.value)}
                placeholder="#5865F2 or gold"
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">Title</label>
            <input
              type="text"
              value={embedTitle}
              onChange={(e) => setEmbedTitle(e.target.value)}
              placeholder="e.g. Weekend Event Announcement"
              required
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">Description (supports Discord markdown)</label>
            <textarea
              rows={4}
              value={embedDesc}
              onChange={(e) => setEmbedDesc(e.target.value)}
              placeholder="Write your announcement or rules card..."
              required
              className={INPUT_CLS}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Footer Text (optional)</label>
              <input
                type="text"
                value={embedFooter}
                onChange={(e) => setEmbedFooter(e.target.value)}
                placeholder="e.g. Server Staff"
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Banner Image URL (optional)</label>
              <input
                type="url"
                value={embedImage}
                onChange={(e) => setEmbedImage(e.target.value)}
                placeholder="https://..."
                className={INPUT_CLS}
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={saving || !embedCh || !embedTitle.trim() || !embedDesc.trim()}
            className={PRIMARY_BTN}
          >
            <Send className="w-3.5 h-3.5" />
            <span>Post Embed to Discord</span>
          </button>
        </form>
      )}

      {/* 7. PRIVATE STAFF NOTES */}
      {sub === 'modnotes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                const r = await apiRequest<{ modNotes: ModNote[] }>('/api/tools/modnotes', {
                  method: 'POST',
                  token,
                  body: { target_tag: noteTarget, note: noteText },
                  onUnauthorized,
                });
                setModNotes(r.modNotes);
                setNoteTarget('');
                setNoteText('');
                ok('Private staff note added.');
              } catch (err) {
                fail(err, 'Failed to add note.');
              } finally {
                setSaving(false);
              }
            }}
            className={`lg:col-span-5 space-y-3 ${CARD_CLS}`}
          >
            <div className="pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              <h3 className="font-display font-semibold text-sm">Add Private Staff Note</h3>
              <p className="text-[11px] text-zinc-500">
                Hidden from members · Discord: <span className="font-mono">/modnote · !note</span>
              </p>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Member Username</label>
              <input
                type="text"
                value={noteTarget}
                onChange={(e) => setNoteTarget(e.target.value)}
                placeholder="e.g. username"
                required
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Private Note</label>
              <textarea
                rows={3}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Write a staff-only reminder or violation note..."
                required
                className={INPUT_CLS}
              />
            </div>
            <button
              type="submit"
              disabled={saving || !noteTarget.trim() || !noteText.trim()}
              className={PRIMARY_BTN}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Save Note</span>
            </button>
          </form>

          <div className={`lg:col-span-7 space-y-3 ${CARD_CLS}`}>
            <h3 className="font-display font-semibold text-sm pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              Private Staff Notes ({modNotes.length})
            </h3>
            {modNotes.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">No staff notes yet.</p>
            ) : (
              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                {modNotes.map((n) => (
                  <div
                    key={n.id}
                    className="p-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06] flex items-start justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-semibold">
                        <span className="font-mono text-[11px] text-zinc-400">#{n.id}</span> · {n.target_tag}{' '}
                        <span className="font-normal text-[11px] text-zinc-500">by {n.author_tag}</span>
                      </div>
                      <p className="text-zinc-700 dark:text-zinc-300 mt-1 whitespace-pre-wrap">{n.note}</p>
                      <div className="text-[11px] text-zinc-400 mt-1">
                        {new Date(n.created_at).toLocaleString()}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await apiRequest<{ modNotes: ModNote[] }>(
                          `/api/tools/modnotes/${n.id}`,
                          { method: 'DELETE', token, onUnauthorized }
                        );
                        setModNotes(r.modNotes);
                      }}
                      className="text-zinc-400 hover:text-red-500 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
