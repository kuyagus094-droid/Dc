export default {
  name: 'clear',
  description: 'Clear your Discord AI conversation history for this channel.',
  aliases: ['reset'],
  usage: '!clear',
  category: 'ai',
  async execute(ctx) {
    const scope = `${ctx.guildId || 'dm'}:${ctx.channelId}:${ctx.authorId}`;
    const deleted =
      ctx.clearDiscordConversation(scope) + ctx.clearDiscordConversation(`sacred:${scope}`);
    if (deleted > 0) {
      await ctx.reply(`Cleared ${deleted} message(s) from your AI conversation history in this channel.`);
    } else {
      await ctx.reply('No Discord AI conversation history found for you in this channel.');
    }
  },
};
