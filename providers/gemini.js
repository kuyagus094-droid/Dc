import { GoogleGenAI } from '@google/genai';

export default {
  key: 'gemini',
  name: 'Google Gemini',
  async generate({ apiKey, model, systemPrompt, history, prompt, images }) {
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
    const currentParts = [];
    if (Array.isArray(images)) {
      for (const img of images) {
        if (img?.base64) {
          currentParts.push({
            inlineData: {
              mimeType: img.mimeType || 'image/jpeg',
              data: img.base64,
            },
          });
        }
      }
    }
    currentParts.push({ text: prompt });

    const contents = [
      ...history.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      { role: 'user', parts: currentParts },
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
