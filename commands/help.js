const COMMANDS_PER_PAGE = 6;

export default {
  name: 'help',
  description: 'Show a clean, paginated command guide (6 commands per page).',
  aliases: ['h', 'commands'],
  usage: '!help [page | command]',
  category: 'core',
  slashOptions: [
    {
      name: 'page',
      description: 'Page number to view (6 commands per page)',
      type: 'integer',
      required: false,
    },
    {
      name: 'command',
      description: 'Specific command name to inspect',
      type: 'string',
      required: false,
    },
  ],
  async execute(ctx) {
    const prefix = typeof ctx.botConfig.prefix === 'string' ? ctx.botConfig.prefix : '';
    const helpPrefix = prefix || '/';
    const botName = (ctx.botConfig.bot_name || 'Sacred AI').toUpperCase();

    const slashPage = ctx.interaction?.options?.getInteger('page');
    const rawQuery = (
      ctx.interaction?.options?.getString('command') ||
      ctx.args[0] ||
      ''
    )
      .toLowerCase()
      .trim();

    const isNumericQuery = /^\d+$/.test(rawQuery);
    const requestedPage =
      typeof slashPage === 'number' && !Number.isNaN(slashPage)
        ? slashPage
        : isNumericQuery
          ? Number.parseInt(rawQuery, 10)
          : 1;
    const query = isNumericQuery ? '' : rawQuery;

    const canSeeAdmin = Boolean(ctx.isAdmin);
    const visibleCommands = ctx.commands.filter(
      (cmd) => cmd.enabled && cmd.name !== 'help' && (!cmd.admin_only || canSeeAdmin)
    );

    if (query) {
      const target = visibleCommands.find(
        (cmd) => cmd.name === query || (cmd.aliases && cmd.aliases.includes(query))
      );
      if (!target) {
        await ctx.reply({
          content: `Command \`${query}\` was not found or is currently unavailable.`,
          ephemeral: Boolean(ctx.isInteraction),
        });
        return;
      }

      const aliases = target.aliases?.length
        ? target.aliases.map((a) => `\`${prefix}${a}\``).join(', ')
        : 'None';
      await ctx.reply({
        content: `# **${prefix}${target.name.toUpperCase()}**${target.admin_only ? ' *(Admin Only)*' : ''}`,
        ephemeral: Boolean(ctx.isInteraction && target.admin_only),
        embeds: [
          {
            color: target.admin_only ? 0xf59e0b : 0x0084ff,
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
              text: `${ctx.botConfig.bot_name || 'Sacred AI'} · Category: ${target.category}${target.admin_only ? ' · Admin Only' : ''}`,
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
            description: 'No commands are available yet. Ask a bot admin to enable commands in the dashboard.',
          },
        ],
      });
      return;
    }

    const sortByName = (a, b) => a.name.localeCompare(b.name);
    const publicCommands = visibleCommands.filter((cmd) => !cmd.admin_only);
    const adminCommands = canSeeAdmin ? visibleCommands.filter((cmd) => cmd.admin_only).sort(sortByName) : [];

    const orderedCommands = [
      ...publicCommands.filter((cmd) => cmd.category === 'ai').sort(sortByName),
      ...publicCommands.filter((cmd) => cmd.category === 'community').sort(sortByName),
      ...publicCommands
        .filter((cmd) => cmd.category !== 'ai' && cmd.category !== 'community')
        .sort(sortByName),
      ...adminCommands,
    ];

    const totalPages = Math.max(1, Math.ceil(orderedCommands.length / COMMANDS_PER_PAGE));
    if (requestedPage < 1 || requestedPage > totalPages) {
      await ctx.reply({
        content: `Page **${requestedPage}** does not exist. Choose a page from **1** to **${totalPages}** (e.g. \`${helpPrefix}help 1\`${totalPages > 1 ? ` or \`${helpPrefix}help 2\`` : ''}).`,
        ephemeral: Boolean(ctx.isInteraction),
      });
      return;
    }

    const startIdx = (requestedPage - 1) * COMMANDS_PER_PAGE;
    const pageCommands = orderedCommands.slice(startIdx, startIdx + COMMANDS_PER_PAGE);

    const formatEntry = (cmd) => {
      const slashCmd = `/${cmd.name}`;
      const prefixCmd = `${prefix}${cmd.name}`;
      const commandLabel =
        prefixCmd === slashCmd
          ? `**\`${slashCmd}\`**`
          : `**\`${slashCmd}\`** · **\`${prefixCmd}\`**`;
      const aliasText = cmd.aliases?.length
        ? ` *(${cmd.aliases.map((a) => `${prefix}${a}`).join(', ')})*`
        : '';
      return `> ${commandLabel}${aliasText}\n> ${cmd.description}`;
    };

    const getGroupTitle = (cmd) => {
      if (cmd.admin_only) return '🛡️ Admin Only';
      if (cmd.category === 'ai') return 'AI Assistants & Memory';
      if (cmd.category === 'community') return 'Community & Welcome';
      return 'Smart Tools & Custom';
    };

    const grouped = new Map();
    for (const cmd of pageCommands) {
      const title = getGroupTitle(cmd);
      if (!grouped.has(title)) grouped.set(title, []);
      grouped.get(title).push(cmd);
    }

    const fields = [];
    for (const [title, list] of grouped.entries()) {
      fields.push({
        name: title,
        value: list.map(formatEntry).join('\n\n').slice(0, 1024),
      });
    }

    const navHints = [];
    if (requestedPage > 1) {
      navHints.push(`Prev: **\`${prefix ? `${prefix}help ${requestedPage - 1}` : `/help page:${requestedPage - 1}`}\`**`);
    }
    if (requestedPage < totalPages) {
      navHints.push(`Next: **\`${prefix ? `${prefix}help ${requestedPage + 1}` : `/help page:${requestedPage + 1}`}\`**`);
    }

    const pageTip =
      totalPages > 1
        ? `• ${navHints.join('  ·  ')} *(Pages 1–${totalPages})*\n`
        : '';

    fields.push({
      name: 'Navigation',
      value: `${pageTip}• Run **\`${prefix ? `${prefix}help <command>` : '/help command:<name>'}\`** for aliases and usage details.`,
    });

    const showingStart = startIdx + 1;
    const showingEnd = startIdx + pageCommands.length;
    const pageHasAdmin = pageCommands.some((cmd) => cmd.admin_only);

    const footerNext =
      requestedPage < totalPages
        ? ` · Use ${prefix ? `${prefix}help ${requestedPage + 1}` : `/help page:${requestedPage + 1}`} for more`
        : '';

    await ctx.reply({
      content: `# **${botName} · COMMAND GUIDE (PAGE ${requestedPage}/${totalPages})**`,
      ephemeral: Boolean(ctx.isInteraction && pageHasAdmin),
      embeds: [
        {
          color: 0x0084ff,
          description: `Showing **${showingStart}–${showingEnd}** of **${orderedCommands.length}** active commands.`,
          fields,
          footer: {
            text: `${ctx.botConfig.bot_name || 'Sacred AI'} · Page ${requestedPage} of ${totalPages}${footerNext}`,
          },
          timestamp: new Date().toISOString(),
        },
      ],
    });
  },
};
