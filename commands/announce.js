export default {
  name: 'announce',
  description: 'Post a bold, formatted announcement card to the current or selected channel.',
  aliases: ['announcement', 'sayembed'],
  usage: '!announce Title | Message body',
  category: 'community',
  slashOptions: [
    {
      name: 'title',
      description: 'Announcement headline',
      type: 'string',
      required: true,
    },
    {
      name: 'message',
      description: 'Announcement body text',
      type: 'string',
      required: true,
    },
    {
      name: 'channel',
      description: 'Target channel (defaults to current channel)',
      type: 'channel',
      required: false,
    },
  ],
  async execute(ctx) {
    if (ctx.guildId && !ctx.hasManageMessages) {
      await ctx.reply({
        content: 'You need the **Manage Messages** permission to post announcements.',
        ephemeral: true,
      });
      return;
    }

    let title = ctx.interaction?.options?.getString('title')?.trim() || '';
    let body = ctx.interaction?.options?.getString('message')?.trim() || '';
    const targetChannel = ctx.interaction?.options?.getChannel('channel') || null;

    if (!ctx.isInteraction) {
      const raw = ctx.args.join(' ').trim();
      if (raw.includes('|')) {
        const idx = raw.indexOf('|');
        title = raw.slice(0, idx).trim();
        body = raw.slice(idx + 1).trim();
      } else {
        title = 'SERVER ANNOUNCEMENT';
        body = raw;
      }
    }

    if (!body) {
      await ctx.reply(
        `Provide a headline and message. Example: \`${ctx.botConfig.prefix}announce Event Tonight | Join voice chat at 8 PM!\``
      );
      return;
    }

    const embedPayload = {
      content: `# **${(title || 'ANNOUNCEMENT').toUpperCase()}**`,
      embeds: [
        {
          color: 0x0084ff,
          description: body.slice(0, 3900),
          footer: {
            text: `Announced by ${ctx.authorTag}`,
            icon_url: ctx.author?.displayAvatarURL?.({ size: 64 }) || undefined,
          },
          timestamp: new Date().toISOString(),
        },
      ],
    };

    if (targetChannel && targetChannel.id !== ctx.channelId && typeof targetChannel.send === 'function') {
      await targetChannel.send(embedPayload);
      await ctx.reply({
        content: `Announcement posted in <#${targetChannel.id}>.`,
        ephemeral: true,
      });
      return;
    }

    await ctx.reply(embedPayload);
  },
};
