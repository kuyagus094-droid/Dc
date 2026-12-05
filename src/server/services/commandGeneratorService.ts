import path from 'path';
import { pathToFileURL } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { db } from '../config/database.ts';
import { getSafeBotConfig } from '../bot/events.ts';
import { getPublicCommandSummaries } from '../bot/loader.ts';
import { decryptSecret, redactSecrets } from './credentialService.ts';
import { logActivity } from './logService.ts';
import type { ProviderConfigRow } from './aiService.ts';

export interface GeneratedCommandResult {
  name: string;
  filename: string;
  description: string;
  aliases: string[];
  category: 'ai' | 'community' | 'utility' | 'custom';
  usage: string;
  summary: string;
  code: string;
  model: string;
}

const VALID_CATEGORIES = new Set(['ai', 'community', 'utility', 'custom']);

function sanitizeSlug(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 28);
  return cleaned || 'customcmd';
}

function stripCodeFences(raw: string): string {
  return raw
    .replace(/^```(?:javascript|js|mjs|ts)?\s*\n?/i, '')
    .replace(/\n?```\s*$/i, '')
    .trim();
}

function parseJsonObjectFromText(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error('AI returned an unexpected format. Please try describing the command again.');
  }
}

function buildCommandSystemInstruction(prefix: string, existingNames: string[]): string {
  return `You are an expert Discord.js v14 JavaScript command engineer for the Sacred Discord AI Platform.
Your job is to turn the user's request (in English, Tagalog, or Taglish) into a single, production-ready ES module Discord bot command.

RUNTIME CONTRACT:
Every command file is loaded dynamically from /commands/<name>.js and MUST use:
export default {
  name: '<lowercase-slug>',
  description: '<concise description under 100 chars>',
  aliases: ['...'],
  usage: '${prefix}<name> ...',
  category: 'ai' | 'community' | 'utility' | 'custom',
  slashOptions: [
    // Optional array of Discord slash options:
    // { name: 'lowercase_name', description: 'Under 100 chars', type: 'string' | 'user' | 'channel' | 'boolean' | 'integer', required: true | false, choices?: [{ name: 'Label', value: 'val' }] }
  ],
  async execute(ctx) {
    // ...
  }
};

AVAILABLE \`ctx\` PROPERTIES & HELPERS:
- \`ctx.args\`: string[] (arguments when invoked with prefix like ${prefix}cmd arg1 arg2)
- \`ctx.isInteraction\`: boolean (true for /slash command, false for prefix message)
- \`ctx.interaction\`: ChatInputCommandInteraction | null (use \`ctx.interaction?.options?.getString('...')\`, \`getUser('...')\`, \`getInteger('...')\`, \`getBoolean('...')\`, \`getChannel('...')\`)
- \`ctx.message\`: Message | null (support \`ctx.message?.mentions?.users?.first()\` for prefix user arguments)
- \`ctx.author\`: Discord User who ran the command
- \`ctx.member\`: GuildMember | null
- \`ctx.guild\`: Discord Guild | null (has \`.name\`, \`.memberCount\`, \`.ownerId\`, \`.channels\`, \`.roles\`, \`.iconURL()\`)
- \`ctx.channel\`: TextBasedChannel | null
- \`ctx.authorId\`, \`ctx.authorTag\`, \`ctx.channelId\`, \`ctx.guildId\`
- \`ctx.hasManageGuild\`: boolean, \`ctx.hasManageMessages\`: boolean
- \`ctx.botConfig\`: { bot_name, prefix, ai_provider }
- \`ctx.botStatus\`: { status, username, tag, id, ping, guildCount, userCount, uptimeMs }
- \`ctx.commands\`: Array<{ name, description, aliases, usage, category, enabled }>
- \`ctx.aiService.chat({ source: 'discord', channelOrUserId, title, prompt, providerOverride? })\`: async -> returns \`{ reply, provider, model, latencyMs }\`.
  * Call \`await ctx.sendTyping();\` BEFORE calling \`ctx.aiService.chat(...)\` or any slow async work so slash commands defer cleanly.
  * When calling \`ctx.aiService.chat\`, set \`channelOrUserId\` to a scoped string like \`\\\`\${ctx.guildId || 'dm'}:\${ctx.channelId}:\${ctx.authorId}:<cmd>\\\`\`.
- \`ctx.reply(payload)\`: async -> accepts a string OR \`{ content?: string, embeds?: [...], ephemeral?: boolean }\`. Returns the sent Message (which supports \`.react(emoji)\`).
- \`ctx.followUp(payload)\`: async -> sends a follow-up message.
- \`ctx.sendTyping()\`: async -> defers slash interactions and shows typing indicator.

STRICT RULES:
1. Support BOTH \`/slash\` commands (\`ctx.interaction?.options\`) AND prefix commands (\`ctx.args\` / \`ctx.message\`) seamlessly whenever the command takes inputs.
2. NEVER import \`discord.js\` or external npm packages, and NEVER use \`process\`, \`fs\`, \`child_process\`, \`eval\`, or \`fetch\` to localhost/private IPs. Use pure standard JS + \`ctx\` helpers.
3. For Discord embed colors, use \`0x5865f2\` (Discord Indigo) or \`0x10b981\` (Emerald) or \`0xf59e0b\` (Amber).
4. Make \`slashOptions\` required options come BEFORE optional options. Every \`slashOptions[].name\` must match \`/^[a-z0-9_-]{1,32}$/\`.
5. Keep \`description\` <= 95 characters. Keep \`name\` <= 24 lowercase characters matching \`/^[a-z0-9_-]+$/\`.
6. Existing command names in this bot: ${existingNames.join(', ') || 'none'}. Pick a distinct, intuitive command name unless updating \`currentCode\`.
7. Return clean, well-formatted ES module JavaScript in \`code\` with NO markdown code fences (\`\`\`).`;
}

export async function generateCommandFromPrompt(params: {
  prompt: string;
  currentCode?: string;
  providerKey?: string;
}): Promise<GeneratedCommandResult> {
  const botCfg = getSafeBotConfig();
  const prefix = botCfg?.prefix || '!';
  const existingNames = getPublicCommandSummaries().map((c) => c.name);
  const systemInstruction = buildCommandSystemInstruction(prefix, existingNames);

  const userTask = params.currentCode?.trim()
    ? `Update or refine this existing Discord command module according to the user's request.\n\nUser request:\n${params.prompt.trim()}\n\nCurrent command code:\n${params.currentCode.trim()}`
    : `Create a new Discord bot command module for this user request:\n${params.prompt.trim()}`;

  const requestedProvider =
    params.providerKey?.trim() ||
    (botCfg?.ai_provider && botCfg.ai_provider !== 'gemini' ? botCfg.ai_provider : 'chatgpt_mcp');

  let parsed: Record<string, unknown>;
  let usedModel = 'gpt-auto';

  if (requestedProvider === 'gemini') {
    const geminiRow = db
      .prepare('SELECT api_key_encrypted, model_name FROM ai_providers WHERE provider_key = ?')
      .get('gemini') as Pick<ProviderConfigRow, 'api_key_encrypted' | 'model_name'> | undefined;
    const storedKey = geminiRow?.api_key_encrypted ? decryptSecret(geminiRow.api_key_encrypted) : '';
    const apiKey = (storedKey || process.env.GEMINI_API_KEY || '').trim();

    if (!apiKey) {
      throw new Error('Gemini API key is not configured. Check Settings > Secrets or choose an enabled AI provider.');
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    usedModel = 'gemini-4-hydrogen';
    const response = await ai.models.generateContent({
      model: usedModel,
      contents: userTask,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            name: {
              type: Type.STRING,
              description: 'Lowercase command slug (letters, numbers, dash, underscore, max 24 chars).',
            },
            description: {
              type: Type.STRING,
              description: 'Concise slash-command description under 95 characters.',
            },
            aliases: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Short lowercase prefix aliases.',
            },
            category: {
              type: Type.STRING,
              description: 'One of: ai, community, utility, custom.',
            },
            usage: {
              type: Type.STRING,
              description: 'Example usage string starting with the bot prefix.',
            },
            summary: {
              type: Type.STRING,
              description: '1-2 sentence explanation of what this generated command does in Discord.',
            },
            code: {
              type: Type.STRING,
              description: 'Complete ES module JavaScript source starting with `export default { ... }` without markdown fences.',
            },
          },
          required: ['name', 'description', 'aliases', 'category', 'usage', 'summary', 'code'],
        },
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      throw new Error('Gemini returned an empty response while generating the command.');
    }
    parsed = parseJsonObjectFromText(rawText);
  } else {
    const providerRow = db
      .prepare('SELECT * FROM ai_providers WHERE provider_key = ?')
      .get(requestedProvider) as ProviderConfigRow | undefined;
    if (!providerRow || !providerRow.enabled) {
      throw new Error(`Provider '${requestedProvider}' is not available or disabled.`);
    }

    const modPath = path.resolve(process.cwd(), 'providers', `${requestedProvider}.js`);
    const mod = (await import(pathToFileURL(modPath).href)).default as {
      generate: (args: Record<string, unknown>) => Promise<{ text: string; model: string }>;
    };
    let decryptedKey = decryptSecret(providerRow.api_key_encrypted);
    if (!decryptedKey && requestedProvider === 'sacred_hasdata') {
      const gptRow = db
        .prepare('SELECT api_key_encrypted FROM ai_providers WHERE provider_key = ?')
        .get('chatgpt_mcp') as Pick<ProviderConfigRow, 'api_key_encrypted'> | undefined;
      decryptedKey = gptRow?.api_key_encrypted ? decryptSecret(gptRow.api_key_encrypted) : '';
    }

    const jsonPrompt = `${userTask}\n\nRespond ONLY with a valid JSON object containing keys: name, description, aliases (array of strings), category (ai|community|utility|custom), usage, summary, and code (complete ES module starting with export default). Do not wrap JSON in markdown fences.`;
    const res = await mod.generate({
      apiKey: decryptedKey,
      endpoint: providerRow.api_endpoint,
      model: providerRow.model_name,
      systemPrompt: systemInstruction,
      history: [],
      prompt: jsonPrompt,
      maxTokens: 2000,
      temperature: 0.3,
      timeoutMs: providerRow.timeout_ms,
    });
    usedModel = res.model;
    parsed = parseJsonObjectFromText(res.text);
  }

  const name = sanitizeSlug(String(parsed.name || 'customcmd'));
  const description = String(parsed.description || `Run the /${name} command.`)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  const rawCategory = String(parsed.category || 'custom').toLowerCase().trim();
  const category = (VALID_CATEGORIES.has(rawCategory) ? rawCategory : 'custom') as GeneratedCommandResult['category'];
  const aliases = Array.isArray(parsed.aliases)
    ? parsed.aliases
        .map((a) => sanitizeSlug(String(a)))
        .filter((a) => a && a !== name)
        .slice(0, 5)
    : [];
  const usage = String(parsed.usage || `${prefix}${name}`).trim().slice(0, 120);
  const summary = String(parsed.summary || `Generated /${name} command ready to sync to Discord.`).trim();
  const code = stripCodeFences(String(parsed.code || ''));

  if (!code.includes('export default') || !code.includes('execute')) {
    throw new Error('Generated code was incomplete. Please try rephrasing your prompt.');
  }

  logActivity('success', 'command', `AI Easy Builder generated '/${name}' using ${usedModel}`);

  return {
    name,
    filename: `${name}.js`,
    description,
    aliases,
    category,
    usage,
    summary,
    code,
    model: usedModel,
  };
}

export function formatGeneratorError(err: unknown): string {
  return redactSecrets(err instanceof Error ? err.message : String(err));
}
