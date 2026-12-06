import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  FileText,
  Gift,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Tags,
  Ticket,
  Trash2,
  Trophy,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ServerExtrasPanel } from './ServerExtrasPanel';
import { CommunitySuitePanel } from './CommunitySuitePanel';
import { ServerToolsPanel } from './ServerToolsPanel';
import type {
  BotStatus,
  GiveawayItem,
  GuildMetadataItem,
  LevelConfig,
  LevelRoleReward,
  RolePanelButtonSpec,
  RolePanelItem,
  SecurityShieldConfig,
  StrangerConfig,
  StrangerStats,
  TicketConfig,
  TicketItem,
  UserLevelEntry,
} from '../types';

type HubTab = 'levels' | 'giveaways' | 'roles' | 'tickets' | 'stranger' | 'utilities' | 'suite' | 'tools' | 'shield';

interface CommunityHubViewProps {
  token: string;
  botStatus: BotStatus | null;
  onUnauthorized: () => void;
}

interface OverviewPayload {
  guilds: GuildMetadataItem[];
  levelConfig: LevelConfig;
  leaderboard: UserLevelEntry[];
  roleRewards: LevelRoleReward[];
  giveaways: GiveawayItem[];
  rolePanels: RolePanelItem[];
  ticketConfig: TicketConfig;
  tickets: TicketItem[];
  shield: SecurityShieldConfig;
  strangerConfig?: StrangerConfig;
  strangerStats?: StrangerStats;
}

const INPUT_CLS =
  'w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]';
const CARD_CLS =
  'bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-6';
const PRIMARY_BTN =
  'min-h-[42px] px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-45 text-white text-xs font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer';
const GHOST_BTN =
  'min-h-[38px] px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] disabled:opacity-45 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer';

export const CommunityHubView: React.FC<CommunityHubViewProps> = ({
  token,
  botStatus,
  onUnauthorized,
}) => {
  const [tab, setTab] = useState<HubTab>('levels');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [guilds, setGuilds] = useState<GuildMetadataItem[]>([]);
  const [levelConfig, setLevelConfig] = useState<LevelConfig>({
    enabled: true,
    xp_min: 15,
    xp_max: 25,
    cooldown_sec: 45,
    announce_levelup: true,
    announce_channel_id: '',
    levelup_message: 'Congratulations {user}! You reached **Level {level}**!',
  });
  const [leaderboard, setLeaderboard] = useState<UserLevelEntry[]>([]);
  const [roleRewards, setRoleRewards] = useState<LevelRoleReward[]>([]);
  const [newRewardLevel, setNewRewardLevel] = useState(5);
  const [newRewardRoleId, setNewRewardRoleId] = useState('');

  const [giveaways, setGiveaways] = useState<GiveawayItem[]>([]);
  const [gwChannelId, setGwChannelId] = useState('');
  const [gwPrize, setGwPrize] = useState('');
  const [gwDesc, setGwDesc] = useState('');
  const [gwMinutes, setGwMinutes] = useState(60);
  const [gwWinners, setGwWinners] = useState(1);

  const [confirmResetXp, setConfirmResetXp] = useState(false);

  const [rolePanels, setRolePanels] = useState<RolePanelItem[]>([]);
  const [rpChannelId, setRpChannelId] = useState('');
  const [rpTitle, setRpTitle] = useState('Choose Your Roles');
  const [rpDesc, setRpDesc] = useState('Click the buttons below to add or remove roles anytime.');
  const [rpButtons, setRpButtons] = useState<RolePanelButtonSpec[]>([
    { role_id: '', label: '', emoji: '', style: 'primary' },
  ]);

  const [ticketConfig, setTicketConfig] = useState<TicketConfig>({
    enabled: true,
    category_id: '',
    support_role_id: '',
    panel_title: 'Support Tickets',
    panel_description: 'Need help or want to contact staff? Click below to open a private support ticket.',
    welcome_message: 'Welcome {user}! A staff member will be with you shortly. Please describe your issue.',
  });
  const [ticketChannelId, setTicketChannelId] = useState('');
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [activeTranscript, setActiveTranscript] = useState<TicketItem | null>(null);

  const [shield, setShield] = useState<SecurityShieldConfig>({
    antispam_enabled: true,
    spam_max_messages: 5,
    spam_window_sec: 6,
    spam_mute_minutes: 2,
    antilink_enabled: false,
    block_invites: true,
    block_all_links: false,
    allowed_domains: 'youtube.com, youtu.be, github.com, tenor.com, giphy.com',
    raid_protection_enabled: true,
    raid_join_threshold: 6,
    raid_window_sec: 15,
    raid_action: 'alert',
    raid_mode_active: false,
    raid_alert_channel_id: '',
  });

  const [strangerConfig, setStrangerConfig] = useState<StrangerConfig>({
    enabled: true,
    filter_profanity: true,
    block_links: true,
    panel_title: 'Talk to a Stranger (Anonymous)',
    panel_description:
      'Match with a random member in private DMs. Completely anonymous and **text messages only** — images, files, and stickers are disabled.',
  });
  const [strangerStats, setStrangerStats] = useState<StrangerStats>({
    waitingCount: 0,
    activePairs: 0,
    totalSessions: 0,
    totalMessages: 0,
  });
  const [strangerChannelId, setStrangerChannelId] = useState('');

  const allChannels = useMemo(
    () =>
      guilds.flatMap((g) =>
        g.channels.map((c) => ({ id: c.id, label: `#${c.name} — ${g.guildName}`, guildId: g.guildId }))
      ),
    [guilds]
  );

  const allCategories = useMemo(
    () =>
      guilds.flatMap((g) =>
        g.categories.map((c) => ({ id: c.id, label: `${c.name} — ${g.guildName}`, guildId: g.guildId }))
      ),
    [guilds]
  );

  const allRoles = useMemo(
    () =>
      guilds.flatMap((g) =>
        g.roles.map((r) => ({
          id: r.id,
          name: r.name,
          label: `@${r.name} — ${g.guildName}`,
          guildId: g.guildId,
          assignable: r.assignable !== false,
        }))
      ),
    [guilds]
  );

  const rpSelectedGuildId = useMemo(
    () => allChannels.find((c) => c.id === rpChannelId)?.guildId || '',
    [allChannels, rpChannelId]
  );

  const rpAvailableRoles = useMemo(() => {
    if (!rpSelectedGuildId) return allRoles;
    const guildRoles = allRoles.filter((r) => r.guildId === rpSelectedGuildId);
    return guildRoles.length > 0 ? guildRoles : allRoles;
  }, [allRoles, rpSelectedGuildId]);

  const loadOverview = async () => {
    setLoading(true);
    try {
      const data = await apiRequest<OverviewPayload>('/api/community/overview', {
        token,
        onUnauthorized,
      });
      setGuilds(data.guilds || []);
      setLevelConfig(data.levelConfig);
      setLeaderboard(data.leaderboard || []);
      setRoleRewards(data.roleRewards || []);
      setGiveaways(data.giveaways || []);
      setRolePanels(data.rolePanels || []);
      setTicketConfig(data.ticketConfig);
      setTickets(data.tickets || []);
      setShield(data.shield);
      if (data.strangerConfig) setStrangerConfig(data.strangerConfig);
      if (data.strangerStats) setStrangerStats(data.strangerStats);

      const firstCh = data.guilds?.[0]?.channels?.[0]?.id || '';
      if (firstCh) {
        setGwChannelId((prev) => prev || firstCh);
        setRpChannelId((prev) => prev || firstCh);
        setTicketChannelId((prev) => prev || firstCh);
        setStrangerChannelId((prev) => prev || firstCh);
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to load community tools.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, [token, botStatus?.connected]);

  const showOk = (text: string) => setFeedback({ type: 'success', text });
  const showErr = (err: unknown, fallback: string) =>
    setFeedback({ type: 'error', text: err instanceof Error ? err.message : fallback });

  // Actions
  const saveLevelCfg = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ levelConfig: LevelConfig }>('/api/community/levels/config', {
        method: 'PUT',
        token,
        body: levelConfig,
        onUnauthorized,
      });
      setLevelConfig(res.levelConfig);
      showOk('Leveling & XP settings saved.');
    } catch (err) {
      showErr(err, 'Failed to save leveling config.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddReward = async () => {
    if (!newRewardRoleId.trim()) return;
    setSaving(true);
    setFeedback(null);
    const matched = allRoles.find((r) => r.id === newRewardRoleId.trim());
    try {
      const res = await apiRequest<{ roleRewards: LevelRoleReward[] }>('/api/community/levels/rewards', {
        method: 'POST',
        token,
        body: {
          level: newRewardLevel,
          role_id: newRewardRoleId.trim(),
          role_name: matched?.name || '',
          guild_id: matched?.guildId || '',
        },
        onUnauthorized,
      });
      setRoleRewards(res.roleRewards);
      setNewRewardRoleId('');
      showOk('Level role reward added.');
    } catch (err) {
      showErr(err, 'Failed to add role reward.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteReward = async (id: number) => {
    try {
      const res = await apiRequest<{ roleRewards: LevelRoleReward[] }>(`/api/community/levels/rewards/${id}`, {
        method: 'DELETE',
        token,
        onUnauthorized,
      });
      setRoleRewards(res.roleRewards);
    } catch (err) {
      showErr(err, 'Failed to delete role reward.');
    }
  };

  const handleResetXp = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      await apiRequest('/api/community/levels/leaderboard', {
        method: 'DELETE',
        token,
        onUnauthorized,
      });
      setLeaderboard([]);
      setConfirmResetXp(false);
      showOk('Leaderboard XP cleared.');
    } catch (err) {
      showErr(err, 'Failed to reset leaderboard.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateGiveaway = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ giveaways: GiveawayItem[] }>('/api/community/giveaways', {
        method: 'POST',
        token,
        body: {
          channel_id: gwChannelId,
          prize: gwPrize,
          description: gwDesc,
          duration_minutes: gwMinutes,
          winner_count: gwWinners,
          host_tag: 'Server Owner',
        },
        onUnauthorized,
      });
      setGiveaways(res.giveaways);
      setGwPrize('');
      setGwDesc('');
      showOk('Giveaway posted to Discord!');
    } catch (err) {
      showErr(err, 'Failed to start giveaway.');
    } finally {
      setSaving(false);
    }
  };

  const handleGiveawayAction = async (id: string, action: 'end' | 'reroll' | 'delete') => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ giveaways: GiveawayItem[] }>(
        action === 'delete' ? `/api/community/giveaways/${id}` : `/api/community/giveaways/${id}/${action}`,
        { method: action === 'delete' ? 'DELETE' : 'POST', token, onUnauthorized }
      );
      setGiveaways(res.giveaways);
      showOk(
        action === 'delete'
          ? 'Giveaway deleted.'
          : action === 'reroll'
            ? 'Giveaway rerolled and new winner announced!'
            : 'Giveaway ended and winner announced!'
      );
    } catch (err) {
      showErr(err, `Failed to ${action} giveaway.`);
    } finally {
      setSaving(false);
    }
  };

  const handlePostRolePanel = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const cleanedButtons = rpButtons
      .map((b) => ({
        role_id: b.role_id.trim(),
        label: b.label.trim(),
        emoji: (b.emoji || '').trim(),
        style: b.style || 'primary',
      }))
      .filter((b) => b.role_id || b.label);

    if (cleanedButtons.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Select or enter at least one Discord role before posting the panel.',
      });
      return;
    }

    setSaving(true);
    try {
      const res = await apiRequest<{ rolePanels: RolePanelItem[] }>('/api/community/role-panels', {
        method: 'POST',
        token,
        body: {
          channel_id: rpChannelId.trim(),
          title: rpTitle.trim(),
          description: rpDesc.trim(),
          roles: cleanedButtons,
        },
        onUnauthorized,
      });
      setRolePanels(res.rolePanels);
      setRpButtons([{ role_id: '', label: '', emoji: '', style: 'primary' }]);
      showOk('Button role panel posted to Discord!');
    } catch (err) {
      showErr(err, 'Failed to post role panel.');
    } finally {
      setSaving(false);
    }
  };

  const handleRepostRolePanel = async (id: string, fallbackChannelId: string) => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ rolePanels: RolePanelItem[] }>(`/api/community/role-panels/${id}/repost`, {
        method: 'POST',
        token,
        body: { channel_id: (rpChannelId || fallbackChannelId).trim() },
        onUnauthorized,
      });
      setRolePanels(res.rolePanels);
      showOk('Role panel reposted to Discord!');
    } catch (err) {
      showErr(err, 'Failed to repost role panel.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRolePanel = async (id: string) => {
    try {
      const res = await apiRequest<{ rolePanels: RolePanelItem[] }>(`/api/community/role-panels/${id}`, {
        method: 'DELETE',
        token,
        onUnauthorized,
      });
      setRolePanels(res.rolePanels);
      showOk('Role panel record removed.');
    } catch (err) {
      showErr(err, 'Failed to delete role panel.');
    }
  };

  const handleSaveTickets = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ ticketConfig: TicketConfig }>('/api/community/tickets/config', {
        method: 'PUT',
        token,
        body: ticketConfig,
        onUnauthorized,
      });
      setTicketConfig(res.ticketConfig);
      showOk('Support ticket settings saved.');
    } catch (err) {
      showErr(err, 'Failed to save ticket settings.');
    } finally {
      setSaving(false);
    }
  };

  const handlePostTicketPanel = async () => {
    if (!ticketChannelId.trim()) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ channelName: string; guildName: string }>('/api/community/tickets/post-panel', {
        method: 'POST',
        token,
        body: { channel_id: ticketChannelId },
        onUnauthorized,
      });
      showOk(`Ticket panel posted to #${res.channelName} (${res.guildName}).`);
    } catch (err) {
      showErr(err, 'Failed to post ticket panel.');
    } finally {
      setSaving(false);
    }
  };

  const handleCloseTicket = async (id: string) => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ tickets: TicketItem[] }>(`/api/community/tickets/${id}/close`, {
        method: 'POST',
        token,
        onUnauthorized,
      });
      setTickets(res.tickets);
      showOk('Ticket closed and transcript archived.');
    } catch (err) {
      showErr(err, 'Failed to close ticket.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTicket = async (id: string) => {
    try {
      const res = await apiRequest<{ tickets: TicketItem[] }>(`/api/community/tickets/${id}`, {
        method: 'DELETE',
        token,
        onUnauthorized,
      });
      setTickets(res.tickets);
      if (activeTranscript?.id === id) setActiveTranscript(null);
    } catch (err) {
      showErr(err, 'Failed to delete ticket.');
    }
  };

  const handleSaveShield = async (override?: Partial<SecurityShieldConfig>) => {
    setSaving(true);
    setFeedback(null);
    try {
      const payload = override ? { ...shield, ...override } : shield;
      const res = await apiRequest<{ shield: SecurityShieldConfig }>('/api/community/shield', {
        method: 'PUT',
        token,
        body: payload,
        onUnauthorized,
      });
      setShield(res.shield);
      showOk('Anti-Spam, Anti-Link & Raid Shield updated.');
    } catch (err) {
      showErr(err, 'Failed to update shield settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveStranger = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ strangerConfig: StrangerConfig; strangerStats: StrangerStats }>(
        '/api/community/stranger/config',
        {
          method: 'PUT',
          token,
          body: strangerConfig,
          onUnauthorized,
        }
      );
      setStrangerConfig(res.strangerConfig);
      setStrangerStats(res.strangerStats);
      showOk('Anonymous Stranger Chat settings saved.');
    } catch (err) {
      showErr(err, 'Failed to save stranger chat settings.');
    } finally {
      setSaving(false);
    }
  };

  const handlePostStrangerPanel = async () => {
    if (!strangerChannelId.trim()) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ channelName: string; guildName: string }>(
        '/api/community/stranger/post-panel',
        {
          method: 'POST',
          token,
          body: { channel_id: strangerChannelId.trim() },
          onUnauthorized,
        }
      );
      showOk(`Stranger Chat panel posted to #${res.channelName} (${res.guildName}).`);
    } catch (err) {
      showErr(err, 'Failed to post stranger chat panel.');
    } finally {
      setSaving(false);
    }
  };

  const handleEndAllStranger = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        endedSessions: number;
        clearedQueue: number;
        strangerStats: StrangerStats;
      }>('/api/community/stranger/end-all', {
        method: 'POST',
        token,
        onUnauthorized,
      });
      setStrangerStats(res.strangerStats);
      showOk(`Ended ${res.endedSessions} active chat(s) and cleared ${res.clearedQueue} waiting user(s).`);
    } catch (err) {
      showErr(err, 'Failed to end active stranger chats.');
    } finally {
      setSaving(false);
    }
  };

  const tabs: Array<{ id: HubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'levels', label: 'Leveling & XP', icon: Trophy },
    { id: 'giveaways', label: 'Giveaways', icon: Gift },
    { id: 'roles', label: 'Button Roles', icon: Tags },
    { id: 'tickets', label: 'Tickets', icon: Ticket },
    { id: 'stranger', label: 'Stranger Chat', icon: Users },
    { id: 'utilities', label: 'Server Utilities', icon: Wrench },
    { id: 'suite', label: 'Community Plus', icon: Sparkles },
    { id: 'tools', label: 'Server Tools', icon: SlidersHorizontal },
    { id: 'shield', label: 'Anti-Spam & Raid', icon: Shield },
  ];

  const activeGiveawaysCount = giveaways.filter((g) => g.status === 'active').length;
  const openTicketsCount = tickets.filter((t) => t.status === 'open').length;

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-display font-bold fluid-heading tracking-tight flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#5865F2] dark:text-[#7C88FF]" />
            <span>Community &amp; Shield</span>
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Commands:{' '}
            <span className="font-mono">
              /rank · /leaderboard · /giveaway · /roles · /ticket · /stranger · /confess · /afk · /autorespond · /verify · /suggest · /remind
            </span>
          </p>
        </div>
        <button type="button" onClick={loadOverview} disabled={loading} className={GHOST_BTN}>
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4">
          <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Ranked Members</div>
          <div className="font-display font-bold fluid-kpi tabular-nums mt-1">{leaderboard.length}</div>
          <div className="text-[11px] text-zinc-400 mt-0.5">
            {levelConfig.enabled ? `${roleRewards.length} role reward(s)` : 'XP paused'}
          </div>
        </div>
        <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4">
          <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Active Giveaways</div>
          <div className="font-display font-bold fluid-kpi tabular-nums mt-1">{activeGiveawaysCount}</div>
          <div className="text-[11px] text-zinc-400 mt-0.5">{giveaways.length} total hosted</div>
        </div>
        <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4">
          <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Open Tickets</div>
          <div className="font-display font-bold fluid-kpi tabular-nums mt-1">{openTicketsCount}</div>
          <div className="text-[11px] text-zinc-400 mt-0.5">{rolePanels.length} role panel(s)</div>
        </div>
        <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4">
          <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Raid Shield</div>
          <div
            className={`font-display font-bold fluid-kpi mt-1 ${
              shield.raid_mode_active
                ? 'text-red-500'
                : shield.raid_protection_enabled
                  ? 'text-emerald-500'
                  : 'text-zinc-400'
            }`}
          >
            {shield.raid_mode_active ? 'LOCKED' : shield.raid_protection_enabled ? 'Armed' : 'Off'}
          </div>
          <div className="text-[11px] text-zinc-400 mt-0.5">
            {shield.antispam_enabled ? 'Anti-spam on' : 'Anti-spam off'} ·{' '}
            {shield.antilink_enabled ? 'Anti-link on' : 'Anti-link off'}
          </div>
        </div>
      </div>

      {/* Bot Offline Notice */}
      {!botStatus?.connected && (
        <div className="px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Connect your Discord bot in Overview or Bot Settings to load server channels/roles and post interactive panels.</span>
        </div>
      )}

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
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
          <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-zinc-200/80 dark:border-white/[0.06] pb-3">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setFeedback(null);
              }}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#5865F2] text-white'
                  : 'bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/[0.04]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: LEVELING & XP */}
      {tab === 'levels' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-5 space-y-5 ${CARD_CLS}`}>
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
              <h3 className="font-display font-semibold text-base">XP &amp; Leveling Settings</h3>
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={levelConfig.enabled}
                  onChange={(e) => setLevelConfig({ ...levelConfig, enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>Enabled</span>
              </label>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Min XP</label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={levelConfig.xp_min}
                  onChange={(e) => setLevelConfig({ ...levelConfig, xp_min: Number(e.target.value) })}
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Max XP</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={levelConfig.xp_max}
                  onChange={(e) => setLevelConfig({ ...levelConfig, xp_max: Number(e.target.value) })}
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Cooldown (s)</label>
                <input
                  type="number"
                  min={5}
                  max={600}
                  value={levelConfig.cooldown_sec}
                  onChange={(e) => setLevelConfig({ ...levelConfig, cooldown_sec: Number(e.target.value) })}
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={levelConfig.announce_levelup}
                onChange={(e) => setLevelConfig({ ...levelConfig, announce_levelup: e.target.checked })}
                className="w-4 h-4 accent-[#5865F2]"
              />
              <span>Send level-up announcement embed</span>
            </label>

            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                Announcement Channel (optional)
              </label>
              {allChannels.length > 0 ? (
                <select
                  value={levelConfig.announce_channel_id}
                  onChange={(e) => setLevelConfig({ ...levelConfig, announce_channel_id: e.target.value })}
                  className={INPUT_CLS}
                >
                  <option value="">Same channel where user chatted</option>
                  {allChannels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={levelConfig.announce_channel_id}
                  onChange={(e) => setLevelConfig({ ...levelConfig, announce_channel_id: e.target.value })}
                  placeholder="Optional channel ID"
                  className={`${INPUT_CLS} font-mono`}
                />
              )}
            </div>

            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                Level-Up Message ({'{user}'}, {'{level}'}, {'{xp}'}, {'{server}'})
              </label>
              <input
                type="text"
                value={levelConfig.levelup_message}
                onChange={(e) => setLevelConfig({ ...levelConfig, levelup_message: e.target.value })}
                className={INPUT_CLS}
              />
            </div>

            <button type="button" onClick={saveLevelCfg} disabled={saving} className={PRIMARY_BTN}>
              <Save className="w-3.5 h-3.5" />
              <span>Save Leveling Config</span>
            </button>

            {/* Role Rewards */}
            <div className="pt-4 border-t border-zinc-100 dark:border-white/[0.06] space-y-3">
              <h4 className="font-display font-semibold text-sm flex items-center gap-1.5">
                <Award className="w-4 h-4 text-[#5865F2] dark:text-[#7C88FF]" />
                <span>Automatic Role Rewards</span>
              </h4>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={newRewardLevel}
                  onChange={(e) => setNewRewardLevel(Number(e.target.value))}
                  title="Target level"
                  className="sm:w-20 min-h-[40px] px-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono tabular-nums text-xs"
                />
                {allRoles.length > 0 ? (
                  <select
                    value={newRewardRoleId}
                    onChange={(e) => setNewRewardRoleId(e.target.value)}
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-xs"
                  >
                    <option value="">Select Discord role...</option>
                    {allRoles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}{!r.assignable ? ' (move bot role above)' : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={newRewardRoleId}
                    onChange={(e) => setNewRewardRoleId(e.target.value)}
                    placeholder="Role ID, @mention, or exact name"
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono text-xs"
                  />
                )}
                <button
                  type="button"
                  onClick={handleAddReward}
                  disabled={saving || !newRewardRoleId.trim()}
                  className={GHOST_BTN}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
              {roleRewards.length > 0 && (
                <div className="space-y-1.5">
                  {roleRewards.map((rw) => (
                    <div
                      key={rw.id}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.05] text-xs"
                    >
                      <span>
                        <strong className="font-mono">Lv.{rw.level}</strong> →{' '}
                        {rw.role_name ? `@${rw.role_name}` : rw.role_id}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteReward(rw.id)}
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

          {/* Live Leaderboard */}
          <div className={`lg:col-span-7 space-y-4 ${CARD_CLS}`}>
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
              <h3 className="font-display font-semibold text-base">Live XP Leaderboard</h3>
              {leaderboard.length > 0 && (
                confirmResetXp ? (
                  <div className="inline-flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={handleResetXp}
                      disabled={saving}
                      className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-medium cursor-pointer"
                    >
                      Confirm Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetXp(false)}
                      disabled={saving}
                      className="text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmResetXp(true)}
                    disabled={saving}
                    className="text-xs text-red-500 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset XP</span>
                  </button>
                )
              )}
            </div>

            {leaderboard.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400 py-10 text-center">
                No XP recorded yet. Members automatically earn XP when chatting in Discord.
              </p>
            ) : (
              <div className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
                {leaderboard.map((u) => {
                  const pct = Math.min(
                    100,
                    Math.round(
                      ((u.xp - u.current_level_xp) / Math.max(1, u.next_level_xp - u.current_level_xp)) * 100
                    )
                  );
                  return (
                    <div key={`${u.guild_id}:${u.user_id}`} className="py-3 flex items-center gap-3">
                      <span className="w-7 text-xs font-mono font-semibold text-zinc-500 tabular-nums">
                        #{u.rank}
                      </span>
                      {u.avatar_url ? (
                        <img
                          src={u.avatar_url}
                          alt={u.user_tag}
                          className="w-8 h-8 rounded-full object-cover shrink-0 border border-zinc-200 dark:border-white/10"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-zinc-200 dark:bg-zinc-800 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold truncate">{u.user_tag || u.user_id}</span>
                          <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0">
                            Lv.{u.level} · {u.xp.toLocaleString()} XP
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full rounded-full bg-zinc-100 dark:bg-white/[0.06] overflow-hidden">
                          <div className="h-full bg-[#5865F2] rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: GIVEAWAYS */}
      {tab === 'giveaways' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form onSubmit={handleCreateGiveaway} className={`lg:col-span-5 space-y-4 ${CARD_CLS}`}>
            <h3 className="font-display font-semibold text-base pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
              Start New Giveaway
            </h3>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Discord Channel</label>
              {allChannels.length > 0 ? (
                <select value={gwChannelId} onChange={(e) => setGwChannelId(e.target.value)} className={INPUT_CLS} required>
                  <option value="">Select channel...</option>
                  {allChannels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={gwChannelId}
                  onChange={(e) => setGwChannelId(e.target.value)}
                  placeholder="Discord Channel ID"
                  className={`${INPUT_CLS} font-mono`}
                  required
                />
              )}
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Prize</label>
              <input
                type="text"
                value={gwPrize}
                onChange={(e) => setGwPrize(e.target.value)}
                placeholder="e.g. Discord Nitro (1 Month)"
                className={INPUT_CLS}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Duration (minutes)</label>
                <input
                  type="number"
                  min={1}
                  max={43200}
                  value={gwMinutes}
                  onChange={(e) => setGwMinutes(Number(e.target.value))}
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Winners</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={gwWinners}
                  onChange={(e) => setGwWinners(Number(e.target.value))}
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                  required
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Description (optional)</label>
              <textarea
                rows={2}
                value={gwDesc}
                onChange={(e) => setGwDesc(e.target.value)}
                placeholder="Optional note or eligibility requirement"
                className={INPUT_CLS}
              />
            </div>
            <button type="submit" disabled={saving || !gwPrize.trim() || !gwChannelId.trim()} className={PRIMARY_BTN}>
              <Gift className="w-3.5 h-3.5" />
              <span>Launch Giveaway</span>
            </button>
          </form>

          <div className={`lg:col-span-7 space-y-4 ${CARD_CLS}`}>
            <h3 className="font-display font-semibold text-base pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
              Giveaways ({giveaways.length})
            </h3>
            {giveaways.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400 py-10 text-center">
                No giveaways yet. Launch one here or use <code className="font-mono">/giveaway</code> in Discord.
              </p>
            ) : (
              <div className="space-y-3">
                {giveaways.map((gw) => (
                  <div
                    key={gw.id}
                    className="p-3.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-sm">{gw.prize}</span>
                        <span
                          className={`ml-2 text-[11px] font-medium ${
                            gw.status === 'active'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-zinc-500 dark:text-zinc-400'
                          }`}
                        >
                          {gw.status === 'active' ? 'Active' : 'Ended'}
                        </span>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-zinc-500">
                        {gw.entry_count} entries · {gw.winner_count} winner(s)
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {gw.guild_name} · Ends {new Date(gw.ends_at).toLocaleString()}
                    </div>
                    {gw.status === 'ended' && (
                      <div className="text-xs text-zinc-700 dark:text-zinc-300">
                        Winners:{' '}
                        <strong>
                          {gw.winners.length > 0 ? gw.winners.map((w) => w.user_tag).join(', ') : 'No entries'}
                        </strong>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {gw.status === 'active' ? (
                        <button
                          type="button"
                          onClick={() => handleGiveawayAction(gw.id, 'end')}
                          disabled={saving}
                          className={GHOST_BTN}
                        >
                          End Now &amp; Pick Winner
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleGiveawayAction(gw.id, 'reroll')}
                          disabled={saving || gw.entry_count === 0}
                          className={GHOST_BTN}
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reroll Winner</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleGiveawayAction(gw.id, 'delete')}
                        disabled={saving}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs text-red-500 hover:bg-red-500/10 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: BUTTON ROLES */}
      {tab === 'roles' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form onSubmit={handlePostRolePanel} className={`lg:col-span-6 space-y-4 ${CARD_CLS}`}>
            <h3 className="font-display font-semibold text-base pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
              Create Button Role Panel
            </h3>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Target Channel</label>
              {allChannels.length > 0 ? (
                <select value={rpChannelId} onChange={(e) => setRpChannelId(e.target.value)} className={INPUT_CLS} required>
                  <option value="">Select channel...</option>
                  {allChannels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={rpChannelId}
                  onChange={(e) => setRpChannelId(e.target.value)}
                  placeholder="Discord Channel ID"
                  className={`${INPUT_CLS} font-mono`}
                  required
                />
              )}
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Panel Title</label>
              <input
                type="text"
                value={rpTitle}
                onChange={(e) => setRpTitle(e.target.value)}
                className={INPUT_CLS}
                required
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Description</label>
              <textarea
                rows={2}
                value={rpDesc}
                onChange={(e) => setRpDesc(e.target.value)}
                className={INPUT_CLS}
              />
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Role Buttons</span>
                <button
                  type="button"
                  onClick={() =>
                    setRpButtons((prev) =>
                      prev.length < 20 ? [...prev, { role_id: '', label: '', emoji: '', style: 'primary' }] : prev
                    )
                  }
                  className="text-xs text-[#5865F2] dark:text-[#7C88FF] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add Button</span>
                </button>
              </div>
              {rpButtons.map((btn, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06] space-y-2"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <div className="sm:col-span-6">
                      {rpAvailableRoles.length > 0 ? (
                        <select
                          value={btn.role_id}
                          onChange={(e) => {
                            const rid = e.target.value;
                            const nextRole = rpAvailableRoles.find((r) => r.id === rid);
                            setRpButtons((prev) =>
                              prev.map((item, i) => {
                                if (i !== idx) return item;
                                const prevRole = rpAvailableRoles.find((r) => r.id === item.role_id);
                                const shouldReplaceLabel =
                                  !item.label.trim() || (prevRole && item.label.trim() === prevRole.name);
                                return {
                                  ...item,
                                  role_id: rid,
                                  label: shouldReplaceLabel ? nextRole?.name || '' : item.label,
                                };
                              })
                            );
                          }}
                          className="w-full min-h-[38px] px-2.5 rounded-lg bg-white dark:bg-[#14161A] border border-zinc-200 dark:border-white/[0.08] text-xs"
                        >
                          <option value="">Select role...</option>
                          {rpAvailableRoles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label}{!r.assignable ? ' (move bot role above)' : ''}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={btn.role_id}
                          onChange={(e) =>
                            setRpButtons((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, role_id: e.target.value } : item))
                            )
                          }
                          placeholder="Role ID, @mention, or exact name"
                          className="w-full min-h-[38px] px-2.5 rounded-lg bg-white dark:bg-[#14161A] border border-zinc-200 dark:border-white/[0.08] font-mono text-xs"
                        />
                      )}
                    </div>
                    <input
                      type="text"
                      value={btn.label}
                      onChange={(e) =>
                        setRpButtons((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                        )
                      }
                      placeholder="Button label (optional)"
                      className="sm:col-span-5 min-h-[38px] px-2.5 rounded-lg bg-white dark:bg-[#14161A] border border-zinc-200 dark:border-white/[0.08] text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setRpButtons((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev))}
                      title="Remove button"
                      className="sm:col-span-1 flex items-center justify-center text-zinc-400 hover:text-red-500 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={btn.emoji || ''}
                      onChange={(e) =>
                        setRpButtons((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, emoji: e.target.value } : item))
                        )
                      }
                      placeholder="Emoji (e.g. 🎮)"
                      title="Optional Unicode or custom Discord emoji"
                      className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-[#14161A] border border-zinc-200 dark:border-white/[0.08] text-xs"
                    />
                    <select
                      value={btn.style || 'primary'}
                      onChange={(e) =>
                        setRpButtons((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, style: e.target.value as RolePanelButtonSpec['style'] }
                              : item
                          )
                        )
                      }
                      aria-label="Button color style"
                      className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-[#14161A] border border-zinc-200 dark:border-white/[0.08] text-xs"
                    >
                      <option value="primary">Blue (Primary)</option>
                      <option value="success">Green (Success)</option>
                      <option value="secondary">Gray (Secondary)</option>
                      <option value="danger">Red (Danger)</option>
                    </select>
                  </div>
                </div>
              ))}
              {rpButtons.some((b) => {
                const matched = allRoles.find((r) => r.id === b.role_id);
                return matched && !matched.assignable;
              }) && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    One or more selected roles sit above the bot&apos;s highest role. Move the bot role higher in Discord Server Settings → Roles so members can receive them.
                  </span>
                </p>
              )}
            </div>

            <button type="submit" disabled={saving || !rpChannelId.trim()} className={PRIMARY_BTN}>
              <Send className="w-3.5 h-3.5" />
              <span>Post Role Panel to Discord</span>
            </button>
          </form>

          <div className={`lg:col-span-6 space-y-4 ${CARD_CLS}`}>
            <h3 className="font-display font-semibold text-base pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
              Saved Role Panels ({rolePanels.length})
            </h3>
            {rolePanels.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400 py-10 text-center">
                No role panels created yet. Members click buttons on posted panels to toggle their own roles.
              </p>
            ) : (
              <div className="space-y-3">
                {rolePanels.map((p) => (
                  <div
                    key={p.id}
                    className="p-3.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm">{p.title}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleRepostRolePanel(p.id, p.channel_id)}
                          disabled={saving}
                          title="Repost panel to Discord"
                          className={GHOST_BTN}
                        >
                          <Send className="w-3 h-3" />
                          <span>Repost</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRolePanel(p.id)}
                          title="Remove panel record"
                          className="p-2 text-zinc-400 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">{p.guild_name}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {p.roles.map((r, i) => (
                        <span
                          key={i}
                          className="px-2 py-0.5 rounded-md bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.07] text-[11px]"
                        >
                          {r.emoji ? `${r.emoji} ` : ''}
                          {r.label}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: SUPPORT TICKETS */}
      {tab === 'tickets' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-5 space-y-4 ${CARD_CLS}`}>
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
              <h3 className="font-display font-semibold text-base">Ticket Settings</h3>
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={ticketConfig.enabled}
                  onChange={(e) => setTicketConfig({ ...ticketConfig, enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>Enabled</span>
              </label>
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                Ticket Category (optional)
              </label>
              {allCategories.length > 0 ? (
                <select
                  value={ticketConfig.category_id}
                  onChange={(e) => setTicketConfig({ ...ticketConfig, category_id: e.target.value })}
                  className={INPUT_CLS}
                >
                  <option value="">No category (server root)</option>
                  {allCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={ticketConfig.category_id}
                  onChange={(e) => setTicketConfig({ ...ticketConfig, category_id: e.target.value })}
                  placeholder="Optional Category ID"
                  className={`${INPUT_CLS} font-mono`}
                />
              )}
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                Staff / Support Role (optional)
              </label>
              {allRoles.length > 0 ? (
                <select
                  value={ticketConfig.support_role_id}
                  onChange={(e) => setTicketConfig({ ...ticketConfig, support_role_id: e.target.value })}
                  className={INPUT_CLS}
                >
                  <option value="">Admins only</option>
                  {allRoles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={ticketConfig.support_role_id}
                  onChange={(e) => setTicketConfig({ ...ticketConfig, support_role_id: e.target.value })}
                  placeholder="Optional Support Role ID"
                  className={`${INPUT_CLS} font-mono`}
                />
              )}
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Panel Title</label>
              <input
                type="text"
                value={ticketConfig.panel_title}
                onChange={(e) => setTicketConfig({ ...ticketConfig, panel_title: e.target.value })}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Panel Description</label>
              <textarea
                rows={2}
                value={ticketConfig.panel_description}
                onChange={(e) => setTicketConfig({ ...ticketConfig, panel_description: e.target.value })}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                Ticket Welcome Message ({'{user}'}, {'{server}'})
              </label>
              <textarea
                rows={2}
                value={ticketConfig.welcome_message}
                onChange={(e) => setTicketConfig({ ...ticketConfig, welcome_message: e.target.value })}
                className={INPUT_CLS}
              />
            </div>
            <button type="button" onClick={handleSaveTickets} disabled={saving} className={PRIMARY_BTN}>
              <Save className="w-3.5 h-3.5" />
              <span>Save Ticket Settings</span>
            </button>

            <div className="pt-4 border-t border-zinc-100 dark:border-white/[0.06] space-y-2.5">
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300">
                Post Open Ticket Panel
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                {allChannels.length > 0 ? (
                  <select
                    value={ticketChannelId}
                    onChange={(e) => setTicketChannelId(e.target.value)}
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-xs"
                  >
                    <option value="">Select channel...</option>
                    {allChannels.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={ticketChannelId}
                    onChange={(e) => setTicketChannelId(e.target.value)}
                    placeholder="Channel ID"
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono text-xs"
                  />
                )}
                <button
                  type="button"
                  onClick={handlePostTicketPanel}
                  disabled={saving || !ticketChannelId.trim()}
                  className={GHOST_BTN}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Post</span>
                </button>
              </div>
            </div>
          </div>

          <div className={`lg:col-span-7 space-y-4 ${CARD_CLS}`}>
            <h3 className="font-display font-semibold text-base pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
              Tickets &amp; Transcripts ({tickets.length})
            </h3>
            {tickets.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400 py-10 text-center">
                No support tickets yet. Post the ticket panel or run <code className="font-mono">/ticket</code> in Discord.
              </p>
            ) : (
              <div className="space-y-2.5">
                {tickets.map((tk) => (
                  <div
                    key={tk.id}
                    className="p-3.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold flex items-center gap-2">
                        <span className="font-mono">#{tk.channel_name}</span>
                        <span
                          className={
                            tk.status === 'open'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-zinc-500 dark:text-zinc-400'
                          }
                        >
                          {tk.status === 'open' ? 'Open' : 'Closed'}
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                        Opened by {tk.user_tag} · {tk.guild_name}
                        {tk.closed_by ? ` · Closed by ${tk.closed_by}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {tk.status === 'open' && (
                        <button
                          type="button"
                          onClick={() => handleCloseTicket(tk.id)}
                          disabled={saving}
                          className={GHOST_BTN}
                        >
                          <span>Close Ticket</span>
                        </button>
                      )}
                      {tk.transcript && (
                        <button
                          type="button"
                          onClick={() => setActiveTranscript(tk)}
                          className={GHOST_BTN}
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>Transcript</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteTicket(tk.id)}
                        title="Delete ticket record"
                        className="p-2 text-zinc-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {activeTranscript && (
              <div className="mt-4 p-4 rounded-xl bg-zinc-950 text-zinc-100 border border-white/10 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold">Transcript — #{activeTranscript.channel_name}</span>
                  <button
                    type="button"
                    onClick={() => setActiveTranscript(null)}
                    className="text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <pre className="text-[11px] font-mono whitespace-pre-wrap max-h-64 overflow-y-auto text-zinc-300 leading-relaxed">
                  {activeTranscript.transcript}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: ANONYMOUS STRANGER CHAT */}
      {tab === 'stranger' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className={`lg:col-span-6 space-y-4 ${CARD_CLS}`}>
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
              <div>
                <h3 className="font-display font-semibold text-base">Anonymous Stranger Chat</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Omegle-style random matching in private DMs (text messages only).
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={strangerConfig.enabled}
                  onChange={(e) => setStrangerConfig({ ...strangerConfig, enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>Enabled</span>
              </label>
            </div>

            <div className="space-y-2.5">
              <label className="flex items-center gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={strangerConfig.filter_profanity}
                  onChange={(e) => setStrangerConfig({ ...strangerConfig, filter_profanity: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>Enable profanity filter inside anonymous chats (uses your banned words list)</span>
              </label>
              <label className="flex items-center gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={strangerConfig.block_links}
                  onChange={(e) => setStrangerConfig({ ...strangerConfig, block_links: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>Block external URLs &amp; Discord invite links in anonymous chats</span>
              </label>
            </div>

            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Panel Title</label>
              <input
                type="text"
                value={strangerConfig.panel_title}
                onChange={(e) => setStrangerConfig({ ...strangerConfig, panel_title: e.target.value })}
                className={INPUT_CLS}
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Panel Description</label>
              <textarea
                rows={3}
                value={strangerConfig.panel_description}
                onChange={(e) => setStrangerConfig({ ...strangerConfig, panel_description: e.target.value })}
                className={INPUT_CLS}
              />
            </div>

            <button type="button" onClick={handleSaveStranger} disabled={saving} className={PRIMARY_BTN}>
              <Save className="w-3.5 h-3.5" />
              <span>Save Stranger Chat Settings</span>
            </button>

            <div className="pt-4 border-t border-zinc-100 dark:border-white/[0.06] space-y-2.5">
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300">
                Post Interactive Panel to Channel
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                {allChannels.length > 0 ? (
                  <select
                    value={strangerChannelId}
                    onChange={(e) => setStrangerChannelId(e.target.value)}
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-xs"
                  >
                    <option value="">Select channel...</option>
                    {allChannels.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={strangerChannelId}
                    onChange={(e) => setStrangerChannelId(e.target.value)}
                    placeholder="Channel ID"
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono text-xs"
                  />
                )}
                <button
                  type="button"
                  onClick={handlePostStrangerPanel}
                  disabled={saving || !strangerChannelId.trim()}
                  className={GHOST_BTN}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Post Panel</span>
                </button>
              </div>
            </div>
          </div>

          <div className={`lg:col-span-6 space-y-4 ${CARD_CLS}`}>
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
              <h3 className="font-display font-semibold text-base">Live Anonymous Activity</h3>
              {(strangerStats.activePairs > 0 || strangerStats.waitingCount > 0) && (
                <button
                  type="button"
                  onClick={handleEndAllStranger}
                  disabled={saving}
                  className="text-xs text-red-500 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>End All Active</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06]">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Active Pairs</div>
                <div className="font-display font-bold text-2xl tabular-nums mt-1 text-emerald-500">
                  {strangerStats.activePairs}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06]">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Waiting in Queue</div>
                <div className="font-display font-bold text-2xl tabular-nums mt-1 text-[#5865F2] dark:text-[#7C88FF]">
                  {strangerStats.waitingCount}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06]">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Total Sessions</div>
                <div className="font-display font-bold text-2xl tabular-nums mt-1">
                  {strangerStats.totalSessions.toLocaleString()}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06]">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Messages Relayed</div>
                <div className="font-display font-bold text-2xl tabular-nums mt-1">
                  {strangerStats.totalMessages.toLocaleString()}
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/70 dark:border-white/[0.06] space-y-2 text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
              <div className="font-semibold text-zinc-900 dark:text-zinc-100">Privacy &amp; Text-Only Protection</div>
              <p>• Neither user ever sees the other&apos;s Discord username, ID, or avatar.</p>
              <p>• Images, videos, files, and stickers are automatically rejected — <strong>text messages only</strong>.</p>
              <p>• Message contents are relayed live via private DMs and <strong>never saved</strong> to the database.</p>
              <p>
                • Members can run <code className="font-mono">/stranger</code> (or <code className="font-mono">!omegle</code>),
                and type <code className="font-mono">next</code>, <code className="font-mono">stop</code>, or click{' '}
                <strong>Report &amp; Leave</strong> inside their DM.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: SERVER UTILITIES (Confessions, AFK, Auto-Responder, Verification, Suggestions, Reminders) */}
      {tab === 'utilities' && (
        <ServerExtrasPanel token={token} botStatus={botStatus} onUnauthorized={onUnauthorized} />
      )}

      {/* TAB 6B: COMMUNITY PLUS (Reports, Staff Apps, Vouches, Media-Only, Auto-Thread, Counting, Booster, Voice Time) */}
      {tab === 'suite' && (
        <CommunitySuitePanel token={token} botStatus={botStatus} onUnauthorized={onUnauthorized} />
      )}

      {/* TAB 6C: SERVER TOOLS (Ghost Ping, Auto-Role, Goodbye, Invites, Auto-React, Embed Builder, Staff Notes) */}
      {tab === 'tools' && (
        <ServerToolsPanel token={token} botStatus={botStatus} onUnauthorized={onUnauthorized} />
      )}

      {/* TAB 7: ANTI-SPAM, ANTI-LINK & RAID PROTECTION */}
      {tab === 'shield' && (
        <div className="space-y-5">
          {/* Anti-Spam */}
          <div className={`${CARD_CLS} space-y-4`}>
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
              <div>
                <h3 className="font-display font-semibold text-base">Anti-Spam Flood Protection</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Automatically deletes flood messages and mutes users who send messages too rapidly.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={shield.antispam_enabled}
                  onChange={(e) => setShield({ ...shield, antispam_enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>Enabled</span>
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Max Messages</label>
                <input
                  type="number"
                  min={3}
                  max={25}
                  value={shield.spam_max_messages}
                  onChange={(e) => setShield({ ...shield, spam_max_messages: Number(e.target.value) })}
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Time Window (seconds)</label>
                <input
                  type="number"
                  min={2}
                  max={60}
                  value={shield.spam_window_sec}
                  onChange={(e) => setShield({ ...shield, spam_window_sec: Number(e.target.value) })}
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Auto-Mute (minutes)</label>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={shield.spam_mute_minutes}
                  onChange={(e) => setShield({ ...shield, spam_mute_minutes: Number(e.target.value) })}
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </div>
            </div>
          </div>

          {/* Anti-Link */}
          <div className={`${CARD_CLS} space-y-4`}>
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
              <div>
                <h3 className="font-display font-semibold text-base">Anti-Link &amp; Anti-Invite Guard</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Blocks unauthorized Discord server invites or external URLs (admins are always exempt).
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={shield.antilink_enabled}
                  onChange={(e) => setShield({ ...shield, antilink_enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>Enabled</span>
              </label>
            </div>
            <div className="flex flex-wrap gap-6">
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={shield.block_invites}
                  onChange={(e) => setShield({ ...shield, block_invites: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>Block Discord invite links (discord.gg/...)</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={shield.block_all_links}
                  onChange={(e) => setShield({ ...shield, block_all_links: e.target.checked })}
                  className="w-4 h-4 accent-[#5865F2]"
                />
                <span>Block all external URLs except whitelisted domains</span>
              </label>
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                Allowed Domains (comma-separated)
              </label>
              <input
                type="text"
                value={shield.allowed_domains}
                onChange={(e) => setShield({ ...shield, allowed_domains: e.target.value })}
                placeholder="youtube.com, github.com, tenor.com"
                className={`${INPUT_CLS} font-mono`}
              />
            </div>
          </div>

          {/* Raid Protection */}
          <div className={`${CARD_CLS} space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
              <div>
                <h3 className="font-display font-semibold text-base">Raid Protection</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Detects mass-join surges (requires Server Members Intent enabled in Bot Settings).
                </p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleSaveShield({ raid_mode_active: !shield.raid_mode_active })}
                  disabled={saving}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                    shield.raid_mode_active
                      ? 'bg-red-600 hover:bg-red-700 text-white'
                      : 'border border-zinc-200 dark:border-white/[0.1] hover:bg-zinc-50 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  {shield.raid_mode_active ? 'Disable Raid Lock' : 'Activate Raid Lock'}
                </button>
                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shield.raid_protection_enabled}
                    onChange={(e) => setShield({ ...shield, raid_protection_enabled: e.target.checked })}
                    className="w-4 h-4 accent-[#5865F2]"
                  />
                  <span>Auto-Detect</span>
                </label>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Join Threshold</label>
                <input
                  type="number"
                  min={3}
                  max={50}
                  value={shield.raid_join_threshold}
                  onChange={(e) => setShield({ ...shield, raid_join_threshold: Number(e.target.value) })}
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Within (seconds)</label>
                <input
                  type="number"
                  min={5}
                  max={120}
                  value={shield.raid_window_sec}
                  onChange={(e) => setShield({ ...shield, raid_window_sec: Number(e.target.value) })}
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Raid Action</label>
                <select
                  value={shield.raid_action}
                  onChange={(e) => setShield({ ...shield, raid_action: e.target.value as 'alert' | 'timeout' | 'kick' })}
                  className={INPUT_CLS}
                >
                  <option value="alert">Alert Staff Only</option>
                  <option value="timeout">Auto-Timeout (10m)</option>
                  <option value="kick">Auto-Kick New Joins</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Alert Channel</label>
                {allChannels.length > 0 ? (
                  <select
                    value={shield.raid_alert_channel_id}
                    onChange={(e) => setShield({ ...shield, raid_alert_channel_id: e.target.value })}
                    className={INPUT_CLS}
                  >
                    <option value="">System channel</option>
                    {allChannels.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={shield.raid_alert_channel_id}
                    onChange={(e) => setShield({ ...shield, raid_alert_channel_id: e.target.value })}
                    placeholder="Channel ID"
                    className={`${INPUT_CLS} font-mono`}
                  />
                )}
              </div>
            </div>
          </div>

          <button type="button" onClick={() => handleSaveShield()} disabled={saving} className={PRIMARY_BTN}>
            <Save className="w-3.5 h-3.5" />
            <span>Save All Shield Settings</span>
          </button>
        </div>
      )}
    </div>
  );
};
