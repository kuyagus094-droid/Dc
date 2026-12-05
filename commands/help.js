export default {
  name: 'help',
  description: 'Show a clean, bold command guide for all active bot commands.',
  aliases: ['h', 'commands'],
  usage: '!help [command]',
  category: 'core',
  slashOptions: [
    {
      name: 'command',
      description: 'Specific command name to inspect',
      type: 'string',
      required: false,
    },
  ],
  async execute(ctx) {
    const prefix = typeof ctx.botConfig.prefix === 'string' ? ctx.botConfig.prefix : '';
    const botName = (ctx.botConfig.bot_name || 'Sacred AI').toUpperCase();
    const query = (ctx.interaction?.options?.getString('command') || ctx.args[0] || '').toLowerCase().trim();
    const visibleCommands = ctx.commands.filter((cmd) => cmd.enabled && cmd.name !== 'help');

    if (query) {
      const target = visibleCommands.find(
        (cmd) => cmd.name === query || (cmd.aliases && cmd.aliases.includes(query))
      );
      if (!target) {
        await ctx.reply(`Command \`${query}\` was not found or is currently disabled.`);
        return;
      }

      const aliases = target.aliases?.length ? target.aliases.map((a) => `\`${prefix}${a}\``).join(', ') : 'None';
      await ctx.reply({
        content: `# **${prefix}${target.name.toUpperCase()}**`,
        embeds: [
          {
            color: 0x0084ff,
            description: `**${target.description}**`,
            fields: [
              {
                name: 'Slash Command',
                value: `**\`/${target.name}\`**`,
                inline: true,
              },
              {
                name: 'Prefix Usage',
                value: `**\`${target.usage || `${prefix}${target.name}`}\`**`,
                inline: true,
              },
              {
                name: 'Aliases',
                value: aliases,
                inline: true,
              },
            ],
            footer: {
              text: `${ctx.botConfig.bot_name || 'Sacred AI'} · Category: ${target.category}`,
            },
          },
        ],
      });
      return;
    }

    if (visibleCommands.length === 0) {
      await ctx.reply({
        content: `# **${botName} · COMMANDS**`,
        embeds: [
          {
            color: 0x0084ff,
            description: 'No commands are enabled yet. Add commands in the **Bot Commands** dashboard.',
          },
        ],
      });
      return;
    }

    const aiCommands = visibleCommands.filter((cmd) => cmd.category === 'ai');
    const communityCommands = visibleCommands.filter((cmd) => cmd.category === 'community');
    const toolCommands = visibleCommands.filter(
      (cmd) => cmd.category !== 'ai' && cmd.category !== 'community'
    );

    const formatEntry = (cmd) => {
      const slashCmd = `/${cmd.name}`;
      const prefixCmd = `${prefix}${cmd.name}`;
      const commandLabel =
        prefixCmd === slashCmd ? `**\`${slashCmd}\`**` : `**\`${slashCmd}\`** · **\`${prefixCmd}\`**`;
      const aliasText = cmd.aliases?.length ? ` *(${cmd.aliases.map((a) => `${prefix}${a}`).join(', ')})*` : '';
      return `> ${commandLabel}${aliasText}\n> ${cmd.description}`;
    };

    const pushChunkedFields = (fieldsArr, baseTitle, list) => {
      if (list.length === 0) return;
      const chunks = [];
      let current = '';
      for (const cmd of list) {
        const entry = formatEntry(cmd);
        const candidate = current ? `${current}\n\n${entry}` : entry;
        if (candidate.length > 1000 && current) {
          chunks.push(current);
          current = entry.slice(0, 1000);
        } else {
          current = candidate;
        }
      }
      if (current) chunks.push(current);

      chunks.forEach((chunk, idx) => {
        const name =
          chunks.length === 1
            ? `${baseTitle} (${list.length})`
            : idx === 0
              ? `${baseTitle} (${list.length}) · 1/${chunks.length}`
              : `${baseTitle} · ${idx + 1}/${chunks.length}`;
        fieldsArr.push({ name, value: chunk });
      });
    };

    const fields = [];
    pushChunkedFields(fields, 'AI Assistants & Memory', aiCommands);
    pushChunkedFields(fields, 'Community & Welcome', communityCommands);
    pushChunkedFields(fields, 'Smart Tools & Custom', toolCommands);

    fields.push({
      name: 'Quick Tips',
      value: `• Type **\`/\`** in chat to launch commands with interactive options.\n• Run **\`${prefix}help <command>\`** for aliases and usage details.`,
    });

    const modeHint = !prefix
      ? 'ready to use via slash (`/`) or directly without a prefix.'
      : prefix === '/'
        ? 'ready to use with `/` commands.'
        : ctx.botConfig.allow_no_prefix
          ? `ready to use via slash (\`/\`), prefix (\`${prefix}\`), or directly without a prefix.`
          : `ready to use via slash (\`/\`) or prefix (\`${prefix}\`).`;

    await ctx.reply({
      content: `# **${botName} · COMMAND GUIDE**`,
      embeds: [
        {
          color: 0x0084ff,
          description: `**${visibleCommands.length} active commands** ${modeHint}`,
          fields,
          footer: {
            text: `${ctx.botConfig.bot_name || 'Sacred AI'} · Select any command to get started`,
          },
          timestamp: new Date().toISOString(),
        },
      ],
    });
  },
};
