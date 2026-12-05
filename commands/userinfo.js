export default {
  name: 'userinfo',
  description: "Displays a user's Discord information, account creation date, and avatar.",
  aliases: ['whois', 'ui', 'user'],
  usage: '!userinfo [@user]',
  category: 'utility',
  slashOptions: [
    {
      name: 'user',
      description: 'The user whose information you want to view.',
      type: 'user',
      required: false,
    },
  ],
  async execute(ctx) {
    try {
      let target =
        ctx.interaction?.options?.getUser('user') ||
        ctx.message?.mentions?.users?.first() ||
        null;

      if (!target && ctx.args?.length) {
        const rawId = String(ctx.args[0] || '').replace(/\D/g, '');
        if (rawId.length >= 17 && rawId.length <= 20 && ctx.client?.users?.fetch) {
          target = await ctx.client.users.fetch(rawId).catch(() => null);
        }
      }

      target = target || ctx.author;
      if (!target) {
        await ctx.reply('Could not resolve target user.');
        return;
      }

      const member =
        ctx.guild && target.id
          ? await ctx.guild.members.fetch(target.id).catch(() => null)
          : null;

      const avatarURL = target.displayAvatarURL({
        size: 1024,
        extension: 'png',
      });

      const createdTimestamp = Math.floor((target.createdTimestamp || Date.now()) / 1000);
      const displayTag = target.tag && !target.tag.endsWith('#0') ? target.tag : target.username;

      const fields = [
        {
          name: 'Username',
          value: `\`${displayTag}\``,
          inline: true,
        },
        {
          name: 'User ID',
          value: `\`${target.id}\``,
          inline: true,
        },
        {
          name: 'Account Created',
          value: `<t:${createdTimestamp}:F>\n<t:${createdTimestamp}:R>`,
          inline: false,
        },
      ];

      if (member?.joinedTimestamp) {
        const joinedTimestamp = Math.floor(member.joinedTimestamp / 1000);
        fields.push({
          name: 'Joined Server',
          value: `<t:${joinedTimestamp}:F>\n<t:${joinedTimestamp}:R>`,
          inline: false,
        });
      }

      if (member?.roles?.cache) {
        const roles = member.roles.cache
          .filter((r) => r.id !== ctx.guild?.id)
          .sort((a, b) => b.position - a.position)
          .map((r) => `<@&${r.id}>`);
        if (roles.length > 0) {
          fields.push({
            name: `Roles (${roles.length})`,
            value: roles.slice(0, 12).join(' ') + (roles.length > 12 ? ` +${roles.length - 12} more` : ''),
            inline: false,
          });
        }
      }

      fields.push({
        name: 'Avatar',
        value: `[View Full Avatar](${avatarURL})`,
        inline: false,
      });

      const requester = ctx.author;
      const requesterTag =
        requester?.tag && !requester.tag.endsWith('#0')
          ? requester.tag
          : requester?.username || ctx.authorTag || 'User';

      await ctx.reply({
        embeds: [
          {
            color: 0x5865f2,
            author: {
              name: `${target.username}'s User Information`,
              icon_url: avatarURL,
            },
            title: 'User Information',
            thumbnail: { url: avatarURL },
            fields,
            image: { url: avatarURL },
            footer: {
              text: `Requested by ${requesterTag}`,
              ...(requester?.displayAvatarURL
                ? { icon_url: requester.displayAvatarURL({ size: 128 }) }
                : {}),
            },
            timestamp: new Date().toISOString(),
          },
        ],
      });
    } catch (error) {
      console.error('[USERINFO ERROR]', error);
      await ctx.reply('❌ An error occurred while retrieving user information.');
    }
  },
};