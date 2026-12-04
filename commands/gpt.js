export default {
  name: 'gpt',
  description: 'Ask GPT AI a question with web search and per-channel context.',
  aliases: ['chatgpt'],
  usage: '!gpt <your prompt>',
  category: 'ai',
  async execute(ctx) {
    const prompt = ctx.args.join(' ').trim();
    if (!prompt) {
      await ctx.reply(`Please provide a prompt. Example: \`${ctx.botConfig.prefix}gpt Latest news in AI today\``);
      return;
    }

    await ctx.sendTyping();

    const scope = `${ctx.guildId || 'dm'}:${ctx.channelId}:${ctx.authorId}`;
    const result = await ctx.aiService.chat({
      source: 'discord',
      channelOrUserId: scope,
      title: `Discord · ${ctx.authorTag}`,
      prompt,
      providerOverride: 'chatgpt_mcp',
    });

    const text = result.reply || 'No response returned by GPT.';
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
