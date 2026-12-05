export default {
  name: 'sacred',
  description: 'Ask Sacred AI (custom persona & image detection powered by HasData).',
  aliases: ['ai', 'ask', 'chat'],
  usage: '!sacred <your prompt> (optional image attachment)',
  category: 'ai',
  slashOptions: [
    {
      name: 'prompt',
      description: 'Question or prompt for Sacred AI',
      type: 'string',
      required: false,
    },
    {
      name: 'image',
      description: 'Optional image attachment for Sacred AI to inspect',
      type: 'attachment',
      required: false,
    },
  ],
  async execute(ctx) {
    const rawPrompt = (ctx.interaction?.options?.getString('prompt') || ctx.args.join(' ')).trim();
    const images = Array.isArray(ctx.images) ? ctx.images : [];

    if (!rawPrompt && images.length === 0) {
      const hint = ctx.botConfig.prefix ? `${ctx.botConfig.prefix}sacred` : 'sacred';
      await ctx.reply(`Please provide a prompt or attach an image. Example: \`${hint} ano tong image na to?\``);
      return;
    }

    const prompt = rawPrompt || 'Identify and describe everything visible in this attached image clearly.';

    await ctx.sendTyping();

    const scope = `sacred:${ctx.guildId || 'dm'}:${ctx.channelId}:${ctx.authorId}`;
    const result = await ctx.aiService.chat({
      source: 'discord',
      channelOrUserId: scope,
      title: `Sacred AI · ${ctx.authorTag}`,
      prompt,
      images,
      providerOverride: 'sacred_hasdata',
    });

    const text = result.reply || 'No response returned by Sacred AI.';
    if (text.length <= 1950) {
      await ctx.reply(text);
      return;
    }

    const chunks = text.match(/[\s\S]{1,1900}/g) || [text.slice(0, 1900)];
    await ctx.reply(chunks[0]);
    for (let i = 1; i < chunks.length; i += 1) {
      await ctx.followUp(chunks[i]);
    }
  },
};
