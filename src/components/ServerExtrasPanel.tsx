import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Heart,
  Lightbulb,
  Lock,
  Moon,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  Unlock,
  X,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  AfkUserItem,
  AutoResponderItem,
  BotStatus,
  ConfessionConfig,
  ConfessionItem,
  GuildMetadataItem,
  ReminderItem,
  SuggestionConfig,
  SuggestionItem,
  VerifyConfig,
} from '../types';

type SubTab = 'confessions' | 'afk' | 'autorespond' | 'verify' | 'suggestions' | 'reminders';

interface ServerExtrasPanelProps {
  token: string;
  botStatus: BotStatus | null;
  onUnauthorized: () => void;
}

interface ExtrasOverview {
  guilds: GuildMetadataItem[];
  confessionConfig: ConfessionConfig;
  confessions: ConfessionItem[];
  afkUsers: AfkUserItem[];
  autoResponders: AutoResponderItem[];
  verifyConfig: VerifyConfig;
  suggestionConfig: SuggestionConfig;
  suggestions: SuggestionItem[];
  reminders: ReminderItem[];
}

const INPUT_CLS =
  'w-full min-h-[40px] px-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-xs focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]';
const CARD_CLS =
  'bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5';
const PRIMARY_BTN =
  'min-h-[40px] px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-45 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer';
const GHOST_BTN =
  'min-h-[36px] px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] disabled:opacity-45 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer';

export const ServerExtrasPanel: React.FC<ServerExtrasPanelProps> = ({
  token,
  botStatus,
  onUnauthorized,
}) => {
  const [sub, setSub] = useState<SubTab>('confessions');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [guilds, setGuilds] = useState<GuildMetadataItem[]>([]);

  // 1. Confessions
  const [confCfg, setConfCfg] = useState<ConfessionConfig>({
    enabled: true,
    channel_id: '',
    require_approval: false,
    mod_channel_id: '',
    filter_profanity: true,
    counter: 0,
  });
  const [confessions, setConfessions] = useState<ConfessionItem[]>([]);
  const [confPanelCh, setConfPanelCh] = useState('');

  // 2. AFK
  const [afkUsers, setAfkUsers] = useState<AfkUserItem[]>([]);

  // 3. Auto-Responders
  const [responders, setResponders] = useState<AutoResponderItem[]>([]);
  const [arTrigger, setArTrigger] = useState('');
  const [arMatch, setArMatch] = useState<'contains' | 'exact' | 'startswith'>('contains');
  const [arReply, setArReply] = useState('');
  const [arEmbed, setArEmbed] = useState(true);

  // 4. Verify Gate
  const [verifyCfg, setVerifyCfg] = useState<VerifyConfig>({
    enabled: true,
    role_id: '',
    role_name: '',
    channel_id: '',
    require_captcha: true,
    panel_title: 'Server Verification',
    panel_description: 'Click **Verify Me** below to unlock access to all server channels.',
    verified_count: 0,
  });
  const [verifyPanelCh, setVerifyPanelCh] = useState('');

  // 5. Suggestions
  const [sugCfg, setSugCfg] = useState<SuggestionConfig>({
    enabled: true,
    channel_id: '',
    counter: 0,
  });
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);

  // 6. Scheduled Announcements & Reminders
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [remChannelId, setRemChannelId] = useState('');
  const [remTitle, setRemTitle] = useState('');
  const [remMessage, setRemMessage] = useState('');
  const [remDelay, setRemDelay] = useState('10m');
  const [remRepeatMins, setRemRepeatMins] = useState(0);

  const allChannels = useMemo(
    () =>
      guilds.flatMap((g) =>
        g.channels.map((c) => ({
          id: c.id,
          name: c.name,
          label: guilds.length > 1 ? `#${c.name} — ${g.guildName}` : `#${c.name}`,
          guildId: g.guildId,
        }))
      ),
    [guilds]
  );

  const pickMatchingChannel = (
    channels: Array<{ id: string; name: string }>,
    keywords: string[]
  ): string => {
    const normalized = channels.map((c) => ({
      id: c.id,
      name: c.name.toLowerCase().replace(/^#/, '').trim(),
    }));
    for (const kw of keywords) {
      const exact = normalized.find((c) => c.name === kw);
      if (exact) return exact.id;
    }
    for (const kw of keywords) {
      const partial = normalized.find((c) => c.name.includes(kw));
      if (partial) return partial.id;
    }
    return normalized[0]?.id || '';
  };

  const formatChannelName = (channelId: string): string => {
    if (!channelId) return 'Current channel';
    const found = allChannels.find((c) => c.id === channelId);
    return found ? `#${found.name}` : `Channel (${channelId})`;
  };

  const ok = (text: string) => setFeedback({ type: 'success', text });
  const fail = (err: unknown, fallback: string) =>
    setFeedback({ type: 'error', text: err instanceof Error ? err.message : fallback });

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiRequest<ExtrasOverview>('/api/extras/overview', { token, onUnauthorized });
      const fetchedGuilds = data.guilds || [];
      setGuilds(fetchedGuilds);
      setConfCfg(data.confessionConfig);
      setConfessions(data.confessions || []);
      setAfkUsers(data.afkUsers || []);
      setResponders(data.autoResponders || []);
      setVerifyCfg(data.verifyConfig);
      setSugCfg(data.suggestionConfig);
      setSuggestions(data.suggestions || []);
      setReminders(data.reminders || []);

      const flatChannels = fetchedGuilds.flatMap((g) => g.channels.map((c) => ({ id: c.id, name: c.name })));
      if (flatChannels.length > 0) {
        const smartConf = pickMatchingChannel(flatChannels, [
          'confessions',
          'confession',
          'confess',
          'secret',
          'freedom-wall',
          'freedom',
        ]);
        const smartVerify = pickMatchingChannel(flatChannels, [
          'verify',
          'verification',
          'rules',
          'welcome',
        ]);
        const smartRem = pickMatchingChannel(flatChannels, [
          'announcements',
          'announcement',
          'announce',
          'general',
        ]);
        setConfPanelCh((p) => p || data.confessionConfig.channel_id || smartConf);
        setVerifyPanelCh((p) => p || data.verifyConfig.channel_id || smartVerify);
        setRemChannelId((p) => p || smartRem);
      }
    } catch (err) {
      fail(err, 'Failed to load server utilities.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [token, botStatus?.connected]);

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

  const subTabs: Array<{ id: SubTab; label: string; cmd: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'confessions', label: 'Confessions', cmd: '/confess', icon: Heart },
    { id: 'afk', label: 'AFK Status', cmd: '/afk', icon: Moon },
    { id: 'autorespond', label: 'Auto-Responder', cmd: '/autorespond', icon: Zap },
    { id: 'verify', label: 'Verification', cmd: '/verify', icon: ShieldCheck },
    { id: 'suggestions', label: 'Suggestions', cmd: '/suggest', icon: Lightbulb },
    { id: 'reminders', label: 'Reminders', cmd: '/remind', icon: Bell },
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

      {/* 1. CONFESSIONS */}
      {sub === 'confessions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-5 space-y-3.5 ${CARD_CLS}`}>
            <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              <div>
                <h3 className="font-display font-semibold text-sm">Anonymous Confessions</h3>
                <p className="text-[11px] text-zinc-500">Discord: <span className="font-mono">/confess · !confess</span></p>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={confCfg.enabled}
                  onChange={(e) => setConfCfg({ ...confCfg, enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>On</span>
              </label>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Public Confessions Channel</label>
              <ChannelSelect
                value={confCfg.channel_id}
                onChange={(v) => setConfCfg({ ...confCfg, channel_id: v })}
                emptyLabel="Auto-detect #confessions (or current channel)"
              />
            </div>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={confCfg.require_approval}
                onChange={(e) => setConfCfg({ ...confCfg, require_approval: e.target.checked })}
                className="w-4 h-4 accent-[#5865F2]"
              />
              <span>Require admin approval before posting</span>
            </label>
            {confCfg.require_approval && (
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Staff Approval Channel (optional)</label>
                <ChannelSelect
                  value={confCfg.mod_channel_id}
                  onChange={(v) => setConfCfg({ ...confCfg, mod_channel_id: v })}
                  emptyLabel="Auto-detect #mod-log / #staff (or dashboard only)"
                />
              </div>
            )}
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={confCfg.filter_profanity}
                onChange={(e) => setConfCfg({ ...confCfg, filter_profanity: e.target.checked })}
                className="w-4 h-4 accent-[#5865F2]"
              />
              <span>Block profanity using server banned words list</span>
            </label>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  const res = await apiRequest<{ confessionConfig: ConfessionConfig }>('/api/extras/confessions/config', {
                    method: 'PUT',
                    token,
                    body: confCfg,
                    onUnauthorized,
                  });
                  setConfCfg(res.confessionConfig);
                  ok('Confession settings saved.');
                } catch (e) {
                  fail(e, 'Failed to save confession settings.');
                } finally {
                  setSaving(false);
                }
              }}
              className={PRIMARY_BTN}
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Settings</span>
            </button>

            <div className="pt-3 border-t border-zinc-100 dark:border-white/[0.06] space-y-2">
              <label className="block text-[11px] font-medium text-zinc-500">Post Interactive Button Panel</label>
              <div className="flex gap-2">
                <div className="flex-1">
                  <ChannelSelect value={confPanelCh} onChange={setConfPanelCh} />
                </div>
                <button
                  type="button"
                  disabled={saving || !confPanelCh.trim()}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      const r = await apiRequest<{ channelName: string }>('/api/extras/confessions/post-panel', {
                        method: 'POST',
                        token,
                        body: { channel_id: confPanelCh },
                        onUnauthorized,
                      });
                      ok(`Confession panel posted to #${r.channelName}.`);
                    } catch (e) {
                      fail(e, 'Failed to post panel.');
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className={GHOST_BTN}
                >
                  <Send className="w-3 h-3" />
                  <span>Post</span>
                </button>
              </div>
            </div>
          </div>

          <div className={`lg:col-span-7 space-y-3 ${CARD_CLS}`}>
            <h3 className="font-display font-semibold text-sm pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              Recent Confessions ({confessions.length})
            </h3>
            {confessions.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">No confessions submitted yet.</p>
            ) : (
              <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                {confessions.map((c) => (
                  <div
                    key={c.id}
                    className="p-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold">
                        {c.number > 0 ? `Confession #${c.number}` : 'Pending Review'}{' '}
                        <span
                          className={
                            c.status === 'approved'
                              ? 'text-emerald-500'
                              : c.status === 'pending'
                                ? 'text-amber-500'
                                : 'text-red-500'
                          }
                        >
                          · {c.status}
                        </span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        {c.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={async () => {
                                setSaving(true);
                                try {
                                  const r = await apiRequest<{ confessions: ConfessionItem[] }>(
                                    `/api/extras/confessions/${c.id}/review`,
                                    { method: 'POST', token, body: { decision: 'approved' }, onUnauthorized }
                                  );
                                  setConfessions(r.confessions);
                                  ok('Confession approved & posted to Discord.');
                                } catch (e) {
                                  fail(e, 'Failed to approve.');
                                } finally {
                                  setSaving(false);
                                }
                              }}
                              className="px-2 py-0.5 rounded bg-emerald-600 text-white cursor-pointer"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={async () => {
                                setSaving(true);
                                try {
                                  const r = await apiRequest<{ confessions: ConfessionItem[] }>(
                                    `/api/extras/confessions/${c.id}/review`,
                                    { method: 'POST', token, body: { decision: 'rejected' }, onUnauthorized }
                                  );
                                  setConfessions(r.confessions);
                                } catch (e) {
                                  fail(e, 'Failed to reject.');
                                } finally {
                                  setSaving(false);
                                }
                              }}
                              className="px-2 py-0.5 rounded bg-red-600 text-white cursor-pointer"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await apiRequest<{ confessions: ConfessionItem[] }>(
                              `/api/extras/confessions/${c.id}`,
                              { method: 'DELETE', token, onUnauthorized }
                            );
                            setConfessions(r.confessions);
                          }}
                          className="text-zinc-400 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap">{c.content}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. AFK */}
      {sub === 'afk' && (
        <div className={`${CARD_CLS} space-y-3`}>
          <div className="pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
            <h3 className="font-display font-semibold text-sm">Currently AFK Members ({afkUsers.length})</h3>
            <p className="text-[11px] text-zinc-500">
              Members run <span className="font-mono">/afk [reason]</span> or <span className="font-mono">!afk [reason]</span> in Discord. Automatically clears when they speak again.
            </p>
          </div>
          {afkUsers.length === 0 ? (
            <p className="text-xs text-zinc-500 py-8 text-center">No members are currently AFK.</p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
              {afkUsers.map((u) => (
                <div key={`${u.guild_id}:${u.user_id}`} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold">{u.user_tag || u.user_id}</span>
                    <span className="text-zinc-500"> — {u.reason}</span>
                    <div className="text-[11px] text-zinc-400">Since {new Date(u.since_at).toLocaleString()}</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await apiRequest<{ afkUsers: AfkUserItem[] }>(
                        `/api/extras/afk/${u.guild_id}/${u.user_id}`,
                        { method: 'DELETE', token, onUnauthorized }
                      );
                      setAfkUsers(r.afkUsers);
                    }}
                    className={GHOST_BTN}
                  >
                    Clear AFK
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. AUTO-RESPONDER */}
      {sub === 'autorespond' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                const r = await apiRequest<{ autoResponders: AutoResponderItem[] }>('/api/extras/autoresponders', {
                  method: 'POST',
                  token,
                  body: { trigger_text: arTrigger, match_type: arMatch, response_text: arReply, use_embed: arEmbed },
                  onUnauthorized,
                });
                setResponders(r.autoResponders);
                setArTrigger('');
                setArReply('');
                ok('Auto-responder trigger added.');
              } catch (err) {
                fail(err, 'Failed to add trigger.');
              } finally {
                setSaving(false);
              }
            }}
            className={`lg:col-span-5 space-y-3 ${CARD_CLS}`}
          >
            <div className="pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              <h3 className="font-display font-semibold text-sm">Add Auto-Responder / FAQ</h3>
              <p className="text-[11px] text-zinc-500">Discord: <span className="font-mono">/autorespond · !faq</span></p>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Trigger Keyword</label>
              <input
                type="text"
                value={arTrigger}
                onChange={(e) => setArTrigger(e.target.value)}
                placeholder="e.g. ip, price, website"
                required
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Match Mode</label>
              <select
                value={arMatch}
                onChange={(e) => setArMatch(e.target.value as 'contains' | 'exact' | 'startswith')}
                className={INPUT_CLS}
              >
                <option value="contains">Contains keyword</option>
                <option value="exact">Exact message match</option>
                <option value="startswith">Starts with keyword</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Reply Message ({'{user}'}, {'{server}'})</label>
              <textarea
                rows={3}
                value={arReply}
                onChange={(e) => setArReply(e.target.value)}
                placeholder="Write the automatic reply..."
                required
                className={INPUT_CLS}
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={arEmbed}
                onChange={(e) => setArEmbed(e.target.checked)}
                className="w-4 h-4 accent-[#5865F2]"
              />
              <span>Send inside a styled Discord embed</span>
            </label>
            <button type="submit" disabled={saving || !arTrigger.trim() || !arReply.trim()} className={PRIMARY_BTN}>
              <Plus className="w-3.5 h-3.5" />
              <span>Add Trigger</span>
            </button>
          </form>

          <div className={`lg:col-span-7 space-y-3 ${CARD_CLS}`}>
            <h3 className="font-display font-semibold text-sm pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              Saved Triggers ({responders.length})
            </h3>
            {responders.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">No auto-responder triggers yet.</p>
            ) : (
              <div className="space-y-2">
                {responders.map((r) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06] flex items-start justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-semibold">
                        {r.trigger_text}{' '}
                        <span className="font-sans font-normal text-[11px] text-zinc-500">
                          · {r.match_type} · {r.hit_count} hits
                        </span>
                      </div>
                      <p className="text-zinc-600 dark:text-zinc-300 mt-1 whitespace-pre-wrap">{r.response_text}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="checkbox"
                        checked={r.enabled}
                        onChange={async (e) => {
                          const res = await apiRequest<{ autoResponders: AutoResponderItem[] }>(
                            `/api/extras/autoresponders/${r.id}`,
                            { method: 'PATCH', token, body: { enabled: e.target.checked }, onUnauthorized }
                          );
                          setResponders(res.autoResponders);
                        }}
                        className="w-4 h-4 accent-[#5865F2] cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await apiRequest<{ autoResponders: AutoResponderItem[] }>(
                            `/api/extras/autoresponders/${r.id}`,
                            { method: 'DELETE', token, onUnauthorized }
                          );
                          setResponders(res.autoResponders);
                        }}
                        className="text-zinc-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. VERIFICATION GATE */}
      {sub === 'verify' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-7 space-y-3.5 ${CARD_CLS}`}>
            <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              <div>
                <h3 className="font-display font-semibold text-sm">Server Verification Gate</h3>
                <p className="text-[11px] text-zinc-500">Discord: <span className="font-mono">/verify · !verify</span></p>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={verifyCfg.enabled}
                  onChange={(e) => setVerifyCfg({ ...verifyCfg, enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>On</span>
              </label>
            </div>
            <div className="px-3 py-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 text-[11px] text-emerald-800 dark:text-emerald-200">
              No role setup needed — clicking <strong>Verify Me</strong> automatically unlocks all public server channels for the member.
            </div>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={verifyCfg.require_captcha}
                onChange={(e) => setVerifyCfg({ ...verifyCfg, require_captcha: e.target.checked })}
                className="w-4 h-4 accent-[#5865F2]"
              />
              <span>Require quick math captcha modal (blocks automated raid bots)</span>
            </label>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Panel Title</label>
              <input
                type="text"
                value={verifyCfg.panel_title}
                onChange={(e) => setVerifyCfg({ ...verifyCfg, panel_title: e.target.value })}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Panel Description</label>
              <textarea
                rows={2}
                value={verifyCfg.panel_description}
                onChange={(e) => setVerifyCfg({ ...verifyCfg, panel_description: e.target.value })}
                className={INPUT_CLS}
              />
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  const r = await apiRequest<{ verifyConfig: VerifyConfig }>('/api/extras/verify/config', {
                    method: 'PUT',
                    token,
                    body: verifyCfg,
                    onUnauthorized,
                  });
                  setVerifyCfg(r.verifyConfig);
                  ok('Verification settings saved.');
                } catch (e) {
                  fail(e, 'Failed to save verification settings.');
                } finally {
                  setSaving(false);
                }
              }}
              className={PRIMARY_BTN}
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Settings</span>
            </button>
          </div>

          <div className={`lg:col-span-5 space-y-4 ${CARD_CLS}`}>
            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06]">
              <div className="text-[11px] text-zinc-500">Total Members Verified</div>
              <div className="font-display font-bold text-3xl tabular-nums text-emerald-500 mt-1">
                {verifyCfg.verified_count.toLocaleString()}
              </div>
              <div className="text-[11px] text-zinc-400 mt-1">
                Automatic channel unlock · No role setup needed
              </div>
            </div>
            <div className="space-y-2">
              <label className="block text-xs font-medium">Post Verification Panel</label>
              <ChannelSelect value={verifyPanelCh} onChange={setVerifyPanelCh} />
              <button
                type="button"
                disabled={saving || !verifyPanelCh.trim()}
                onClick={async () => {
                  setSaving(true);
                  try {
                    const r = await apiRequest<{ channelName: string }>('/api/extras/verify/post-panel', {
                      method: 'POST',
                      token,
                      body: { channel_id: verifyPanelCh },
                      onUnauthorized,
                    });
                    ok(`Verification panel posted to #${r.channelName}.`);
                  } catch (e) {
                    fail(e, 'Failed to post verification panel.');
                  } finally {
                    setSaving(false);
                  }
                }}
                className={PRIMARY_BTN}
              >
                <Send className="w-3.5 h-3.5" />
                <span>Post Verify Panel to Discord</span>
              </button>
            </div>
            <div className="pt-3 border-t border-zinc-100 dark:border-white/[0.06] space-y-2">
              <div className="text-[11px] text-zinc-500">
                Optional: hide other channels from new members until they click <strong>Verify Me</strong> (staff/private channels are untouched).
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={saving || !verifyPanelCh.trim()}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      const r = await apiRequest<{ updated: number; verifyChannelName: string }>(
                        '/api/extras/verify/lock',
                        {
                          method: 'POST',
                          token,
                          body: { channel_id: verifyPanelCh, lock: true },
                          onUnauthorized,
                        }
                      );
                      ok(`Locked ${r.updated} channel(s) until verified in #${r.verifyChannelName}.`);
                    } catch (e) {
                      fail(e, 'Failed to lock channels.');
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className={GHOST_BTN}
                >
                  <Lock className="w-3 h-3" />
                  <span>Lock Channels</span>
                </button>
                <button
                  type="button"
                  disabled={saving || !verifyPanelCh.trim()}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      const r = await apiRequest<{ updated: number }>('/api/extras/verify/lock', {
                        method: 'POST',
                        token,
                        body: { channel_id: verifyPanelCh, lock: false },
                        onUnauthorized,
                      });
                      ok(`Unlocked ${r.updated} channel(s) for everyone.`);
                    } catch (e) {
                      fail(e, 'Failed to unlock channels.');
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className={GHOST_BTN}
                >
                  <Unlock className="w-3 h-3" />
                  <span>Unlock All</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 5. SUGGESTIONS */}
      {sub === 'suggestions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-4 space-y-3.5 ${CARD_CLS}`}>
            <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              <div>
                <h3 className="font-display font-semibold text-sm">Suggestion Box</h3>
                <p className="text-[11px] text-zinc-500">Discord: <span className="font-mono">/suggest · !suggest</span></p>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={sugCfg.enabled}
                  onChange={(e) => setSugCfg({ ...sugCfg, enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>On</span>
              </label>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Suggestions Channel</label>
              <ChannelSelect
                value={sugCfg.channel_id}
                onChange={(v) => setSugCfg({ ...sugCfg, channel_id: v })}
                emptyLabel="Auto-detect #suggestions (or current channel)"
              />
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  const r = await apiRequest<{ suggestionConfig: SuggestionConfig }>('/api/extras/suggestions/config', {
                    method: 'PUT',
                    token,
                    body: sugCfg,
                    onUnauthorized,
                  });
                  setSugCfg(r.suggestionConfig);
                  ok('Suggestion settings saved.');
                } catch (e) {
                  fail(e, 'Failed to save settings.');
                } finally {
                  setSaving(false);
                }
              }}
              className={PRIMARY_BTN}
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Settings</span>
            </button>
          </div>

          <div className={`lg:col-span-8 space-y-3 ${CARD_CLS}`}>
            <h3 className="font-display font-semibold text-sm pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              Member Suggestions ({suggestions.length})
            </h3>
            {suggestions.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">No suggestions yet.</p>
            ) : (
              <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                {suggestions.map((s) => (
                  <div
                    key={s.id}
                    className="p-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06] space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        #{s.number} · {s.author_tag}{' '}
                        <span className="font-normal text-zinc-500">
                          (👍 {s.upvotes} · 👎 {s.downvotes}) · <strong className="uppercase text-[10px]">{s.status}</strong>
                        </span>
                      </span>
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await apiRequest<{ suggestions: SuggestionItem[] }>(
                              `/api/extras/suggestions/${s.id}/status`,
                              { method: 'POST', token, body: { status: 'approved' }, onUnauthorized }
                            );
                            setSuggestions(r.suggestions);
                          }}
                          className="px-2 py-0.5 rounded bg-emerald-600 text-white cursor-pointer"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await apiRequest<{ suggestions: SuggestionItem[] }>(
                              `/api/extras/suggestions/${s.id}/status`,
                              { method: 'POST', token, body: { status: 'denied' }, onUnauthorized }
                            );
                            setSuggestions(r.suggestions);
                          }}
                          className="px-2 py-0.5 rounded bg-red-600 text-white cursor-pointer"
                        >
                          Deny
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await apiRequest<{ suggestions: SuggestionItem[] }>(
                              `/api/extras/suggestions/${s.id}`,
                              { method: 'DELETE', token, onUnauthorized }
                            );
                            setSuggestions(r.suggestions);
                          }}
                          className="text-zinc-400 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap">{s.content}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6. SCHEDULED ANNOUNCEMENTS & REMINDERS */}
      {sub === 'reminders' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                const r = await apiRequest<{ reminders: ReminderItem[] }>('/api/extras/reminders', {
                  method: 'POST',
                  token,
                  body: {
                    target_type: 'channel',
                    channel_id: remChannelId,
                    title: remTitle,
                    message: remMessage,
                    delay: remDelay,
                    interval_minutes: remRepeatMins,
                  },
                  onUnauthorized,
                });
                setReminders(r.reminders);
                setRemTitle('');
                setRemMessage('');
                ok('Scheduled announcement / reminder created!');
              } catch (err) {
                fail(err, 'Failed to schedule reminder.');
              } finally {
                setSaving(false);
              }
            }}
            className={`lg:col-span-5 space-y-3 ${CARD_CLS}`}
          >
            <div className="pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              <h3 className="font-display font-semibold text-sm">Schedule Announcement / Reminder</h3>
              <p className="text-[11px] text-zinc-500">
                Also works in Discord: <span className="font-mono">/remind time:1h message:...</span>
              </p>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Discord Channel</label>
              <ChannelSelect value={remChannelId} onChange={setRemChannelId} />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Title (optional)</label>
              <input
                type="text"
                value={remTitle}
                onChange={(e) => setRemTitle(e.target.value)}
                placeholder="e.g. Daily Check-In"
                className={INPUT_CLS}
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Send In (e.g. 10m, 2h, 1d)</label>
                <input
                  type="text"
                  value={remDelay}
                  onChange={(e) => setRemDelay(e.target.value)}
                  required
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Repeat Every (mins, 0 = once)</label>
                <input
                  type="number"
                  min={0}
                  max={43200}
                  value={remRepeatMins}
                  onChange={(e) => setRemRepeatMins(Number(e.target.value))}
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Message</label>
              <textarea
                rows={3}
                value={remMessage}
                onChange={(e) => setRemMessage(e.target.value)}
                placeholder="Write the reminder or recurring announcement..."
                required
                className={INPUT_CLS}
              />
            </div>
            <button type="submit" disabled={saving || !remChannelId.trim() || !remMessage.trim()} className={PRIMARY_BTN}>
              <Bell className="w-3.5 h-3.5" />
              <span>Schedule to Channel</span>
            </button>
          </form>

          <div className={`lg:col-span-7 space-y-3 ${CARD_CLS}`}>
            <h3 className="font-display font-semibold text-sm pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              Scheduled Jobs &amp; Reminders ({reminders.length})
            </h3>
            {reminders.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">No reminders scheduled yet.</p>
            ) : (
              <div className="space-y-2">
                {reminders.map((r) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06] flex items-start justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] text-zinc-500">[{r.id}]</span>
                        <span>{r.title || (r.interval_minutes > 0 ? 'Scheduled Announcement' : 'Reminder')}</span>
                        <span className={r.enabled ? 'text-emerald-500 text-[11px]' : 'text-zinc-400 text-[11px]'}>
                          · {r.enabled ? 'Active' : 'Sent'}
                        </span>
                      </div>
                      <p className="text-zinc-600 dark:text-zinc-300 mt-1 whitespace-pre-wrap">{r.message}</p>
                      <div className="text-[11px] text-zinc-400 mt-1">
                        {r.target_type === 'dm' ? `DM to ${r.user_tag}` : formatChannelName(r.channel_id)} · Next:{' '}
                        {new Date(r.next_run_at).toLocaleString()}
                        {r.interval_minutes > 0 ? ` · Every ${r.interval_minutes}m` : ''} · Sent {r.run_count}x
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {r.interval_minutes > 0 && (
                        <input
                          type="checkbox"
                          checked={r.enabled}
                          onChange={async (e) => {
                            const res = await apiRequest<{ reminders: ReminderItem[] }>(
                              `/api/extras/reminders/${r.id}`,
                              { method: 'PATCH', token, body: { enabled: e.target.checked }, onUnauthorized }
                            );
                            setReminders(res.reminders);
                          }}
                          className="w-4 h-4 accent-[#5865F2] cursor-pointer"
                        />
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await apiRequest<{ reminders: ReminderItem[] }>(
                            `/api/extras/reminders/${r.id}`,
                            { method: 'DELETE', token, onUnauthorized }
                          );
                          setReminders(res.reminders);
                        }}
                        className="text-zinc-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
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
