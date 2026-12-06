import {
  ActionRowBuilder,
  ChannelType,
  ModalBuilder,
  PermissionsBitField,
  TextInputBuilder,
  TextInputStyle,
  type Client,
  type Guild,
  type GuildMember,
  type Message,
  type ModalSubmitInteraction,
  type PartialGuildMember,
  type PartialMessage,
} from 'discord.js';
import { db } from '../config/database.ts';
import { logActivity } from './logService.ts';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface AutoReactRule {
  channel_id: string;
  emojis: string[];
}

export interface ServerToolsConfig {
  ghostping_enabled: boolean;
  ghostping_channel_id: string; // empty = reply in same channel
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

export interface GhostPingLogItem {
  id: number;
  guild_id: string;
  channel_id: string;
  author_id: string;
  author_tag: string;
  mentioned_summary: string;
  content_snippet: string;
  created_at: string;
}

export interface InviteStatItem {
  guild_id: string;
  inviter_id: string;
  inviter_tag: string;
  joins: number;
  leaves: number;
  net: number;
}

export interface ModNoteItem {
  id: number;
  guild_id: string;
  target_id: string;
  target_tag: string;
  author_id: string;
  author_tag: string;
  note: string;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Lazy SQLite schema bootstrap (automatically synced to PostgreSQL via Proxy)
// ---------------------------------------------------------------------------
let tablesReady = false;

export function ensureServerToolsTables(): void {
  if (tablesReady) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS server_tools_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      ghostping_enabled INTEGER NOT NULL DEFAULT 1,
      ghostping_channel_id TEXT NOT NULL DEFAULT '',
      autorole_enabled INTEGER NOT NULL DEFAULT 0,
      autorole_role_id TEXT NOT NULL DEFAULT '',
      autorole_role_name TEXT NOT NULL DEFAULT '',
      autorole_bot_role_id TEXT NOT NULL DEFAULT '',
      autorole_bot_role_name TEXT NOT NULL DEFAULT '',
      goodbye_enabled INTEGER NOT NULL DEFAULT 0,
      goodbye_channel_id TEXT NOT NULL DEFAULT '',
      goodbye_message TEXT NOT NULL DEFAULT '👋 **{username}** has left **{server}**. We now have **{members}** member(s).',
      invites_enabled INTEGER NOT NULL DEFAULT 1,
      invites_log_channel_id TEXT NOT NULL DEFAULT '',
      autoreact_rules_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ghost_ping_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      author_id TEXT NOT NULL,
      author_tag TEXT NOT NULL DEFAULT '',
      mentioned_summary TEXT NOT NULL DEFAULT '',
      content_snippet TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS invite_stats (
      guild_id TEXT NOT NULL,
      inviter_id TEXT NOT NULL,
      inviter_tag TEXT NOT NULL DEFAULT '',
      joins INTEGER NOT NULL DEFAULT 0,
      leaves INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (guild_id, inviter_id)
    );

    CREATE TABLE IF NOT EXISTS invite_member_map (
      guild_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      inviter_id TEXT NOT NULL,
      inviter_tag TEXT NOT NULL DEFAULT '',
      invite_code TEXT NOT NULL DEFAULT '',
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (guild_id, member_id)
    );

    CREATE TABLE IF NOT EXISTS member_mod_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      target_tag TEXT NOT NULL DEFAULT '',
      author_id TEXT NOT NULL DEFAULT '',
      author_tag TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  db.prepare(`INSERT OR IGNORE INTO server_tools_config (id) VALUES (1)`).run();
  tablesReady = true;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function parseAutoReactRules(raw: unknown): AutoReactRule[] {
  try {
    const arr = JSON.parse(String(raw || '[]'));
    if (!Array.isArray(arr)) return [];
    const seen = new Set<string>();
    const out: AutoReactRule[] = [];
    for (const item of arr) {
      const chId = String(item?.channel_id || '').replace(/[<#>]/g, '').trim();
      const emojis = Array.isArray(item?.emojis)
        ? item.emojis.map((e: unknown) => String(e).trim()).filter(Boolean).slice(0, 6)
        : [];
      if (!chId || emojis.length === 0 || seen.has(chId)) continue;
      seen.add(chId);
      out.push({ channel_id: chId, emojis });
    }
    return out;
  } catch {
    return [];
  }
}

export function parseEmojiInput(raw: string): string[] {
  const cleaned = (raw || '').replace(/,/g, ' ').trim();
  if (!cleaned) return [];
  return Array.from(
    new Set(
      cleaned
        .split(/\s+/)
        .map((t) => t.trim())
        .filter(Boolean)
    )
  ).slice(0, 6);
}

function autoDetectChannel(client: Client | null, guildId: string, keywords: string[]): string {
  if (!client?.isReady() || !guildId) return '';
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return '';
  const list = Array.from(guild.channels.cache.values())
    .filter((c) => c && (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement))
    .map((c) => ({ id: c.id, name: (c.name || '').toLowerCase().trim() }));
  for (const kw of keywords) {
    const exact = list.find((c) => c.name === kw);
    if (exact) return exact.id;
  }
  for (const kw of keywords) {
    const part = list.find((c) => c.name.includes(kw));
    if (part) return part.id;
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
    guild?: { id: string; name: string; memberCount?: number };
    send: (payload: unknown) => Promise<{ id: string }>;
  };
}

export function parseEmbedColor(raw?: string): number {
  const input = (raw || '').trim().toLowerCase();
  const presets: Record<string, number> = {
    blue: 0x3b82f6,
    blurple: 0x5865f2,
    discord: 0x5865f2,
    green: 0x10b981,
    emerald: 0x10b981,
    red: 0xef4444,
    orange: 0xf97316,
    amber: 0xf59e0b,
    yellow: 0xeab308,
    gold: 0xf59e0b,
    purple: 0xa855f7,
    pink: 0xec4899,
    cyan: 0x06b6d4,
    white: 0xffffff,
    black: 0x111827,
    dark: 0x1f2937,
  };
  if (presets[input] !== undefined) return presets[input];
  const hex = input.replace(/^#/, '');
  if (/^[0-9a-f]{6}$/i.test(hex)) {
    return Number.parseInt(hex, 16);
  }
  return 0x5865f2;
}

// ---------------------------------------------------------------------------
// Config CRUD
// ---------------------------------------------------------------------------
export function getServerToolsConfig(): ServerToolsConfig {
  ensureServerToolsTables();
  const row = db.prepare(`SELECT * FROM server_tools_config WHERE id = 1`).get() as
    | Record<string, unknown>
    | undefined;
  return {
    ghostping_enabled: Boolean(row?.ghostping_enabled ?? 1),
    ghostping_channel_id: String(row?.ghostping_channel_id || ''),
    autorole_enabled: Boolean(row?.autorole_enabled ?? 0),
    autorole_role_id: String(row?.autorole_role_id || ''),
    autorole_role_name: String(row?.autorole_role_name || ''),
    autorole_bot_role_id: String(row?.autorole_bot_role_id || ''),
    autorole_bot_role_name: String(row?.autorole_bot_role_name || ''),
    goodbye_enabled: Boolean(row?.goodbye_enabled ?? 0),
    goodbye_channel_id: String(row?.goodbye_channel_id || ''),
    goodbye_message: String(
      row?.goodbye_message ||
        '👋 **{username}** has left **{server}**. We now have **{members}** member(s).'
    ),
    invites_enabled: Boolean(row?.invites_enabled ?? 1),
    invites_log_channel_id: String(row?.invites_log_channel_id || ''),
    autoreact_rules: parseAutoReactRules(row?.autoreact_rules_json),
  };
}

function resolveRoleInClient(
  client: Client | null | undefined,
  rawInput: string
): { id: string; name: string } | null {
  const clean = rawInput.trim();
  if (!clean || !client?.isReady()) return null;
  const digits = clean.replace(/\D/g, '');
  const lower = clean.replace(/^@/, '').toLowerCase();
  for (const guild of client.guilds.cache.values()) {
    const found =
      (digits ? guild.roles.cache.get(digits) : undefined) ||
      guild.roles.cache.find((r) => r.name.toLowerCase() === lower);
    if (found && found.id !== guild.id) {
      return { id: found.id, name: found.name };
    }
  }
  return null;
}

export function updateServerToolsConfig(
  patch: Partial<ServerToolsConfig>,
  client?: Client | null
): ServerToolsConfig {
  const cur = getServerToolsConfig();

  let roleId =
    patch.autorole_role_id !== undefined
      ? String(patch.autorole_role_id).trim()
      : cur.autorole_role_id;
  let roleName =
    patch.autorole_role_name !== undefined
      ? String(patch.autorole_role_name).trim()
      : cur.autorole_role_name;
  if (patch.autorole_role_id !== undefined) {
    if (!roleId) {
      roleName = '';
    } else {
      const resolved = resolveRoleInClient(client, roleId);
      if (resolved) {
        roleId = resolved.id;
        roleName = resolved.name;
      }
    }
  }

  let botRoleId =
    patch.autorole_bot_role_id !== undefined
      ? String(patch.autorole_bot_role_id).trim()
      : cur.autorole_bot_role_id;
  let botRoleName =
    patch.autorole_bot_role_name !== undefined
      ? String(patch.autorole_bot_role_name).trim()
      : cur.autorole_bot_role_name;
  if (patch.autorole_bot_role_id !== undefined) {
    if (!botRoleId) {
      botRoleName = '';
    } else {
      const resolved = resolveRoleInClient(client, botRoleId);
      if (resolved) {
        botRoleId = resolved.id;
        botRoleName = resolved.name;
      }
    }
  }

  const next: ServerToolsConfig = {
    ghostping_enabled:
      patch.ghostping_enabled !== undefined ? Boolean(patch.ghostping_enabled) : cur.ghostping_enabled,
    ghostping_channel_id:
      patch.ghostping_channel_id !== undefined
        ? String(patch.ghostping_channel_id).replace(/[<#>]/g, '').trim()
        : cur.ghostping_channel_id,
    autorole_enabled:
      patch.autorole_enabled !== undefined ? Boolean(patch.autorole_enabled) : cur.autorole_enabled,
    autorole_role_id: roleId,
    autorole_role_name: roleName,
    autorole_bot_role_id: botRoleId,
    autorole_bot_role_name: botRoleName,
    goodbye_enabled:
      patch.goodbye_enabled !== undefined ? Boolean(patch.goodbye_enabled) : cur.goodbye_enabled,
    goodbye_channel_id:
      patch.goodbye_channel_id !== undefined
        ? String(patch.goodbye_channel_id).replace(/[<#>]/g, '').trim()
        : cur.goodbye_channel_id,
    goodbye_message:
      typeof patch.goodbye_message === 'string' && patch.goodbye_message.trim()
        ? patch.goodbye_message.trim().slice(0, 1000)
        : cur.goodbye_message,
    invites_enabled:
      patch.invites_enabled !== undefined ? Boolean(patch.invites_enabled) : cur.invites_enabled,
    invites_log_channel_id:
      patch.invites_log_channel_id !== undefined
        ? String(patch.invites_log_channel_id).replace(/[<#>]/g, '').trim()
        : cur.invites_log_channel_id,
    autoreact_rules: Array.isArray(patch.autoreact_rules)
      ? parseAutoReactRules(JSON.stringify(patch.autoreact_rules))
      : cur.autoreact_rules,
  };

  db.prepare(`
    UPDATE server_tools_config SET
      ghostping_enabled = ?, ghostping_channel_id = ?,
      autorole_enabled = ?, autorole_role_id = ?, autorole_role_name = ?,
      autorole_bot_role_id = ?, autorole_bot_role_name = ?,
      goodbye_enabled = ?, goodbye_channel_id = ?, goodbye_message = ?,
      invites_enabled = ?, invites_log_channel_id = ?,
      autoreact_rules_json = ?, updated_at = datetime('now')
    WHERE id = 1
  `).run(
    next.ghostping_enabled ? 1 : 0,
    next.ghostping_channel_id,
    next.autorole_enabled ? 1 : 0,
    next.autorole_role_id,
    next.autorole_role_name,
    next.autorole_bot_role_id,
    next.autorole_bot_role_name,
    next.goodbye_enabled ? 1 : 0,
    next.goodbye_channel_id,
    next.goodbye_message,
    next.invites_enabled ? 1 : 0,
    next.invites_log_channel_id,
    JSON.stringify(next.autoreact_rules)
  );
  return next;
}

// ---------------------------------------------------------------------------
// 1. GHOST PING DETECTOR
// ---------------------------------------------------------------------------
export function listGhostPingLogs(limit = 40): GhostPingLogItem[] {
  ensureServerToolsTables();
  return db
    .prepare(`SELECT * FROM ghost_ping_logs ORDER BY id DESC LIMIT ?`)
    .all(limit) as GhostPingLogItem[];
}

export function clearGhostPingLogs(): void {
  ensureServerToolsTables();
  db.prepare(`DELETE FROM ghost_ping_logs`).run();
}

export async function handleGhostPingDelete(
  message: Message | PartialMessage
): Promise<void> {
  if (!message.guildId || !message.author || message.author.bot) return;
  const cfg = getServerToolsConfig();
  if (!cfg.ghostping_enabled) return;

  // Ignore old deleted messages (> 3 minutes old) to avoid mod-purge spam
  if (message.createdTimestamp && Date.now() - message.createdTimestamp > 3 * 60_000) {
    return;
  }

  const mentionedUsers = Array.from(message.mentions?.users?.values() || []).filter(
    (u) => !u.bot && u.id !== message.author?.id
  );
  const mentionedRoles = Array.from(message.mentions?.roles?.values() || []);
  const hitEveryone = Boolean(message.mentions?.everyone);

  if (mentionedUsers.length === 0 && mentionedRoles.length === 0 && !hitEveryone) {
    return;
  }

  const tags: string[] = [];
  if (hitEveryone) tags.push('@everyone / @here');
  for (const u of mentionedUsers.slice(0, 5)) tags.push(`<@${u.id}>`);
  for (const r of mentionedRoles.slice(0, 5)) tags.push(`<@&${r.id}>`);
  const summary = tags.join(', ');
  const snippet = (message.content || '').trim().slice(0, 300) || '(no text content)';

  ensureServerToolsTables();
  db.prepare(`
    INSERT INTO ghost_ping_logs (guild_id, channel_id, author_id, author_tag, mentioned_summary, content_snippet)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    message.guildId,
    message.channelId,
    message.author.id,
    message.author.username || message.author.tag || message.author.id,
    summary,
    snippet
  );

  const payload = {
    embeds: [
      {
        color: 0xf59e0b,
        title: '👻 Ghost Ping Detected!',
        description: `<@${message.author.id}> deleted a message that pinged ${summary}.`,
        fields: [
          { name: 'Original Message', value: snippet.slice(0, 500) },
          ...(cfg.ghostping_channel_id
            ? [{ name: 'Channel', value: `<#${message.channelId}>`, inline: true }]
            : []),
        ],
        footer: { text: `Author: ${message.author.username}` },
        timestamp: new Date().toISOString(),
      },
    ],
    allowedMentions: { parse: [] as const },
  };

  try {
    if (cfg.ghostping_channel_id) {
      const targetCh = await fetchSendableChannel(message.client, cfg.ghostping_channel_id);
      await targetCh.send(payload);
    } else if ('send' in message.channel) {
      await message.channel.send(payload);
    }
  } catch {
    // ignore send error
  }
}

// ---------------------------------------------------------------------------
// 2. AUTO-ROLE ON JOIN
// ---------------------------------------------------------------------------
export async function handleAutoRoleOnJoin(member: GuildMember): Promise<void> {
  const cfg = getServerToolsConfig();
  if (!cfg.autorole_enabled) return;

  const targetRoleId = member.user.bot ? cfg.autorole_bot_role_id : cfg.autorole_role_id;
  if (!targetRoleId) return;

  const me = member.guild.members.me || (await member.guild.members.fetchMe().catch(() => null));
  if (!me || !me.permissions.has(PermissionsBitField.Flags.ManageRoles)) return;

  const role =
    member.guild.roles.cache.get(targetRoleId) ||
    (await member.guild.roles.fetch(targetRoleId).catch(() => null));
  if (!role || role.managed || role.position >= me.roles.highest.position) return;

  try {
    await member.roles.add(role, 'Sacred AI Auto-Role on Join');
    logActivity('info', 'bot', `Auto-Role assigned @${role.name} to ${member.user.tag} in ${member.guild.name}`);
  } catch {
    // ignore hierarchy error
  }
}

// ---------------------------------------------------------------------------
// 3. GOODBYE / LEAVE ALERT
// ---------------------------------------------------------------------------
export async function handleGoodbyeMemberRemove(
  member: GuildMember | PartialGuildMember
): Promise<void> {
  const guild = member.guild;
  if (!guild) return;

  // Update invite leave counter if we tracked who invited this member
  recordInviteMemberLeave(guild.id, member.id);

  const cfg = getServerToolsConfig();
  if (!cfg.goodbye_enabled) return;

  const targetChId =
    cfg.goodbye_channel_id ||
    autoDetectChannel(member.client, guild.id, [
      'goodbye',
      'farewell',
      'leaves',
      'welcome',
      'general',
    ]);
  if (!targetChId) return;

  const username = member.user?.username || 'A member';
  const rendered = cfg.goodbye_message
    .replace(/\{user\}/gi, `<@${member.id}>`)
    .replace(/\{username\}/gi, username)
    .replace(/\{server\}/gi, guild.name)
    .replace(/\{members\}/gi, String(guild.memberCount ?? 0));

  try {
    const ch = await fetchSendableChannel(member.client, targetChId);
    await ch.send({
      embeds: [
        {
          color: 0x64748b,
          title: '👋 Member Left',
          description: rendered,
          thumbnail: member.user
            ? { url: member.user.displayAvatarURL({ size: 256 }) }
            : undefined,
          footer: { text: `${guild.name} · ${guild.memberCount ?? 0} members remaining` },
          timestamp: new Date().toISOString(),
        },
      ],
    });
  } catch {
    // ignore send failure
  }
}

export async function sendTestGoodbyeAlert(client: Client | null, channelId: string) {
  const cfg = getServerToolsConfig();
  const ch = await fetchSendableChannel(client, channelId);
  const guildName = ch.guild?.name || 'Discord Server';
  const count = ch.guild?.memberCount ?? 99;
  const rendered = cfg.goodbye_message
    .replace(/\{user\}/gi, '**@SampleMember**')
    .replace(/\{username\}/gi, 'SampleMember')
    .replace(/\{server\}/gi, guildName)
    .replace(/\{members\}/gi, String(count));
  await ch.send({
    embeds: [
      {
        color: 0x64748b,
        title: '👋 Member Left (Test Preview)',
        description: rendered,
        footer: { text: `${guildName} · Goodbye Alert Preview` },
        timestamp: new Date().toISOString(),
      },
    ],
  });
  return { channelName: ch.name || ch.id };
}

// ---------------------------------------------------------------------------
// 4. INVITE TRACKER (/invites)
// ---------------------------------------------------------------------------
// Map<guildId, Map<inviteCode, { uses: number; inviterId: string; inviterTag: string }>>
const inviteCache = new Map<
  string,
  Map<string, { uses: number; inviterId: string; inviterTag: string }>
>();

export async function cacheGuildInvites(guild: Guild): Promise<void> {
  try {
    const me = guild.members.me || (await guild.members.fetchMe().catch(() => null));
    if (!me || !me.permissions.has(PermissionsBitField.Flags.ManageGuild)) return;
    const invites = await guild.invites.fetch();
    const map = new Map<string, { uses: number; inviterId: string; inviterTag: string }>();
    for (const inv of invites.values()) {
      map.set(inv.code, {
        uses: inv.uses ?? 0,
        inviterId: inv.inviter?.id || '',
        inviterTag: inv.inviter?.username || inv.inviter?.tag || 'Unknown',
      });
    }
    inviteCache.set(guild.id, map);
  } catch {
    // Bot may not have Manage Guild permission in this server
  }
}

export async function warmAllGuildInvites(client: Client): Promise<void> {
  for (const guild of client.guilds.cache.values()) {
    await cacheGuildInvites(guild);
  }
}

export function updateCachedInvite(
  guildId: string,
  code: string,
  uses: number,
  inviterId: string,
  inviterTag: string
): void {
  let map = inviteCache.get(guildId);
  if (!map) {
    map = new Map();
    inviteCache.set(guildId, map);
  }
  map.set(code, { uses, inviterId, inviterTag });
}

export function removeCachedInvite(guildId: string, code: string): void {
  inviteCache.get(guildId)?.delete(code);
}

export async function handleInviteMemberJoin(member: GuildMember): Promise<void> {
  if (member.user.bot) return;
  const cfg = getServerToolsConfig();
  if (!cfg.invites_enabled) return;

  const guild = member.guild;
  const oldMap = inviteCache.get(guild.id);
  const me = guild.members.me || (await guild.members.fetchMe().catch(() => null));
  if (!me || !me.permissions.has(PermissionsBitField.Flags.ManageGuild)) return;

  try {
    const freshInvites = await guild.invites.fetch();
    let usedCode = '';
    let inviterId = '';
    let inviterTag = '';

    const nextMap = new Map<string, { uses: number; inviterId: string; inviterTag: string }>();
    for (const inv of freshInvites.values()) {
      const curUses = inv.uses ?? 0;
      const prev = oldMap?.get(inv.code);
      nextMap.set(inv.code, {
        uses: curUses,
        inviterId: inv.inviter?.id || '',
        inviterTag: inv.inviter?.username || inv.inviter?.tag || 'Unknown',
      });
      if (prev && curUses > prev.uses && inv.inviter?.id) {
        usedCode = inv.code;
        inviterId = inv.inviter.id;
        inviterTag = inv.inviter.username || inv.inviter.tag || inv.inviter.id;
      }
    }
    inviteCache.set(guild.id, nextMap);

    if (!inviterId || inviterId === member.id) return;

    ensureServerToolsTables();
    db.prepare(`
      INSERT INTO invite_member_map (guild_id, member_id, inviter_id, inviter_tag, invite_code, joined_at)
      VALUES (?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(guild_id, member_id) DO UPDATE SET
        inviter_id = excluded.inviter_id,
        inviter_tag = excluded.inviter_tag,
        invite_code = excluded.invite_code,
        joined_at = datetime('now')
    `).run(guild.id, member.id, inviterId, inviterTag, usedCode);

    db.prepare(`
      INSERT INTO invite_stats (guild_id, inviter_id, inviter_tag, joins, leaves, updated_at)
      VALUES (?, ?, ?, 1, 0, datetime('now'))
      ON CONFLICT(guild_id, inviter_id) DO UPDATE SET
        inviter_tag = excluded.inviter_tag,
        joins = joins + 1,
        updated_at = datetime('now')
    `).run(guild.id, inviterId, inviterTag);

    if (cfg.invites_log_channel_id) {
      const stat = getUserInviteStats(guild.id, inviterId);
      const ch = await fetchSendableChannel(member.client, cfg.invites_log_channel_id);
      await ch.send({
        content: `🎟️ <@${member.id}> joined using **${inviterTag}**'s invite (\`${usedCode}\`). **${inviterTag}** now has **${stat.net}** active invite(s)!`,
        allowedMentions: { parse: [] },
      });
    }
  } catch {
    // ignore fetch error
  }
}

function recordInviteMemberLeave(guildId: string, memberId: string): void {
  try {
    ensureServerToolsTables();
    const row = db
      .prepare(`SELECT inviter_id FROM invite_member_map WHERE guild_id = ? AND member_id = ?`)
      .get(guildId, memberId) as { inviter_id: string } | undefined;
    if (!row?.inviter_id) return;
    db.prepare(`DELETE FROM invite_member_map WHERE guild_id = ? AND member_id = ?`).run(
      guildId,
      memberId
    );
    db.prepare(`
      UPDATE invite_stats SET leaves = leaves + 1, updated_at = datetime('now')
      WHERE guild_id = ? AND inviter_id = ?
    `).run(guildId, row.inviter_id);
  } catch {
    // ignore
  }
}

export function getUserInviteStats(guildId: string, userId: string): InviteStatItem {
  ensureServerToolsTables();
  const row = db
    .prepare(`SELECT * FROM invite_stats WHERE guild_id = ? AND inviter_id = ?`)
    .get(guildId, userId) as
    | { guild_id: string; inviter_id: string; inviter_tag: string; joins: number; leaves: number }
    | undefined;
  const joins = Number(row?.joins || 0);
  const leaves = Number(row?.leaves || 0);
  return {
    guild_id: guildId,
    inviter_id: userId,
    inviter_tag: row?.inviter_tag || userId,
    joins,
    leaves,
    net: Math.max(0, joins - leaves),
  };
}

export function getInviteLeaderboard(guildId?: string, limit = 15): InviteStatItem[] {
  ensureServerToolsTables();
  const rows = (
    guildId
      ? db
          .prepare(
            `SELECT guild_id, inviter_id, inviter_tag, joins, leaves FROM invite_stats WHERE guild_id = ? ORDER BY (joins - leaves) DESC, joins DESC LIMIT ?`
          )
          .all(guildId, limit)
      : db
          .prepare(
            `SELECT guild_id, inviter_id, inviter_tag, joins, leaves FROM invite_stats ORDER BY (joins - leaves) DESC, joins DESC LIMIT ?`
          )
          .all(limit)
  ) as Array<{
    guild_id: string;
    inviter_id: string;
    inviter_tag: string;
    joins: number;
    leaves: number;
  }>;
  return rows.map((r) => ({
    ...r,
    net: Math.max(0, r.joins - r.leaves),
  }));
}

// ---------------------------------------------------------------------------
// 5. AUTO-REACT CHANNEL (/autoreact)
// ---------------------------------------------------------------------------
export function setAutoReactChannel(channelId: string, emojis: string[]): ServerToolsConfig {
  const cleanId = channelId.replace(/[<#>]/g, '').trim();
  const cfg = getServerToolsConfig();
  const filtered = cfg.autoreact_rules.filter((r) => r.channel_id !== cleanId);
  if (emojis.length > 0) {
    filtered.push({ channel_id: cleanId, emojis: emojis.slice(0, 6) });
  }
  return updateServerToolsConfig({ autoreact_rules: filtered });
}

export function removeAutoReactChannel(channelId: string): ServerToolsConfig {
  return setAutoReactChannel(channelId, []);
}

export async function handleAutoReactMessage(message: Message): Promise<void> {
  if (!message.guildId || message.author.bot) return;
  const cfg = getServerToolsConfig();
  const rule = cfg.autoreact_rules.find((r) => r.channel_id === message.channelId);
  if (!rule || rule.emojis.length === 0) return;

  for (const emoji of rule.emojis) {
    await message.react(emoji).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// 6. CUSTOM EMBED BUILDER (/embed)
// ---------------------------------------------------------------------------
export function buildEmbedModal(targetChannelId: string): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(`sacred_embed_modal:${targetChannelId}`)
    .setTitle('Custom Embed Builder');

  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId('embed_title')
        .setLabel('Title')
        .setPlaceholder('e.g. Server Update / Important Notice')
        .setStyle(TextInputStyle.Short)
        .setMaxLength(200)
        .setRequired(true)
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId('embed_desc')
        .setLabel('Description (supports **bold**, *italic*)')
        .setPlaceholder('Write your formatted announcement or message...')
        .setStyle(TextInputStyle.Paragraph)
        .setMaxLength(3500)
        .setRequired(true)
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId('embed_color')
        .setLabel('Color (hex #5865F2 or blue, green, red, gold)')
        .setPlaceholder('#5865F2')
        .setStyle(TextInputStyle.Short)
        .setMaxLength(20)
        .setRequired(false)
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId('embed_footer')
        .setLabel('Footer Text (optional)')
        .setPlaceholder('e.g. Posted by Server Staff')
        .setStyle(TextInputStyle.Short)
        .setMaxLength(200)
        .setRequired(false)
    ),
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId('embed_image')
        .setLabel('Banner Image URL (optional, https://...)')
        .setPlaceholder('https://example.com/banner.png')
        .setStyle(TextInputStyle.Short)
        .setMaxLength(500)
        .setRequired(false)
    )
  );
  return modal;
}

export async function sendCustomEmbed(
  client: Client | null,
  params: {
    channelId: string;
    title: string;
    description: string;
    color?: string;
    footer?: string;
    imageUrl?: string;
  }
): Promise<{ channelName: string; messageId: string }> {
  const ch = await fetchSendableChannel(client, params.channelId);
  const title = params.title.trim().slice(0, 256);
  const description = params.description.trim().slice(0, 4000);
  if (!title && !description) {
    throw new Error('Please provide a title or description for the embed.');
  }

  const embed: Record<string, unknown> = {
    color: parseEmbedColor(params.color),
    title: title || undefined,
    description: description || undefined,
    timestamp: new Date().toISOString(),
  };

  if (params.footer?.trim()) {
    embed.footer = { text: params.footer.trim().slice(0, 200) };
  }
  const img = (params.imageUrl || '').trim();
  if (img && /^https?:\/\/.+/i.test(img)) {
    embed.image = { url: img };
  }

  const sent = await ch.send({ embeds: [embed] });
  logActivity('info', 'bot', `Custom embed sent to #${ch.name || ch.id}: ${title || 'Untitled'}`);
  return { channelName: ch.name || ch.id, messageId: sent.id };
}

export async function handleServerToolsModalInteraction(
  interaction: ModalSubmitInteraction
): Promise<boolean> {
  if (!interaction.customId.startsWith('sacred_embed_modal:')) return false;

  const targetChannelId =
    interaction.customId.split(':')[1] || interaction.channelId || '';
  await interaction.deferReply({ ephemeral: true });

  try {
    const res = await sendCustomEmbed(interaction.client, {
      channelId: targetChannelId,
      title: interaction.fields.getTextInputValue('embed_title'),
      description: interaction.fields.getTextInputValue('embed_desc'),
      color: interaction.fields.getTextInputValue('embed_color'),
      footer: interaction.fields.getTextInputValue('embed_footer'),
      imageUrl: interaction.fields.getTextInputValue('embed_image'),
    });
    await interaction.editReply(`✅ Custom embed posted to **#${res.channelName}**!`);
  } catch (err) {
    await interaction.editReply(
      `⚠️ ${err instanceof Error ? err.message : 'Failed to send embed.'}`
    );
  }
  return true;
}

// ---------------------------------------------------------------------------
// 7. PRIVATE STAFF NOTES (/modnote)
// ---------------------------------------------------------------------------
export function addModNote(params: {
  guildId: string;
  targetId: string;
  targetTag: string;
  authorId: string;
  authorTag: string;
  note: string;
}): ModNoteItem {
  ensureServerToolsTables();
  const cleanNote = params.note.trim().slice(0, 1000);
  if (!cleanNote) throw new Error('Note text cannot be empty.');
  const info = db
    .prepare(`
      INSERT INTO member_mod_notes (guild_id, target_id, target_tag, author_id, author_tag, note)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(
      params.guildId || '',
      params.targetId.trim(),
      params.targetTag.trim() || params.targetId.trim(),
      params.authorId || '',
      params.authorTag || 'Admin',
      cleanNote
    );
  const created = db
    .prepare(`SELECT * FROM member_mod_notes WHERE id = ?`)
    .get(Number(info.lastInsertRowid)) as ModNoteItem;
  logActivity('info', 'bot', `Mod note added for ${created.target_tag} by ${created.author_tag}`);
  return created;
}

export function listModNotes(guildId?: string, targetId?: string, limit = 50): ModNoteItem[] {
  ensureServerToolsTables();
  if (guildId && targetId) {
    return db
      .prepare(
        `SELECT * FROM member_mod_notes WHERE guild_id = ? AND target_id = ? ORDER BY id DESC LIMIT ?`
      )
      .all(guildId, targetId, limit) as ModNoteItem[];
  }
  if (targetId) {
    return db
      .prepare(`SELECT * FROM member_mod_notes WHERE target_id = ? ORDER BY id DESC LIMIT ?`)
      .all(targetId, limit) as ModNoteItem[];
  }
  return db
    .prepare(`SELECT * FROM member_mod_notes ORDER BY id DESC LIMIT ?`)
    .all(limit) as ModNoteItem[];
}

export function deleteModNote(id: number): boolean {
  ensureServerToolsTables();
  const res = db.prepare(`DELETE FROM member_mod_notes WHERE id = ?`).run(id);
  return res.changes > 0;
}
