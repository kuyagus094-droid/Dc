import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardList,
  Flag,
  Hash,
  MessageSquarePlus,
  Mic,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { BotStatus, GuildMetadataItem } from '../types';

type SuiteTab = 'reports' | 'applications' | 'vouches' | 'channels' | 'counting' | 'booster' | 'voicetime';

interface SuiteConfig {
  report_channel_id: string;
  apply_enabled: boolean;
  apply_channel_id: string;
  apply_panel_title: string;
  apply_panel_desc: string;
  apply_roles: string;
  vouch_enabled: boolean;
  vouch_cooldown_mins: number;
  counting_enabled: boolean;
  counting_channel_id: string;
  counting_current: number;
  counting_high_score: number;
  counting_last_user_id: string;
  booster_enabled: boolean;
  booster_channel_id: string;
  booster_message: string;
  voicetime_enabled: boolean;
  voicetime_xp_per_min: number;
  media_only_channels: string[];
  auto_thread_channels: string[];
}

interface ReportItem {
  id: string;
  reporter_tag: string;
  target_tag: string;
  reason: string;
  channel_id: string;
  status: 'open' | 'warned' | 'muted' | 'dismissed';
  action_taken: string;
  staff_tag: string;
  created_at: string;
}

interface AppItem {
  id: string;
  user_tag: string;
  role_applied: string;
  age_tz: string;
  experience: string;
  reason: string;
  status: 'pending' | 'accepted' | 'rejected';
  staff_tag: string;
  created_at: string;
}

interface VouchItem {
  id: number;
  from_user_tag: string;
  to_user_tag: string;
  comment: string;
  created_at: string;
}

interface VouchLeader {
  to_user_id: string;
  to_user_tag: string;
  count: number;
}

interface VoiceLeader {
  guild_id: string;
  user_id: string;
  user_tag: string;
  total_seconds: number;
  sessions: number;
  active_seconds: number;
}

interface SuiteOverview {
  guilds: GuildMetadataItem[];
  config: SuiteConfig;
  reports: ReportItem[];
  applications: AppItem[];
  vouchLeaderboard: VouchLeader[];
  recentVouches: VouchItem[];
  voiceLeaderboard: VoiceLeader[];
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

function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const parts: string[] = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0) parts.push(`${h}h`);
  if (m > 0) parts.push(`${m}m`);
  if (parts.length === 0) parts.push(`${r}s`);
  return parts.join(' ');
}

export const CommunitySuitePanel: React.FC<Props> = ({ token, botStatus, onUnauthorized }) => {
  const [sub, setSub] = useState<SuiteTab>('reports');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [guilds, setGuilds] = useState<GuildMetadataItem[]>([]);
  const [cfg, setCfg] = useState<SuiteConfig>({
    report_channel_id: '',
    apply_enabled: true,
    apply_channel_id: '',
    apply_panel_title: 'Staff Applications',
    apply_panel_desc: 'Interested in helping moderate and grow our community? Click **Apply Now** below!',
    apply_roles: 'Moderator, Helper, Event Host',
    vouch_enabled: true,
    vouch_cooldown_mins: 60,
    counting_enabled: true,
    counting_channel_id: '',
    counting_current: 0,
    counting_high_score: 0,
    counting_last_user_id: '',
    booster_enabled: true,
    booster_channel_id: '',
    booster_message: 'Thank you {user} for boosting **{server}**! We now have **{boosts}** server boost(s)! 💜',
    voicetime_enabled: true,
    voicetime_xp_per_min: 2,
    media_only_channels: [],
    auto_thread_channels: [],
  });
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [apps, setApps] = useState<AppItem[]>([]);
  const [vouchLb, setVouchLb] = useState<VouchLeader[]>([]);
  const [vouches, setVouches] = useState<VouchItem[]>([]);
  const [voiceLb, setVoiceLb] = useState<VoiceLeader[]>([]);

  const [applyPanelCh, setApplyPanelCh] = useState('');
  const [mediaPickCh, setMediaPickCh] = useState('');
  const [threadPickCh, setThreadPickCh] = useState('');
  const [boostTestCh, setBoostTestCh] = useState('');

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

  const formatCh = (id: string) => {
    const found = allChannels.find((c) => c.id === id);
    return found ? `#${found.name}` : id ? `Channel (${id})` : 'Auto-detect';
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
      const data = await apiRequest<SuiteOverview>('/api/suite/overview', { token, onUnauthorized });
      setGuilds(data.guilds || []);
      setCfg(data.config);
      setReports(data.reports || []);
      setApps(data.applications || []);
      setVouchLb(data.vouchLeaderboard || []);
      setVouches(data.recentVouches || []);
      setVoiceLb(data.voiceLeaderboard || []);

      const flat = (data.guilds || []).flatMap((g) => g.channels.map((c) => ({ id: c.id, name: c.name })));
      if (flat.length > 0) {
        setApplyPanelCh((p) => p || pickSmart(flat, ['apply', 'applications', 'announcements', 'general']));
        setMediaPickCh((p) => p || pickSmart(flat, ['memes', 'media', 'selfies', 'pics', 'clips']));
        setThreadPickCh((p) => p || pickSmart(flat, ['showcase', 'memes', 'art', 'questions', 'help']));
        setBoostTestCh((p) => p || data.config.booster_channel_id || pickSmart(flat, ['boosts', 'boost', 'announcements', 'general']));
      }
    } catch (err) {
      fail(err, 'Failed to load Community Plus features.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [token, botStatus?.connected]);

  const saveCfg = async (patch: Partial<SuiteConfig>, msg = 'Settings saved.') => {
    setSaving(true);
    try {
      const res = await apiRequest<{ config: SuiteConfig }>('/api/suite/config', {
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

  const subTabs: Array<{ id: SuiteTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'reports', label: 'Reports', icon: Flag },
    { id: 'applications', label: 'Staff Apps', icon: ClipboardList },
    { id: 'vouches', label: 'Vouches', icon: Star },
    { id: 'channels', label: 'Media & Threads', icon: Camera },
    { id: 'counting', label: 'Counting', icon: Hash },
    { id: 'booster', label: 'Booster Alerts', icon: Sparkles },
    { id: 'voicetime', label: 'Voice Time', icon: Mic },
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

      {/* 1. SILENT MEMBER REPORTS */}
      {sub === 'reports' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-4 space-y-3.5 ${CARD_CLS}`}>
            <div className="pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              <h3 className="font-display font-semibold text-sm">Silent Member Reports</h3>
              <p className="text-[11px] text-zinc-500">Discord: <span className="font-mono">/report · !report</span></p>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Staff Report Channel</label>
              <ChannelSelect
                value={cfg.report_channel_id}
                onChange={(v) => setCfg({ ...cfg, report_channel_id: v })}
                emptyLabel="Auto-detect #reports / #mod-log / #staff"
              />
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => saveCfg({ report_channel_id: cfg.report_channel_id }, 'Report channel saved.')}
              className={PRIMARY_BTN}
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Channel</span>
            </button>
          </div>

          <div className={`lg:col-span-8 space-y-3 ${CARD_CLS}`}>
            <h3 className="font-display font-semibold text-sm pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              Submitted Reports ({reports.length})
            </h3>
            {reports.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">No member reports yet.</p>
            ) : (
              <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                {reports.map((r) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06] space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        <span className="font-mono text-[11px] text-zinc-500">{r.id}</span> · {r.target_tag}{' '}
                        <span className="font-normal text-zinc-500">reported by {r.reporter_tag}</span> ·{' '}
                        <span className={r.status === 'open' ? 'text-red-500 uppercase text-[10px]' : 'text-emerald-500 uppercase text-[10px]'}>
                          {r.status}
                        </span>
                      </span>
                      <div className="flex items-center gap-1.5 text-[11px]">
                        {r.status === 'open' && (
                          <>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={async () => {
                                setSaving(true);
                                try {
                                  const res = await apiRequest<{ reports: ReportItem[]; note: string }>(
                                    `/api/suite/reports/${r.id}/resolve`,
                                    { method: 'POST', token, body: { action: 'warned' }, onUnauthorized }
                                  );
                                  setReports(res.reports);
                                  ok(`${r.id}: ${res.note}`);
                                } catch (e) {
                                  fail(e, 'Failed to warn user.');
                                } finally {
                                  setSaving(false);
                                }
                              }}
                              className="px-2 py-0.5 rounded bg-amber-600 text-white cursor-pointer"
                            >
                              Warn
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={async () => {
                                setSaving(true);
                                try {
                                  const res = await apiRequest<{ reports: ReportItem[]; note: string }>(
                                    `/api/suite/reports/${r.id}/resolve`,
                                    { method: 'POST', token, body: { action: 'muted' }, onUnauthorized }
                                  );
                                  setReports(res.reports);
                                  ok(`${r.id}: ${res.note}`);
                                } catch (e) {
                                  fail(e, 'Failed to mute user.');
                                } finally {
                                  setSaving(false);
                                }
                              }}
                              className="px-2 py-0.5 rounded bg-red-600 text-white cursor-pointer"
                            >
                              Mute 10m
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={async () => {
                                setSaving(true);
                                try {
                                  const res = await apiRequest<{ reports: ReportItem[] }>(
                                    `/api/suite/reports/${r.id}/resolve`,
                                    { method: 'POST', token, body: { action: 'dismissed' }, onUnauthorized }
                                  );
                                  setReports(res.reports);
                                } catch (e) {
                                  fail(e, 'Failed to dismiss.');
                                } finally {
                                  setSaving(false);
                                }
                              }}
                              className="px-2 py-0.5 rounded bg-zinc-600 text-white cursor-pointer"
                            >
                              Dismiss
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await apiRequest<{ reports: ReportItem[] }>(
                              `/api/suite/reports/${r.id}`,
                              { method: 'DELETE', token, onUnauthorized }
                            );
                            setReports(res.reports);
                          }}
                          className="text-zinc-400 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap">{r.reason}</p>
                    <div className="text-[11px] text-zinc-400">
                      {formatCh(r.channel_id)} · {new Date(r.created_at).toLocaleString()}
                      {r.action_taken ? ` · ${r.action_taken} (${r.staff_tag})` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. STAFF APPLICATIONS */}
      {sub === 'applications' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-5 space-y-3 ${CARD_CLS}`}>
            <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              <div>
                <h3 className="font-display font-semibold text-sm">Staff Application Form</h3>
                <p className="text-[11px] text-zinc-500">Discord: <span className="font-mono">/apply · !apply</span></p>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.apply_enabled}
                  onChange={(e) => setCfg({ ...cfg, apply_enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>Open</span>
              </label>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Staff Review Channel</label>
              <ChannelSelect
                value={cfg.apply_channel_id}
                onChange={(v) => setCfg({ ...cfg, apply_channel_id: v })}
                emptyLabel="Auto-detect #applications / #staff / #mod-log"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Open Positions</label>
              <input
                type="text"
                value={cfg.apply_roles}
                onChange={(e) => setCfg({ ...cfg, apply_roles: e.target.value })}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Panel Title</label>
              <input
                type="text"
                value={cfg.apply_panel_title}
                onChange={(e) => setCfg({ ...cfg, apply_panel_title: e.target.value })}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Panel Description</label>
              <textarea
                rows={2}
                value={cfg.apply_panel_desc}
                onChange={(e) => setCfg({ ...cfg, apply_panel_desc: e.target.value })}
                className={INPUT_CLS}
              />
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                saveCfg(
                  {
                    apply_enabled: cfg.apply_enabled,
                    apply_channel_id: cfg.apply_channel_id,
                    apply_roles: cfg.apply_roles,
                    apply_panel_title: cfg.apply_panel_title,
                    apply_panel_desc: cfg.apply_panel_desc,
                  },
                  'Application settings saved.'
                )
              }
              className={PRIMARY_BTN}
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Settings</span>
            </button>
            <div className="pt-3 border-t border-zinc-100 dark:border-white/[0.06] space-y-2">
              <label className="block text-[11px] font-medium text-zinc-500">Post Apply Button Panel</label>
              <div className="flex gap-2">
                <div className="flex-1">
                  <ChannelSelect value={applyPanelCh} onChange={setApplyPanelCh} />
                </div>
                <button
                  type="button"
                  disabled={saving || !applyPanelCh}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      const r = await apiRequest<{ channelName: string }>('/api/suite/applications/post-panel', {
                        method: 'POST',
                        token,
                        body: { channel_id: applyPanelCh },
                        onUnauthorized,
                      });
                      ok(`Application panel posted to #${r.channelName}.`);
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
              Applications ({apps.length})
            </h3>
            {apps.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">No staff applications yet.</p>
            ) : (
              <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                {apps.map((a) => (
                  <div
                    key={a.id}
                    className="p-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06] space-y-1.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        <span className="font-mono text-[11px] text-zinc-500">{a.id}</span> · {a.user_tag}{' '}
                        <span className="font-normal text-zinc-500">({a.role_applied})</span> ·{' '}
                        <span
                          className={
                            a.status === 'accepted'
                              ? 'text-emerald-500 uppercase text-[10px]'
                              : a.status === 'rejected'
                                ? 'text-red-500 uppercase text-[10px]'
                                : 'text-amber-500 uppercase text-[10px]'
                          }
                        >
                          {a.status}
                        </span>
                      </span>
                      <div className="flex items-center gap-1.5 text-[11px]">
                        {a.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={async () => {
                                setSaving(true);
                                try {
                                  const r = await apiRequest<{ applications: AppItem[]; dmSent: boolean }>(
                                    `/api/suite/applications/${a.id}/review`,
                                    { method: 'POST', token, body: { decision: 'accepted' }, onUnauthorized }
                                  );
                                  setApps(r.applications);
                                  ok(`Accepted ${a.user_tag}${r.dmSent ? ' & sent DM.' : '.'}`);
                                } catch (e) {
                                  fail(e, 'Failed to accept.');
                                } finally {
                                  setSaving(false);
                                }
                              }}
                              className="px-2 py-0.5 rounded bg-emerald-600 text-white cursor-pointer"
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={async () => {
                                setSaving(true);
                                try {
                                  const r = await apiRequest<{ applications: AppItem[]; dmSent: boolean }>(
                                    `/api/suite/applications/${a.id}/review`,
                                    { method: 'POST', token, body: { decision: 'rejected' }, onUnauthorized }
                                  );
                                  setApps(r.applications);
                                  ok(`Rejected ${a.user_tag}${r.dmSent ? ' & sent DM.' : '.'}`);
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
                            const r = await apiRequest<{ applications: AppItem[] }>(
                              `/api/suite/applications/${a.id}`,
                              { method: 'DELETE', token, onUnauthorized }
                            );
                            setApps(r.applications);
                          }}
                          className="text-zinc-400 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="text-[11px] text-zinc-500">Age / Schedule: {a.age_tz}</div>
                    <p className="text-zinc-700 dark:text-zinc-300"><strong>Exp:</strong> {a.experience}</p>
                    <p className="text-zinc-700 dark:text-zinc-300"><strong>Why:</strong> {a.reason}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. VOUCH / REPUTATION */}
      {sub === 'vouches' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-5 space-y-3.5 ${CARD_CLS}`}>
            <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              <div>
                <h3 className="font-display font-semibold text-sm">Vouch / Reputation</h3>
                <p className="text-[11px] text-zinc-500">Discord: <span className="font-mono">/vouch · !rep</span></p>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.vouch_enabled}
                  onChange={(e) => setCfg({ ...cfg, vouch_enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>On</span>
              </label>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Cooldown per pair (minutes, 0 = none)</label>
              <input
                type="number"
                min={0}
                max={10080}
                value={cfg.vouch_cooldown_mins}
                onChange={(e) => setCfg({ ...cfg, vouch_cooldown_mins: Number(e.target.value) })}
                className={`${INPUT_CLS} font-mono tabular-nums`}
              />
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                saveCfg(
                  { vouch_enabled: cfg.vouch_enabled, vouch_cooldown_mins: cfg.vouch_cooldown_mins },
                  'Vouch settings saved.'
                )
              }
              className={PRIMARY_BTN}
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Settings</span>
            </button>

            <div className="pt-3 border-t border-zinc-100 dark:border-white/[0.06] space-y-2">
              <div className="text-xs font-semibold">Top Vouched Members</div>
              {vouchLb.length === 0 ? (
                <p className="text-[11px] text-zinc-500">No vouches yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {vouchLb.map((v, i) => (
                    <div key={v.to_user_id} className="flex items-center justify-between text-xs py-1 px-2 rounded-lg bg-zinc-50 dark:bg-[#0D0E11]">
                      <span><strong>#{i + 1}</strong> {v.to_user_tag}</span>
                      <span className="font-mono font-semibold text-amber-500">{v.count} ⭐</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className={`lg:col-span-7 space-y-3 ${CARD_CLS}`}>
            <h3 className="font-display font-semibold text-sm pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              Recent Vouches ({vouches.length})
            </h3>
            {vouches.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">No vouch reviews yet.</p>
            ) : (
              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                {vouches.map((v) => (
                  <div
                    key={v.id}
                    className="p-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06] flex items-start justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-semibold">
                        {v.from_user_tag} → <span className="text-amber-500">{v.to_user_tag}</span>
                      </div>
                      <p className="text-zinc-600 dark:text-zinc-300 mt-0.5">"{v.comment}"</p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await apiRequest<{ recentVouches: VouchItem[]; vouchLeaderboard: VouchLeader[] }>(
                          `/api/suite/vouches/${v.id}`,
                          { method: 'DELETE', token, onUnauthorized }
                        );
                        setVouches(r.recentVouches);
                        setVouchLb(r.vouchLeaderboard);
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

      {/* 4 & 5. MEDIA-ONLY & AUTO-THREAD CHANNELS */}
      {sub === 'channels' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className={`${CARD_CLS} space-y-3.5`}>
            <div className="pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              <h3 className="font-display font-semibold text-sm flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-[#5865F2]" />
                <span>Media-Only Channels</span>
              </h3>
              <p className="text-[11px] text-zinc-500">
                Auto-deletes plain text without images/videos/GIFs (admins exempt). Discord: <span className="font-mono">/mediaonly</span>
              </p>
            </div>
            <div className="flex gap-2">
              <div className="flex-1">
                <ChannelSelect value={mediaPickCh} onChange={setMediaPickCh} />
              </div>
              <button
                type="button"
                disabled={saving || !mediaPickCh}
                onClick={async () => {
                  setSaving(true);
                  try {
                    const r = await apiRequest<{ config: SuiteConfig }>('/api/suite/channel-rule', {
                      method: 'POST',
                      token,
                      body: { mode: 'media_only', channel_id: mediaPickCh, enabled: true },
                      onUnauthorized,
                    });
                    setCfg(r.config);
                    ok(`Enabled Media-Only for ${formatCh(mediaPickCh)}.`);
                  } catch (e) {
                    fail(e, 'Failed to add channel.');
                  } finally {
                    setSaving(false);
                  }
                }}
                className={PRIMARY_BTN}
              >
                <span>Add</span>
              </button>
            </div>
            {cfg.media_only_channels.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 text-center">No Media-Only channels active.</p>
            ) : (
              <div className="space-y-1.5">
                {cfg.media_only_channels.map((id) => (
                  <div key={id} className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] text-xs">
                    <span className="font-medium">{formatCh(id)}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await apiRequest<{ config: SuiteConfig }>('/api/suite/channel-rule', {
                          method: 'POST',
                          token,
                          body: { mode: 'media_only', channel_id: id, enabled: false },
                          onUnauthorized,
                        });
                        setCfg(r.config);
                      }}
                      className="text-zinc-400 hover:text-red-500 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className={`${CARD_CLS} space-y-3.5`}>
            <div className="pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              <h3 className="font-display font-semibold text-sm flex items-center gap-1.5">
                <MessageSquarePlus className="w-4 h-4 text-[#5865F2]" />
                <span>Auto-Thread Channels</span>
              </h3>
              <p className="text-[11px] text-zinc-500">
                Automatically creates a discussion thread under every new message. Discord: <span className="font-mono">/autothread</span>
              </p>
            </div>
            <div className="flex gap-2">
              <div className="flex-1">
                <ChannelSelect value={threadPickCh} onChange={setThreadPickCh} />
              </div>
              <button
                type="button"
                disabled={saving || !threadPickCh}
                onClick={async () => {
                  setSaving(true);
                  try {
                    const r = await apiRequest<{ config: SuiteConfig }>('/api/suite/channel-rule', {
                      method: 'POST',
                      token,
                      body: { mode: 'auto_thread', channel_id: threadPickCh, enabled: true },
                      onUnauthorized,
                    });
                    setCfg(r.config);
                    ok(`Enabled Auto-Thread for ${formatCh(threadPickCh)}.`);
                  } catch (e) {
                    fail(e, 'Failed to add channel.');
                  } finally {
                    setSaving(false);
                  }
                }}
                className={PRIMARY_BTN}
              >
                <span>Add</span>
              </button>
            </div>
            {cfg.auto_thread_channels.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 text-center">No Auto-Thread channels active.</p>
            ) : (
              <div className="space-y-1.5">
                {cfg.auto_thread_channels.map((id) => (
                  <div key={id} className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] text-xs">
                    <span className="font-medium">{formatCh(id)}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await apiRequest<{ config: SuiteConfig }>('/api/suite/channel-rule', {
                          method: 'POST',
                          token,
                          body: { mode: 'auto_thread', channel_id: id, enabled: false },
                          onUnauthorized,
                        });
                        setCfg(r.config);
                      }}
                      className="text-zinc-400 hover:text-red-500 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6. COUNTING GAME */}
      {sub === 'counting' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-6 space-y-3.5 ${CARD_CLS}`}>
            <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              <div>
                <h3 className="font-display font-semibold text-sm">Counting Game Channel</h3>
                <p className="text-[11px] text-zinc-500">Discord: <span className="font-mono">/counting · !count</span></p>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.counting_enabled}
                  onChange={(e) => setCfg({ ...cfg, counting_enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>On</span>
              </label>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Counting Channel</label>
              <ChannelSelect
                value={cfg.counting_channel_id}
                onChange={(v) => setCfg({ ...cfg, counting_channel_id: v })}
                emptyLabel="Select a channel for counting (e.g. #counting)..."
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  saveCfg(
                    { counting_enabled: cfg.counting_enabled, counting_channel_id: cfg.counting_channel_id },
                    'Counting channel saved.'
                  )
                }
                className={PRIMARY_BTN}
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Settings</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  try {
                    const r = await apiRequest<{ config: SuiteConfig }>('/api/suite/counting/reset', {
                      method: 'POST',
                      token,
                      onUnauthorized,
                    });
                    setCfg(r.config);
                    ok('Current count reset to 0.');
                  } catch (e) {
                    fail(e, 'Failed to reset count.');
                  } finally {
                    setSaving(false);
                  }
                }}
                className={GHOST_BTN}
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Count</span>
              </button>
            </div>
          </div>

          <div className={`lg:col-span-6 grid grid-cols-2 gap-3 ${CARD_CLS}`}>
            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06]">
              <div className="text-[11px] text-zinc-500">Current Count</div>
              <div className="font-display font-bold text-3xl tabular-nums text-[#5865F2] mt-1">
                {cfg.counting_current.toLocaleString()}
              </div>
              <div className="text-[11px] text-zinc-400 mt-1">Next number: {cfg.counting_current + 1}</div>
            </div>
            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06]">
              <div className="text-[11px] text-zinc-500">Server High Score</div>
              <div className="font-display font-bold text-3xl tabular-nums text-emerald-500 mt-1">
                {cfg.counting_high_score.toLocaleString()}
              </div>
              <div className="text-[11px] text-zinc-400 mt-1">All-time best streak</div>
            </div>
          </div>
        </div>
      )}

      {/* 7. BOOSTER THANK-YOU ALERTS */}
      {sub === 'booster' && (
        <div className={`${CARD_CLS} max-w-2xl space-y-3.5`}>
          <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
            <div>
              <h3 className="font-display font-semibold text-sm">Booster Thank-You Alert</h3>
              <p className="text-[11px] text-zinc-500">Discord: <span className="font-mono">/booster · !boosts</span></p>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.booster_enabled}
                onChange={(e) => setCfg({ ...cfg, booster_enabled: e.target.checked })}
                className="w-4 h-4 accent-[#5865F2]"
              />
              <span>On</span>
            </label>
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">Announcement Channel</label>
            <ChannelSelect
              value={cfg.booster_channel_id}
              onChange={(v) => setCfg({ ...cfg, booster_channel_id: v })}
              emptyLabel="Auto-detect #boosts / #announcements / #general"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">
              Thank-You Message ({'{user}'}, {'{server}'}, {'{boosts}'}, {'{tier}'})
            </label>
            <textarea
              rows={3}
              value={cfg.booster_message}
              onChange={(e) => setCfg({ ...cfg, booster_message: e.target.value })}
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
                    booster_enabled: cfg.booster_enabled,
                    booster_channel_id: cfg.booster_channel_id,
                    booster_message: cfg.booster_message,
                  },
                  'Booster alert settings saved.'
                )
              }
              className={PRIMARY_BTN}
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Settings</span>
            </button>
            <button
              type="button"
              disabled={saving || !(cfg.booster_channel_id || boostTestCh)}
              onClick={async () => {
                setSaving(true);
                try {
                  const r = await apiRequest<{ channelName: string }>('/api/suite/booster/test', {
                    method: 'POST',
                    token,
                    body: { channel_id: cfg.booster_channel_id || boostTestCh },
                    onUnauthorized,
                  });
                  ok(`Test booster card posted to #${r.channelName}.`);
                } catch (e) {
                  fail(e, 'Failed to send test alert.');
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

      {/* 8. VOICE TIME TRACKER */}
      {sub === 'voicetime' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-4 space-y-3.5 ${CARD_CLS}`}>
            <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100 dark:border-white/[0.06]">
              <div>
                <h3 className="font-display font-semibold text-sm">Voice Time Tracker</h3>
                <p className="text-[11px] text-zinc-500">Discord: <span className="font-mono">/voicetime · !vc</span></p>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.voicetime_enabled}
                  onChange={(e) => setCfg({ ...cfg, voicetime_enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>On</span>
              </label>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Bonus XP per Voice Minute (0 = off)</label>
              <input
                type="number"
                min={0}
                max={50}
                value={cfg.voicetime_xp_per_min}
                onChange={(e) => setCfg({ ...cfg, voicetime_xp_per_min: Number(e.target.value) })}
                className={`${INPUT_CLS} font-mono tabular-nums`}
              />
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                saveCfg(
                  {
                    voicetime_enabled: cfg.voicetime_enabled,
                    voicetime_xp_per_min: cfg.voicetime_xp_per_min,
                  },
                  'Voice tracker settings saved.'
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
              Voice Time Leaderboard ({voiceLb.length})
            </h3>
            {voiceLb.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">No voice sessions tracked yet. Join a VC in Discord!</p>
            ) : (
              <div className="space-y-1.5">
                {voiceLb.map((v, i) => (
                  <div
                    key={`${v.guild_id}:${v.user_id}`}
                    className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] text-xs"
                  >
                    <span className="font-medium">
                      <span className="font-mono text-zinc-400 mr-2">#{i + 1}</span>
                      {v.user_tag}
                      {v.active_seconds > 0 && (
                        <span className="ml-2 text-[10px] font-semibold text-emerald-500">LIVE</span>
                      )}
                    </span>
                    <span className="font-mono font-semibold text-[#5865F2] tabular-nums">
                      {fmtDuration(v.total_seconds)} <span className="text-zinc-400 font-normal">({v.sessions}x)</span>
                    </span>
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
