export default {
  name: 'booster',
  description: 'Configure the automatic Nitro Booster thank-you alert message and channel.',
  aliases: ['boostalert', 'boosts'],
  usage: '!booster [setchannel #channel | message <text> | test | toggle]',
  category: 'utility',
  adminOnly: true,
  slashOptions: [
    {
      name: 'action',
      description: 'Action to perform',
      type: 'string',
      required: false,
      choices: [
        { name: 'Set Thank-You Channel', value: 'setchannel' },
        { name: 'Send Test Preview', value: 'test' },
        { name: 'Update Thank-You Message', value: 'message' },
        { name: 'Toggle On/Off', value: 'toggle' },
      ],
    },
    {
      name: 'channel',
      description: 'Channel for booster thank-you alerts',
      type: 'channel',
      required: false,
    },
    {
      name: 'text',
      description: 'Custom message ({user}, {server}, {boosts}, {tier})',
      type: 'string',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }
    if (!ctx.isAdmin && !ctx.hasManageGuild) {
      await ctx.reply({ content: 'Only server admins can configure Booster alerts.', ephemeral: ctx.isInteraction });
      return;
    }

    const action = (
      ctx.interaction?.options?.getString('action') ||
      ctx.args[0] ||
      'status'
    ).toLowerCase();

    const pickedCh =
      ctx.interaction?.options?.getChannel('channel') ||
      ctx.message?.mentions?.channels?.first() ||
      null;

    if (action === 'toggle') {
      const cur = ctx.suite.getConfig();
      const next = ctx.suite.updateConfig({ booster_enabled: !cur.booster_enabled });
      await ctx.reply({
        content: `💜 Booster thank-you alerts are now **${next.booster_enabled ? 'ENABLED' : 'DISABLED'}**.`,
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    if (action === 'setchannel') {
      const chId = pickedCh?.id || ctx.channelId;
      ctx.suite.updateConfig({ booster_channel_id: chId, booster_enabled: true });
      await ctx.reply({
        content: `💜 Booster thank-you alerts will now be posted in <#${chId}>!`,
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    if (action === 'message') {
      const text = (
        ctx.interaction?.options?.getString('text') ||
        ctx.args.slice(1).join(' ')
      ).trim();
      if (!text) {
        await ctx.reply('Provide a message! Placeholders: `{user}`, `{server}`, `{boosts}`, `{tier}`.');
        return;
      }
      ctx.suite.updateConfig({ booster_message: text });
      await ctx.reply({
        content: `💜 Updated booster thank-you message to:\n> ${text}`,
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    if (action === 'test') {
      const cfg = ctx.suite.getConfig();
      const targetId = pickedCh?.id || cfg.booster_channel_id || ctx.channelId;
      const res = await ctx.suite.sendTestBooster(targetId);
      await ctx.reply({
        content: `💜 Sent a test Booster Thank-You card to **#${res.channelName}**!`,
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    const cfg = ctx.suite.getConfig();
    await ctx.reply({
      content: `💜 **Booster Alerts:** ${cfg.booster_enabled ? 'ON' : 'OFF'}\n**Channel:** ${cfg.booster_channel_id ? `<#${cfg.booster_channel_id}>` : 'Auto-detect (#boosts / #announcements / #general)'}\n**Message:** ${cfg.booster_message}`,
      ephemeral: ctx.isInteraction,
    });
  },
};
