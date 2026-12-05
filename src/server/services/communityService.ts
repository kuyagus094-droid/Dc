import crypto from 'crypto';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionsBitField,
  type ButtonInteraction,
  type Client,
  type Guild,
  type GuildMember,
  type Message,
  type TextBasedChannel,
} from 'discord.js';
import { db } from '../config/database.ts';
import { logActivity } from './logService.ts';
import { redactSecrets } from './credentialService.ts';

// ============================================================
// Shared Helpers
// ============================================================

export function xpRequiredForLevel(level: number): number {
  if (level <= 0) return 0;
  return Math.floor(100 * level * level * 0.5 + 100 * level);
}

export function levelFromXp(xp: number): number {
  let lvl = 0;
  while (xp >= xpRequiredForLevel(lvl + 1) && lvl < 200) {
    lvl += 1;
  }
  return lvl;
}

function makeProgressBar(current: number, total: number, length = 14): string {
  const ratio = total > 0 ? Math.max(0, Math.min(1, current / total)) : 0;
  const filled = Math.round(ratio * length);
  return `${'█'.repeat(filled)}${'░'.repeat(Math.max(0, length - filled))}`;
}

function isUserAdminOrStaff(member: GuildMember | null, guild: Guild | null, userId: string, adminIdsRaw = ''): boolean {
  const ids = adminIdsRaw
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (ids.includes(userId)) return true;
  if (guild && guild.ownerId === userId) return true;
  if (
    member?.permissions?.has(PermissionsBitField.Flags.Administrator) ||
    member?.permissions?.has(PermissionsBitField.Flags.ManageGuild)
  ) {
    return true;
  }
  return false;
}

function findWritableTextChannel(
  client: Client,
  channelId: string
): { guild: Guild; channel: TextBasedChannel & { id: string; name?: string; send: (p: unknown) => Promise<Message> } } | null {
  for (const guild of client.guilds.cache.values()) {
    const ch = guild.channels.cache.get(channelId);
    if (
      ch &&
      ch.isTextBased() &&
      ch.type !== ChannelType.GuildVoice &&
      ch.type !== ChannelType.GuildStageVoice
    ) {
      return {
        guild,
        channel: ch as TextBasedChannel & { id: string; name?: string; send: (p: unknown) => Promise<Message> },
      };
    }
  }
  return null;
}

export function listConnectedGuildMetadata(client: Client | null) {
  if (!client || !client.isReady()) return [];
  return Array.from(client.guilds.cache.values()).map((guild) => {
    const channels = Array.from(guild.channels.cache.values())
      .filter((ch) => ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement)
      .sort((a, b) => ('rawPosition' in a ? a.rawPosition : 0) - ('rawPosition' in b ? b.rawPosition : 0))
      .map((ch) => ({ id: ch.id, name: ch.name }));

    const categories = Array.from(guild.channels.cache.values())
      .filter((ch) => ch.type === ChannelType.GuildCategory)
      .sort((a, b) => a.rawPosition - b.rawPosition)
      .map((ch) => ({ id: ch.id, name: ch.name }));

    const botPos = guild.members.me?.roles.highest.position ?? 0;
    const roles = Array.from(guild.roles.cache.values())
      .filter((r) => !r.managed && r.id !== guild.id)
      .sort((a, b) => b.position - a.position)
      .map((r) => ({
        id: r.id,
        name: r.name,
        color: r.hexColor,
        assignable: botPos > 0 ? r.position < botPos : true,
      }));

    return {
      guildId: guild.id,
      guildName: guild.name,
      channels,
      categories,
      roles,
    };
  });
}

function isValidDiscordButtonEmoji(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  if (/^<a?:[a-zA-Z0-9_]{1,32}:\d{17,20}>$/.test(s)) return true;
  if (/^\d{17,20}$/.test(s)) return true;
  return /\p{Extended_Pictographic}/u.test(s) && !/[a-zA-Z0-9]/.test(s.replace(/[#*0-9]\uFE0F?\u20E3/g, ''));
}

function resolveGuildRole(guild: Guild, rawInput: string) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;

  const mentionMatch = trimmed.match(/^<@&(\d{15,22})>$/);
  const numericId = mentionMatch ? mentionMatch[1] : /^\d{15,22}$/.test(trimmed) ? trimmed : '';
  if (numericId) {
    const byId = guild.roles.cache.get(numericId);
    if (byId && !byId.managed && byId.id !== guild.id) return byId;
  }

  const cleanName = trimmed.replace(/^@+/, '').toLowerCase();
  if (!cleanName) return null;
  const byName = Array.from(guild.roles.cache.values()).find(
    (r) => !r.managed && r.id !== guild.id && r.name.toLowerCase() === cleanName
  );
  return byName || null;
}

// ============================================================
// 1. Leveling, XP & Role Rewards
// ============================================================

export function getLevelConfig() {
  db.prepare(`INSERT OR IGNORE INTO level_config (id) VALUES (1)`).run();
  const row = db.prepare(`SELECT * FROM level_config WHERE id = 1`).get() as {
    enabled: number;
    xp_min: number;
    xp_max: number;
    cooldown_sec: number;
    announce_levelup: number;
    announce_channel_id: string;
    levelup_message: string;
  };
  return {
    enabled: Boolean(row.enabled),
    xp_min: Number(row.xp_min) || 15,
    xp_max: Number(row.xp_max) || 25,
    cooldown_sec: Number(row.cooldown_sec) || 45,
    announce_levelup: Boolean(row.announce_levelup),
    announce_channel_id: row.announce_channel_id || '',
    levelup_message:
      row.levelup_message || 'Congratulations {user}! You reached **Level {level}**!',
  };
}

export function updateLevelConfig(updates: Partial<{
  enabled: boolean;
  xp_min: number;
  xp_max: number;
  cooldown_sec: number;
  announce_levelup: boolean;
  announce_channel_id: string;
  levelup_message: string;
}>) {
  const cur = getLevelConfig();
  const enabled = typeof updates.enabled === 'boolean' ? updates.enabled : cur.enabled;
  const xpMin = Math.min(Math.max(Math.round(Number(updates.xp_min ?? cur.xp_min)), 1), 200);
  const xpMax = Math.min(Math.max(Math.round(Number(updates.xp_max ?? cur.xp_max)), xpMin), 500);
  const cooldown = Math.min(Math.max(Math.round(Number(updates.cooldown_sec ?? cur.cooldown_sec)), 5), 600);
  const announce = typeof updates.announce_levelup === 'boolean' ? updates.announce_levelup : cur.announce_levelup;
  const channelId =
    typeof updates.announce_channel_id === 'string'
      ? updates.announce_channel_id.trim().replace(/[^\d]/g, '').slice(0, 32)
      : cur.announce_channel_id;
  const msg =
    typeof updates.levelup_message === 'string' && updates.levelup_message.trim()
      ? updates.levelup_message.trim().slice(0, 500)
      : cur.levelup_message;

  db.prepare(`
    UPDATE level_config
    SET enabled = ?, xp_min = ?, xp_max = ?, cooldown_sec = ?,
        announce_levelup = ?, announce_channel_id = ?, levelup_message = ?,
        updated_at = datetime('now')
    WHERE id = 1
  `).run(enabled ? 1 : 0, xpMin, xpMax, cooldown, announce ? 1 : 0, channelId, msg);

  return getLevelConfig();
}

export function listRoleRewards() {
  return db
    .prepare(`SELECT id, guild_id, level, role_id, role_name FROM level_role_rewards ORDER BY level ASC, id ASC`)
    .all() as Array<{ id: number; guild_id: string; level: number; role_id: string; role_name: string }>;
}

export function addRoleReward(
  params: { guild_id?: string; level: number; role_id: string; role_name?: string },
  client?: Client | null
) {
  const level = Math.min(Math.max(Math.round(Number(params.level) || 1), 1), 200);
  const rawRole = String(params.role_id || '').trim();
  let roleId = rawRole.replace(/[^\d]/g, '');
  let guildId = String(params.guild_id || '').trim().replace(/[^\d]/g, '');
  let roleName = String(params.role_name || '').trim().slice(0, 80);

  if (client && client.isReady()) {
    const guildsToSearch = guildId
      ? [client.guilds.cache.get(guildId)].filter((g): g is Guild => Boolean(g))
      : Array.from(client.guilds.cache.values());
    for (const g of guildsToSearch) {
      const found = resolveGuildRole(g, rawRole);
      if (found) {
        roleId = found.id;
        guildId = guildId || g.id;
        roleName = roleName || found.name;
        break;
      }
    }
  }

  if (!roleId) {
    throw new Error('Select a valid Discord role or enter its Role ID / exact role name.');
  }

  const dup = db
    .prepare(`SELECT id FROM level_role_rewards WHERE guild_id = ? AND level = ? AND role_id = ?`)
    .get(guildId, level, roleId);
  if (dup) {
    throw new Error(`Role reward for Level ${level} is already configured.`);
  }

  db.prepare(`
    INSERT INTO level_role_rewards (guild_id, level, role_id, role_name)
    VALUES (?, ?, ?, ?)
  `).run(guildId, level, roleId, roleName);
  return listRoleRewards();
}

export function deleteRoleReward(id: number) {
  db.prepare(`DELETE FROM level_role_rewards WHERE id = ?`).run(id);
  return listRoleRewards();
}

export function getLeaderboard(guildId?: string, limit = 25) {
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const rows = guildId
    ? (db
        .prepare(`SELECT * FROM user_levels WHERE guild_id = ? ORDER BY xp DESC LIMIT ?`)
        .all(guildId, safeLimit) as Array<Record<string, unknown>>)
    : (db
        .prepare(`SELECT * FROM user_levels ORDER BY xp DESC LIMIT ?`)
        .all(safeLimit) as Array<Record<string, unknown>>);

  return rows.map((r, idx) => {
    const xp = Number(r.xp) || 0;
    const level = Number(r.level) || 0;
    return {
      guild_id: String(r.guild_id),
      user_id: String(r.user_id),
      user_tag: String(r.user_tag || ''),
      guild_name: String(r.guild_name || ''),
      avatar_url: String(r.avatar_url || ''),
      xp,
      level,
      messages_count: Number(r.messages_count) || 0,
      current_level_xp: xpRequiredForLevel(level),
      next_level_xp: xpRequiredForLevel(level + 1),
      rank: idx + 1,
    };
  });
}

export function getUserRank(guildId: string, userId: string) {
  const row = db
    .prepare(`SELECT * FROM user_levels WHERE guild_id = ? AND user_id = ?`)
    .get(guildId, userId) as Record<string, unknown> | undefined;
  if (!row) return null;

  const xp = Number(row.xp) || 0;
  const level = Number(row.level) || 0;
  const higher = db
    .prepare(`SELECT COUNT(*) AS cnt FROM user_levels WHERE guild_id = ? AND xp > ?`)
    .get(guildId, xp) as { cnt: number };

  const curLvlXp = xpRequiredForLevel(level);
  const nextLvlXp = xpRequiredForLevel(level + 1);
  return {
    guild_id: guildId,
    user_id: userId,
    user_tag: String(row.user_tag || ''),
    guild_name: String(row.guild_name || ''),
    avatar_url: String(row.avatar_url || ''),
    xp,
    level,
    messages_count: Number(row.messages_count) || 0,
    current_level_xp: curLvlXp,
    next_level_xp: nextLvlXp,
    rank: Number(higher?.cnt || 0) + 1,
    progressBar: makeProgressBar(xp - curLvlXp, nextLvlXp - curLvlXp),
  };
}

export function resetLeaderboard(guildId?: string) {
  if (guildId) {
    db.prepare(`DELETE FROM user_levels WHERE guild_id = ?`).run(guildId);
  } else {
    db.prepare(`DELETE FROM user_levels`).run();
  }
}

export async function awardMessageXp(message: Message): Promise<void> {
  if (!message.guild || message.author.bot) return;
  const cfg = getLevelConfig();
  if (!cfg.enabled) return;

  const now = Date.now();
  const existing = db
    .prepare(`SELECT xp, level, messages_count, last_xp_at FROM user_levels WHERE guild_id = ? AND user_id = ?`)
    .get(message.guild.id, message.author.id) as
    | { xp: number; level: number; messages_count: number; last_xp_at: number }
    | undefined;

  const avatar = message.author.displayAvatarURL({ size: 128 });
  const prevMsgCount = existing?.messages_count ?? 0;

  if (existing && now - Number(existing.last_xp_at || 0) < cfg.cooldown_sec * 1000) {
    db.prepare(`
      UPDATE user_levels
      SET messages_count = ?, user_tag = ?, guild_name = ?, avatar_url = ?, updated_at = datetime('now')
      WHERE guild_id = ? AND user_id = ?
    `).run(prevMsgCount + 1, message.author.tag, message.guild.name, avatar, message.guild.id, message.author.id);
    return;
  }

  const gain = cfg.xp_min + Math.floor(Math.random() * Math.max(1, cfg.xp_max - cfg.xp_min + 1));
  const nextXp = (existing?.xp ?? 0) + gain;
  const prevLevel = existing?.level ?? 0;
  const nextLevel = levelFromXp(nextXp);

  db.prepare(`
    INSERT INTO user_levels (guild_id, user_id, user_tag, guild_name, avatar_url, xp, level, messages_count, last_xp_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(guild_id, user_id) DO UPDATE SET
      user_tag = excluded.user_tag,
      guild_name = excluded.guild_name,
      avatar_url = excluded.avatar_url,
      xp = excluded.xp,
      level = excluded.level,
      messages_count = excluded.messages_count,
      last_xp_at = excluded.last_xp_at,
      updated_at = datetime('now')
  `).run(message.guild.id, message.author.id, message.author.tag, message.guild.name, avatar, nextXp, nextLevel, prevMsgCount + 1, now);

  if (nextLevel > prevLevel) {
    // Grant matching role rewards
    const rewards = db
      .prepare(`SELECT role_id, role_name FROM level_role_rewards WHERE (guild_id = '' OR guild_id = ?) AND level <= ?`)
      .all(message.guild.id, nextLevel) as Array<{ role_id: string; role_name: string }>;

    const awardedRoles: string[] = [];
    if (rewards.length > 0 && message.member) {
      for (const rw of rewards) {
        if (!message.member.roles.cache.has(rw.role_id)) {
          const added = await message.member.roles
            .add(rw.role_id, `Sacred Level Reward (Level ${nextLevel})`)
            .then(() => true)
            .catch(() => false);
          if (added) {
            awardedRoles.push(rw.role_name ? `@${rw.role_name}` : `<@&${rw.role_id}>`);
          }
        }
      }
    }

    if (cfg.announce_levelup) {
      const text = cfg.levelup_message
        .replace(/\{user\}/gi, `<@${message.author.id}>`)
        .replace(/\{level\}/gi, String(nextLevel))
        .replace(/\{xp\}/gi, String(nextXp))
        .replace(/\{server\}/gi, message.guild.name);

      const embed = {
        color: 0x5865f2,
        author: { name: `${message.author.username} leveled up!`, icon_url: avatar },
        description:
          awardedRoles.length > 0
            ? `${text}\n\n**Unlocked Role${awardedRoles.length > 1 ? 's' : ''}:** ${awardedRoles.join(', ')}`
            : text,
        footer: { text: `Total XP: ${nextXp.toLocaleString()} · Next level: ${xpRequiredForLevel(nextLevel + 1).toLocaleString()} XP` },
      };

      const targetChannel =
        (cfg.announce_channel_id
          ? message.guild.channels.cache.get(cfg.announce_channel_id)
          : null) || message.channel;

      if (targetChannel && targetChannel.isTextBased() && 'send' in targetChannel) {
        await (targetChannel as TextBasedChannel & { send: (p: unknown) => Promise<unknown> })
          .send({ embeds: [embed] })
          .catch(() => {});
      }
    }
  }
}

// ============================================================
// 2. Giveaways & Drops
// ============================================================

function formatGiveawayRow(row: Record<string, unknown>) {
  const id = String(row.id);
  const countRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM giveaway_entries WHERE giveaway_id = ?`)
    .get(id) as { cnt: number };
  let winners: Array<{ user_id: string; user_tag: string }> = [];
  try {
    winners = JSON.parse(String(row.winners_json || '[]'));
  } catch {
    winners = [];
  }
  return {
    id,
    guild_id: String(row.guild_id || ''),
    guild_name: String(row.guild_name || ''),
    channel_id: String(row.channel_id || ''),
    message_id: String(row.message_id || ''),
    prize: String(row.prize || ''),
    description: String(row.description || ''),
    winner_count: Number(row.winner_count) || 1,
    host_tag: String(row.host_tag || 'Admin'),
    ends_at: String(row.ends_at || ''),
    status: (row.status === 'ended' ? 'ended' : 'active') as 'active' | 'ended',
    winners,
    entry_count: Number(countRow?.cnt || 0),
    created_at: String(row.created_at || ''),
  };
}

export function listGiveaways() {
  const rows = db.prepare(`SELECT * FROM giveaways ORDER BY created_at DESC LIMIT 50`).all() as Array<
    Record<string, unknown>
  >;
  return rows.map(formatGiveawayRow);
}

function buildGiveawayMessagePayload(gw: ReturnType<typeof formatGiveawayRow>) {
  const endsUnix = Math.floor(new Date(gw.ends_at).getTime() / 1000);
  const isEnded = gw.status === 'ended';

  const winnersText =
    gw.winners.length > 0
      ? gw.winners.map((w) => `<@${w.user_id}>`).join(', ')
      : 'No valid entries';

  const embed = {
    color: isEnded ? 0x22c55e : 0x5865f2,
    title: isEnded ? `🎉 Giveaway Ended — ${gw.prize}` : `🎁 GIVEAWAY — ${gw.prize}`,
    description: [
      gw.description ? `${gw.description}\n` : '',
      isEnded
        ? `**Winner${gw.winner_count > 1 ? 's' : ''}:** ${winnersText}`
        : `Click **Join Giveaway** below to enter!`,
    ]
      .filter(Boolean)
      .join('\n'),
    fields: [
      { name: 'Hosted By', value: gw.host_tag, inline: true },
      { name: 'Winners', value: String(gw.winner_count), inline: true },
      { name: 'Entries', value: String(gw.entry_count), inline: true },
      {
        name: isEnded ? 'Ended' : 'Ends',
        value: `<t:${endsUnix}:R> (<t:${endsUnix}:f>)`,
        inline: false,
      },
    ],
    footer: { text: `Giveaway ID: ${gw.id.slice(0, 8)}` },
    timestamp: new Date(gw.ends_at).toISOString(),
  };

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`sacred_gw_join:${gw.id}`)
      .setLabel(isEnded ? `Ended (${gw.entry_count} entries)` : `Join Giveaway (${gw.entry_count})`)
      .setEmoji('🎉')
      .setStyle(isEnded ? ButtonStyle.Secondary : ButtonStyle.Primary)
      .setDisabled(isEnded)
  );

  return { embeds: [embed], components: [row] };
}

export async function createGiveaway(
  client: Client | null,
  params: {
    channel_id: string;
    prize: string;
    description?: string;
    duration_minutes: number;
    winner_count?: number;
    host_tag?: string;
  }
) {
  if (!client || !client.isReady()) {
    throw new Error('Connect your Discord bot first before creating a giveaway.');
  }
  const prize = String(params.prize || '').trim().slice(0, 140);
  if (!prize) throw new Error('Giveaway prize is required.');
  const mins = Math.min(Math.max(Number(params.duration_minutes) || 60, 1), 43200);
  const winnerCount = Math.min(Math.max(Math.round(Number(params.winner_count) || 1), 1), 20);

  const target = findWritableTextChannel(client, String(params.channel_id || '').trim());
  if (!target) {
    throw new Error('Selected Discord channel not found or bot cannot send messages there.');
  }

  const id = crypto.randomUUID();
  const endsAt = new Date(Date.now() + mins * 60 * 1000).toISOString();
  const hostTag = String(params.host_tag || 'Admin').trim().slice(0, 64);
  const desc = String(params.description || '').trim().slice(0, 400);

  db.prepare(`
    INSERT INTO giveaways (id, guild_id, guild_name, channel_id, message_id, prize, description, winner_count, host_tag, ends_at, status)
    VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, 'active')
  `).run(id, target.guild.id, target.guild.name, target.channel.id, prize, desc, winnerCount, hostTag, endsAt);

  const gw = formatGiveawayRow(db.prepare(`SELECT * FROM giveaways WHERE id = ?`).get(id) as Record<string, unknown>);
  const sent = await target.channel.send(buildGiveawayMessagePayload(gw));

  db.prepare(`UPDATE giveaways SET message_id = ? WHERE id = ?`).run(sent.id, id);
  logActivity('success', 'bot', `Started giveaway "${prize}" in #${target.channel.name || target.channel.id} (${mins}m)`);

  return formatGiveawayRow(db.prepare(`SELECT * FROM giveaways WHERE id = ?`).get(id) as Record<string, unknown>);
}

function pickRandomWinners(
  entries: Array<{ user_id: string; user_tag: string }>,
  count: number
): Array<{ user_id: string; user_tag: string }> {
  const pool = [...entries];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

export async function endGiveaway(client: Client | null, id: string, isReroll = false) {
  const row = db.prepare(`SELECT * FROM giveaways WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!row) throw new Error('Giveaway not found.');

  const entries = db
    .prepare(`SELECT user_id, user_tag FROM giveaway_entries WHERE giveaway_id = ?`)
    .all(id) as Array<{ user_id: string; user_tag: string }>;

  const winnerCount = Number(row.winner_count) || 1;
  const winners = pickRandomWinners(entries, winnerCount);

  db.prepare(`UPDATE giveaways SET status = 'ended', winners_json = ? WHERE id = ?`).run(
    JSON.stringify(winners),
    id
  );

  const updated = formatGiveawayRow(
    db.prepare(`SELECT * FROM giveaways WHERE id = ?`).get(id) as Record<string, unknown>
  );

  if (client && client.isReady() && updated.channel_id) {
    const target = findWritableTextChannel(client, updated.channel_id);
    if (target) {
      if (updated.message_id && 'messages' in target.channel) {
        const msg = await target.channel.messages.fetch(updated.message_id).catch(() => null);
        if (msg) {
          await msg.edit(buildGiveawayMessagePayload(updated) as never).catch(() => {});
        }
      }
      const announcement =
        winners.length > 0
          ? isReroll
            ? `🔄 **Giveaway Rerolled!** New winner${winners.length > 1 ? 's' : ''} for **${updated.prize}**: ${winners.map((w) => `<@${w.user_id}>`).join(', ')}!`
            : `🎉 Congratulations ${winners.map((w) => `<@${w.user_id}>`).join(', ')}! You won **${updated.prize}**!`
          : `Giveaway for **${updated.prize}** ended with no entries.`;
      await target.channel.send(announcement).catch(() => {});
    }
  }

  logActivity(
    'info',
    'bot',
    `${isReroll ? 'Rerolled' : 'Ended'} giveaway "${updated.prize}" (${winners.length} winner(s))`
  );
  return updated;
}

export function deleteGiveaway(id: string) {
  db.prepare(`DELETE FROM giveaways WHERE id = ?`).run(id);
}

let giveawayTimer: NodeJS.Timeout | null = null;
export function startGiveawayScheduler(getClient: () => Client | null) {
  if (giveawayTimer) return;
  giveawayTimer = setInterval(async () => {
    try {
      const nowIso = new Date().toISOString();
      const due = db
        .prepare(`SELECT id FROM giveaways WHERE status = 'active' AND ends_at <= ?`)
        .all(nowIso) as Array<{ id: string }>;
      for (const item of due) {
        await endGiveaway(getClient(), item.id, false).catch(() => {});
      }
    } catch {
      // ignore transient tick errors
    }
  }, 15000);
}

// ============================================================
// 3. Button Roles (Self-Assignable Role Panels)
// ============================================================

export interface RolePanelButtonInput {
  role_id: string;
  label: string;
  emoji?: string;
  style?: 'primary' | 'secondary' | 'success' | 'danger';
}

function mapButtonStyle(style?: string): ButtonStyle {
  if (style === 'success') return ButtonStyle.Success;
  if (style === 'danger') return ButtonStyle.Danger;
  if (style === 'secondary') return ButtonStyle.Secondary;
  return ButtonStyle.Primary;
}

export function listRolePanels() {
  const rows = db.prepare(`SELECT * FROM role_panels ORDER BY created_at DESC LIMIT 50`).all() as Array<
    Record<string, unknown>
  >;
  return rows.map((r) => {
    let roles: RolePanelButtonInput[] = [];
    try {
      roles = JSON.parse(String(r.roles_json || '[]'));
    } catch {
      roles = [];
    }
    return {
      id: String(r.id),
      guild_id: String(r.guild_id || ''),
      guild_name: String(r.guild_name || ''),
      channel_id: String(r.channel_id || ''),
      message_id: String(r.message_id || ''),
      title: String(r.title || ''),
      description: String(r.description || ''),
      roles,
      created_at: String(r.created_at || ''),
    };
  });
}

export function buildRolePanelPayload(title: string, description: string, roles: RolePanelButtonInput[]) {
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let i = 0; i < roles.length && rows.length < 5; i += 5) {
    const slice = roles.slice(i, i + 5);
    const row = new ActionRowBuilder<ButtonBuilder>();
    for (const item of slice) {
      const btn = new ButtonBuilder()
        .setCustomId(`sacred_role:${item.role_id}`)
        .setLabel(item.label.slice(0, 80))
        .setStyle(mapButtonStyle(item.style));
      if (item.emoji && isValidDiscordButtonEmoji(item.emoji)) {
        try {
          btn.setEmoji(item.emoji.trim());
        } catch {
          // ignore invalid emoji
        }
      }
      row.addComponents(btn);
    }
    rows.push(row);
  }

  return {
    embeds: [
      {
        color: 0x5865f2,
        title: title.slice(0, 200),
        description:
          description.trim() ||
          'Click any button below to add or remove a role for yourself.',
        footer: { text: 'Click a button again anytime to remove the role' },
      },
    ],
    components: rows,
  };
}

export async function createAndPostRolePanel(
  client: Client | null,
  params: {
    channel_id: string;
    title: string;
    description?: string;
    roles: RolePanelButtonInput[];
  }
) {
  if (!client || !client.isReady()) {
    throw new Error('Connect your Discord bot first before posting a role panel.');
  }
  const title = String(params.title || '').trim().slice(0, 200);
  if (!title) throw new Error('Panel title is required.');

  const target = findWritableTextChannel(client, String(params.channel_id || '').trim());
  if (!target) {
    throw new Error('Selected Discord channel not found or bot cannot send messages there.');
  }

  // Ensure guild roles are freshly cached
  await target.guild.roles.fetch().catch(() => {});

  const rawRoles = Array.isArray(params.roles) ? params.roles : [];
  const seenRoleIds = new Set<string>();
  const cleanRoles: Array<{
    role_id: string;
    label: string;
    emoji: string;
    style: 'primary' | 'secondary' | 'success' | 'danger';
  }> = [];

  for (const r of rawRoles) {
    const rawIdOrName = String(r?.role_id || '').trim();
    const rawLabel = String(r?.label || '').trim();
    if (!rawIdOrName && !rawLabel) continue;

    // Resolve by ID, <@&id> mention, or role name (falling back to label if role_id empty)
    const resolved =
      resolveGuildRole(target.guild, rawIdOrName) ||
      (!rawIdOrName && rawLabel ? resolveGuildRole(target.guild, rawLabel) : null);

    const numericFallback = rawIdOrName.replace(/[^\d]/g, '');
    const roleId = resolved?.id || (/^\d{15,22}$/.test(numericFallback) ? numericFallback : '');

    if (!roleId) {
      throw new Error(
        `Could not find Discord role "${rawIdOrName || rawLabel}" in ${target.guild.name}. Pick a role from the dropdown or enter its exact Role ID.`
      );
    }

    if (seenRoleIds.has(roleId)) continue;
    seenRoleIds.add(roleId);

    const finalLabel = (rawLabel || resolved?.name || `Role ${cleanRoles.length + 1}`).slice(0, 80);
    const rawEmoji = typeof r?.emoji === 'string' ? r.emoji.trim().slice(0, 64) : '';
    const finalEmoji = isValidDiscordButtonEmoji(rawEmoji) ? rawEmoji : '';
    const style = (['primary', 'secondary', 'success', 'danger'].includes(String(r?.style))
      ? r.style
      : 'primary') as 'primary' | 'secondary' | 'success' | 'danger';

    cleanRoles.push({ role_id: roleId, label: finalLabel, emoji: finalEmoji, style });
    if (cleanRoles.length >= 20) break;
  }

  if (cleanRoles.length === 0) {
    throw new Error('Select at least one Discord role before posting the panel.');
  }

  const desc = String(params.description || '').trim().slice(0, 1000);
  const sent = await target.channel.send(buildRolePanelPayload(title, desc, cleanRoles));
  const id = crypto.randomUUID();

  db.prepare(`
    INSERT INTO role_panels (id, guild_id, guild_name, channel_id, message_id, title, description, roles_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, target.guild.id, target.guild.name, target.channel.id, sent.id, title, desc, JSON.stringify(cleanRoles));

  logActivity('success', 'bot', `Posted button role panel "${title}" to #${target.channel.name || target.channel.id}`);
  return listRolePanels();
}

export async function repostRolePanel(client: Client | null, id: string, channelIdOverride?: string) {
  if (!client || !client.isReady()) {
    throw new Error('Connect your Discord bot first before reposting a role panel.');
  }
  const panel = listRolePanels().find((p) => p.id === id);
  if (!panel) throw new Error('Role panel not found.');

  const targetChannelId = (channelIdOverride || panel.channel_id || '').trim();
  const target = findWritableTextChannel(client, targetChannelId);
  if (!target) {
    throw new Error('Target Discord channel not found or bot cannot send messages there.');
  }

  const sent = await target.channel.send(
    buildRolePanelPayload(panel.title, panel.description, panel.roles)
  );
  db.prepare(`UPDATE role_panels SET channel_id = ?, message_id = ? WHERE id = ?`).run(
    target.channel.id,
    sent.id,
    id
  );
  logActivity('success', 'bot', `Reposted button role panel "${panel.title}" to #${target.channel.name || target.channel.id}`);
  return { ok: true, channelName: target.channel.name || target.channel.id };
}

export function deleteRolePanel(id: string) {
  db.prepare(`DELETE FROM role_panels WHERE id = ?`).run(id);
}

// ============================================================
// 4. Support Ticket System
// ============================================================

export function getTicketConfig() {
  db.prepare(`INSERT OR IGNORE INTO ticket_config (id) VALUES (1)`).run();
  const row = db.prepare(`SELECT * FROM ticket_config WHERE id = 1`).get() as {
    enabled: number;
    category_id: string;
    support_role_id: string;
    panel_title: string;
    panel_description: string;
    welcome_message: string;
  };
  return {
    enabled: Boolean(row.enabled),
    category_id: row.category_id || '',
    support_role_id: row.support_role_id || '',
    panel_title: row.panel_title || 'Support Tickets',
    panel_description:
      row.panel_description ||
      'Need help, want to report an issue, or contact staff? Click the button below to open a private support ticket.',
    welcome_message:
      row.welcome_message ||
      'Welcome {user}! A staff member will be with you shortly. Please describe your request below.',
  };
}

export function updateTicketConfig(updates: Partial<{
  enabled: boolean;
  category_id: string;
  support_role_id: string;
  panel_title: string;
  panel_description: string;
  welcome_message: string;
}>) {
  const cur = getTicketConfig();
  const enabled = typeof updates.enabled === 'boolean' ? updates.enabled : cur.enabled;
  const categoryId =
    typeof updates.category_id === 'string'
      ? updates.category_id.trim().replace(/[^\d]/g, '').slice(0, 32)
      : cur.category_id;
  const supportRoleId =
    typeof updates.support_role_id === 'string'
      ? updates.support_role_id.trim().replace(/[^\d]/g, '').slice(0, 32)
      : cur.support_role_id;
  const title =
    typeof updates.panel_title === 'string' && updates.panel_title.trim()
      ? updates.panel_title.trim().slice(0, 150)
      : cur.panel_title;
  const desc =
    typeof updates.panel_description === 'string' && updates.panel_description.trim()
      ? updates.panel_description.trim().slice(0, 1000)
      : cur.panel_description;
  const welcome =
    typeof updates.welcome_message === 'string' && updates.welcome_message.trim()
      ? updates.welcome_message.trim().slice(0, 1000)
      : cur.welcome_message;

  db.prepare(`
    UPDATE ticket_config
    SET enabled = ?, category_id = ?, support_role_id = ?, panel_title = ?, panel_description = ?, welcome_message = ?, updated_at = datetime('now')
    WHERE id = 1
  `).run(enabled ? 1 : 0, categoryId, supportRoleId, title, desc, welcome);

  return getTicketConfig();
}

export function listTickets(limit = 50) {
  return db
    .prepare(`SELECT * FROM tickets ORDER BY created_at DESC LIMIT ?`)
    .all(Math.min(Math.max(limit, 1), 200)) as Array<{
    id: string;
    guild_id: string;
    guild_name: string;
    channel_id: string;
    channel_name: string;
    user_id: string;
    user_tag: string;
    subject: string;
    status: 'open' | 'closed';
    closed_by: string;
    transcript: string;
    created_at: string;
    closed_at: string;
  }>;
}

export function buildTicketPanelPayload() {
  const cfg = getTicketConfig();
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('sacred_ticket_open')
      .setLabel('Open Support Ticket')
      .setEmoji('🎫')
      .setStyle(ButtonStyle.Primary)
  );
  return {
    embeds: [
      {
        color: 0x5865f2,
        title: `🎫 ${cfg.panel_title}`,
        description: cfg.panel_description,
        footer: { text: 'Private channel · Only you and staff can view your ticket' },
      },
    ],
    components: [row],
  };
}

export async function postTicketPanel(client: Client | null, channelId: string) {
  if (!client || !client.isReady()) {
    throw new Error('Connect your Discord bot first before posting a ticket panel.');
  }
  const target = findWritableTextChannel(client, channelId.trim());
  if (!target) {
    throw new Error('Selected Discord channel not found or not writable.');
  }
  await target.channel.send(buildTicketPanelPayload());
  logActivity('success', 'bot', `Posted support ticket panel in #${target.channel.name || target.channel.id}`);
  return { ok: true, channelName: target.channel.name || target.channel.id, guildName: target.guild.name };
}

export async function closeTicketFromDashboard(client: Client | null, id: string) {
  const row = db.prepare(`SELECT * FROM tickets WHERE id = ?`).get(id) as
    | { id: string; guild_id: string; channel_id: string; channel_name: string; status: string }
    | undefined;
  if (!row) throw new Error('Ticket not found.');

  let transcript = '';
  if (client && client.isReady() && row.channel_id) {
    const guild = client.guilds.cache.get(row.guild_id);
    const ch = guild?.channels.cache.get(row.channel_id);
    if (ch && ch.isTextBased()) {
      try {
        const fetched = await ch.messages.fetch({ limit: 100 });
        transcript = Array.from(fetched.values())
          .reverse()
          .map((m) => {
            const ts = new Date(m.createdTimestamp).toISOString().replace('T', ' ').slice(0, 19);
            const att =
              m.attachments.size > 0
                ? ` [attachments: ${m.attachments.map((a) => a.url).join(', ')}]`
                : '';
            return `[${ts}] ${m.author.tag}: ${m.content || (m.embeds.length ? '[embed]' : '')}${att}`;
          })
          .join('\n')
          .slice(0, 50000);
      } catch {
        transcript = '(Transcript unavailable)';
      }
      if ('delete' in ch && typeof ch.delete === 'function') {
        await ch.delete('Closed from Sacred Dashboard').catch(() => {});
      }
    }
  }

  db.prepare(`
    UPDATE tickets
    SET status = 'closed', closed_by = 'Dashboard Owner',
        transcript = CASE WHEN ? != '' THEN ? ELSE transcript END,
        closed_at = datetime('now')
    WHERE id = ?
  `).run(transcript, transcript, id);

  logActivity('info', 'bot', `Ticket #${row.channel_name} closed from dashboard`);
  return listTickets(50);
}

export async function deleteTicketRecord(id: string) {
  db.prepare(`DELETE FROM tickets WHERE id = ?`).run(id);
}

// ============================================================
// 5. Anti-Spam, Anti-Link & Raid Protection
// ============================================================

export function getSecurityShieldConfig() {
  db.prepare(`INSERT OR IGNORE INTO security_shield (id) VALUES (1)`).run();
  const row = db.prepare(`SELECT * FROM security_shield WHERE id = 1`).get() as Record<string, unknown>;
  const raidAction =
    row.raid_action === 'timeout' || row.raid_action === 'kick' ? row.raid_action : 'alert';

  return {
    antispam_enabled: Boolean(row.antispam_enabled),
    spam_max_messages: Number(row.spam_max_messages) || 5,
    spam_window_sec: Number(row.spam_window_sec) || 6,
    spam_mute_minutes: Number(row.spam_mute_minutes) || 2,
    antilink_enabled: Boolean(row.antilink_enabled),
    block_invites: Boolean(row.block_invites),
    block_all_links: Boolean(row.block_all_links),
    allowed_domains: String(row.allowed_domains || ''),
    raid_protection_enabled: Boolean(row.raid_protection_enabled),
    raid_join_threshold: Number(row.raid_join_threshold) || 6,
    raid_window_sec: Number(row.raid_window_sec) || 15,
    raid_action: raidAction as 'alert' | 'timeout' | 'kick',
    raid_mode_active: Boolean(row.raid_mode_active),
    raid_alert_channel_id: String(row.raid_alert_channel_id || ''),
  };
}

export function updateSecurityShieldConfig(updates: Partial<ReturnType<typeof getSecurityShieldConfig>>) {
  const cur = getSecurityShieldConfig();
  const next = {
    antispam_enabled: typeof updates.antispam_enabled === 'boolean' ? updates.antispam_enabled : cur.antispam_enabled,
    spam_max_messages: Math.min(Math.max(Math.round(Number(updates.spam_max_messages ?? cur.spam_max_messages)), 3), 25),
    spam_window_sec: Math.min(Math.max(Math.round(Number(updates.spam_window_sec ?? cur.spam_window_sec)), 2), 60),
    spam_mute_minutes: Math.min(Math.max(Math.round(Number(updates.spam_mute_minutes ?? cur.spam_mute_minutes)), 1), 1440),
    antilink_enabled: typeof updates.antilink_enabled === 'boolean' ? updates.antilink_enabled : cur.antilink_enabled,
    block_invites: typeof updates.block_invites === 'boolean' ? updates.block_invites : cur.block_invites,
    block_all_links: typeof updates.block_all_links === 'boolean' ? updates.block_all_links : cur.block_all_links,
    allowed_domains:
      typeof updates.allowed_domains === 'string'
        ? updates.allowed_domains.trim().slice(0, 600)
        : cur.allowed_domains,
    raid_protection_enabled:
      typeof updates.raid_protection_enabled === 'boolean'
        ? updates.raid_protection_enabled
        : cur.raid_protection_enabled,
    raid_join_threshold: Math.min(Math.max(Math.round(Number(updates.raid_join_threshold ?? cur.raid_join_threshold)), 3), 50),
    raid_window_sec: Math.min(Math.max(Math.round(Number(updates.raid_window_sec ?? cur.raid_window_sec)), 5), 120),
    raid_action:
      updates.raid_action === 'timeout' || updates.raid_action === 'kick' || updates.raid_action === 'alert'
        ? updates.raid_action
        : cur.raid_action,
    raid_mode_active: typeof updates.raid_mode_active === 'boolean' ? updates.raid_mode_active : cur.raid_mode_active,
    raid_alert_channel_id:
      typeof updates.raid_alert_channel_id === 'string'
        ? updates.raid_alert_channel_id.trim().replace(/[^\d]/g, '').slice(0, 32)
        : cur.raid_alert_channel_id,
  };

  db.prepare(`
    UPDATE security_shield SET
      antispam_enabled = ?, spam_max_messages = ?, spam_window_sec = ?, spam_mute_minutes = ?,
      antilink_enabled = ?, block_invites = ?, block_all_links = ?, allowed_domains = ?,
      raid_protection_enabled = ?, raid_join_threshold = ?, raid_window_sec = ?,
      raid_action = ?, raid_mode_active = ?, raid_alert_channel_id = ?,
      updated_at = datetime('now')
    WHERE id = 1
  `).run(
    next.antispam_enabled ? 1 : 0,
    next.spam_max_messages,
    next.spam_window_sec,
    next.spam_mute_minutes,
    next.antilink_enabled ? 1 : 0,
    next.block_invites ? 1 : 0,
    next.block_all_links ? 1 : 0,
    next.allowed_domains,
    next.raid_protection_enabled ? 1 : 0,
    next.raid_join_threshold,
    next.raid_window_sec,
    next.raid_action,
    next.raid_mode_active ? 1 : 0,
    next.raid_alert_channel_id
  );

  return getSecurityShieldConfig();
}

const spamTracker = new Map<string, number[]>();
const raidJoinTracker = new Map<string, number[]>();
const DISCORD_INVITE_RE = /(?:discord\.gg|discord(?:app)?\.com\/invite)\/[a-zA-Z0-9-]+/i;
const ANY_URL_RE = /https?:\/\/[^\s<>]+/gi;

export async function checkAntiSpamAndLinks(message: Message, adminUserIdsRaw = ''): Promise<boolean> {
  if (!message.guild || message.author.bot) return false;
  if (isUserAdminOrStaff(message.member, message.guild, message.author.id, adminUserIdsRaw)) {
    return false;
  }

  const cfg = getSecurityShieldConfig();

  // Anti-Link / Anti-Invite
  if (cfg.antilink_enabled && message.content) {
    const hasInvite = cfg.block_invites && DISCORD_INVITE_RE.test(message.content);
    let hasBlockedLink = false;

    if (!hasInvite && cfg.block_all_links) {
      const urls = message.content.match(ANY_URL_RE) || [];
      const allowed = cfg.allowed_domains
        .split(/[\s,]+/)
        .map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, ''))
        .filter(Boolean);

      for (const rawUrl of urls) {
        try {
          const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
          const isAllowed = allowed.some((d) => host === d || host.endsWith(`.${d}`));
          if (!isAllowed) {
            hasBlockedLink = true;
            break;
          }
        } catch {
          hasBlockedLink = true;
          break;
        }
      }
    }

    if (hasInvite || hasBlockedLink) {
      await message.delete().catch(() => {});
      const reason = hasInvite ? 'Discord invite links are not allowed.' : 'Unauthorized external links are not allowed.';
      if ('send' in message.channel) {
        await message.channel
          .send({
            embeds: [
              {
                color: 0xf59e0b,
                title: 'Link Blocked · Sacred Shield',
                description: `<@${message.author.id}>, ${reason}`,
              },
            ],
          })
          .catch(() => {});
      }
      logActivity('warn', 'bot', `Anti-Link deleted message from ${message.author.tag} in '${message.guild.name}' (${reason})`);
      return true;
    }
  }

  // Anti-Spam flood detection
  if (cfg.antispam_enabled) {
    const key = `${message.guild.id}:${message.author.id}`;
    const now = Date.now();
    const windowMs = cfg.spam_window_sec * 1000;
    if (spamTracker.size > 500) {
      for (const [k, times] of spamTracker.entries()) {
        if (times.every((t) => now - t > 60000)) spamTracker.delete(k);
      }
    }
    const recent = (spamTracker.get(key) || []).filter((t) => now - t <= windowMs);
    recent.push(now);
    spamTracker.set(key, recent);

    if (recent.length >= cfg.spam_max_messages) {
      spamTracker.set(key, []);
      await message.delete().catch(() => {});

      let muted = false;
      if (message.member) {
        muted = await message.member
          .timeout(cfg.spam_mute_minutes * 60 * 1000, 'Sacred Anti-Spam: Message flooding')
          .then(() => true)
          .catch(() => false);
      }

      if ('send' in message.channel) {
        await message.channel
          .send({
            embeds: [
              {
                color: 0xdc2626,
                title: 'Anti-Spam Triggered · Sacred Shield',
                description: muted
                  ? `<@${message.author.id}> was muted for **${cfg.spam_mute_minutes} minute(s)** for spamming too quickly.`
                  : `<@${message.author.id}>, please slow down! Message flooding is not allowed.`,
              },
            ],
          })
          .catch(() => {});
      }

      logActivity(
        'warn',
        'bot',
        `Anti-Spam triggered for ${message.author.tag} in '${message.guild.name}' (${muted ? `muted ${cfg.spam_mute_minutes}m` : 'warned'})`
      );
      return true;
    }
  }

  return false;
}

export async function checkRaidOnMemberJoin(member: GuildMember): Promise<{ blocked: boolean }> {
  const cfg = getSecurityShieldConfig();
  if (!cfg.raid_protection_enabled && !cfg.raid_mode_active) {
    return { blocked: false };
  }

  const now = Date.now();
  const windowMs = cfg.raid_window_sec * 1000;
  const recent = (raidJoinTracker.get(member.guild.id) || []).filter((t) => now - t <= windowMs);
  recent.push(now);
  raidJoinTracker.set(member.guild.id, recent);

  const triggeredNow = cfg.raid_protection_enabled && recent.length >= cfg.raid_join_threshold;
  const isRaid = cfg.raid_mode_active || triggeredNow;

  if (!isRaid) return { blocked: false };

  if (triggeredNow && !cfg.raid_mode_active) {
    db.prepare(`UPDATE security_shield SET raid_mode_active = 1, updated_at = datetime('now') WHERE id = 1`).run();
    logActivity(
      'warn',
      'bot',
      `RAID ALERT: ${recent.length} joins within ${cfg.raid_window_sec}s in '${member.guild.name}'. Raid mode activated (${cfg.raid_action}).`
    );

    const alertCh = cfg.raid_alert_channel_id
      ? member.guild.channels.cache.get(cfg.raid_alert_channel_id)
      : member.guild.systemChannel;
    if (alertCh && alertCh.isTextBased() && 'send' in alertCh) {
      await (alertCh as TextBasedChannel & { send: (p: unknown) => Promise<unknown> })
        .send({
          embeds: [
            {
              color: 0xdc2626,
              title: '🚨 Raid Protection Activated',
              description: `Detected **${recent.length} rapid member joins** in **${cfg.raid_window_sec}s**. Automatic action: **${cfg.raid_action.toUpperCase()}**. Disable Raid Mode in the Sacred Dashboard once safe.`,
              timestamp: new Date().toISOString(),
            },
          ],
        })
        .catch(() => {});
    }
  }

  if (cfg.raid_action === 'kick') {
    await member.send(`**${member.guild.name}** is temporarily under raid protection. Please try rejoining later.`).catch(() => {});
    await member.kick('Sacred Raid Protection active').catch(() => {});
    return { blocked: true };
  }

  if (cfg.raid_action === 'timeout') {
    await member.timeout(10 * 60 * 1000, 'Sacred Raid Protection active').catch(() => {});
  }

  return { blocked: false };
}

// ============================================================
// Unified Discord Button Interaction Handler
// ============================================================

export async function handleCommunityButtonInteraction(interaction: ButtonInteraction): Promise<boolean> {
  const cid = interaction.customId || '';

  // Giveaway Join / Leave toggle
  if (cid.startsWith('sacred_gw_join:')) {
    const gwId = cid.slice('sacred_gw_join:'.length);
    const row = db.prepare(`SELECT * FROM giveaways WHERE id = ?`).get(gwId) as Record<string, unknown> | undefined;
    if (!row) {
      await interaction.reply({ content: 'This giveaway no longer exists.', ephemeral: true });
      return true;
    }
    if (row.status === 'ended') {
      await interaction.reply({ content: 'This giveaway has already ended.', ephemeral: true });
      return true;
    }

    const exists = db
      .prepare(`SELECT 1 FROM giveaway_entries WHERE giveaway_id = ? AND user_id = ?`)
      .get(gwId, interaction.user.id);

    let joined = false;
    if (exists) {
      db.prepare(`DELETE FROM giveaway_entries WHERE giveaway_id = ? AND user_id = ?`).run(gwId, interaction.user.id);
    } else {
      db.prepare(`INSERT INTO giveaway_entries (giveaway_id, user_id, user_tag) VALUES (?, ?, ?)`).run(
        gwId,
        interaction.user.id,
        interaction.user.tag
      );
      joined = true;
    }

    const updated = formatGiveawayRow(row);
    await interaction.message.edit(buildGiveawayMessagePayload(updated) as never).catch(() => {});
    await interaction.reply({
      content: joined
        ? `🎉 You entered the giveaway for **${updated.prize}**! Good luck!`
        : `You left the giveaway for **${updated.prize}**.`,
      ephemeral: true,
    });
    return true;
  }

  // Self-Assignable Button Role toggle
  if (cid.startsWith('sacred_role:')) {
    if (!interaction.guild) return true;
    const roleId = cid.slice('sacred_role:'.length);
    const role = interaction.guild.roles.cache.get(roleId);
    if (!role) {
      await interaction.reply({ content: 'That role no longer exists on this server.', ephemeral: true });
      return true;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
    if (!member) {
      await interaction.reply({ content: 'Could not load your member profile.', ephemeral: true });
      return true;
    }

    try {
      if (member.roles.cache.has(roleId)) {
        await member.roles.remove(roleId, 'Sacred Button Roles self-remove');
        await interaction.reply({ content: `Removed role **@${role.name}**.`, ephemeral: true });
      } else {
        await member.roles.add(roleId, 'Sacred Button Roles self-assign');
        await interaction.reply({ content: `Added role **@${role.name}**!`, ephemeral: true });
      }
    } catch (err) {
      await interaction.reply({
        content: `Could not update role **@${role.name}**. Make sure the bot's role is above it and has Manage Roles permission. (${redactSecrets(err instanceof Error ? err.message : String(err))})`,
        ephemeral: true,
      });
    }
    return true;
  }

  // Open Support Ticket
  if (cid === 'sacred_ticket_open') {
    if (!interaction.guild) return true;
    const cfg = getTicketConfig();
    if (!cfg.enabled) {
      await interaction.reply({ content: 'Support tickets are currently disabled.', ephemeral: true });
      return true;
    }

    const existingOpen = db
      .prepare(`SELECT id, channel_id FROM tickets WHERE guild_id = ? AND user_id = ? AND status = 'open'`)
      .get(interaction.guild.id, interaction.user.id) as { id: string; channel_id: string } | undefined;

    if (existingOpen) {
      if (interaction.guild.channels.cache.has(existingOpen.channel_id)) {
        await interaction.reply({
          content: `You already have an open ticket: <#${existingOpen.channel_id}>`,
          ephemeral: true,
        });
        return true;
      }
      db.prepare(`UPDATE tickets SET status = 'closed', closed_by = 'Channel Deleted', closed_at = datetime('now') WHERE id = ?`).run(existingOpen.id);
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      const safeName = interaction.user.username.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'user';
      const suffix = Math.floor(1000 + Math.random() * 9000);
      const channelName = `ticket-${safeName}-${suffix}`;

      const permissionOverwrites: Array<{ id: string; allow?: bigint[]; deny?: bigint[] }> = [
        { id: interaction.guild.id, deny: [PermissionsBitField.Flags.ViewChannel] },
        {
          id: interaction.user.id,
          allow: [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.ReadMessageHistory,
            PermissionsBitField.Flags.AttachFiles,
          ],
        },
      ];

      if (interaction.client.user) {
        permissionOverwrites.push({
          id: interaction.client.user.id,
          allow: [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.ManageChannels,
            PermissionsBitField.Flags.ReadMessageHistory,
          ],
        });
      }

      if (cfg.support_role_id && interaction.guild.roles.cache.has(cfg.support_role_id)) {
        permissionOverwrites.push({
          id: cfg.support_role_id,
          allow: [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.ReadMessageHistory,
          ],
        });
      }

      const parentId =
        cfg.category_id && interaction.guild.channels.cache.has(cfg.category_id) ? cfg.category_id : undefined;

      const created = await interaction.guild.channels.create({
        name: channelName,
        type: ChannelType.GuildText,
        parent: parentId,
        permissionOverwrites,
        reason: `Support ticket opened by ${interaction.user.tag}`,
      });

      const ticketId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO tickets (id, guild_id, guild_name, channel_id, channel_name, user_id, user_tag, subject, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'General Support', 'open')
      `).run(
        ticketId,
        interaction.guild.id,
        interaction.guild.name,
        created.id,
        created.name,
        interaction.user.id,
        interaction.user.tag
      );

      const closeRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`sacred_ticket_close:${ticketId}`)
          .setLabel('Close & Save Transcript')
          .setEmoji('🔒')
          .setStyle(ButtonStyle.Danger)
      );

      const welcomeText = cfg.welcome_message
        .replace(/\{user\}/gi, `<@${interaction.user.id}>`)
        .replace(/\{server\}/gi, interaction.guild.name);

      await created.send({
        content: cfg.support_role_id ? `<@${interaction.user.id}> <@&${cfg.support_role_id}>` : `<@${interaction.user.id}>`,
        embeds: [
          {
            color: 0x5865f2,
            title: `🎫 Ticket #${ticketId.slice(0, 6).toUpperCase()}`,
            description: welcomeText,
            footer: { text: `Opened by ${interaction.user.tag}` },
            timestamp: new Date().toISOString(),
          },
        ],
        components: [closeRow],
      });

      logActivity('info', 'bot', `Ticket #${created.name} opened by ${interaction.user.tag} in '${interaction.guild.name}'`);
      await interaction.editReply(`Your private support ticket has been created: <#${created.id}>`);
    } catch (err) {
      await interaction.editReply(
        `Could not create ticket channel. Ensure the bot has **Manage Channels** permission. (${redactSecrets(err instanceof Error ? err.message : String(err))})`
      );
    }
    return true;
  }

  // Close Support Ticket & Archive Transcript
  if (cid.startsWith('sacred_ticket_close:')) {
    if (!interaction.guild || !interaction.channel || !interaction.channel.isTextBased()) return true;
    const ticketId = cid.slice('sacred_ticket_close:'.length);
    await interaction.reply({ content: '🔒 Archiving transcript and closing this ticket in 3 seconds...' });

    let transcript = '';
    try {
      const fetched = await interaction.channel.messages.fetch({ limit: 100 });
      const ordered = Array.from(fetched.values()).reverse();
      transcript = ordered
        .map((m) => {
          const ts = new Date(m.createdTimestamp).toISOString().replace('T', ' ').slice(0, 19);
          const att = m.attachments.size > 0 ? ` [attachments: ${m.attachments.map((a) => a.url).join(', ')}]` : '';
          return `[${ts}] ${m.author.tag}: ${m.content || (m.embeds.length ? '[embed]' : '')}${att}`;
        })
        .join('\n')
        .slice(0, 50000);
    } catch {
      transcript = '(Transcript unavailable)';
    }

    db.prepare(`
      UPDATE tickets
      SET status = 'closed', closed_by = ?, transcript = ?, closed_at = datetime('now')
      WHERE id = ?
    `).run(interaction.user.tag, transcript, ticketId);

    logActivity('info', 'bot', `Ticket ${ticketId.slice(0, 6)} closed by ${interaction.user.tag}`);

    const chToDelete = interaction.channel;
    setTimeout(() => {
      if ('delete' in chToDelete && typeof chToDelete.delete === 'function') {
        chToDelete.delete(`Ticket closed by ${interaction.user.tag}`).catch(() => {});
      }
    }, 3000);
    return true;
  }

  return false;
}
