export default {
  name: 'goodbye',
  description: 'Configure automatic Goodbye / Leave alerts when a member exits the server.',
  aliases: ['farewell', 'leavealert'],
  usage: '!goodbye [setchannel #channel | message <text> | test | toggle]',
  category: 'utility',
  adminOnly: true,
  slashOptions: [
    {
      name: 'action',
      description: 'Action to perform',
      type: 'string',
      required: false,
      choices: [
        { name: 'Check Status', value: 'status' },
        { name: 'Set Goodbye Channel', value: 'setchannel' },
        { name: 'Update Goodbye Message', value: 'message' },
        { name: 'Send Test Preview', value: 'test' },
        { name: 'Toggle On / Off', value: 'toggle' },
      ],
    },
    {
      name: 'channel',
      description: 'Channel for goodbye cards',
      type: 'channel',
      required: false,
    },
    {
      name: 'text',
      description: 'Custom message ({username}, {user}, {server}, {members})',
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
      await ctx.reply({ content: 'Only server admins can configure Goodbye alerts.', ephemeral: ctx.isInteraction });
      return;
    }

    const action = (
      ctx.interaction?.options?.getString('action') ||
      ctx.args[0] ||
      'status'
    ).toLowerCase();

    const picked =
      ctx.interaction?.options?.getChannel('channel') ||
      ctx.message?.mentions?.channels?.first() ||
      null;

    if (action === 'toggle') {
      const cur = ctx.tools.getConfig();
      const next = ctx.tools.updateConfig({ goodbye_enabled: !cur.goodbye_enabled });
      await ctx.reply({
        content: `👋 Goodbye alerts are now **${next.goodbye_enabled ? 'ENABLED' : 'DISABLED'}**.`,
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    if (action === 'setchannel') {
      const chId = picked?.id || ctx.channelId;
      ctx.tools.updateConfig({ goodbye_channel_id: chId, goodbye_enabled: true });
      await ctx.reply({
        content: `👋 Goodbye alerts enabled in <#${chId}>!`,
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
        await ctx.reply('Placeholders: `{username}`, `{user}`, `{server}`, `{members}`.');
        return;
      }
      ctx.tools.updateConfig({ goodbye_message: text });
      await ctx.reply({
        content: `👋 Updated goodbye message to:\n> ${text}`,
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    if (action === 'test') {
      const cfg = ctx.tools.getConfig();
      const targetId = picked?.id || cfg.goodbye_channel_id || ctx.channelId;
      const res = await ctx.tools.sendTestGoodbye(targetId);
      await ctx.reply({
        content: `👋 Sent a test Goodbye card to **#${res.channelName}**!`,
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    const cfg = ctx.tools.getConfig();
    await ctx.reply({
      content: `👋 **Goodbye Alerts:** ${cfg.goodbye_enabled ? 'ON' : 'OFF'}\n**Channel:** ${cfg.goodbye_channel_id ? `<#${cfg.goodbye_channel_id}>` : 'Auto-detect (#goodbye / #welcome / #general)'}\n**Message:** ${cfg.goodbye_message}`,
      ephemeral: ctx.isInteraction,
    });
  },
};
