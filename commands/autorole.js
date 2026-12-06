export default {
  name: 'autorole',
  description: 'Automatically assign a default role to new members (or bots) when they join.',
  aliases: ['joinrole'],
  usage: '!autorole [set @role | setbot @role | off | status]',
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
        { name: 'Set Member Auto-Role', value: 'set' },
        { name: 'Set Bot Auto-Role (Optional)', value: 'setbot' },
        { name: 'Clear Bot Auto-Role', value: 'clearbot' },
        { name: 'Toggle On / Off', value: 'toggle' },
      ],
    },
    {
      name: 'role',
      description: 'Discord role to assign automatically on join',
      type: 'role',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }
    if (!ctx.isAdmin && !ctx.hasManageGuild) {
      await ctx.reply({ content: 'Only server admins can configure Auto-Role.', ephemeral: ctx.isInteraction });
      return;
    }

    const action = (
      ctx.interaction?.options?.getString('action') ||
      ctx.args[0] ||
      'status'
    ).toLowerCase();

    if (action === 'toggle' || action === 'off' || action === 'on') {
      const cur = ctx.tools.getConfig();
      const nextVal = action === 'on' ? true : action === 'off' ? false : !cur.autorole_enabled;
      const next = ctx.tools.updateConfig({ autorole_enabled: nextVal });
      await ctx.reply({
        content: `✅ Auto-Role on Join is now **${next.autorole_enabled ? 'ENABLED' : 'DISABLED'}**.`,
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    if (action === 'clearbot') {
      ctx.tools.updateConfig({ autorole_bot_role_id: '', autorole_bot_role_name: '' });
      await ctx.reply({ content: '✅ Cleared the bot auto-role.', ephemeral: ctx.isInteraction });
      return;
    }

    if (action === 'set' || action === 'setbot') {
      const slashRole = ctx.interaction?.options?.getRole('role');
      const mentionRole = ctx.message?.mentions?.roles?.first();
      const rawName = ctx.args.slice(1).join(' ').trim();
      const roleId = slashRole?.id || mentionRole?.id || rawName;
      const roleName = slashRole?.name || mentionRole?.name || '';

      if (!roleId) {
        await ctx.reply({
          content: 'Please choose a role! Example: **`/autorole action:set role:@Member`**',
          ephemeral: ctx.isInteraction,
        });
        return;
      }

      if (action === 'setbot') {
        const updated = ctx.tools.updateConfig({
          autorole_enabled: true,
          autorole_bot_role_id: roleId,
          autorole_bot_role_name: roleName,
        });
        await ctx.reply({
          content: `🤖 New bots joining the server will now receive **@${updated.autorole_bot_role_name || updated.autorole_bot_role_id}**.`,
          ephemeral: ctx.isInteraction,
        });
        return;
      }

      const updated = ctx.tools.updateConfig({
        autorole_enabled: true,
        autorole_role_id: roleId,
        autorole_role_name: roleName,
      });
      await ctx.reply({
        content: `✅ Auto-Role enabled! New members will automatically receive **@${updated.autorole_role_name || updated.autorole_role_id}**. *(Make sure the bot's role is above it in Server Settings → Roles.)*`,
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    const cfg = ctx.tools.getConfig();
    await ctx.reply({
      content: `🏷️ **Auto-Role on Join:** ${cfg.autorole_enabled ? 'ON' : 'OFF'}\n**Member Role:** ${cfg.autorole_role_id ? `<@&${cfg.autorole_role_id}>` : 'Not set'}\n**Bot Role:** ${cfg.autorole_bot_role_id ? `<@&${cfg.autorole_bot_role_id}>` : 'None'}`,
      ephemeral: ctx.isInteraction,
      allowedMentions: { parse: [] },
    });
  },
};
