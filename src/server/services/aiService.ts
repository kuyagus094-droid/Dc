import crypto from 'crypto';
import path from 'path';
import { pathToFileURL } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { db } from '../config/database.ts';
import { validateOutboundEndpoint } from '../middleware/validation.ts';
import { decryptSecret, encryptSecret, maskSecretHint, redactSecrets } from './credentialService.ts';
import { logActivity } from './logService.ts';

export interface ProviderConfigRow {
  provider_key: string;
  display_name: string;
  enabled: number;
  api_endpoint: string;
  api_key_encrypted: string;
  model_name: string;
  system_prompt: string;
  max_tokens: number;
  temperature: number;
  timeout_ms: number;
  updated_at: string;
}

export interface SafeProviderConfig {
  provider_key: string;
  display_name: string;
  enabled: boolean;
  api_endpoint: string;
  has_api_key: boolean;
  api_key_hint: string;
  env_key_available: boolean;
  model_name: string;
  system_prompt: string;
  max_tokens: number;
  temperature: number;
  timeout_ms: number;
  updated_at: string;
}

export interface AIImageInput {
  url?: string;
  base64?: string;
  mimeType?: string;
  filename?: string;
}

interface NormalizedImage {
  base64: string;
  mimeType: string;
  filename?: string;
}

interface ProviderModule {
  key: string;
  name: string;
  generate: (params: {
    apiKey: string;
    endpoint: string;
    model: string;
    systemPrompt: string;
    history: Array<{ role: string; content: string }>;
    prompt: string;
    images?: NormalizedImage[];
    maxTokens: number;
    temperature: number;
    timeoutMs: number;
  }) => Promise<{ text: string; model: string; tokensUsed?: number }>;
}

const MAX_AI_IMAGE_BYTES = 10 * 1024 * 1024;

async function normalizeAIImages(images?: AIImageInput[]): Promise<NormalizedImage[]> {
  if (!Array.isArray(images) || images.length === 0) return [];
  const results: NormalizedImage[] = [];

  for (const item of images.slice(0, 3)) {
    if (!item) continue;
    const hintMime =
      item.mimeType && item.mimeType.startsWith('image/')
        ? item.mimeType.split(';')[0]
        : 'image/jpeg';

    if (typeof item.base64 === 'string' && item.base64.trim()) {
      const stripped = item.base64.trim().replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
      const buf = Buffer.from(stripped, 'base64');
      if (buf.byteLength > 0 && buf.byteLength <= MAX_AI_IMAGE_BYTES) {
        results.push({
          base64: buf.toString('base64'),
          mimeType: hintMime,
          filename: item.filename,
        });
      }
      continue;
    }

    if (typeof item.url === 'string' && item.url.trim()) {
      const cleanUrl = item.url.trim();
      const check = validateOutboundEndpoint(cleanUrl);
      if (!check.valid) continue;

      try {
        const res = await fetch(cleanUrl, {
          method: 'GET',
          signal: AbortSignal.timeout(12000),
          headers: { 'User-Agent': 'SacredAIImageFetcher/1.0' },
        });
        if (!res.ok) continue;
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct && !ct.startsWith('image/') && !ct.includes('octet-stream')) continue;
        const ab = await res.arrayBuffer();
        if (ab.byteLength === 0 || ab.byteLength > MAX_AI_IMAGE_BYTES) continue;
        const resolvedMime = ct.startsWith('image/') ? ct.split(';')[0] : hintMime;
        results.push({
          base64: Buffer.from(ab).toString('base64'),
          mimeType: resolvedMime,
          filename: item.filename,
        });
      } catch {
        // skip unreachable image URL
      }
    }
  }

  return results;
}

async function inspectImagesWithSacredVision(
  images: NormalizedImage[],
  userPrompt: string
): Promise<string> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error(
      'Image vision requires GEMINI_API_KEY in Settings > Secrets so Sacred AI can read uploaded images before sending context to HasData.'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const parts: Array<
    | { inlineData: { mimeType: string; data: string } }
    | { text: string }
  > = images.map((img) => ({
    inlineData: {
      mimeType: img.mimeType || 'image/jpeg',
      data: img.base64,
    },
  }));

  parts.push({
    text: `Inspect the attached image(s) accurately for a downstream assistant answering: "${userPrompt.slice(0, 240)}". List: (1) what game/app/website/scene/subject it shows, (2) exact readable on-screen text/OCR, buttons, titles, and UI labels, (3) characters, vehicles, objects, colors, and layout. Be strictly factual, concise, and under 580 characters.`,
  });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction:
        'You are Sacred AI Visual Detector. Extract dense, strictly factual visual details and exact OCR text from uploaded images so the Sacred HasData assistant can answer accurately. Never hallucinate unseen details.',
    },
  });

  const blockReason = String(response.promptFeedback?.blockReason || '').toUpperCase();
  const finishReason = String(response.candidates?.[0]?.finishReason || '').toUpperCase();
  if (
    blockReason.includes('SAFETY') ||
    blockReason.includes('PROHIBITED') ||
    finishReason.includes('SAFETY') ||
    finishReason.includes('IMAGE_SAFETY')
  ) {
    throw new Error('Attached image was blocked by Sacred AI visual safety filter.');
  }

  const summary = (response.text || '').replace(/\s+/g, ' ').trim();
  if (!summary) {
    throw new Error('Sacred AI visual detector could not extract details from the attached image.');
  }

  return summary.slice(0, 620);
}

const PROVIDERS_DIR = path.resolve(process.cwd(), 'providers');

async function loadProviderModule(providerKey: string): Promise<ProviderModule> {
  const safeKeys = ['gemini', 'custom', 'chatgpt_mcp', 'sacred_hasdata'];
  if (!safeKeys.includes(providerKey)) {
    throw new Error(`Unsupported AI provider: ${providerKey}`);
  }
  const filePath = path.resolve(PROVIDERS_DIR, `${providerKey}.js`);
  if (!filePath.startsWith(PROVIDERS_DIR + path.sep)) {
    throw new Error('Invalid provider path.');
  }
  const mod = await import(pathToFileURL(filePath).href);
  return mod.default as ProviderModule;
}

function resolveProviderApiKey(providerRow: ProviderConfigRow): string {
  const ownKey = decryptSecret(providerRow.api_key_encrypted);
  if (ownKey) return ownKey;

  if (providerRow.provider_key === 'sacred_hasdata') {
    const gptRow = db
      .prepare('SELECT api_key_encrypted FROM ai_providers WHERE provider_key = ?')
      .get('chatgpt_mcp') as Pick<ProviderConfigRow, 'api_key_encrypted'> | undefined;
    const sharedKey = gptRow?.api_key_encrypted ? decryptSecret(gptRow.api_key_encrypted) : '';
    if (sharedKey) return sharedKey;
  }

  return '';
}

export function listProvidersSafe(): SafeProviderConfig[] {
  const rows = db.prepare('SELECT * FROM ai_providers ORDER BY rowid ASC').all() as ProviderConfigRow[];
  const gptRow = rows.find((r) => r.provider_key === 'chatgpt_mcp');
  const hasSharedHasDataKey = Boolean(gptRow && decryptSecret(gptRow.api_key_encrypted));

  return rows.map((row) => {
    const decrypted = decryptSecret(row.api_key_encrypted);
    const envAvailable =
      (row.provider_key === 'gemini' && Boolean(process.env.GEMINI_API_KEY?.trim())) ||
      (row.provider_key === 'chatgpt_mcp' && Boolean(process.env.HASDATA_API_KEY?.trim())) ||
      (row.provider_key === 'sacred_hasdata' &&
        (Boolean(process.env.HASDATA_API_KEY?.trim()) || hasSharedHasDataKey));

    return {
      provider_key: row.provider_key,
      display_name: row.display_name,
      enabled: Boolean(row.enabled),
      api_endpoint: row.api_endpoint,
      has_api_key: Boolean(decrypted),
      api_key_hint: decrypted ? maskSecretHint(decrypted) : '',
      env_key_available: envAvailable,
      model_name: row.model_name,
      system_prompt: row.system_prompt,
      max_tokens: row.max_tokens,
      temperature: row.temperature,
      timeout_ms: row.timeout_ms,
      updated_at: row.updated_at,
    };
  });
}

export function updateProviderConfig(
  providerKey: string,
  updates: {
    enabled?: boolean;
    api_endpoint?: string;
    api_key?: string;
    clear_api_key?: boolean;
    model_name?: string;
    system_prompt?: string;
    max_tokens?: number;
    temperature?: number;
    timeout_ms?: number;
  }
): SafeProviderConfig {
  const existing = db
    .prepare('SELECT * FROM ai_providers WHERE provider_key = ?')
    .get(providerKey) as ProviderConfigRow | undefined;

  if (!existing) {
    throw new Error(`Provider '${providerKey}' not found.`);
  }

  let nextEndpoint = existing.api_endpoint;
  if (typeof updates.api_endpoint === 'string' && updates.api_endpoint.trim()) {
    const check = validateOutboundEndpoint(updates.api_endpoint);
    if (!check.valid) {
      throw new Error(check.error || 'Invalid API endpoint URL.');
    }
    nextEndpoint = updates.api_endpoint.trim();
  }

  let nextEncryptedKey = existing.api_key_encrypted;
  if (updates.clear_api_key) {
    nextEncryptedKey = '';
  } else if (typeof updates.api_key === 'string' && updates.api_key.trim()) {
    nextEncryptedKey = encryptSecret(updates.api_key.trim());
  }

  const nextEnabled = typeof updates.enabled === 'boolean' ? (updates.enabled ? 1 : 0) : existing.enabled;
  const nextModel = typeof updates.model_name === 'string' && updates.model_name.trim()
    ? updates.model_name.trim()
    : existing.model_name;
  const nextSystemPrompt = typeof updates.system_prompt === 'string'
    ? updates.system_prompt.trim()
    : existing.system_prompt;
  const nextMaxTokens = typeof updates.max_tokens === 'number'
    ? Math.min(Math.max(Math.round(updates.max_tokens), 64), 32000)
    : existing.max_tokens;
  const nextTemp = typeof updates.temperature === 'number'
    ? Math.min(Math.max(updates.temperature, 0), 2)
    : existing.temperature;
  const nextTimeout = typeof updates.timeout_ms === 'number'
    ? Math.min(Math.max(Math.round(updates.timeout_ms), 3000), 120000)
    : existing.timeout_ms;

  db.prepare(`
    UPDATE ai_providers
    SET enabled = ?, api_endpoint = ?, api_key_encrypted = ?, model_name = ?,
        system_prompt = ?, max_tokens = ?, temperature = ?, timeout_ms = ?,
        updated_at = datetime('now')
    WHERE provider_key = ?
  `).run(
    nextEnabled,
    nextEndpoint,
    nextEncryptedKey,
    nextModel,
    nextSystemPrompt,
    nextMaxTokens,
    nextTemp,
    nextTimeout,
    providerKey
  );

  logActivity('info', 'ai', `Updated configuration for AI provider '${existing.display_name}'`);
  const updated = listProvidersSafe().find((p) => p.provider_key === providerKey)!;
  return updated;
}

export function getOrCreateConversation(options: {
  conversationId?: string;
  source: 'web' | 'discord';
  channelOrUserId?: string;
  title?: string;
}): { id: string; title: string; source: 'web' | 'discord'; created_at: string; updated_at: string } {
  if (options.conversationId) {
    const found = db
      .prepare('SELECT * FROM conversations WHERE id = ? AND source = ?')
      .get(options.conversationId, options.source) as
      | { id: string; title: string; source: 'web' | 'discord'; created_at: string; updated_at: string }
      | undefined;
    if (found) return found;
  }

  if (options.source === 'discord' && options.channelOrUserId) {
    const foundDiscord = db
      .prepare('SELECT * FROM conversations WHERE source = ? AND channel_or_user_id = ?')
      .get('discord', options.channelOrUserId) as
      | { id: string; title: string; source: 'web' | 'discord'; created_at: string; updated_at: string }
      | undefined;
    if (foundDiscord) return foundDiscord;
  }

  const newId = options.conversationId || crypto.randomUUID();
  const title = (options.title || (options.source === 'web' ? 'New Conversation' : 'Discord Chat')).slice(0, 80);

  db.prepare(`
    INSERT INTO conversations (id, title, source, channel_or_user_id)
    VALUES (?, ?, ?, ?)
  `).run(newId, title, options.source, options.channelOrUserId || '');

  return db.prepare('SELECT * FROM conversations WHERE id = ?').get(newId) as {
    id: string;
    title: string;
    source: 'web' | 'discord';
    created_at: string;
    updated_at: string;
  };
}

export function clearDiscordConversation(channelOrUserId: string): number {
  const conv = db
    .prepare('SELECT id FROM conversations WHERE source = ? AND channel_or_user_id = ?')
    .get('discord', channelOrUserId) as { id: string } | undefined;
  if (!conv) return 0;
  const countRow = db
    .prepare('SELECT COUNT(*) as cnt FROM messages WHERE conversation_id = ?')
    .get(conv.id) as { cnt: number };
  db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(conv.id);
  return countRow.cnt;
}

export async function generateAIReply(params: {
  conversationId?: string;
  source: 'web' | 'discord';
  channelOrUserId?: string;
  title?: string;
  prompt: string;
  images?: AIImageInput[];
  providerOverride?: string;
}): Promise<{
  conversationId: string;
  userMessageId: string;
  assistantMessageId: string;
  reply: string;
  provider: string;
  model: string;
  latencyMs: number;
  createdAt: string;
}> {
  const botCfg = db.prepare('SELECT ai_provider FROM bot_config WHERE id = 1').get() as {
    ai_provider: string;
  };
  const rawProviderKey = params.providerOverride || botCfg?.ai_provider || 'chatgpt_mcp';
  const providerKey =
    rawProviderKey === 'sacred'
      ? 'sacred_hasdata'
      : rawProviderKey === 'gemini'
        ? 'chatgpt_mcp'
        : rawProviderKey;

  let providerRow = db
    .prepare('SELECT * FROM ai_providers WHERE provider_key = ?')
    .get(providerKey) as ProviderConfigRow | undefined;

  if (!providerRow && providerKey === 'gemini') {
    providerRow = {
      provider_key: 'gemini',
      display_name: 'Sacred AI',
      enabled: 1,
      api_endpoint: 'https://generativelanguage.googleapis.com',
      api_key_encrypted: '',
      model_name: 'gemini-4-hydrogen',
      system_prompt:
        'You are Sacred AI, a concise, helpful, and technically accurate assistant supporting users across Discord and the Sacred web dashboard.',
      max_tokens: 1500,
      temperature: 0.7,
      timeout_ms: 30000,
      updated_at: new Date().toISOString(),
    };
  }

  if (!providerRow) {
    throw new Error(`Configured AI provider '${providerKey}' does not exist.`);
  }
  if (!providerRow.enabled) {
    throw new Error(`AI provider '${providerRow.display_name}' is currently disabled in AI Configuration.`);
  }

  // Validate custom/external endpoint before calling
  if (providerKey !== 'gemini') {
    const endpointCheck = validateOutboundEndpoint(providerRow.api_endpoint);
    if (!endpointCheck.valid) {
      throw new Error(endpointCheck.error || 'Blocked invalid AI endpoint.');
    }
  }

  const conv = getOrCreateConversation({
    conversationId: params.conversationId,
    source: params.source,
    channelOrUserId: params.channelOrUserId,
    title: params.title || params.prompt.slice(0, 48),
  });

  // Load recent history before inserting current message
  const historyRows = db
    .prepare(
      `SELECT role, content FROM messages
       WHERE conversation_id = ?
       ORDER BY rowid DESC LIMIT 20`
    )
    .all(conv.id) as Array<{ role: string; content: string }>;
  historyRows.reverse();

  const normalizedImages = await normalizeAIImages(params.images);
  const storedUserContent =
    normalizedImages.length > 0
      ? `[${normalizedImages.length} image${normalizedImages.length > 1 ? 's' : ''} attached]\n${params.prompt}`
      : params.prompt;

  // Save user message
  const userMessageId = crypto.randomUUID();
  db.prepare(`
    INSERT INTO messages (id, conversation_id, role, content)
    VALUES (?, ?, 'user', ?)
  `).run(userMessageId, conv.id, storedUserContent);

  // Update conversation title if it was default 'New Conversation'
  if (conv.title === 'New Conversation' && params.source === 'web') {
    const cleanTitle = params.prompt.replace(/\s+/g, ' ').trim().slice(0, 44);
    db.prepare(`UPDATE conversations SET title = ?, updated_at = datetime('now') WHERE id = ?`).run(
      cleanTitle || 'New Conversation',
      conv.id
    );
  } else {
    db.prepare(`UPDATE conversations SET updated_at = datetime('now') WHERE id = ?`).run(conv.id);
  }

  const start = Date.now();
  try {
    const mod = await loadProviderModule(providerKey);
    const decryptedKey = resolveProviderApiKey(providerRow);

    let effectivePrompt = params.prompt;
    const publicImageUrls = (params.images || [])
      .map((img) => (typeof img?.url === 'string' ? img.url.trim() : ''))
      .filter((u) => u && validateOutboundEndpoint(u).valid)
      .slice(0, 3);

    if (normalizedImages.length > 0 && providerKey !== 'gemini') {
      if ((process.env.GEMINI_API_KEY || '').trim()) {
        const visualSummary = await inspectImagesWithSacredVision(normalizedImages, params.prompt);
        effectivePrompt = [
          `[Attached Image Detected (${normalizedImages.length}): ${visualSummary}]`,
          `[Instruction: Answer using the detected visual details above as what you directly see in the user's uploaded image. Never claim you cannot see an image.]`,
          `User: ${params.prompt}`,
        ].join('\n');
      } else if (publicImageUrls.length > 0) {
        effectivePrompt = [
          `Attached image URL(s):\n${publicImageUrls.join('\n')}`,
          `User: ${params.prompt}`,
        ].join('\n\n');
      } else {
        throw new Error(
          'HasData MCP cannot read raw local image uploads directly (it only accepts text prompts and public URLs). Send a public image URL instead.'
        );
      }
    }

    const result = await mod.generate({
      apiKey: decryptedKey,
      endpoint: providerRow.api_endpoint,
      model: providerRow.model_name,
      systemPrompt: providerRow.system_prompt,
      history: historyRows,
      prompt: effectivePrompt,
      images: normalizedImages,
      maxTokens: providerRow.max_tokens,
      temperature: providerRow.temperature,
      timeoutMs: providerRow.timeout_ms,
    });

    const latencyMs = Date.now() - start;
    const assistantMessageId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO messages (id, conversation_id, role, content, provider, model, latency_ms)
      VALUES (?, ?, 'assistant', ?, ?, ?, ?)
    `).run(assistantMessageId, conv.id, result.text, providerKey, result.model, latencyMs);

    const saved = db
      .prepare('SELECT created_at FROM messages WHERE id = ?')
      .get(assistantMessageId) as { created_at: string };

    logActivity(
      'success',
      'ai',
      `AI response generated via ${providerRow.display_name} (${result.model}) in ${latencyMs}ms [${params.source}]`
    );

    return {
      conversationId: conv.id,
      userMessageId,
      assistantMessageId,
      reply: result.text,
      provider: providerKey,
      model: result.model,
      latencyMs,
      createdAt: saved.created_at,
    };
  } catch (err) {
    const message = redactSecrets(err instanceof Error ? err.message : String(err));
    logActivity('error', 'ai', `AI request failed (${providerRow.display_name}): ${message}`, err);
    throw new Error(message);
  }
}

export async function testProviderConnection(providerKey: string): Promise<{
  ok: boolean;
  provider: string;
  model: string;
  latencyMs: number;
  preview: string;
}> {
  const providerRow = db
    .prepare('SELECT * FROM ai_providers WHERE provider_key = ?')
    .get(providerKey) as ProviderConfigRow | undefined;

  if (!providerRow) {
    throw new Error(`Provider '${providerKey}' not found.`);
  }

  if (providerKey !== 'gemini') {
    const endpointCheck = validateOutboundEndpoint(providerRow.api_endpoint);
    if (!endpointCheck.valid) {
      throw new Error(endpointCheck.error || 'Invalid AI endpoint URL.');
    }
  }

  const start = Date.now();
  const mod = await loadProviderModule(providerKey);
  const decryptedKey = resolveProviderApiKey(providerRow);
  const result = await mod.generate({
    apiKey: decryptedKey,
    endpoint: providerRow.api_endpoint,
    model: providerRow.model_name,
    systemPrompt: 'Respond with a brief one-sentence confirmation.',
    history: [],
    prompt: 'Confirm API connectivity.',
    maxTokens: 100,
    temperature: 0.2,
    timeoutMs: providerRow.timeout_ms,
  });

  const latencyMs = Date.now() - start;
  logActivity('success', 'ai', `Tested connection for ${providerRow.display_name} (${latencyMs}ms)`);

  return {
    ok: true,
    provider: providerKey,
    model: result.model,
    latencyMs,
    preview: result.text,
  };
}
