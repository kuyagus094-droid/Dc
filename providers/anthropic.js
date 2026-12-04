export default {
  key: 'anthropic',
  name: 'Anthropic Claude',
  async generate({ apiKey, endpoint, model, systemPrompt, history, prompt, maxTokens, temperature, timeoutMs }) {
    const resolvedKey = (apiKey || process.env.ANTHROPIC_API_KEY || '').trim();
    if (!resolvedKey) {
      throw new Error('Anthropic API key is not configured.');
    }

    const messages = [
      ...history.map((msg) => ({
        role: msg.role === 'assistant' ? 'assistant' : 'user',
        content: msg.content,
      })),
      { role: 'user', content: prompt },
    ];

    const response = await fetch(endpoint || 'https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': resolvedKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: model || 'claude-3-5-sonnet-latest',
        system: systemPrompt || undefined,
        messages,
        max_tokens: maxTokens || 1200,
        temperature: typeof temperature === 'number' ? temperature : 0.7,
      }),
      signal: AbortSignal.timeout(timeoutMs || 30000),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.error?.message || `Anthropic API returned HTTP ${response.status}`);
    }

    const textBlock = Array.isArray(data?.content)
      ? data.content.find((b) => b.type === 'text')?.text
      : '';
    const text = (textBlock || '').trim();
    if (!text) {
      throw new Error('Anthropic returned an empty message.');
    }

    return {
      text,
      model: data.model || model,
      tokensUsed: (data?.usage?.input_tokens || 0) + (data?.usage?.output_tokens || 0),
    };
  },
};
