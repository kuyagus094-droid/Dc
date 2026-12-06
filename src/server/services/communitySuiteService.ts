import crypto from 'crypto';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ModalBuilder,
  PermissionsBitField,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type Client,
  type GuildMember,
  type Message,
  type ModalSubmitInteraction,
  type PartialGuildMember,
  type VoiceState,
} from 'discord.js';
import { db } from '../config/database.ts';
import { logActivity } from './logService.ts';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface SuiteConfig {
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

export interface MemberReportItem {
  id: string;
  guild_id: string;
  reporter_id: string;
  reporter_tag: string;
  target_id: string;
  target_tag: string;
  reason: string;
  channel_id: string;
  status: 'open' | 'warned' | 'muted' | 'dismissed';
  action_taken: string;
  staff_tag: string;
  created_at: string;
}

export interface StaffApplicationItem {
  id: string;
  guild_id: string;
  user_id: string;
  user_tag: string;
  role_applied: string;
  age_tz: string;
  experience: string;
  reason: string;
  status: 'pending' | 'accepted' | 'rejected';
  staff_tag: string;
  created_at: string;
}

export interface VouchItem {
  id: number;
  guild_id: string;
  from_user_id: string;
  from_user_tag: string;
  to_user_id: string;
  to_user_tag: string;
  comment: string;
  created_at: string;
}

export interface VouchLeaderboardEntry {
  to_user_id: string;
  to_user_tag: string;
  count: number;
}

export interface VoiceTimeEntry {
  guild_id: string;
  user_id: string;
  user_tag: string;
  total_seconds: number;
  sessions: number;
  active_seconds: number;
}

// ---------------------------------------------------------------------------
// Schema bootstrap (safe lazy init — auto-synced to PostgreSQL via db Proxy)
// ---------------------------------------------------------------------------
let tablesReady = false;

export function ensureSuiteTables(): void {
  if (tablesReady) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS suite_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      report_channel_id TEXT NOT NULL DEFAULT '',
      apply_enabled INTEGER NOT NULL DEFAULT 1,
      apply_channel_id TEXT NOT NULL DEFAULT '',
      apply_panel_title TEXT NOT NULL DEFAULT 'Staff Applications',
      apply_panel_desc TEXT NOT NULL DEFAULT 'Interested in helping moderate and grow our community? Click **Apply Now** below to submit a quick application.',
      apply_roles TEXT NOT NULL DEFAULT 'Moderator, Helper, Event Host',
      vouch_enabled INTEGER NOT NULL DEFAULT 1,
      vouch_cooldown_mins INTEGER NOT NULL DEFAULT 60,
      counting_enabled INTEGER NOT NULL DEFAULT 1,
      counting_channel_id TEXT NOT NULL DEFAULT '',
      counting_current INTEGER NOT NULL DEFAULT 0,
      counting_high_score INTEGER NOT NULL DEFAULT 0,
      counting_last_user_id TEXT NOT NULL DEFAULT '',
      booster_enabled INTEGER NOT NULL DEFAULT 1,
      booster_channel_id TEXT NOT NULL DEFAULT '',
      booster_message TEXT NOT NULL DEFAULT 'Thank you {user} for boosting **{server}**! We now have **{boosts}** server boost(s)! 💜',
      voicetime_enabled INTEGER NOT NULL DEFAULT 1,
      voicetime_xp_per_min INTEGER NOT NULL DEFAULT 2,
      media_only_channels_json TEXT NOT NULL DEFAULT '[]',
      auto_thread_channels_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS member_reports (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      reporter_id TEXT NOT NULL,
      reporter_tag TEXT NOT NULL DEFAULT '',
      target_id TEXT NOT NULL,
      target_tag TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL,
      channel_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      action_taken TEXT NOT NULL DEFAULT '',
      staff_tag TEXT NOT NULL DEFAULT '',
      staff_channel_id TEXT NOT NULL DEFAULT '',
      staff_message_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS staff_applications (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_tag TEXT NOT NULL DEFAULT '',
      role_applied TEXT NOT NULL DEFAULT '',
      age_tz TEXT NOT NULL DEFAULT '',
      experience TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      staff_tag TEXT NOT NULL DEFAULT '',
      staff_channel_id TEXT NOT NULL DEFAULT '',
      staff_message_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_vouches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      from_user_id TEXT NOT NULL,
      from_user_tag TEXT NOT NULL DEFAULT '',
      to_user_id TEXT NOT NULL,
      to_user_tag TEXT NOT NULL DEFAULT '',
      comment TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS voice_time_stats (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_tag TEXT NOT NULL DEFAULT '',
      total_seconds INTEGER NOT NULL DEFAULT 0,
      sessions INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (guild_id, user_id)
    );
  `);
  db.prepare(`INSERT OR IGNORE INTO suite_config (id) VALUES (1)`).run();
  tablesReady = true;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function parseIdArray(raw: unknown): string[] {
  try {
    const arr = JSON.parse(String(raw || '[]'));
    if (!Array.isArray(arr)) return [];
    return Array.from(new Set(arr.map((x) => String(x).trim()).filter(Boolean)));
  } catch {
    return [];
  }
}

function isAdminMember(
  userId: string,
  memberPermissions: unknown,
  adminUserIdsRaw: string
): boolean {
  const allowed = (adminUserIdsRaw || '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowed.includes(userId)) return true;
  if (
    memberPermissions &&
    typeof (memberPermissions as { has?: unknown }).has === 'function'
  ) {
    const perms = memberPermissions as PermissionsBitField;
    return (
      perms.has(PermissionsBitField.Flags.Administrator) ||
      perms.has(PermissionsBitField.Flags.ManageGuild) ||
      perms.has(PermissionsBitField.Flags.ModerateMembers)
    );
  }
  return false;
}

function autoDetectChannel(
  client: Client | null,
  guildId: string,
  keywords: string[]
): string {
  if (!client?.isReady() || !guildId) return '';
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return '';
  const candidates = Array.from(guild.channels.cache.values()).filter(
    (c) =>
      c &&
      (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement)
  );
  const norm = candidates.map((c) => ({
    id: c.id,
    name: (c.name || '').toLowerCase().replace(/^#/, '').trim(),
  }));
  for (const kw of keywords) {
    const exact = norm.find((c) => c.name === kw);
    if (exact) return exact.id;
  }
  for (const kw of keywords) {
    const partial = norm.find((c) => c.name.includes(kw));
    if (partial) return partial.id;
  }
  return '';
}

async function fetchSendableChannel(client: Client | null, channelId: string) {
  if (!client?.isReady()) throw new Error('Discord bot is not connected.');
  const clean = channelId.trim().replace(/[<#>]/g, '');
  if (!clean) throw new Error('Please choose a Discord channel.');
  const ch = await client.channels.fetch(clean).catch(() => null);
  if (!ch || !('send' in ch)) {
    throw new Error('Selected channel was not found or bot cannot send messages there.');
  }
  return ch as unknown as {
    id: string;
    name?: string;
    guild?: { id: string; name: string };
    send: (payload: unknown) => Promise<{ id: string }>;
    messages?: { fetch: (id: string) => Promise<{ edit: (p: unknown) => Promise<unknown> }> };
  };
}

export function formatDurationCompact(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (mins > 0) parts.push(`${mins}m`);
  if (parts.length === 0) parts.push(`${secs}s`);
  return parts.join(' ');
}

// ---------------------------------------------------------------------------
// Config CRUD
// ---------------------------------------------------------------------------
export function getSuiteConfig(): SuiteConfig {
  ensureSuiteTables();
  const row = db.prepare(`SELECT * FROM suite_config WHERE id = 1`).get() as
    | Record<string, unknown>
    | undefined;
  return {
    report_channel_id: String(row?.report_channel_id || ''),
    apply_enabled: Boolean(row?.apply_enabled ?? 1),
    apply_channel_id: String(row?.apply_channel_id || ''),
    apply_panel_title: String(row?.apply_panel_title || 'Staff Applications'),
    apply_panel_desc: String(
      row?.apply_panel_desc ||
        'Interested in helping moderate and grow our community? Click **Apply Now** below to submit a quick application.'
    ),
    apply_roles: String(row?.apply_roles || 'Moderator, Helper, Event Host'),
    vouch_enabled: Boolean(row?.vouch_enabled ?? 1),
    vouch_cooldown_mins: Number(row?.vouch_cooldown_mins ?? 60),
    counting_enabled: Boolean(row?.counting_enabled ?? 1),
    counting_channel_id: String(row?.counting_channel_id || ''),
    counting_current: Number(row?.counting_current ?? 0),
    counting_high_score: Number(row?.counting_high_score ?? 0),
    counting_last_user_id: String(row?.counting_last_user_id || ''),
    booster_enabled: Boolean(row?.booster_enabled ?? 1),
    booster_channel_id: String(row?.booster_channel_id || ''),
    booster_message: String(
      row?.booster_message ||
        'Thank you {user} for boosting **{server}**! We now have **{boosts}** server boost(s)! 💜'
    ),
    voicetime_enabled: Boolean(row?.voicetime_enabled ?? 1),
    voicetime_xp_per_min: Number(row?.voicetime_xp_per_min ?? 2),
    media_only_channels: parseIdArray(row?.media_only_channels_json),
    auto_thread_channels: parseIdArray(row?.auto_thread_channels_json),
  };
}

export function updateSuiteConfig(patch: Partial<SuiteConfig>): SuiteConfig {
  const cur = getSuiteConfig();
  const next: SuiteConfig = {
    report_channel_id:
      patch.report_channel_id !== undefined
        ? String(patch.report_channel_id).replace(/[<#>]/g, '').trim()
        : cur.report_channel_id,
    apply_enabled: patch.apply_enabled !== undefined ? Boolean(patch.apply_enabled) : cur.apply_enabled,
    apply_channel_id:
      patch.apply_channel_id !== undefined
        ? String(patch.apply_channel_id).replace(/[<#>]/g, '').trim()
        : cur.apply_channel_id,
    apply_panel_title:
      typeof patch.apply_panel_title === 'string' && patch.apply_panel_title.trim()
        ? patch.apply_panel_title.trim().slice(0, 120)
        : cur.apply_panel_title,
    apply_panel_desc:
      typeof patch.apply_panel_desc === 'string' && patch.apply_panel_desc.trim()
        ? patch.apply_panel_desc.trim().slice(0, 1000)
        : cur.apply_panel_desc,
    apply_roles:
      typeof patch.apply_roles === 'string' && patch.apply_roles.trim()
        ? patch.apply_roles.trim().slice(0, 200)
        : cur.apply_roles,
    vouch_enabled: patch.vouch_enabled !== undefined ? Boolean(patch.vouch_enabled) : cur.vouch_enabled,
    vouch_cooldown_mins:
      patch.vouch_cooldown_mins !== undefined
        ? Math.max(0, Math.min(10080, Math.floor(Number(patch.vouch_cooldown_mins) || 0)))
        : cur.vouch_cooldown_mins,
    counting_enabled:
      patch.counting_enabled !== undefined ? Boolean(patch.counting_enabled) : cur.counting_enabled,
    counting_channel_id:
      patch.counting_channel_id !== undefined
        ? String(patch.counting_channel_id).replace(/[<#>]/g, '').trim()
        : cur.counting_channel_id,
    counting_current:
      patch.counting_current !== undefined
        ? Math.max(0, Math.floor(Number(patch.counting_current) || 0))
        : cur.counting_current,
    counting_high_score:
      patch.counting_high_score !== undefined
        ? Math.max(0, Math.floor(Number(patch.counting_high_score) || 0))
        : cur.counting_high_score,
    counting_last_user_id:
      patch.counting_last_user_id !== undefined
        ? String(patch.counting_last_user_id).trim()
        : cur.counting_last_user_id,
    booster_enabled:
      patch.booster_enabled !== undefined ? Boolean(patch.booster_enabled) : cur.booster_enabled,
    booster_channel_id:
      patch.booster_channel_id !== undefined
        ? String(patch.booster_channel_id).replace(/[<#>]/g, '').trim()
        : cur.booster_channel_id,
    booster_message:
      typeof patch.booster_message === 'string' && patch.booster_message.trim()
        ? patch.booster_message.trim().slice(0, 1000)
        : cur.booster_message,
    voicetime_enabled:
      patch.voicetime_enabled !== undefined ? Boolean(patch.voicetime_enabled) : cur.voicetime_enabled,
    voicetime_xp_per_min:
      patch.voicetime_xp_per_min !== undefined
        ? Math.max(0, Math.min(50, Math.floor(Number(patch.voicetime_xp_per_min) || 0)))
        : cur.voicetime_xp_per_min,
    media_only_channels: Array.isArray(patch.media_only_channels)
      ? Array.from(new Set(patch.media_only_channels.map((x) => String(x).replace(/[<#>]/g, '').trim()).filter(Boolean)))
      : cur.media_only_channels,
    auto_thread_channels: Array.isArray(patch.auto_thread_channels)
      ? Array.from(new Set(patch.auto_thread_channels.map((x) => String(x).replace(/[<#>]/g, '').trim()).filter(Boolean)))
      : cur.auto_thread_channels,
  };

  db.prepare(`
    UPDATE suite_config SET
      report_channel_id = ?, apply_enabled = ?, apply_channel_id = ?,
      apply_panel_title = ?, apply_panel_desc = ?, apply_roles = ?,
      vouch_enabled = ?, vouch_cooldown_mins = ?,
      counting_enabled = ?, counting_channel_id = ?, counting_current = ?,
      counting_high_score = ?, counting_last_user_id = ?,
      booster_enabled = ?, booster_channel_id = ?, booster_message = ?,
      voicetime_enabled = ?, voicetime_xp_per_min = ?,
      media_only_channels_json = ?, auto_thread_channels_json = ?,
      updated_at = datetime('now')
    WHERE id = 1
  `).run(
    next.report_channel_id,
    next.apply_enabled ? 1 : 0,
    next.apply_channel_id,
    next.apply_panel_title,
    next.apply_panel_desc,
    next.apply_roles,
    next.vouch_enabled ? 1 : 0,
    next.vouch_cooldown_mins,
    next.counting_enabled ? 1 : 0,
    next.counting_channel_id,
    next.counting_current,
    next.counting_high_score,
    next.counting_last_user_id,
    next.booster_enabled ? 1 : 0,
    next.booster_channel_id,
    next.booster_message,
    next.voicetime_enabled ? 1 : 0,
    next.voicetime_xp_per_min,
    JSON.stringify(next.media_only_channels),
    JSON.stringify(next.auto_thread_channels)
  );
  return next;
}

export function toggleChannelRule(
  mode: 'media_only' | 'auto_thread',
  channelId: string,
  forceState?: boolean
): { enabled: boolean; channels: string[] } {
  const clean = channelId.replace(/[<#>]/g, '').trim();
  const cfg = getSuiteConfig();
  const list = mode === 'media_only' ? [...cfg.media_only_channels] : [...cfg.auto_thread_channels];
  const exists = list.includes(clean);
  const nextEnabled = forceState !== undefined ? forceState : !exists;
  const nextList = nextEnabled
    ? Array.from(new Set([...list, clean]))
    : list.filter((id) => id !== clean);
  if (mode === 'media_only') {
    updateSuiteConfig({ media_only_channels: nextList });
  } else {
    updateSuiteConfig({ auto_thread_channels: nextList });
  }
  return { enabled: nextEnabled, channels: nextList };
}

// ---------------------------------------------------------------------------
// 1. SILENT MEMBER REPORT (/report)
// ---------------------------------------------------------------------------
export function listReports(limit = 50): MemberReportItem[] {
  ensureSuiteTables();
  return db
    .prepare(`SELECT * FROM member_reports ORDER BY created_at DESC LIMIT ?`)
    .all(limit) as MemberReportItem[];
}

function buildReportStaffPayload(r: MemberReportItem) {
  const isClosed = r.status !== 'open';
  const color =
    r.status === 'open'
      ? 0xef4444
      : r.status === 'warned'
        ? 0xf59e0b
        : r.status === 'muted'
          ? 0xdc2626
          : 0x6b7280;

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`sacred_report_warn:${r.id}`)
      .setLabel('Warn User')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('⚠️')
      .setDisabled(isClosed),
    new ButtonBuilder()
      .setCustomId(`sacred_report_mute:${r.id}`)
      .setLabel('Mute 10m')
      .setStyle(ButtonStyle.Danger)
      .setEmoji('🔇')
      .setDisabled(isClosed),
    new ButtonBuilder()
      .setCustomId(`sacred_report_dismiss:${r.id}`)
      .setLabel('Dismiss')
      .setStyle(ButtonStyle.Success)
      .setEmoji('✅')
      .setDisabled(isClosed)
  );

  return {
    embeds: [
      {
        color,
        title: `🚨 Member Report · ${r.id}`,
        fields: [
          { name: 'Reported Member', value: `<@${r.target_id}> (${r.target_tag})`, inline: true },
          { name: 'Reported By', value: `<@${r.reporter_id}> (${r.reporter_tag})`, inline: true },
          { name: 'Channel', value: r.channel_id ? `<#${r.channel_id}>` : 'Unknown', inline: true },
          { name: 'Reason', value: r.reason.slice(0, 1000) },
          ...(isClosed
            ? [{ name: 'Resolution', value: `**${r.action_taken || r.status}** by ${r.staff_tag || 'Staff'}` }]
            : []),
        ],
        footer: { text: `Status: ${r.status.toUpperCase()}` },
        timestamp: new Date().toISOString(),
      },
    ],
    components: [row],
  };
}

export async function submitMemberReport(
  client: Client | null,
  params: {
    guildId: string;
    channelId: string;
    reporterId: string;
    reporterTag: string;
    targetId: string;
    targetTag: string;
    reason: string;
  }
): Promise<{ id: string; sentToStaffChannel: boolean }> {
  ensureSuiteTables();
  const reason = params.reason.trim().slice(0, 1000);
  if (!reason) throw new Error('Please provide a reason for your report.');
  if (params.reporterId === params.targetId) {
    throw new Error('You cannot report yourself.');
  }

  const id = `RPT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const cfg = getSuiteConfig();
  const staffChannelId =
    cfg.report_channel_id ||
    autoDetectChannel(client, params.guildId, [
      'reports',
      'report',
      'mod-log',
      'mod-logs',
      'modlog',
      'staff',
      'admin',
    ]);

  let staffMsgId = '';
  let sentToStaffChannel = false;

  const item: MemberReportItem = {
    id,
    guild_id: params.guildId,
    reporter_id: params.reporterId,
    reporter_tag: params.reporterTag,
    target_id: params.targetId,
    target_tag: params.targetTag,
    reason,
    channel_id: params.channelId,
    status: 'open',
    action_taken: '',
    staff_tag: '',
    created_at: new Date().toISOString(),
  };

  if (staffChannelId && client?.isReady()) {
    try {
      const ch = await fetchSendableChannel(client, staffChannelId);
      const sent = await ch.send(buildReportStaffPayload(item));
      staffMsgId = sent.id;
      sentToStaffChannel = true;
    } catch {
      // Fall back to dashboard queue only
    }
  }

  db.prepare(`
    INSERT INTO member_reports
      (id, guild_id, reporter_id, reporter_tag, target_id, target_tag, reason, channel_id, status, staff_channel_id, staff_message_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)
  `).run(
    id,
    params.guildId,
    params.reporterId,
    params.reporterTag,
    params.targetId,
    params.targetTag,
    reason,
    params.channelId,
    sentToStaffChannel ? staffChannelId : '',
    staffMsgId
  );

  logActivity('warn', 'bot', `Member report ${id}: ${params.reporterTag} reported ${params.targetTag}`);
  return { id, sentToStaffChannel };
}

export async function resolveMemberReport(
  client: Client | null,
  reportId: string,
  action: 'warned' | 'muted' | 'dismissed',
  staffTag: string
): Promise<{ report: MemberReportItem; note: string }> {
  ensureSuiteTables();
  const row = db
    .prepare(`SELECT * FROM member_reports WHERE id = ?`)
    .get(reportId) as (MemberReportItem & { staff_channel_id?: string; staff_message_id?: string }) | undefined;
  if (!row) throw new Error('Report not found.');

  let note = 'Dismissed';
  if (action === 'warned') {
    note = 'Warned user';
    if (client?.isReady()) {
      const user = await client.users.fetch(row.target_id).catch(() => null);
      if (user) {
        await user
          .send(`⚠️ You received a **staff warning** in the server.\n**Reason:** ${row.reason}`)
          .catch(() => {});
      }
    }
  } else if (action === 'muted') {
    note = 'Muted for 10 minutes';
    if (client?.isReady() && row.guild_id) {
      const guild = client.guilds.cache.get(row.guild_id);
      const member = guild ? await guild.members.fetch(row.target_id).catch(() => null) : null;
      if (member && member.moderatable) {
        await member.timeout(10 * 60_000, `Report ${row.id}: ${row.reason}`).catch(() => {
          note = 'Marked muted (bot lacked timeout permission)';
        });
      } else {
        note = 'Marked muted (could not timeout member — check bot role hierarchy)';
      }
    }
  }

  db.prepare(`
    UPDATE member_reports SET status = ?, action_taken = ?, staff_tag = ? WHERE id = ?
  `).run(action, note, staffTag, reportId);

  const updated = db.prepare(`SELECT * FROM member_reports WHERE id = ?`).get(reportId) as MemberReportItem;

  if (row.staff_channel_id && row.staff_message_id && client?.isReady()) {
    try {
      const ch = await fetchSendableChannel(client, row.staff_channel_id);
      const msg = await ch.messages?.fetch(row.staff_message_id).catch(() => null);
      if (msg) await msg.edit(buildReportStaffPayload(updated)).catch(() => {});
    } catch {
      // ignore edit errors
    }
  }

  logActivity('info', 'bot', `Report ${reportId} resolved (${note}) by ${staffTag}`);
  return { report: updated, note };
}

export function deleteReport(reportId: string): MemberReportItem[] {
  ensureSuiteTables();
  db.prepare(`DELETE FROM member_reports WHERE id = ?`).run(reportId);
  return listReports();
}

// ---------------------------------------------------------------------------
// 2. STAFF APPLICATION SYSTEM (/apply)
// ---------------------------------------------------------------------------
export function listApplications(limit = 50): StaffApplicationItem[] {
  ensureSuiteTables();
  return db
    .prepare(`SELECT * FROM staff_applications ORDER BY created_at DESC LIMIT ?`)
    .all(limit) as StaffApplicationItem[];
}

export function buildApplyPanelPayload() {
  const cfg = getSuiteConfig();
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('sacred_apply_open')
      .setLabel('Apply Now')
      .setEmoji('📝')
      .setStyle(ButtonStyle.Primary)
  );
  return {
    embeds: [
      {
        color: 0x5865f2,
        title: `📋 ${cfg.apply_panel_title}`,
        description: cfg.apply_panel_desc,
        fields: [
          { name: 'Open Positions', value: cfg.apply_roles || 'Moderator, Helper' },
        ],
        footer: { text: 'Click Apply Now to fill out the private application form' },
      },
    ],
    components: [row],
  };
}

export async function postApplyPanel(client: Client | null, channelId: string) {
  const ch = await fetchSendableChannel(client, channelId);
  await ch.send(buildApplyPanelPayload());
  return { channelName: ch.name || ch.id };
}

export function buildApplyModal(): ModalBuilder {
  const cfg = getSuiteConfig();
  const modal = new ModalBuilder()
    .setCustomId('sacred_apply_modal')
    .setTitle('Staff Application Form');

  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId('role_applied')
        .setLabel('Role Applying For')
        .setPlaceholder(cfg.apply_roles.slice(0, 90) || 'Moderator / Helper')
        .setStyle(TextInputStyle.Short)
        .setMaxLength(80)
        .setRequired(true)
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId('age_tz')
        .setLabel('Age & Active Hours / Timezone')
        .setPlaceholder('e.g. 19, PH Time (6PM - 11PM daily)')
        .setStyle(TextInputStyle.Short)
        .setMaxLength(100)
        .setRequired(true)
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId('experience')
        .setLabel('Past Mod / Community Experience')
        .setPlaceholder('Share any servers or experience you have (or None)...')
        .setStyle(TextInputStyle.Paragraph)
        .setMaxLength(600)
        .setRequired(true)
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId('reason')
        .setLabel('Why should we accept you?')
        .setPlaceholder('Tell us how you can help this server...')
        .setStyle(TextInputStyle.Paragraph)
        .setMaxLength(800)
        .setRequired(true)
    )
  );
  return modal;
}

function buildApplicationStaffPayload(a: StaffApplicationItem) {
  const decided = a.status !== 'pending';
  const color = a.status === 'accepted' ? 0x10b981 : a.status === 'rejected' ? 0xef4444 : 0x5865f2;
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`sacred_apply_accept:${a.id}`)
      .setLabel('Accept')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success)
      .setDisabled(decided),
    new ButtonBuilder()
      .setCustomId(`sacred_apply_reject:${a.id}`)
      .setLabel('Reject')
      .setEmoji('❌')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(decided)
  );
  return {
    embeds: [
      {
        color,
        title: `📝 Staff Application · ${a.id}`,
        fields: [
          { name: 'Applicant', value: `<@${a.user_id}> (${a.user_tag})`, inline: true },
          { name: 'Position', value: a.role_applied, inline: true },
          { name: 'Age & Schedule', value: a.age_tz, inline: true },
          { name: 'Experience', value: a.experience.slice(0, 1000) },
          { name: 'Why Accept', value: a.reason.slice(0, 1000) },
          ...(decided
            ? [{ name: 'Decision', value: `**${a.status.toUpperCase()}** by ${a.staff_tag || 'Admin'}` }]
            : []),
        ],
        footer: { text: `Status: ${a.status.toUpperCase()}` },
        timestamp: new Date().toISOString(),
      },
    ],
    components: [row],
  };
}

export async function submitStaffApplication(
  client: Client | null,
  params: {
    guildId: string;
    userId: string;
    userTag: string;
    roleApplied: string;
    ageTz: string;
    experience: string;
    reason: string;
  }
): Promise<{ id: string }> {
  ensureSuiteTables();
  const id = `APP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const cfg = getSuiteConfig();
  const staffChannelId =
    cfg.apply_channel_id ||
    autoDetectChannel(client, params.guildId, [
      'applications',
      'staff-apps',
      'apply-review',
      'staff',
      'mod-log',
      'admin',
    ]);

  const item: StaffApplicationItem = {
    id,
    guild_id: params.guildId,
    user_id: params.userId,
    user_tag: params.userTag,
    role_applied: params.roleApplied.trim().slice(0, 80),
    age_tz: params.ageTz.trim().slice(0, 100),
    experience: params.experience.trim().slice(0, 600),
    reason: params.reason.trim().slice(0, 800),
    status: 'pending',
    staff_tag: '',
    created_at: new Date().toISOString(),
  };

  let staffMsgId = '';
  let sentChId = '';
  if (staffChannelId && client?.isReady()) {
    try {
      const ch = await fetchSendableChannel(client, staffChannelId);
      const sent = await ch.send(buildApplicationStaffPayload(item));
      staffMsgId = sent.id;
      sentChId = staffChannelId;
    } catch {
      // dashboard only fallback
    }
  }

  db.prepare(`
    INSERT INTO staff_applications
      (id, guild_id, user_id, user_tag, role_applied, age_tz, experience, reason, status, staff_channel_id, staff_message_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
  `).run(
    id,
    item.guild_id,
    item.user_id,
    item.user_tag,
    item.role_applied,
    item.age_tz,
    item.experience,
    item.reason,
    sentChId,
    staffMsgId
  );

  logActivity('info', 'bot', `New staff application ${id} from ${item.user_tag} for ${item.role_applied}`);
  return { id };
}

export async function reviewStaffApplication(
  client: Client | null,
  appId: string,
  decision: 'accepted' | 'rejected',
  staffTag: string
): Promise<{ app: StaffApplicationItem; dmSent: boolean }> {
  ensureSuiteTables();
  const row = db
    .prepare(`SELECT * FROM staff_applications WHERE id = ?`)
    .get(appId) as (StaffApplicationItem & { staff_channel_id?: string; staff_message_id?: string }) | undefined;
  if (!row) throw new Error('Application not found.');

  db.prepare(`UPDATE staff_applications SET status = ?, staff_tag = ? WHERE id = ?`).run(
    decision,
    staffTag,
    appId
  );
  const updated = db
    .prepare(`SELECT * FROM staff_applications WHERE id = ?`)
    .get(appId) as StaffApplicationItem;

  let dmSent = false;
  if (client?.isReady()) {
    const guildName = client.guilds.cache.get(row.guild_id)?.name || 'our server';
    const user = await client.users.fetch(row.user_id).catch(() => null);
    if (user) {
      const text =
        decision === 'accepted'
          ? `🎉 Congratulations! Your staff application **(${row.id})** for **${row.role_applied}** in **${guildName}** has been **ACCEPTED**! A server admin will contact you shortly.`
          : `Thanks for applying for **${row.role_applied}** in **${guildName}** (**${row.id}**). Unfortunately, your application was **not accepted** this time. Feel free to reapply in the future!`;
      await user
        .send(text)
        .then(() => {
          dmSent = true;
        })
        .catch(() => {});
    }

    if (row.staff_channel_id && row.staff_message_id) {
      try {
        const ch = await fetchSendableChannel(client, row.staff_channel_id);
        const msg = await ch.messages?.fetch(row.staff_message_id).catch(() => null);
        if (msg) await msg.edit(buildApplicationStaffPayload(updated)).catch(() => {});
      } catch {
        // ignore
      }
    }
  }

  logActivity('success', 'bot', `Application ${appId} marked ${decision} by ${staffTag}`);
  return { app: updated, dmSent };
}

export function deleteApplication(appId: string): StaffApplicationItem[] {
  ensureSuiteTables();
  db.prepare(`DELETE FROM staff_applications WHERE id = ?`).run(appId);
  return listApplications();
}

// ---------------------------------------------------------------------------
// 3. VOUCH / REPUTATION SYSTEM (/vouch, /rep)
// ---------------------------------------------------------------------------
export function giveVouch(params: {
  guildId: string;
  fromUserId: string;
  fromUserTag: string;
  toUserId: string;
  toUserTag: string;
  comment: string;
}): { ok: boolean; message: string; total?: number } {
  ensureSuiteTables();
  const cfg = getSuiteConfig();
  if (!cfg.vouch_enabled) {
    return { ok: false, message: 'The vouch / reputation system is currently disabled.' };
  }
  if (params.fromUserId === params.toUserId) {
    return { ok: false, message: 'You cannot vouch for yourself!' };
  }

  if (cfg.vouch_cooldown_mins > 0) {
    const last = db
      .prepare(
        `SELECT created_at FROM user_vouches WHERE guild_id = ? AND from_user_id = ? AND to_user_id = ? ORDER BY id DESC LIMIT 1`
      )
      .get(params.guildId, params.fromUserId, params.toUserId) as { created_at: string } | undefined;
    if (last?.created_at) {
      const elapsedMs = Date.now() - new Date(`${last.created_at.replace(' ', 'T')}Z`).getTime();
      const cooldownMs = cfg.vouch_cooldown_mins * 60_000;
      if (elapsedMs >= 0 && elapsedMs < cooldownMs) {
        const remainMins = Math.ceil((cooldownMs - elapsedMs) / 60_000);
        return {
          ok: false,
          message: `Please wait **${remainMins}m** before vouching for **${params.toUserTag}** again.`,
        };
      }
    }
  }

  const cleanComment = (params.comment || 'Trusted & helpful member!').trim().slice(0, 300);
  db.prepare(`
    INSERT INTO user_vouches (guild_id, from_user_id, from_user_tag, to_user_id, to_user_tag, comment)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    params.guildId,
    params.fromUserId,
    params.fromUserTag,
    params.toUserId,
    params.toUserTag,
    cleanComment
  );

  const countRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM user_vouches WHERE guild_id = ? AND to_user_id = ?`)
    .get(params.guildId, params.toUserId) as { cnt: number };
  const total = Number(countRow?.cnt || 1);
  return {
    ok: true,
    total,
    message: `⭐ You gave **+1 vouch** to <@${params.toUserId}>! They now have **${total}** vouch(es).`,
  };
}

export function getUserVouches(guildId: string, userId: string, limit = 10) {
  ensureSuiteTables();
  const totalRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM user_vouches WHERE guild_id = ? AND to_user_id = ?`)
    .get(guildId, userId) as { cnt: number };
  const recent = db
    .prepare(
      `SELECT * FROM user_vouches WHERE guild_id = ? AND to_user_id = ? ORDER BY id DESC LIMIT ?`
    )
    .all(guildId, userId, limit) as VouchItem[];
  return { total: Number(totalRow?.cnt || 0), recent };
}

export function getVouchLeaderboard(guildId?: string, limit = 15): VouchLeaderboardEntry[] {
  ensureSuiteTables();
  if (guildId) {
    return db
      .prepare(`
        SELECT to_user_id, MAX(to_user_tag) AS to_user_tag, COUNT(*) AS count
        FROM user_vouches
        WHERE guild_id = ?
        GROUP BY to_user_id
        ORDER BY count DESC
        LIMIT ?
      `)
      .all(guildId, limit) as VouchLeaderboardEntry[];
  }
  return db
    .prepare(`
      SELECT to_user_id, MAX(to_user_tag) AS to_user_tag, COUNT(*) AS count
      FROM user_vouches
      GROUP BY to_user_id
      ORDER BY count DESC
      LIMIT ?
    `)
    .all(limit) as VouchLeaderboardEntry[];
}

export function listRecentVouches(limit = 40): VouchItem[] {
  ensureSuiteTables();
  return db
    .prepare(`SELECT * FROM user_vouches ORDER BY id DESC LIMIT ?`)
    .all(limit) as VouchItem[];
}

export function deleteVouch(id: number): VouchItem[] {
  ensureSuiteTables();
  db.prepare(`DELETE FROM user_vouches WHERE id = ?`).run(id);
  return listRecentVouches();
}

// ---------------------------------------------------------------------------
// 4, 5, 6. MESSAGE HANDLERS: MEDIA-ONLY, AUTO-THREAD & COUNTING GAME
// ---------------------------------------------------------------------------
const MEDIA_URL_RE = /https?:\/\/[^\s<>]+(\.(png|jpe?g|gif|webp|mp4|mov|webm)(\?|$)|tenor\.com|giphy\.com|youtube\.com|youtu\.be|tiktok\.com|imgur\.com)/i;

export async function handleSuiteMessageCreate(
  message: Message,
  adminUserIdsRaw: string
): Promise<boolean> {
  if (!message.guildId || message.author.bot) return false;
  const cfg = getSuiteConfig();
  const chId = message.channelId;
  const isStaff = isAdminMember(message.author.id, message.member?.permissions, adminUserIdsRaw);

  // 4. Media-Only Channel check
  if (cfg.media_only_channels.includes(chId) && !isStaff) {
    const hasMedia =
      message.attachments.size > 0 ||
      message.embeds.length > 0 ||
      MEDIA_URL_RE.test(message.content || '');
    if (!hasMedia) {
      await message.delete().catch(() => {});
      if ('send' in message.channel) {
        const warn = await message.channel
          .send(`📷 <@${message.author.id}>, this is a **media-only channel** — please share images, videos, or GIFs only!`)
          .catch(() => null);
        if (warn) {
          setTimeout(() => warn.delete().catch(() => {}), 5000);
        }
      }
      return true;
    }
  }

  // 6. Counting Game Channel check
  const effectiveCountingCh =
    cfg.counting_channel_id || '';
  if (cfg.counting_enabled && effectiveCountingCh && chId === effectiveCountingCh) {
    const raw = (message.content || '').trim();
    if (/^\d+$/.test(raw)) {
      const num = Number.parseInt(raw, 10);
      const expected = cfg.counting_current + 1;

      if (cfg.counting_last_user_id && cfg.counting_last_user_id === message.author.id) {
        await message.react('❌').catch(() => {});
        updateSuiteConfig({ counting_current: 0, counting_last_user_id: '' });
        await message
          .reply(
            `💥 **You can't count twice in a row!** Count reset back to **0**. Next number is **1**. *(High Score: **${cfg.counting_high_score}**)*`
          )
          .catch(() => {});
        return true;
      }

      if (num !== expected) {
        await message.react('❌').catch(() => {});
        updateSuiteConfig({ counting_current: 0, counting_last_user_id: '' });
        await message
          .reply(
            `💥 **Oops!** <@${message.author.id}> ruined it at **${cfg.counting_current}** (expected **${expected}**). Next number is **1**! *(High Score: **${cfg.counting_high_score}**)*`
          )
          .catch(() => {});
        return true;
      }

      const nextHigh = Math.max(cfg.counting_high_score, num);
      updateSuiteConfig({
        counting_current: num,
        counting_high_score: nextHigh,
        counting_last_user_id: message.author.id,
      });
      await message.react(num === nextHigh && num >= 10 && num % 10 === 0 ? '🎉' : '✅').catch(() => {});
      return true;
    }
  }

  // 5. Auto-Thread Channel
  if (cfg.auto_thread_channels.includes(chId) && !message.hasThread) {
    if (
      message.channel.type === ChannelType.GuildText ||
      message.channel.type === ChannelType.GuildAnnouncement
    ) {
      const snippet = (message.content || '')
        .replace(/<[@#]&?\d+>/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      const threadName = (snippet ? snippet.slice(0, 60) : `${message.author.username}'s post`)
        .slice(0, 90);
      await message
        .startThread({
          name: `💬 ${threadName}`,
          autoArchiveDuration: 1440,
          reason: 'Sacred AI Auto-Thread channel',
        })
        .catch(() => {});
    }
  }

  return false;
}

// ---------------------------------------------------------------------------
// 7. BOOSTER THANK-YOU ALERT
// ---------------------------------------------------------------------------
export async function handleBoosterMemberUpdate(
  oldMember: GuildMember | PartialGuildMember,
  newMember: GuildMember
): Promise<void> {
  const cfg = getSuiteConfig();
  if (!cfg.booster_enabled) return;

  const wasBoosting = Boolean(oldMember.premiumSinceTimestamp || oldMember.premiumSince);
  const isBoosting = Boolean(newMember.premiumSinceTimestamp || newMember.premiumSince);
  if (wasBoosting || !isBoosting) return;

  const targetChId =
    cfg.booster_channel_id ||
    autoDetectChannel(newMember.client, newMember.guild.id, [
      'boosts',
      'boost',
      'announcements',
      'general',
      'lobby',
      'chat',
    ]);
  if (!targetChId) return;

  const boostCount = newMember.guild.premiumSubscriptionCount ?? 1;
  const tier = newMember.guild.premiumTier ?? 0;
  const rendered = cfg.booster_message
    .replace(/\{user\}/gi, `<@${newMember.id}>`)
    .replace(/\{username\}/gi, newMember.user.username)
    .replace(/\{server\}/gi, newMember.guild.name)
    .replace(/\{boosts\}/gi, String(boostCount))
    .replace(/\{tier\}/gi, String(tier));

  try {
    const ch = await fetchSendableChannel(newMember.client, targetChId);
    await ch.send({
      embeds: [
        {
          color: 0xf47fff,
          title: '💜 New Server Boost!',
          description: rendered,
          thumbnail: { url: newMember.user.displayAvatarURL({ size: 256 }) },
          footer: { text: `${newMember.guild.name} · Level ${tier} · ${boostCount} Boost(s)` },
          timestamp: new Date().toISOString(),
        },
      ],
    });
    logActivity('success', 'bot', `Sent booster thank-you for ${newMember.user.tag} in ${newMember.guild.name}`);
  } catch {
    // ignore send error
  }
}

export async function sendTestBoosterAlert(client: Client | null, channelId: string) {
  const cfg = getSuiteConfig();
  const ch = await fetchSendableChannel(client, channelId);
  const guildName = ch.guild?.name || 'Discord Server';
  const rendered = cfg.booster_message
    .replace(/\{user\}/gi, '**@SampleBooster**')
    .replace(/\{username\}/gi, 'SampleBooster')
    .replace(/\{server\}/gi, guildName)
    .replace(/\{boosts\}/gi, '7')
    .replace(/\{tier\}/gi, '2');
  await ch.send({
    embeds: [
      {
        color: 0xf47fff,
        title: '💜 New Server Boost! (Test Preview)',
        description: rendered,
        footer: { text: `${guildName} · Booster Thank-You Preview` },
        timestamp: new Date().toISOString(),
      },
    ],
  });
  return { channelName: ch.name || ch.id };
}

// ---------------------------------------------------------------------------
// 8. VOICE TIME TRACKER (/voicetime)
// ---------------------------------------------------------------------------
const activeVoiceSessions = new Map<string, { joinedAt: number; userTag: string }>();

function flushVoiceSession(guildId: string, userId: string, userTag: string): number {
  const key = `${guildId}:${userId}`;
  const session = activeVoiceSessions.get(key);
  if (!session) return 0;
  activeVoiceSessions.delete(key);

  const elapsedSec = Math.max(0, Math.floor((Date.now() - session.joinedAt) / 1000));
  if (elapsedSec < 5) return 0;

  ensureSuiteTables();
  db.prepare(`
    INSERT INTO voice_time_stats (guild_id, user_id, user_tag, total_seconds, sessions, updated_at)
    VALUES (?, ?, ?, ?, 1, datetime('now'))
    ON CONFLICT(guild_id, user_id) DO UPDATE SET
      user_tag = excluded.user_tag,
      total_seconds = total_seconds + excluded.total_seconds,
      sessions = sessions + 1,
      updated_at = datetime('now')
  `).run(guildId, userId, userTag || session.userTag, elapsedSec);

  // Optional bonus XP into existing member_levels table if enabled
  const cfg = getSuiteConfig();
  const mins = Math.floor(elapsedSec / 60);
  if (cfg.voicetime_xp_per_min > 0 && mins > 0) {
    const bonusXp = Math.min(500, mins * cfg.voicetime_xp_per_min);
    try {
      db.prepare(`
        UPDATE member_levels SET xp = xp + ?, updated_at = datetime('now')
        WHERE guild_id = ? AND user_id = ?
      `).run(bonusXp, guildId, userId);
    } catch {
      // ignore if user has no level row yet
    }
  }

  return elapsedSec;
}

export function handleSuiteVoiceStateUpdate(oldState: VoiceState, newState: VoiceState): void {
  const member = newState.member || oldState.member;
  if (!member || member.user.bot) return;
  const cfg = getSuiteConfig();
  if (!cfg.voicetime_enabled) return;

  const guildId = newState.guild.id;
  const userId = member.id;
  const userTag = member.user.username || member.user.tag;
  const key = `${guildId}:${userId}`;

  const oldCh = oldState.channelId;
  const newCh = newState.channelId;
  const afkCh = newState.guild.afkChannelId;

  const wasActive = Boolean(oldCh && oldCh !== afkCh);
  const isActive = Boolean(newCh && newCh !== afkCh);

  if (!wasActive && isActive) {
    activeVoiceSessions.set(key, { joinedAt: Date.now(), userTag });
  } else if (wasActive && !isActive) {
    flushVoiceSession(guildId, userId, userTag);
  }
}

export function getUserVoiceTime(guildId: string, userId: string): VoiceTimeEntry {
  ensureSuiteTables();
  const row = db
    .prepare(`SELECT * FROM voice_time_stats WHERE guild_id = ? AND user_id = ?`)
    .get(guildId, userId) as
    | { guild_id: string; user_id: string; user_tag: string; total_seconds: number; sessions: number }
    | undefined;
  const live = activeVoiceSessions.get(`${guildId}:${userId}`);
  const activeSec = live ? Math.max(0, Math.floor((Date.now() - live.joinedAt) / 1000)) : 0;
  return {
    guild_id: guildId,
    user_id: userId,
    user_tag: row?.user_tag || live?.userTag || userId,
    total_seconds: Number(row?.total_seconds || 0) + activeSec,
    sessions: Number(row?.sessions || 0) + (live ? 1 : 0),
    active_seconds: activeSec,
  };
}

export function getVoiceTimeLeaderboard(guildId?: string, limit = 15): VoiceTimeEntry[] {
  ensureSuiteTables();
  const rows = (
    guildId
      ? db
          .prepare(
            `SELECT * FROM voice_time_stats WHERE guild_id = ? ORDER BY total_seconds DESC LIMIT ?`
          )
          .all(guildId, limit)
      : db
          .prepare(`SELECT * FROM voice_time_stats ORDER BY total_seconds DESC LIMIT ?`)
          .all(limit)
  ) as Array<{
    guild_id: string;
    user_id: string;
    user_tag: string;
    total_seconds: number;
    sessions: number;
  }>;

  const merged = new Map<string, VoiceTimeEntry>();
  for (const r of rows) {
    const k = `${r.guild_id}:${r.user_id}`;
    merged.set(k, { ...r, active_seconds: 0 });
  }
  for (const [k, s] of activeVoiceSessions.entries()) {
    const [gId, uId] = k.split(':');
    if (guildId && gId !== guildId) continue;
    const activeSec = Math.max(0, Math.floor((Date.now() - s.joinedAt) / 1000));
    const existing = merged.get(k);
    if (existing) {
      existing.total_seconds += activeSec;
      existing.active_seconds = activeSec;
    } else {
      merged.set(k, {
        guild_id: gId,
        user_id: uId,
        user_tag: s.userTag,
        total_seconds: activeSec,
        sessions: 1,
        active_seconds: activeSec,
      });
    }
  }

  return Array.from(merged.values())
    .sort((a, b) => b.total_seconds - a.total_seconds)
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// BUTTON & MODAL INTERACTION ROUTERS
// ---------------------------------------------------------------------------
export async function handleSuiteButtonInteraction(
  interaction: ButtonInteraction,
  adminUserIdsRaw: string
): Promise<boolean> {
  const id = interaction.customId;

  // Open Staff Application modal
  if (id === 'sacred_apply_open') {
    const cfg = getSuiteConfig();
    if (!cfg.apply_enabled) {
      await interaction.reply({ content: 'Staff applications are currently closed.', ephemeral: true });
      return true;
    }
    await interaction.showModal(buildApplyModal());
    return true;
  }

  // Review Staff Application (Accept / Reject)
  if (id.startsWith('sacred_apply_accept:') || id.startsWith('sacred_apply_reject:')) {
    if (!isAdminMember(interaction.user.id, interaction.memberPermissions, adminUserIdsRaw)) {
      await interaction.reply({ content: 'Only server staff/admins can review applications.', ephemeral: true });
      return true;
    }
    const [prefix, appId] = id.split(':');
    const decision = prefix === 'sacred_apply_accept' ? 'accepted' : 'rejected';
    await interaction.deferReply({ ephemeral: true });
    try {
      const res = await reviewStaffApplication(
        interaction.client,
        appId,
        decision,
        interaction.user.username
      );
      await interaction.editReply(
        `✅ Application **${appId}** marked as **${decision.toUpperCase()}**.${res.dmSent ? ' Applicant was notified via DM.' : ' (Could not DM applicant.)'}`
      );
    } catch (err) {
      await interaction.editReply(err instanceof Error ? err.message : 'Failed to update application.');
    }
    return true;
  }

  // Resolve Member Report (Warn / Mute / Dismiss)
  if (
    id.startsWith('sacred_report_warn:') ||
    id.startsWith('sacred_report_mute:') ||
    id.startsWith('sacred_report_dismiss:')
  ) {
    if (!isAdminMember(interaction.user.id, interaction.memberPermissions, adminUserIdsRaw)) {
      await interaction.reply({ content: 'Only server staff/admins can handle reports.', ephemeral: true });
      return true;
    }
    const [prefix, reportId] = id.split(':');
    const action =
      prefix === 'sacred_report_warn'
        ? 'warned'
        : prefix === 'sacred_report_mute'
          ? 'muted'
          : 'dismissed';
    await interaction.deferReply({ ephemeral: true });
    try {
      const res = await resolveMemberReport(
        interaction.client,
        reportId,
        action,
        interaction.user.username
      );
      await interaction.editReply(`✅ Report **${reportId}** resolved: **${res.note}**.`);
    } catch (err) {
      await interaction.editReply(err instanceof Error ? err.message : 'Failed to handle report.');
    }
    return true;
  }

  return false;
}

export async function handleSuiteModalInteraction(
  interaction: ModalSubmitInteraction
): Promise<boolean> {
  if (interaction.customId === 'sacred_apply_modal') {
    await interaction.deferReply({ ephemeral: true });
    try {
      const res = await submitStaffApplication(interaction.client, {
        guildId: interaction.guildId || '',
        userId: interaction.user.id,
        userTag: interaction.user.username,
        roleApplied: interaction.fields.getTextInputValue('role_applied'),
        ageTz: interaction.fields.getTextInputValue('age_tz'),
        experience: interaction.fields.getTextInputValue('experience'),
        reason: interaction.fields.getTextInputValue('reason'),
      });
      await interaction.editReply(
        `✅ Your staff application **(${res.id})** has been submitted! Staff will review it soon and notify you via DM.`
      );
    } catch (err) {
      await interaction.editReply(err instanceof Error ? err.message : 'Failed to submit application.');
    }
    return true;
  }
  return false;
}
