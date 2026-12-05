import path from 'path';
import { pathToFileURL } from 'url';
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
import { decryptSecret, redactSecrets } from './credentialService.ts';
import { logActivity } from './logService.ts';

export type NsfwAction = 'ban' | 'mute_then_ban' | 'timeout' | 'delete';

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
    row.nsfw_action === 'mute_then_ban' || row.nsfw_action === 'timeout' || row.nsfw_action === 'delete'
      ? row.nsfw_action
      : 'ban';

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
    updates.nsfw_action === 'ban' ||
    updates.nsfw_action === 'mute_then_ban' ||
    updates.nsfw_action === 'timeout' ||
    updates.nsfw_action === 'delete'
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

interface HasDataProviderRow {
  provider_key: string;
  api_endpoint: string;
  api_key_encrypted: string;
  model_name: string;
  timeout_ms: number;
}

interface HasDataResolvedConfig {
  apiKey: string;
  endpoint: string;
  model: string;
  timeoutMs: number;
}

function getHasDataModerationConfig(): HasDataResolvedConfig | null {
  const sacredRow = db
    .prepare('SELECT provider_key, api_endpoint, api_key_encrypted, model_name, timeout_ms FROM ai_providers WHERE provider_key = ?')
    .get('sacred_hasdata') as HasDataProviderRow | undefined;

  const gptRow = db
    .prepare('SELECT provider_key, api_endpoint, api_key_encrypted, model_name, timeout_ms FROM ai_providers WHERE provider_key = ?')
    .get('chatgpt_mcp') as HasDataProviderRow | undefined;

  const sacredKey = sacredRow?.api_key_encrypted ? decryptSecret(sacredRow.api_key_encrypted) : '';
  const gptKey = gptRow?.api_key_encrypted ? decryptSecret(gptRow.api_key_encrypted) : '';
  const envKey = (process.env.HASDATA_API_KEY || '').trim();
  const apiKey = (sacredKey || gptKey || envKey).trim();

  if (!apiKey) return null;

  const endpoint = (
    sacredRow?.api_endpoint ||
    gptRow?.api_endpoint ||
    'https://mcp.hasdata.com/mcp?apis=chatgpt'
  ).trim();

  const endpointCheck = validateOutboundEndpoint(endpoint);
  if (!endpointCheck.valid) {
    throw new Error(endpointCheck.error || 'Blocked invalid HasData endpoint.');
  }

  return {
    apiKey,
    endpoint,
    model: (sacredRow?.model_name || gptRow?.model_name || 'gpt-auto').trim(),
    timeoutMs: Number(sacredRow?.timeout_ms || gptRow?.timeout_ms || 45000),
  };
}

async function callHasDataModeration(params: {
  systemPrompt: string;
  prompt: string;
}): Promise<{ text: string; model: string }> {
  const cfg = getHasDataModerationConfig();
  if (!cfg) {
    throw new Error(
      'HasData API key is not configured. Add your HasData key in AI Config (Sacred AI / GPT) or set HASDATA_API_KEY in Settings > Secrets.'
    );
  }

  const modPath = path.resolve(process.cwd(), 'providers', 'sacred_hasdata.js');
  const mod = (await import(pathToFileURL(modPath).href)).default as {
    generate: (args: {
      apiKey: string;
      endpoint: string;
      model: string;
      systemPrompt: string;
      history: Array<{ role: string; content: string }>;
      prompt: string;
      timeoutMs: number;
    }) => Promise<{ text: string; model: string }>;
  };

  return mod.generate({
    apiKey: cfg.apiKey,
    endpoint: cfg.endpoint,
    model: cfg.model,
    systemPrompt: params.systemPrompt,
    history: [],
    prompt: params.prompt,
    timeoutMs: cfg.timeoutMs,
  });
}

function parseJsonObjectLoose<T>(rawText: string): T | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return null;

  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(unfenced) as T;
  } catch {
    const start = unfenced.indexOf('{');
    const end = unfenced.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(unfenced.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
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

  const hasDataCfg = getHasDataModerationConfig();
  if (!hasDataCfg) {
    return { flagged: false, matchedTerm: '', source: 'none', reason: '' };
  }

  try {
    const response = await callHasDataModeration({
      systemPrompt:
        'You are Sacred AI, a strict Discord profanity moderator for English, Tagalog, and Bisaya communities. Only flag genuine swearing, slurs, or censored curse attempts (like p*tangina, y*wa, b0ang). Do NOT flag polite or normal conversation. Reply ONLY with compact JSON: {"isProfanity":boolean,"matchedTerm":string,"reason":string}.',
      prompt: `Analyze this Discord message for profanity or obfuscated Filipino/Bisaya/English curse words:\n"${text.slice(0, 600)}"`,
    });

    const parsed = parseJsonObjectLoose<{
      isProfanity?: boolean;
      matchedTerm?: string;
      reason?: string;
    }>(response.text);

    if (parsed?.isProfanity) {
      return {
        flagged: true,
        matchedTerm: (parsed.matchedTerm || 'obfuscated profanity').slice(0, 64),
        source: 'sacred_ai',
        reason: parsed.reason || 'Sacred AI (HasData) detected censored or obfuscated profanity.',
      };
    }
  } catch (err) {
    logActivity('warn', 'ai', `Sacred AI (HasData) profanity check skipped: ${redactSecrets(err instanceof Error ? err.message : String(err))}`);
  }

  return { flagged: false, matchedTerm: '', source: 'none', reason: '' };
}

// ============================================================
// Sacred AI NSFW / Explicit Image Detection (Local Vision + HasData)
// ============================================================

const MAX_SCAN_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp)(\?|$)/i;

interface NsfwPrediction {
  className: 'Drawing' | 'Hentai' | 'Neutral' | 'Porn' | 'Sexy' | string;
  probability: number;
}

interface NsfwModelLike {
  classify: (img: unknown, topk?: number) => Promise<NsfwPrediction[]>;
}

let cachedNsfwModelPromise: Promise<NsfwModelLike> | null = null;

async function getNsfwVisionModel(): Promise<NsfwModelLike> {
  if (!cachedNsfwModelPromise) {
    cachedNsfwModelPromise = (async () => {
      const nsfwMod = (await import('nsfwjs')) as unknown as {
        load?: () => Promise<NsfwModelLike>;
        default?: { load?: () => Promise<NsfwModelLike> };
      };
      const loadFn = nsfwMod.load || nsfwMod.default?.load;
      if (typeof loadFn !== 'function') {
        throw new Error('Failed to initialize Sacred AI local NSFW vision model.');
      }
      return await loadFn();
    })().catch((err) => {
      cachedNsfwModelPromise = null;
      throw err;
    });
  }
  return cachedNsfwModelPromise;
}

export async function scanImageBufferWithSacredAI(
  imageBuffer: Buffer,
  _mimeType: string
): Promise<ImageModerationResult> {
  if (!imageBuffer || imageBuffer.byteLength === 0) {
    throw new Error('Image buffer is empty.');
  }
  if (imageBuffer.byteLength > MAX_SCAN_IMAGE_BYTES) {
    throw new Error('Image exceeds the 10 MB scan limit.');
  }

  const [{ default: sharp }, tf, model] = await Promise.all([
    import('sharp'),
    import('@tensorflow/tfjs'),
    getNsfwVisionModel(),
  ]);

  let rawRgb: Buffer;
  try {
    rawRgb = await sharp(imageBuffer, { animated: false })
      .rotate()
      .removeAlpha()
      .resize(224, 224, { fit: 'cover' })
      .raw()
      .toBuffer();
  } catch {
    throw new Error('Could not decode image file. Please upload a valid PNG, JPG, WebP, or GIF image.');
  }

  const tensor = tf.tensor3d(new Int32Array(rawRgb), [224, 224, 3], 'int32');
  let predictions: NsfwPrediction[];
  try {
    predictions = await model.classify(tensor, 5);
  } finally {
    tensor.dispose();
  }

  const scoreMap = new Map<string, number>();
  for (const p of predictions) {
    scoreMap.set(p.className, Number(p.probability) || 0);
  }

  const porn = scoreMap.get('Porn') ?? 0;
  const hentai = scoreMap.get('Hentai') ?? 0;
  const sexy = scoreMap.get('Sexy') ?? 0;
  const neutral = scoreMap.get('Neutral') ?? 0;
  const drawing = scoreMap.get('Drawing') ?? 0;

  const combinedExplicit = Math.min(1, porn + hentai);
  const flagged =
    porn >= 0.45 ||
    hentai >= 0.50 ||
    combinedExplicit >= 0.55 ||
    (sexy >= 0.85 && combinedExplicit >= 0.15);

  const pct = (v: number) => `${Math.round(v * 100)}%`;

  if (flagged) {
    const category =
      porn >= hentai
        ? porn >= 0.75
          ? 'explicit_nudity'
          : 'sexual_act'
        : 'explicit_nudity';
    const confidence = Math.max(porn, hentai, combinedExplicit, sexy >= 0.85 ? sexy : 0);
    const defaultReason = `Explicit NSFW imagery detected (Porn ${pct(porn)}, Hentai ${pct(hentai)}, Sexy ${pct(sexy)}).`;

    return {
      isExplicitNsfw: true,
      category,
      confidence: Number(Math.min(1, confidence).toFixed(4)),
      reason: defaultReason,
      model: 'sacred-vision-mobilenetv2',
    };
  }

  const safeConfidence = Math.min(1, Math.max(neutral, drawing, neutral + drawing));
  return {
    isExplicitNsfw: false,
    category: 'safe',
    confidence: Number(safeConfidence.toFixed(4)),
    reason:
      sexy >= 0.45
        ? `Image appears suggestive but below explicit ban threshold (Sexy ${pct(sexy)}, Neutral ${pct(neutral)}).`
        : `Image appears safe (Neutral ${pct(neutral)}, Drawing ${pct(drawing)}).`,
    model: 'sacred-vision-mobilenetv2',
  };
}

export async function scanImageUrlWithSacredAI(imageUrl: string): Promise<ImageModerationResult> {
  const cleanUrl = (imageUrl || '').trim();
  const check = validateOutboundEndpoint(cleanUrl);
  if (!check.valid) {
    throw new Error(check.error || 'Please provide a valid public http/https image URL.');
  }

  const downloaded = await fetchDiscordImageBuffer(cleanUrl);
  if (!downloaded) {
    throw new Error('Could not download the image from that URL. Make sure the link is public and points directly to an image.');
  }

  return scanImageBufferWithSacredAI(downloaded.buffer, downloaded.mimeType);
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

export function getUserNsfwOffenseCount(guildId: string, userId: string): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM moderation_incidents
       WHERE guild_id = ? AND user_id = ? AND rule_type = 'nsfw_image'`
    )
    .get(guildId, userId) as { cnt: number } | undefined;
  return Number(row?.cnt || 0);
}

export function recordNsfwSlashIncident(params: {
  guildId: string;
  guildName: string;
  channelId: string;
  channelName: string;
  userId: string;
  userTag: string;
  actionTaken: string;
  offenseNumber: number;
  muteMinutes: number;
  category: string;
  reason: string;
}): void {
  recordIncident({
    guild_id: params.guildId,
    guild_name: params.guildName,
    channel_id: params.channelId,
    channel_name: params.channelName,
    user_id: params.userId,
    user_tag: params.userTag,
    rule_type: 'nsfw_image',
    action_taken: params.actionTaken,
    warnings_after: params.offenseNumber,
    mute_minutes: params.muteMinutes,
    matched_term: params.category,
    reason: params.reason,
    message_excerpt: '[Slash command image attachment]',
  });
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
      try {
        const verdict = await scanImageUrlWithSacredAI(img.url);
        if (verdict.isExplicitNsfw) {
          await message.delete().catch(() => {});

          const prevNsfwCount = getUserNsfwOffenseCount(guild.id, message.author.id);
          const offenseNumber = prevNsfwCount + 1;
          const nsfwFirstMuteMin = rules.first_mute_minutes || 2;
          const shouldBan =
            rules.nsfw_action === 'ban' ||
            (rules.nsfw_action === 'mute_then_ban' && offenseNumber >= 2);
          const shouldMute =
            rules.nsfw_action === 'timeout' ||
            (rules.nsfw_action === 'mute_then_ban' && offenseNumber === 1);

          let actionTaken = 'delete_only';
          let actionLabel = 'Message Deleted';
          let appliedMuteMinutes = 0;

          if (shouldBan) {
            try {
              await message.author
                .send(
                  rules.nsfw_action === 'mute_then_ban'
                    ? `You were permanently banned from **${guild.name}** by Sacred AI for a repeat (2nd) NSFW image violation (${verdict.reason}).`
                    : `You were banned from **${guild.name}** by Sacred AI for sending explicit/NSFW imagery (${verdict.reason}).`
                )
                .catch(() => {});

              await guild.members.ban(message.author.id, {
                deleteMessageSeconds: 3600,
                reason: `Sacred AI NSFW Guard (offense #${offenseNumber}): ${verdict.category} — ${verdict.reason}`.slice(0, 500),
              });
              actionTaken = 'ban';
              actionLabel =
                rules.nsfw_action === 'mute_then_ban'
                  ? `Banned Permanently (Offense #${offenseNumber})`
                  : 'Banned Permanently';
            } catch (banErr) {
              actionTaken = 'warn_no_perm';
              actionLabel = 'Deleted (Missing Ban Permission / Role Hierarchy)';
              logActivity(
                'warn',
                'bot',
                `Sacred AI detected NSFW from ${message.author.tag} in '${guild.name}', deleted message but could not ban: ${redactSecrets(banErr instanceof Error ? banErr.message : String(banErr))}`
              );
            }
          } else if (shouldMute) {
            const muteMins = rules.nsfw_action === 'mute_then_ban' ? nsfwFirstMuteMin : rules.repeat_mute_minutes;
            try {
              const member =
                message.member || (await guild.members.fetch(message.author.id).catch(() => null));
              if (member) {
                await member.timeout(
                  muteMins * 60 * 1000,
                  `Sacred AI NSFW Guard (1st offense): ${verdict.reason}`.slice(0, 500)
                );
                appliedMuteMinutes = muteMins;
                actionTaken = `mute_${muteMins}m`;
                actionLabel =
                  rules.nsfw_action === 'mute_then_ban'
                    ? `Muted (${muteMins}m) — Final Warning (Next = Ban)`
                    : `Muted (${muteMins}m)`;

                await message.author
                  .send(
                    rules.nsfw_action === 'mute_then_ban'
                      ? `You were muted for **${muteMins} minutes** in **${guild.name}** by Sacred AI for sending explicit/NSFW imagery (1st offense). **Next NSFW attempt will result in a permanent BAN.**`
                      : `You were muted for **${muteMins} minutes** in **${guild.name}** by Sacred AI for sending explicit/NSFW imagery.`
                  )
                  .catch(() => {});
              } else {
                actionTaken = 'warn_no_perm';
                actionLabel = 'Deleted (Member Not Found for Timeout)';
              }
            } catch (muteErr) {
              actionTaken = 'warn_no_perm';
              actionLabel = 'Deleted (Missing Timeout Permission / Role Hierarchy)';
              logActivity(
                'warn',
                'bot',
                `Sacred AI detected NSFW from ${message.author.tag} in '${guild.name}', deleted message but could not timeout: ${redactSecrets(muteErr instanceof Error ? muteErr.message : String(muteErr))}`
              );
            }
          }

          const alertEmbed = {
            color: shouldBan ? 0xdc2626 : 0xf59e0b,
            title:
              rules.nsfw_action === 'mute_then_ban' && offenseNumber === 1
                ? 'Sacred AI · NSFW Warning (1st Offense — Muted)'
                : 'Sacred AI · Zero-Tolerance NSFW Violation',
            description:
              rules.nsfw_action === 'mute_then_ban' && offenseNumber === 1
                ? `<@${message.author.id}> (\`${message.author.tag}\`) sent explicit/NSFW visual media. **2nd attempt = Permanent BAN.**`
                : `<@${message.author.id}> (\`${message.author.tag}\`) sent explicit/NSFW visual media violating server rules.`,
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
            warnings_after: offenseNumber,
            mute_minutes: appliedMuteMinutes,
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

      let warningTitle = `Warning ${nextWarnings}/${rules.max_warnings} · No Profanity Allowed`;
      let warningBody = `<@${message.author.id}>, profanity is not allowed in this server. This is **Warning ${nextWarnings}/${rules.max_warnings}**. Reaching **${rules.max_warnings} warnings** will automatically **mute you for ${rules.first_mute_minutes} minutes**.`;
      let embedColor = 0xd97706;

      if (muteMinutes > 0 && actionTaken !== 'warn_no_perm') {
        embedColor = 0xdc2626;
        if (nextMuteCount === 1) {
          warningTitle = `Warning ${nextWarnings}/${rules.max_warnings} · Muted for ${muteMinutes} Minutes`;
          warningBody = `<@${message.author.id}>, you have reached **${rules.max_warnings}/${rules.max_warnings} warnings** for profanity and have been muted for **${muteMinutes} minutes**.\nRepeat offenses after this mute will automatically trigger a **${rules.repeat_mute_minutes}-minute mute**.`;
        } else {
          warningTitle = `Repeat Offense · Muted for ${muteMinutes} Minutes`;
          warningBody = `<@${message.author.id}>, you violated the no-profanity rule again after **${rules.max_warnings} warnings**. You have been muted for **${muteMinutes} minutes** (Total Warnings: **${nextWarnings}**).`;
        }
      } else if (actionTaken === 'warn_no_perm') {
        embedColor = 0xdc2626;
        warningTitle = `Violation Logged · Cannot Apply ${muteMinutes}m Timeout`;
        warningBody = `<@${message.author.id}>, profanity is not allowed in this server (Warning #${nextWarnings}).\n\n**Why mute didn't apply:** ${muteFailHint}`;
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
      `1. **Strict No-Profanity Policy** — Swearing, slurs, and abusive language (English, Filipino, or Bisaya) are strictly prohibited.`,
      `• **${rules.max_warnings}-Warning Rule:** You receive **${rules.max_warnings} warnings** before a mute. On warning #${rules.max_warnings}, you are automatically **muted for ${rules.first_mute_minutes} minutes**.`,
      `• **Repeat Offense:** Further profanity after being muted triggers an automatic **${rules.repeat_mute_minutes}-minute mute**.`,
      ``,
      `2. **No Explicit / NSFW Images (Sacred AI Guard)**`,
      `• Explicit nudity, pornography, or exposed private parts are strictly prohibited and automatically deleted by **Sacred AI**.`,
      rules.nsfw_action === 'mute_then_ban'
        ? `• **Escalation:** 1st attempt = **${rules.first_mute_minutes}-minute mute** · 2nd attempt = **permanent BAN**.`
        : rules.nsfw_action === 'ban'
          ? `• **Zero Tolerance:** Violations result in an **automatic permanent BAN**.`
          : `• **Enforcement:** Violations are automatically deleted and moderated.`,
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
                : rules.nsfw_action === 'mute_then_ban'
                  ? `1st Offense → ${rules.first_mute_minutes}m Mute · 2nd Offense → Ban`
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
