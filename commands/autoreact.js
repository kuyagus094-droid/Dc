export default {
  name: 'autoreact',
  description: 'Automatically add emoji reactions to every new message in a channel.',
  aliases: ['reactchannel', 'ar'],
  usage: '!autoreact set #channel ❤️ 🔥 | !autoreact remove #channel | !autoreact list',
  category: 'utility',
  adminOnly: true,
  slashOptions: [
    {
      name: 'action',
      description: 'Action to perform',
      type: 'string',
      required: false,
      choices: [
        { name: 'Set Channel Emojis', value: 'set' },
        { name: 'Remove Channel Auto-React', value: 'remove' },
        { name: 'List Active Channels', value: 'list' },
      ],
    },
    {
      name: 'channel',
      description: 'Target channel (defaults to current channel)',
      type: 'channel',
      required: false,
    },
    {
      name: 'emojis',
      description: 'Emojis separated by spaces (up to 6, e.g. ❤️ 🔥 👍)',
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
      await ctx.reply({ content: 'Only server admins can configure Auto-React channels.', ephemeral: ctx.isInteraction });
      return;
    }

    const firstArg = (ctx.args[0] || '').toLowerCase();
    const action = (
      ctx.interaction?.options?.getString('action') ||
      (['set', 'remove', 'off', 'delete', 'list'].includes(firstArg) ? firstArg : 'list')
    ).toLowerCase();

    if (action === 'list') {
      const rules = ctx.tools.getConfig().autoreact_rules;
      if (rules.length === 0) {
        await ctx.reply({
          content: 'No Auto-React channels configured yet. Example: **`/autoreact action:set channel:#memes emojis:😂 🔥`**',
          ephemeral: ctx.isInteraction,
        });
        return;
      }
      const lines = rules.map((r) => `• <#${r.channel_id}> → ${r.emojis.join(' ')}`);
      await ctx.reply({
        content: `✨ **Auto-React Channels (${rules.length}):**\n${lines.join('\n')}`,
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    const picked =
      ctx.interaction?.options?.getChannel('channel') ||
      ctx.message?.mentions?.channels?.first() ||
      null;
    const chId = picked?.id || ctx.channelId;

    if (action === 'remove' || action === 'off' || action === 'delete') {
      ctx.tools.removeAutoReact(chId);
      await ctx.reply({
        content: `✅ Removed Auto-React from <#${chId}>.`,
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    const rawEmojis = (
      ctx.interaction?.options?.getString('emojis') ||
      ctx.args.filter((a) => !['set'].includes(a.toLowerCase()) && !/^<#\d+>$/.test(a)).join(' ')
    ).trim();
    const emojis = ctx.tools.parseEmojis(rawEmojis);
    if (emojis.length === 0) {
      await ctx.reply({
        content: 'Please provide 1–6 emojis separated by spaces! Example: **`/autoreact action:set emojis:❤️ 🔥 👍`**',
        ephemeral: ctx.isInteraction,
      });
      return;
    }

    ctx.tools.setAutoReact(chId, emojis);
    await ctx.reply({
      content: `✨ **Auto-React enabled** in <#${chId}> with: ${emojis.join(' ')}`,
      ephemeral: ctx.isInteraction,
    });
  },
};
