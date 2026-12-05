import crypto from 'crypto';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type ButtonInteraction,
  type Client,
  type Message,
} from 'discord.js';
import { db } from '../config/database.ts';
import { logActivity } from './logService.ts';
import { detectProfanityLocally, getModerationRules } from './moderationService.ts';

export interface StrangerConfig {
  enabled: boolean;
  filter_profanity: boolean;
  block_links: boolean;
  panel_title: string;
  panel_description: string;
}

export interface StrangerStats {
  waitingCount: number;
  activePairs: number;
  totalSessions: number;
  totalMessages: number;
}

interface ActiveSessionRow {
  id: string;
  user_a_id: string;
  user_b_id: string;
  guild_id: string;
  message_count: number;
  started_at: string;
}

interface QueueRow {
  user_id: string;
  guild_id: string;
  last_partner_id: string;
  joined_at: string;
}

export function getStrangerConfig(): StrangerConfig {
  const row = db.prepare(`SELECT * FROM stranger_config WHERE id = 1`).get() as
    | Record<string, unknown>
    | undefined;
  return {
    enabled: Boolean(row?.enabled ?? 1),
    filter_profanity: Boolean(row?.filter_profanity ?? 1),
    block_links: Boolean(row?.block_links ?? 1),
    panel_title: String(row?.panel_title || 'Talk to a Stranger (Anonymous)'),
    panel_description: String(
      row?.panel_description ||
        'Match with a random member in private DMs. Completely anonymous and **text messages only** — images, files, and stickers are disabled.'
    ),
  };
}

export function updateStrangerConfig(patch: Partial<StrangerConfig>): StrangerConfig {
  const cur = getStrangerConfig();
  const next: StrangerConfig = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
    filter_profanity:
      patch.filter_profanity !== undefined ? Boolean(patch.filter_profanity) : cur.filter_profanity,
    block_links: patch.block_links !== undefined ? Boolean(patch.block_links) : cur.block_links,
    panel_title:
      typeof patch.panel_title === 'string' && patch.panel_title.trim()
        ? patch.panel_title.trim().slice(0, 120)
        : cur.panel_title,
    panel_description:
      typeof patch.panel_description === 'string' && patch.panel_description.trim()
        ? patch.panel_description.trim().slice(0, 1000)
        : cur.panel_description,
  };

  db.prepare(`
    UPDATE stranger_config
    SET enabled = ?, filter_profanity = ?, block_links = ?, panel_title = ?, panel_description = ?,
        updated_at = datetime('now')
    WHERE id = 1
  `).run(
    next.enabled ? 1 : 0,
    next.filter_profanity ? 1 : 0,
    next.block_links ? 1 : 0,
    next.panel_title,
    next.panel_description
  );

  logActivity('info', 'system', 'Updated Anonymous Stranger Chat settings');
  return next;
}

export function getStrangerStats(): StrangerStats {
  const waitingRow = db.prepare(`SELECT COUNT(*) AS cnt FROM stranger_queue`).get() as { cnt: number };
  const activeRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM stranger_sessions WHERE status = 'active'`)
    .get() as { cnt: number };
  const totalRow = db
    .prepare(`SELECT COUNT(*) AS cnt, COALESCE(SUM(message_count), 0) AS msgs FROM stranger_sessions`)
    .get() as { cnt: number; msgs: number };

  return {
    waitingCount: waitingRow?.cnt || 0,
    activePairs: activeRow?.cnt || 0,
    totalSessions: totalRow?.cnt || 0,
    totalMessages: totalRow?.msgs || 0,
  };
}

function getActiveSessionForUser(userId: string): ActiveSessionRow | null {
  const row = db
    .prepare(
      `SELECT id, user_a_id, user_b_id, guild_id, message_count, started_at
       FROM stranger_sessions
       WHERE status = 'active' AND (user_a_id = ? OR user_b_id = ?)
       LIMIT 1`
    )
    .get(userId, userId) as ActiveSessionRow | undefined;
  return row || null;
}

function isUserWaiting(userId: string): boolean {
  const row = db.prepare(`SELECT user_id FROM stranger_queue WHERE user_id = ?`).get(userId);
  return Boolean(row);
}

export function getUserStrangerState(userId: string): 'idle' | 'waiting' | 'connected' {
  if (getActiveSessionForUser(userId)) return 'connected';
  if (isUserWaiting(userId)) return 'waiting';
  return 'idle';
}

function getPartnerId(session: ActiveSessionRow, userId: string): string {
  return session.user_a_id === userId ? session.user_b_id : session.user_a_id;
}

function buildConnectedControls() {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('sacred_stranger_next')
      .setLabel('Next Stranger')
      .setEmoji('⏭️')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('sacred_stranger_stop')
      .setLabel('Disconnect')
      .setEmoji('🛑')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('sacred_stranger_report')
      .setLabel('Report & Leave')
      .setEmoji('🚩')
      .setStyle(ButtonStyle.Danger)
  );
}

function buildWaitingControls() {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('sacred_stranger_stop')
      .setLabel('Cancel Search')
      .setEmoji('✖️')
      .setStyle(ButtonStyle.Secondary)
  );
}

function buildReconnectControls() {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('sacred_stranger_start')
      .setLabel('Find New Stranger')
      .setEmoji('💬')
      .setStyle(ButtonStyle.Primary)
  );
}

async function sendUserDm(
  client: Client,
  userId: string,
  payload: string | Record<string, unknown>
): Promise<{ ok: boolean; errorCode?: number }> {
  try {
    const user = await client.users.fetch(userId);
    await user.send(payload as Parameters<typeof user.send>[0]);
    return { ok: true };
  } catch (err) {
    const code = (err as { code?: number })?.code;
    return { ok: false, errorCode: code };
  }
}

export function buildStrangerPanelPayload() {
  const cfg = getStrangerConfig();
  const stats = getStrangerStats();
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('sacred_stranger_start')
      .setLabel('Find a Stranger')
      .setEmoji('💬')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('sacred_stranger_status')
      .setLabel('Live Status')
      .setEmoji('👥')
      .setStyle(ButtonStyle.Secondary)
  );

  return {
    embeds: [
      {
        color: 0x5865f2,
        title: `🎭 ${cfg.panel_title}`,
        description: cfg.panel_description,
        fields: [
          {
            name: 'How It Works',
            value:
              '1. Click **Find a Stranger** below (or run `/stranger`).\n2. The bot will open a **private DM** with you.\n3. Chat anonymously — neither side sees usernames or avatars.\n4. Type **`next`** to skip or **`stop`** to leave anytime.',
            inline: false,
          },
          {
            name: 'Rules & Privacy',
            value: [
              '• **Text messages only** (images, files, and stickers are blocked)',
              cfg.block_links ? '• External links & Discord invites are blocked' : '• Be careful clicking any links',
              cfg.filter_profanity ? '• Profanity filter is active' : '• Keep conversations respectful',
              '• Message contents are **never saved** to the database',
            ].join('\n'),
            inline: false,
          },
        ],
        footer: {
          text: `${stats.activePairs * 2 + stats.waitingCount} user(s) active · Make sure your DMs are open`,
        },
      },
    ],
    components: [row],
  };
}

export async function postStrangerPanel(
  client: Client | null,
  channelId: string
): Promise<{ channelName: string; guildName: string }> {
  if (!client || !client.isReady()) {
    throw new Error('Discord bot is offline. Start the bot first.');
  }
  const cleanId = channelId.trim();
  const ch = await client.channels.fetch(cleanId).catch(() => null);
  if (!ch || !ch.isTextBased() || !('send' in ch) || !('guild' in ch)) {
    throw new Error('Could not find that Discord text channel.');
  }
  const textCh = ch as {
    name?: string;
    guild?: { name?: string };
    send: (payload: Record<string, unknown>) => Promise<unknown>;
  };
  await textCh.send(buildStrangerPanelPayload());
  const channelName = textCh.name || cleanId;
  const guildName = textCh.guild?.name || 'Discord Server';
  logActivity('success', 'bot', `Posted Anonymous Stranger Chat panel to #${channelName} (${guildName})`);
  return { channelName, guildName };
}

export interface JoinStrangerResult {
  status: 'disabled' | 'already_connected' | 'already_waiting' | 'dm_closed' | 'waiting' | 'matched';
  message: string;
}

export async function joinStrangerQueue(
  client: Client,
  userId: string,
  guildId = '',
  lastPartnerId = ''
): Promise<JoinStrangerResult> {
  const cfg = getStrangerConfig();
  if (!cfg.enabled) {
    return {
      status: 'disabled',
      message: 'Anonymous Stranger Chat is currently disabled by the server owner.',
    };
  }

  if (getActiveSessionForUser(userId)) {
    return {
      status: 'already_connected',
      message: 'You are already connected to a stranger in your DMs! Type **`next`** to skip or **`stop`** to disconnect.',
    };
  }

  if (isUserWaiting(userId)) {
    return {
      status: 'already_waiting',
      message: 'You are already in the waiting queue. Check your DMs — you will be matched as soon as someone joins!',
    };
  }

  // Pick a waiting partner (prefer someone different from lastPartnerId if multiple people are waiting)
  const candidates = db
    .prepare(
      `SELECT user_id, guild_id, last_partner_id, joined_at
       FROM stranger_queue
       WHERE user_id != ?
       ORDER BY joined_at ASC`
    )
    .all(userId) as QueueRow[];

  const preferred =
    candidates.find((c) => c.user_id !== lastPartnerId && c.last_partner_id !== userId) ||
    candidates[0] ||
    null;

  if (preferred) {
    const connectedEmbed = {
      embeds: [
        {
          color: 0x10b981,
          title: '🎭 Connected to a Stranger!',
          description:
            'Say hi! Anything you type here will be sent **anonymously**.\n**Text messages only** — images, files, and stickers are disabled.',
          footer: { text: 'Type "next" to skip · Type "stop" to disconnect' },
        },
      ],
      components: [buildConnectedControls()],
    };

    // Verify current user can receive DMs first
    const dmSelf = await sendUserDm(client, userId, connectedEmbed);
    if (!dmSelf.ok) {
      return {
        status: 'dm_closed',
        message:
          'I could not send you a Direct Message. Please enable **Direct Messages** from server members in your Discord Privacy Settings, then try again!',
      };
    }

    // Verify waiting partner can still receive DMs
    const dmPartner = await sendUserDm(client, preferred.user_id, connectedEmbed);
    if (!dmPartner.ok) {
      // Drop unreachable partner from queue and retry placing current user
      db.prepare(`DELETE FROM stranger_queue WHERE user_id = ?`).run(preferred.user_id);
      return joinStrangerQueue(client, userId, guildId, lastPartnerId);
    }

    const sessionId = crypto.randomUUID();
    const pairTx = db.transaction(() => {
      db.prepare(`DELETE FROM stranger_queue WHERE user_id IN (?, ?)`).run(userId, preferred.user_id);
      db.prepare(`
        INSERT INTO stranger_sessions (id, user_a_id, user_b_id, guild_id, status, message_count)
        VALUES (?, ?, ?, ?, 'active', 0)
      `).run(sessionId, preferred.user_id, userId, guildId || preferred.guild_id || '');
    });
    pairTx();

    logActivity('info', 'bot', 'Matched two users in Anonymous Stranger Chat', `Session ${sessionId.slice(0, 8)}`);
    return {
      status: 'matched',
      message: '🎭 **Match found!** Check your **Direct Messages** to start chatting anonymously (text only).',
    };
  }

  // No partner waiting yet — verify DM works by sending the waiting card
  const dmWait = await sendUserDm(client, userId, {
    embeds: [
      {
        color: 0x5865f2,
        title: '🔍 Looking for a Stranger...',
        description:
          'You are in the anonymous queue. As soon as another member joins, you will both be connected right here in DMs!\n\n*Remember: text messages only — stay respectful.*',
        footer: { text: 'Type "stop" or click Cancel Search anytime' },
      },
    ],
    components: [buildWaitingControls()],
  });

  if (!dmWait.ok) {
    return {
      status: 'dm_closed',
      message:
        'I could not send you a Direct Message. Please enable **Direct Messages** from server members in your Discord Privacy Settings, then try again!',
    };
  }

  db.prepare(`
    INSERT INTO stranger_queue (user_id, guild_id, last_partner_id, joined_at)
    VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET guild_id = excluded.guild_id, last_partner_id = excluded.last_partner_id, joined_at = datetime('now')
  `).run(userId, guildId, lastPartnerId);

  return {
    status: 'waiting',
    message: '🔍 **Searching for a stranger...** Check your **Direct Messages** — I will notify you as soon as someone joins!',
  };
}

export async function leaveStrangerChat(
  client: Client,
  userId: string,
  silentSelf = false
): Promise<{ ended: boolean; wasWaiting: boolean; partnerId?: string; message: string }> {
  const session = getActiveSessionForUser(userId);
  if (session) {
    const partnerId = getPartnerId(session, userId);
    db.prepare(
      `UPDATE stranger_sessions SET status = 'ended', ended_at = datetime('now') WHERE id = ?`
    ).run(session.id);

    await sendUserDm(client, partnerId, {
      embeds: [
        {
          color: 0x71717a,
          title: '🔌 Stranger Disconnected',
          description: 'Your anonymous chat has ended. Click below to match with someone new!',
        },
      ],
      components: [buildReconnectControls()],
    });

    if (!silentSelf) {
      await sendUserDm(client, userId, {
        embeds: [
          {
            color: 0x71717a,
            title: '🛑 Disconnected',
            description: 'You left the anonymous chat.',
          },
        ],
        components: [buildReconnectControls()],
      });
    }

    return {
      ended: true,
      wasWaiting: false,
      partnerId,
      message: '🛑 You disconnected from the anonymous chat.',
    };
  }

  const removed = db.prepare(`DELETE FROM stranger_queue WHERE user_id = ?`).run(userId).changes;
  if (removed > 0) {
    return {
      ended: false,
      wasWaiting: true,
      message: '✖️ You left the anonymous chat queue.',
    };
  }

  return {
    ended: false,
    wasWaiting: false,
    message: 'You are not currently in an anonymous chat or queue.',
  };
}

export async function nextStranger(
  client: Client,
  userId: string,
  guildId = ''
): Promise<JoinStrangerResult> {
  const prev = await leaveStrangerChat(client, userId, true);
  return joinStrangerQueue(client, userId, guildId, prev.partnerId || '');
}

export async function reportStranger(
  client: Client,
  userId: string
): Promise<{ ok: boolean; message: string }> {
  const session = getActiveSessionForUser(userId);
  if (!session) {
    return { ok: false, message: 'You are not currently connected to a stranger.' };
  }
  const partnerId = getPartnerId(session, userId);
  logActivity(
    'warn',
    'bot',
    `Anonymous Stranger Chat report filed (session ${session.id.slice(0, 8)})`,
    `Reporter ID: ${userId} · Reported ID: ${partnerId} · Messages exchanged: ${session.message_count}`
  );
  await leaveStrangerChat(client, userId, true);
  return {
    ok: true,
    message: '🚩 **Report submitted** privately to the server owner, and you have been disconnected.',
  };
}

export async function endAllStrangerSessions(client: Client | null): Promise<{
  endedSessions: number;
  clearedQueue: number;
}> {
  const active = db
    .prepare(`SELECT id, user_a_id, user_b_id FROM stranger_sessions WHERE status = 'active'`)
    .all() as Array<{ id: string; user_a_id: string; user_b_id: string }>;

  const clearedQueue = db.prepare(`DELETE FROM stranger_queue`).run().changes;
  const endedSessions = db
    .prepare(`UPDATE stranger_sessions SET status = 'ended', ended_at = datetime('now') WHERE status = 'active'`)
    .run().changes;

  if (client && client.isReady()) {
    for (const s of active) {
      const notice = '🛑 The server owner ended all active anonymous chats. Use `/stranger` to join again later.';
      sendUserDm(client, s.user_a_id, notice).catch(() => {});
      sendUserDm(client, s.user_b_id, notice).catch(() => {});
    }
  }

  logActivity(
    'warn',
    'system',
    `Ended all Anonymous Stranger Chat sessions (${endedSessions} pair(s), ${clearedQueue} queued)`
  );
  return { endedSessions, clearedQueue };
}

const LINK_REGEX = /(https?:\/\/\S+|www\.\S+|discord\.(gg|com\/invite)\/\S+)/i;

/**
 * Intercepts private DM messages when a user is in an anonymous stranger chat or queue.
 * Returns true if the message was handled (so normal command/AI logic doesn't double-reply).
 */
export async function handleStrangerDmMessage(
  message: Message,
  configuredPrefix: string
): Promise<boolean> {
  if (message.guildId || message.author.bot) return false;

  const userId = message.author.id;
  const raw = (message.content || '').trim();
  const normalized = raw.toLowerCase();
  const cleanShortcut = configuredPrefix && normalized.startsWith(configuredPrefix.toLowerCase())
    ? normalized.slice(configuredPrefix.length).trim()
    : normalized.startsWith('/')
      ? normalized.slice(1).trim()
      : normalized;

  const session = getActiveSessionForUser(userId);
  const waiting = !session && isUserWaiting(userId);

  if (!session && !waiting) {
    return false;
  }

  // Handle quick DM shortcuts while connected or waiting
  if (cleanShortcut === 'stop' || cleanShortcut === 'leave' || cleanShortcut === 'disconnect' || cleanShortcut === 'cancel') {
    const res = await leaveStrangerChat(message.client, userId, true);
    await message.reply({
      content: res.message,
      components: [buildReconnectControls()],
    }).catch(() => {});
    return true;
  }

  if (cleanShortcut === 'next' || cleanShortcut === 'skip') {
    const res = await nextStranger(message.client, userId);
    if (res.status === 'disabled' || res.status === 'dm_closed') {
      await message.reply(res.message).catch(() => {});
    }
    return true;
  }

  if (cleanShortcut === 'report' && session) {
    const res = await reportStranger(message.client, userId);
    await message.reply({
      content: res.message,
      components: [buildReconnectControls()],
    }).catch(() => {});
    return true;
  }

  if (waiting) {
    // Allow explicit bot commands like !help or !announce while waiting
    if (configuredPrefix && raw.startsWith(configuredPrefix)) return false;
    await message.reply({
      content: '🔍 Still searching for a stranger... Type **`stop`** or click below to cancel.',
      components: [buildWaitingControls()],
    }).catch(() => {});
    return true;
  }

  // Active anonymous chat relay (TEXT ONLY!)
  const cfg = getStrangerConfig();
  if (!cfg.enabled) {
    await leaveStrangerChat(message.client, userId, true);
    await message.reply('Anonymous Stranger Chat was disabled by the server owner.').catch(() => {});
    return true;
  }

  const hasMedia = message.attachments.size > 0 || message.stickers.size > 0;
  if (hasMedia && !raw) {
    await message.reply('⚠️ **Text messages only** — images, videos, files, and stickers are disabled in anonymous chat.').catch(() => {});
    return true;
  }

  if (hasMedia) {
    await message.reply('⚠️ Attachments/stickers were blocked (**text messages only**). Please send plain text without media.').catch(() => {});
    return true;
  }

  if (!raw) return true;

  if (raw.length > 1800) {
    await message.reply('⚠️ Message too long (max 1,800 characters per message).').catch(() => {});
    return true;
  }

  if (cfg.block_links && LINK_REGEX.test(raw)) {
    await message.reply('⚠️ Links and Discord invites are blocked in anonymous chat for everyone\'s safety.').catch(() => {});
    return true;
  }

  if (cfg.filter_profanity) {
    const modRules = getModerationRules();
    const profanity = detectProfanityLocally(raw, modRules.banned_words);
    if (profanity.flagged) {
      await message.reply('⚠️ Your message was blocked by the profanity filter. Please keep anonymous chats respectful.').catch(() => {});
      return true;
    }
  }

  const partnerId = getPartnerId(session!, userId);
  const delivered = await sendUserDm(message.client, partnerId, {
    content: `💬 **Stranger:** ${raw}`,
    allowedMentions: { parse: [] },
  });

  if (!delivered.ok) {
    db.prepare(
      `UPDATE stranger_sessions SET status = 'ended', ended_at = datetime('now') WHERE id = ?`
    ).run(session!.id);
    await message.reply({
      content: '🔌 Stranger is no longer reachable (they may have closed their DMs). Chat ended.',
      components: [buildReconnectControls()],
    }).catch(() => {});
    return true;
  }

  db.prepare(`UPDATE stranger_sessions SET message_count = message_count + 1 WHERE id = ?`).run(
    session!.id
  );
  return true;
}

export async function handleStrangerButtonInteraction(
  interaction: ButtonInteraction
): Promise<boolean> {
  const id = interaction.customId;
  if (!id.startsWith('sacred_stranger_')) return false;

  const isInGuild = Boolean(interaction.guildId);
  const userId = interaction.user.id;
  const guildId = interaction.guildId || '';

  if (id === 'sacred_stranger_status') {
    const stats = getStrangerStats();
    const state = getUserStrangerState(userId);
    const label =
      state === 'connected'
        ? 'Connected to a stranger (check your DMs)'
        : state === 'waiting'
          ? 'Waiting in queue'
          : 'Not in a chat';
    await interaction.reply({
      content: `🎭 **Anonymous Stranger Chat Status**\n• Your status: **${label}**\n• Active chats: **${stats.activePairs}** pair(s)\n• Waiting in queue: **${stats.waitingCount}**`,
      ephemeral: isInGuild,
    });
    return true;
  }

  await interaction.deferReply({ ephemeral: isInGuild });

  if (id === 'sacred_stranger_start') {
    const res = await joinStrangerQueue(interaction.client, userId, guildId);
    await interaction.editReply({ content: res.message });
    return true;
  }

  if (id === 'sacred_stranger_next') {
    const res = await nextStranger(interaction.client, userId, guildId);
    await interaction.editReply({ content: res.message });
    return true;
  }

  if (id === 'sacred_stranger_stop') {
    const res = await leaveStrangerChat(interaction.client, userId, !isInGuild);
    await interaction.editReply({
      content: res.message,
      ...(isInGuild ? {} : { components: [buildReconnectControls()] }),
    });
    return true;
  }

  if (id === 'sacred_stranger_report') {
    const res = await reportStranger(interaction.client, userId);
    await interaction.editReply({
      content: res.message,
      ...(isInGuild ? {} : { components: [buildReconnectControls()] }),
    });
    return true;
  }

  return false;
}
