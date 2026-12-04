const NUMBER_EMOJIS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣'];
const YES_NO_EMOJIS = ['👍', '👎'];

export default {
  name: 'poll',
  description: 'Create an interactive Discord poll with automatic voting reactions.',
  aliases: ['vote'],
  usage: '!poll Question? | Option A | Option B',
  category: 'community',
  slashOptions: [
    {
      name: 'question',
      description: 'The question to ask your community',
      type: 'string',
      required: true,
    },
    {
      name: 'options',
      description: 'Up to 4 choices separated by | (leave blank for Yes/No)',
      type: 'string',
      required: false,
    },
  ],
  async execute(ctx) {
    let question = ctx.interaction?.options?.getString('question')?.trim() || '';
    let rawOptions = ctx.interaction?.options?.getString('options')?.trim() || '';

    if (!ctx.isInteraction) {
      const joined = ctx.args.join(' ').trim();
      if (joined.includes('|')) {
        const parts = joined.split('|').map((s) => s.trim()).filter(Boolean);
        question = parts.shift() || '';
        rawOptions = parts.join('|');
      } else {
        question = joined;
      }
    }

    if (!question) {
      await ctx.reply(
        `Please provide a poll question. Example: \`${ctx.botConfig.prefix}poll Best game tonight? | Valorant | MLBB | Minecraft\``
      );
      return;
    }

    const parsedChoices = rawOptions
      ? rawOptions
          .split('|')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 4)
      : [];

    const isYesNo = parsedChoices.length < 2;
    const reactions = isYesNo ? YES_NO_EMOJIS : NUMBER_EMOJIS.slice(0, parsedChoices.length);
    const body = isYesNo
      ? `👍 **Yes**\n👎 **No**`
      : parsedChoices.map((choice, idx) => `${NUMBER_EMOJIS[idx]} **${choice}**`).join('\n');

    const sent = await ctx.reply({
      content: `# **POLL**`,
      embeds: [
        {
          color: 0x0084ff,
          title: question.slice(0, 250),
          description: body,
          footer: {
            text: `Poll started by ${ctx.authorTag} · React below to vote`,
          },
          timestamp: new Date().toISOString(),
        },
      ],
    });

    if (sent && typeof sent.react === 'function') {
      for (const emoji of reactions) {
        await sent.react(emoji).catch(() => {});
      }
    }
  },
};
