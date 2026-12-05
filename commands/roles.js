export default {
  name: 'roles',
  description: 'Post a saved self-assignable button role panel into this channel.',
  aliases: ['rolepanel', 'selfroles'],
  usage: '!roles [panel title]',
  category: 'community',
  adminOnly: true,
  slashOptions: [
    {
      name: 'title',
      description: 'Optional title filter of a saved role panel',
      type: 'string',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }
    if (!ctx.isAdmin && !ctx.hasManageGuild) {
      await ctx.reply('You need Server Manager or Bot Admin permission to post role panels.');
      return;
    }

    const panels = ctx.community.listRolePanels();
    if (!panels || panels.length === 0) {
      await ctx.reply(
        'No button role panels saved yet. Create one in the **Sacred Dashboard → Community & Shield → Button Roles**.'
      );
      return;
    }

    const query = (
      ctx.interaction?.options?.getString('title') ||
      ctx.args.join(' ') ||
      ''
    )
      .trim()
      .toLowerCase();

    const matched = query
      ? panels.find((p) => p.title.toLowerCase().includes(query))
      : panels[0];

    if (!matched) {
      await ctx.reply(
        `No saved panel matching "${query}". Available: ${panels.map((p) => `\`${p.title}\``).join(', ')}`
      );
      return;
    }

    const payload = ctx.community.buildRolePanelPayload(
      matched.title,
      matched.description,
      matched.roles
    );
    await ctx.channel.send(payload);

    if (ctx.isInteraction) {
      await ctx.interaction.reply({
        content: `Posted role panel **${matched.title}** to <#${ctx.channelId}>.`,
        ephemeral: true,
      });
    }
  },
};
