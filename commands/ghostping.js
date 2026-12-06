export default {
  name: 'ghostping',
  description: 'Toggle or configure the automatic Ghost Ping Detector.',
  aliases: ['antighostping', 'gp'],
  usage: '!ghostping [toggle | setchannel #channel | samechannel]',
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
        { name: 'Toggle On / Off', value: 'toggle' },
        { name: 'Set Dedicated Log Channel', value: 'setchannel' },
        { name: 'Alert in Same Channel (Default)', value: 'samechannel' },
      ],
    },
    {
      name: 'channel',
      description: 'Log channel for ghost ping alerts',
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
      await ctx.reply({ content: 'Only server admins can configure Ghost Ping detection.', ephemeral: ctx.isInteraction });
      return;
    }

    const action = (
      ctx.interaction?.options?.getString('action') ||
      ctx.args[0] ||
      'status'
    ).toLowerCase();

    if (action === 'toggle') {
      const cur = ctx.tools.getConfig();
      const next = ctx.tools.updateConfig({ ghostping_enabled: !cur.ghostping_enabled });
      await ctx.reply({
        content: `👻 Ghost Ping Detector is now **${next.ghostping_enabled ? 'ENABLED' : 'DISABLED'}**.`,
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    if (action === 'samechannel') {
      ctx.tools.updateConfig({ ghostping_channel_id: '', ghostping_enabled: true });
      await ctx.reply({
        content: '👻 Ghost Ping alerts will now appear right in the **same channel** where the message was deleted.',
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    if (action === 'setchannel') {
      const picked =
        ctx.interaction?.options?.getChannel('channel') ||
        ctx.message?.mentions?.channels?.first() ||
        null;
      const chId = picked?.id || ctx.channelId;
      ctx.tools.updateConfig({ ghostping_channel_id: chId, ghostping_enabled: true });
      await ctx.reply({
        content: `👻 Ghost Ping alerts will now be logged to <#${chId}>.`,
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    const cfg = ctx.tools.getConfig();
    await ctx.reply({
      content: `👻 **Ghost Ping Detector:** ${cfg.ghostping_enabled ? 'ON' : 'OFF'}\n**Alert Location:** ${cfg.ghostping_channel_id ? `<#${cfg.ghostping_channel_id}>` : 'Same channel where deleted'}`,
      ephemeral: ctx.isInteraction,
    });
  },
};
