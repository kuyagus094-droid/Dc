function canSendToChannel(ch, guild) {
  if (!ch || typeof ch.send !== 'function') return false;
  if (!ch.isTextBased?.()) return false;
  if (ch.type !== 0 && ch.type !== 5) return false; // GuildText (0) or GuildAnnouncement (5)
  const me = guild?.members?.me;
  if (me && typeof ch.permissionsFor === 'function') {
    const perms = ch.permissionsFor(me);
    if (perms && (!perms.has('ViewChannel') || !perms.has('SendMessages'))) {
      return false;
    }
  }
  return true;
}

async function resolveGuildAnnouncementChannel(guild) {
  if (guild.channels.cache.size === 0 && typeof guild.channels.fetch === 'function') {
    await guild.channels.fetch().catch(() => null);
  }

  const priorityNames = ['announcements', 'announcement', 'announce', 'updates', 'news', 'general', 'chat', 'lobby'];

  for (const name of priorityNames) {
    const byName = guild.channels.cache.find(
      (ch) => canSendToChannel(ch, guild) && ch.name?.toLowerCase() === name
    );
    if (byName) return byName;
  }

  for (const name of priorityNames) {
    const partial = guild.channels.cache.find(
      (ch) => canSendToChannel(ch, guild) && ch.name?.toLowerCase().includes(name)
    );
    if (partial) return partial;
  }

  if (guild.systemChannel && canSendToChannel(guild.systemChannel, guild)) {
    return guild.systemChannel;
  }

  const newsChannel = guild.channels.cache.find((ch) => ch.type === 5 && canSendToChannel(ch, guild));
  if (newsChannel) return newsChannel;

  return guild.channels.cache.find((ch) => canSendToChannel(ch, guild)) || null;
}

export default {
  name: 'announce',
  description: 'Post an announcement automatically to Sacred server channels (supports admin DM).',
  aliases: ['announcement', 'sayembed'],
  usage: 'announce Title | Message body',
  category: 'community',
  adminOnly: true,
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
      description: 'Optional target channel (auto-detected if omitted)',
      type: 'channel',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId && !ctx.isAdmin) {
      await ctx.reply('Only configured bot admins can send announcements via DM.');
      return;
    }

    if (ctx.guildId && !ctx.isAdmin && !ctx.hasManageMessages) {
      await ctx.reply({
        content: 'You need **Manage Messages** permission or Bot Admin access to post announcements.',
        ephemeral: true,
      });
      return;
    }

    let title = ctx.interaction?.options?.getString('title')?.trim() || '';
    let body = ctx.interaction?.options?.getString('message')?.trim() || '';
    const slashChannel = ctx.interaction?.options?.getChannel('channel') || null;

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
      const prefix = typeof ctx.botConfig?.prefix === 'string' ? ctx.botConfig.prefix : '';
      await ctx.reply(
        `Provide a headline and message. Example: \`${prefix}announce Event Tonight | Join voice chat at 8 PM!\``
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

    // Explicit slash channel option inside a server
    if (slashChannel && typeof slashChannel.send === 'function') {
      if (slashChannel.id === ctx.channelId) {
        await ctx.reply(embedPayload);
        return;
      }
      await slashChannel.send(embedPayload);
      await ctx.reply({
        content: `Announcement posted in <#${slashChannel.id}>.`,
        ephemeral: true,
      });
      return;
    }

    // Sent via DM (PM) -> automatically detect and post to Sacred's server channels
    if (!ctx.guildId) {
      await ctx.sendTyping();
      const guilds = Array.from(ctx.client?.guilds?.cache?.values() || []);
      if (guilds.length === 0) {
        await ctx.reply('Sacred is not connected to any Discord servers yet.');
        return;
      }

      const sent = [];
      const skipped = [];
      for (const guild of guilds) {
        const target = await resolveGuildAnnouncementChannel(guild);
        if (target) {
          try {
            await target.send(embedPayload);
            sent.push(`<#${target.id}> in **${guild.name}**`);
          } catch {
            skipped.push(guild.name);
          }
        } else {
          skipped.push(guild.name);
        }
      }

      if (sent.length === 0) {
        await ctx.reply(
          'Could not find any writable channel across Sacred\'s servers. Check that the bot has **View Channel** and **Send Messages** permissions.'
        );
        return;
      }

      const summary = [`Announcement sent to **${sent.length}** channel(s):`, ...sent.map((s) => `• ${s}`)];
      if (skipped.length > 0) {
        summary.push(`\nSkipped (no writable channel): ${skipped.join(', ')}`);
      }
      await ctx.reply(summary.join('\n'));
      return;
    }

    // Run inside a server channel -> post in current channel
    await ctx.reply(embedPayload);
  },
};
