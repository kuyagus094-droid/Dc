import {
  ActivityType,
  ChannelType,
  PermissionsBitField,
  SlashCommandBuilder,
  type Client,
  type Guild,
  type GuildMember,
  type Interaction,
  type Message,
  type TextBasedChannel,
  type User,
} from 'discord.js';
import { db } from '../config/database.ts';
import { clearDiscordConversation, generateAIReply } from '../services/aiService.ts';
import { redactSecrets } from '../services/credentialService.ts';
import { logActivity } from '../services/logService.ts';
import { botRuntime } from './client.ts';
import {
  findCommandByNameOrAlias,
  getPublicCommandSummaries,
  isCommandEnabled,
  recordCommandUsage,
  type SlashOptionSpec,
} from './loader.ts';

interface BotConfigRow {
  bot_name: string;
  prefix: string;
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
  status_text: string;
}

type ReplyPayload = string | { content?: string; embeds?: Array<Record<string, unknown>>; ephemeral?: boolean };

function splitDiscordText(text: string, maxLen = 1900): string[] {
  const clean = text.trim();
  if (!clean) return [''];
  if (clean.length <= maxLen) return [clean];

  const chunks: string[] = [];
  let remaining = clean;
  while (remaining.length > maxLen) {
    let splitIdx = remaining.lastIndexOf('\n', maxLen);
    if (splitIdx < maxLen * 0.4) {
      splitIdx = remaining.lastIndexOf(' ', maxLen);
    }
    if (splitIdx < maxLen * 0.3) {
      splitIdx = maxLen;
    }
    chunks.push(remaining.slice(0, splitIdx).trim());
    remaining = remaining.slice(splitIdx).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

export function getSafeBotConfig(): BotConfigRow {
  return db
    .prepare(
      `SELECT bot_name, prefix, application_id, ai_provider, auto_reconnect,
              respond_to_mentions, message_content_intent, server_members_intent,
              welcome_enabled, welcome_channel_id, welcome_message, welcome_dm_enabled, status_text
       FROM bot_config WHERE id = 1`
    )
    .get() as BotConfigRow;
}

function buildLiveStatusSnapshot(client: Client) {
  const guildCount = client.guilds.cache.size;
  let userCount = 0;
  client.guilds.cache.forEach((g) => {
    userCount += g.memberCount || 0;
  });
  return {
    status: botRuntime.status,
    username: client.user?.username || '',
    tag: client.user?.tag || '',
    id: client.user?.id || '',
    ping: Math.round(client.ws.ping),
    guildCount,
    userCount,
    uptimeMs: botRuntime.connectedAt ? Date.now() - botRuntime.connectedAt : 0,
  };
}

export function formatWelcomeTemplate(
  template: string,
  params: { userMention: string; username: string; serverName: string; memberCount: number }
): string {
  const fallback =
    'Welcome {user} to **{server}**! Say hi in chat and type `/help` to explore commands. You are member **#{memberCount}**!';
  const raw = (template || fallback).trim() || fallback;
  return raw
    .replace(/\{user\}/gi, params.userMention)
    .replace(/\{username\}/gi, params.username)
    .replace(/\{server\}/gi, params.serverName)
    .replace(/\{membercount\}/gi, String(params.memberCount));
}

export function buildWelcomeEmbedPayload(params: {
  user: User;
  guild?: Guild | null;
  customMessage?: string;
  botName?: string;
}) {
  const { user, guild, customMessage, botName } = params;
  const serverName = guild?.name || 'our Discord community';
  const memberCount = guild?.memberCount || 1;
  const description = formatWelcomeTemplate(customMessage || '', {
    userMention: `<@${user.id}>`,
    username: user.username,
    serverName,
    memberCount,
  });

  const avatarUrl = user.displayAvatarURL({ size: 256 });
  const guildIcon = guild?.iconURL({ size: 128 }) || undefined;
  const createdTs = Math.floor(user.createdTimestamp / 1000);

  return {
    content: `Welcome to **${serverName}**, <@${user.id}>!`,
    embeds: [
      {
        color: 0x0084ff,
        author: {
          name: `${serverName} · New Member`,
          icon_url: guildIcon,
        },
        title: `Welcome aboard, ${user.username}!`,
        description,
        thumbnail: { url: avatarUrl },
        fields: [
          {
            name: 'Member',
            value: `<@${user.id}>\n\`@${user.username}\``,
            inline: true,
          },
          {
            name: 'Server Count',
            value: `**#${memberCount}** member`,
            inline: true,
          },
          {
            name: 'Account Created',
            value: `<t:${createdTs}:R>`,
            inline: true,
          },
        ],
        footer: {
          text: `${botName || 'Sacred AI'} · Run /help to explore commands`,
        },
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

export function resolveWelcomeChannelForGuild(
  guild: Guild,
  preferredChannelId?: string
): (TextBasedChannel & { send: (payload: unknown) => Promise<unknown>; name?: string; id: string }) | null {
  const me = guild.members.me;
  const canSend = (ch: unknown): ch is TextBasedChannel & { send: (payload: unknown) => Promise<unknown>; name?: string; id: string } => {
    if (!ch || typeof ch !== 'object') return false;
    const candidate = ch as { isTextBased?: () => boolean; send?: unknown; type?: number; permissionsFor?: (m: GuildMember) => PermissionsBitField | null };
    if (!candidate.isTextBased?.() || typeof candidate.send !== 'function') return false;
    if (candidate.type === ChannelType.GuildCategory || candidate.type === ChannelType.GuildVoice) return false;
    if (me && typeof candidate.permissionsFor === 'function') {
      const perms = candidate.permissionsFor(me);
      if (perms && !perms.has(PermissionsBitField.Flags.SendMessages)) {
        return false;
      }
    }
    return true;
  };

  if (preferredChannelId) {
    const chosen = guild.channels.cache.get(preferredChannelId);
    if (canSend(chosen)) return chosen;
  }

  if (guild.systemChannel && canSend(guild.systemChannel)) {
    return guild.systemChannel;
  }

  const preferredNames = ['welcome', 'greetings', 'general', 'lobby', 'chat'];
  for (const targetName of preferredNames) {
    const match = guild.channels.cache.find(
      (ch) => canSend(ch) && ch.name?.toLowerCase().includes(targetName)
    );
    if (canSend(match)) return match;
  }

  const firstWritable = guild.channels.cache.find((ch) => canSend(ch));
  return canSend(firstWritable) ? firstWritable : null;
}

function applySlashOption(builder: SlashCommandBuilder, spec: SlashOptionSpec): void {
  const optName = spec.name.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'input';
  const optDesc = (spec.description || 'Option').slice(0, 100);
  const req = Boolean(spec.required);

  if (spec.type === 'user') {
    builder.addUserOption((opt) => opt.setName(optName).setDescription(optDesc).setRequired(req));
    return;
  }
  if (spec.type === 'channel') {
    builder.addChannelOption((opt) =>
      opt
        .setName(optName)
        .setDescription(optDesc)
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(req)
    );
    return;
  }
  if (spec.type === 'boolean') {
    builder.addBooleanOption((opt) => opt.setName(optName).setDescription(optDesc).setRequired(req));
    return;
  }
  if (spec.type === 'integer') {
    builder.addIntegerOption((opt) => opt.setName(optName).setDescription(optDesc).setRequired(req));
    return;
  }

  builder.addStringOption((opt) => {
    opt.setName(optName).setDescription(optDesc).setRequired(req);
    if (Array.isArray(spec.choices) && spec.choices.length > 0) {
      opt.addChoices(...spec.choices.slice(0, 25));
    }
    return opt;
  });
}

async function syncSlashCommands(client: Client, cfg: BotConfigRow): Promise<void> {
  if (!client.user) return;
  try {
    const commands = getPublicCommandSummaries().filter((c) => c.enabled);
    const slashPayload = commands.slice(0, 25).map((cmd) => {
      const builder = new SlashCommandBuilder()
        .setName(cmd.name.slice(0, 32))
        .setDescription(cmd.description.slice(0, 100) || 'Bot command');

      if (Array.isArray(cmd.slashOptions) && cmd.slashOptions.length > 0) {
        const sorted = [
          ...cmd.slashOptions.filter((o) => o.required),
          ...cmd.slashOptions.filter((o) => !o.required),
        ];
        for (const optSpec of sorted.slice(0, 25)) {
          applySlashOption(builder, optSpec);
        }
      } else if (cmd.category === 'ai' && cmd.name !== 'clear') {
        builder.addStringOption((opt) =>
          opt.setName('prompt').setDescription('Question or prompt for the AI').setRequired(true)
        );
      } else if (cmd.name === 'help') {
        builder.addStringOption((opt) =>
          opt.setName('command').setDescription('Specific command name').setRequired(false)
        );
      } else if (cmd.usage && (cmd.usage.includes('<') || cmd.usage.includes('['))) {
        builder.addStringOption((opt) =>
          opt.setName('input').setDescription('Optional input or arguments').setRequired(false)
        );
      }
      return builder.toJSON();
    });

    await client.application?.commands.set(slashPayload);
    logActivity('info', 'bot', `Synced ${slashPayload.length} Discord slash command(s) for ${cfg.bot_name}`);
  } catch (err) {
    logActivity('warn', 'bot', 'Slash command registration skipped or failed', err);
  }
}

export async function resyncSlashCommandsIfReady(): Promise<void> {
  const client = botRuntime.client;
  if (!client || !client.isReady()) return;
  const cfg = getSafeBotConfig();
  await syncSlashCommands(client, cfg);
}

export function attachDiscordEvents(client: Client, emitStatus: () => void): void {
  client.once('clientReady', async (readyClient) => {
    botRuntime.status = 'online';
    botRuntime.lastError = '';
    botRuntime.connectedAt = Date.now();

    const cfg = getSafeBotConfig();
    if (cfg.status_text) {
      readyClient.user.setActivity(cfg.status_text, { type: ActivityType.Listening });
    }

    logActivity(
      'success',
      'bot',
      `Discord bot connected as ${readyClient.user.tag} across ${readyClient.guilds.cache.size} server(s)`
    );
    emitStatus();
    await syncSlashCommands(readyClient, cfg);
  });

  client.on('guildCreate', (guild) => {
    logActivity('success', 'bot', `Bot joined Discord server '${guild.name}' (${guild.memberCount || 0} members)`);
    emitStatus();
  });

  client.on('guildDelete', (guild) => {
    logActivity('info', 'bot', `Bot removed from Discord server '${guild.name || guild.id}'`);
    emitStatus();
  });

  client.on('guildMemberAdd', async (member) => {
    try {
      if (member.user.bot) return;
      const cfg = getSafeBotConfig();
      if (!cfg.welcome_enabled) return;

      const channel = resolveWelcomeChannelForGuild(member.guild, cfg.welcome_channel_id);
      const payload = buildWelcomeEmbedPayload({
        user: member.user,
        guild: member.guild,
        customMessage: cfg.welcome_message,
        botName: cfg.bot_name,
      });

      if (channel) {
        await channel.send(payload);
        logActivity(
          'success',
          'bot',
          `Welcomed ${member.user.tag} to '${member.guild.name}' in #${channel.name || channel.id}`
        );
      } else {
        logActivity(
          'warn',
          'bot',
          `Skipped auto-welcome for ${member.user.tag} in '${member.guild.name}' (no writable text channel found)`
        );
      }

      if (cfg.welcome_dm_enabled) {
        await member.send(payload).catch(() => {});
      }
    } catch (err) {
      logActivity('error', 'bot', `Auto-welcome failed for ${member.user?.tag || 'member'}`, err);
    }
  });

  client.on('shardDisconnect', (event) => {
    const cfg = getSafeBotConfig();
    botRuntime.status = cfg.auto_reconnect ? 'reconnecting' : 'offline';
    logActivity('warn', 'bot', `Discord gateway disconnected (code ${event.code})`);
    emitStatus();
  });

  client.on('shardReconnecting', () => {
    botRuntime.status = 'reconnecting';
    logActivity('info', 'bot', 'Attempting Discord gateway reconnection...');
    emitStatus();
  });

  client.on('shardResume', () => {
    botRuntime.status = 'online';
    botRuntime.lastError = '';
    logActivity('success', 'bot', 'Discord gateway session resumed');
    emitStatus();
  });

  client.on('error', (err) => {
    const msg = redactSecrets(err.message);
    botRuntime.lastError = msg;
    logActivity('error', 'bot', `Discord client error: ${msg}`, err);
    emitStatus();
  });

  client.on('warn', (warning) => {
    logActivity('warn', 'bot', `Discord warning: ${redactSecrets(warning)}`);
  });

  client.rest.on('rateLimited', (info) => {
    logActivity(
      'warn',
      'bot',
      `Discord REST rate limit hit on ${info.route} (retry in ${info.timeToReset}ms)`
    );
  });

  const buildWelcomeHelper = (cfg: BotConfigRow) => ({
    buildWelcomeEmbedPayload: (user: User, guild?: Guild | null, customMessage?: string) =>
      buildWelcomeEmbedPayload({
        user,
        guild,
        customMessage: customMessage ?? cfg.welcome_message,
        botName: cfg.bot_name,
      }),
    updateWelcomeConfig: (updates: {
      welcome_enabled?: boolean;
      welcome_channel_id?: string;
      welcome_message?: string;
      welcome_dm_enabled?: boolean;
    }) => {
      const current = getSafeBotConfig();
      const nextEnabled =
        typeof updates.welcome_enabled === 'boolean' ? (updates.welcome_enabled ? 1 : 0) : current.welcome_enabled;
      const nextChannel =
        typeof updates.welcome_channel_id === 'string' ? updates.welcome_channel_id.trim() : current.welcome_channel_id;
      const nextMsg =
        typeof updates.welcome_message === 'string' && updates.welcome_message.trim()
          ? updates.welcome_message.trim().slice(0, 1500)
          : current.welcome_message;
      const nextDm =
        typeof updates.welcome_dm_enabled === 'boolean'
          ? updates.welcome_dm_enabled
            ? 1
            : 0
          : current.welcome_dm_enabled;

      db.prepare(`
        UPDATE bot_config
        SET welcome_enabled = ?, welcome_channel_id = ?, welcome_message = ?, welcome_dm_enabled = ?, updated_at = datetime('now')
        WHERE id = 1
      `).run(nextEnabled, nextChannel, nextMsg, nextDm);
      emitStatus();
      return getSafeBotConfig();
    },
  });

  client.on('messageCreate', async (message: Message) => {
    if (message.author.bot) return;
    const cfg = getSafeBotConfig();
    const prefix = cfg.prefix || '!';

    const botMention = client.user ? `<@${client.user.id}>` : '';
    const botNickMention = client.user ? `<@!${client.user.id}>` : '';
    const isMention =
      cfg.respond_to_mentions &&
      client.user &&
      (message.content.startsWith(botMention) || message.content.startsWith(botNickMention));

    if (isMention && !message.content.startsWith(prefix)) {
      const cleanPrompt = message.content
        .replace(botMention, '')
        .replace(botNickMention, '')
        .trim();
      if (!cleanPrompt) {
        await message.reply(`Hi! Type \`${prefix}help\` to see available commands or use \`/sacred\` or \`/gpt\` to chat.`);
        return;
      }

      try {
        if ('sendTyping' in message.channel) {
          await message.channel.sendTyping();
        }
        const scope = `${message.guildId || 'dm'}:${message.channelId}:${message.author.id}`;
        const result = await generateAIReply({
          source: 'discord',
          channelOrUserId: scope,
          title: `Discord · ${message.author.tag}`,
          prompt: cleanPrompt,
        });
        const chunks = splitDiscordText(result.reply || 'No response returned.');
        await message.reply(chunks[0]);
        for (let i = 1; i < chunks.length; i += 1) {
          if ('send' in message.channel) {
            await message.channel.send(chunks[i]);
          }
        }
      } catch (err) {
        const msg = redactSecrets(err instanceof Error ? err.message : String(err));
        await message.reply(`AI request failed: ${msg}`);
      }
      return;
    }

    if (!message.content.startsWith(prefix)) return;

    const rawBody = message.content.slice(prefix.length).trim();
    if (!rawBody) return;

    const parts = rawBody.split(/\s+/);
    const cmdName = parts.shift()?.toLowerCase() || '';
    const args = parts;

    const cmd = findCommandByNameOrAlias(cmdName);
    if (!cmd) return;

    if (!isCommandEnabled(cmd.name)) {
      await message.reply(`Command \`${prefix}${cmd.name}\` is currently disabled by the bot owner.`);
      return;
    }

    const sendChannelFollowUp = async (payload: ReplyPayload) => {
      if (typeof payload === 'string') {
        const chunks = splitDiscordText(payload);
        let lastSent: unknown;
        for (const chunk of chunks) {
          if ('send' in message.channel) {
            lastSent = await message.channel.send(chunk);
          } else {
            lastSent = await message.reply(chunk);
          }
        }
        return lastSent;
      }
      if ('send' in message.channel) {
        return message.channel.send(payload as never);
      }
      return message.reply(payload as never);
    };

    const hasManageGuild = Boolean(
      message.member?.permissions?.has(PermissionsBitField.Flags.ManageGuild) ||
        message.member?.permissions?.has(PermissionsBitField.Flags.Administrator)
    );
    const hasManageMessages = Boolean(
      hasManageGuild || message.member?.permissions?.has(PermissionsBitField.Flags.ManageMessages)
    );

    try {
      await cmd.module.execute({
        args,
        isInteraction: false,
        message,
        interaction: null,
        author: message.author,
        member: message.member,
        guild: message.guild,
        channel: message.channel,
        authorId: message.author.id,
        authorTag: message.author.tag,
        channelId: message.channelId,
        guildId: message.guildId,
        hasManageGuild,
        hasManageMessages,
        client,
        botConfig: cfg,
        botStatus: buildLiveStatusSnapshot(client),
        commands: getPublicCommandSummaries(),
        aiService: { chat: generateAIReply },
        clearDiscordConversation,
        ...buildWelcomeHelper(cfg),
        reply: async (payload: ReplyPayload) => {
          if (typeof payload === 'string') {
            const chunks = splitDiscordText(payload);
            const first = await message.reply(chunks[0]);
            for (let i = 1; i < chunks.length; i += 1) {
              if ('send' in message.channel) {
                await message.channel.send(chunks[i]);
              }
            }
            return first;
          }
          return message.reply(payload as never);
        },
        followUp: sendChannelFollowUp,
        sendTyping: async () => {
          if ('sendTyping' in message.channel) {
            await message.channel.sendTyping();
          }
        },
      });
      recordCommandUsage(cmd.name);
      logActivity(
        'info',
        'command',
        `Executed '${prefix}${cmd.name}' by ${message.author.tag} in ${message.guild?.name || 'DM'}`
      );
      emitStatus();
    } catch (err) {
      const errMsg = redactSecrets(err instanceof Error ? err.message : String(err));
      logActivity('error', 'command', `Error executing '${prefix}${cmd.name}': ${errMsg}`, err);
      await message.reply(`Command error: ${errMsg}`).catch(() => {});
    }
  });

  client.on('interactionCreate', async (interaction: Interaction) => {
    if (!interaction.isChatInputCommand()) return;
    const cfg = getSafeBotConfig();
    const cmd = findCommandByNameOrAlias(interaction.commandName);
    if (!cmd) return;

    if (!isCommandEnabled(cmd.name)) {
      await interaction.reply({
        content: `Command \`/${cmd.name}\` is currently disabled.`,
        ephemeral: true,
      });
      return;
    }

    const argPrompt =
      interaction.options.getString('prompt') ||
      interaction.options.getString('command') ||
      interaction.options.getString('text') ||
      interaction.options.getString('question') ||
      interaction.options.getString('message') ||
      interaction.options.getString('input');
    const args = argPrompt ? argPrompt.split(/\s+/) : [];
    let deferred = false;

    const sendSlashReply = async (payload: ReplyPayload) => {
      if (typeof payload === 'string') {
        const chunks = splitDiscordText(payload);
        const firstPayload = chunks[0];
        let sentMsg: unknown;
        if (deferred || interaction.deferred || interaction.replied) {
          sentMsg = await interaction.editReply(firstPayload);
        } else {
          await interaction.reply(firstPayload);
          sentMsg = await interaction.fetchReply().catch(() => null);
        }
        for (let i = 1; i < chunks.length; i += 1) {
          await interaction.followUp(chunks[i]);
        }
        return sentMsg;
      }

      if (deferred || interaction.deferred || interaction.replied) {
        return interaction.editReply(payload as never);
      }
      await interaction.reply(payload as never);
      return interaction.fetchReply().catch(() => null);
    };

    const perms = interaction.memberPermissions;
    const hasManageGuild = Boolean(
      perms?.has(PermissionsBitField.Flags.ManageGuild) || perms?.has(PermissionsBitField.Flags.Administrator)
    );
    const hasManageMessages = Boolean(hasManageGuild || perms?.has(PermissionsBitField.Flags.ManageMessages));

    try {
      await cmd.module.execute({
        args,
        isInteraction: true,
        message: null,
        interaction,
        author: interaction.user,
        member: interaction.member,
        guild: interaction.guild,
        channel: interaction.channel,
        authorId: interaction.user.id,
        authorTag: interaction.user.tag,
        channelId: interaction.channelId,
        guildId: interaction.guildId,
        hasManageGuild,
        hasManageMessages,
        client,
        botConfig: cfg,
        botStatus: buildLiveStatusSnapshot(client),
        commands: getPublicCommandSummaries(),
        aiService: { chat: generateAIReply },
        clearDiscordConversation,
        ...buildWelcomeHelper(cfg),
        reply: sendSlashReply,
        followUp: async (payload: ReplyPayload) => {
          if (typeof payload === 'string') {
            const chunks = splitDiscordText(payload);
            let lastSent: unknown;
            for (const chunk of chunks) {
              lastSent = await interaction.followUp(chunk);
            }
            return lastSent;
          }
          return interaction.followUp(payload as never);
        },
        sendTyping: async () => {
          if (!interaction.deferred && !interaction.replied) {
            await interaction.deferReply();
            deferred = true;
          }
        },
      });
      recordCommandUsage(cmd.name);
      logActivity('info', 'command', `Executed slash '/${cmd.name}' by ${interaction.user.tag}`);
      emitStatus();
    } catch (err) {
      const errMsg = redactSecrets(err instanceof Error ? err.message : String(err));
      logActivity('error', 'command', `Slash '/${cmd.name}' failed: ${errMsg}`, err);
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(`Command error: ${errMsg}`).catch(() => {});
      } else {
        await interaction.reply({ content: `Command error: ${errMsg}`, ephemeral: true }).catch(() => {});
      }
    }
  });
}
