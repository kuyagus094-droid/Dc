export default {
  name: 'suggest',
  description: 'Submit a server suggestion with Upvote/Downvote and admin Approve/Deny buttons.',
  aliases: ['suggestion', 'idea'],
  usage: '!suggest <your idea> | !suggest setchannel',
  category: 'community',
  slashOptions: [
    {
      name: 'idea',
      description: 'Your suggestion for the server',
      type: 'string',
      required: false,
    },
    {
      name: 'channel',
      description: 'Admin: set the default suggestions channel',
      type: 'channel',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }

    const pickedCh =
      ctx.interaction?.options?.getChannel('channel') ||
      (ctx.args[0]?.toLowerCase() === 'setchannel'
        ? ctx.message?.mentions?.channels?.first()
        : null) ||
      null;
    if (pickedCh || ctx.args[0]?.toLowerCase() === 'setchannel') {
      if (!ctx.isAdmin && !ctx.hasManageGuild) {
        await ctx.reply('Only server admins can set the suggestions channel.');
        return;
      }
      const targetId = pickedCh?.id || ctx.channelId;
      ctx.extras.updateSuggestionConfig({ channel_id: targetId });
      await ctx.reply(`✅ Suggestions will now be posted to <#${targetId}>.`);
      return;
    }

    const content = (ctx.interaction?.options?.getString('idea') || ctx.args.join(' ')).trim();
    if (!content) {
      await ctx.reply('Please enter your suggestion! Example: `/suggest idea:Add a weekly movie night`');
      return;
    }

    const res = await ctx.extras.createSuggestion({
      guildId: ctx.guildId,
      fallbackChannelId: ctx.channelId,
      authorId: ctx.authorId,
      authorTag: ctx.authorTag,
      content,
    });

    await ctx.reply({
      content: `💡 Posted **Suggestion #${res.number}** in <#${res.channelId}>! Members can now vote with the buttons.`,
      ephemeral: ctx.isInteraction,
    });
  },
};
