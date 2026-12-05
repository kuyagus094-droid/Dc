import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { Server as SocketIOServer } from 'socket.io';
import {
  ChannelType,
  PermissionsBitField,
  type Client,
  type Guild,
  type Message,
  type PartialMessage,
  type TextBasedChannel,
} from 'discord.js';
import { db } from '../config/database.ts';
import { validateOutboundEndpoint } from '../middleware/validation.ts';
import { redactSecrets } from './credentialService.ts';
import { logActivity } from './logService.ts';

export type NsfwAction = 'ban' | 'timeout' | 'delete';

export interface ModerationRulesConfig {
  enabled: boolean;
  profanity_enabled: boolean;
  max_warnings: number;
  first_mute_minutes: number;
  repeat_mute_minutes: number;
  banned_words: string[];
  ai_profanity_check: boolean;
  nsfw_image_enabled: boolean;
  nsfw_action: NsfwAction;
  mod_log_channel_id: string;
  exempt_admins: boolean;
  rules_title: string;
  rules_description: string;
  updated_at: string;
}

interface ModerationRulesRow {
  enabled: number;
  profanity_enabled: number;
  max_warnings: number;
  first_mute_minutes: number;
  repeat_mute_minutes: number;
  banned_words_json: string;
  ai_profanity_check: number;
  nsfw_image_enabled: number;
  nsfw_action: string;
  mod_log_channel_id: string;
  exempt_admins: number;
  rules_title: string;
  rules_description: string;
  updated_at: string;
}

export interface ModerationStrikeRow {
  guild_id: string;
  user_id: string;
  user_tag: string;
  guild_name: string;
  warnings: number;
  mute_count: number;
  last_muted_until: string;
  last_reason: string;
  updated_at: string;
}

export interface ModerationIncidentRow {
  id: number;
  guild_id: string;
  guild_name: string;
  channel_id: string;
  channel_name: string;
  user_id: string;
  user_tag: string;
  rule_type: 'profanity' | 'nsfw_image';
  action_taken: string;
  warnings_after: number;
  mute_minutes: number;
  matched_term: string;
  reason: string;
  message_excerpt: string;
  created_at: string;
}

export interface ProfanityDetectionResult {
  flagged: boolean;
  matchedTerm: string;
  source: 'local' | 'sacred_ai' | 'none';
  reason: string;
}

export interface ImageModerationResult {
  isExplicitNsfw: boolean;
  category: string;
  confidence: number;
  reason: string;
  model: string;
  blockedBySafetyFilter?: boolean;
}

export const DEFAULT_BANNED_WORDS: string[] = [
  'boang',
  'buang',
  'yaw',
  'yawa',
  'giatay',
  'atay',
  'piste',
  'pisti',
  'putangina',
  'putang ina',
  'tangina',
  'tang ina',
  'taena',
  'inamo',
  'ina mo',
  'kingina',
  'king ina',
  'pota',
  'puta',
  'gago',
  'gaga',
  'tanga',
  'bobo',
  'bubu',
  'ulol',
  'tarantado',
  'kupal',
  'hinayupak',
  'punyeta',
  'leche',
  'letse',
  'lintik',
  'bwisit',
  'buesit',
  'shuta',
  'pakyu',
  'pakyo',
  'kantot',
  'iyot',
  'hindot',
  'jakol',
  'pokpok',
  'bilat',
  'burat',
  'tite',
  'puke',
  'puki',
  'fuck',
  'motherfucker',
  'shit',
  'bitch',
  'asshole',
  'dick',
  'pussy',
  'cock',
  'slut',
  'whore',
];

let ioRef: SocketIOServer | null = null;

export function attachModerationSocket(io: SocketIOServer): void {
  ioRef = io;
}

function emitModerationUpdate(event: 'mod:incident' | 'mod:strikes' | 'mod:rules', payload: unknown): void {
  if (ioRef) {
    ioRef.to('authenticated').emit(event, payload);
  }
}

function parseBannedWordsJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return Array.from(
        new Set(
          parsed
            .map((w) => String(w).trim().toLowerCase())
            .filter((w) => w.length >= 2 && w.length <= 64)
        )
      );
    }
  } catch {
    // ignore parse failure
  }
  return [...DEFAULT_BANNED_WORDS];
}

export function getModerationRules(): ModerationRulesConfig {
  const row = db.prepare('SELECT * FROM moderation_rules WHERE id = 1').get() as ModerationRulesRow | undefined;
  if (!row) {
    return {
      enabled: true,
      profanity_enabled: true,
      max_warnings: 3,
      first_mute_minutes: 2,
      repeat_mute_minutes: 5,
      banned_words: [...DEFAULT_BANNED_WORDS],
      ai_profanity_check: true,
      nsfw_image_enabled: true,
      nsfw_action: 'ban',
      mod_log_channel_id: '',
      exempt_admins: true,
      rules_title: 'STRICT SERVER RULES & SACRED AI GUARD',
      rules_description: '',
      updated_at: new Date().toISOString(),
    };
  }

  const action: NsfwAction =
    row.nsfw_action === 'timeout' || row.nsfw_action === 'delete' ? row.nsfw_action : 'ban';

  return {
    enabled: Boolean(row.enabled),
    profanity_enabled: Boolean(row.profanity_enabled),
    max_warnings: Math.min(Math.max(Number(row.max_warnings) || 3, 1), 10),
    first_mute_minutes: Math.min(Math.max(Number(row.first_mute_minutes) || 2, 1), 1440),
    repeat_mute_minutes: Math.min(Math.max(Number(row.repeat_mute_minutes) || 5, 1), 10080),
    banned_words: parseBannedWordsJson(row.banned_words_json),
    ai_profanity_check: Boolean(row.ai_profanity_check),
    nsfw_image_enabled: Boolean(row.nsfw_image_enabled),
    nsfw_action: action,
    mod_log_channel_id: row.mod_log_channel_id || '',
    exempt_admins: Boolean(row.exempt_admins),
    rules_title: row.rules_title || 'STRICT SERVER RULES & SACRED AI GUARD',
    rules_description: row.rules_description || '',
    updated_at: row.updated_at,
  };
}

export function updateModerationRules(updates: Partial<{
  enabled: boolean;
  profanity_enabled: boolean;
  max_warnings: number;
  first_mute_minutes: number;
  repeat_mute_minutes: number;
  banned_words: string[];
  ai_profanity_check: boolean;
  nsfw_image_enabled: boolean;
  nsfw_action: NsfwAction;
  mod_log_channel_id: string;
  exempt_admins: boolean;
  rules_title: string;
  rules_description: string;
}>): ModerationRulesConfig {
  const current = getModerationRules();

  const nextEnabled = typeof updates.enabled === 'boolean' ? updates.enabled : current.enabled;
  const nextProfanity =
    typeof updates.profanity_enabled === 'boolean' ? updates.profanity_enabled : current.profanity_enabled;
  const nextMaxWarnings =
    typeof updates.max_warnings === 'number' && Number.isFinite(updates.max_warnings)
      ? Math.min(Math.max(Math.round(updates.max_warnings), 1), 10)
      : current.max_warnings;
  const nextFirstMute =
    typeof updates.first_mute_minutes === 'number' && Number.isFinite(updates.first_mute_minutes)
      ? Math.min(Math.max(Math.round(updates.first_mute_minutes), 1), 1440)
      : current.first_mute_minutes;
  const nextRepeatMute =
    typeof updates.repeat_mute_minutes === 'number' && Number.isFinite(updates.repeat_mute_minutes)
      ? Math.min(Math.max(Math.round(updates.repeat_mute_minutes), 1), 10080)
      : current.repeat_mute_minutes;

  let nextWords = current.banned_words;
  if (Array.isArray(updates.banned_words)) {
    nextWords = Array.from(
      new Set(
        updates.banned_words
          .map((w) => String(w).trim().toLowerCase())
          .filter((w) => w.length >= 2 && w.length <= 64)
      )
    ).slice(0, 500);
  }

  const nextAiProfanity =
    typeof updates.ai_profanity_check === 'boolean' ? updates.ai_profanity_check : current.ai_profanity_check;
  const nextNsfwEnabled =
    typeof updates.nsfw_image_enabled === 'boolean' ? updates.nsfw_image_enabled : current.nsfw_image_enabled;
  const nextNsfwAction: NsfwAction =
    updates.nsfw_action === 'ban' || updates.nsfw_action === 'timeout' || updates.nsfw_action === 'delete'
      ? updates.nsfw_action
      : current.nsfw_action;
  const nextLogChannel =
    typeof updates.mod_log_channel_id === 'string'
      ? updates.mod_log_channel_id.trim().replace(/[^\d]/g, '').slice(0, 32)
      : current.mod_log_channel_id;
  const nextExemptAdmins =
    typeof updates.exempt_admins === 'boolean' ? updates.exempt_admins : current.exempt_admins;
  const nextTitle =
    typeof updates.rules_title === 'string' && updates.rules_title.trim()
      ? updates.rules_title.trim().slice(0, 120)
      : current.rules_title;
  const nextDesc =
    typeof updates.rules_description === 'string' && updates.rules_description.trim()
      ? updates.rules_description.trim().slice(0, 3500)
      : current.rules_description;

  db.prepare(`
    UPDATE moderation_rules
    SET enabled = ?, profanity_enabled = ?, max_warnings = ?, first_mute_minutes = ?,
        repeat_mute_minutes = ?, banned_words_json = ?, ai_profanity_check = ?,
        nsfw_image_enabled = ?, nsfw_action = ?, mod_log_channel_id = ?,
        exempt_admins = ?, rules_title = ?, rules_description = ?, updated_at = datetime('now')
    WHERE id = 1
  `).run(
    nextEnabled ? 1 : 0,
    nextProfanity ? 1 : 0,
    nextMaxWarnings,
    nextFirstMute,
    nextRepeatMute,
    JSON.stringify(nextWords),
    nextAiProfanity ? 1 : 0,
    nextNsfwEnabled ? 1 : 0,
    nextNsfwAction,
    nextLogChannel,
    nextExemptAdmins ? 1 : 0,
    nextTitle,
    nextDesc
  );

  const updated = getModerationRules();
  logActivity('info', 'bot', 'Updated Discord moderation rules & Sacred AI safety settings');
  emitModerationUpdate('mod:rules', updated);
  return updated;
}

export function listStrikes(): ModerationStrikeRow[] {
  return db
    .prepare('SELECT * FROM moderation_strikes ORDER BY updated_at DESC LIMIT 200')
    .all() as ModerationStrikeRow[];
}

export function getUserStrike(guildId: string, userId: string): ModerationStrikeRow | null {
  const row = db
    .prepare('SELECT * FROM moderation_strikes WHERE guild_id = ? AND user_id = ?')
    .get(guildId, userId) as ModerationStrikeRow | undefined;
  return row || null;
}

export function resetUserStrike(guildId: string, userId: string): boolean {
  const info = db
    .prepare('DELETE FROM moderation_strikes WHERE guild_id = ? AND user_id = ?')
    .run(guildId, userId);
  if (info.changes > 0) {
    emitModerationUpdate('mod:strikes', listStrikes());
    logActivity('info', 'bot', `Cleared moderation warnings for user ${userId} in guild ${guildId}`);
    return true;
  }
  return false;
}

export function clearAllStrikes(): number {
  const info = db.prepare('DELETE FROM moderation_strikes').run();
  emitModerationUpdate('mod:strikes', []);
  logActivity('info', 'bot', `Cleared all moderation warning records (${info.changes})`);
  return info.changes;
}

export function listIncidents(limit = 150): ModerationIncidentRow[] {
  const safeLimit = Math.min(Math.max(Number(limit) || 150, 1), 500);
  return db
    .prepare('SELECT * FROM moderation_incidents ORDER BY id DESC LIMIT ?')
    .all(safeLimit) as ModerationIncidentRow[];
}

export function clearAllIncidents(): number {
  const info = db.prepare('DELETE FROM moderation_incidents').run();
  logActivity('info', 'bot', 'Cleared moderation incident history');
  return info.changes;
}

function recordIncident(entry: Omit<ModerationIncidentRow, 'id' | 'created_at'>): ModerationIncidentRow {
  const info = db
    .prepare(`
      INSERT INTO moderation_incidents (
        guild_id, guild_name, channel_id, channel_name, user_id, user_tag,
        rule_type, action_taken, warnings_after, mute_minutes,
        matched_term, reason, message_excerpt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      entry.guild_id,
      entry.guild_name,
      entry.channel_id,
      entry.channel_name,
      entry.user_id,
      entry.user_tag,
      entry.rule_type,
      entry.action_taken,
      entry.warnings_after,
      entry.mute_minutes,
      entry.matched_term,
      entry.reason,
      entry.message_excerpt.slice(0, 300)
    );

  const saved = db
    .prepare('SELECT * FROM moderation_incidents WHERE id = ?')
    .get(info.lastInsertRowid) as ModerationIncidentRow;
  emitModerationUpdate('mod:incident', saved);
  return saved;
}

// ============================================================
// Profanity Detection Engine (Tagalog / Bisaya / English)
// ============================================================

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeLeet(input: string): string {
  return input
    .toLowerCase()
    .replace(/[@4]/g, 'a')
    .replace(/[0]/g, 'o')
    .replace(/[1!|]/g, 'i')
    .replace(/[3]/g, 'e')
    .replace(/[5$]/g, 's')
    .replace(/[7]/g, 't');
}

function collapseRepeats(input: string): string {
  // Collapse 3+ repeating characters to 1, and also produce a strict 1-char collapse helper
  return input.replace(/(.)\1{2,}/g, '$1');
}

function collapseAllRepeats(input: string): string {
  return input.replace(/(.)\1+/g, '$1');
}

function collapseSpacedSingleLetters(input: string): string {
  // Turn "p u t a n g i n a" or "y a w" into "putangina" / "yaw" while keeping normal words intact
  return input.replace(/(?:\b[a-z]\s+){2,}[a-z]\b/g, (match) => match.replace(/\s+/g, ''));
}

export function detectProfanityLocally(rawText: string, bannedWords: string[]): ProfanityDetectionResult {
  const cleanRaw = (rawText || '').trim();
  if (!cleanRaw || bannedWords.length === 0) {
    return { flagged: false, matchedTerm: '', source: 'none', reason: '' };
  }

  // Strip custom Discord emojis/mentions so IDs/emoji names don't falsely trigger
  const withoutMentions = cleanRaw
    .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, ' ')
    .replace(/<[@#][!&]?\d+>/g, ' ');

  const leetText = normalizeLeet(withoutMentions);
  // Replace non-letter separators inside words like p.u.t.a or p*t@ with space or joined forms
  const spacedPunct = leetText.replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const joinedPunct = leetText.replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
  const unspacedJoined = collapseSpacedSingleLetters(joinedPunct);

  const candidates = Array.from(
    new Set([
      spacedPunct,
      collapseRepeats(spacedPunct),
      collapseAllRepeats(spacedPunct),
      joinedPunct,
      collapseRepeats(joinedPunct),
      collapseAllRepeats(joinedPunct),
      unspacedJoined,
      collapseRepeats(unspacedJoined),
      collapseAllRepeats(unspacedJoined),
    ])
  ).filter(Boolean);

  // Check exact word/phrase boundary matches across normalized forms
  for (const rawWord of bannedWords) {
    const word = rawWord.trim().toLowerCase();
    if (!word) continue;

    const normalizedWord = normalizeLeet(word).replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!normalizedWord) continue;

    const wordForms = Array.from(
      new Set([normalizedWord, collapseAllRepeats(normalizedWord), normalizedWord.replace(/\s+/g, '')])
    );

    for (const form of wordForms) {
      if (form.length < 2) continue;
      const boundaryRegex = new RegExp(`\\b${escapeRegex(form)}\\b`, 'i');
      for (const candidate of candidates) {
        if (boundaryRegex.test(candidate)) {
          return {
            flagged: true,
            matchedTerm: word,
            source: 'local',
            reason: `Detected prohibited word "${word}"`,
          };
        }
      }
    }

    // For longer distinctive curse words (>= 6 chars), catch embedded forms like "putanginamo" or "boangka"
    const compactWord = normalizedWord.replace(/\s+/g, '');
    if (compactWord.length >= 6) {
      for (const candidate of candidates) {
        const compactCandidate = candidate.replace(/\s+/g, '');
        if (compactCandidate.includes(compactWord)) {
          return {
            flagged: true,
            matchedTerm: word,
            source: 'local',
            reason: `Detected prohibited phrase "${word}"`,
          };
        }
      }
    }
  }

  return { flagged: false, matchedTerm: '', source: 'none', reason: '' };
}

function looksSuspiciouslyObfuscated(text: string): boolean {
  const t = text.trim();
  if (!t || t.length < 3) return false;
  // Detect asterisk/symbol censoring (p*ta, b**ng, y@w@) or heavily mixed symbols inside words
  return /[a-z][*@#$%_~^]{1,3}[a-z]/i.test(t) || /\b[a-z]\*{2,}/i.test(t);
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function detectProfanityWithSacredAI(
  text: string,
  bannedWords: string[],
  forceAI = false
): Promise<ProfanityDetectionResult> {
  const local = detectProfanityLocally(text, bannedWords);
  if (local.flagged) return local;

  if (!forceAI && !looksSuspiciouslyObfuscated(text)) {
    return { flagged: false, matchedTerm: '', source: 'none', reason: '' };
  }

  const ai = getGeminiClient();
  if (!ai) {
    return { flagged: false, matchedTerm: '', source: 'none', reason: '' };
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Analyze this Discord chat message for profanity, swearing, or censored/obfuscated Filipino/Bisaya/English curse words (like boang, yaw/yawa, putangina, inamo, gago, bobo, tangina, fuck, shit, etc.):\n\n"${text.slice(0, 800)}"`,
            },
          ],
        },
      ],
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction:
          'You are Sacred AI, a strict Discord profanity moderator for English, Tagalog, and Bisaya communities. Only flag genuine swearing, slurs, or censored curse attempts (like p*tangina, y*wa, b0ang). Do NOT flag polite or normal conversation.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            isProfanity: { type: Type.BOOLEAN },
            matchedTerm: { type: Type.STRING },
            reason: { type: Type.STRING },
          },
          required: ['isProfanity', 'matchedTerm', 'reason'],
        },
      },
    });

    const parsed = JSON.parse((response.text || '{}').trim()) as {
      isProfanity?: boolean;
      matchedTerm?: string;
      reason?: string;
    };
    if (parsed.isProfanity) {
      return {
        flagged: true,
        matchedTerm: (parsed.matchedTerm || 'obfuscated profanity').slice(0, 64),
        source: 'sacred_ai',
        reason: parsed.reason || 'Sacred AI detected censored or obfuscated profanity.',
      };
    }
  } catch (err) {
    logActivity('warn', 'ai', `Sacred AI profanity check skipped: ${redactSecrets(err instanceof Error ? err.message : String(err))}`);
  }

  return { flagged: false, matchedTerm: '', source: 'none', reason: '' };
}

// ============================================================
// Sacred AI NSFW / Explicit Image Detection
// ============================================================

const MAX_SCAN_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp)(\?|$)/i;

export async function scanImageBufferWithSacredAI(
  imageBuffer: Buffer,
  mimeType: string
): Promise<ImageModerationResult> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets for Sacred AI image moderation.');
  }

  const safeMime = mimeType && mimeType.startsWith('image/') ? mimeType.split(';')[0] : 'image/jpeg';
  const base64Data = imageBuffer.toString('base64');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: safeMime,
            data: base64Data,
          },
        },
        {
          text:
            'Inspect this image for strict Discord server moderation. Does this image show explicit nudity, exposed male or female private parts (genitalia, exposed bare breasts/nipples in sexual or lewd context, exposed buttocks/crotch in explicit NSFW context), pornography, or lewd/NSFW sexual body parts (real or illustrated/hentai)? Return JSON.',
        },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction:
        'You are Sacred AI, a zero-tolerance Discord NSFW & explicit-media moderator. Flag ONLY genuine sexually explicit content, nudity, exposed male or female private parts, or pornographic/lewd imagery. Never flag clothed selfies, normal portraits, memes, gaming screenshots, food, landscapes, or harmless SFW art.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          isExplicitNsfw: {
            type: Type.BOOLEAN,
            description: 'True if the image exposes private parts, nudity, or sexually explicit content.',
          },
          category: {
            type: Type.STRING,
            description:
              'One of: safe, female_private_parts, male_private_parts, explicit_nudity, sexual_act',
          },
          confidence: {
            type: Type.NUMBER,
            description: 'Confidence score from 0.0 to 1.0',
          },
          reason: {
            type: Type.STRING,
            description: 'Short non-graphic explanation of the moderation verdict.',
          },
        },
        required: ['isExplicitNsfw', 'category', 'confidence', 'reason'],
      },
    },
  });

  // Check if Gemini's built-in safety filter blocked the response because of sexually explicit content
  const blockReason = String(response.promptFeedback?.blockReason || '').toUpperCase();
  const candidate = response.candidates?.[0];
  const finishReason = String(candidate?.finishReason || '').toUpperCase();
  const safetyRatings = (candidate?.safetyRatings || response.promptFeedback?.safetyRatings || []) as Array<{
    category?: string;
    probability?: string;
    blocked?: boolean;
  }>;

  const sexualSafetyTriggered = safetyRatings.some(
    (r) =>
      String(r.category || '').toUpperCase().includes('SEXUALLY_EXPLICIT') &&
      (r.blocked || String(r.probability || '').toUpperCase() === 'HIGH' || String(r.probability || '').toUpperCase() === 'MEDIUM')
  );

  if (
    sexualSafetyTriggered ||
    blockReason.includes('SAFETY') ||
    blockReason.includes('PROHIBITED') ||
    finishReason.includes('SAFETY') ||
    finishReason.includes('PROHIBITED') ||
    finishReason.includes('IMAGE_SAFETY')
  ) {
    if (sexualSafetyTriggered || !response.text) {
      return {
        isExplicitNsfw: true,
        category: 'explicit_nudity',
        confidence: 0.98,
        reason: 'Sacred AI safety shield blocked sexually explicit or nude imagery.',
        model: 'gemini-4-hydrogen',
        blockedBySafetyFilter: true,
      };
    }
  }

  const rawText = (response.text || '').trim();
  if (!rawText) {
    return {
      isExplicitNsfw: false,
      category: 'safe',
      confidence: 0,
      reason: 'No explicit content detected.',
      model: 'gemini-4-hydrogen',
    };
  }

  const parsed = JSON.parse(rawText) as {
    isExplicitNsfw?: boolean;
    category?: string;
    confidence?: number;
    reason?: string;
  };

  const confidence = typeof parsed.confidence === 'number' ? parsed.confidence : 0;
  const flagged = Boolean(parsed.isExplicitNsfw) && confidence >= 0.65;

  return {
    isExplicitNsfw: flagged,
    category: parsed.category || (flagged ? 'explicit_nudity' : 'safe'),
    confidence,
    reason: parsed.reason || (flagged ? 'Explicit NSFW imagery detected.' : 'Image appears safe.'),
    model: 'gemini-4-hydrogen',
  };
}

async function fetchDiscordImageBuffer(rawUrl: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const check = validateOutboundEndpoint(rawUrl);
  if (!check.valid) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(rawUrl, {
      method: 'GET',
      signal: controller.signal,
      headers: { 'User-Agent': 'SacredModerationBot/1.0' },
    });
    if (!res.ok) return null;

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct && !ct.startsWith('image/') && !ct.includes('octet-stream')) {
      return null;
    }

    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_SCAN_IMAGE_BYTES) return null;

    const ab = await res.arrayBuffer();
    if (ab.byteLength === 0 || ab.byteLength > MAX_SCAN_IMAGE_BYTES) return null;

    const inferredMime = ct.startsWith('image/') ? ct.split(';')[0] : 'image/png';
    return { buffer: Buffer.from(ab), mimeType: inferredMime };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function collectMessageImageUrls(message: Message): Array<{ url: string; mimeHint: string }> {
  const items: Array<{ url: string; mimeHint: string }> = [];
  const seen = new Set<string>();

  const add = (url?: string | null, mimeHint = 'image/png') => {
    if (!url) return;
    const clean = url.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    items.push({ url: clean, mimeHint });
  };

  message.attachments.forEach((att) => {
    const ct = (att.contentType || '').toLowerCase();
    if (ct.startsWith('image/') || ALLOWED_IMAGE_EXT_RE.test(att.name || att.url || '')) {
      add(att.url || att.proxyURL, ct || 'image/png');
    }
  });

  message.embeds.forEach((emb) => {
    if (emb.image?.url) add(emb.image.url, 'image/png');
    if (emb.thumbnail?.url) add(emb.thumbnail.url, 'image/png');
  });

  // Also scan direct image URLs pasted in message content
  const urlMatches = (message.content || '').match(/https?:\/\/[^\s<>]+/gi) || [];
  for (const url of urlMatches) {
    if (ALLOWED_IMAGE_EXT_RE.test(url)) {
      add(url, 'image/png');
    }
  }

  return items.slice(0, 4);
}

// ============================================================
// Discord Enforcement Helpers
// ============================================================

function canBypassModeration(message: Message, rules: ModerationRulesConfig, adminUserIdsRaw: string): boolean {
  if (!rules.exempt_admins) return false;
  const adminIds = (adminUserIdsRaw || '')
    .split(/[\s,]+/)
    .map((id) => id.trim())
    .filter(Boolean);
  if (adminIds.includes(message.author.id)) return true;

  if (message.guild && message.guild.ownerId === message.author.id) return true;
  const member = message.member;
  if (
    member?.permissions?.has(PermissionsBitField.Flags.Administrator) ||
    member?.permissions?.has(PermissionsBitField.Flags.ManageGuild)
  ) {
    return true;
  }
  return false;
}

async function sendToModLogChannel(
  guild: Guild,
  modLogChannelId: string,
  payload: Record<string, unknown>
): Promise<void> {
  if (!modLogChannelId) return;
  try {
    const ch = guild.channels.cache.get(modLogChannelId);
    if (
      !ch ||
      !ch.isTextBased() ||
      ch.type === ChannelType.GuildVoice ||
      ch.type === ChannelType.GuildStageVoice
    ) {
      return;
    }
    const me = guild.members.me;
    if (me && 'permissionsFor' in ch) {
      const perms = ch.permissionsFor(me);
      if (perms && !perms.has(PermissionsBitField.Flags.SendMessages)) return;
    }
    await (ch as TextBasedChannel & { send: (p: unknown) => Promise<unknown> }).send(payload);
  } catch {
    // ignore mod log channel send failure
  }
}

export async function moderateDiscordMessage(
  rawMessage: Message | PartialMessage,
  options: { isEdit?: boolean; adminUserIdsRaw?: string } = {}
): Promise<{ handled: boolean; rule?: 'profanity' | 'nsfw_image'; action?: string }> {
  const message = rawMessage.partial ? await rawMessage.fetch().catch(() => null) : rawMessage;
  if (!message || !message.guild || message.author.bot) {
    return { handled: false };
  }

  const rules = getModerationRules();
  if (!rules.enabled) {
    return { handled: false };
  }

  if (canBypassModeration(message, rules, options.adminUserIdsRaw || '')) {
    return { handled: false };
  }

  const guild = message.guild;
  const channelName = 'name' in message.channel && message.channel.name ? message.channel.name : message.channelId;

  // 1. Sacred AI Visual NSFW Image Guard (highest severity — zero tolerance auto-ban)
  if (rules.nsfw_image_enabled) {
    const imageCandidates = collectMessageImageUrls(message);
    for (const img of imageCandidates) {
      const downloaded = await fetchDiscordImageBuffer(img.url);
      if (!downloaded) continue;

      try {
        const verdict = await scanImageBufferWithSacredAI(downloaded.buffer, downloaded.mimeType);
        if (verdict.isExplicitNsfw) {
          await message.delete().catch(() => {});

          let actionTaken = 'delete_only';
          let actionLabel = 'Message Deleted';

          if (rules.nsfw_action === 'ban') {
            try {
              await message.author
                .send(
                  `You were banned from **${guild.name}** by Sacred AI for sending explicit/NSFW imagery (${verdict.reason}).`
                )
                .catch(() => {});

              await guild.members.ban(message.author.id, {
                deleteMessageSeconds: 3600,
                reason: `Sacred AI NSFW Guard: ${verdict.category} — ${verdict.reason}`.slice(0, 500),
              });
              actionTaken = 'ban';
              actionLabel = 'Banned Permanently';
            } catch (banErr) {
              actionTaken = 'warn_no_perm';
              actionLabel = 'Deleted (Missing Ban Permission / Role Hierarchy)';
              logActivity(
                'warn',
                'bot',
                `Sacred AI detected NSFW from ${message.author.tag} in '${guild.name}', deleted message but could not ban: ${redactSecrets(banErr instanceof Error ? banErr.message : String(banErr))}`
              );
            }
          } else if (rules.nsfw_action === 'timeout') {
            try {
              if (message.member) {
                await message.member.timeout(
                  rules.repeat_mute_minutes * 60 * 1000,
                  `Sacred AI NSFW Guard: ${verdict.reason}`.slice(0, 500)
                );
                actionTaken = `mute_${rules.repeat_mute_minutes}m`;
                actionLabel = `Muted (${rules.repeat_mute_minutes}m)`;
              }
            } catch {
              actionTaken = 'warn_no_perm';
              actionLabel = 'Deleted (Missing Timeout Permission)';
            }
          }

          const alertEmbed = {
            color: 0xdc2626,
            title: 'Sacred AI · Zero-Tolerance NSFW Violation',
            description: `<@${message.author.id}> (\`${message.author.tag}\`) sent explicit/NSFW visual media violating server rules.`,
            fields: [
              { name: 'Detection', value: verdict.category.replace(/_/g, ' '), inline: true },
              { name: 'Action Taken', value: actionLabel, inline: true },
              { name: 'Channel', value: `<#${message.channelId}>`, inline: true },
              { name: 'Details', value: verdict.reason || 'Explicit NSFW content detected by Sacred AI.' },
            ],
            footer: { text: 'Sacred AI Auto-Moderation' },
            timestamp: new Date().toISOString(),
          };

          if ('send' in message.channel) {
            await message.channel.send({ embeds: [alertEmbed] }).catch(() => {});
          }
          await sendToModLogChannel(guild, rules.mod_log_channel_id, { embeds: [alertEmbed] });

          recordIncident({
            guild_id: guild.id,
            guild_name: guild.name,
            channel_id: message.channelId,
            channel_name: channelName,
            user_id: message.author.id,
            user_tag: message.author.tag,
            rule_type: 'nsfw_image',
            action_taken: actionTaken,
            warnings_after: 0,
            mute_minutes: rules.nsfw_action === 'timeout' ? rules.repeat_mute_minutes : 0,
            matched_term: verdict.category,
            reason: verdict.reason,
            message_excerpt: message.content || '[Image attachment]',
          });

          logActivity(
            'warn',
            'ai',
            `Sacred AI flagged explicit NSFW image from ${message.author.tag} in '${guild.name}' → ${actionLabel}`
          );
          return { handled: true, rule: 'nsfw_image', action: actionTaken };
        }
      } catch (err) {
        logActivity(
          'warn',
          'ai',
          `Sacred AI image scan skipped in '${guild.name}': ${redactSecrets(err instanceof Error ? err.message : String(err))}`
        );
      }
    }
  }

  // 2. Profanity Filter + 3-Warning -> 2m Mute -> 5m Repeat Mute Escalation
  if (rules.profanity_enabled && message.content && message.content.trim().length > 0) {
    const detection = rules.ai_profanity_check
      ? await detectProfanityWithSacredAI(message.content, rules.banned_words, false)
      : detectProfanityLocally(message.content, rules.banned_words);

    if (detection.flagged) {
      await message.delete().catch(() => {});

      const existing = getUserStrike(guild.id, message.author.id);
      const prevWarnings = existing?.warnings || 0;
      const prevMuteCount = existing?.mute_count || 0;
      const nextWarnings = prevWarnings + 1;

      let actionTaken = 'warn';
      let muteMinutes = 0;
      let nextMuteCount = prevMuteCount;
      let mutedUntilIso = existing?.last_muted_until || '';

      if (prevMuteCount >= 1) {
        // Already hit 3 warnings & first mute before -> repeat offense escalates to 5 minutes!
        muteMinutes = rules.repeat_mute_minutes;
        nextMuteCount = prevMuteCount + 1;
        actionTaken = `mute_${muteMinutes}m`;
      } else if (nextWarnings >= rules.max_warnings) {
        // Reached 3 warnings -> 2 minutes mute!
        muteMinutes = rules.first_mute_minutes;
        nextMuteCount = 1;
        actionTaken = `mute_${muteMinutes}m`;
      }

      let muteFailHint = '';

      if (muteMinutes > 0) {
        try {
          const member =
            message.member || (await guild.members.fetch(message.author.id).catch(() => null));
          const me = guild.members.me || (await guild.members.fetchMe().catch(() => null));

          if (!member) {
            actionTaken = 'warn_no_perm';
            muteFailHint = 'Member could not be fetched from Discord.';
          } else if (guild.ownerId === member.id) {
            actionTaken = 'warn_no_perm';
            muteFailHint =
              'Discord never allows bots to timeout the **Server Owner**. Test with a regular non-admin member account.';
          } else if (member.permissions.has(PermissionsBitField.Flags.Administrator)) {
            actionTaken = 'warn_no_perm';
            muteFailHint =
              'Discord never allows bots to timeout users with the **Administrator** permission. Test with a regular non-admin member account.';
          } else if (me && !me.permissions.has(PermissionsBitField.Flags.ModerateMembers)) {
            actionTaken = 'warn_no_perm';
            muteFailHint =
              'The bot role is missing **Timeout Members** (`Moderate Members`) permission in **Server Settings → Roles**.';
          } else if (me && me.roles.highest.position <= member.roles.highest.position) {
            actionTaken = 'warn_no_perm';
            muteFailHint = `Role hierarchy issue: drag the bot role **@${me.roles.highest.name}** (pos ${me.roles.highest.position}) ABOVE **@${member.roles.highest.name}** (pos ${member.roles.highest.position}) in **Server Settings → Roles**.`;
          } else {
            await member.timeout(
              muteMinutes * 60 * 1000,
              `Auto-Moderation: ${detection.reason} (${nextWarnings} warnings)`
            );
            mutedUntilIso = new Date(Date.now() + muteMinutes * 60 * 1000).toISOString();
          }
        } catch (muteErr) {
          actionTaken = 'warn_no_perm';
          const rawErr = redactSecrets(muteErr instanceof Error ? muteErr.message : String(muteErr));
          muteFailHint = `Discord API rejected timeout (${rawErr}). Make sure **Timeout Members** is enabled and the bot role is dragged above the target user's highest role.`;
          logActivity(
            'warn',
            'bot',
            `Could not mute ${message.author.tag} in '${guild.name}': ${rawErr}`
          );
        }
      }

      if (actionTaken === 'warn_no_perm') {
        nextMuteCount = prevMuteCount;
        mutedUntilIso = existing?.last_muted_until || '';
      }

      db.prepare(`
        INSERT INTO moderation_strikes (
          guild_id, user_id, user_tag, guild_name, warnings, mute_count, last_muted_until, last_reason, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(guild_id, user_id) DO UPDATE SET
          user_tag = excluded.user_tag,
          guild_name = excluded.guild_name,
          warnings = excluded.warnings,
          mute_count = excluded.mute_count,
          last_muted_until = excluded.last_muted_until,
          last_reason = excluded.last_reason,
          updated_at = datetime('now')
      `).run(
        guild.id,
        message.author.id,
        message.author.tag,
        guild.name,
        nextWarnings,
        nextMuteCount,
        mutedUntilIso,
        detection.reason
      );

      emitModerationUpdate('mod:strikes', listStrikes());

      let warningTitle = `Warning ${nextWarnings}/${rules.max_warnings} · Bawal Magmura`;
      let warningBody = `<@${message.author.id}>, bawal magmura dito sa server! Ito ay **Warning ${nextWarnings}/${rules.max_warnings}**. Kapag umabot ka sa **${rules.max_warnings} warnings**, automatic kang **ma-mute ng ${rules.first_mute_minutes} minutes**.`;
      let embedColor = 0xd97706;

      if (muteMinutes > 0 && actionTaken !== 'warn_no_perm') {
        embedColor = 0xdc2626;
        if (nextMuteCount === 1) {
          warningTitle = `Warning ${nextWarnings}/${rules.max_warnings} · Muted for ${muteMinutes} Minutes`;
          warningBody = `<@${message.author.id}>, umabot ka na sa **${rules.max_warnings}/${rules.max_warnings} warnings** dahil sa pagmumura. Na-mute ka ng **${muteMinutes} minutes**.\nKapag inulit mo pa pagkatapos ng mute, automatic **${rules.repeat_mute_minutes} minutes mute** na ang susunod.`;
        } else {
          warningTitle = `Repeat Offense · Muted for ${muteMinutes} Minutes`;
          warningBody = `<@${message.author.id}>, inulit mo ulit ang pagmumura pagkatapos ng **${rules.max_warnings} warnings**! Na-mute ka ng **${muteMinutes} minutes** (Total Warnings: **${nextWarnings}**).`;
        }
      } else if (actionTaken === 'warn_no_perm') {
        embedColor = 0xdc2626;
        warningTitle = `Violation Logged · Cannot Apply ${muteMinutes}m Timeout`;
        warningBody = `<@${message.author.id}>, bawal magmura dito! (Warning #${nextWarnings}).\n\n**Why mute didn't apply:** ${muteFailHint}`;
      }

      const warnEmbed = {
        color: embedColor,
        title: warningTitle,
        description: warningBody,
        footer: {
          text: options.isEdit
            ? 'Sacred Auto-Moderation (Edited Message) · Strictly Enforced'
            : 'Sacred Auto-Moderation · Strictly Enforced',
        },
        timestamp: new Date().toISOString(),
      };

      if ('send' in message.channel) {
        await message.channel.send({ embeds: [warnEmbed] }).catch(() => {});
      }
      if (rules.mod_log_channel_id && rules.mod_log_channel_id !== message.channelId) {
        await sendToModLogChannel(guild, rules.mod_log_channel_id, {
          embeds: [
            {
              ...warnEmbed,
              fields: [
                { name: 'User', value: `<@${message.author.id}> (${message.author.tag})`, inline: true },
                { name: 'Channel', value: `<#${message.channelId}>`, inline: true },
                { name: 'Matched', value: `||${detection.matchedTerm}||`, inline: true },
              ],
            },
          ],
        });
      }

      recordIncident({
        guild_id: guild.id,
        guild_name: guild.name,
        channel_id: message.channelId,
        channel_name: channelName,
        user_id: message.author.id,
        user_tag: message.author.tag,
        rule_type: 'profanity',
        action_taken: actionTaken,
        warnings_after: nextWarnings,
        mute_minutes: muteMinutes,
        matched_term: detection.matchedTerm,
        reason: detection.reason,
        message_excerpt: message.content,
      });

      logActivity(
        'warn',
        'bot',
        `Profanity rule triggered by ${message.author.tag} in '${guild.name}' (${actionTaken}, warnings=${nextWarnings})`
      );

      return { handled: true, rule: 'profanity', action: actionTaken };
    }
  }

  return { handled: false };
}

export function buildRulesEmbedPayload(guildName?: string, botName = 'Sacred AI') {
  const rules = getModerationRules();
  const description =
    rules.rules_description ||
    [
      `1. **Bawal Magmura** — Mahigpit na ipinagbabawal ang pagmumura (hal. *boang, yaw/yawa, putangina, inamo*).`,
      `• **${rules.max_warnings} Warnings** bago ma-mute -> sa pang-${rules.max_warnings} warning ay **${rules.first_mute_minutes} minutes mute**.`,
      `• **Repeat Offense** -> kapag inulit ulit, automatic **${rules.repeat_mute_minutes} minutes mute**.`,
      ``,
      `2. **Bawal ang Malalaswang Litrato / NSFW (Sacred AI Auto-Ban)**`,
      `• Automatic made-detect ni **Sacred AI** ang malalaswang katawan ng babae o lalaki o private parts at **automatic BAN** agad sa server.`,
    ].join('\n');

  return {
    embeds: [
      {
        color: 0x5865f2,
        author: {
          name: `${guildName || 'Discord Server'} · Official Rules`,
        },
        title: rules.rules_title || 'STRICT SERVER RULES & SACRED AI GUARD',
        description,
        fields: [
          {
            name: 'Profanity Escalation',
            value: `${rules.max_warnings} Warnings → ${rules.first_mute_minutes}m Mute → ${rules.repeat_mute_minutes}m Repeat Mute`,
            inline: true,
          },
          {
            name: 'NSFW / Explicit Media',
            value:
              rules.nsfw_action === 'ban'
                ? 'Sacred AI Detection → Instant Ban'
                : rules.nsfw_action === 'timeout'
                  ? `Sacred AI Detection → ${rules.repeat_mute_minutes}m Mute`
                  : 'Sacred AI Detection → Delete',
            inline: true,
          },
        ],
        footer: {
          text: `${botName} · Strictly Enforced 24/7`,
        },
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

export interface GuildModerationPermissionStatus {
  guildId: string;
  guildName: string;
  manageMessages: boolean;
  moderateMembers: boolean;
  banMembers: boolean;
  administrator: boolean;
  botRoleName: string;
  botRolePosition: number;
  highestServerRoleName: string;
  highestServerRolePosition: number;
}

export async function inspectBotGuildPermissions(
  client: Client | null
): Promise<GuildModerationPermissionStatus[]> {
  if (!client || !client.isReady()) return [];

  const results: GuildModerationPermissionStatus[] = [];
  for (const guild of client.guilds.cache.values()) {
    const me = guild.members.me || (await guild.members.fetchMe().catch(() => null));
    const perms = me?.permissions;
    const highestRole = guild.roles.highest;
    const botTopRole = me?.roles.highest;

    results.push({
      guildId: guild.id,
      guildName: guild.name,
      manageMessages: Boolean(perms?.has(PermissionsBitField.Flags.ManageMessages)),
      moderateMembers: Boolean(perms?.has(PermissionsBitField.Flags.ModerateMembers)),
      banMembers: Boolean(perms?.has(PermissionsBitField.Flags.BanMembers)),
      administrator: Boolean(perms?.has(PermissionsBitField.Flags.Administrator)),
      botRoleName: botTopRole?.name || '@everyone',
      botRolePosition: botTopRole?.position ?? 0,
      highestServerRoleName: highestRole?.name || '@everyone',
      highestServerRolePosition: highestRole?.position ?? 0,
    });
  }
  return results;
}
