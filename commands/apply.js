export default {
  name: 'apply',
  description: 'Apply for a staff role via a private popup form (or post the apply panel).',
  aliases: ['staffapply', 'application'],
  usage: '!apply [panel #channel | setchannel #channel | roles <list>]',
  category: 'community',
  slashOptions: [
    {
      name: 'action',
      description: 'What would you like to do?',
      type: 'string',
      required: false,
      choices: [
        { name: 'Submit Staff Application', value: 'open' },
        { name: 'Post Apply Button Panel (Admin)', value: 'panel' },
        { name: 'Set Staff Review Channel (Admin)', value: 'setchannel' },
        { name: 'Toggle Applications Open/Closed (Admin)', value: 'toggle' },
      ],
    },
    {
      name: 'channel',
      description: 'Target channel (for posting panel or setting staff review channel)',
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
      'open'
    )
      .toLowerCase()
      .trim();

    if (action === 'panel' || action === 'setchannel' || action === 'toggle' || action === 'roles') {
      if (!ctx.isAdmin && !ctx.hasManageGuild) {
        await ctx.reply({ content: 'Only server admins can configure staff applications.', ephemeral: ctx.isInteraction });
        return;
      }

      const pickedCh =
        ctx.interaction?.options?.getChannel('channel') ||
        ctx.message?.mentions?.channels?.first() ||
        null;

      if (action === 'toggle') {
        const cur = ctx.suite.getConfig();
        const next = ctx.suite.updateConfig({ apply_enabled: !cur.apply_enabled });
        await ctx.reply({
          content: `✅ Staff applications are now **${next.apply_enabled ? 'OPEN' : 'CLOSED'}**.`,
          ephemeral: ctx.isInteraction,
        });
        return;
      }

      if (action === 'roles') {
        const rolesText = ctx.args.slice(1).join(' ').trim();
        if (!rolesText) {
          await ctx.reply('Example: `!apply roles Moderator, Helper, Event Host`');
          return;
        }
        ctx.suite.updateConfig({ apply_roles: rolesText });
        await ctx.reply(`✅ Open staff positions updated to: **${rolesText}**`);
        return;
      }

      if (action === 'setchannel') {
        const chId = pickedCh?.id || ctx.channelId;
        ctx.suite.updateConfig({ apply_channel_id: chId });
        await ctx.reply({
          content: `✅ Staff applications will now be reviewed in <#${chId}> with **Accept / Reject** buttons.`,
          ephemeral: ctx.isInteraction,
        });
        return;
      }

      // action === 'panel'
      if (pickedCh && pickedCh.id !== ctx.channelId && 'send' in pickedCh) {
        await pickedCh.send(ctx.suite.buildApplyPanel());
        await ctx.reply({
          content: `✅ Posted the Staff Application panel in <#${pickedCh.id}>.`,
          ephemeral: ctx.isInteraction,
        });
        return;
      }
      await ctx.reply(ctx.suite.buildApplyPanel());
      return;
    }

    const cfg = ctx.suite.getConfig();
    if (!cfg.apply_enabled) {
      await ctx.reply({
        content: '📋 Staff applications are currently **closed**. Check back later!',
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    if (ctx.isInteraction && ctx.interaction && !ctx.interaction.replied && !ctx.interaction.deferred) {
      await ctx.interaction.showModal(ctx.suite.buildApplyModal());
      return;
    }

    await ctx.reply(ctx.suite.buildApplyPanel());
  },
};
