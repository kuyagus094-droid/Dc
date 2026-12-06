export default {
  name: 'voicetime',
  description: 'Check how long you or another member has spent in voice channels (+ leaderboard).',
  aliases: ['vc', 'vctime', 'vctop'],
  usage: '!voicetime [@member | top]',
  category: 'community',
  slashOptions: [
    {
      name: 'action',
      description: 'View stats or server leaderboard',
      type: 'string',
      required: false,
      choices: [
        { name: 'Check Voice Time', value: 'check' },
        { name: 'Top Voice Leaderboard', value: 'leaderboard' },
      ],
    },
    {
      name: 'user',
      description: 'Member to inspect (defaults to you)',
      type: 'user',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }

    const firstArg = (ctx.args[0] || '').toLowerCase();
    const isTop =
      ctx.interaction?.options?.getString('action') === 'leaderboard' ||
      firstArg === 'top' ||
      firstArg === 'lb' ||
      firstArg === 'leaderboard';

    if (isTop) {
      const top = ctx.suite.getVoiceTimeLeaderboard(ctx.guildId, 10);
      if (top.length === 0) {
        await ctx.reply('🎙️ No voice activity recorded yet! Join a voice channel to start tracking.');
        return;
      }
      const lines = top.map((row, idx) => {
        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `**#${idx + 1}**`;
        const liveBadge = row.active_seconds > 0 ? ' *(live 🔴)*' : '';
        return `${medal} <@${row.user_id}> — **${ctx.suite.formatDuration(row.total_seconds)}** · ${row.sessions} session(s)${liveBadge}`;
      });
      await ctx.reply({
        embeds: [
          {
            color: 0x5865f2,
            title: '🎙️ Voice Time Leaderboard',
            description: lines.join('\n'),
            footer: { text: 'AFK channel time is automatically excluded' },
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
    const stat = ctx.suite.getUserVoiceTime(ctx.guildId, uid);

    await ctx.reply({
      embeds: [
        {
          color: 0x5865f2,
          title: `🎙️ ${name}'s Voice Time`,
          fields: [
            { name: 'Total Time', value: `**${ctx.suite.formatDuration(stat.total_seconds)}**`, inline: true },
            { name: 'Sessions', value: `**${stat.sessions}**`, inline: true },
            ...(stat.active_seconds > 0
              ? [{ name: 'Current Call 🔴', value: ctx.suite.formatDuration(stat.active_seconds), inline: true }]
              : []),
          ],
          footer: { text: 'Run /voicetime action:leaderboard to see top VC members' },
        },
      ],
    });
  },
};
