import type { Server as SocketIOServer } from 'socket.io';
import { ActivityType, ChannelType, PermissionsBitField } from 'discord.js';
import { db } from '../config/database.ts';
import { validateDiscordTokenShape, validateOutboundEndpoint } from '../middleware/validation.ts';
import {
  decryptSecret,
  encryptSecret,
  maskSecretHint,
  redactSecrets,
  registerSecretForRedaction,
} from '../services/credentialService.ts';
import { logActivity } from '../services/logService.ts';
import { botRuntime, createDiscordClient } from './client.ts';
import {
  attachDiscordEvents,
  buildWelcomeSequencePayloads,
  resolveWelcomeChannelForGuild,
} from './events.ts';
import { getPublicCommandSummaries } from './loader.ts';

interface BotConfigFullRow {
  bot_name: string;
  prefix: string;
  allow_no_prefix: number;
  application_id: string;
  ai_provider: string;
  auto_reconnect: number;
  respond_to_mentions: number;
  message_content_intent: number;
  server_members_intent: number;
  welcome_enabled: number;
  welcome_channel_id: string;
  welcome_message: string;
  welcome_dm_enabled: number;
  welcome_video_url: string;
  status_text: string;
  admin_user_ids: string;
  token_encrypted: string;
  updated_at: string;
}

let ioRef: SocketIOServer | null = null;
let statusInterval: NodeJS.Timeout | null = null;

export function attachLifecycleSocket(io: SocketIOServer): void {
  ioRef = io;
  if (!statusInterval) {
    statusInterval = setInterval(() => {
      if (botRuntime.status === 'online' || botRuntime.status === 'reconnecting') {
        emitBotStatus();
      }
    }, 5000);
  }
}

export function emitBotStatus(): void {
  if (ioRef) {
    ioRef.to('authenticated').emit('bot:status', getBotStatus());
  }
}

export function getBotStatus() {
  const cfg = db.prepare('SELECT * FROM bot_config WHERE id = 1').get() as BotConfigFullRow;
  const savedToken = decryptSecret(cfg.token_encrypted);
  const envToken = process.env.DISCORD_BOT_TOKEN?.trim() || '';
  const activeToken = savedToken || envToken;

  const client = botRuntime.client;
  const isOnline = botRuntime.status === 'online' && Boolean(client?.isReady());

  let userCount = 0;
  if (client && isOnline) {
    client.guilds.cache.forEach((g) => {
      userCount += g.memberCount || 0;
    });
  }

  const commands = getPublicCommandSummaries();

  return {
    status: botRuntime.status,
    connected: isOnline,
    lastError: botRuntime.lastError,
    botUsername: isOnline ? client?.user?.username || '' : '',
    botTag: isOnline ? client?.user?.tag || '' : '',
    botId: isOnline ? client?.user?.id || '' : '',
    botAvatarUrl: isOnline ? client?.user?.displayAvatarURL({ size: 128 }) || '' : '',
    ping: isOnline && client ? Math.round(client.ws.ping) : -1,
    uptimeMs: isOnline && botRuntime.connectedAt ? Date.now() - botRuntime.connectedAt : 0,
    guildCount: isOnline && client ? client.guilds.cache.size : 0,
    userCount,
    commandCount: commands.length,
    activeCommandCount: commands.filter((c) => c.enabled).length,
    config: {
      bot_name: cfg.bot_name,
      prefix: cfg.prefix ?? '',
      allow_no_prefix: Boolean(cfg.allow_no_prefix ?? 1),
      application_id: cfg.application_id,
      ai_provider: cfg.ai_provider,
      auto_reconnect: Boolean(cfg.auto_reconnect),
      respond_to_mentions: Boolean(cfg.respond_to_mentions),
      message_content_intent: Boolean(cfg.message_content_intent ?? 1),
      server_members_intent: Boolean(cfg.server_members_intent ?? 0),
      welcome_enabled: Boolean(cfg.welcome_enabled ?? 0),
      welcome_channel_id: cfg.welcome_channel_id || '',
      welcome_message: cfg.welcome_message || '',
      welcome_dm_enabled: Boolean(cfg.welcome_dm_enabled ?? 0),
      welcome_video_url: cfg.welcome_video_url || '',
      status_text: cfg.status_text,
      admin_user_ids: cfg.admin_user_ids || '',
      has_token: Boolean(activeToken),
      token_source: savedToken ? 'vault' : envToken ? 'env' : 'none',
      token_hint: activeToken ? maskSecretHint(activeToken) : '',
      updated_at: cfg.updated_at,
    },
  };
}

export function updateBotConfig(updates: {
  bot_name?: string;
  prefix?: string;
  allow_no_prefix?: boolean;
  application_id?: string;
  ai_provider?: string;
  auto_reconnect?: boolean;
  respond_to_mentions?: boolean;
  message_content_intent?: boolean;
  server_members_intent?: boolean;
  welcome_enabled?: boolean;
  welcome_channel_id?: string;
  welcome_message?: string;
  welcome_dm_enabled?: boolean;
  welcome_video_url?: string;
  status_text?: string;
  admin_user_ids?: string;
  token?: string;
  clear_token?: boolean;
}) {
  const existing = db.prepare('SELECT * FROM bot_config WHERE id = 1').get() as BotConfigFullRow;

  let nextEncryptedToken = existing.token_encrypted;
  if (updates.clear_token) {
    nextEncryptedToken = '';
  } else if (typeof updates.token === 'string' && updates.token.trim()) {
    const cleanToken = updates.token.trim();
    if (!validateDiscordTokenShape(cleanToken)) {
      throw new Error('Invalid Discord bot token format. Verify you copied the full Bot Token from the Discord Developer Portal.');
    }
    registerSecretForRedaction(cleanToken);
    nextEncryptedToken = encryptSecret(cleanToken);
  }

  const nextName = typeof updates.bot_name === 'string' && updates.bot_name.trim()
    ? updates.bot_name.trim().slice(0, 64)
    : existing.bot_name;
  const nextPrefix = typeof updates.prefix === 'string'
    ? updates.prefix.trim().slice(0, 8)
    : (existing.prefix ?? '');
  const nextAllowNoPrefix =
    typeof updates.allow_no_prefix === 'boolean'
      ? updates.allow_no_prefix
        ? 1
        : 0
      : (existing.allow_no_prefix ?? 1);
  const nextAppId = typeof updates.application_id === 'string'
    ? updates.application_id.trim().replace(/[^\d]/g, '').slice(0, 32)
    : existing.application_id;
  const nextProvider = typeof updates.ai_provider === 'string' && updates.ai_provider.trim()
    ? updates.ai_provider.trim()
    : existing.ai_provider;
  const nextAutoReconnect =
    typeof updates.auto_reconnect === 'boolean' ? (updates.auto_reconnect ? 1 : 0) : existing.auto_reconnect;
  const nextMentions =
    typeof updates.respond_to_mentions === 'boolean'
      ? updates.respond_to_mentions
        ? 1
        : 0
      : existing.respond_to_mentions;
  const nextMessageContent =
    typeof updates.message_content_intent === 'boolean'
      ? updates.message_content_intent
        ? 1
        : 0
      : (existing.message_content_intent ?? 1);
  const nextServerMembers =
    typeof updates.server_members_intent === 'boolean'
      ? updates.server_members_intent
        ? 1
        : 0
      : (existing.server_members_intent ?? 0);
  const nextWelcomeEnabled =
    typeof updates.welcome_enabled === 'boolean'
      ? updates.welcome_enabled
        ? 1
        : 0
      : (existing.welcome_enabled ?? 0);
  const nextWelcomeChannel =
    typeof updates.welcome_channel_id === 'string'
      ? updates.welcome_channel_id.trim().replace(/[^\d]/g, '').slice(0, 32)
      : (existing.welcome_channel_id || '');
  const nextWelcomeMessage =
    typeof updates.welcome_message === 'string' && updates.welcome_message.trim()
      ? updates.welcome_message.trim().slice(0, 1500)
      : existing.welcome_message;
  const nextWelcomeDm =
    typeof updates.welcome_dm_enabled === 'boolean'
      ? updates.welcome_dm_enabled
        ? 1
        : 0
      : (existing.welcome_dm_enabled ?? 0);
  let nextWelcomeVideoUrl = existing.welcome_video_url || '';
  if (typeof updates.welcome_video_url === 'string') {
    const cleanUrl = updates.welcome_video_url.trim().slice(0, 1000);
    if (cleanUrl) {
      const check = validateOutboundEndpoint(cleanUrl);
      if (!check.valid) {
        throw new Error(check.error || 'Invalid Welcome Video URL. Please use a valid http(s) URL.');
      }
    }
    nextWelcomeVideoUrl = cleanUrl;
  }
  const nextStatusText =
    typeof updates.status_text === 'string' ? updates.status_text.trim().slice(0, 128) : existing.status_text;
  const nextAdminUserIds =
    typeof updates.admin_user_ids === 'string'
      ? Array.from(
          new Set(
            updates.admin_user_ids
              .split(/[\s,]+/)
              .map((id) => id.replace(/[^\d]/g, ''))
              .filter((id) => id.length >= 15 && id.length <= 24)
          )
        )
          .join(', ')
          .slice(0, 512)
      : (existing.admin_user_ids || '');

  db.prepare(`
    UPDATE bot_config
    SET bot_name = ?, prefix = ?, allow_no_prefix = ?, application_id = ?, ai_provider = ?,
        auto_reconnect = ?, respond_to_mentions = ?, message_content_intent = ?,
        server_members_intent = ?, welcome_enabled = ?, welcome_channel_id = ?,
        welcome_message = ?, welcome_dm_enabled = ?, welcome_video_url = ?, status_text = ?,
        admin_user_ids = ?, token_encrypted = ?, updated_at = datetime('now')
    WHERE id = 1
  `).run(
    nextName,
    nextPrefix,
    nextAllowNoPrefix,
    nextAppId,
    nextProvider,
    nextAutoReconnect,
    nextMentions,
    nextMessageContent,
    nextServerMembers,
    nextWelcomeEnabled,
    nextWelcomeChannel,
    nextWelcomeMessage,
    nextWelcomeDm,
    nextWelcomeVideoUrl,
    nextStatusText,
    nextAdminUserIds,
    nextEncryptedToken
  );

  if (botRuntime.client?.isReady() && nextStatusText) {
    botRuntime.client.user?.setActivity(nextStatusText, { type: ActivityType.Listening });
  }

  logActivity('info', 'bot', 'Saved Discord bot configuration');
  emitBotStatus();
  return getBotStatus();
}

export function listConnectedTextChannels(): Array<{
  id: string;
  name: string;
  guildId: string;
  guildName: string;
}> {
  const client = botRuntime.client;
  if (!client || !client.isReady()) return [];

  const channels: Array<{ id: string; name: string; guildId: string; guildName: string }> = [];
  client.guilds.cache.forEach((guild) => {
    const me = guild.members.me;
    guild.channels.cache.forEach((ch) => {
      if (ch.type !== ChannelType.GuildText && ch.type !== ChannelType.GuildAnnouncement) return;
      if (me) {
        const perms = ch.permissionsFor(me);
        if (perms && !perms.has(PermissionsBitField.Flags.SendMessages)) return;
      }
      channels.push({
        id: ch.id,
        name: ch.name,
        guildId: guild.id,
        guildName: guild.name,
      });
    });
  });

  return channels.sort((a, b) => a.guildName.localeCompare(b.guildName) || a.name.localeCompare(b.name));
}

export async function sendTestWelcomeMessage(channelId?: string) {
  const client = botRuntime.client;
  if (!client || !client.isReady() || !client.user) {
    throw new Error('Connect your Discord bot first before sending a test welcome card.');
  }

  const cfg = db.prepare('SELECT * FROM bot_config WHERE id = 1').get() as BotConfigFullRow;
  const targetChannelId = (channelId || cfg.welcome_channel_id || '').trim();

  let targetGuild = client.guilds.cache.first() || null;
  let targetChannel = null;

  if (targetChannelId) {
    for (const guild of client.guilds.cache.values()) {
      const found = guild.channels.cache.get(targetChannelId);
      if (found) {
        targetGuild = guild;
        targetChannel = resolveWelcomeChannelForGuild(guild, targetChannelId);
        break;
      }
    }
  }

  if (!targetChannel && targetGuild) {
    targetChannel = resolveWelcomeChannelForGuild(targetGuild, targetChannelId);
  }

  if (!targetChannel || !targetGuild) {
    throw new Error('No writable Discord text channel found. Ensure the bot is in a server with Send Messages permission.');
  }

  const { cardPayload, videoPayload } = await buildWelcomeSequencePayloads({
    user: client.user,
    guild: targetGuild,
    customMessage: cfg.welcome_message,
    botName: cfg.bot_name,
    videoUrl: cfg.welcome_video_url,
  });

  await targetChannel.send(cardPayload);
  if (videoPayload) {
    await targetChannel.send(videoPayload);
  }
  logActivity(
    'success',
    'bot',
    `Sent test welcome card to #${targetChannel.name || targetChannel.id} in '${targetGuild.name}'`
  );
  return {
    ok: true,
    channelId: targetChannel.id,
    channelName: targetChannel.name || targetChannel.id,
    guildName: targetGuild.name,
  };
}

export async function connectBot(optionalToken?: string) {
  if (botRuntime.status === 'connecting' || botRuntime.status === 'online') {
    throw new Error(`Bot is already ${botRuntime.status}. Disconnect or restart instead.`);
  }

  const cfg = db.prepare('SELECT * FROM bot_config WHERE id = 1').get() as BotConfigFullRow;
  let token = '';

  if (optionalToken && optionalToken.trim()) {
    token = optionalToken.trim();
    if (!validateDiscordTokenShape(token)) {
      throw new Error('Invalid Discord bot token format.');
    }
    registerSecretForRedaction(token);
  } else {
    token = decryptSecret(cfg.token_encrypted) || process.env.DISCORD_BOT_TOKEN?.trim() || '';
  }

  if (!token) {
    throw new Error('No Discord bot token configured. Save a bot token in Bot Settings first.');
  }

  registerSecretForRedaction(token);
  botRuntime.status = 'connecting';
  botRuntime.lastError = '';
  emitBotStatus();
  logActivity('info', 'bot', 'Initiating Discord gateway connection...');

  const enableMessageContent = Boolean(cfg.message_content_intent ?? 1);
  const enableGuildMembers = Boolean(cfg.server_members_intent ?? 0);
  const client = createDiscordClient(enableMessageContent, enableGuildMembers);
  botRuntime.client = client;
  attachDiscordEvents(client, emitBotStatus);

  try {
    await client.login(token);
    return getBotStatus();
  } catch (err) {
    const cleanErr = redactSecrets(err instanceof Error ? err.message : String(err));
    botRuntime.status = 'error';
    botRuntime.lastError = cleanErr;
    botRuntime.connectedAt = null;
    try {
      await client.destroy();
    } catch {
      // ignore cleanup error
    }
    botRuntime.client = null;
    logActivity('error', 'bot', `Discord connection failed: ${cleanErr}`, err);
    emitBotStatus();
    throw new Error(cleanErr);
  }
}

export async function disconnectBot() {
  const client = botRuntime.client;
  if (client) {
    try {
      await client.destroy();
    } catch {
      // ignore
    }
  }
  botRuntime.client = null;
  botRuntime.status = 'offline';
  botRuntime.connectedAt = null;
  botRuntime.lastError = '';
  logActivity('info', 'bot', 'Discord bot disconnected by owner');
  emitBotStatus();
  return getBotStatus();
}

export async function restartBot() {
  logActivity('info', 'bot', 'Restarting Discord bot...');
  await disconnectBot();
  return connectBot();
}
