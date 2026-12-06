import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  ActivityType,
  ApplicationCommandOptionType,
  AttachmentBuilder,
  ChannelType,
  PermissionsBitField,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Client,
  type Guild,
  type GuildMember,
  type Interaction,
  type Message,
  type TextBasedChannel,
  type User,
} from 'discord.js';
import { db } from '../config/database.ts';
import { validateOutboundEndpoint } from '../middleware/validation.ts';
import { clearDiscordConversation, generateAIReply, type AIImageInput } from '../services/aiService.ts';
import { redactSecrets } from '../services/credentialService.ts';
import { logActivity } from '../services/logService.ts';
import {
  buildRulesEmbedPayload,
  getModerationRules,
  getUserNsfwOffenseCount,
  getUserStrike,
  moderateDiscordMessage,
  recordNsfwSlashIncident,
  resetUserStrike,
  scanImageBufferWithSacredAI,
} from '../services/moderationService.ts';
import {
  awardMessageXp,
  buildRolePanelPayload,
  buildTicketPanelPayload,
  checkAntiSpamAndLinks,
  checkRaidOnMemberJoin,
  createGiveaway,
  getLeaderboard,
  getUserRank,
  handleCommunityButtonInteraction,
  listRolePanels,
} from '../services/communityService.ts';
import {
  buildStrangerPanelPayload,
  getStrangerStats,
  getUserStrangerState,
  handleStrangerButtonInteraction,
  handleStrangerDmMessage,
  joinStrangerQueue,
  leaveStrangerChat,
  nextStranger,
} from '../services/strangerService.ts';
import {
  addAutoResponder,
  buildConfessionPanelPayload,
  buildVerifyPanelPayload,
  checkAutoRespondersOnMessage,
  createReminder,
  createSuggestion,
  deleteAutoResponderByTrigger,
  deleteReminder,
  getVerifyConfig,
  handleAfkOnMessage,
  handleExtrasButtonInteraction,
  handleExtrasModalInteraction,
  listAutoResponders,
  listReminders,
  parseDurationToMs,
  setAfkStatus,
  setServerVerificationLock,
  submitConfession,
  updateConfessionConfig,
  updateSuggestionConfig,
  updateVerifyConfig,
} from '../services/extrasService.ts';
import {
  buildApplyModal,
  buildApplyPanelPayload,
  formatDurationCompact,
  getSuiteConfig,
  getUserVoiceTime,
  getUserVouches,
  getVoiceTimeLeaderboard,
  getVouchLeaderboard,
  giveVouch,
  handleBoosterMemberUpdate,
  handleSuiteButtonInteraction,
  handleSuiteMessageCreate,
  handleSuiteModalInteraction,
  handleSuiteVoiceStateUpdate,
  sendTestBoosterAlert,
  submitMemberReport,
  toggleChannelRule,
  updateSuiteConfig,
} from '../services/communitySuiteService.ts';
import {
  addModNote,
  buildEmbedModal,
  cacheGuildInvites,
  deleteModNote,
  getInviteLeaderboard,
  getServerToolsConfig,
  getUserInviteStats,
  handleAutoReactMessage,
  handleAutoRoleOnJoin,
  handleGhostPingDelete,
  handleGoodbyeMemberRemove,
  handleInviteMemberJoin,
  handleServerToolsModalInteraction,
  listModNotes,
  parseEmojiInput,
  removeAutoReactChannel,
  removeCachedInvite,
  sendCustomEmbed,
  sendTestGoodbyeAlert,
  setAutoReactChannel,
  updateCachedInvite,
  updateServerToolsConfig,
  warmAllGuildInvites,
} from '../services/serverToolsService.ts';
import { botRuntime } from './client.ts';
import {
  findCommandByNameOrAlias,
  getPublicCommandSummaries,
  isCommandAdminOnly,
  isCommandEnabled,
  recordCommandUsage,
  type SlashOptionSpec,
} from './loader.ts';

interface BotConfigRow {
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
}

type ReplyPayload =
  | string
  | {
      content?: string;
      embeds?: Array<Record<string, unknown>>;
      files?: unknown[];
      ephemeral?: boolean;
    };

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

export function isAdminDiscordUser(userId: string, adminUserIdsRaw: string): boolean {
  if (!userId || !adminUserIdsRaw) return false;
  const allowed = adminUserIdsRaw
    .split(/[\s,]+/)
    .map((id) => id.trim())
    .filter(Boolean);
  return allowed.includes(userId);
}

export function getSafeBotConfig(): BotConfigRow {
  return db
    .prepare(
      `SELECT bot_name, prefix, allow_no_prefix, application_id, ai_provider, auto_reconnect,
              respond_to_mentions, message_content_intent, server_members_intent,
              welcome_enabled, welcome_channel_id, welcome_message, welcome_dm_enabled,
              welcome_video_url, status_text, admin_user_ids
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

const WELCOME_CACHE_DIR = path.resolve(process.cwd(), 'data', 'cache');
const MAX_WELCOME_VIDEO_BYTES = 24 * 1024 * 1024;
const ALLOWED_VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov'] as const;
const inFlightVideoDownloads = new Map<string, Promise<string | null>>();

export function normalizeWelcomeVideoUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host === 'drive.google.com' || host.endsWith('.drive.google.com')) {
      const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
      if (fileMatch?.[1]) {
        return `https://drive.google.com/uc?export=download&id=${fileMatch[1]}`;
      }
      const idParam = parsed.searchParams.get('id');
      if (idParam && /^[a-zA-Z0-9_-]+$/.test(idParam)) {
        return `https://drive.google.com/uc?export=download&id=${idParam}`;
      }
    }
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

async function fetchWithValidatedRedirects(initialUrl: string, timeoutMs = 25000): Promise<Response> {
  let currentUrl = initialUrl;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop < 6; hop += 1) {
      const check = validateOutboundEndpoint(currentUrl);
      if (!check.valid) {
        throw new Error(check.error || 'Blocked welcome video URL.');
      }

      const res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; SacredBot/1.0)',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) {
          throw new Error(`Redirect (${res.status}) missing Location header.`);
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      return res;
    }
    throw new Error('Too many redirects while downloading welcome video.');
  } finally {
    clearTimeout(timer);
  }
}

function inferVideoExt(contentType: string | null, url: string): (typeof ALLOWED_VIDEO_EXTENSIONS)[number] {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('webm')) return 'webm';
  if (ct.includes('quicktime') || ct.includes('mov')) return 'mov';
  if (ct.includes('mp4')) return 'mp4';
  const lowerUrl = url.toLowerCase();
  if (lowerUrl.includes('.webm')) return 'webm';
  if (lowerUrl.includes('.mov')) return 'mov';
  return 'mp4';
}

function extractDriveConfirmUrl(html: string, fallbackUrl: string): string | null {
  const actionMatch = html.match(/action="(https:\/\/drive\.usercontent\.google\.com\/download[^"]*)"/i);
  if (actionMatch?.[1]) {
    const base = new URL(actionMatch[1].replace(/&amp;/g, '&'));
    const inputRegex = /<input[^>]+type="hidden"[^>]+name="([^"]+)"[^>]+value="([^"]*)"/gi;
    let match: RegExpExecArray | null;
    while ((match = inputRegex.exec(html)) !== null) {
      base.searchParams.set(match[1], match[2]);
    }
    return base.toString();
  }

  const hrefMatch = html.match(/href="([^"]*export=download[^"]*confirm=[^"]+)"/i);
  if (hrefMatch?.[1]) {
    return new URL(hrefMatch[1].replace(/&amp;/g, '&'), fallbackUrl).toString();
  }
  return null;
}

async function readResponseWithLimit(res: Response, maxBytes: number): Promise<Buffer> {
  const contentLen = Number(res.headers.get('content-length') || 0);
  if (contentLen > maxBytes) {
    throw new Error(`Welcome video exceeds ${(maxBytes / (1024 * 1024)).toFixed(0)} MB Discord limit.`);
  }
  if (!res.body) {
    const ab = await res.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      throw new Error(`Welcome video exceeds ${(maxBytes / (1024 * 1024)).toFixed(0)} MB Discord limit.`);
    }
    return Buffer.from(ab);
  }

  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error(`Welcome video exceeds ${(maxBytes / (1024 * 1024)).toFixed(0)} MB Discord limit.`);
      }
      chunks.push(Buffer.from(value));
    }
  }
  return Buffer.concat(chunks, total);
}

async function ensureCachedWelcomeVideo(rawVideoUrl: string): Promise<string | null> {
  const normalized = normalizeWelcomeVideoUrl(rawVideoUrl);
  if (!normalized) return null;

  const validation = validateOutboundEndpoint(normalized);
  if (!validation.valid) {
    logActivity('warn', 'bot', `Skipped invalid welcome video URL: ${validation.error || 'Invalid URL'}`);
    return null;
  }

  if (!fs.existsSync(WELCOME_CACHE_DIR)) {
    fs.mkdirSync(WELCOME_CACHE_DIR, { recursive: true, mode: 0o700 });
  }

  const hash = crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 24);
  for (const ext of ALLOWED_VIDEO_EXTENSIONS) {
    const candidate = path.join(WELCOME_CACHE_DIR, `welcome-${hash}.${ext}`);
    try {
      const stat = fs.statSync(candidate);
      if (stat.isFile() && stat.size > 0 && stat.size <= MAX_WELCOME_VIDEO_BYTES) {
        return candidate;
      }
    } catch {
      // cache miss
    }
  }

  const existingPromise = inFlightVideoDownloads.get(hash);
  if (existingPromise) {
    return existingPromise;
  }

  const downloadPromise = (async () => {
    try {
      let res = await fetchWithValidatedRedirects(normalized);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} downloading welcome video`);
      }

      let contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) {
        const html = await res.text();
        const confirmUrl = extractDriveConfirmUrl(html, normalized);
        if (!confirmUrl) {
          throw new Error('Video URL returned an HTML page instead of a direct video stream.');
        }
        res = await fetchWithValidatedRedirects(confirmUrl);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} downloading confirmed Google Drive video`);
        }
        contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('text/html')) {
          throw new Error('Google Drive returned HTML instead of video file. Check sharing permissions (Anyone with the link).');
        }
      }

      if (
        contentType &&
        !contentType.startsWith('video/') &&
        !contentType.includes('octet-stream')
      ) {
        throw new Error(`Unsupported welcome media content-type: ${contentType}`);
      }

      const buf = await readResponseWithLimit(res, MAX_WELCOME_VIDEO_BYTES);
      if (buf.byteLength === 0) {
        throw new Error('Downloaded welcome video file was empty.');
      }

      const ext = inferVideoExt(contentType, normalized);
      const finalPath = path.join(WELCOME_CACHE_DIR, `welcome-${hash}.${ext}`);
      const tmpPath = `${finalPath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, buf);
      fs.renameSync(tmpPath, finalPath);
      logActivity(
        'info',
        'bot',
        `Cached welcome video (${(buf.byteLength / (1024 * 1024)).toFixed(2)} MB) as welcome.${ext}`
      );
      return finalPath;
    } catch (err) {
      logActivity(
        'warn',
        'bot',
        `Welcome video attachment skipped: ${err instanceof Error ? err.message : String(err)}`
      );
      return null;
    } finally {
      inFlightVideoDownloads.delete(hash);
    }
  })();

  inFlightVideoDownloads.set(hash, downloadPromise);
  return downloadPromise;
}

export async function resolveWelcomeVideoAttachment(rawVideoUrl?: string): Promise<AttachmentBuilder | null> {
  if (!rawVideoUrl || !rawVideoUrl.trim()) return null;
  const cachedPath = await ensureCachedWelcomeVideo(rawVideoUrl);
  if (!cachedPath) return null;
  const ext = path.extname(cachedPath).replace('.', '') || 'mp4';
  return new AttachmentBuilder(cachedPath, { name: `welcome.${ext}` });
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
  const displayName = user.globalName || user.username;
  const description = formatWelcomeTemplate(customMessage || '', {
    userMention: `<@${user.id}>`,
    username: displayName,
    serverName,
    memberCount,
  });

  const avatarUrl = user.displayAvatarURL({ size: 256 });
  const guildIcon = guild?.iconURL({ size: 128 }) || undefined;
  const createdTs = Math.floor(user.createdTimestamp / 1000);

  return {
    content: `👋 **Welcome to ${serverName}, <@${user.id}>!**`,
    embeds: [
      {
        color: 0x0084ff,
        author: {
          name: `${serverName} • Welcome Reception`,
          icon_url: guildIcon,
        },
        title: `🎉 Hey ${displayName}, welcome to the community!`,
        description: `${description}\n\n─────────────\n📌 **Quick Start**\n• Say hello in chat and meet everyone!\n• Type \`/help\` or \`help\` to see available commands.`,
        thumbnail: { url: avatarUrl },
        fields: [
          {
            name: '👤 Member',
            value: `<@${user.id}>\n\`@${user.username}\``,
            inline: true,
          },
          {
            name: '🏷️ Member #',
            value: `**#${memberCount}**`,
            inline: true,
          },
          {
            name: '📅 Account Created',
            value: `<t:${createdTs}:R>`,
            inline: true,
          },
        ],
        footer: {
          text: `${botName || 'Sacred AI'} • Enjoy your stay in ${serverName}`,
          icon_url: guildIcon,
        },
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

export async function buildWelcomeSequencePayloads(params: {
  user: User;
  guild?: Guild | null;
  customMessage?: string;
  botName?: string;
  videoUrl?: string;
}) {
  const cardPayload = buildWelcomeEmbedPayload(params);
  const videoAttachment = await resolveWelcomeVideoAttachment(params.videoUrl);
  return {
    cardPayload,
    videoPayload: videoAttachment ? { files: [videoAttachment] } : null,
  };
}

export async function buildWelcomeMessagePayload(params: {
  user: User;
  guild?: Guild | null;
  customMessage?: string;
  botName?: string;
  videoUrl?: string;
}) {
  const basePayload = buildWelcomeEmbedPayload(params);
  const videoAttachment = await resolveWelcomeVideoAttachment(params.videoUrl);
  if (videoAttachment) {
    return {
      ...basePayload,
      files: [videoAttachment],
    };
  }
  return basePayload;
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
  if (spec.type === 'role') {
    builder.addRoleOption((opt) => opt.setName(optName).setDescription(optDesc).setRequired(req));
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
  if (spec.type === 'attachment') {
    builder.addAttachmentOption((opt) => opt.setName(optName).setDescription(optDesc).setRequired(req));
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

const DISCORD_IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp)(\?|$)/i;
const MAX_DISCORD_AI_IMAGES = 3;
const MAX_DISCORD_IMAGE_BYTES = 10 * 1024 * 1024;

function hasDiscordImageCandidates(message: Message): boolean {
  if (message.attachments.size > 0 || message.embeds.length > 0 || message.reference?.messageId) {
    return true;
  }
  const urls = (message.content || '').match(/https?:\/\/[^\s<>]+/gi) || [];
  return urls.some((u) => DISCORD_IMAGE_EXT_RE.test(u));
}

async function fetchDiscordImageInput(
  url: string,
  mimeHint = 'image/png',
  filename?: string
): Promise<AIImageInput | null> {
  const cleanUrl = (url || '').trim();
  if (!cleanUrl) return null;
  const check = validateOutboundEndpoint(cleanUrl);
  if (!check.valid) return null;

  try {
    const res = await fetch(cleanUrl, {
      method: 'GET',
      signal: AbortSignal.timeout(12000),
      headers: { 'User-Agent': 'SacredDiscordBot/1.0' },
    });
    if (!res.ok) return { url: cleanUrl, mimeType: mimeHint, filename };

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct && !ct.startsWith('image/') && !ct.includes('octet-stream')) {
      return null;
    }

    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_DISCORD_IMAGE_BYTES) return null;

    const ab = await res.arrayBuffer();
    if (ab.byteLength === 0 || ab.byteLength > MAX_DISCORD_IMAGE_BYTES) return null;

    const resolvedMime = ct.startsWith('image/') ? ct.split(';')[0] : mimeHint;
    return {
      url: cleanUrl,
      base64: Buffer.from(ab).toString('base64'),
      mimeType: resolvedMime,
      filename,
    };
  } catch {
    return { url: cleanUrl, mimeType: mimeHint, filename };
  }
}

function collectImageCandidatesFromMessage(msg: Message): Array<{ url: string; mimeHint: string; filename?: string }> {
  const candidates: Array<{ url: string; mimeHint: string; filename?: string }> = [];
  const seen = new Set<string>();

  const add = (url?: string | null, mimeHint = 'image/png', filename?: string) => {
    const clean = (url || '').trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    candidates.push({ url: clean, mimeHint, filename });
  };

  msg.attachments.forEach((att) => {
    const ct = (att.contentType || '').toLowerCase();
    if (ct.startsWith('image/') || DISCORD_IMAGE_EXT_RE.test(att.name || att.url || '')) {
      add(att.url || att.proxyURL, ct || 'image/png', att.name || undefined);
    }
  });

  msg.embeds.forEach((emb) => {
    if (emb.image?.url) add(emb.image.url, 'image/png');
    if (emb.thumbnail?.url) add(emb.thumbnail.url, 'image/png');
  });

  const urlMatches = (msg.content || '').match(/https?:\/\/[^\s<>]+/gi) || [];
  for (const url of urlMatches) {
    if (DISCORD_IMAGE_EXT_RE.test(url)) {
      add(url, 'image/png');
    }
  }

  return candidates;
}

async function extractImagesFromDiscordMessage(message: Message): Promise<AIImageInput[]> {
  let candidates = collectImageCandidatesFromMessage(message);

  // If the user replied to an image message (e.g. replying "gpt what image is this"), include its image(s)
  if (candidates.length === 0 && message.reference?.messageId && 'messages' in message.channel) {
    const refMsg = await message.channel.messages.fetch(message.reference.messageId).catch(() => null);
    if (refMsg) {
      candidates = collectImageCandidatesFromMessage(refMsg);
    }
  }

  if (candidates.length === 0) return [];

  const outputs: AIImageInput[] = [];
  for (const item of candidates.slice(0, MAX_DISCORD_AI_IMAGES)) {
    const downloaded = await fetchDiscordImageInput(item.url, item.mimeHint, item.filename);
    if (downloaded) {
      outputs.push(downloaded);
    }
  }
  return outputs;
}

async function extractImagesFromInteraction(interaction: ChatInputCommandInteraction): Promise<AIImageInput[]> {
  const attachments = interaction.options.data
    .filter((opt) => opt.type === ApplicationCommandOptionType.Attachment && opt.attachment)
    .map((opt) => opt.attachment!);

  if (attachments.length === 0) return [];

  const outputs: AIImageInput[] = [];
  for (const att of attachments.slice(0, MAX_DISCORD_AI_IMAGES)) {
    const ct = (att.contentType || '').toLowerCase();
    if (!ct.startsWith('image/') && !DISCORD_IMAGE_EXT_RE.test(att.name || att.url || '')) {
      continue;
    }
    const downloaded = await fetchDiscordImageInput(
      att.url || att.proxyURL,
      ct || 'image/png',
      att.name || undefined
    );
    if (downloaded) {
      outputs.push(downloaded);
    }
  }
  return outputs;
}

async function syncSlashCommands(client: Client, cfg: BotConfigRow): Promise<void> {
  if (!client.user) return;
  try {
    const commands = getPublicCommandSummaries().filter((c) => c.enabled);
    const slashPayload = commands.slice(0, 100).map((cmd) => {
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
    warmAllGuildInvites(readyClient).catch(() => {});
  });

  client.on('guildCreate', (guild) => {
    logActivity('success', 'bot', `Bot joined Discord server '${guild.name}' (${guild.memberCount || 0} members)`);
    cacheGuildInvites(guild).catch(() => {});
    emitStatus();
  });

  client.on('guildDelete', (guild) => {
    logActivity('info', 'bot', `Bot removed from Discord server '${guild.name || guild.id}'`);
    emitStatus();
  });

  client.on('inviteCreate', (invite) => {
    if (!invite.guild) return;
    updateCachedInvite(
      invite.guild.id,
      invite.code,
      invite.uses ?? 0,
      invite.inviter?.id || '',
      invite.inviter?.username || 'Unknown'
    );
  });

  client.on('inviteDelete', (invite) => {
    if (!invite.guild) return;
    removeCachedInvite(invite.guild.id, invite.code);
  });

  client.on('guildMemberAdd', async (member) => {
    try {
      handleAutoRoleOnJoin(member).catch((err) => {
        logActivity('warn', 'bot', 'Auto-role on join error', err);
      });
      if (member.user.bot) return;
      const raidCheck = await checkRaidOnMemberJoin(member);
      if (raidCheck.blocked) return;
      handleInviteMemberJoin(member).catch((err) => {
        logActivity('warn', 'bot', 'Invite tracker join error', err);
      });
      const cfg = getSafeBotConfig();
      if (!cfg.welcome_enabled) return;

      const channel = resolveWelcomeChannelForGuild(member.guild, cfg.welcome_channel_id);
      const { cardPayload, videoPayload } = await buildWelcomeSequencePayloads({
        user: member.user,
        guild: member.guild,
        customMessage: cfg.welcome_message,
        botName: cfg.bot_name,
        videoUrl: cfg.welcome_video_url,
      });

      if (channel) {
        await channel.send(cardPayload);
        if (videoPayload) {
          await channel.send(videoPayload);
        }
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
        await member.send(cardPayload).catch(() => {});
        if (videoPayload) {
          await member.send(videoPayload).catch(() => {});
        }
      }
    } catch (err) {
      logActivity('error', 'bot', `Auto-welcome failed for ${member.user?.tag || 'member'}`, err);
    }
  });

  client.on('guildMemberUpdate', async (oldMember, newMember) => {
    try {
      await handleBoosterMemberUpdate(oldMember, newMember);
    } catch (err) {
      logActivity('warn', 'bot', 'Booster thank-you handler error', err);
    }
  });

  client.on('voiceStateUpdate', (oldState, newState) => {
    try {
      handleSuiteVoiceStateUpdate(oldState, newState);
    } catch (err) {
      logActivity('warn', 'bot', 'Voice time tracker error', err);
    }
  });

  client.on('guildMemberRemove', async (member) => {
    try {
      await handleGoodbyeMemberRemove(member);
    } catch (err) {
      logActivity('warn', 'bot', 'Goodbye handler error', err);
    }
  });

  client.on('messageDelete', async (message) => {
    try {
      await handleGhostPingDelete(message);
    } catch (err) {
      logActivity('warn', 'bot', 'Ghost ping detector error', err);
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
    buildWelcomeSequencePayloads: (user: User, guild?: Guild | null, customMessage?: string, videoUrlOverride?: string) =>
      buildWelcomeSequencePayloads({
        user,
        guild,
        customMessage: customMessage ?? cfg.welcome_message,
        botName: cfg.bot_name,
        videoUrl: videoUrlOverride !== undefined ? videoUrlOverride : cfg.welcome_video_url,
      }),
    buildWelcomeMessagePayload: (user: User, guild?: Guild | null, customMessage?: string, videoUrlOverride?: string) =>
      buildWelcomeMessagePayload({
        user,
        guild,
        customMessage: customMessage ?? cfg.welcome_message,
        botName: cfg.bot_name,
        videoUrl: videoUrlOverride !== undefined ? videoUrlOverride : cfg.welcome_video_url,
      }),
    updateWelcomeConfig: (updates: {
      welcome_enabled?: boolean;
      welcome_channel_id?: string;
      welcome_message?: string;
      welcome_dm_enabled?: boolean;
      welcome_video_url?: string;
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

      let nextVideoUrl = current.welcome_video_url;
      if (typeof updates.welcome_video_url === 'string') {
        const cleanUrl = updates.welcome_video_url.trim().slice(0, 1000);
        if (cleanUrl) {
          const check = validateOutboundEndpoint(cleanUrl);
          if (!check.valid) {
            throw new Error(check.error || 'Invalid welcome video URL.');
          }
        }
        nextVideoUrl = cleanUrl;
      }

      db.prepare(`
        UPDATE bot_config
        SET welcome_enabled = ?, welcome_channel_id = ?, welcome_message = ?, welcome_dm_enabled = ?, welcome_video_url = ?, updated_at = datetime('now')
        WHERE id = 1
      `).run(nextEnabled, nextChannel, nextMsg, nextDm, nextVideoUrl);
      emitStatus();
      return getSafeBotConfig();
    },
  });

  client.on('messageCreate', async (message: Message) => {
    if (message.author.bot) return;
    const cfg = getSafeBotConfig();

    try {
      const modResult = await moderateDiscordMessage(message, {
        adminUserIdsRaw: cfg.admin_user_ids,
      });
      if (modResult.handled) return;

      const shieldBlocked = await checkAntiSpamAndLinks(message, cfg.admin_user_ids);
      if (shieldBlocked) return;
    } catch (modErr) {
      logActivity('warn', 'bot', 'Moderation check error on messageCreate', modErr);
    }

    awardMessageXp(message).catch((xpErr) => {
      logActivity('warn', 'bot', 'XP award error', xpErr);
    });

    const configuredPrefix = (cfg.prefix ?? '').trim();
    const allowNoPrefix = Boolean(cfg.allow_no_prefix ?? 1) || configuredPrefix === '';

    if (!message.guildId) {
      try {
        const handledByStranger = await handleStrangerDmMessage(message, configuredPrefix);
        if (handledByStranger) return;
      } catch (strangerErr) {
        logActivity('warn', 'bot', 'Stranger chat DM relay error', strangerErr);
      }
    } else {
      handleAfkOnMessage(message, configuredPrefix).catch((afkErr) => {
        logActivity('warn', 'bot', 'AFK handler error', afkErr);
      });

      try {
        const suiteConsumed = await handleSuiteMessageCreate(message, cfg.admin_user_ids);
        if (suiteConsumed) return;
      } catch (suiteErr) {
        logActivity('warn', 'bot', 'Community suite message handler error', suiteErr);
      }

      handleAutoReactMessage(message).catch((reactErr) => {
        logActivity('warn', 'bot', 'Auto-react handler error', reactErr);
      });
    }

    const botMention = client.user ? `<@${client.user.id}>` : '';
    const botNickMention = client.user ? `<@!${client.user.id}>` : '';
    const isMention =
      cfg.respond_to_mentions &&
      client.user &&
      (message.content.startsWith(botMention) || message.content.startsWith(botNickMention));
    const startsWithPrefix = Boolean(configuredPrefix) && message.content.startsWith(configuredPrefix);

    if (isMention && !startsWithPrefix) {
      const cleanPrompt = message.content
        .replace(botMention, '')
        .replace(botNickMention, '')
        .trim();
      const images = hasDiscordImageCandidates(message)
        ? await extractImagesFromDiscordMessage(message)
        : [];

      if (!cleanPrompt && images.length === 0) {
        const helpHint = configuredPrefix ? `${configuredPrefix}help` : 'help';
        await message.reply(`Hi! Type \`${helpHint}\` or \`/help\` to see available commands, or use \`/sacred\` or \`/gpt\` to chat.`);
        return;
      }

      const effectivePrompt =
        cleanPrompt || 'Identify and describe everything visible in this attached image clearly.';

      try {
        if ('sendTyping' in message.channel) {
          await message.channel.sendTyping();
        }
        const scope = `${message.guildId || 'dm'}:${message.channelId}:${message.author.id}`;
        const result = await generateAIReply({
          source: 'discord',
          channelOrUserId: scope,
          title: `Discord · ${message.author.tag}`,
          prompt: effectivePrompt,
          images,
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

    let rawBody = '';
    let usedPrefix = '';
    if (startsWithPrefix) {
      usedPrefix = configuredPrefix;
      rawBody = message.content.slice(configuredPrefix.length).trim();
    } else if (allowNoPrefix && !message.content.startsWith('/')) {
      usedPrefix = '';
      rawBody = message.content.trim();
    } else {
      return;
    }

    if (!rawBody) return;

    const parts = rawBody.split(/\s+/);
    const cmdName = parts.shift()?.toLowerCase() || '';
    const args = parts;

    const cmd = findCommandByNameOrAlias(cmdName);
    if (!cmd) {
      if (message.guildId) {
        checkAutoRespondersOnMessage(message, configuredPrefix).catch((arErr) => {
          logActivity('warn', 'bot', 'Auto-responder error', arErr);
        });
      }
      return;
    }

    if (!isCommandEnabled(cmd.name)) {
      await message.reply(`Command \`${usedPrefix}${cmd.name}\` is currently disabled by the bot owner.`);
      return;
    }

    const isAdmin = isAdminDiscordUser(message.author.id, cfg.admin_user_ids);
    if (isCommandAdminOnly(cmd.name) && !isAdmin) {
      await message.reply(
        `Access denied: \`${usedPrefix}${cmd.name}\` is restricted to configured bot admins only.`
      );
      logActivity(
        'warn',
        'command',
        `Blocked non-admin ${message.author.tag} (${message.author.id}) from '${usedPrefix}${cmd.name}'`
      );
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

    const commandImages =
      cmd.category === 'ai' && hasDiscordImageCandidates(message)
        ? await extractImagesFromDiscordMessage(message)
        : [];

    try {
      await cmd.module.execute({
        args,
        images: commandImages,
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
        isAdmin,
        hasManageGuild,
        hasManageMessages,
        client,
        botConfig: cfg,
        botStatus: buildLiveStatusSnapshot(client),
        commands: getPublicCommandSummaries(),
        aiService: { chat: generateAIReply },
        clearDiscordConversation,
        moderation: {
          getRules: getModerationRules,
          buildRulesEmbedPayload,
          getUserStrike,
          resetUserStrike,
        },
        community: {
          getUserRank,
          getLeaderboard,
          listRolePanels,
          buildRolePanelPayload,
          buildTicketPanelPayload,
          createGiveaway: (p: {
            channel_id: string;
            prize: string;
            description?: string;
            duration_minutes: number;
            winner_count?: number;
            host_tag?: string;
          }) => createGiveaway(client, p),
        },
        stranger: {
          join: (userId: string, guildId?: string) => joinStrangerQueue(client, userId, guildId || ''),
          next: (userId: string, guildId?: string) => nextStranger(client, userId, guildId || ''),
          leave: (userId: string) => leaveStrangerChat(client, userId, false),
          getStats: getStrangerStats,
          getState: getUserStrangerState,
          buildPanelPayload: buildStrangerPanelPayload,
        },
        extras: {
          setAfk: setAfkStatus,
          buildConfessionPanel: buildConfessionPanelPayload,
          updateConfessionConfig,
          submitConfession: (p: { guildId: string; fallbackChannelId: string; authorId: string; content: string }) =>
            submitConfession(client, p),
          listAutoResponders,
          addAutoResponder,
          removeAutoResponderByTrigger: deleteAutoResponderByTrigger,
          getVerifyConfig,
          updateVerifyConfig: (patch: Parameters<typeof updateVerifyConfig>[0]) =>
            updateVerifyConfig(patch, client),
          buildVerifyPanel: buildVerifyPanelPayload,
          setServerVerificationLock: (channelId: string, lock: boolean) =>
            setServerVerificationLock(client, channelId, lock),
          updateSuggestionConfig,
          createSuggestion: (p: {
            guildId: string;
            fallbackChannelId: string;
            authorId: string;
            authorTag: string;
            content: string;
          }) => createSuggestion(client, p),
          listReminders,
          createReminder,
          deleteReminder,
          parseDuration: parseDurationToMs,
        },
        suite: {
          getConfig: getSuiteConfig,
          updateConfig: updateSuiteConfig,
          toggleChannelRule,
          submitReport: (p: {
            guildId: string;
            channelId: string;
            reporterId: string;
            reporterTag: string;
            targetId: string;
            targetTag: string;
            reason: string;
          }) => submitMemberReport(client, p),
          buildApplyPanel: buildApplyPanelPayload,
          buildApplyModal,
          giveVouch,
          getUserVouches,
          getVouchLeaderboard,
          getUserVoiceTime,
          getVoiceTimeLeaderboard,
          formatDuration: formatDurationCompact,
          sendTestBooster: (channelId: string) => sendTestBoosterAlert(client, channelId),
        },
        tools: {
          getConfig: getServerToolsConfig,
          updateConfig: (patch: Parameters<typeof updateServerToolsConfig>[0]) =>
            updateServerToolsConfig(patch, client),
          sendTestGoodbye: (channelId: string) => sendTestGoodbyeAlert(client, channelId),
          getUserInvites: getUserInviteStats,
          getInviteLeaderboard,
          parseEmojis: parseEmojiInput,
          setAutoReact: setAutoReactChannel,
          removeAutoReact: removeAutoReactChannel,
          buildEmbedModal,
          sendEmbed: (p: {
            channelId: string;
            title: string;
            description: string;
            color?: string;
            footer?: string;
            imageUrl?: string;
          }) => sendCustomEmbed(client, p),
          addModNote,
          listModNotes,
          deleteModNote,
        },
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
        `Executed '${usedPrefix}${cmd.name}' by ${message.author.tag} in ${message.guild?.name || 'DM'}`
      );
      emitStatus();
    } catch (err) {
      const errMsg = redactSecrets(err instanceof Error ? err.message : String(err));
      logActivity('error', 'command', `Error executing '${usedPrefix}${cmd.name}': ${errMsg}`, err);
      await message.reply(`Command error: ${errMsg}`).catch(() => {});
    }
  });

  client.on('messageUpdate', async (_oldMessage, newMessage) => {
    try {
      if (newMessage.author?.bot) return;
      const cfg = getSafeBotConfig();
      await moderateDiscordMessage(newMessage, {
        isEdit: true,
        adminUserIdsRaw: cfg.admin_user_ids,
      });
    } catch (modErr) {
      logActivity('warn', 'bot', 'Moderation check error on messageUpdate', modErr);
    }
  });

  client.on('interactionCreate', async (interaction: Interaction) => {
    if (interaction.isModalSubmit()) {
      try {
        const handledExtras = await handleExtrasModalInteraction(interaction);
        if (!handledExtras) {
          const handledSuite = await handleSuiteModalInteraction(interaction);
          if (!handledSuite) {
            await handleServerToolsModalInteraction(interaction);
          }
        }
      } catch (modalErr) {
        logActivity('warn', 'bot', 'Modal submit failed', modalErr);
        if (!interaction.replied && !interaction.deferred) {
          await interaction
            .reply({ content: 'Something went wrong processing that form.', ephemeral: true })
            .catch(() => {});
        }
      }
      return;
    }
    if (interaction.isButton()) {
      try {
        const cfgForBtn = getSafeBotConfig();
        const handledStranger = await handleStrangerButtonInteraction(interaction);
        if (!handledStranger) {
          const handledExtras = await handleExtrasButtonInteraction(
            interaction,
            cfgForBtn.admin_user_ids
          );
          if (!handledExtras) {
            const handledSuite = await handleSuiteButtonInteraction(
              interaction,
              cfgForBtn.admin_user_ids
            );
            if (!handledSuite) {
              await handleCommunityButtonInteraction(interaction);
            }
          }
        }
      } catch (btnErr) {
        logActivity('warn', 'bot', 'Button interaction failed', btnErr);
        if (!interaction.replied && !interaction.deferred) {
          await interaction.reply({ content: 'Something went wrong processing that button.', ephemeral: true }).catch(() => {});
        }
      }
      return;
    }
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

    const isAdmin = isAdminDiscordUser(interaction.user.id, cfg.admin_user_ids);
    if (isCommandAdminOnly(cmd.name) && !isAdmin) {
      await interaction.reply({
        content: `Access denied: \`/${cmd.name}\` is restricted to configured bot admins only.`,
        ephemeral: true,
      });
      logActivity(
        'warn',
        'command',
        `Blocked non-admin ${interaction.user.tag} (${interaction.user.id}) from '/${cmd.name}'`
      );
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

    const commandImages =
      cmd.category === 'ai' ? await extractImagesFromInteraction(interaction) : [];

    // Also protect slash command attachments with Sacred AI NSFW Guard when enabled
    if (commandImages.length > 0 && interaction.guild) {
      const modRules = getModerationRules();
      const bypassMod = modRules.exempt_admins && (isAdmin || hasManageGuild || interaction.guild.ownerId === interaction.user.id);
      if (modRules.enabled && modRules.nsfw_image_enabled && !bypassMod) {
        for (const img of commandImages) {
          if (!img.base64) continue;
          try {
            const verdict = await scanImageBufferWithSacredAI(
              Buffer.from(img.base64, 'base64'),
              img.mimeType || 'image/jpeg'
            );
            if (verdict.isExplicitNsfw) {
              const offenseNumber = getUserNsfwOffenseCount(interaction.guild.id, interaction.user.id) + 1;
              const shouldBan =
                modRules.nsfw_action === 'ban' ||
                (modRules.nsfw_action === 'mute_then_ban' && offenseNumber >= 2);
              const shouldMute =
                modRules.nsfw_action === 'timeout' ||
                (modRules.nsfw_action === 'mute_then_ban' && offenseNumber === 1);

              let actionTaken = 'delete_only';
              let muteMinutes = 0;

              if (shouldBan) {
                await interaction.guild.members
                  .ban(interaction.user.id, {
                    deleteMessageSeconds: 3600,
                    reason: `Sacred AI NSFW Guard (slash, offense #${offenseNumber}): ${verdict.category}`,
                  })
                  .then(() => {
                    actionTaken = 'ban';
                  })
                  .catch(() => {
                    actionTaken = 'warn_no_perm';
                  });
              } else if (shouldMute) {
                const mins =
                  modRules.nsfw_action === 'mute_then_ban'
                    ? modRules.first_mute_minutes || 2
                    : modRules.repeat_mute_minutes;
                const m = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
                await m
                  ?.timeout(mins * 60 * 1000, `Sacred AI NSFW Guard (slash, offense #${offenseNumber})`)
                  .then(() => {
                    actionTaken = `mute_${mins}m`;
                    muteMinutes = mins;
                  })
                  .catch(() => {
                    actionTaken = 'warn_no_perm';
                  });
              }

              recordNsfwSlashIncident({
                guildId: interaction.guild.id,
                guildName: interaction.guild.name,
                channelId: interaction.channelId,
                channelName:
                  interaction.channel && 'name' in interaction.channel && interaction.channel.name
                    ? interaction.channel.name
                    : interaction.channelId,
                userId: interaction.user.id,
                userTag: interaction.user.tag,
                actionTaken,
                offenseNumber,
                muteMinutes,
                category: verdict.category,
                reason: verdict.reason,
              });

              await interaction.reply({
                content:
                  modRules.nsfw_action === 'mute_then_ban' && offenseNumber === 1
                    ? `Sacred AI blocked your image attachment and muted you for ${modRules.first_mute_minutes || 2} minutes (1st offense). Next NSFW attempt = permanent ban.`
                    : `Sacred AI blocked your image attachment (${verdict.reason}).`,
                ephemeral: true,
              });
              return;
            }
          } catch {
            // continue if vision scan unavailable
          }
        }
      }
    }

    try {
      await cmd.module.execute({
        args,
        images: commandImages,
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
        isAdmin,
        hasManageGuild,
        hasManageMessages,
        client,
        botConfig: cfg,
        botStatus: buildLiveStatusSnapshot(client),
        commands: getPublicCommandSummaries(),
        aiService: { chat: generateAIReply },
        clearDiscordConversation,
        moderation: {
          getRules: getModerationRules,
          buildRulesEmbedPayload,
          getUserStrike,
          resetUserStrike,
        },
        community: {
          getUserRank,
          getLeaderboard,
          listRolePanels,
          buildRolePanelPayload,
          buildTicketPanelPayload,
          createGiveaway: (p: {
            channel_id: string;
            prize: string;
            description?: string;
            duration_minutes: number;
            winner_count?: number;
            host_tag?: string;
          }) => createGiveaway(client, p),
        },
        stranger: {
          join: (userId: string, guildId?: string) => joinStrangerQueue(client, userId, guildId || ''),
          next: (userId: string, guildId?: string) => nextStranger(client, userId, guildId || ''),
          leave: (userId: string) => leaveStrangerChat(client, userId, false),
          getStats: getStrangerStats,
          getState: getUserStrangerState,
          buildPanelPayload: buildStrangerPanelPayload,
        },
        extras: {
          setAfk: setAfkStatus,
          buildConfessionPanel: buildConfessionPanelPayload,
          updateConfessionConfig,
          submitConfession: (p: { guildId: string; fallbackChannelId: string; authorId: string; content: string }) =>
            submitConfession(client, p),
          listAutoResponders,
          addAutoResponder,
          removeAutoResponderByTrigger: deleteAutoResponderByTrigger,
          getVerifyConfig,
          updateVerifyConfig: (patch: Parameters<typeof updateVerifyConfig>[0]) =>
            updateVerifyConfig(patch, client),
          buildVerifyPanel: buildVerifyPanelPayload,
          setServerVerificationLock: (channelId: string, lock: boolean) =>
            setServerVerificationLock(client, channelId, lock),
          updateSuggestionConfig,
          createSuggestion: (p: {
            guildId: string;
            fallbackChannelId: string;
            authorId: string;
            authorTag: string;
            content: string;
          }) => createSuggestion(client, p),
          listReminders,
          createReminder,
          deleteReminder,
          parseDuration: parseDurationToMs,
        },
        suite: {
          getConfig: getSuiteConfig,
          updateConfig: updateSuiteConfig,
          toggleChannelRule,
          submitReport: (p: {
            guildId: string;
            channelId: string;
            reporterId: string;
            reporterTag: string;
            targetId: string;
            targetTag: string;
            reason: string;
          }) => submitMemberReport(client, p),
          buildApplyPanel: buildApplyPanelPayload,
          buildApplyModal,
          giveVouch,
          getUserVouches,
          getVouchLeaderboard,
          getUserVoiceTime,
          getVoiceTimeLeaderboard,
          formatDuration: formatDurationCompact,
          sendTestBooster: (channelId: string) => sendTestBoosterAlert(client, channelId),
        },
        tools: {
          getConfig: getServerToolsConfig,
          updateConfig: (patch: Parameters<typeof updateServerToolsConfig>[0]) =>
            updateServerToolsConfig(patch, client),
          sendTestGoodbye: (channelId: string) => sendTestGoodbyeAlert(client, channelId),
          getUserInvites: getUserInviteStats,
          getInviteLeaderboard,
          parseEmojis: parseEmojiInput,
          setAutoReact: setAutoReactChannel,
          removeAutoReact: removeAutoReactChannel,
          buildEmbedModal,
          sendEmbed: (p: {
            channelId: string;
            title: string;
            description: string;
            color?: string;
            footer?: string;
            imageUrl?: string;
          }) => sendCustomEmbed(client, p),
          addModNote,
          listModNotes,
          deleteModNote,
        },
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
