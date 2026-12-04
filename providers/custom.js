export default {
  key: 'custom',
  name: 'Custom OpenAI-Compatible',
  async generate({ apiKey, endpoint, model, systemPrompt, history, prompt, maxTokens, temperature, timeoutMs }) {
    if (!endpoint) {
      throw new Error('Custom AI endpoint URL is required.');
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

    const headers = {
      'Content-Type': 'application/json',
    };
    if (apiKey && apiKey.trim()) {
      headers.Authorization = `Bearer ${apiKey.trim()}`;
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: model || 'default',
        messages,
        max_tokens: maxTokens || 1200,
        temperature: typeof temperature === 'number' ? temperature : 0.7,
      }),
      signal: AbortSignal.timeout(timeoutMs || 30000),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.error?.message || `Custom AI endpoint returned HTTP ${response.status}`);
    }

    const text =
      data?.choices?.[0]?.message?.content?.trim() ||
      data?.reply?.trim() ||
      data?.output?.trim() ||
      '';

    if (!text) {
      throw new Error('Custom AI endpoint returned an empty response.');
    }

    return {
      text,
      model: data.model || model,
      tokensUsed: data?.usage?.total_tokens || 0,
    };
  },
};
