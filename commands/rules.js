export default {
  name: 'rules',
  description: 'Display the strict server rules (No Swearing 3-Warn Mute & Sacred AI NSFW Auto-Ban).',
  aliases: ['rule', 'batas'],
  usage: '!rules [#channel]',
  category: 'community',
  slashOptions: [
    {
      name: 'channel',
      description: 'Admin: post the official rules embed into a specific channel',
      type: 'channel',
      required: false,
    },
  ],
  async execute(ctx) {
    const targetChannel = ctx.interaction?.options?.getChannel('channel') || null;
    const payload = ctx.moderation.buildRulesEmbedPayload(
      ctx.guild?.name,
      ctx.botConfig.bot_name || 'Sacred AI'
    );

    if (targetChannel) {
      if (ctx.guildId && !ctx.hasManageGuild && !ctx.isAdmin) {
        await ctx.reply({
          content: 'You need **Manage Server** permission (or Bot Admin access) to post rules to another channel.',
          ephemeral: true,
        });
        return;
      }

      if ('send' in targetChannel && typeof targetChannel.send === 'function') {
        await targetChannel.send(payload);
        await ctx.reply({
          content: `Posted official server rules to <#${targetChannel.id}>.`,
          ephemeral: true,
        });
        return;
      }
    }

    await ctx.reply(payload);
  },
};
