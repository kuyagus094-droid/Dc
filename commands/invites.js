export default {
  name: 'invites',
  description: 'Check invite count for yourself or a member, or view the server invite leaderboard.',
  aliases: ['inv', 'inviteleaderboard', 'invtop'],
  usage: '!invites [@member | top | setlog #channel]',
  category: 'community',
  slashOptions: [
    {
      name: 'action',
      description: 'View invites, leaderboard, or set join log channel',
      type: 'string',
      required: false,
      choices: [
        { name: 'Check Invite Count', value: 'check' },
        { name: 'Top Inviters Leaderboard', value: 'leaderboard' },
        { name: 'Set Join Log Channel (Admin)', value: 'setlog' },
        { name: 'Disable Join Log Messages (Admin)', value: 'clearlog' },
      ],
    },
    {
      name: 'user',
      description: 'Member to inspect (defaults to you)',
      type: 'user',
      required: false,
    },
    {
      name: 'channel',
      description: 'Admin: channel for invite join logs',
      type: 'channel',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }

    const firstArg = (ctx.args[0] || '').toLowerCase();
    const action =
      ctx.interaction?.options?.getString('action') ||
      (firstArg === 'top' || firstArg === 'lb' || firstArg === 'leaderboard'
        ? 'leaderboard'
        : firstArg === 'setlog'
          ? 'setlog'
          : firstArg === 'clearlog'
            ? 'clearlog'
            : 'check');

    if (action === 'setlog' || action === 'clearlog') {
      if (!ctx.isAdmin && !ctx.hasManageGuild) {
        await ctx.reply({ content: 'Only server admins can configure invite logs.', ephemeral: ctx.isInteraction });
        return;
      }
      if (action === 'clearlog') {
        ctx.tools.updateConfig({ invites_log_channel_id: '' });
        await ctx.reply({ content: '✅ Invite join log messages disabled (counts still track silently).', ephemeral: ctx.isInteraction });
        return;
      }
      const picked =
        ctx.interaction?.options?.getChannel('channel') ||
        ctx.message?.mentions?.channels?.first() ||
        null;
      const chId = picked?.id || ctx.channelId;
      ctx.tools.updateConfig({ invites_enabled: true, invites_log_channel_id: chId });
      await ctx.reply({
        content: `🎟️ Invite join attribution logs will now post in <#${chId}>.`,
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    if (action === 'leaderboard') {
      const top = ctx.tools.getInviteLeaderboard(ctx.guildId, 10);
      if (top.length === 0) {
        await ctx.reply('🎟️ No invites tracked yet! Share your server invite link to climb the leaderboard.');
        return;
      }
      const lines = top.map((row, i) => {
        const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `**#${i + 1}**`;
        return `${medal} <@${row.inviter_id}> — **${row.net}** active *(${row.joins} joined · ${row.leaves} left)*`;
      });
      await ctx.reply({
        embeds: [
          {
            color: 0x10b981,
            title: '🎟️ Invite Tracker Leaderboard',
            description: lines.join('\n'),
            footer: { text: 'Tracks new members who join using your Discord invite links' },
          },
        ],
      });
      return;
    }

    const target =
      ctx.interaction?.options?.getUser('user') ||
      ctx.message?.mentions?.users?.first() ||
      null;
    const uid = target?.id || ctx.authorId;
    const name = target?.username || ctx.authorTag || 'Member';
    const stat = ctx.tools.getUserInvites(ctx.guildId, uid);

    await ctx.reply({
      embeds: [
        {
          color: 0x10b981,
          title: `🎟️ ${name}'s Invites`,
          fields: [
            { name: 'Active Invites', value: `**${stat.net}**`, inline: true },
            { name: 'Total Joined', value: `**${stat.joins}**`, inline: true },
            { name: 'Left', value: `**${stat.leaves}**`, inline: true },
          ],
          footer: { text: 'Run /invites action:leaderboard to see top inviters' },
        },
      ],
    });
  },
};
