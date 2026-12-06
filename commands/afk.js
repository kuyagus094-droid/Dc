export default {
  name: 'afk',
  description: 'Set your AFK status so the bot notifies anyone who mentions you.',
  aliases: ['away', 'brb'],
  usage: '!afk [reason]',
  category: 'community',
  slashOptions: [
    {
      name: 'reason',
      description: 'Optional AFK reason (e.g. eating, studying, sleeping)',
      type: 'string',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }
    const reason = (ctx.interaction?.options?.getString('reason') || ctx.args.join(' ') || 'AFK').trim();
    const res = ctx.extras.setAfk(ctx.guildId, ctx.authorId, ctx.authorTag, reason);
    await ctx.reply({
      embeds: [
        {
          color: 0x5865f2,
          description: `💤 **${ctx.author.username}** is now AFK: *${res.reason}*\n*(Your AFK status will clear automatically when you chat again.)*`,
        },
      ],
    });
  },
};
