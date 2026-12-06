export default {
  name: 'report',
  description: 'Privately report a rule-breaking member directly to server staff.',
  aliases: ['reportuser', 'repuser'],
  usage: '!report @member <reason> | !report setchannel #channel',
  category: 'community',
  slashOptions: [
    {
      name: 'user',
      description: 'Member to report',
      type: 'user',
      required: false,
    },
    {
      name: 'reason',
      description: 'What happened? (kept private between you and staff)',
      type: 'string',
      required: false,
    },
    {
      name: 'channel',
      description: 'Admin: set the staff report log channel',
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
    const pickedCh =
      ctx.interaction?.options?.getChannel('channel') ||
      (firstArg === 'setchannel' ? ctx.message?.mentions?.channels?.first() : null) ||
      null;

    if (pickedCh || firstArg === 'setchannel') {
      if (!ctx.isAdmin && !ctx.hasManageGuild) {
        await ctx.reply({ content: 'Only server admins can set the report channel.', ephemeral: ctx.isInteraction });
        return;
      }
      const chId = pickedCh?.id || ctx.channelId;
      ctx.suite.updateConfig({ report_channel_id: chId });
      await ctx.reply({
        content: `✅ Member reports will now be sent to <#${chId}> with **Warn / Mute / Dismiss** buttons.`,
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    const targetUser =
      ctx.interaction?.options?.getUser('user') ||
      ctx.message?.mentions?.users?.first() ||
      null;
    const reason = (
      ctx.interaction?.options?.getString('reason') ||
      ctx.args.filter((a) => !/^<@!?\d+>$/.test(a)).join(' ')
    ).trim();

    if (!targetUser || !reason) {
      await ctx.reply({
        content: 'Usage: **`/report user:@member reason:<details>`** *(your report is private and only visible to staff)*.',
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    // Delete prefix command message immediately to keep report silent
    if (ctx.message && ctx.message.deletable) {
      await ctx.message.delete().catch(() => {});
    }

    try {
      const res = await ctx.suite.submitReport({
        guildId: ctx.guildId,
        channelId: ctx.channelId,
        reporterId: ctx.authorId,
        reporterTag: ctx.authorTag || 'Member',
        targetId: targetUser.id,
        targetTag: targetUser.username || targetUser.tag || targetUser.id,
        reason,
      });

      const confirm = `🛡️ Your silent report **(${res.id})** against **${targetUser.username}** has been sent to server staff. Thank you for keeping the server safe!`;
      if (ctx.isInteraction) {
        await ctx.reply({ content: confirm, ephemeral: true });
      } else {
        const sent = await ctx.message?.channel?.send(`🛡️ <@${ctx.authorId}>, your report **(${res.id})** was submitted privately to staff.`).catch(() => null);
        if (sent) setTimeout(() => sent.delete().catch(() => {}), 5000);
      }
    } catch (err) {
      await ctx.reply({
        content: `⚠️ ${err instanceof Error ? err.message : 'Failed to submit report.'}`,
        ephemeral: ctx.isInteraction,
      });
    }
  },
};
