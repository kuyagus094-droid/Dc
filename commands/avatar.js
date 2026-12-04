export default {
  name: 'avatar',
  description: 'View a member’s high-resolution avatar and Discord account card.',
  aliases: ['av', 'pfp', 'profile'],
  usage: '!avatar [@user]',
  category: 'community',
  slashOptions: [
    {
      name: 'user',
      description: 'Member whose avatar and profile card to display',
      type: 'user',
      required: false,
    },
  ],
  async execute(ctx) {
    const slashUser = ctx.interaction?.options?.getUser('user') || null;
    const mentionedUser = ctx.message?.mentions?.users?.first() || null;
    const targetUser = slashUser || mentionedUser || ctx.author;

    const avatarUrl = targetUser.displayAvatarURL({ size: 512 });
    const member = ctx.guild?.members?.cache?.get(targetUser.id) || null;
    const createdTs = Math.floor(targetUser.createdTimestamp / 1000);
    const fields = [
      {
        name: 'Username',
        value: `\`@${targetUser.username}\``,
        inline: true,
      },
      {
        name: 'Account Created',
        value: `<t:${createdTs}:R>`,
        inline: true,
      },
    ];

    if (member?.joinedTimestamp) {
      fields.push({
        name: 'Joined Server',
        value: `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>`,
        inline: true,
      });
    }

    await ctx.reply({
      embeds: [
        {
          color: 0x0084ff,
          title: `${targetUser.globalName || targetUser.username}'s Avatar`,
          description: `[Open full-size image](${avatarUrl})`,
          image: { url: avatarUrl },
          fields,
          footer: {
            text: `Requested by ${ctx.authorTag}`,
          },
        },
      ],
    });
  },
};
