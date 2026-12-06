export default {
  name: 'modnote',
  description: 'Add, view, or delete private staff notes on a server member (hidden from members).',
  aliases: ['note', 'staffnote', 'notes'],
  usage: '!modnote add @member <note> | !modnote view @member | !modnote delete <id>',
  category: 'utility',
  adminOnly: true,
  slashOptions: [
    {
      name: 'action',
      description: 'Action to perform',
      type: 'string',
      required: false,
      choices: [
        { name: 'View Member Notes', value: 'view' },
        { name: 'Add Private Note', value: 'add' },
        { name: 'Delete Note by ID', value: 'delete' },
      ],
    },
    {
      name: 'user',
      description: 'Member to attach or view notes for',
      type: 'user',
      required: false,
    },
    {
      name: 'note',
      description: 'Private note text (visible only to staff)',
      type: 'string',
      required: false,
    },
    {
      name: 'id',
      description: 'Note ID to delete (for delete action)',
      type: 'integer',
      required: false,
    },
  ],
  async execute(ctx) {
    if (!ctx.guildId) {
      await ctx.reply('This command can only be used inside a Discord server.');
      return;
    }
    if (!ctx.isAdmin && !ctx.hasManageGuild && !ctx.hasManageMessages) {
      await ctx.reply({ content: 'Only server staff/admins can access private mod notes.', ephemeral: true });
      return;
    }

    const firstArg = (ctx.args[0] || '').toLowerCase();
    const action = (
      ctx.interaction?.options?.getString('action') ||
      (['add', 'view', 'list', 'delete', 'remove'].includes(firstArg) ? firstArg : 'view')
    ).toLowerCase();

    if (action === 'delete' || action === 'remove') {
      const noteId =
        ctx.interaction?.options?.getInteger('id') ??
        Number.parseInt(ctx.args[1] || '', 10);
      if (!noteId || Number.isNaN(noteId)) {
        await ctx.reply({ content: 'Provide a note ID to delete. Example: `/modnote action:delete id:3`', ephemeral: true });
        return;
      }
      const deleted = ctx.tools.deleteModNote(noteId);
      await ctx.reply({
        content: deleted ? `🗑️ Deleted staff note **#${noteId}**.` : `Note **#${noteId}** was not found.`,
        ephemeral: true,
      });
      return;
    }

    const target =
      ctx.interaction?.options?.getUser('user') ||
      ctx.message?.mentions?.users?.first() ||
      null;

    if (action === 'add') {
      const noteText = (
        ctx.interaction?.options?.getString('note') ||
        ctx.args.filter((a) => a.toLowerCase() !== 'add' && !/^<@!?\d+>$/.test(a)).join(' ')
      ).trim();
      if (!target || !noteText) {
        await ctx.reply({
          content: 'Usage: **`/modnote action:add user:@member note:<private note>`**',
          ephemeral: true,
        });
        return;
      }
      const created = ctx.tools.addModNote({
        guildId: ctx.guildId,
        targetId: target.id,
        targetTag: target.username || target.id,
        authorId: ctx.authorId,
        authorTag: ctx.authorTag || 'Staff',
        note: noteText,
      });
      await ctx.reply({
        content: `🔒 Saved private note **#${created.id}** for **${target.username}**:\n> ${created.note}`,
        ephemeral: true,
      });
      return;
    }

    const notes = ctx.tools.listModNotes(ctx.guildId, target?.id, 10);
    if (notes.length === 0) {
      await ctx.reply({
        content: target
          ? `🔒 No private staff notes on **${target.username}**.`
          : '🔒 No private staff notes recorded yet.',
        ephemeral: true,
      });
      return;
    }

    const lines = notes.map(
      (n) => `**#${n.id}** · **${n.target_tag}** *(by ${n.author_tag})*\n> ${n.note}`
    );
    await ctx.reply({
      ephemeral: true,
      embeds: [
        {
          color: 0x64748b,
          title: target ? `🔒 Staff Notes · ${target.username}` : `🔒 Recent Staff Notes (${notes.length})`,
          description: lines.join('\n\n').slice(0, 3800),
          footer: { text: 'Private to server staff · Use /modnote action:delete id:<#>' },
        },
      ],
    });
  },
};
