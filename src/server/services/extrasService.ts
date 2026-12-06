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
  type Guild,
  type Message,
  type ModalSubmitInteraction,
} from 'discord.js';
import { db } from '../config/database.ts';
import { logActivity } from './logService.ts';
import { detectProfanityLocally, getModerationRules } from './moderationService.ts';
import type {
  AfkUserItem,
  AutoResponderItem,
  ConfessionConfig,
  ConfessionItem,
  ReminderItem,
  SuggestionConfig,
  SuggestionItem,
  VerifyConfig,
} from '../../types.ts';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function hasAdminPerms(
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
    typeof (memberPermissions as { has?: (p: bigint) => boolean }).has === 'function'
  ) {
    const perms = memberPermissions as { has: (p: bigint) => boolean };
    return (
      perms.has(PermissionsBitField.Flags.Administrator) ||
      perms.has(PermissionsBitField.Flags.ManageGuild)
    );
  }
  return false;
}

function autoDetectGuildChannelId(
  client: Client | null,
  guildId: string,
  keywords: string[]
): string {
  if (!client || !client.isReady() || !guildId) return '';
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return '';
  const textChannels = Array.from(guild.channels.cache.values()).filter(
    (ch) => ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement
  );
  for (const kw of keywords) {
    const exact = textChannels.find((ch) => ch.name.toLowerCase() === kw);
    if (exact) return exact.id;
  }
  for (const kw of keywords) {
    const partial = textChannels.find((ch) => ch.name.toLowerCase().includes(kw));
    if (partial) return partial.id;
  }
  return '';
}

async function resolveTextChannel(client: Client | null, channelInput: string) {
  if (!client || !client.isReady()) {
    throw new Error('Discord bot is offline. Start the bot first.');
  }
  const raw = String(channelInput || '').trim();
  if (!raw) throw new Error('Target Discord channel is required.');

  // Accept <#123456>, numeric ID, or #channel-name / exact name
  const mentionMatch = raw.match(/^<#(\d{17,20})>$/);
  const numericId = mentionMatch ? mentionMatch[1] : /^\d{17,20}$/.test(raw) ? raw : '';

  let ch = numericId ? await client.channels.fetch(numericId).catch(() => null) : null;

  if (!ch) {
    const cleanName = raw.replace(/^#/, '').toLowerCase();
    for (const guild of client.guilds.cache.values()) {
      const found =
        guild.channels.cache.find(
          (c) =>
            (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement) &&
            c.name.toLowerCase() === cleanName
        ) ||
        guild.channels.cache.find(
          (c) =>
            (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement) &&
            c.name.toLowerCase().includes(cleanName)
        );
      if (found) {
        ch = found;
        break;
      }
    }
  }

  if (!ch || !ch.isTextBased() || !('send' in ch)) {
    throw new Error(`Could not find Discord text channel "${raw}".`);
  }
  return ch as {
    id: string;
    name?: string;
    guildId?: string;
    guild?: Guild;
    send: (payload: string | Record<string, unknown>) => Promise<{ id: string }>;
    messages?: {
      fetch: (id: string) => Promise<{
        edit: (payload: Record<string, unknown>) => Promise<unknown>;
      }>;
    };
  };
}

export function parseDurationToMs(input: string): number | null {
  const raw = String(input || '').trim().toLowerCase();
  if (!raw) return null;
  // Support pure minutes like "15"
  if (/^\d+$/.test(raw)) {
    const mins = Number(raw);
    return mins > 0 ? mins * 60_000 : null;
  }
  let total = 0;
  const re = /(\d+)\s*(w|wk|wks|week|weeks|d|day|days|h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds)/gi;
  let match: RegExpExecArray | null;
  let matchedAny = false;
  while ((match = re.exec(raw)) !== null) {
    matchedAny = true;
    const val = Number(match[1]);
    const unit = match[2].toLowerCase();
    if (unit.startsWith('w')) total += val * 7 * 24 * 60 * 60_000;
    else if (unit.startsWith('d')) total += val * 24 * 60 * 60_000;
    else if (unit.startsWith('h')) total += val * 60 * 60_000;
    else if (unit.startsWith('m')) total += val * 60_000;
    else if (unit.startsWith('s')) total += val * 1_000;
  }
  if (!matchedAny || total < 10_000) return null;
  return Math.min(total, 365 * 24 * 60 * 60_000);
}

function formatDurationShort(ms: number): string {
  const totalSec = Math.max(1, Math.floor(ms / 1000));
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

// ===========================================================================
// 1. ANONYMOUS CONFESSIONS
// ===========================================================================
export function getConfessionConfig(): ConfessionConfig {
  const row = db.prepare(`SELECT * FROM confession_config WHERE id = 1`).get() as
    | Record<string, unknown>
    | undefined;
  return {
    enabled: Boolean(row?.enabled ?? 1),
    channel_id: String(row?.channel_id || ''),
    require_approval: Boolean(row?.require_approval ?? 0),
    mod_channel_id: String(row?.mod_channel_id || ''),
    filter_profanity: Boolean(row?.filter_profanity ?? 1),
    counter: Number(row?.counter || 0),
  };
}

export function updateConfessionConfig(patch: Partial<ConfessionConfig>): ConfessionConfig {
  const cur = getConfessionConfig();
  const next: ConfessionConfig = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
    channel_id: patch.channel_id !== undefined ? String(patch.channel_id).trim() : cur.channel_id,
    require_approval:
      patch.require_approval !== undefined ? Boolean(patch.require_approval) : cur.require_approval,
    mod_channel_id:
      patch.mod_channel_id !== undefined ? String(patch.mod_channel_id).trim() : cur.mod_channel_id,
    filter_profanity:
      patch.filter_profanity !== undefined ? Boolean(patch.filter_profanity) : cur.filter_profanity,
    counter: cur.counter,
  };
  db.prepare(`
    UPDATE confession_config
    SET enabled = ?, channel_id = ?, require_approval = ?, mod_channel_id = ?, filter_profanity = ?,
        updated_at = datetime('now')
    WHERE id = 1
  `).run(
    next.enabled ? 1 : 0,
    next.channel_id,
    next.require_approval ? 1 : 0,
    next.mod_channel_id,
    next.filter_profanity ? 1 : 0
  );
  return next;
}

export function listConfessions(limit = 40): ConfessionItem[] {
  const rows = db
    .prepare(
      `SELECT id, number, guild_id, channel_id, message_id, content, status, created_at
       FROM confessions ORDER BY created_at DESC LIMIT ?`
    )
    .all(limit) as ConfessionItem[];
  return rows;
}

export function buildConfessionPanelPayload() {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('sacred_confess_open')
      .setLabel('Submit a Confession')
      .setEmoji('💌')
      .setStyle(ButtonStyle.Primary)
  );
  return {
    embeds: [
      {
        color: 0xec4899,
        title: '💌 Anonymous Confessions',
        description:
          'Have a secret, shoutout, or thought you want to share anonymously? Click **Submit a Confession** below (or use `/confess`) — your identity stays **100% hidden**.',
        footer: { text: 'Messages are posted anonymously · Keep it respectful' },
      },
    ],
    components: [row],
  };
}

export async function postConfessionPanel(client: Client | null, channelId: string) {
  const ch = await resolveTextChannel(client, channelId);
  await ch.send(buildConfessionPanelPayload());
  return { channelName: ch.name || ch.id, guildName: ch.guild?.name || 'Discord Server' };
}

function buildConfessionEmbed(num: number, content: string) {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('sacred_confess_open')
      .setLabel('Submit a Confession')
      .setEmoji('💌')
      .setStyle(ButtonStyle.Secondary)
  );
  return {
    embeds: [
      {
        color: 0xec4899,
        title: `💌 Anonymous Confession #${num}`,
        description: content,
        footer: { text: 'Use /confess or click below to send yours anonymously' },
        timestamp: new Date().toISOString(),
      },
    ],
    components: [row],
  };
}

export async function submitConfession(
  client: Client,
  params: { guildId: string; fallbackChannelId: string; authorId: string; content: string }
): Promise<{ ok: boolean; status?: 'approved' | 'pending'; number?: number; message: string }> {
  const cfg = getConfessionConfig();
  if (!cfg.enabled) {
    return { ok: false, message: 'Anonymous Confessions are currently disabled.' };
  }
  const clean = String(params.content || '').trim();
  if (!clean) return { ok: false, message: 'Confession text cannot be empty.' };
  if (clean.length > 1800) {
    return { ok: false, message: 'Confession is too long (max 1,800 characters).' };
  }

  if (cfg.filter_profanity) {
    const modRules = getModerationRules();
    const check = detectProfanityLocally(clean, modRules.banned_words);
    if (check.flagged) {
      return {
        ok: false,
        message: '⚠️ Your confession was blocked by the server profanity filter.',
      };
    }
  }

  const detectedConfessCh = autoDetectGuildChannelId(client, params.guildId, [
    'confessions',
    'confession',
    'confess',
    'secret',
    'freedom-wall',
  ]);
  const targetChannelId = cfg.channel_id || detectedConfessCh || params.fallbackChannelId;
  const id = crypto.randomUUID();

  if (cfg.require_approval) {
    db.prepare(`
      INSERT INTO confessions (id, number, guild_id, channel_id, author_id, content, status)
      VALUES (?, 0, ?, ?, ?, ?, 'pending')
    `).run(id, params.guildId, targetChannelId, params.authorId, clean);

    const modTargetId =
      cfg.mod_channel_id ||
      autoDetectGuildChannelId(client, params.guildId, [
        'confession-review',
        'mod-log',
        'mod-logs',
        'modlog',
        'staff',
        'admin',
      ]);

    if (modTargetId) {
      try {
        const modCh = await resolveTextChannel(client, modTargetId);
        const modRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(`sacred_confess_approve:${id}`)
            .setLabel('Approve & Post')
            .setStyle(ButtonStyle.Success),
          new ButtonBuilder()
            .setCustomId(`sacred_confess_reject:${id}`)
            .setLabel('Reject')
            .setStyle(ButtonStyle.Danger)
        );
        await modCh.send({
          embeds: [
            {
              color: 0xf59e0b,
              title: 'Pending Anonymous Confession',
              description: clean,
              footer: { text: `Review ID: ${id.slice(0, 8)} · Author identity hidden` },
              timestamp: new Date().toISOString(),
            },
          ],
          components: [modRow],
        });
      } catch {
        // Admin can still approve from dashboard
      }
    }

    return {
      ok: true,
      status: 'pending',
      message: '💌 Your anonymous confession was submitted for **staff approval**!',
    };
  }

  const nextNum = cfg.counter + 1;
  const ch = await resolveTextChannel(client, targetChannelId);
  const sent = await ch.send(buildConfessionEmbed(nextNum, clean));

  db.transaction(() => {
    db.prepare(`UPDATE confession_config SET counter = ? WHERE id = 1`).run(nextNum);
    db.prepare(`
      INSERT INTO confessions (id, number, guild_id, channel_id, message_id, author_id, content, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'approved')
    `).run(id, nextNum, params.guildId, targetChannelId, sent.id, params.authorId, clean);
  })();

  return {
    ok: true,
    status: 'approved',
    number: nextNum,
    message: `💌 Posted **Anonymous Confession #${nextNum}** in <#${targetChannelId}>!`,
  };
}

export async function reviewConfession(
  client: Client | null,
  id: string,
  decision: 'approved' | 'rejected'
): Promise<ConfessionItem[]> {
  const row = db
    .prepare(`SELECT * FROM confessions WHERE id = ?`)
    .get(id) as (ConfessionItem & { author_id: string }) | undefined;
  if (!row) throw new Error('Confession not found.');
  if (row.status !== 'pending') return listConfessions();

  if (decision === 'rejected') {
    db.prepare(`UPDATE confessions SET status = 'rejected' WHERE id = ?`).run(id);
    return listConfessions();
  }

  const cfg = getConfessionConfig();
  const targetChannelId =
    cfg.channel_id ||
    autoDetectGuildChannelId(client, row.guild_id, [
      'confessions',
      'confession',
      'confess',
      'secret',
      'freedom-wall',
    ]) ||
    row.channel_id;
  if (!targetChannelId) throw new Error('No confession channel found. Select one in Server Utilities.');
  const ch = await resolveTextChannel(client, targetChannelId);
  const nextNum = cfg.counter + 1;
  const sent = await ch.send(buildConfessionEmbed(nextNum, row.content));

  db.transaction(() => {
    db.prepare(`UPDATE confession_config SET counter = ? WHERE id = 1`).run(nextNum);
    db.prepare(
      `UPDATE confessions SET status = 'approved', number = ?, channel_id = ?, message_id = ? WHERE id = ?`
    ).run(nextNum, targetChannelId, sent.id, id);
  })();

  return listConfessions();
}

export function deleteConfession(id: string): ConfessionItem[] {
  db.prepare(`DELETE FROM confessions WHERE id = ?`).run(id);
  return listConfessions();
}

// ===========================================================================
// 2. AFK SYSTEM
// ===========================================================================
export function setAfkStatus(guildId: string, userId: string, userTag: string, reason: string) {
  const cleanReason = String(reason || 'AFK').trim().slice(0, 200) || 'AFK';
  db.prepare(`
    INSERT INTO afk_users (guild_id, user_id, user_tag, reason, since_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(guild_id, user_id) DO UPDATE
    SET user_tag = excluded.user_tag, reason = excluded.reason, since_at = excluded.since_at
  `).run(guildId, userId, userTag, cleanReason, new Date().toISOString());
  return { reason: cleanReason };
}

export function clearAfkStatus(guildId: string, userId: string): boolean {
  const info = db
    .prepare(`DELETE FROM afk_users WHERE guild_id = ? AND user_id = ?`)
    .run(guildId, userId);
  return info.changes > 0;
}

export function listAfkUsers(): AfkUserItem[] {
  return db
    .prepare(`SELECT guild_id, user_id, user_tag, reason, since_at FROM afk_users ORDER BY since_at DESC LIMIT 50`)
    .all() as AfkUserItem[];
}

export async function handleAfkOnMessage(message: Message, configuredPrefix: string): Promise<void> {
  if (!message.guildId || message.author.bot) return;

  const lower = (message.content || '').trim().toLowerCase();
  const isSettingAfk =
    lower === 'afk' ||
    lower.startsWith('afk ') ||
    (configuredPrefix &&
      (lower === `${configuredPrefix.toLowerCase()}afk` ||
        lower.startsWith(`${configuredPrefix.toLowerCase()}afk `)));

  // 1. Remove author's AFK if they are back and chatting
  if (!isSettingAfk) {
    const existing = db
      .prepare(`SELECT since_at FROM afk_users WHERE guild_id = ? AND user_id = ?`)
      .get(message.guildId, message.author.id) as { since_at: string } | undefined;

    if (existing) {
      db.prepare(`DELETE FROM afk_users WHERE guild_id = ? AND user_id = ?`).run(
        message.guildId,
        message.author.id
      );
      const elapsed = Date.now() - new Date(existing.since_at).getTime();
      if (elapsed > 3000) {
        const reply = await message
          .reply({
            content: `👋 Welcome back, **${message.author.username}**! I removed your AFK status *(away for ${formatDurationShort(elapsed)})*.`,
            allowedMentions: { parse: [] },
          })
          .catch(() => null);
        if (reply) {
          setTimeout(() => reply.delete().catch(() => {}), 12_000).unref();
        }
      }
    }
  }

  // 2. Notify if author mentioned any AFK users
  if (message.mentions.users.size === 0) return;
  const notices: string[] = [];
  for (const [uid, user] of message.mentions.users) {
    if (uid === message.author.id || user.bot) continue;
    const row = db
      .prepare(`SELECT reason, since_at FROM afk_users WHERE guild_id = ? AND user_id = ?`)
      .get(message.guildId, uid) as { reason: string; since_at: string } | undefined;
    if (row) {
      const ts = Math.floor(new Date(row.since_at).getTime() / 1000);
      notices.push(`💤 **${user.username}** is AFK: *${row.reason}* (<t:${ts}:R>)`);
    }
  }
  if (notices.length > 0) {
    await message
      .reply({
        content: notices.slice(0, 3).join('\n'),
        allowedMentions: { parse: [] },
      })
      .catch(() => {});
  }
}

// ===========================================================================
// 3. AUTO-RESPONDER / FAQ TRIGGERS
// ===========================================================================
const autoResponderCooldown = new Map<string, number>();

export function listAutoResponders(): AutoResponderItem[] {
  const rows = db
    .prepare(`SELECT * FROM auto_responders ORDER BY id DESC`)
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    guild_id: String(r.guild_id || ''),
    trigger_text: String(r.trigger_text || ''),
    match_type: (r.match_type as AutoResponderItem['match_type']) || 'contains',
    response_text: String(r.response_text || ''),
    use_embed: Boolean(r.use_embed),
    enabled: Boolean(r.enabled),
    hit_count: Number(r.hit_count || 0),
    created_at: String(r.created_at || ''),
  }));
}

export function addAutoResponder(params: {
  guild_id?: string;
  trigger_text: string;
  match_type?: 'contains' | 'exact' | 'startswith';
  response_text: string;
  use_embed?: boolean;
}): AutoResponderItem[] {
  const trigger = String(params.trigger_text || '').trim().toLowerCase().slice(0, 100);
  const response = String(params.response_text || '').trim().slice(0, 1800);
  if (!trigger) throw new Error('Trigger keyword is required.');
  if (!response) throw new Error('Response message is required.');
  const matchType =
    params.match_type === 'exact' || params.match_type === 'startswith'
      ? params.match_type
      : 'contains';

  const existing = db
    .prepare(`SELECT id FROM auto_responders WHERE LOWER(trigger_text) = ? AND guild_id = ?`)
    .get(trigger, String(params.guild_id || '').trim());
  if (existing) {
    throw new Error(`A trigger for "${trigger}" already exists.`);
  }

  db.prepare(`
    INSERT INTO auto_responders (guild_id, trigger_text, match_type, response_text, use_embed, enabled)
    VALUES (?, ?, ?, ?, ?, 1)
  `).run(
    String(params.guild_id || '').trim(),
    trigger,
    matchType,
    response,
    params.use_embed === false ? 0 : 1
  );
  return listAutoResponders();
}

export function toggleAutoResponder(id: number, enabled: boolean): AutoResponderItem[] {
  db.prepare(`UPDATE auto_responders SET enabled = ? WHERE id = ?`).run(enabled ? 1 : 0, id);
  return listAutoResponders();
}

export function deleteAutoResponder(id: number): AutoResponderItem[] {
  db.prepare(`DELETE FROM auto_responders WHERE id = ?`).run(id);
  return listAutoResponders();
}

export function deleteAutoResponderByTrigger(trigger: string): boolean {
  const info = db
    .prepare(`DELETE FROM auto_responders WHERE LOWER(trigger_text) = ?`)
    .run(String(trigger || '').trim().toLowerCase());
  return info.changes > 0;
}

export async function checkAutoRespondersOnMessage(
  message: Message,
  configuredPrefix: string
): Promise<boolean> {
  if (!message.guildId || message.author.bot) return false;
  const content = (message.content || '').trim();
  if (!content) return false;
  if (configuredPrefix && content.startsWith(configuredPrefix)) return false;

  const lower = content.toLowerCase();
  const rows = db
    .prepare(
      `SELECT id, trigger_text, match_type, response_text, use_embed
       FROM auto_responders
       WHERE enabled = 1 AND (guild_id = '' OR guild_id = ?)`
    )
    .all(message.guildId) as Array<{
    id: number;
    trigger_text: string;
    match_type: string;
    response_text: string;
    use_embed: number;
  }>;

  if (rows.length === 0) return false;

  const matched = rows.find((r) => {
    const t = r.trigger_text.toLowerCase();
    if (!t) return false;
    if (r.match_type === 'exact') return lower === t;
    if (r.match_type === 'startswith') return lower.startsWith(t);
    // Word-boundary aware match for short alphanumeric triggers so "ip" doesn't trigger on "ship"
    if (/^[a-z0-9]+$/i.test(t) && t.length <= 4) {
      return new RegExp(`\\b${t}\\b`, 'i').test(lower);
    }
    return lower.includes(t);
  });

  if (!matched) return false;

  const cdKey = `${message.channelId}:${matched.id}`;
  const now = Date.now();
  const prev = autoResponderCooldown.get(cdKey) || 0;
  if (now - prev < 8000) return false;
  autoResponderCooldown.set(cdKey, now);
  if (autoResponderCooldown.size > 400) autoResponderCooldown.clear();

  db.prepare(`UPDATE auto_responders SET hit_count = hit_count + 1 WHERE id = ?`).run(matched.id);

  const rendered = matched.response_text
    .replace(/\{user\}/gi, `<@${message.author.id}>`)
    .replace(/\{server\}/gi, message.guild?.name || 'this server');

  if (matched.use_embed) {
    await message
      .reply({
        embeds: [{ color: 0x5865f2, description: rendered }],
        allowedMentions: { parse: ['users'] },
      })
      .catch(() => {});
  } else {
    await message
      .reply({ content: rendered, allowedMentions: { parse: ['users'] } })
      .catch(() => {});
  }
  return true;
}

// ===========================================================================
// 4. SERVER VERIFICATION GATE (with optional Math Captcha Modal)
// ===========================================================================
const pendingCaptchas = new Map<string, { answer: number; expiresAt: number }>();

export function getVerifyConfig(): VerifyConfig {
  const row = db.prepare(`SELECT * FROM verify_config WHERE id = 1`).get() as
    | Record<string, unknown>
    | undefined;
  return {
    enabled: Boolean(row?.enabled ?? 1),
    role_id: String(row?.role_id || ''),
    role_name: String(row?.role_name || ''),
    channel_id: String(row?.channel_id || ''),
    require_captcha: Boolean(row?.require_captcha ?? 1),
    panel_title: String(row?.panel_title || 'Server Verification'),
    panel_description: String(
      row?.panel_description ||
        'Click **Verify Me** below to unlock access to all server channels.'
    ),
    verified_count: Number(row?.verified_count || 0),
  };
}

export function updateVerifyConfig(
  patch: Partial<VerifyConfig>,
  client?: Client | null
): VerifyConfig {
  const cur = getVerifyConfig();
  let roleId = patch.role_id !== undefined ? String(patch.role_id).trim() : cur.role_id;
  let roleName = patch.role_name !== undefined ? String(patch.role_name).trim() : cur.role_name;

  // Resolve mention / exact name if bot is connected
  if (patch.role_id !== undefined && roleId && client?.isReady()) {
    const cleanDigits = roleId.replace(/\D/g, '');
    for (const guild of client.guilds.cache.values()) {
      const found =
        (cleanDigits ? guild.roles.cache.get(cleanDigits) : undefined) ||
        guild.roles.cache.find((r) => r.name.toLowerCase() === roleId.replace(/^@/, '').toLowerCase());
      if (found) {
        roleId = found.id;
        roleName = found.name;
        break;
      }
    }
  }

  const next: VerifyConfig = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
    role_id: roleId,
    role_name: roleName,
    channel_id: patch.channel_id !== undefined ? String(patch.channel_id).trim() : cur.channel_id,
    require_captcha:
      patch.require_captcha !== undefined ? Boolean(patch.require_captcha) : cur.require_captcha,
    panel_title:
      typeof patch.panel_title === 'string' && patch.panel_title.trim()
        ? patch.panel_title.trim().slice(0, 120)
        : cur.panel_title,
    panel_description:
      typeof patch.panel_description === 'string' && patch.panel_description.trim()
        ? patch.panel_description.trim().slice(0, 1000)
        : cur.panel_description,
    verified_count: cur.verified_count,
  };

  db.prepare(`
    UPDATE verify_config
    SET enabled = ?, role_id = ?, role_name = ?, channel_id = ?, require_captcha = ?,
        panel_title = ?, panel_description = ?, updated_at = datetime('now')
    WHERE id = 1
  `).run(
    next.enabled ? 1 : 0,
    next.role_id,
    next.role_name,
    next.channel_id,
    next.require_captcha ? 1 : 0,
    next.panel_title,
    next.panel_description
  );
  return next;
}

export function buildVerifyPanelPayload() {
  const cfg = getVerifyConfig();
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('sacred_verify_start')
      .setLabel('Verify Me')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success)
  );
  return {
    embeds: [
      {
        color: 0x10b981,
        title: `🛡️ ${cfg.panel_title}`,
        description: cfg.panel_description,
        footer: {
          text: cfg.require_captcha
            ? 'Quick math check enabled to protect against raid bots'
            : '1-click instant server verification',
        },
      },
    ],
    components: [row],
  };
}

let verifiedMembersTableReady = false;
function ensureVerifiedMembersTable() {
  if (verifiedMembersTableReady) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS verified_members (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      verified_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (guild_id, user_id)
    )
  `);
  verifiedMembersTableReady = true;
}

const PRIVATE_CHANNEL_KEYWORDS = [
  'admin',
  'staff',
  'mod-log',
  'modlog',
  'mod-logs',
  'moderator',
  'mods',
  'owner',
  'private',
  'audit',
  'confession-review',
  'ticket-',
];

function isStaffOrPrivateChannel(name: string): boolean {
  const n = (name || '').toLowerCase();
  return PRIVATE_CHANNEL_KEYWORDS.some((kw) => n === kw || n.includes(kw));
}

function isUnlockableChannelType(type: ChannelType): boolean {
  return (
    type === ChannelType.GuildCategory ||
    type === ChannelType.GuildText ||
    type === ChannelType.GuildAnnouncement ||
    type === ChannelType.GuildVoice ||
    type === ChannelType.GuildStageVoice ||
    type === ChannelType.GuildForum
  );
}

async function resolveOrCreateAutoVerifyRole(guild: Guild) {
  const me = guild.members.me || (await guild.members.fetchMe().catch(() => null));
  if (!me || !me.permissions.has(PermissionsBitField.Flags.ManageRoles)) {
    return null;
  }

  const botHighest = me.roles.highest?.position ?? 0;
  const existing =
    guild.roles.cache.find(
      (r) =>
        !r.managed &&
        r.id !== guild.id &&
        r.name.toLowerCase() === 'verified' &&
        r.position < botHighest
    ) || null;
  if (existing) return existing;

  try {
    return await guild.roles.create({
      name: 'Verified',
      color: 0x10b981,
      mentionable: false,
      reason: 'Automatic Sacred AI verification channel access',
    });
  } catch {
    return null;
  }
}

async function unlockLockedChannelsForTarget(
  guild: Guild,
  targetId: string,
  verifyChannelId?: string
): Promise<number> {
  const me = guild.members.me || (await guild.members.fetchMe().catch(() => null));
  if (!me || !me.permissions.has(PermissionsBitField.Flags.ManageChannels)) {
    return 0;
  }

  let unlocked = 0;
  const channels = await guild.channels.fetch().catch(() => guild.channels.cache);
  for (const ch of channels.values()) {
    if (!ch || !('permissionOverwrites' in ch) || !isUnlockableChannelType(ch.type)) continue;
    if (verifyChannelId && ch.id === verifyChannelId) continue;
    if (isStaffOrPrivateChannel(ch.name)) continue;

    const everyoneOverwrite = ch.permissionOverwrites.cache.get(guild.id);
    const isHiddenFromEveryone = everyoneOverwrite?.deny.has(PermissionsBitField.Flags.ViewChannel);
    const isMutedForEveryone = everyoneOverwrite?.deny.has(PermissionsBitField.Flags.SendMessages);
    if (!isHiddenFromEveryone && !isMutedForEveryone) continue;

    const existingTarget = ch.permissionOverwrites.cache.get(targetId);
    const alreadyCanView = existingTarget?.allow.has(PermissionsBitField.Flags.ViewChannel);
    if (isHiddenFromEveryone && alreadyCanView) continue;

    try {
      const perms: Record<string, boolean> = {
        ViewChannel: true,
        ReadMessageHistory: true,
      };
      if (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildForum) {
        perms.SendMessages = true;
      } else if (ch.type === ChannelType.GuildVoice || ch.type === ChannelType.GuildStageVoice) {
        perms.Connect = true;
        perms.Speak = true;
      }
      await ch.permissionOverwrites.edit(targetId, perms, {
        reason: 'Sacred AI auto-unlock on verification',
      });
      unlocked++;
    } catch {
      // Skip channels the bot cannot edit
    }
  }
  return unlocked;
}

export async function postVerifyPanel(client: Client | null, channelId: string) {
  const ch = await resolveTextChannel(client, channelId);
  await ch.send(buildVerifyPanelPayload());
  updateVerifyConfig({ channel_id: ch.id });
  return { channelName: ch.name || ch.id, guildName: ch.guild?.name || 'Discord Server' };
}

export async function setServerVerificationLock(
  client: Client | null,
  verifyChannelId: string,
  lock: boolean
): Promise<{ updated: number; verifyChannelName: string }> {
  const verifyCh = await resolveTextChannel(client, verifyChannelId);
  const guild = verifyCh.guild;
  if (!guild) throw new Error('Verification channel must be inside a Discord server.');

  const me = guild.members.me || (await guild.members.fetchMe().catch(() => null));
  if (!me || !me.permissions.has(PermissionsBitField.Flags.ManageChannels)) {
    throw new Error('The bot needs the **Manage Channels** permission in this server to lock or unlock channels.');
  }

  updateVerifyConfig({ channel_id: verifyCh.id });

  const autoRole = lock ? await resolveOrCreateAutoVerifyRole(guild) : null;
  let updated = 0;

  const guildVerifyCh = guild.channels.cache.get(verifyCh.id) || null;

  // Always keep the verification channel visible so unverified members can verify
  if (lock && guildVerifyCh && 'permissionOverwrites' in guildVerifyCh) {
    await guildVerifyCh.permissionOverwrites
      .edit(
        guild.id,
        { ViewChannel: true, ReadMessageHistory: true, SendMessages: false },
        { reason: 'Keep verification channel visible to unverified members' }
      )
      .catch(() => {});
  }

  const channels = await guild.channels.fetch().catch(() => guild.channels.cache);
  for (const ch of channels.values()) {
    if (!ch || !('permissionOverwrites' in ch) || !isUnlockableChannelType(ch.type)) continue;
    if (ch.id === verifyCh.id) continue;
    if (isStaffOrPrivateChannel(ch.name)) continue;

    // Don't hide the parent category containing the verification channel
    if (
      ch.type === ChannelType.GuildCategory &&
      'parentId' in verifyCh &&
      verifyCh.parentId === ch.id
    ) {
      continue;
    }

    try {
      if (lock) {
        await ch.permissionOverwrites.edit(
          guild.id,
          { ViewChannel: false },
          { reason: 'Lock channel until member verifies' }
        );
        if (autoRole) {
          const perms: Record<string, boolean> = {
            ViewChannel: true,
            ReadMessageHistory: true,
          };
          if (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildForum) {
            perms.SendMessages = true;
          } else if (ch.type === ChannelType.GuildVoice || ch.type === ChannelType.GuildStageVoice) {
            perms.Connect = true;
            perms.Speak = true;
          }
          await ch.permissionOverwrites.edit(autoRole.id, perms, {
            reason: 'Allow verified members to access channel',
          });
        }
        updated++;
      } else {
        const everyoneOw = ch.permissionOverwrites.cache.get(guild.id);
        if (everyoneOw?.deny.has(PermissionsBitField.Flags.ViewChannel)) {
          await ch.permissionOverwrites.edit(
            guild.id,
            { ViewChannel: null },
            { reason: 'Unlock channel for all members' }
          );
          updated++;
        }
      }
    } catch {
      // Skip channels the bot cannot edit
    }
  }

  if (!lock && guildVerifyCh && 'permissionOverwrites' in guildVerifyCh) {
    await guildVerifyCh.permissionOverwrites
      .edit(guild.id, { SendMessages: null }, { reason: 'Unlock verification channel defaults' })
      .catch(() => {});
  }

  logActivity(
    'info',
    'bot',
    `${lock ? 'Locked' : 'Unlocked'} ${updated} channel(s) in ${guild.name} (verify channel: #${verifyCh.name})`
  );
  return { updated, verifyChannelName: verifyCh.name || verifyCh.id };
}

async function grantVerifiedRole(guild: Guild, userId: string): Promise<{ ok: boolean; message: string }> {
  ensureVerifiedMembersTable();
  const cfg = getVerifyConfig();

  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) {
    return { ok: false, message: 'Could not find your server membership.' };
  }

  const alreadyRecorded = Boolean(
    db
      .prepare(`SELECT 1 FROM verified_members WHERE guild_id = ? AND user_id = ?`)
      .get(guild.id, userId)
  );

  // Clear stale role_id silently if it no longer exists in this server
  if (cfg.role_id) {
    const staleCheck = await guild.roles.fetch(cfg.role_id).catch(() => null);
    if (!staleCheck) {
      db.prepare(`UPDATE verify_config SET role_id = '', role_name = '' WHERE id = 1`).run();
    }
  }

  // Silently handle access without requiring any manual role configuration
  let usedRole = false;
  let unlockedCount = 0;

  const autoRole = await resolveOrCreateAutoVerifyRole(guild);
  if (autoRole) {
    if (!member.roles.cache.has(autoRole.id)) {
      await member.roles
        .add(autoRole, 'Passed Sacred AI Verification Gate')
        .then(() => {
          usedRole = true;
        })
        .catch(() => {
          usedRole = false;
        });
    } else {
      usedRole = true;
    }

    if (usedRole) {
      unlockedCount = await unlockLockedChannelsForTarget(guild, autoRole.id, cfg.channel_id);
    }
  }

  // Direct per-member channel unlock fallback if bot cannot assign roles
  if (!usedRole) {
    unlockedCount = await unlockLockedChannelsForTarget(guild, member.id, cfg.channel_id);
  }

  if (alreadyRecorded && unlockedCount === 0) {
    return {
      ok: true,
      message: `✅ You are already verified and have full access to **${guild.name}**!`,
    };
  }

  if (!alreadyRecorded) {
    db.prepare(`INSERT OR IGNORE INTO verified_members (guild_id, user_id) VALUES (?, ?)`).run(
      guild.id,
      userId
    );
    db.prepare(`UPDATE verify_config SET verified_count = verified_count + 1 WHERE id = 1`).run();
    logActivity(
      'success',
      'bot',
      `Verified member ${member.user.tag} in ${guild.name} (auto-unlocked ${unlockedCount} channel(s))`
    );
  }

  return {
    ok: true,
    message:
      unlockedCount > 0
        ? `✅ **Verified!** All server channels are now unlocked for you. Welcome to **${guild.name}**!`
        : `✅ **Verified!** You now have full access to **${guild.name}**. Welcome!`,
  };
}

// ===========================================================================
// 5. SUGGESTION BOX
// ===========================================================================
export function getSuggestionConfig(): SuggestionConfig {
  const row = db.prepare(`SELECT * FROM suggestion_config WHERE id = 1`).get() as
    | Record<string, unknown>
    | undefined;
  return {
    enabled: Boolean(row?.enabled ?? 1),
    channel_id: String(row?.channel_id || ''),
    counter: Number(row?.counter || 0),
  };
}

export function updateSuggestionConfig(patch: Partial<SuggestionConfig>): SuggestionConfig {
  const cur = getSuggestionConfig();
  const next: SuggestionConfig = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
    channel_id: patch.channel_id !== undefined ? String(patch.channel_id).trim() : cur.channel_id,
    counter: cur.counter,
  };
  db.prepare(
    `UPDATE suggestion_config SET enabled = ?, channel_id = ?, updated_at = datetime('now') WHERE id = 1`
  ).run(next.enabled ? 1 : 0, next.channel_id);
  return next;
}

function parseVoteList(raw: string): string[] {
  try {
    const arr = JSON.parse(raw || '[]');
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function listSuggestions(limit = 40): SuggestionItem[] {
  const rows = db
    .prepare(`SELECT * FROM suggestions ORDER BY created_at DESC LIMIT ?`)
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    number: Number(r.number || 0),
    guild_id: String(r.guild_id || ''),
    channel_id: String(r.channel_id || ''),
    message_id: String(r.message_id || ''),
    author_tag: String(r.author_tag || ''),
    content: String(r.content || ''),
    status: (r.status as SuggestionItem['status']) || 'open',
    staff_note: String(r.staff_note || ''),
    upvotes: parseVoteList(String(r.upvotes_json || '[]')).length,
    downvotes: parseVoteList(String(r.downvotes_json || '[]')).length,
    created_at: String(r.created_at || ''),
  }));
}

function buildSuggestionMessagePayload(row: {
  id: string;
  number: number;
  author_tag: string;
  content: string;
  status: string;
  staff_note?: string;
  upCount: number;
  downCount: number;
}) {
  const colorMap: Record<string, number> = {
    open: 0x5865f2,
    approved: 0x10b981,
    denied: 0xef4444,
    implemented: 0x06b6d4,
  };
  const statusLabel: Record<string, string> = {
    open: 'Open for Voting',
    approved: 'Approved ✅',
    denied: 'Denied ❌',
    implemented: 'Implemented 🚀',
  };

  const fields = [
    { name: 'Status', value: statusLabel[row.status] || 'Open', inline: true },
    { name: 'Votes', value: `👍 **${row.upCount}** · 👎 **${row.downCount}**`, inline: true },
  ];
  if (row.staff_note) {
    fields.push({ name: 'Staff Note', value: row.staff_note, inline: false });
  }

  const controls = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`sacred_suggest_up:${row.id}`)
      .setLabel(`Upvote (${row.upCount})`)
      .setEmoji('👍')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`sacred_suggest_down:${row.id}`)
      .setLabel(`Downvote (${row.downCount})`)
      .setEmoji('👎')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`sacred_suggest_approve:${row.id}`)
      .setLabel('Approve')
      .setStyle(ButtonStyle.Success)
      .setDisabled(row.status === 'approved'),
    new ButtonBuilder()
      .setCustomId(`sacred_suggest_deny:${row.id}`)
      .setLabel('Deny')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(row.status === 'denied')
  );

  return {
    embeds: [
      {
        color: colorMap[row.status] || 0x5865f2,
        title: `💡 Suggestion #${row.number}`,
        description: row.content,
        fields,
        footer: { text: `Submitted by ${row.author_tag}` },
        timestamp: new Date().toISOString(),
      },
    ],
    components: [controls],
  };
}

export async function createSuggestion(
  client: Client,
  params: { guildId: string; fallbackChannelId: string; authorId: string; authorTag: string; content: string }
) {
  const cfg = getSuggestionConfig();
  if (!cfg.enabled) throw new Error('Suggestion Box is currently disabled.');
  const clean = String(params.content || '').trim();
  if (!clean) throw new Error('Suggestion text is required.');
  if (clean.length > 1800) throw new Error('Suggestion is too long (max 1,800 characters).');

  const targetChannelId =
    cfg.channel_id ||
    autoDetectGuildChannelId(client, params.guildId, [
      'suggestions',
      'suggestion',
      'suggest',
      'ideas',
      'feedback',
    ]) ||
    params.fallbackChannelId;
  const ch = await resolveTextChannel(client, targetChannelId);
  const nextNum = cfg.counter + 1;
  const id = crypto.randomUUID();

  const sent = await ch.send(
    buildSuggestionMessagePayload({
      id,
      number: nextNum,
      author_tag: params.authorTag,
      content: clean,
      status: 'open',
      upCount: 0,
      downCount: 0,
    })
  );

  db.transaction(() => {
    db.prepare(`UPDATE suggestion_config SET counter = ? WHERE id = 1`).run(nextNum);
    db.prepare(`
      INSERT INTO suggestions (id, number, guild_id, channel_id, message_id, author_id, author_tag, content, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open')
    `).run(id, nextNum, params.guildId, targetChannelId, sent.id, params.authorId, params.authorTag, clean);
  })();

  return { id, number: nextNum, channelId: targetChannelId };
}

export async function updateSuggestionStatus(
  client: Client | null,
  id: string,
  status: 'open' | 'approved' | 'denied' | 'implemented',
  staffNote?: string
): Promise<SuggestionItem[]> {
  const row = db.prepare(`SELECT * FROM suggestions WHERE id = ?`).get(id) as
    | Record<string, unknown>
    | undefined;
  if (!row) throw new Error('Suggestion not found.');

  const note = staffNote !== undefined ? staffNote.trim().slice(0, 300) : String(row.staff_note || '');
  db.prepare(`UPDATE suggestions SET status = ?, staff_note = ? WHERE id = ?`).run(status, note, id);

  if (client?.isReady() && row.channel_id && row.message_id) {
    try {
      const ch = await resolveTextChannel(client, String(row.channel_id));
      const msg = await ch.messages?.fetch(String(row.message_id));
      if (msg) {
        const ups = parseVoteList(String(row.upvotes_json || '[]'));
        const downs = parseVoteList(String(row.downvotes_json || '[]'));
        await msg.edit(
          buildSuggestionMessagePayload({
            id: String(row.id),
            number: Number(row.number || 0),
            author_tag: String(row.author_tag || ''),
            content: String(row.content || ''),
            status,
            staff_note: note,
            upCount: ups.length,
            downCount: downs.length,
          })
        );
      }
    } catch {
      // Original message may have been deleted
    }
  }

  return listSuggestions();
}

export function deleteSuggestion(id: string): SuggestionItem[] {
  db.prepare(`DELETE FROM suggestions WHERE id = ?`).run(id);
  return listSuggestions();
}

// ===========================================================================
// 6. SCHEDULED ANNOUNCEMENTS & REMINDERS (Channel + DM)
// ===========================================================================
export function listReminders(userId?: string): ReminderItem[] {
  const rows = (
    userId
      ? db
          .prepare(`SELECT * FROM reminders WHERE user_id = ? AND enabled = 1 ORDER BY next_run_at ASC LIMIT 25`)
          .all(userId)
      : db.prepare(`SELECT * FROM reminders ORDER BY enabled DESC, next_run_at ASC LIMIT 60`).all()
  ) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    guild_id: String(r.guild_id || ''),
    channel_id: String(r.channel_id || ''),
    user_id: String(r.user_id || ''),
    user_tag: String(r.user_tag || ''),
    target_type: r.target_type === 'dm' ? 'dm' : 'channel',
    title: String(r.title || ''),
    message: String(r.message || ''),
    next_run_at: String(r.next_run_at || ''),
    interval_minutes: Number(r.interval_minutes || 0),
    enabled: Boolean(r.enabled),
    last_sent_at: String(r.last_sent_at || ''),
    run_count: Number(r.run_count || 0),
    created_at: String(r.created_at || ''),
  }));
}

export function createReminder(params: {
  guild_id?: string;
  channel_id?: string;
  user_id?: string;
  user_tag?: string;
  target_type?: 'channel' | 'dm';
  title?: string;
  message: string;
  delay_ms?: number;
  run_at?: string;
  interval_minutes?: number;
}): ReminderItem {
  const cleanMsg = String(params.message || '').trim().slice(0, 1800);
  if (!cleanMsg) throw new Error('Reminder / announcement message is required.');

  const targetType: 'channel' | 'dm' = params.target_type === 'dm' ? 'dm' : 'channel';
  const channelId = String(params.channel_id || '').trim();
  const userId = String(params.user_id || '').trim();

  if (targetType === 'channel' && !channelId) {
    throw new Error('Target Discord channel is required for channel reminders.');
  }
  if (targetType === 'dm' && !userId) {
    throw new Error('Target Discord user is required for DM reminders.');
  }

  let nextRunMs: number;
  if (params.run_at) {
    const parsed = new Date(params.run_at).getTime();
    if (Number.isNaN(parsed)) throw new Error('Invalid date/time format.');
    nextRunMs = Math.max(Date.now() + 10_000, parsed);
  } else {
    const delay = Number(params.delay_ms || 0);
    if (!delay || delay < 10_000) {
      throw new Error('Delay must be at least 10 seconds (e.g. 5m, 1h, 1d).');
    }
    nextRunMs = Date.now() + delay;
  }

  const intervalMins = Math.max(0, Math.min(43200, Math.floor(Number(params.interval_minutes || 0))));
  const id = crypto.randomUUID().slice(0, 8);
  const nextRunIso = new Date(nextRunMs).toISOString();
  const title = String(params.title || '').trim().slice(0, 120);

  db.prepare(`
    INSERT INTO reminders (id, guild_id, channel_id, user_id, user_tag, target_type, title, message, next_run_at, interval_minutes, enabled)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(
    id,
    String(params.guild_id || '').trim(),
    channelId,
    userId,
    String(params.user_tag || 'Server Owner').trim(),
    targetType,
    title,
    cleanMsg,
    nextRunIso,
    intervalMins
  );

  return listReminders().find((r) => r.id === id)!;
}

export function toggleReminder(id: string, enabled: boolean): ReminderItem[] {
  db.prepare(`UPDATE reminders SET enabled = ? WHERE id = ?`).run(enabled ? 1 : 0, id);
  return listReminders();
}

export function deleteReminder(id: string): boolean {
  const info = db.prepare(`DELETE FROM reminders WHERE id = ?`).run(id.trim());
  return info.changes > 0;
}

let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let schedulerBusy = false;

export function startExtrasScheduler(getClient: () => Client | null): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(async () => {
    if (schedulerBusy) return;
    const client = getClient();
    if (!client || !client.isReady()) return;

    schedulerBusy = true;
    try {
      const nowIso = new Date().toISOString();
      const due = db
        .prepare(`SELECT * FROM reminders WHERE enabled = 1 AND next_run_at <= ? LIMIT 10`)
        .all(nowIso) as Array<Record<string, unknown>>;

      for (const r of due) {
        const id = String(r.id);
        const targetType = r.target_type === 'dm' ? 'dm' : 'channel';
        const title = String(r.title || (Number(r.interval_minutes) > 0 ? 'Scheduled Announcement' : 'Reminder'));
        const messageText = String(r.message || '');
        const userId = String(r.user_id || '');
        const userTag = String(r.user_tag || 'Server');
        const intervalMins = Number(r.interval_minutes || 0);

        const embedPayload = {
          ...(targetType === 'channel' && userId && intervalMins === 0 ? { content: `<@${userId}>` } : {}),
          embeds: [
            {
              color: intervalMins > 0 ? 0x5865f2 : 0xf59e0b,
              title: `${intervalMins > 0 ? '📢' : '⏰'} ${title}`,
              description: messageText,
              footer: {
                text:
                  intervalMins > 0
                    ? `Scheduled every ${formatDurationShort(intervalMins * 60_000)} · ID: ${id}`
                    : `Reminder set by ${userTag} · ID: ${id}`,
              },
              timestamp: new Date().toISOString(),
            },
          ],
        };

        try {
          if (targetType === 'dm' && userId) {
            const user = await client.users.fetch(userId);
            await user.send(embedPayload);
          } else if (r.channel_id) {
            const ch = await resolveTextChannel(client, String(r.channel_id));
            await ch.send(embedPayload);
          }
          logActivity('info', 'bot', `Delivered scheduled ${targetType} reminder (${id})`);
        } catch (sendErr) {
          logActivity('warn', 'bot', `Failed to deliver reminder ${id}`, sendErr);
        }

        if (intervalMins > 0) {
          const nextIso = new Date(Date.now() + intervalMins * 60_000).toISOString();
          db.prepare(
            `UPDATE reminders SET next_run_at = ?, last_sent_at = ?, run_count = run_count + 1 WHERE id = ?`
          ).run(nextIso, nowIso, id);
        } else {
          db.prepare(
            `UPDATE reminders SET enabled = 0, last_sent_at = ?, run_count = run_count + 1 WHERE id = ?`
          ).run(nowIso, id);
        }
      }
    } finally {
      schedulerBusy = false;
    }
  }, 15_000);
  schedulerTimer.unref();
}

// ===========================================================================
// DISCORD BUTTON & MODAL INTERACTION HANDLERS
// ===========================================================================
export async function handleExtrasButtonInteraction(
  interaction: ButtonInteraction,
  adminUserIdsRaw: string
): Promise<boolean> {
  const id = interaction.customId;

  // 1. Open Confession Modal
  if (id === 'sacred_confess_open') {
    const modal = new ModalBuilder()
      .setCustomId('sacred_confess_modal')
      .setTitle('Submit Anonymous Confession');
    const input = new TextInputBuilder()
      .setCustomId('confession_text')
      .setLabel('Your anonymous confession or shoutout')
      .setPlaceholder('Write your message here... Your username will stay hidden.')
      .setStyle(TextInputStyle.Paragraph)
      .setMinLength(2)
      .setMaxLength(1800)
      .setRequired(true);
    modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
    await interaction.showModal(modal);
    return true;
  }

  // 1b. Approve / Reject Confession in mod channel
  if (id.startsWith('sacred_confess_approve:') || id.startsWith('sacred_confess_reject:')) {
    const isAdmin = hasAdminPerms(
      interaction.user.id,
      interaction.memberPermissions,
      adminUserIdsRaw
    );
    if (!isAdmin) {
      await interaction.reply({ content: 'Only server admins can review confessions.', ephemeral: true });
      return true;
    }
    const isApprove = id.startsWith('sacred_confess_approve:');
    const confId = id.split(':')[1];
    await interaction.deferReply({ ephemeral: true });
    try {
      await reviewConfession(interaction.client, confId, isApprove ? 'approved' : 'rejected');
      await interaction.message
        .edit({
          components: [],
          content: isApprove
            ? `✅ Approved & posted by ${interaction.user.tag}`
            : `❌ Rejected by ${interaction.user.tag}`,
        })
        .catch(() => {});
      await interaction.editReply(
        isApprove ? '✅ Confession approved and posted!' : '❌ Confession rejected.'
      );
    } catch (err) {
      await interaction.editReply(err instanceof Error ? err.message : 'Failed to process confession.');
    }
    return true;
  }

  // 4. Verification Gate Button
  if (id === 'sacred_verify_start') {
    if (!interaction.guild) {
      await interaction.reply({ content: 'Verification only works inside a server.', ephemeral: true });
      return true;
    }
    const cfg = getVerifyConfig();
    if (!cfg.enabled) {
      await interaction.reply({ content: 'Server verification is currently disabled.', ephemeral: true });
      return true;
    }
    if (cfg.require_captcha) {
      const a = Math.floor(Math.random() * 9) + 2;
      const b = Math.floor(Math.random() * 9) + 2;
      pendingCaptchas.set(interaction.user.id, {
        answer: a + b,
        expiresAt: Date.now() + 5 * 60_000,
      });
      if (pendingCaptchas.size > 500) pendingCaptchas.clear();

      const modal = new ModalBuilder()
        .setCustomId('sacred_verify_modal')
        .setTitle('Quick Verification Check');
      const input = new TextInputBuilder()
        .setCustomId('captcha_answer')
        .setLabel(`What is ${a} + ${b}?`)
        .setPlaceholder('Enter the number...')
        .setStyle(TextInputStyle.Short)
        .setMaxLength(6)
        .setRequired(true);
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
      await interaction.showModal(modal);
      return true;
    }

    await interaction.deferReply({ ephemeral: true });
    const res = await grantVerifiedRole(interaction.guild, interaction.user.id);
    await interaction.editReply(res.message);
    return true;
  }

  // 5. Suggestion Voting & Admin Approval
  if (id.startsWith('sacred_suggest_')) {
    const [action, sugId] = id.split(':');
    const row = db.prepare(`SELECT * FROM suggestions WHERE id = ?`).get(sugId) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      await interaction.reply({ content: 'Suggestion record not found.', ephemeral: true });
      return true;
    }

    if (action === 'sacred_suggest_approve' || action === 'sacred_suggest_deny') {
      const isAdmin = hasAdminPerms(
        interaction.user.id,
        interaction.memberPermissions,
        adminUserIdsRaw
      );
      if (!isAdmin) {
        await interaction.reply({ content: 'Only server admins can approve or deny suggestions.', ephemeral: true });
        return true;
      }
      const nextStatus = action === 'sacred_suggest_approve' ? 'approved' : 'denied';
      await updateSuggestionStatus(
        interaction.client,
        sugId,
        nextStatus,
        `Updated by ${interaction.user.username}`
      );
      await interaction.reply({
        content: `Suggestion #${row.number} marked as **${nextStatus}**.`,
        ephemeral: true,
      });
      return true;
    }

    if (action === 'sacred_suggest_up' || action === 'sacred_suggest_down') {
      const uid = interaction.user.id;
      let ups = parseVoteList(String(row.upvotes_json || '[]'));
      let downs = parseVoteList(String(row.downvotes_json || '[]'));

      if (action === 'sacred_suggest_up') {
        if (ups.includes(uid)) ups = ups.filter((x) => x !== uid);
        else {
          ups.push(uid);
          downs = downs.filter((x) => x !== uid);
        }
      } else {
        if (downs.includes(uid)) downs = downs.filter((x) => x !== uid);
        else {
          downs.push(uid);
          ups = ups.filter((x) => x !== uid);
        }
      }

      db.prepare(`UPDATE suggestions SET upvotes_json = ?, downvotes_json = ? WHERE id = ?`).run(
        JSON.stringify(ups),
        JSON.stringify(downs),
        sugId
      );

      await interaction.update(
        buildSuggestionMessagePayload({
          id: sugId,
          number: Number(row.number || 0),
          author_tag: String(row.author_tag || ''),
          content: String(row.content || ''),
          status: String(row.status || 'open'),
          staff_note: String(row.staff_note || ''),
          upCount: ups.length,
          downCount: downs.length,
        })
      );
      return true;
    }
  }

  return false;
}

export async function handleExtrasModalInteraction(
  interaction: ModalSubmitInteraction
): Promise<boolean> {
  if (interaction.customId === 'sacred_confess_modal') {
    await interaction.deferReply({ ephemeral: true });
    const text = interaction.fields.getTextInputValue('confession_text');
    try {
      const res = await submitConfession(interaction.client, {
        guildId: interaction.guildId || '',
        fallbackChannelId: interaction.channelId || '',
        authorId: interaction.user.id,
        content: text,
      });
      await interaction.editReply(res.message);
    } catch (err) {
      await interaction.editReply(err instanceof Error ? err.message : 'Failed to post confession.');
    }
    return true;
  }

  if (interaction.customId === 'sacred_verify_modal') {
    if (!interaction.guild) {
      await interaction.reply({ content: 'Verification only works inside a server.', ephemeral: true });
      return true;
    }
    await interaction.deferReply({ ephemeral: true });
    const raw = interaction.fields.getTextInputValue('captcha_answer').trim();
    const challenge = pendingCaptchas.get(interaction.user.id);
    pendingCaptchas.delete(interaction.user.id);

    if (!challenge || Date.now() > challenge.expiresAt) {
      await interaction.editReply('⏰ Verification code expired. Please click **Verify Me** again.');
      return true;
    }
    if (Number(raw) !== challenge.answer) {
      await interaction.editReply('❌ Incorrect answer. Please click **Verify Me** to try again.');
      return true;
    }
    const res = await grantVerifiedRole(interaction.guild, interaction.user.id);
    await interaction.editReply(res.message);
    return true;
  }

  return false;
}
