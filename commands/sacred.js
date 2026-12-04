export default {
  name: 'sacred',
  description: 'Ask Sacred AI a question with per-channel conversation memory.',
  aliases: ['ai', 'ask', 'chat'],
  usage: '!sacred <your prompt>',
  category: 'ai',
  async execute(ctx) {
    const prompt = ctx.args.join(' ').trim();
    if (!prompt) {
      await ctx.reply(`Please provide a prompt. Example: \`${ctx.botConfig.prefix}sacred Explain Discord intents.\``);
      return;
    }

    await ctx.sendTyping();

    const scope = `${ctx.guildId || 'dm'}:${ctx.channelId}:${ctx.authorId}`;
    const result = await ctx.aiService.chat({
      source: 'discord',
      channelOrUserId: scope,
      title: `Discord · ${ctx.authorTag}`,
      prompt,
      providerOverride: 'gemini',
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
