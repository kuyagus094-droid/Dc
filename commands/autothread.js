export default {
  name: 'autothread',
  description: 'Toggle Auto-Thread mode so every new post in a channel creates a discussion thread.',
  aliases: ['threads', 'threadmode'],
  usage: '!autothread [#channel | list]',
  category: 'utility',
  adminOnly: true,
  slashOptions: [
    {
      name: 'channel',
      description: 'Channel to toggle Auto-Thread (defaults to current channel)',
      type: 'channel',
      required: false,
    },
    {
      name: 'action',
      description: 'Enable, disable, or list Auto-Thread channels',
      type: 'string',
      required: false,
      choices: [
        { name: 'Toggle On/Off', value: 'toggle' },
        { name: 'Enable Auto-Thread', value: 'on' },
        { name: 'Disable Auto-Thread', value: 'off' },
        { name: 'List Auto-Thread Channels', value: 'list' },
      ],
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }
    if (!ctx.isAdmin && !ctx.hasManageGuild) {
      await ctx.reply({ content: 'Only server admins can configure Auto-Thread channels.', ephemeral: ctx.isInteraction });
      return;
    }

    const action = (
      ctx.interaction?.options?.getString('action') ||
      (['on', 'off', 'list', 'toggle'].includes((ctx.args[0] || '').toLowerCase()) ? ctx.args[0] : 'toggle')
    ).toLowerCase();

    if (action === 'list') {
      const list = ctx.suite.getConfig().auto_thread_channels;
      await ctx.reply({
        content: list.length
          ? `💬 **Auto-Thread Channels (${list.length}):** ${list.map((id) => `<#${id}>`).join(', ')}`
          : 'No Auto-Thread channels configured yet.',
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    const pickedCh =
      ctx.interaction?.options?.getChannel('channel') ||
      ctx.message?.mentions?.channels?.first() ||
      null;
    const targetId = pickedCh?.id || ctx.channelId;
    const forceState = action === 'on' ? true : action === 'off' ? false : undefined;
    const res = ctx.suite.toggleChannelRule('auto_thread', targetId, forceState);

    await ctx.reply({
      content: res.enabled
        ? `💬 **Auto-Thread ENABLED** in <#${targetId}>. Every new message will automatically open a comment thread.`
        : `✅ **Auto-Thread DISABLED** in <#${targetId}>.`,
      ephemeral: ctx.isInteraction,
    });
  },
};
