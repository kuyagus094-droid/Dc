export default {
  name: 'verify',
  description: 'Post or configure the automatic Server Verification Gate (no role setup needed).',
  aliases: ['verifypanel', 'verification'],
  usage: '!verify [panel | lock | unlock | captcha on/off] [#channel]',
  category: 'utility',
  adminOnly: true,
  slashOptions: [
    {
      name: 'action',
      description: 'Action to perform',
      type: 'string',
      required: false,
      choices: [
        { name: 'Post Verification Panel (Admin)', value: 'panel' },
        { name: 'Lock Other Channels Until Verified (Admin)', value: 'lock' },
        { name: 'Unlock All Channels (Admin)', value: 'unlock' },
        { name: 'Toggle Captcha Check (Admin)', value: 'captcha' },
      ],
    },
    {
      name: 'captcha',
      description: 'Require quick math captcha before unlocking channels',
      type: 'boolean',
      required: false,
    },
    {
      name: 'channel',
      description: 'Verification channel (defaults to current channel)',
      type: 'channel',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }

    if (!ctx.isAdmin && !ctx.hasManageGuild) {
      await ctx.reply(
        'Only server admins can post or configure the Verification Gate. Click the **Verify Me** button in the verification channel to unlock the server!'
      );
      return;
    }

    const action = (
      ctx.interaction?.options?.getString('action') ||
      ctx.args[0] ||
      'panel'
    )
      .toLowerCase()
      .trim();

    if (action === 'captcha') {
      const slashVal = ctx.interaction?.options?.getBoolean('captcha');
      const argVal = ctx.args[1]?.toLowerCase();
      const cur = ctx.extras.getVerifyConfig();
      const nextVal =
        slashVal !== null && slashVal !== undefined
          ? slashVal
          : argVal === 'on' || argVal === 'true'
            ? true
            : argVal === 'off' || argVal === 'false'
              ? false
              : !cur.require_captcha;
      ctx.extras.updateVerifyConfig({ require_captcha: nextVal });
      await ctx.reply(
        `✅ Math captcha verification is now **${nextVal ? 'ENABLED' : 'DISABLED (1-click instant unlock)'}**.`
      );
      return;
    }

    const pickedCh =
      ctx.interaction?.options?.getChannel('channel') ||
      ctx.message?.mentions?.channels?.first() ||
      null;
    const targetChannelId = pickedCh?.id || ctx.channelId;

    if (action === 'lock' || action === 'unlock') {
      const isLock = action === 'lock';
      try {
        const res = await ctx.extras.setServerVerificationLock(targetChannelId, isLock);
        await ctx.reply({
          content: isLock
            ? `🔒 Locked **${res.updated}** channel(s) until members verify in **#${res.verifyChannelName}**. When a member clicks **Verify Me**, everything unlocks automatically!`
            : `🔓 Unlocked **${res.updated}** channel(s) for everyone in this server.`,
          ephemeral: ctx.isInteraction,
        });
      } catch (err) {
        await ctx.reply({
          content: `⚠️ ${err instanceof Error ? err.message : 'Failed to update channel permissions.'}`,
          ephemeral: ctx.isInteraction,
        });
      }
      return;
    }

    ctx.extras.updateVerifyConfig({ channel_id: targetChannelId });

    if (pickedCh && pickedCh.id !== ctx.channelId && 'send' in pickedCh) {
      await pickedCh.send(ctx.extras.buildVerifyPanel());
      await ctx.reply({
        content: `✅ Posted the Verification Gate panel in <#${pickedCh.id}>. Members who click **Verify Me** will automatically unlock server channels (no role setup needed).`,
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    await ctx.reply(ctx.extras.buildVerifyPanel());
  },
};
