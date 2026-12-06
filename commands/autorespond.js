export default {
  name: 'autorespond',
  description: 'Add, list, or remove automatic FAQ/keyword replies in Discord.',
  aliases: ['faq', 'trigger', 'ar'],
  usage: '!autorespond add <keyword> | <reply>  •  !autorespond list  •  !autorespond remove <keyword>',
  category: 'utility',
  slashOptions: [
    {
      name: 'action',
      description: 'What to do with auto-responders',
      type: 'string',
      required: true,
      choices: [
        { name: 'List Triggers', value: 'list' },
        { name: 'Add Trigger (Admin)', value: 'add' },
        { name: 'Remove Trigger (Admin)', value: 'remove' },
      ],
    },
    {
      name: 'trigger',
      description: 'Keyword or phrase that triggers the reply (e.g. ip, price, rules)',
      type: 'string',
      required: false,
    },
    {
      name: 'response',
      description: 'Auto-reply message (supports {user} and {server})',
      type: 'string',
      required: false,
    },
    {
      name: 'match',
      description: 'How to match the keyword',
      type: 'string',
      required: false,
      choices: [
        { name: 'Contains (default)', value: 'contains' },
        { name: 'Exact match', value: 'exact' },
        { name: 'Starts with', value: 'startswith' },
      ],
    },
    {
      name: 'embed',
      description: 'Send reply as a styled embed (default true)',
      type: 'boolean',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }

    const action = (
      ctx.interaction?.options?.getString('action') ||
      ctx.args[0] ||
      'list'
    )
      .toLowerCase()
      .trim();

    if (action === 'list') {
      const items = ctx.extras.listAutoResponders();
      if (items.length === 0) {
        await ctx.reply('No auto-responder triggers configured yet. Admins can add one with `/autorespond action:add`.');
        return;
      }
      const lines = items.slice(0, 20).map(
        (r) =>
          `• **\`${r.trigger_text}\`** *(${r.match_type}${r.enabled ? '' : ', paused'})* → ${r.response_text.slice(0, 70)}${r.response_text.length > 70 ? '...' : ''} *(${r.hit_count} hits)*`
      );
      await ctx.reply({
        embeds: [
          {
            color: 0x5865f2,
            title: `⚡ Auto-Responder Triggers (${items.length})`,
            description: lines.join('\n'),
          },
        ],
      });
      return;
    }

    if (!ctx.isAdmin && !ctx.hasManageGuild) {
      await ctx.reply('Only server admins can add or remove auto-responder triggers.');
      return;
    }

    if (action === 'add') {
      let trigger = ctx.interaction?.options?.getString('trigger') || '';
      let response = ctx.interaction?.options?.getString('response') || '';
      const match = ctx.interaction?.options?.getString('match') || 'contains';
      const useEmbed = ctx.interaction?.options?.getBoolean('embed');

      if (!trigger && !response && ctx.args.length > 1) {
        const joined = ctx.args.slice(1).join(' ');
        const pipeIdx = joined.indexOf('|');
        if (pipeIdx > 0) {
          trigger = joined.slice(0, pipeIdx).trim();
          response = joined.slice(pipeIdx + 1).trim();
        }
      }

      if (!trigger || !response) {
        await ctx.reply(
          'Usage: `/autorespond action:add trigger:ip response:Server IP is play.sacred.gg` or `!autorespond add ip | Server IP is play.sacred.gg`'
        );
        return;
      }

      try {
        ctx.extras.addAutoResponder({
          guild_id: ctx.guildId,
          trigger_text: trigger,
          response_text: response,
          match_type: match,
          use_embed: useEmbed === null || useEmbed === undefined ? true : useEmbed,
        });
        await ctx.reply(`✅ Added auto-responder trigger **\`${trigger.toLowerCase()}\`** (${match}).`);
      } catch (err) {
        await ctx.reply(`❌ ${err instanceof Error ? err.message : 'Failed to add trigger.'}`);
      }
      return;
    }

    if (action === 'remove' || action === 'delete') {
      const trigger = (
        ctx.interaction?.options?.getString('trigger') ||
        ctx.args.slice(1).join(' ')
      ).trim();
      if (!trigger) {
        await ctx.reply('Please specify the trigger keyword to remove.');
        return;
      }
      const ok = ctx.extras.removeAutoResponderByTrigger(trigger);
      await ctx.reply(
        ok
          ? `🗑️ Removed auto-responder trigger **\`${trigger.toLowerCase()}\`**.`
          : `Could not find a trigger named **\`${trigger}\`**.`
      );
      return;
    }

    await ctx.reply('Use `list`, `add`, or `remove`. Example: `/autorespond action:list`');
  },
};
