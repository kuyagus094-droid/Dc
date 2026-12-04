const SUPPORTED_LANGUAGES = [
  'english',
  'tagalog',
  'filipino',
  'japanese',
  'korean',
  'spanish',
  'french',
  'chinese',
  'german',
];

export default {
  name: 'translate',
  description: 'Translate any message cleanly into English, Tagalog, Japanese, and more.',
  aliases: ['tr'],
  usage: '!translate [language] <text>',
  category: 'utility',
  slashOptions: [
    {
      name: 'text',
      description: 'Text or message to translate',
      type: 'string',
      required: true,
    },
    {
      name: 'language',
      description: 'Target language (defaults to English)',
      type: 'string',
      required: false,
      choices: [
        { name: 'English', value: 'English' },
        { name: 'Tagalog', value: 'Tagalog' },
        { name: 'Japanese', value: 'Japanese' },
        { name: 'Korean', value: 'Korean' },
        { name: 'Spanish', value: 'Spanish' },
        { name: 'French', value: 'French' },
        { name: 'Chinese', value: 'Chinese' },
      ],
    },
  ],
  async execute(ctx) {
    let text = ctx.interaction?.options?.getString('text')?.trim() || '';
    let language = ctx.interaction?.options?.getString('language')?.trim() || '';

    if (!ctx.isInteraction) {
      const first = ctx.args[0]?.toLowerCase() || '';
      if (SUPPORTED_LANGUAGES.includes(first) && ctx.args.length > 1) {
        language = first.charAt(0).toUpperCase() + first.slice(1);
        text = ctx.args.slice(1).join(' ').trim();
      } else {
        language = 'English';
        text = ctx.args.join(' ').trim();
      }
    }

    if (!language) language = 'English';

    if (!text) {
      await ctx.reply(
        `Please provide text to translate. Example: \`${ctx.botConfig.prefix}translate Tagalog Welcome to our server!\``
      );
      return;
    }

    await ctx.sendTyping();

    const scope = `translate:${ctx.guildId || 'dm'}:${ctx.channelId}`;
    const result = await ctx.aiService.chat({
      source: 'discord',
      channelOrUserId: scope,
      title: `Translate · ${ctx.authorTag}`,
      prompt: `Translate the following text naturally into ${language}. Return ONLY the translated text without quotes or extra explanation.\n\nText:\n${text}`,
      providerOverride: 'gemini',
    });

    await ctx.reply({
      embeds: [
        {
          color: 0x0084ff,
          title: `Translation (${language})`,
          description: result.reply || 'Unable to translate right now.',
          footer: {
            text: `Requested by ${ctx.authorTag}`,
          },
        },
      ],
    });
  },
};
