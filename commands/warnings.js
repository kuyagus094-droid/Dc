export default {
  name: 'warnings',
  description: 'Check or clear profanity warnings and mute tier for a server member.',
  aliases: ['warns', 'warncheck', 'strikes'],
  usage: '!warnings [@user] | !warnings clear @user',
  category: 'community',
  slashOptions: [
    {
      name: 'user',
      description: 'Member to inspect or clear warnings for (defaults to yourself)',
      type: 'user',
      required: false,
    },
    {
      name: 'clear',
      description: 'Admin: clear all warnings and remove active timeout for this member',
      type: 'boolean',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId || !ctx.guild) {
      await ctx.reply('Warnings are tracked per Discord server. Run this inside a server channel.');
      return;
    }

    const rules = ctx.moderation.getRules();
    const slashUser = ctx.interaction?.options?.getUser('user') || null;
    const slashClear = ctx.interaction?.options?.getBoolean('clear') || false;

    const firstArg = ctx.args[0]?.toLowerCase() || '';
    const isPrefixClear = !ctx.isInteraction && (firstArg === 'clear' || firstArg === 'reset');
    const shouldClear = Boolean(slashClear || isPrefixClear);

    const mentionedUser = ctx.message?.mentions?.users?.first() || null;
    const targetUser = slashUser || mentionedUser || ctx.author;

    if (shouldClear) {
      if (!ctx.hasManageMessages && !ctx.hasManageGuild && !ctx.isAdmin) {
        await ctx.reply({
          content: 'You need **Manage Messages** / **Manage Server** permission (or Bot Admin access) to clear warnings.',
          ephemeral: true,
        });
        return;
      }

      const cleared = ctx.moderation.resetUserStrike(ctx.guildId, targetUser.id);
      const member = await ctx.guild.members.fetch(targetUser.id).catch(() => null);
      if (member && member.isCommunicationDisabled()) {
        await member.timeout(null, `Warnings cleared by ${ctx.authorTag}`).catch(() => {});
      }

      await ctx.reply(
        cleared
          ? `Cleared all profanity warnings and reset mute escalation for <@${targetUser.id}>.`
          : `<@${targetUser.id}> had no recorded warnings.`
      );
      return;
    }

    const strike = ctx.moderation.getUserStrike(ctx.guildId, targetUser.id);
    const warnings = strike?.warnings || 0;
    const muteCount = strike?.mute_count || 0;
    const nextPenalty =
      muteCount >= 1
        ? `${rules.repeat_mute_minutes} minutes mute on next violation`
        : warnings + 1 >= rules.max_warnings
          ? `${rules.first_mute_minutes} minutes mute on next violation`
          : `Warning ${warnings + 1}/${rules.max_warnings} on next violation`;

    await ctx.reply({
      embeds: [
        {
          color: muteCount >= 1 ? 0xdc2626 : warnings > 0 ? 0xd97706 : 0x16a34a,
          title: `Moderation Record · ${targetUser.tag || targetUser.username}`,
          thumbnail: { url: targetUser.displayAvatarURL({ size: 128 }) },
          fields: [
            {
              name: 'Warnings',
              value: `**${warnings} / ${rules.max_warnings}**`,
              inline: true,
            },
            {
              name: 'Mutes Triggered',
              value: `**${muteCount}**`,
              inline: true,
            },
            {
              name: 'Next Step',
              value: nextPenalty,
              inline: false,
            },
          ],
          footer: {
            text: strike?.last_reason ? `Last note: ${strike.last_reason}` : 'Clean record — keep following server rules!',
          },
          timestamp: new Date().toISOString(),
        },
      ],
    });
  },
};
