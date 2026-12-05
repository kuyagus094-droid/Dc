const MEDALS = ['🥇', '🥈', '🥉'];

export default {
  name: 'leaderboard',
  description: 'View the top active members in this server ranked by XP and level.',
  aliases: ['lb', 'top', 'ranks'],
  usage: '!leaderboard',
  category: 'community',
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }

    const rows = ctx.community.getLeaderboard(ctx.guildId, 10);
    if (!rows || rows.length === 0) {
      await ctx.reply('No XP records yet. Start chatting to claim the #1 spot!');
      return;
    }

    const lines = rows.map((row, idx) => {
      const badge = MEDALS[idx] || `**#${idx + 1}**`;
      return `${badge} <@${row.user_id}> — **Level ${row.level}** · \`${row.xp.toLocaleString()} XP\` (${row.messages_count.toLocaleString()} msgs)`;
    });

    await ctx.reply({
      embeds: [
        {
          color: 0x5865f2,
          title: `🏆 ${ctx.guild?.name || 'Server'} · XP Leaderboard`,
          description: lines.join('\n'),
          footer: { text: 'Chat actively to earn XP and unlock level role rewards' },
          timestamp: new Date().toISOString(),
        },
      ],
    });
  },
};
