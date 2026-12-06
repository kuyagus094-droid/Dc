export default {
  name: 'vouch',
  description: 'Give +1 vouch/reputation to a trusted member or view the vouch leaderboard.',
  aliases: ['rep', 'reputation', 'vouches'],
  usage: '!vouch @member [comment] | !vouch check @member | !vouch top',
  category: 'community',
  slashOptions: [
    {
      name: 'action',
      description: 'Action to perform',
      type: 'string',
      required: false,
      choices: [
        { name: 'Give +1 Vouch', value: 'give' },
        { name: 'Check Member Vouches', value: 'check' },
        { name: 'Top Vouched Leaderboard', value: 'leaderboard' },
      ],
    },
    {
      name: 'user',
      description: 'Member to vouch for or check',
      type: 'user',
      required: false,
    },
    {
      name: 'comment',
      description: 'Short review or reason for vouching',
      type: 'string',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }

    const firstArg = (ctx.args[0] || '').toLowerCase();
    const rawAction =
      ctx.interaction?.options?.getString('action') ||
      (firstArg === 'top' || firstArg === 'lb' || firstArg === 'leaderboard'
        ? 'leaderboard'
        : firstArg === 'check' || firstArg === 'view' || firstArg === 'profile'
          ? 'check'
          : 'give');

    if (rawAction === 'leaderboard') {
      const top = ctx.suite.getVouchLeaderboard(ctx.guildId, 10);
      if (top.length === 0) {
        await ctx.reply('No vouches recorded yet! Use **`/vouch user:@member comment:...`** to give the first one.');
        return;
      }
      const lines = top.map((row, idx) => {
        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `**#${idx + 1}**`;
        return `${medal} <@${row.to_user_id}> — **${row.count}** vouch${row.count === 1 ? '' : 'es'}`;
      });
      await ctx.reply({
        embeds: [
          {
            color: 0xf59e0b,
            title: '⭐ Vouch / Reputation Leaderboard',
            description: lines.join('\n'),
            footer: { text: 'Use /vouch user:@member to vouch for helpful or trusted members' },
          },
        ],
      });
      return;
    }

    const target =
      ctx.interaction?.options?.getUser('user') ||
      ctx.message?.mentions?.users?.first() ||
      null;

    if (rawAction === 'check') {
      const checkId = target?.id || ctx.authorId;
      const checkName = target?.username || ctx.authorTag || 'Member';
      const data = ctx.suite.getUserVouches(ctx.guildId, checkId, 5);
      const recentLines = data.recent.length
        ? data.recent.map((v) => `• **${v.from_user_tag}:** "${v.comment}"`).join('\n')
        : 'No reviews yet.';
      await ctx.reply({
        embeds: [
          {
            color: 0xf59e0b,
            title: `⭐ ${checkName}'s Vouches`,
            description: `Total Reputation: **${data.total}** vouch${data.total === 1 ? '' : 'es'}`,
            fields: [{ name: 'Recent Reviews', value: recentLines.slice(0, 1000) }],
          },
        ],
      });
      return;
    }

    if (!target) {
      await ctx.reply('Please pick a member! Example: **`/vouch user:@member comment:Fast and legit!`**');
      return;
    }
    if (target.bot) {
      await ctx.reply('You cannot vouch for a bot.');
      return;
    }

    const comment = (
      ctx.interaction?.options?.getString('comment') ||
      ctx.args.filter((a) => !/^<@!?\d+>$/.test(a) && a.toLowerCase() !== 'give').join(' ')
    ).trim();

    const res = ctx.suite.giveVouch({
      guildId: ctx.guildId,
      fromUserId: ctx.authorId,
      fromUserTag: ctx.authorTag || 'Member',
      toUserId: target.id,
      toUserTag: target.username || target.id,
      comment,
    });

    if (!res.ok) {
      await ctx.reply({ content: `⚠️ ${res.message}`, ephemeral: ctx.isInteraction });
      return;
    }

    await ctx.reply({
      embeds: [
        {
          color: 0x10b981,
          title: '⭐ New Vouch Recorded!',
          description: res.message,
          fields: comment ? [{ name: 'Review', value: `"${comment.slice(0, 300)}"` }] : [],
          footer: { text: `Vouched by ${ctx.authorTag || 'Member'}` },
          timestamp: new Date().toISOString(),
        },
      ],
    });
  },
};
