export default {
  name: 'giveaway',
  description: 'Start an interactive giveaway with a Join button and automatic winner picker.',
  aliases: ['gw', 'drop'],
  usage: '!giveaway <minutes> <winners> <prize>',
  category: 'community',
  adminOnly: true,
  slashOptions: [
    {
      name: 'prize',
      description: 'What the winner(s) will receive',
      type: 'string',
      required: true,
    },
    {
      name: 'minutes',
      description: 'Duration in minutes (e.g. 60 for 1 hour)',
      type: 'integer',
      required: true,
    },
    {
      name: 'winners',
      description: 'Number of winners (default 1)',
      type: 'integer',
      required: false,
    },
    {
      name: 'description',
      description: 'Optional extra details or requirements',
      type: 'string',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }
    if (!ctx.isAdmin && !ctx.hasManageGuild) {
      await ctx.reply('You need Server Manager or Bot Admin permission to start a giveaway.');
      return;
    }

    let prize = ctx.interaction?.options?.getString('prize')?.trim() || '';
    let minutes = ctx.interaction?.options?.getInteger('minutes') || 0;
    let winners = ctx.interaction?.options?.getInteger('winners') || 1;
    const description = ctx.interaction?.options?.getString('description')?.trim() || '';

    if (!ctx.isInteraction) {
      minutes = Number(ctx.args[0]) || 0;
      const maybeWinners = Number(ctx.args[1]);
      if (Number.isInteger(maybeWinners) && maybeWinners >= 1 && maybeWinners <= 20 && ctx.args.length >= 3) {
        winners = maybeWinners;
        prize = ctx.args.slice(2).join(' ').trim();
      } else {
        winners = 1;
        prize = ctx.args.slice(1).join(' ').trim();
      }
    }

    if (!prize || minutes < 1) {
      await ctx.reply(
        `Usage: \`/giveaway prize:"Discord Nitro" minutes:60 winners:1\` or \`${ctx.botConfig.prefix}giveaway 60 1 Discord Nitro\``
      );
      return;
    }

    const gw = await ctx.community.createGiveaway({
      channel_id: ctx.channelId,
      prize,
      description,
      duration_minutes: minutes,
      winner_count: winners,
      host_tag: ctx.authorTag,
    });

    if (ctx.isInteraction) {
      await ctx.interaction.reply({
        content: `Giveaway **${gw.prize}** launched in <#${ctx.channelId}>!`,
        ephemeral: true,
      });
    }
  },
};
