export default {
  name: 'rank',
  description: 'Check your current XP, level, progress bar, and server rank.',
  aliases: ['level', 'xp'],
  usage: '!rank [@user]',
  category: 'community',
  slashOptions: [
    {
      name: 'user',
      description: 'Member to inspect (defaults to yourself)',
      type: 'user',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }

    const targetUser =
      ctx.interaction?.options?.getUser('user') ||
      ctx.message?.mentions?.users?.first() ||
      ctx.author;

    const stats = ctx.community.getUserRank(ctx.guildId, targetUser.id);
    if (!stats) {
      await ctx.reply(
        targetUser.id === ctx.authorId
          ? 'You have not earned any XP yet. Start chatting to level up!'
          : `**${targetUser.username}** has not earned any XP yet.`
      );
      return;
    }

    const progressXp = Math.max(0, stats.xp - stats.current_level_xp);
    const neededXp = Math.max(1, stats.next_level_xp - stats.current_level_xp);
    const pct = Math.min(100, Math.round((progressXp / neededXp) * 100));

    await ctx.reply({
      embeds: [
        {
          color: 0x5865f2,
          author: {
            name: `${targetUser.username} · Rank Card`,
            icon_url: targetUser.displayAvatarURL({ size: 128 }),
          },
          thumbnail: { url: targetUser.displayAvatarURL({ size: 256 }) },
          fields: [
            { name: 'Rank', value: `#${stats.rank}`, inline: true },
            { name: 'Level', value: `${stats.level}`, inline: true },
            { name: 'Messages', value: stats.messages_count.toLocaleString(), inline: true },
            {
              name: `Progress to Level ${stats.level + 1} (${pct}%)`,
              value: `\`${stats.progressBar}\` **${progressXp.toLocaleString()} / ${neededXp.toLocaleString()} XP**`,
              inline: false,
            },
          ],
          footer: { text: `Total XP: ${stats.xp.toLocaleString()} · ${ctx.guild?.name || 'Server'}` },
        },
      ],
    });
  },
};
