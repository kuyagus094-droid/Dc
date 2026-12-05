export default {
  name: 'welcome',
  description: 'Welcome new members with a rich greeting card or configure auto-welcome.',
  aliases: ['greet', 'wlc'],
  usage: '!welcome [@user] | setup #channel [message]',
  category: 'community',
  slashOptions: [
    {
      name: 'user',
      description: 'Member to welcome right now',
      type: 'user',
      required: false,
    },
    {
      name: 'channel',
      description: 'Admin: set the auto-welcome channel for joining members',
      type: 'channel',
      required: false,
    },
    {
      name: 'message',
      description: 'Custom welcome message ({user}, {server}, {memberCount})',
      type: 'string',
      required: false,
    },
    {
      name: 'auto_enabled',
      description: 'Admin: enable or disable automatic join welcomes',
      type: 'boolean',
      required: false,
    },
    {
      name: 'video_url',
      description: 'Admin: welcome video URL (Google Drive or MP4), or "off" to disable',
      type: 'string',
      required: false,
    },
  ],
  async execute(ctx) {
    const slashUser = ctx.interaction?.options?.getUser('user') || null;
    const slashChannel = ctx.interaction?.options?.getChannel('channel') || null;
    const slashMessage = ctx.interaction?.options?.getString('message') || '';
    const slashAutoEnabled = ctx.interaction?.options?.getBoolean('auto_enabled');
    const slashVideoUrl = ctx.interaction?.options?.getString('video_url');

    // Prefix setup shortcut: !welcome setup #channel optional message | !welcome on | !welcome off | !welcome video <url|off>
    const firstArg = ctx.args[0]?.toLowerCase() || '';
    const isPrefixToggle = !ctx.isInteraction && (firstArg === 'on' || firstArg === 'off');
    const isPrefixSetup = !ctx.isInteraction && firstArg === 'setup';
    const isPrefixVideo = !ctx.isInteraction && firstArg === 'video' && ctx.args.length >= 2;
    const isConfiguring =
      Boolean(slashChannel) ||
      typeof slashAutoEnabled === 'boolean' ||
      typeof slashVideoUrl === 'string' ||
      isPrefixToggle ||
      isPrefixSetup ||
      isPrefixVideo;

    if (isConfiguring) {
      if (ctx.guildId && !ctx.hasManageGuild && !ctx.isAdmin) {
        await ctx.reply({
          content: 'You need **Manage Server** permission (or Bot Admin access) to change auto-welcome settings.',
          ephemeral: true,
        });
        return;
      }

      let nextChannelId = slashChannel?.id;
      let nextMessage = slashMessage.trim() || undefined;
      let nextEnabled = typeof slashAutoEnabled === 'boolean' ? slashAutoEnabled : undefined;
      let nextVideoUrl =
        typeof slashVideoUrl === 'string'
          ? slashVideoUrl.trim().toLowerCase() === 'off'
            ? ''
            : slashVideoUrl.trim()
          : undefined;

      if (isPrefixToggle) {
        nextEnabled = firstArg === 'on';
      } else if (isPrefixVideo) {
        const rawVid = ctx.args.slice(1).join(' ').trim();
        nextVideoUrl = rawVid.toLowerCase() === 'off' || rawVid.toLowerCase() === 'none' ? '' : rawVid;
      } else if (isPrefixSetup) {
        nextEnabled = true;
        const mentionedChannel = ctx.message?.mentions?.channels?.first();
        if (mentionedChannel) {
          nextChannelId = mentionedChannel.id;
          const rest = ctx.args.slice(2).join(' ').trim();
          if (rest) nextMessage = rest;
        } else {
          const maybeId = (ctx.args[1] || '').replace(/[^\d]/g, '');
          if (maybeId.length >= 15) {
            nextChannelId = maybeId;
            const rest = ctx.args.slice(2).join(' ').trim();
            if (rest) nextMessage = rest;
          } else {
            nextChannelId = ctx.channelId;
            const rest = ctx.args.slice(1).join(' ').trim();
            if (rest) nextMessage = rest;
          }
        }
      } else if (slashChannel && nextEnabled === undefined) {
        nextEnabled = true;
      }

      const updated = ctx.updateWelcomeConfig({
        welcome_enabled: nextEnabled,
        welcome_channel_id: nextChannelId,
        welcome_message: nextMessage,
        welcome_video_url: nextVideoUrl,
      });

      const channelLabel = updated.welcome_channel_id ? `<#${updated.welcome_channel_id}>` : 'Auto-detect (#welcome / #general)';
      const videoLabel = updated.welcome_video_url ? 'Configured (attaches MP4 video)' : 'Disabled (card only)';
      const intentWarning =
        updated.welcome_enabled && !updated.server_members_intent
          ? '\n\n> **Important:** Turn on **Server Members Intent** in **Bot Settings** (and in the Discord Developer Portal) so the bot automatically receives member join events.'
          : '';

      await ctx.reply({
        content: `# **WELCOME SETTINGS UPDATED**`,
        embeds: [
          {
            color: 0x0084ff,
            fields: [
              {
                name: 'Auto-Welcome',
                value: updated.welcome_enabled ? '**Enabled**' : '**Disabled**',
                inline: true,
              },
              {
                name: 'Channel',
                value: channelLabel,
                inline: true,
              },
              {
                name: 'Welcome Video',
                value: videoLabel,
                inline: true,
              },
              {
                name: 'Template',
                value: updated.welcome_message,
              },
            ],
            description: `Available tags: \`{user}\`, \`{username}\`, \`{server}\`, \`{memberCount}\`${intentWarning}`,
          },
        ],
      });
      return;
    }

    // Manual greeting / preview card with video attachment (works without Server Members Intent!)
    await ctx.sendTyping();

    const mentionedUser = ctx.message?.mentions?.users?.first() || null;
    const targetUser = slashUser || mentionedUser || ctx.author;
    const customMsg =
      slashMessage.trim() ||
      (!ctx.isInteraction && !mentionedUser && ctx.args.length > 0 ? ctx.args.join(' ').trim() : undefined);

    if (ctx.buildWelcomeSequencePayloads) {
      const { cardPayload, videoPayload } = await ctx.buildWelcomeSequencePayloads(targetUser, ctx.guild, customMsg);
      await ctx.reply(cardPayload);
      if (videoPayload) {
        await ctx.followUp(videoPayload);
      }
      return;
    }

    const payload = ctx.buildWelcomeEmbedPayload(targetUser, ctx.guild, customMsg);
    await ctx.reply(payload);
  },
};
