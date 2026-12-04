export default {
  name: 'summarize',
  description: 'Catch up fast with an AI summary of recent channel messages or pasted text.',
  aliases: ['tldr', 'recap'],
  usage: '!summarize [count or text]',
  category: 'utility',
  slashOptions: [
    {
      name: 'count',
      description: 'Number of recent channel messages to summarize (5-30, default 20)',
      type: 'integer',
      required: false,
    },
    {
      name: 'text',
      description: 'Optional pasted text to summarize directly',
      type: 'string',
      required: false,
    },
  ],
  async execute(ctx) {
    const directText = ctx.interaction?.options?.getString('text')?.trim() || '';
    const requestedCount = ctx.interaction?.options?.getInteger('count');

    let sourceText = directText;
    let count = requestedCount ? Math.min(Math.max(requestedCount, 5), 30) : 20;

    if (!ctx.isInteraction && ctx.args.length > 0) {
      const maybeNum = Number(ctx.args[0]);
      if (Number.isInteger(maybeNum) && ctx.args.length === 1) {
        count = Math.min(Math.max(maybeNum, 5), 30);
      } else {
        sourceText = ctx.args.join(' ').trim();
      }
    }

    await ctx.sendTyping();

    if (!sourceText) {
      if (!ctx.channel || !ctx.channel.messages?.fetch) {
        await ctx.reply('Unable to read messages in this channel. Pass text directly with `/summarize text:...`.');
        return;
      }

      const fetched = await ctx.channel.messages.fetch({ limit: count }).catch(() => null);
      if (!fetched) {
        await ctx.reply('I do not have **Read Message History** permission in this channel.');
        return;
      }

      const lines = Array.from(fetched.values())
        .reverse()
        .filter((m) => !m.author.bot && m.content && m.content.trim().length > 0)
        .map((m) => `${m.author.username}: ${m.content.trim().slice(0, 300)}`);

      if (lines.length === 0) {
        await ctx.reply(
          'No readable recent messages were found (if **Message Content Intent** is off, pass your text directly via `/summarize text:...`).'
        );
        return;
      }

      sourceText = lines.join('\n').slice(0, 6000);
    }

    const scope = `summarize:${ctx.guildId || 'dm'}:${ctx.channelId}`;
    const result = await ctx.aiService.chat({
      source: 'discord',
      channelOrUserId: scope,
      title: `Summarize · ${ctx.authorTag}`,
      prompt: `Summarize the key points from the following Discord conversation/text in 3 to 5 concise bullet points:\n\n${sourceText}`,
      providerOverride: 'gemini',
    });

    await ctx.reply({
      embeds: [
        {
          color: 0x0084ff,
          title: 'Channel Recap · TL;DR',
          description: (result.reply || 'No summary generated.').slice(0, 3900),
          footer: {
            text: `Requested by ${ctx.authorTag}`,
          },
        },
      ],
    });
  },
};
