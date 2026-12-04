export default {
  key: 'grok',
  name: 'xAI Grok',
  async generate({ apiKey, endpoint, model, systemPrompt, history, prompt, maxTokens, temperature, timeoutMs }) {
    const resolvedKey = (apiKey || process.env.XAI_API_KEY || '').trim();
    if (!resolvedKey) {
      throw new Error('xAI Grok API key is not configured.');
    }

    const messages = [];
    if (systemPrompt) {
      messages.push({ role: 'system', content: systemPrompt });
    }
    for (const msg of history) {
      messages.push({
        role: msg.role === 'assistant' ? 'assistant' : 'user',
        content: msg.content,
      });
    }
    messages.push({ role: 'user', content: prompt });

    const response = await fetch(endpoint || 'https://api.x.ai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resolvedKey}`,
      },
      body: JSON.stringify({
        model: model || 'grok-2-latest',
        messages,
        max_tokens: maxTokens || 1200,
        temperature: typeof temperature === 'number' ? temperature : 0.7,
      }),
      signal: AbortSignal.timeout(timeoutMs || 30000),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.error?.message || `xAI Grok API returned HTTP ${response.status}`);
    }

    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) {
      throw new Error('xAI Grok returned an empty completion.');
    }

    return {
      text,
      model: data.model || model,
      tokensUsed: data?.usage?.total_tokens || 0,
    };
  },
};
