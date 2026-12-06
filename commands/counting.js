export default {
  name: 'counting',
  description: 'Check or configure the server Counting Game channel (1, 2, 3... with high score).',
  aliases: ['count'],
  usage: '!counting [setchannel #channel | reset | off]',
  category: 'community',
  slashOptions: [
    {
      name: 'action',
      description: 'Action to perform',
      type: 'string',
      required: false,
      choices: [
        { name: 'Show Current Score & High Score', value: 'status' },
        { name: 'Set Counting Channel (Admin)', value: 'setchannel' },
        { name: 'Reset Current Count to 0 (Admin)', value: 'reset' },
        { name: 'Disable Counting Game (Admin)', value: 'off' },
      ],
    },
    {
      name: 'channel',
      description: 'Channel for the counting game (defaults to current channel)',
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
      ctx.args[0] ||
      'status'
    ).toLowerCase();

    if (action === 'setchannel' || action === 'reset' || action === 'off') {
      if (!ctx.isAdmin && !ctx.hasManageGuild) {
        await ctx.reply({ content: 'Only server admins can configure the Counting Game.', ephemeral: ctx.isInteraction });
        return;
      }
      if (action === 'off') {
        ctx.suite.updateConfig({ counting_enabled: false });
        await ctx.reply({ content: '✅ Counting game has been **disabled**.', ephemeral: ctx.isInteraction });
        return;
      }
      if (action === 'reset') {
        ctx.suite.updateConfig({ counting_current: 0, counting_last_user_id: '' });
        await ctx.reply('🔄 Counting game reset to **0**! The next number is **1**.');
        return;
      }

      const pickedCh =
        ctx.interaction?.options?.getChannel('channel') ||
        ctx.message?.mentions?.channels?.first() ||
        null;
      const targetId = pickedCh?.id || ctx.channelId;
      ctx.suite.updateConfig({
        counting_enabled: true,
        counting_channel_id: targetId,
        counting_current: 0,
        counting_last_user_id: '',
      });
      await ctx.reply(
        `🔢 **Counting Game is LIVE** in <#${targetId}>! Start by typing **1** — no counting twice in a row!`
      );
      return;
    }

    const cfg = ctx.suite.getConfig();
    if (!cfg.counting_channel_id) {
      await ctx.reply('🔢 Counting Game is not set up yet. An admin can run **`/counting action:setchannel channel:#counting`** to start!');
      return;
    }

    await ctx.reply({
      embeds: [
        {
          color: 0x10b981,
          title: '🔢 Server Counting Game',
          fields: [
            { name: 'Channel', value: `<#${cfg.counting_channel_id}>`, inline: true },
            { name: 'Current Count', value: `**${cfg.counting_current}** (Next: **${cfg.counting_current + 1}**)`, inline: true },
            { name: 'High Score', value: `🏆 **${cfg.counting_high_score}**`, inline: true },
          ],
          footer: { text: cfg.counting_enabled ? 'Status: Active · No double-counting!' : 'Status: Paused' },
        },
      ],
    });
  },
};
