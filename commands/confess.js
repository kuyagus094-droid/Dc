export default {
  name: 'confess',
  description: 'Send an anonymous confession or shoutout (100% hidden identity).',
  aliases: ['confession', 'secret'],
  usage: '!confess <your message> | !confess panel',
  category: 'community',
  slashOptions: [
    {
      name: 'message',
      description: 'Your anonymous confession message',
      type: 'string',
      required: false,
    },
    {
      name: 'action',
      description: 'Admin tools (post panel or set target channel)',
      type: 'string',
      required: false,
      choices: [
        { name: 'Send Confession (default)', value: 'send' },
        { name: 'Post Interactive Panel (Admin)', value: 'panel' },
        { name: 'Set This Channel for Confessions (Admin)', value: 'setchannel' },
      ],
    },
    {
      name: 'channel',
      description: 'Target channel when using Set Channel (Admin)',
      type: 'channel',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }

    const action = (
      ctx.interaction?.options?.getString('action') ||
      (ctx.args[0]?.toLowerCase() === 'panel'
        ? 'panel'
        : ctx.args[0]?.toLowerCase() === 'setchannel'
          ? 'setchannel'
          : 'send')
    ).toLowerCase();

    const pickedChannel =
      ctx.interaction?.options?.getChannel('channel') ||
      ctx.message?.mentions?.channels?.first() ||
      null;

    if (action === 'panel') {
      if (!ctx.isAdmin && !ctx.hasManageGuild) {
        await ctx.reply('Only server admins can post the Confessions panel.');
        return;
      }
      if (pickedChannel && pickedChannel.id !== ctx.channelId && 'send' in pickedChannel) {
        await pickedChannel.send(ctx.extras.buildConfessionPanel());
        await ctx.reply({
          content: `✅ Posted the Anonymous Confessions panel in <#${pickedChannel.id}>.`,
          ephemeral: ctx.isInteraction,
        });
        return;
      }
      await ctx.reply(ctx.extras.buildConfessionPanel());
      return;
    }

    if (action === 'setchannel') {
      if (!ctx.isAdmin && !ctx.hasManageGuild) {
        await ctx.reply('Only server admins can set the confession channel.');
        return;
      }
      const targetId = pickedChannel?.id || ctx.channelId;
      ctx.extras.updateConfessionConfig({ channel_id: targetId });
      await ctx.reply(`✅ Anonymous confessions will now be posted to <#${targetId}>.`);
      return;
    }

    // Delete prefix command message immediately to keep author anonymous!
    if (ctx.message && ctx.message.deletable) {
      await ctx.message.delete().catch(() => {});
    }

    const content = (ctx.interaction?.options?.getString('message') || ctx.args.join(' ')).trim();
    if (!content) {
      await ctx.reply({
        content: 'Please write a message, e.g. `/confess message:I love this server!` (or click the **Submit a Confession** button on the panel).',
        ephemeral: true,
      });
      return;
    }

    const res = await ctx.extras.submitConfession({
      guildId: ctx.guildId,
      fallbackChannelId: ctx.channelId,
      authorId: ctx.authorId,
      content,
    });

    if (ctx.isInteraction) {
      await ctx.reply({ content: res.message, ephemeral: true });
    } else if (!res.ok) {
      await ctx.author.send(res.message).catch(() => {});
    }
  },
};
