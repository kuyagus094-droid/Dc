import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Eye,
  FlaskConical,
  Image as ImageIcon,
  Plus,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserX,
  VolumeX,
  X,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { apiRequest } from '../lib/api';
import type {
  BotStatus,
  GuildModerationPermissionStatus,
  ModerationIncident,
  ModerationRulesConfig,
  ModerationStrike,
} from '../types';

interface ModerationViewProps {
  token: string;
  socket: Socket | null;
  botStatus: BotStatus | null;
  onUnauthorized: () => void;
}

interface DiscordChannelOption {
  id: string;
  name: string;
  guildId: string;
  guildName: string;
}

type ModerationTab = 'rules' | 'incidents' | 'lab';

function formatActionLabel(action: string, muteMinutes: number): {
  label: string;
  tone: 'amber' | 'red' | 'neutral';
} {
  if (action === 'ban') return { label: 'Banned', tone: 'red' };
  if (action.startsWith('mute_')) {
    return { label: `Muted ${muteMinutes || action.replace('mute_', '').replace('m', '')}m`, tone: 'red' };
  }
  if (action === 'warn_no_perm') return { label: 'Warned (No Mute Perm)', tone: 'amber' };
  if (action === 'delete_only') return { label: 'Deleted', tone: 'neutral' };
  return { label: 'Warning Issued', tone: 'amber' };
}

export const ModerationView: React.FC<ModerationViewProps> = ({
  token,
  socket,
  botStatus,
  onUnauthorized,
}) => {
  const [activeTab, setActiveTab] = useState<ModerationTab>('rules');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [postingRules, setPostingRules] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [rules, setRules] = useState<ModerationRulesConfig | null>(null);
  const [strikes, setStrikes] = useState<ModerationStrike[]>([]);
  const [incidents, setIncidents] = useState<ModerationIncident[]>([]);
  const [guildPermissions, setGuildPermissions] = useState<GuildModerationPermissionStatus[]>([]);
  const [channels, setChannels] = useState<DiscordChannelOption[]>([]);

  // Form states
  const [enabled, setEnabled] = useState(true);
  const [profanityEnabled, setProfanityEnabled] = useState(true);
  const [aiProfanityCheck, setAiProfanityCheck] = useState(true);
  const [exemptAdmins, setExemptAdmins] = useState(true);
  const [maxWarnings, setMaxWarnings] = useState(3);
  const [firstMuteMinutes, setFirstMuteMinutes] = useState(2);
  const [repeatMuteMinutes, setRepeatMuteMinutes] = useState(5);
  const [bannedWords, setBannedWords] = useState<string[]>([]);
  const [newWordInput, setNewWordInput] = useState('');

  const [nsfwImageEnabled, setNsfwImageEnabled] = useState(true);
  const [nsfwAction, setNsfwAction] = useState<'ban' | 'mute_then_ban' | 'timeout' | 'delete'>('mute_then_ban');
  const [modLogChannelId, setModLogChannelId] = useState('');
  const [rulesTitle, setRulesTitle] = useState('STRICT SERVER RULES & SACRED AI GUARD');
  const [rulesDescription, setRulesDescription] = useState('');
  const [postChannelId, setPostChannelId] = useState('');

  // Incidents filter state
  const [incidentSearch, setIncidentSearch] = useState('');
  const [ruleFilter, setRuleFilter] = useState<'all' | 'profanity' | 'nsfw_image'>('all');

  // Sacred AI Test Lab state
  const [testText, setTestText] = useState('');
  const [testUseAi, setTestUseAi] = useState(true);
  const [testingText, setTestingText] = useState(false);
  const [textResult, setTextResult] = useState<{
    flagged: boolean;
    matchedTerm: string;
    source: string;
    reason: string;
  } | null>(null);

  const [testImageUrl, setTestImageUrl] = useState('');
  const [testImagePreview, setTestImagePreview] = useState('');
  const [testImageMime, setTestImageMime] = useState('image/jpeg');
  const [testingImage, setTestingImage] = useState(false);
  const [imageResult, setImageResult] = useState<{
    isExplicitNsfw: boolean;
    category: string;
    confidence: number;
    reason: string;
    model: string;
    configuredAction: string;
  } | null>(null);

  const syncFormFromRules = (r: ModerationRulesConfig) => {
    setRules(r);
    setEnabled(r.enabled);
    setProfanityEnabled(r.profanity_enabled);
    setAiProfanityCheck(r.ai_profanity_check);
    setExemptAdmins(r.exempt_admins);
    setMaxWarnings(r.max_warnings);
    setFirstMuteMinutes(r.first_mute_minutes);
    setRepeatMuteMinutes(r.repeat_mute_minutes);
    setBannedWords(r.banned_words);
    setNsfwImageEnabled(r.nsfw_image_enabled);
    setNsfwAction(r.nsfw_action);
    setModLogChannelId(r.mod_log_channel_id);
    setRulesTitle(r.rules_title);
    setRulesDescription(r.rules_description);
  };

  useEffect(() => {
    setLoading(true);
    apiRequest<{
      rules: ModerationRulesConfig;
      strikes: ModerationStrike[];
      incidents: ModerationIncident[];
      guildPermissions?: GuildModerationPermissionStatus[];
    }>('/api/moderation', { token, onUnauthorized })
      .then((data) => {
        syncFormFromRules(data.rules);
        setStrikes(data.strikes || []);
        setIncidents(data.incidents || []);
        setGuildPermissions(data.guildPermissions || []);
      })
      .catch((err) => {
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Failed to load moderation rules.',
        });
      })
      .finally(() => setLoading(false));
  }, [token]);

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

  useEffect(() => {
    if (!socket) return;
    const onIncident = (entry: ModerationIncident) => {
      setIncidents((prev) => {
        if (prev.some((item) => item.id === entry.id)) return prev;
        return [entry, ...prev].slice(0, 200);
      });
    };
    const onStrikes = (updated: ModerationStrike[]) => {
      setStrikes(updated);
    };
    const onRules = (updated: ModerationRulesConfig) => {
      syncFormFromRules(updated);
    };
    socket.on('mod:incident', onIncident);
    socket.on('mod:strikes', onStrikes);
    socket.on('mod:rules', onRules);
    return () => {
      socket.off('mod:incident', onIncident);
      socket.off('mod:strikes', onStrikes);
      socket.off('mod:rules', onRules);
    };
  }, [socket]);

  const handleAddWords = () => {
    const incoming = newWordInput
      .split(/[,\n]+/)
      .map((w) => w.trim().toLowerCase())
      .filter((w) => w.length >= 2 && w.length <= 64);
    if (incoming.length === 0) return;
    setBannedWords((prev) => Array.from(new Set([...prev, ...incoming])));
    setNewWordInput('');
  };

  const handleRemoveWord = (word: string) => {
    setBannedWords((prev) => prev.filter((w) => w !== word));
  };

  const handleRestoreDefaultWords = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const data = await apiRequest<{ rules: ModerationRulesConfig }>('/api/moderation/rules/reset-words', {
        method: 'POST',
        token,
        onUnauthorized,
      });
      setBannedWords(data.rules.banned_words);
      setRules(data.rules);
      setFeedback({ type: 'success', text: 'Restored default Filipino, Bisaya, and English banned word list.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to restore word list.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const data = await apiRequest<{
        rules: ModerationRulesConfig;
        strikes: ModerationStrike[];
        incidents: ModerationIncident[];
      }>('/api/moderation/rules', {
        method: 'PUT',
        token,
        body: {
          enabled,
          profanity_enabled: profanityEnabled,
          ai_profanity_check: aiProfanityCheck,
          exempt_admins: exemptAdmins,
          max_warnings: Number(maxWarnings),
          first_mute_minutes: Number(firstMuteMinutes),
          repeat_mute_minutes: Number(repeatMuteMinutes),
          banned_words: bannedWords,
          nsfw_image_enabled: nsfwImageEnabled,
          nsfw_action: nsfwAction,
          mod_log_channel_id: modLogChannelId,
          rules_title: rulesTitle,
          rules_description: rulesDescription,
        },
        onUnauthorized,
      });
      syncFormFromRules(data.rules);
      setFeedback({ type: 'success', text: 'Strict Discord rules and Sacred AI moderation settings saved.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save rules.' });
    } finally {
      setSaving(false);
    }
  };

  const handlePostRulesToDiscord = async () => {
    setPostingRules(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ ok: boolean; channelName: string; guildName: string }>(
        '/api/moderation/post-rules',
        {
          method: 'POST',
          token,
          body: { channel_id: postChannelId || modLogChannelId },
          onUnauthorized,
        }
      );
      setFeedback({
        type: 'success',
        text: `Posted server rules embed to #${res.channelName} in ${res.guildName}.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to post rules to Discord.' });
    } finally {
      setPostingRules(false);
    }
  };

  const handleResetStrike = async (guildId: string, userId: string) => {
    setFeedback(null);
    try {
      const data = await apiRequest<{ ok: boolean; strikes: ModerationStrike[] }>(
        `/api/moderation/strikes/${encodeURIComponent(guildId)}/${encodeURIComponent(userId)}`,
        { method: 'DELETE', token, onUnauthorized }
      );
      setStrikes(data.strikes || []);
      setFeedback({ type: 'success', text: 'Cleared member warnings and lifted any active timeout.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to clear warnings.' });
    }
  };

  const handleClearAllStrikes = async () => {
    setFeedback(null);
    try {
      await apiRequest('/api/moderation/strikes', { method: 'DELETE', token, onUnauthorized });
      setStrikes([]);
      setFeedback({ type: 'success', text: 'Cleared all warning records.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to clear strikes.' });
    }
  };

  const handleClearIncidents = async () => {
    setFeedback(null);
    try {
      await apiRequest('/api/moderation/incidents', { method: 'DELETE', token, onUnauthorized });
      setIncidents([]);
      setFeedback({ type: 'success', text: 'Cleared moderation incident history.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to clear incidents.' });
    }
  };

  const handleTestText = async (sample?: string) => {
    const value = sample !== undefined ? sample : testText;
    if (sample !== undefined) setTestText(sample);
    if (!value.trim()) return;
    setTestingText(true);
    setTextResult(null);
    try {
      const res = await apiRequest<{
        flagged: boolean;
        matchedTerm: string;
        source: string;
        reason: string;
      }>('/api/moderation/test-text', {
        method: 'POST',
        token,
        body: { text: value, useAi: testUseAi },
        onUnauthorized,
      });
      setTextResult(res);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Text check failed.' });
    } finally {
      setTestingText(false);
    }
  };

  const handleImageFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 9 * 1024 * 1024) {
      setFeedback({ type: 'error', text: 'Test image must be smaller than 9 MB.' });
      return;
    }
    setTestImageMime(file.type || 'image/jpeg');
    setImageResult(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setTestImagePreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleTestImage = async () => {
    if (!testImageUrl.trim() && !testImagePreview) return;
    setTestingImage(true);
    setImageResult(null);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        isExplicitNsfw: boolean;
        category: string;
        confidence: number;
        reason: string;
        model: string;
        configuredAction: string;
      }>('/api/moderation/test-image', {
        method: 'POST',
        token,
        body: testImageUrl.trim()
          ? { imageUrl: testImageUrl.trim() }
          : { imageBase64: testImagePreview, mimeType: testImageMime },
        onUnauthorized,
      });
      setImageResult(res);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Sacred AI image scan failed.' });
    } finally {
      setTestingImage(false);
    }
  };

  const filteredIncidents = useMemo(() => {
    const q = incidentSearch.trim().toLowerCase();
    return incidents.filter((item) => {
      const matchesRule = ruleFilter === 'all' || item.rule_type === ruleFilter;
      const matchesSearch =
        !q ||
        item.user_tag.toLowerCase().includes(q) ||
        item.matched_term.toLowerCase().includes(q) ||
        item.reason.toLowerCase().includes(q) ||
        item.guild_name.toLowerCase().includes(q);
      return matchesRule && matchesSearch;
    });
  }, [incidents, incidentSearch, ruleFilter]);

  const profanityCount = incidents.filter((i) => i.rule_type === 'profanity').length;
  const nsfwCount = incidents.filter((i) => i.rule_type === 'nsfw_image').length;
  const mutedUsersCount = strikes.filter((s) => s.mute_count > 0).length;

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-28 rounded-2xl bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] animate-pulse"
            />
          ))}
        </div>
        <div className="h-80 rounded-2xl bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* KPI Overview Row */}
      <section className="grid grid-cols-1 min-[420px]:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="w-8 h-8 rounded-lg bg-[#5865F2]/12 text-[#5865F2] dark:text-[#7C88FF] flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <span className="font-mono tabular-nums text-[11px] text-zinc-500 dark:text-zinc-400">
              {maxWarnings}w · {firstMuteMinutes}m · {repeatMuteMinutes}m
            </span>
          </div>
          <p className="font-display font-bold fluid-kpi text-zinc-950 dark:text-white">
            {enabled ? 'Active' : 'Paused'}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">Auto-Moderation Guard</p>
        </div>

        <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="w-8 h-8 rounded-lg bg-amber-500/12 text-amber-500 dark:text-amber-400 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </span>
            <span className="font-mono tabular-nums text-[11px] text-zinc-500 dark:text-zinc-400">
              {mutedUsersCount} escalated
            </span>
          </div>
          <p className="font-display font-bold tabular-nums fluid-kpi text-zinc-950 dark:text-white">
            {strikes.length}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">Members with Warnings</p>
        </div>

        <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="w-8 h-8 rounded-lg bg-orange-500/12 text-orange-500 dark:text-orange-400 flex items-center justify-center">
              <VolumeX className="w-4 h-4" />
            </span>
            <span className="font-mono tabular-nums text-[11px] text-zinc-500 dark:text-zinc-400">
              {bannedWords.length} terms
            </span>
          </div>
          <p className="font-display font-bold tabular-nums fluid-kpi text-zinc-950 dark:text-white">
            {profanityCount}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">Profanity Violations</p>
        </div>

        <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="w-8 h-8 rounded-lg bg-red-500/12 text-red-500 dark:text-red-400 flex items-center justify-center">
              <Ban className="w-4 h-4" />
            </span>
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 capitalize">
              {nsfwImageEnabled ? `Sacred AI · ${nsfwAction}` : 'Paused'}
            </span>
          </div>
          <p className="font-display font-bold tabular-nums fluid-kpi text-zinc-950 dark:text-white">
            {nsfwCount}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">NSFW Media Blocked</p>
        </div>
      </section>

      {/* Sub-Navigation Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-200/70 dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setActiveTab('rules')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'rules'
                ? 'bg-white dark:bg-[#1E2028] text-zinc-900 dark:text-white shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Rules &amp; Filters</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('incidents')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'incidents'
                ? 'bg-white dark:bg-[#1E2028] text-zinc-900 dark:text-white shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            <UserX className="w-3.5 h-3.5" />
            <span>Warnings &amp; Incidents</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('lab')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'lab'
                ? 'bg-white dark:bg-[#1E2028] text-zinc-900 dark:text-white shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span>Sacred AI Test Lab</span>
          </button>
        </div>

        <div className="text-xs text-zinc-500 dark:text-zinc-400">
          Discord Commands: <code className="font-mono text-zinc-800 dark:text-zinc-200">/rules</code> ·{' '}
          <code className="font-mono text-zinc-800 dark:text-zinc-200">/warnings</code>
        </div>
      </div>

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

      {/* TAB 1: RULES & FILTERS */}
      {activeTab === 'rules' && (
        <form onSubmit={handleSaveRules} className="space-y-5">
          {/* Live Server Permission Check */}
          {guildPermissions.length > 0 && (
            <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display font-bold text-sm sm:text-base">
                  Connected Server Permissions &amp; Role Position
                </h2>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  Live check from Discord
                </span>
              </div>
              <div className="divide-y divide-zinc-100 dark:divide-white/[0.05] text-xs">
                {guildPermissions.map((g) => {
                  const lowPosition = g.botRolePosition < g.highestServerRolePosition;
                  const allPermsOk = g.manageMessages && g.moderateMembers && g.banMembers;
                  return (
                    <div key={g.guildId} className="py-3 first:pt-1 last:pb-1 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {g.guildName}
                        </span>
                        <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                          Bot Role: @{g.botRoleName} (pos {g.botRolePosition}/{g.highestServerRolePosition})
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span className={g.manageMessages ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                          Manage Messages: {g.manageMessages ? 'OK' : 'Missing'}
                        </span>
                        <span className={g.moderateMembers ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                          Timeout Members: {g.moderateMembers ? 'OK' : 'Missing'}
                        </span>
                        <span className={g.banMembers ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                          Ban Members: {g.banMembers ? 'OK' : 'Missing'}
                        </span>
                      </div>
                      {(!allPermsOk || lowPosition) && (
                        <p className="text-amber-600 dark:text-amber-400">
                          {!allPermsOk
                            ? 'Enable missing permissions on your bot role in Server Settings → Roles.'
                            : `Role "@${g.botRoleName}" is below "@${g.highestServerRoleName}". Drag "@${g.botRoleName}" above member roles in Server Settings → Roles so timeouts and bans work on members with roles.`}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Master Protection Card */}
          <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-zinc-100 dark:border-white/[0.06]">
              <div>
                <h2 className="font-display font-bold text-base sm:text-lg">
                  No-Profanity Filter &amp; 3-Warning Mute Escalation
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Deletes profanity automatically, issues 3 warnings, mutes 2 minutes at 3/3 warnings, and escalates repeat offenses to 5 minutes.
                </p>
              </div>
              <label className="min-h-[40px] inline-flex items-center gap-2.5 cursor-pointer select-none shrink-0">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span className="text-sm font-medium">Enable Auto-Moderation</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Warnings Before First Mute
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={maxWarnings}
                  onChange={(e) => setMaxWarnings(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono tabular-nums text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Mute at 3rd Warning (Minutes)
                </label>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={firstMuteMinutes}
                  onChange={(e) => setFirstMuteMinutes(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono tabular-nums text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Repeat Offense Mute (Minutes)
                </label>
                <input
                  type="number"
                  min={1}
                  max={10080}
                  value={repeatMuteMinutes}
                  onChange={(e) => setRepeatMuteMinutes(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono tabular-nums text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 sm:gap-x-6 sm:gap-y-2">
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none text-sm py-1">
                <input
                  type="checkbox"
                  checked={profanityEnabled}
                  onChange={(e) => setProfanityEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>Enable Profanity Filter</span>
              </label>

              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none text-sm py-1">
                <input
                  type="checkbox"
                  checked={aiProfanityCheck}
                  onChange={(e) => setAiProfanityCheck(e.target.checked)}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>Use Sacred AI to catch censored/obfuscated swearing (e.g. p*tangina, y@w@)</span>
              </label>

              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none text-sm py-1">
                <input
                  type="checkbox"
                  checked={exemptAdmins}
                  onChange={(e) => setExemptAdmins(e.target.checked)}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>Exempt Bot Admins &amp; Server Administrators</span>
              </label>
            </div>

            {/* Banned Words Editor */}
            <div className="pt-2 space-y-3 border-t border-zinc-100 dark:border-white/[0.06]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Banned Words List ({bannedWords.length} terms)
                </label>
                <button
                  type="button"
                  onClick={handleRestoreDefaultWords}
                  disabled={saving}
                  className="text-xs font-medium text-[#5865F2] dark:text-[#7C88FF] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Restore Defaults</span>
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={newWordInput}
                  onChange={(e) => setNewWordInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddWords();
                    }
                  }}
                  placeholder="Add word(s) separated by commas (e.g. boang, yaw, putangina, inamo)"
                  className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                />
                <button
                  type="button"
                  onClick={handleAddWords}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Word</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5 max-h-44 overflow-y-auto p-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06]">
                {bannedWords.map((word) => (
                  <button
                    key={word}
                    type="button"
                    onClick={() => handleRemoveWord(word)}
                    title={`Remove "${word}"`}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#191B20] border border-zinc-200/80 dark:border-white/[0.07] hover:border-red-300 dark:hover:border-red-900/60 hover:text-red-600 dark:hover:text-red-400 text-xs font-mono inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <span>{word}</span>
                    <X className="w-3 h-3 opacity-60" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Sacred AI NSFW Image Guard Card */}
          <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-zinc-100 dark:border-white/[0.06]">
              <div>
                <h3 className="font-display font-bold text-base sm:text-lg">
                  Sacred AI Explicit &amp; NSFW Image Guard
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Scans Discord image attachments, embeds, and links for explicit nudity or male/female private parts and executes instant moderation.
                </p>
              </div>
              <label className="min-h-[40px] inline-flex items-center gap-2.5 cursor-pointer select-none shrink-0">
                <input
                  type="checkbox"
                  checked={nsfwImageEnabled}
                  onChange={(e) => setNsfwImageEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span className="text-sm font-medium">Enable Sacred AI Vision Guard</span>
              </label>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Action When Explicit Media Is Detected
                </label>
                <select
                  value={nsfwAction}
                  onChange={(e) => setNsfwAction(e.target.value as 'ban' | 'mute_then_ban' | 'timeout' | 'delete')}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                >
                  <option value="mute_then_ban">
                    Delete + Mute {firstMuteMinutes}m (1st Attempt) → Ban (2nd Attempt)
                  </option>
                  <option value="ban">Delete Message + Ban User Immediately</option>
                  <option value="timeout">Delete Message + Mute ({repeatMuteMinutes} Minutes)</option>
                  <option value="delete">Delete Message Only</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Moderation Alert Channel {channels.length > 0 ? '(Connected Servers)' : '(Optional Channel ID)'}
                </label>
                {channels.length > 0 ? (
                  <select
                    value={modLogChannelId}
                    onChange={(e) => setModLogChannelId(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                  >
                    <option value="">Post alerts only in offending channel</option>
                    {channels.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        #{ch.name} — {ch.guildName}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={modLogChannelId}
                    onChange={(e) => setModLogChannelId(e.target.value)}
                    placeholder="Optional Discord Channel ID for mod logs"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                  />
                )}
              </div>
            </div>
          </div>

          {/* Official Server Rules Card & Poster */}
          <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
              <div>
                <h3 className="font-display font-bold text-base sm:text-lg">Official Discord Rules Card</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Customize what appears when members type <code className="font-mono">/rules</code> or when you post the rules to a channel.
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Rules Card Title
                </label>
                <input
                  type="text"
                  value={rulesTitle}
                  onChange={(e) => setRulesTitle(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Rules Content (Discord Markdown Supported)
                </label>
                <textarea
                  rows={7}
                  value={rulesDescription}
                  onChange={(e) => setRulesDescription(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-zinc-100 dark:border-white/[0.06]">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1 min-w-0">
                  {channels.length > 0 ? (
                    <select
                      value={postChannelId}
                      onChange={(e) => setPostChannelId(e.target.value)}
                      className="min-h-[42px] px-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-xs focus:outline-none focus:border-[#5865F2]"
                    >
                      <option value="">Auto-select channel (#rules / #general)</option>
                      {channels.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          #{ch.name} — {ch.guildName}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="text-xs text-zinc-500 dark:text-zinc-400">
                      Connect the Discord bot to post rules directly to a channel.
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={botStatus?.status !== 'online' || postingRules}
                    onClick={handlePostRulesToDiscord}
                    className="min-h-[42px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] disabled:opacity-45 text-xs font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5 text-[#5865F2] dark:text-[#7C88FF]" />
                    <span>{postingRules ? 'Posting...' : 'Post Rules to Discord'}</span>
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'Saving...' : 'Save All Rules'}</span>
                </button>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* TAB 2: WARNINGS & INCIDENTS */}
      {activeTab === 'incidents' && (
        <div className="space-y-5">
          {/* Active Member Strikes */}
          <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b border-zinc-200/80 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-base">Member Warning Tracker</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Tracks per-server warning counts ({maxWarnings} warnings → {firstMuteMinutes}m mute → {repeatMuteMinutes}m repeat mute).
                </p>
              </div>
              {strikes.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAllStrikes}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear All Strikes</span>
                </button>
              )}
            </div>

            {strikes.length === 0 ? (
              <div className="py-10 px-4 text-center text-sm text-zinc-500 dark:text-zinc-400">
                No members currently have moderation warnings.
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-zinc-100 dark:divide-white/[0.05]">
                  {strikes.map((s) => (
                    <div key={`${s.guild_id}:${s.user_id}`} className="p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {s.user_tag || s.user_id}
                        </span>
                        <span className="font-mono tabular-nums font-medium text-amber-600 dark:text-amber-400">
                          {s.warnings}/{maxWarnings} warnings · {s.mute_count} mutes
                        </span>
                      </div>
                      <p className="text-zinc-500 dark:text-zinc-400">
                        {s.guild_name || s.guild_id} · {s.last_reason}
                      </p>
                      <button
                        type="button"
                        onClick={() => handleResetStrike(s.guild_id, s.user_id)}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] text-xs font-medium cursor-pointer"
                      >
                        Reset Warnings
                      </button>
                    </div>
                  ))}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-zinc-200/80 dark:border-white/[0.06] text-xs text-zinc-500 dark:text-zinc-400">
                        <th className="py-3 px-5 font-medium">Member</th>
                        <th className="py-3 px-4 font-medium">Server</th>
                        <th className="py-3 px-4 font-medium text-right">Warnings</th>
                        <th className="py-3 px-4 font-medium text-right">Mutes</th>
                        <th className="py-3 px-4 font-medium">Last Violation</th>
                        <th className="py-3 px-5 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.05] text-xs">
                      {strikes.map((s) => (
                        <tr key={`${s.guild_id}:${s.user_id}`} className="hover:bg-zinc-50 dark:hover:bg-white/[0.03]">
                          <td className="py-3 px-5">
                            <div className="font-medium text-zinc-900 dark:text-zinc-100">{s.user_tag || s.user_id}</div>
                            <div className="font-mono text-[11px] text-zinc-400">{s.user_id}</div>
                          </td>
                          <td className="py-3 px-4 text-zinc-600 dark:text-zinc-300">{s.guild_name || s.guild_id}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-amber-600 dark:text-amber-400">
                            {s.warnings} / {maxWarnings}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                            {s.mute_count}
                          </td>
                          <td className="py-3 px-4 text-zinc-600 dark:text-zinc-300 max-w-xs truncate">
                            {s.last_reason}
                          </td>
                          <td className="py-3 px-5 text-right">
                            <button
                              type="button"
                              onClick={() => handleResetStrike(s.guild_id, s.user_id)}
                              className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-100 dark:hover:bg-white/[0.05] text-xs font-medium cursor-pointer"
                            >
                              Reset
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {/* Moderation Incident History */}
          <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-zinc-200/80 dark:border-white/[0.06] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
                <div className="relative w-full sm:max-w-xs">
                  <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={incidentSearch}
                    onChange={(e) => setIncidentSearch(e.target.value)}
                    placeholder="Search user, term, or server..."
                    className="w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-xs focus:outline-none focus:border-[#5865F2]"
                  />
                </div>

                <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-[#0D0E11] border border-zinc-200/60 dark:border-white/[0.05]">
                  {[
                    { id: 'all', label: 'All' },
                    { id: 'profanity', label: 'Profanity' },
                    { id: 'nsfw_image', label: 'NSFW Guard' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setRuleFilter(item.id as 'all' | 'profanity' | 'nsfw_image')}
                      className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        ruleFilter === item.id
                          ? 'bg-white dark:bg-[#1E2028] text-zinc-900 dark:text-white shadow-xs'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {incidents.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearIncidents}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear History</span>
                </button>
              )}
            </div>

            {filteredIncidents.length === 0 ? (
              <div className="py-12 px-4 text-center text-sm text-zinc-500 dark:text-zinc-400">
                No moderation incidents recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-200/80 dark:border-white/[0.06] text-xs text-zinc-500 dark:text-zinc-400">
                      <th className="py-3 px-5 font-medium w-44">Timestamp</th>
                      <th className="py-3 px-4 font-medium">Member</th>
                      <th className="py-3 px-4 font-medium">Rule</th>
                      <th className="py-3 px-4 font-medium">Action</th>
                      <th className="py-3 px-5 font-medium">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.05] text-xs">
                    {filteredIncidents.map((item) => {
                      const badge = formatActionLabel(item.action_taken, item.mute_minutes);
                      return (
                        <tr key={item.id} className="hover:bg-zinc-50 dark:hover:bg-white/[0.03]">
                          <td className="py-3 px-5 font-mono tabular-nums text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                            {item.created_at}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-zinc-900 dark:text-zinc-100">{item.user_tag}</div>
                            <div className="text-[11px] text-zinc-400">
                              #{item.channel_name || item.channel_id} · {item.guild_name}
                            </div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="font-medium text-zinc-800 dark:text-zinc-200">
                              {item.rule_type === 'nsfw_image' ? 'Sacred AI NSFW' : 'Profanity'}
                            </span>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap font-medium">
                            <span
                              className={
                                badge.tone === 'red'
                                  ? 'text-red-600 dark:text-red-400'
                                  : badge.tone === 'amber'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-zinc-600 dark:text-zinc-400'
                              }
                            >
                              {badge.label}
                            </span>
                          </td>
                          <td className="py-3 px-5 text-zinc-700 dark:text-zinc-300 max-w-md">
                            <div className="break-words">{item.reason}</div>
                            {item.matched_term && (
                              <div className="text-[11px] font-mono text-zinc-400 mt-0.5">
                                Trigger: {item.matched_term}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: SACRED AI TEST LAB */}
      {activeTab === 'lab' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5 items-stretch">
          {/* Profanity Filter Tester */}
          <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-6 flex flex-col space-y-4">
            <div>
              <h3 className="font-display font-bold text-base">Test Profanity Filter</h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                Verify how the filter handles English, Filipino, Bisaya, and obfuscated phrases before enforcing in Discord.
              </p>
            </div>

            <textarea
              rows={3}
              value={testText}
              onChange={(e) => setTestText(e.target.value)}
              placeholder="Type a test message (e.g. badword, f*ck, putangina, or Good morning!)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
            />

            <div className="flex flex-wrap items-center gap-1.5">
              {['boang ka', 'yawaaa', 'p*tangina mo', 'f*ck you', 'Good morning!'].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => handleTestText(sample)}
                  className="px-2.5 py-1.5 rounded-lg bg-zinc-100 dark:bg-white/[0.05] hover:bg-zinc-200/70 dark:hover:bg-white/[0.09] text-xs font-mono cursor-pointer"
                >
                  {sample}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={testUseAi}
                  onChange={(e) => setTestUseAi(e.target.checked)}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>Include Sacred AI semantic check</span>
              </label>

              <button
                type="button"
                disabled={testingText || !testText.trim()}
                onClick={() => handleTestText()}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-45 text-white text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{testingText ? 'Checking...' : 'Check Message'}</span>
              </button>
            </div>

            {textResult && (
              <div
                className={`mt-auto p-4 rounded-xl border text-xs space-y-1.5 ${
                  textResult.flagged
                    ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-200'
                    : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-200'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold">
                  {textResult.flagged ? (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {textResult.flagged ? 'Violation Flagged (Would Delete + Warn/Mute)' : 'Clean Message (Allowed)'}
                  </span>
                </div>
                {textResult.flagged && (
                  <>
                    <div>Matched: <code className="font-mono">{textResult.matchedTerm}</code> · Engine: {textResult.source}</div>
                    <div>{textResult.reason}</div>
                    <div className="pt-1 text-[11px] opacity-85">
                      Escalation: 1st/2nd offense = Warning · {maxWarnings}rd offense = {firstMuteMinutes}m mute · Repeat = {repeatMuteMinutes}m mute
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Sacred AI Image NSFW Scanner */}
          <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-6 flex flex-col space-y-4">
            <div>
              <h3 className="font-display font-bold text-base">Test Sacred AI NSFW Image Guard</h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                Upload a local image or paste a public image URL to scan for explicit nudity or NSFW content (no Gemini key required).
              </p>
            </div>

            <input
              type="url"
              value={testImageUrl}
              onChange={(e) => {
                setTestImageUrl(e.target.value);
                setImageResult(null);
              }}
              placeholder="Optional: https://cdn.discordapp.com/attachments/..."
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
            />

            <label className="min-h-[120px] rounded-xl border border-dashed border-zinc-300 dark:border-white/[0.12] bg-zinc-50 dark:bg-[#0D0E11] hover:border-[#5865F2] flex flex-col items-center justify-center p-4 text-center cursor-pointer transition-colors">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => {
                  setTestImageUrl('');
                  handleImageFileSelect(e);
                }}
                className="sr-only"
              />
              {testImageUrl.trim() ? (
                <img
                  src={testImageUrl.trim()}
                  alt="Image URL preview"
                  className="max-h-40 rounded-lg object-contain"
                />
              ) : testImagePreview ? (
                <img
                  src={testImagePreview}
                  alt="Selected test preview"
                  className="max-h-40 rounded-lg object-contain"
                />
              ) : (
                <>
                  <ImageIcon className="w-6 h-6 text-zinc-400 mb-2" />
                  <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Click to choose an image (PNG, JPG, WebP, GIF)
                  </span>
                  <span className="text-[11px] text-zinc-400 mt-0.5">Analyzed server-side by Sacred Vision</span>
                </>
              )}
            </label>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                Action when flagged: <strong className="uppercase">{nsfwAction}</strong>
              </span>
              <button
                type="button"
                disabled={testingImage || (!testImageUrl.trim() && !testImagePreview)}
                onClick={handleTestImage}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-45 text-white text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>{testingImage ? 'Scanning image...' : 'Scan Image'}</span>
              </button>
            </div>

            {imageResult && (
              <div
                className={`mt-auto p-4 rounded-xl border text-xs space-y-1.5 ${
                  imageResult.isExplicitNsfw
                    ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-200'
                    : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    {imageResult.isExplicitNsfw ? (
                      <Ban className="w-4 h-4 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {imageResult.isExplicitNsfw
                        ? `Explicit NSFW Detected (${imageResult.configuredAction.toUpperCase()})`
                        : 'Safe Media (Allowed)'}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums">
                    {(imageResult.confidence * 100).toFixed(0)}%
                  </span>
                </div>
                <div>Category: <code className="font-mono">{imageResult.category}</code></div>
                <div>{imageResult.reason}</div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
