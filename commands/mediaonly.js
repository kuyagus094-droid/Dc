export default {
  name: 'mediaonly',
  description: 'Toggle Media-Only mode on a channel (auto-deletes plain text without pics/videos).',
  aliases: ['picsonly', 'media'],
  usage: '!mediaonly [#channel | list]',
  category: 'utility',
  adminOnly: true,
  slashOptions: [
    {
      name: 'channel',
      description: 'Channel to toggle Media-Only mode (defaults to current channel)',
      type: 'channel',
      required: false,
    },
    {
      name: 'action',
      description: 'Enable, disable, or list Media-Only channels',
      type: 'string',
      required: false,
      choices: [
        { name: 'Toggle On/Off', value: 'toggle' },
        { name: 'Enable Media-Only', value: 'on' },
        { name: 'Disable Media-Only', value: 'off' },
        { name: 'List Media-Only Channels', value: 'list' },
      ],
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }
    if (!ctx.isAdmin && !ctx.hasManageGuild) {
      await ctx.reply({ content: 'Only server admins can configure Media-Only channels.', ephemeral: ctx.isInteraction });
      return;
    }

    const action = (
      ctx.interaction?.options?.getString('action') ||
      (['on', 'off', 'list', 'toggle'].includes((ctx.args[0] || '').toLowerCase()) ? ctx.args[0] : 'toggle')
    ).toLowerCase();

    if (action === 'list') {
      const list = ctx.suite.getConfig().media_only_channels;
      await ctx.reply({
        content: list.length
          ? `📷 **Media-Only Channels (${list.length}):** ${list.map((id) => `<#${id}>`).join(', ')}`
          : 'No Media-Only channels configured yet.',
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
    const res = ctx.suite.toggleChannelRule('media_only', targetId, forceState);

    await ctx.reply({
      content: res.enabled
        ? `📷 **Media-Only ENABLED** in <#${targetId}>. Plain text messages from members will be auto-deleted (admins exempt).`
        : `✅ **Media-Only DISABLED** in <#${targetId}>. Normal text chat is allowed again.`,
      ephemeral: ctx.isInteraction,
    });
  },
};
