import React, { useState } from 'react';
import {
  Bot,
  Code2,
  Dices,
  Globe,
  LayoutTemplate,
  Loader2,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AIProviderConfig, CommandSummary } from '../types';

interface CommandsViewProps {
  token: string;
  prefix: string;
  commands: CommandSummary[];
  providers?: AIProviderConfig[];
  onCommandsUpdated: (cmds: CommandSummary[]) => void;
  onUnauthorized: () => void;
}

type PresetKind = 'reply' | 'embed' | 'ai' | 'random';
type EasyMode = 'prompt' | 'template';
type CommandCategory = 'ai' | 'community' | 'utility' | 'custom';

interface GeneratedCommandResult {
  name: string;
  filename: string;
  description: string;
  aliases: string[];
  category: CommandCategory;
  usage: string;
  summary: string;
  code: string;
  model: string;
}

const STARTER_IDEAS: Array<{ label: string; prompt: string }> = [
  {
    label: 'User Info Card',
    prompt:
      "Create a /userinfo command that shows a user's Discord tag, user ID, account creation date, and avatar in a clean embed. Support picking an optional target user.",
  },
  {
    label: 'Server Info',
    prompt:
      'Create a /serverinfo command displaying the server name, total member count, channel count, and owner in a Discord embed.',
  },
  {
    label: 'Tagalog Motivation',
    prompt:
      "Create a /motivate AI command that gives short, uplifting Tagalog or Taglish daily motivation based on the user's mood or topic.",
  },
  {
    label: '8-Ball Fortune',
    prompt:
      'Create an /8ball command where users ask a yes/no question and the bot picks a fun, bold fortune reply.',
  },
  {
    label: 'Giveaway Picker',
    prompt:
      'Create a /pickwinner command where users enter comma-separated names or entries and the bot randomly picks and announces a winner.',
  },
];

function sanitizeCommandSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 28);
}

function escapeTemplateLiteral(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
}

function escapeSingleQuote(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function patchCommandMetadataInCode(
  source: string,
  meta: {
    name: string;
    description: string;
    aliasesRaw: string;
    category: CommandCategory;
    prefix: string;
  }
): string {
  const slug = sanitizeCommandSlug(meta.name) || 'custom';
  const desc = escapeSingleQuote(meta.description.trim() || `Run the /${slug} command.`);
  const aliases = meta.aliasesRaw
    .split(',')
    .map((a) => sanitizeCommandSlug(a.trim()))
    .filter((a) => a && a !== slug);
  const aliasesLiteral = `[${aliases.map((a) => `'${a}'`).join(', ')}]`;

  const execIdx = source.search(/\b(?:async\s+)?execute\s*(?:\(|:)/);
  let header = execIdx > 0 ? source.slice(0, execIdx) : source;
  const tail = execIdx > 0 ? source.slice(execIdx) : '';

  if (/^(\s*name\s*:\s*)(['"`])(?:\\.|(?!\2).)*\2/m.test(header)) {
    header = header.replace(
      /^(\s*name\s*:\s*)(['"`])(?:\\.|(?!\2).)*\2/m,
      `$1'${slug}'`
    );
  }

  if (/^(\s*description\s*:\s*)(['"`])(?:\\.|(?!\2).)*\2/m.test(header)) {
    header = header.replace(
      /^(\s*description\s*:\s*)(['"`])(?:\\.|(?!\2).)*\2/m,
      `$1'${desc}'`
    );
  }

  if (/^(\s*aliases\s*:\s*)\[[^\]]*\]/m.test(header)) {
    header = header.replace(/^(\s*aliases\s*:\s*)\[[^\]]*\]/m, `$1${aliasesLiteral}`);
  } else {
    header = header.replace(
      /^(\s*description\s*:\s*[^\n]+)$/m,
      `$1\n  aliases: ${aliasesLiteral},`
    );
  }

  if (/^(\s*category\s*:\s*)(['"`])(?:\\.|(?!\2).)*\2/m.test(header)) {
    header = header.replace(
      /^(\s*category\s*:\s*)(['"`])(?:\\.|(?!\2).)*\2/m,
      `$1'${meta.category}'`
    );
  } else {
    header = header.replace(
      /^(\s*aliases\s*:\s*[^\n]+)$/m,
      `$1\n  category: '${meta.category}',`
    );
  }

  return header + tail;
}

function generateEasyCommandSource(params: {
  preset: PresetKind;
  name: string;
  description: string;
  aliasesRaw: string;
  replyText: string;
  embedTitle: string;
  aiSystemRole: string;
  aiProvider: string;
  randomChoices: string;
  prefix: string;
}): string {
  const slug = sanitizeCommandSlug(params.name) || 'custom';
  const desc = escapeSingleQuote(params.description.trim() || `Run the ${slug} command.`);
  const aliases = params.aliasesRaw
    .split(',')
    .map((a) => sanitizeCommandSlug(a.trim()))
    .filter((a) => a && a !== slug);
  const aliasesCode = aliases.map((a) => `'${a}'`).join(', ');

  if (params.preset === 'embed') {
    const title = escapeTemplateLiteral(params.embedTitle.trim() || `${slug.toUpperCase()} INFO`);
    const body = escapeTemplateLiteral(params.replyText.trim() || 'Hello from Sacred Discord Bot!');
    return `export default {
  name: '${slug}',
  description: '${desc}',
  aliases: [${aliasesCode}],
  usage: '${escapeSingleQuote(params.prefix)}${slug}',
  category: 'custom',
  async execute(ctx) {
    const user = ctx.authorTag;
    const input = ctx.args.join(' ').trim();
    const title = \`${title}\`.replace(/\\{user\\}/g, user).replace(/\\{input\\}/g, input);
    const body = \`${body}\`.replace(/\\{user\\}/g, user).replace(/\\{input\\}/g, input);
    await ctx.reply({
      content: \`# **\${title}**\`,
      embeds: [
        {
          color: 0x5865f2,
          description: body,
          footer: { text: \`Requested by \${user}\` },
        },
      ],
    });
  },
};
`;
  }

  if (params.preset === 'ai') {
    const instruction = escapeTemplateLiteral(
      params.aiSystemRole.trim() || 'Answer clearly and concisely based on the user request.'
    );
    const providerLine = params.aiProvider
      ? `\n      providerOverride: '${escapeSingleQuote(params.aiProvider)}',`
      : '';
    return `export default {
  name: '${slug}',
  description: '${desc}',
  aliases: [${aliasesCode}],
  usage: '${escapeSingleQuote(params.prefix)}${slug} <prompt>',
  category: 'ai',
  async execute(ctx) {
    const userPrompt = ctx.args.join(' ').trim();
    if (!userPrompt) {
      await ctx.reply(\`Please provide a prompt. Example: \\\`\${ctx.botConfig.prefix}${slug} your question here\\\`\`);
      return;
    }

    await ctx.sendTyping();

    const scope = \`\${ctx.guildId || 'dm'}:\${ctx.channelId}:\${ctx.authorId}:${slug}\`;
    const result = await ctx.aiService.chat({
      source: 'discord',
      channelOrUserId: scope,
      title: \`Discord · \${ctx.authorTag}\`,
      prompt: \`${instruction}\\n\\nUser request:\\n\${userPrompt}\`,${providerLine}
    });

    await ctx.reply(result.reply || 'No AI response returned.');
  },
};
`;
  }

  if (params.preset === 'random') {
    const items = params.randomChoices
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const safeItems = items.length > 0 ? items : ['Option A', 'Option B', 'Option C'];
    const itemsLiteral = safeItems.map((item) => `'${escapeSingleQuote(item)}'`).join(', ');
    return `export default {
  name: '${slug}',
  description: '${desc}',
  aliases: [${aliasesCode}],
  usage: '${escapeSingleQuote(params.prefix)}${slug}',
  category: 'custom',
  async execute(ctx) {
    const choices = [${itemsLiteral}];
    const pick = choices[Math.floor(Math.random() * choices.length)];
    await ctx.reply(\`**\${pick}**\`);
  },
};
`;
  }

  const replyBody = escapeTemplateLiteral(
    params.replyText.trim() || 'Hello **{user}**! This custom command is working.'
  );
  return `export default {
  name: '${slug}',
  description: '${desc}',
  aliases: [${aliasesCode}],
  usage: '${escapeSingleQuote(params.prefix)}${slug}',
  category: 'custom',
  async execute(ctx) {
    const user = ctx.authorTag;
    const input = ctx.args.join(' ').trim() || 'everyone';
    const message = \`${replyBody}\`.replace(/\\{user\\}/g, user).replace(/\\{input\\}/g, input);
    await ctx.reply(message);
  },
};
`;
}

export const CommandsView: React.FC<CommandsViewProps> = ({
  token,
  prefix,
  commands,
  providers = [],
  onCommandsUpdated,
  onUnauthorized,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [reloading, setReloading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Modal state
  const [editorMode, setEditorMode] = useState<'edit' | 'create' | null>(null);
  const [modalTab, setModalTab] = useState<'easy' | 'code'>('easy');
  const [editingFilename, setEditingFilename] = useState('');
  const [code, setCode] = useState('');
  const [savingCode, setSavingCode] = useState(false);
  const [modalError, setModalError] = useState('');
  const [modalNotice, setModalNotice] = useState('');

  // Easy Builder mode & AI Prompt state
  const [easyMode, setEasyMode] = useState<EasyMode>('prompt');
  const [aiPrompt, setAiPrompt] = useState('');
  const [selectedGenProvider, setSelectedGenProvider] = useState(
    providers.find((p) => p.enabled && p.provider_key !== 'gemini')?.provider_key || 'chatgpt_mcp'
  );
  const [generating, setGenerating] = useState(false);
  const [aiGeneratedResult, setAiGeneratedResult] = useState<GeneratedCommandResult | null>(null);
  const [easyCategory, setEasyCategory] = useState<CommandCategory>('custom');
  const [easyAdminOnly, setEasyAdminOnly] = useState(false);

  // Edit mode AI refinement state
  const [editAiPrompt, setEditAiPrompt] = useState('');
  const [editingWithAi, setEditingWithAi] = useState(false);

  // Manual Template state
  const [preset, setPreset] = useState<PresetKind>('reply');
  const [easyName, setEasyName] = useState('greet');
  const [easyDescription, setEasyDescription] = useState('Send a friendly welcome greeting.');
  const [easyAliases, setEasyAliases] = useState('hello');
  const [easyReply, setEasyReply] = useState('Hello **{user}**! Welcome to the server.');
  const [easyEmbedTitle, setEasyEmbedTitle] = useState('Server Announcement');
  const [easyAiRole, setEasyAiRole] = useState(
    'Translate or rewrite the user text clearly and naturally.'
  );
  const [easyAiProvider, setEasyAiProvider] = useState('');
  const [easyRandomChoices, setEasyRandomChoices] = useState('Heads, Tails');

  const categories = ['all', ...Array.from(new Set(commands.map((c) => c.category)))];
  const enabledAltProviders = providers.filter((p) => p.enabled && p.provider_key !== 'gemini');

  const filtered = commands.filter((cmd) => {
    const matchesCat = categoryFilter === 'all' || cmd.category === categoryFilter;
    const q = search.toLowerCase();
    const matchesSearch =
      !q ||
      cmd.name.toLowerCase().includes(q) ||
      cmd.description.toLowerCase().includes(q) ||
      cmd.filename.toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  const buildCodeFromEasyForm = (overrides?: Partial<{
    preset: PresetKind;
    name: string;
    description: string;
    aliasesRaw: string;
    replyText: string;
    embedTitle: string;
    aiSystemRole: string;
    aiProvider: string;
    randomChoices: string;
  }>) => {
    return generateEasyCommandSource({
      preset: overrides?.preset ?? preset,
      name: overrides?.name ?? easyName,
      description: overrides?.description ?? easyDescription,
      aliasesRaw: overrides?.aliasesRaw ?? easyAliases,
      replyText: overrides?.replyText ?? easyReply,
      embedTitle: overrides?.embedTitle ?? easyEmbedTitle,
      aiSystemRole: overrides?.aiSystemRole ?? easyAiRole,
      aiProvider: overrides?.aiProvider ?? easyAiProvider,
      randomChoices: overrides?.randomChoices ?? easyRandomChoices,
      prefix,
    });
  };

  const applyPreset = (kind: PresetKind) => {
    setPreset(kind);
    if (kind === 'reply') {
      setEasyName('greet');
      setEasyDescription('Send a friendly welcome greeting.');
      setEasyAliases('hello');
      setEasyReply('Hello **{user}**! Welcome to the server.');
      setEasyCategory('custom');
    } else if (kind === 'embed') {
      setEasyName('rules');
      setEasyDescription('Display the server rules in a bold card.');
      setEasyAliases('rule');
      setEasyEmbedTitle('SERVER RULES');
      setEasyReply('1. Be respectful to everyone.\n2. No spam or self-promotion.\n3. Keep channels on-topic.');
      setEasyCategory('custom');
    } else if (kind === 'ai') {
      setEasyName('translate');
      setEasyDescription('Translate any message into natural English or Tagalog.');
      setEasyAliases('tr');
      setEasyAiRole('Translate the user message cleanly into natural English and Tagalog.');
      setEasyCategory('ai');
    } else if (kind === 'random') {
      setEasyName('coinflip');
      setEasyDescription('Flip a coin or pick a random option.');
      setEasyAliases('flip');
      setEasyRandomChoices('Heads, Tails');
      setEasyCategory('custom');
    }
  };

  const handleReload = async () => {
    setReloading(true);
    setError('');
    setNotice('');
    try {
      const data = await apiRequest<{ commands: CommandSummary[] }>('/api/commands/reload', {
        method: 'POST',
        token,
        onUnauthorized,
      });
      onCommandsUpdated(data.commands);
      setNotice(`Reloaded ${data.commands.length} command module(s) from /commands.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reload commands.');
    } finally {
      setReloading(false);
    }
  };

  const handleToggle = async (cmd: CommandSummary) => {
    setError('');
    try {
      const data = await apiRequest<{ commands: CommandSummary[] }>(`/api/commands/${cmd.name}/toggle`, {
        method: 'PATCH',
        token,
        body: { enabled: !cmd.enabled },
        onUnauthorized,
      });
      onCommandsUpdated(data.commands);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle command.');
    }
  };

  const handleToggleAdminOnly = async (cmd: CommandSummary) => {
    setError('');
    try {
      const data = await apiRequest<{ commands: CommandSummary[] }>(`/api/commands/${cmd.name}/admin-only`, {
        method: 'PATCH',
        token,
        body: { admin_only: !cmd.admin_only },
        onUnauthorized,
      });
      onCommandsUpdated(data.commands);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update command admin access.');
    }
  };

  const openEditModal = async (filename: string) => {
    setError('');
    setModalError('');
    setModalNotice('');
    setEditAiPrompt('');
    try {
      const data = await apiRequest<{ filename: string; code: string }>(`/api/commands/${filename}/source`, {
        token,
        onUnauthorized,
      });
      setEditingFilename(data.filename);
      setCode(data.code);
      setModalTab('code');
      setEditorMode('edit');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open command file.');
    }
  };

  const openCreateModal = () => {
    setError('');
    setModalError('');
    setModalNotice('');
    setEasyMode('prompt');
    setAiPrompt('');
    setAiGeneratedResult(null);
    setEasyCategory('custom');
    setEasyAdminOnly(false);
    applyPreset('reply');
    setEditingFilename('greet.js');
    setModalTab('easy');
    setCode(
      generateEasyCommandSource({
        preset: 'reply',
        name: 'greet',
        description: 'Send a friendly welcome greeting.',
        aliasesRaw: 'hello',
        replyText: 'Hello **{user}**! Welcome to the server.',
        embedTitle: 'Server Announcement',
        aiSystemRole: '',
        aiProvider: '',
        randomChoices: 'Heads, Tails',
        prefix,
      })
    );
    setEditorMode('create');
  };

  const resetAiBuilder = () => {
    setAiGeneratedResult(null);
    setAiPrompt('');
    setModalError('');
    setModalNotice('');
  };

  const handleGenerateWithAi = async () => {
    const trimmed = aiPrompt.trim();
    if (!trimmed) {
      setModalError('Describe what Discord command you want the AI to build first.');
      return;
    }

    setGenerating(true);
    setModalError('');
    setModalNotice('');

    try {
      const data = await apiRequest<{ generated: GeneratedCommandResult }>('/api/commands/generate', {
        method: 'POST',
        token,
        body: {
          prompt: trimmed,
          currentCode: aiGeneratedResult ? code : undefined,
          provider: selectedGenProvider,
        },
        onUnauthorized,
      });

      const gen = data.generated;
      setAiGeneratedResult(gen);
      setEasyName(gen.name);
      setEasyDescription(gen.description);
      setEasyAliases(gen.aliases.join(', '));
      setEasyCategory(gen.category);
      setEditingFilename(gen.filename);
      setCode(gen.code);
      setAiPrompt('');
      setModalNotice(
        aiGeneratedResult
          ? `Updated /${gen.name} with AI. Review below and click Save & Sync.`
          : `Generated /${gen.name}. You can tweak details, ask for changes, or click Save & Sync.`
      );
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to generate command with AI.');
    } finally {
      setGenerating(false);
    }
  };

  const handleRefineExistingWithAi = async () => {
    const trimmed = editAiPrompt.trim();
    if (!trimmed) {
      setModalError('Describe what you want AI to change in this command.');
      return;
    }

    setEditingWithAi(true);
    setModalError('');
    setModalNotice('');

    try {
      const data = await apiRequest<{ generated: GeneratedCommandResult }>('/api/commands/generate', {
        method: 'POST',
        token,
        body: {
          prompt: trimmed,
          currentCode: code,
          provider: selectedGenProvider,
        },
        onUnauthorized,
      });

      setCode(data.generated.code);
      setEditAiPrompt('');
      setModalNotice(
        `AI updated the code (${data.generated.summary}). Review below and click Save & Sync.`
      );
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to update code with AI.');
    } finally {
      setEditingWithAi(false);
    }
  };

  const switchToCodeTab = () => {
    setModalError('');
    if (editorMode === 'create' && modalTab === 'easy') {
      if (easyMode === 'template') {
        const slug = sanitizeCommandSlug(easyName) || 'custom';
        setEditingFilename(`${slug}.js`);
        setCode(buildCodeFromEasyForm());
      } else if (aiGeneratedResult) {
        const slug = sanitizeCommandSlug(easyName) || aiGeneratedResult.name;
        setEditingFilename(`${slug}.js`);
        setCode(
          patchCommandMetadataInCode(code, {
            name: slug,
            description: easyDescription,
            aliasesRaw: easyAliases,
            category: easyCategory,
            prefix,
          })
        );
      }
    }
    setModalTab('code');
  };

  const handleSaveEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCode(true);
    setModalError('');
    setError('');
    setNotice('');
    try {
      if (editorMode === 'create') {
        let finalFilename = '';
        let finalCode = '';

        if (modalTab === 'easy') {
          if (easyMode === 'prompt') {
            if (!aiGeneratedResult) {
              throw new Error(
                'Click "Generate Command" first to build the command from your prompt, or switch to Manual Template.'
              );
            }
            const cleanSlug = sanitizeCommandSlug(easyName);
            if (!cleanSlug) {
              throw new Error('Please enter a valid command name (letters, numbers, dash, or underscore).');
            }
            finalFilename = `${cleanSlug}.js`;
            finalCode = patchCommandMetadataInCode(code, {
              name: cleanSlug,
              description: easyDescription,
              aliasesRaw: easyAliases,
              category: easyCategory,
              prefix,
            });
          } else {
            const cleanSlug = sanitizeCommandSlug(easyName);
            if (!cleanSlug) {
              throw new Error('Please enter a valid command name (letters, numbers, dash, or underscore).');
            }
            finalFilename = `${cleanSlug}.js`;
            finalCode = buildCodeFromEasyForm();
          }
        } else {
          finalFilename = editingFilename.trim().endsWith('.js')
            ? editingFilename.trim()
            : `${sanitizeCommandSlug(editingFilename.trim())}.js`;
          finalCode = code;
        }

        const data = await apiRequest<{ commands: CommandSummary[] }>('/api/commands', {
          method: 'POST',
          token,
          body: { filename: finalFilename, code: finalCode, admin_only: easyAdminOnly },
          onUnauthorized,
        });
        onCommandsUpdated(data.commands);
        setNotice(`Created and synced command /${finalFilename.replace(/\.js$/, '')} to Discord.`);
      } else if (editorMode === 'edit') {
        const data = await apiRequest<{ commands: CommandSummary[] }>(
          `/api/commands/${editingFilename}/source`,
          {
            method: 'PUT',
            token,
            body: { code },
            onUnauthorized,
          }
        );
        onCommandsUpdated(data.commands);
        setNotice(`Saved and hot-reloaded commands/${editingFilename}`);
      }
      setEditorMode(null);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to save command module.');
    } finally {
      setSavingCode(false);
    }
  };

  const handleDelete = async (filename: string) => {
    setError('');
    setNotice('');
    try {
      const data = await apiRequest<{ commands: CommandSummary[] }>(`/api/commands/${filename}`, {
        method: 'DELETE',
        token,
        onUnauthorized,
      });
      onCommandsUpdated(data.commands);
      setNotice(`Removed command ${filename}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete command.');
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Toolbar */}
      <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 sm:gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
          <div className="relative w-full sm:flex-1 sm:max-w-sm">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search commands or filenames..."
              className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-[#0D0E11] border border-zinc-200/60 dark:border-white/[0.05] overflow-x-auto max-w-full">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  categoryFilter === cat
                    ? 'bg-white dark:bg-[#1E2028] text-zinc-900 dark:text-white shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleReload}
            disabled={reloading}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${reloading ? 'animate-spin' : ''}`} />
            <span>Reload</span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Command</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {/* Command Modules List (Cards on Mobile, Table on Tablet/Desktop) */}
      <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl overflow-hidden">
        {/* Mobile Stacked Cards */}
        <div className="md:hidden divide-y divide-zinc-100 dark:divide-white/[0.05]">
          {filtered.map((cmd) => (
            <article key={cmd.name} className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <code className="font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {prefix === '/' ? `/${cmd.name}` : prefix ? `/${cmd.name} · ${prefix}${cmd.name}` : `/${cmd.name} · ${cmd.name}`}
                    </code>
                    <span className="text-xs text-zinc-400">·</span>
                    <span className="font-mono text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      commands/{cmd.filename}
                    </span>
                  </div>
                  {cmd.aliases.length > 0 && (
                    <p className="text-[11px] text-zinc-400 mt-0.5">
                      Aliases: {cmd.aliases.join(', ')}
                    </p>
                  )}
                </div>
                <span className="font-mono tabular-nums text-xs text-zinc-500 dark:text-zinc-400 shrink-0">
                  {cmd.usage_count} runs
                </span>
              </div>

              <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">{cmd.description}</p>
              <p className="text-[11px] text-zinc-400 break-words">
                Category: <span className="capitalize">{cmd.category}</span> · Usage: <code className="font-mono">{cmd.usage}</code>
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleToggle(cmd)}
                  className={`min-h-[44px] flex-1 px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    cmd.enabled
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'bg-zinc-100 text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-400'
                  }`}
                >
                  {cmd.enabled ? 'Enabled' : 'Disabled'}
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleAdminOnly(cmd)}
                  title={
                    cmd.admin_only
                      ? 'Admin Only = true (only configured Admin User IDs can run this)'
                      : 'Admin Only = false (everyone can run this)'
                  }
                  className={`min-h-[44px] flex-1 px-3 py-2 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    cmd.admin_only
                      ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                      : 'bg-zinc-100 text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300'
                  }`}
                >
                  {cmd.admin_only ? <Lock className="w-3.5 h-3.5" /> : <Globe className="w-3.5 h-3.5" />}
                  <span>{cmd.admin_only ? 'Admin: True' : 'Admin: False'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openEditModal(cmd.filename)}
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-100 dark:hover:bg-white/[0.05] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(cmd.filename)}
                  aria-label={`Delete ${cmd.filename}`}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-red-50 dark:hover:bg-red-950/50 text-zinc-500 hover:text-red-600 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </article>
          ))}
        </div>

        {/* Tablet & Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-200/80 dark:border-white/[0.06] text-xs text-zinc-500 dark:text-zinc-400">
                <th className="py-3.5 px-5 font-medium">Command</th>
                <th className="py-3.5 px-4 font-medium">Module File</th>
                <th className="py-3.5 px-4 font-medium">Description</th>
                <th className="py-3.5 px-4 font-medium text-right">Runs</th>
                <th className="py-3.5 px-4 font-medium">Admin Only</th>
                <th className="py-3.5 px-4 font-medium">State</th>
                <th className="py-3.5 px-5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.05] text-sm">
              {filtered.map((cmd) => (
                <tr key={cmd.name} className="hover:bg-zinc-50/70 dark:hover:bg-white/[0.03] transition-colors">
                  <td className="py-3.5 px-5 align-top">
                    <div className="font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {prefix === '/' ? `/${cmd.name}` : prefix ? `/${cmd.name} · ${prefix}${cmd.name}` : `/${cmd.name} · ${cmd.name}`}
                    </div>
                    {cmd.aliases.length > 0 && (
                      <div className="text-[11px] text-zinc-400 mt-0.5">
                        Aliases: {cmd.aliases.join(', ')}
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-4 align-top font-mono text-xs text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                    commands/{cmd.filename}
                  </td>
                  <td className="py-3.5 px-4 align-top max-w-md">
                    <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">{cmd.description}</p>
                    <p className="text-[11px] text-zinc-400 mt-1">
                      Category: <span className="capitalize">{cmd.category}</span> · Usage: <code className="font-mono">{cmd.usage}</code>
                    </p>
                  </td>
                  <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums text-xs text-zinc-700 dark:text-zinc-300">
                    {cmd.usage_count}
                  </td>
                  <td className="py-3.5 px-4 align-top">
                    <button
                      type="button"
                      onClick={() => handleToggleAdminOnly(cmd)}
                      title={
                        cmd.admin_only
                          ? 'True: only configured Admin User IDs can run this command'
                          : 'False: everyone can run this command'
                      }
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                        cmd.admin_only
                          ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                          : 'bg-zinc-100 text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300'
                      }`}
                    >
                      {cmd.admin_only ? <Lock className="w-3.5 h-3.5" /> : <Globe className="w-3.5 h-3.5" />}
                      <span>{cmd.admin_only ? 'True' : 'False'}</span>
                    </button>
                  </td>
                  <td className="py-3.5 px-4 align-top">
                    <button
                      type="button"
                      onClick={() => handleToggle(cmd)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        cmd.enabled
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : 'bg-zinc-100 text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-400'
                      }`}
                    >
                      {cmd.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </td>
                  <td className="py-3.5 px-5 align-top text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(cmd.filename)}
                        className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-100 dark:hover:bg-white/[0.05] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(cmd.filename)}
                        aria-label={`Delete ${cmd.filename}`}
                        className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] hover:bg-red-50 dark:hover:bg-red-950/50 text-zinc-500 hover:text-red-600 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {filtered.length === 0 && (
          <div className="py-12 px-4 text-center space-y-3">
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              {commands.length === 0
                ? 'No command modules active in /commands yet.'
                : 'No command modules matched your filter.'}
            </p>
            {commands.length === 0 && (
              <button
                type="button"
                onClick={openCreateModal}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create Your First Command</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Easy Command Builder & Code Editor Modal */}
      {editorMode && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-3xl max-h-[90dvh] flex flex-col bg-white dark:bg-[#14161A] border border-zinc-200 dark:border-white/[0.08] rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-zinc-200/80 dark:border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="font-display font-semibold text-base truncate">
                  {editorMode === 'create' ? 'Add Discord Command' : `Edit commands/${editingFilename}`}
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Automatically registers both <code className="font-mono">/slash</code> and{' '}
                  <code className="font-mono">{prefix ? `${prefix}prefix` : 'no-prefix'}</code> commands on save.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditorMode(null)}
                aria-label="Close command editor"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl hover:bg-zinc-100 dark:hover:bg-white/[0.06] shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editorMode === 'create' && (
              <div className="px-4 sm:px-5 pt-3 pb-2 border-b border-zinc-100 dark:border-white/[0.06] flex items-center justify-between gap-2 flex-wrap shrink-0">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setModalError('');
                      setModalTab('easy');
                    }}
                    className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      modalTab === 'easy'
                        ? 'bg-[#5865F2] text-white'
                        : 'bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Easy Builder</span>
                  </button>
                  <button
                    type="button"
                    onClick={switchToCodeTab}
                    className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      modalTab === 'code'
                        ? 'bg-[#5865F2] text-white'
                        : 'bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    <span>JavaScript Code</span>
                  </button>
                </div>

                {modalTab === 'easy' && (
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-[#0D0E11] border border-zinc-200/60 dark:border-white/[0.05]">
                    <button
                      type="button"
                      onClick={() => {
                        setEasyMode('prompt');
                        setModalError('');
                      }}
                      className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                        easyMode === 'prompt'
                          ? 'bg-white dark:bg-[#1E2028] text-zinc-900 dark:text-white shadow-xs'
                          : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>AI Prompt</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEasyMode('template');
                        setModalError('');
                      }}
                      className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                        easyMode === 'template'
                          ? 'bg-white dark:bg-[#1E2028] text-zinc-900 dark:text-white shadow-xs'
                          : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      <LayoutTemplate className="w-3.5 h-3.5" />
                      <span>Manual Template</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <form onSubmit={handleSaveEditor} className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
              {modalError && (
                <div className="px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300">
                  {modalError}
                </div>
              )}
              {modalNotice && (
                <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-700 dark:text-emerald-300">
                  {modalNotice}
                </div>
              )}

              {editorMode === 'create' && modalTab === 'easy' ? (
                easyMode === 'prompt' ? (
                  <div className="space-y-4">
                    {/* AI Prompt Input */}
                    <div className="rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/80 dark:border-white/[0.08] p-3.5 sm:p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <label
                          htmlFor="easy-ai-prompt"
                          className="text-xs font-medium text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[#5865F2]" />
                          <span>
                            {aiGeneratedResult
                              ? 'Refine generated command with a follow-up prompt'
                              : 'Describe the Discord command you want to create'}
                          </span>
                        </label>
                        {aiGeneratedResult && (
                          <button
                            type="button"
                            onClick={resetAiBuilder}
                            className="text-xs text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Start New Prompt</span>
                          </button>
                        )}
                      </div>

                      <textarea
                        id="easy-ai-prompt"
                        rows={3}
                        value={aiPrompt}
                        onChange={(e) => setAiPrompt(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                            e.preventDefault();
                            handleGenerateWithAi();
                          }
                        }}
                        placeholder={
                          aiGeneratedResult
                            ? 'e.g. Make the reply Taglish, add a random color, or include a target user option...'
                            : 'e.g. Gawa ka ng /quote command na nagbibigay ng Tagalog motivational quote gamit ang AI, or /userinfo command showing avatar & join date...'
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#14161A] border border-zinc-200 dark:border-white/[0.08] text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                      />

                      {!aiGeneratedResult && (
                        <div className="space-y-1.5">
                          <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                            Starter ideas:
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {STARTER_IDEAS.map((idea) => (
                              <button
                                key={idea.label}
                                type="button"
                                onClick={() => {
                                  setAiPrompt(idea.prompt);
                                  setModalError('');
                                }}
                                className="min-h-[34px] px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#14161A] hover:border-[#5865F2]/60 hover:text-[#5865F2] dark:hover:text-[#7C88FF] text-xs text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
                              >
                                {idea.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <label
                            htmlFor="easy-gen-engine"
                            className="text-xs text-zinc-500 dark:text-zinc-400 shrink-0"
                          >
                            AI Engine:
                          </label>
                          <select
                            id="easy-gen-engine"
                            value={selectedGenProvider}
                            onChange={(e) => setSelectedGenProvider(e.target.value)}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#14161A] border border-zinc-200 dark:border-white/[0.08] text-xs focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                          >
                            {enabledAltProviders.map((p) => (
                              <option key={p.provider_key} value={p.provider_key}>
                                {p.display_name} ({p.model_name})
                              </option>
                            ))}
                          </select>
                        </div>

                        <button
                          type="button"
                          onClick={handleGenerateWithAi}
                          disabled={generating}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-50 text-white text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0"
                        >
                          {generating ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>{aiGeneratedResult ? 'Updating...' : 'Generating...'}</span>
                            </>
                          ) : (
                            <>
                              <Wand2 className="w-4 h-4" />
                              <span>{aiGeneratedResult ? 'Update with AI' : 'Generate Command'}</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Generated Command Preview & Editable Fields */}
                    {aiGeneratedResult && (
                      <div className="rounded-xl border border-zinc-200/80 dark:border-white/[0.08] bg-white dark:bg-[#14161A] p-4 space-y-4">
                        <div className="flex items-start justify-between gap-3 flex-wrap">
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <code className="font-mono text-sm font-semibold text-zinc-900 dark:text-white">
                                /{easyName || aiGeneratedResult.name}
                              </code>
                              <span className="text-xs text-zinc-400">·</span>
                              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                                Generated via {aiGeneratedResult.model}
                              </span>
                            </div>
                            <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                              {aiGeneratedResult.summary}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={switchToCodeTab}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                          >
                            <Code2 className="w-3.5 h-3.5" />
                            <span>View JS Code</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                              Command Name
                            </label>
                            <div className="flex items-center rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] focus-within:ring-2 focus-within:ring-[#5865F2]/40 focus-within:border-[#5865F2] overflow-hidden">
                              <span className="pl-3 text-sm font-mono text-zinc-400 select-none">/</span>
                              <input
                                type="text"
                                value={easyName}
                                onChange={(e) => setEasyName(sanitizeCommandSlug(e.target.value))}
                                placeholder="mycommand"
                                required
                                className="flex-1 min-w-0 min-h-[44px] px-2 py-2 bg-transparent font-mono text-sm focus:outline-none"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                              Aliases
                            </label>
                            <input
                              type="text"
                              value={easyAliases}
                              onChange={(e) => setEasyAliases(e.target.value)}
                              placeholder="alias1, alias2"
                              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                              Category
                            </label>
                            <select
                              value={easyCategory}
                              onChange={(e) => setEasyCategory(e.target.value as CommandCategory)}
                              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                            >
                              <option value="custom">Custom</option>
                              <option value="utility">Utility</option>
                              <option value="community">Community</option>
                              <option value="ai">AI</option>
                            </select>
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                            Description (shown in Discord slash menu & /help)
                          </label>
                          <input
                            type="text"
                            value={easyDescription}
                            onChange={(e) => setEasyDescription(e.target.value)}
                            placeholder="What does this command do?"
                            maxLength={100}
                            required
                            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    {/* Manual Starter Template Picker */}
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-2">
                        1. Pick a Command Type
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {[
                          { id: 'reply' as PresetKind, label: 'Text Reply', icon: MessageSquare },
                          { id: 'embed' as PresetKind, label: 'Bold Embed', icon: LayoutTemplate },
                          { id: 'ai' as PresetKind, label: 'Custom AI', icon: Bot },
                          { id: 'random' as PresetKind, label: 'Random Pick', icon: Dices },
                        ].map((item) => {
                          const Icon = item.icon;
                          const active = preset === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => applyPreset(item.id)}
                              className={`min-h-[44px] px-3 py-2.5 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                                active
                                  ? 'border-[#5865F2] bg-[#5865F2]/12 text-[#5865F2] dark:text-[#7C88FF]'
                                  : 'border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] text-zinc-700 dark:text-zinc-300'
                              }`}
                            >
                              <Icon className="w-4 h-4 shrink-0" />
                              <span>{item.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Basic Info */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                          2. Command Name (no spaces)
                        </label>
                        <div className="flex items-center rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] focus-within:ring-2 focus-within:ring-[#5865F2]/40 focus-within:border-[#5865F2] overflow-hidden">
                          <span className="pl-3.5 text-sm font-mono text-zinc-400 select-none">/</span>
                          <input
                            type="text"
                            value={easyName}
                            onChange={(e) => setEasyName(sanitizeCommandSlug(e.target.value))}
                            placeholder="rules"
                            required
                            className="flex-1 min-w-0 min-h-[44px] px-2 py-2 bg-transparent font-mono text-sm focus:outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                          Aliases (optional, comma separated)
                        </label>
                        <input
                          type="text"
                          value={easyAliases}
                          onChange={(e) => setEasyAliases(e.target.value)}
                          placeholder="r, info"
                          className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                        Description (shown in Discord slash menu & /help)
                      </label>
                      <input
                        type="text"
                        value={easyDescription}
                        onChange={(e) => setEasyDescription(e.target.value)}
                        placeholder="What does this command do?"
                        maxLength={100}
                        required
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                      />
                    </div>

                    {/* Preset Specific Fields */}
                    {preset === 'embed' && (
                      <div>
                        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                          Bold Card Title
                        </label>
                        <input
                          type="text"
                          value={easyEmbedTitle}
                          onChange={(e) => setEasyEmbedTitle(e.target.value)}
                          placeholder="SERVER RULES"
                          required
                          className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                        />
                      </div>
                    )}

                    {(preset === 'reply' || preset === 'embed') && (
                      <div>
                        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                          3. Bot Reply Message <span className="text-zinc-400">(optional tags: {'{user}'}, {'{input}'})</span>
                        </label>
                        <textarea
                          rows={4}
                          value={easyReply}
                          onChange={(e) => setEasyReply(e.target.value)}
                          placeholder="Type what the bot should reply in Discord..."
                          required
                          className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                        />
                      </div>
                    )}

                    {preset === 'ai' && (
                      <div className="space-y-3.5">
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                            3. AI Instructions / Persona
                          </label>
                          <textarea
                            rows={3}
                            value={easyAiRole}
                            onChange={(e) => setEasyAiRole(e.target.value)}
                            placeholder="e.g. Translate user text into natural Tagalog..."
                            required
                            className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                            AI Provider
                          </label>
                          <select
                            value={easyAiProvider}
                            onChange={(e) => setEasyAiProvider(e.target.value)}
                            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                          >
                            <option value="">Use Bot Default Provider</option>
                            {providers
                              .filter((p) => p.provider_key !== 'gemini')
                              .map((p) => (
                                <option key={p.provider_key} value={p.provider_key}>
                                  {p.display_name} ({p.model_name})
                                </option>
                              ))}
                          </select>
                        </div>
                      </div>
                    )}

                    {preset === 'random' && (
                      <div>
                        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                          3. Random Choices (separated by comma or new line)
                        </label>
                        <textarea
                          rows={3}
                          value={easyRandomChoices}
                          onChange={(e) => setEasyRandomChoices(e.target.value)}
                          placeholder="Heads, Tails"
                          required
                          className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                        />
                      </div>
                    )}
                  </>
                )
              ) : (
                <>
                  {editorMode === 'edit' && (
                    <div className="rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/80 dark:border-white/[0.08] p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <label
                          htmlFor="edit-ai-prompt"
                          className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5"
                        >
                          <Wand2 className="w-3.5 h-3.5 text-[#5865F2]" />
                          <span>Ask AI to Modify This Command</span>
                        </label>
                        {enabledAltProviders.length > 0 && (
                          <select
                            aria-label="AI Engine for command edits"
                            value={selectedGenProvider}
                            onChange={(e) => setSelectedGenProvider(e.target.value)}
                            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#14161A] border border-zinc-200 dark:border-white/[0.08] text-xs focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                          >
                            {enabledAltProviders.map((p) => (
                              <option key={p.provider_key} value={p.provider_key}>
                                {p.display_name} ({p.model_name})
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          id="edit-ai-prompt"
                          type="text"
                          value={editAiPrompt}
                          onChange={(e) => setEditAiPrompt(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleRefineExistingWithAi();
                            }
                          }}
                          placeholder="e.g. Add a Discord embed, change response to Tagalog, add a target user option..."
                          className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#14161A] border border-zinc-200 dark:border-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                        />
                        <button
                          type="button"
                          onClick={handleRefineExistingWithAi}
                          disabled={editingWithAi}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-50 text-white text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0"
                        >
                          {editingWithAi ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Applying...</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>Apply AI Edit</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {editorMode === 'create' && (
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                        Filename (lowercase, ends in .js)
                      </label>
                      <input
                        type="text"
                        value={editingFilename}
                        onChange={(e) => setEditingFilename(e.target.value)}
                        placeholder="example.js"
                        required
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                      JavaScript Module Source
                    </label>
                    <textarea
                      rows={12}
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      spellCheck={false}
                      className="w-full p-3.5 rounded-xl bg-[#0B0C0F] text-zinc-100 border border-white/[0.08] font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
                    />
                  </div>
                </>
              )}

              {editorMode === 'create' && (
                <label className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200/80 dark:border-white/[0.08] flex items-center justify-between gap-3 cursor-pointer select-none">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {easyAdminOnly ? (
                      <Lock className="w-4 h-4 text-amber-500 shrink-0" />
                    ) : (
                      <Globe className="w-4 h-4 text-zinc-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <span className="block text-xs font-medium text-zinc-800 dark:text-zinc-200">
                        Admin Only Access ({easyAdminOnly ? 'True' : 'False'})
                      </span>
                      <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                        {easyAdminOnly
                          ? 'Only configured Admin Discord User IDs can execute this command.'
                          : 'Everyone in Discord can execute this command.'}
                      </span>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={easyAdminOnly}
                    onChange={(e) => setEasyAdminOnly(e.target.checked)}
                    className="w-4 h-4 accent-[#5865F2] shrink-0"
                  />
                </label>
              )}

              <div className="grid grid-cols-2 min-[420px]:flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditorMode(null)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] text-sm font-medium hover:bg-zinc-50 dark:hover:bg-white/[0.04] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCode || generating || editingWithAi}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingCode ? 'Saving...' : 'Save & Sync'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
