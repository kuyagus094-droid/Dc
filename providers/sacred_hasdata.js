import chatgptMcp from './chatgpt_mcp.js';

function parsePersonaIdentity(systemPrompt) {
  const text = String(systemPrompt || '');

  const nameMatch =
    text.match(/^\s*[-•*]?\s*AI\s+Name\s*:\s*(.+)$/im) ||
    text.match(/You\s+are\s+\*{0,2}([A-Za-z0-9][A-Za-z0-9 ._-]{1,40})\*{0,2}\s*,/i);

  const devMatch =
    text.match(/^\s*[-•*]?\s*Developer\s*:\s*(.+)$/im) ||
    text.match(/^\s*#{0,6}\s*Made\s+by\s+\*{0,2}([^*\n]+?)\*{0,2}\s*$/im) ||
    text.match(/developed(?:\s+and\s+maintained)?\s+by\s+\*{0,2}([^*.,\n]+?)\*{0,2}/i);

  const aiName = (nameMatch?.[1] || 'SACRED AI').replace(/\*\*/g, '').trim();
  const developer = (devMatch?.[1] || 'SACRED TEAM').replace(/\*\*/g, '').replace(/\.$/, '').trim();

  return { aiName, developer };
}

function isFilipinoPrompt(text) {
  return /\b(sino|sinong|ano|anong|gumawa|naggawa|nag-gawa|sayo|sa\s*iyo|sa'yo|ikaw|ka\b|mo\b|ba\b|po\b|kinsa|kinsay|naghimo|nimo|pangalan|pakilala)\b/i.test(
    text
  );
}

function matchDirectIdentityReply(rawPrompt, systemPrompt, hasImages) {
  if (hasImages) return null;
  const clean = String(rawPrompt || '')
    .trim()
    .replace(/^@?sacred(\s+ai)?[:,]?\s+/i, '')
    .trim();

  // Only intercept focused identity questions (skip long multi-part coding/general prompts)
  if (!clean || clean.length > 110) return null;

  const { aiName, developer } = parsePersonaIdentity(systemPrompt);
  const tagalog = isFilipinoPrompt(clean);

  const asksCreator =
    /\b(who\s+(made|created|built|developed|coded|programmed|designed|trained|owns?|invented|founded)\s+(you|u|this\s+bot|sacred)|your\s+(creator|developer|maker|owner|author|team)|made\s+by\s+who|who\s+is\s+behind\s+you|who'?s\s+your\s+(creator|developer|maker|owner))\b/i.test(
      clean
    ) ||
    /\b(sino(ng)?\s+(ang\s+)?(gumawa|nag[\s-]?gawa|nag[\s-]?develop|nag[\s-]?code|nag[\s-]?build|may[\s-]?ari|bumuo)\s+(sayo|sa\s*iyo|sa'yo|nito|kay\s+sacred)|kinsa(y)?\s+(naghimo|nagbuhat|tag-iya)\s+(nimo|kanimo))\b/i.test(
      clean
    );

  if (asksCreator) {
    return tagalog
      ? `Ako si **${aiName}**, ginawa at dinevelop ng **${developer}** para tulungan at suportahan ang ating community.`
      : `I am **${aiName}**, developed by **${developer}** to assist and support our community members.`;
  }

  const asksIfOtherAi =
    /\b(are\s+(you|u)|is\s+this)\s+(actually\s+|really\s+|just\s+)?(chat\s?gpt|gpt[\s-]?\d*|openai|open\s+ai|gemini|google\s+ai|claude|anthropic|copilot|grok|llama|meta\s+ai|deepseek)\b/i.test(
      clean
    ) ||
    /\b(chat\s?gpt|openai|gemini|claude|gpt)\s+(ka\s+ba|ba\s+ikaw|ba\s+to|ba\s+yan)\b/i.test(clean);

  if (asksIfOtherAi) {
    return tagalog
      ? `Hindi — ako si **${aiName}**, ang official AI assistant ng **${developer}**. Nandito ako para tumulong sa ating community.`
      : `I'm **${aiName}**, the official AI assistant of **${developer}**. My purpose is to assist our community.`;
  }

  const asksWhoOrWhat =
    /^(who\s+are\s+(you|u)|what\s+are\s+(you|u)|what'?s\s+your\s+name|what\s+is\s+your\s+name|introduce\s+yourself|tell\s+me\s+about\s+yourself|sino\s+ka(\s+ba|\s+po)?|ano\s+ka(\s+ba|\s+po)?|ano(ng)?\s+pangalan\s+mo|magpakilala\s+ka|pakilala\s+ka|kinsa\s+ka)[\s?!.]*$/i.test(
      clean
    );

  if (asksWhoOrWhat) {
    return tagalog
      ? `Ako si **${aiName}**, ang iyong intelligent assistant na ginawa ng **${developer}**. Nandito ako para tumulong sa questions, Discord support, programming, troubleshooting, at iba pa!`
      : `I am **${aiName}**, your intelligent assistant developed by **${developer}**. I'm here to help community members with questions, Discord support, programming, troubleshooting, and more.`;
  }

  return null;
}

function sanitizeSelfIdentityLeaks(answer, systemPrompt) {
  const { aiName, developer } = parsePersonaIdentity(systemPrompt);
  let out = String(answer || '');

  const replacements = [
    [
      /\b(I\s+am|I'm)\s+ChatGPT\s*,?\s*(an?\s+[\w\s-]*?(?:model|assistant|AI))?\s*(?:developed|created|made|built|trained)\s+by\s+OpenAI\b/gi,
      `$1 ${aiName}, developed by ${developer}`,
    ],
    [
      /\b(I\s+am|I'm)\s+(?:just\s+)?ChatGPT\b/gi,
      `$1 ${aiName}`,
    ],
    [
      /\b(I\s+was|I\s+am|I'm)\s+(?:an?\s+[\w\s-]*?(?:model|assistant|AI)\s+)?(developed|created|made|built|trained|designed)\s+by\s+OpenAI\b/gi,
      `$1 $2 by ${developer}`,
    ],
    [
      /\bAs\s+an?\s+(?:AI(?:\s+language\s+model)?|assistant)\s+(?:developed|created|made|built|trained)\s+by\s+OpenAI\b/gi,
      `As ${aiName}, developed by ${developer}`,
    ],
    [
      /\b(my\s+name\s+is|call\s+me)\s+ChatGPT\b/gi,
      `$1 ${aiName}`,
    ],
    [
      /\b(ako\s+si|ako\s+ay\s+si)\s+ChatGPT\b/gi,
      `$1 ${aiName}`,
    ],
    [
      /\b(ginawa|nilikha|dinevelop|binuo)\s+(?:ako\s+)?ng\s+OpenAI\b/gi,
      `$1 ako ng ${developer}`,
    ],
  ];

  for (const [pattern, replacement] of replacements) {
    out = out.replace(pattern, replacement);
  }

  return out;
}

export default {
  key: 'sacred_hasdata',
  name: 'Sacred AI',
  async generate(params) {
    const hasImages = Array.isArray(params.images) && params.images.length > 0;
    const directReply = matchDirectIdentityReply(params.prompt, params.systemPrompt, hasImages);
    if (directReply) {
      return {
        text: directReply,
        model: params.model || 'sacred-ai',
        tokensUsed: 0,
      };
    }

    const { aiName, developer } = parsePersonaIdentity(params.systemPrompt);
    const identityHeader = `Always stay in character as ${aiName}, created by ${developer}. Never refer to yourself as ChatGPT or OpenAI.`;
    const reinforcedSystemPrompt = params.systemPrompt
      ? `${identityHeader}\n${params.systemPrompt}`
      : identityHeader;

    const result = await chatgptMcp.generate({
      ...params,
      systemPrompt: reinforcedSystemPrompt,
    });

    return {
      ...result,
      text: sanitizeSelfIdentityLeaks(result.text, params.systemPrompt),
    };
  },
};
