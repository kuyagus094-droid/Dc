export default {
  name: 'embed',
  description: 'Open an interactive popup builder to post a custom colored embed card.',
  aliases: ['embedbuilder', 'card'],
  usage: '!embed [#channel] Title | Description',
  category: 'utility',
  adminOnly: true,
  slashOptions: [
    {
      name: 'channel',
      description: 'Channel to post the embed (defaults to current channel)',
      type: 'channel',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }
    if (!ctx.isAdmin && !ctx.hasManageGuild) {
      await ctx.reply({ content: 'Only server admins can send custom embeds.', ephemeral: ctx.isInteraction });
      return;
    }

    const picked =
      ctx.interaction?.options?.getChannel('channel') ||
      ctx.message?.mentions?.channels?.first() ||
      null;
    const targetId = picked?.id || ctx.channelId;

    if (ctx.isInteraction && ctx.interaction && !ctx.interaction.replied && !ctx.interaction.deferred) {
      await ctx.interaction.showModal(ctx.tools.buildEmbedModal(targetId));
      return;
    }

    // Prefix fallback: !embed [#channel] Title | Description
    const body = ctx.args.filter((a) => !/^<#\d+>$/.test(a)).join(' ').trim();
    const [rawTitle, ...rest] = body.split('|');
    const title = (rawTitle || '').trim();
    const description = rest.join('|').trim();
    if (!title || !description) {
      await ctx.reply(
        'Tip: Use **`/embed`** to open the interactive popup form, or run:\n`!embed #channel Title | Your message here`'
      );
      return;
    }

    try {
      const res = await ctx.tools.sendEmbed({ channelId: targetId, title, description });
      await ctx.reply(`✅ Custom embed posted to **#${res.channelName}**!`);
    } catch (err) {
      await ctx.reply(`⚠️ ${err instanceof Error ? err.message : 'Failed to send embed.'}`);
    }
  },
};
