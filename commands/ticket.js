export default {
  name: 'ticket',
  description: 'Post the interactive Support Ticket panel in this channel.',
  aliases: ['tickets', 'support'],
  usage: '!ticket',
  category: 'community',
  adminOnly: true,
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }
    if (!ctx.isAdmin && !ctx.hasManageGuild) {
      await ctx.reply('You need Server Manager or Bot Admin permission to post the ticket panel.');
      return;
    }

    const payload = ctx.community.buildTicketPanelPayload();
    await ctx.channel.send(payload);

    if (ctx.isInteraction) {
      await ctx.interaction.reply({
        content: `Support ticket panel posted to <#${ctx.channelId}>.`,
        ephemeral: true,
      });
    }
  },
};
