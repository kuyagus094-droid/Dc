export default {
  name: 'stranger',
  description: 'Talk to a random stranger anonymously in private DMs (text messages only).',
  aliases: ['omegle', 'anon', 'randomchat'],
  usage: '!stranger [start | next | stop | status | panel]',
  category: 'community',
  slashOptions: [
    {
      name: 'action',
      description: 'Action to perform (start, next, stop, status, or panel for admins)',
      type: 'string',
      required: false,
      choices: [
        { name: 'Start / Find a Stranger', value: 'start' },
        { name: 'Next Stranger (Skip)', value: 'next' },
        { name: 'Stop / Disconnect', value: 'stop' },
        { name: 'Live Status', value: 'status' },
        { name: 'Post Interactive Panel (Admin)', value: 'panel' },
      ],
    },
    {
      name: 'channel',
      description: 'Target channel when posting the Stranger Chat panel (Admin)',
      type: 'channel',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.stranger) {
      await ctx.reply('Anonymous Stranger Chat service is unavailable right now.');
      return;
    }

    const rawAction = (
      ctx.interaction?.options?.getString('action') ||
      ctx.args?.[0] ||
      'start'
    )
      .toLowerCase()
      .trim();

    if (rawAction === 'panel') {
      if (!ctx.guildId) {
        await ctx.reply('The interactive panel can only be posted inside a Discord server channel.');
        return;
      }
      if (!ctx.isAdmin && !ctx.hasManageGuild) {
        await ctx.reply('Only server admins can post the Stranger Chat panel.');
        return;
      }
      const pickedCh =
        ctx.interaction?.options?.getChannel('channel') ||
        ctx.message?.mentions?.channels?.first() ||
        null;
      if (pickedCh && pickedCh.id !== ctx.channelId && 'send' in pickedCh) {
        await pickedCh.send(ctx.stranger.buildPanelPayload());
        await ctx.reply({
          content: `✅ Posted the Anonymous Stranger Chat panel in <#${pickedCh.id}>.`,
          ephemeral: ctx.isInteraction,
        });
        return;
      }
      await ctx.reply(ctx.stranger.buildPanelPayload());
      return;
    }

    if (rawAction === 'status') {
      const stats = ctx.stranger.getStats();
      const state = ctx.stranger.getState(ctx.authorId);
      const label =
        state === 'connected'
          ? 'Connected to a stranger (check your DMs)'
          : state === 'waiting'
            ? 'Waiting in queue'
            : 'Not in a chat';
      await ctx.reply(
        `🎭 **Anonymous Stranger Chat Status**\n• Your status: **${label}**\n• Active chats: **${stats.activePairs}** pair(s)\n• Waiting in queue: **${stats.waitingCount}**\n• Total messages relayed: **${stats.totalMessages.toLocaleString()}** *(never stored)*`
      );
      return;
    }

    if (rawAction === 'stop' || rawAction === 'leave' || rawAction === 'disconnect' || rawAction === 'cancel') {
      const res = await ctx.stranger.leave(ctx.authorId);
      await ctx.reply(res.message);
      return;
    }

    if (rawAction === 'next' || rawAction === 'skip') {
      const res = await ctx.stranger.next(ctx.authorId, ctx.guildId || '');
      await ctx.reply(res.message);
      return;
    }

    // Default: start / find a stranger
    const res = await ctx.stranger.join(ctx.authorId, ctx.guildId || '');
    await ctx.reply(res.message);
  },
};
