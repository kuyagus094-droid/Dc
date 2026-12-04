import { GoogleGenAI } from '@google/genai';

export default {
  key: 'gemini',
  name: 'Google Gemini',
  async generate({ apiKey, model, systemPrompt, history, prompt }) {
    const resolvedKey = (apiKey || process.env.GEMINI_API_KEY || '').trim();
    if (!resolvedKey) {
      throw new Error('Gemini API key is not configured. Add it in AI Configuration or Settings > Secrets.');
    }

    const ai = new GoogleGenAI({
      apiKey: resolvedKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const targetModel = model || 'gemini-4-hydrogen';
    const contents = [
      ...history.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      { role: 'user', parts: [{ text: prompt }] },
    ];

    const response = await ai.models.generateContent({
      model: targetModel,
      contents,
      config: {
        systemInstruction: systemPrompt || undefined,
      },
    });

    const text = response.text?.trim();
    if (!text) {
      throw new Error('Gemini returned an empty response.');
    }

    return {
      text,
      model: targetModel,
      tokensUsed: response.usageMetadata?.totalTokenCount || 0,
    };
  },
};
