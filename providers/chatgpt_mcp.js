function parseMcpResponseBody(rawText, contentType) {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return null;

  if (contentType.includes('text/event-stream') || trimmed.startsWith('event:') || trimmed.startsWith('data:')) {
    const dataLines = trimmed
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter((chunk) => chunk && chunk !== '[DONE]');

    for (let i = dataLines.length - 1; i >= 0; i -= 1) {
      try {
        return JSON.parse(dataLines[i]);
      } catch {
        // continue searching previous SSE JSON frame
      }
    }
  }

  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function buildStatelessPrompt({ systemPrompt, history, prompt }) {
  const cleanPrompt = String(prompt || '').trim();
  const sections = [];

  if (systemPrompt && systemPrompt.trim()) {
    sections.push(`Instructions: ${systemPrompt.trim()}`);
  }

  if (Array.isArray(history) && history.length > 0) {
    const recent = history.slice(-6).map((m) => {
      const speaker = m.role === 'assistant' ? 'Assistant' : 'User';
      return `${speaker}: ${String(m.content || '').slice(0, 500)}`;
    });
    sections.push(`Recent context:\n${recent.join('\n')}`);
  }

  if (sections.length === 0) {
    return cleanPrompt.slice(0, 8000);
  }

  const combined = `${sections.join('\n\n')}\n\nUser request:\n${cleanPrompt}`;
  if (combined.length <= 8000) {
    return combined;
  }

  // Always preserve the current user prompt if history exceeds the 8000 char cap
  const reserved = Math.min(cleanPrompt.length, 7600);
  return cleanPrompt.slice(0, reserved);
}

async function callMcpJsonRpc({ endpoint, apiKey, body, sessionId, timeoutMs }) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'x-api-key': apiKey,
  };
  if (sessionId) {
    headers['Mcp-Session-Id'] = sessionId;
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs || 45000),
  });

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const rawText = await response.text();
  const rpc = parseMcpResponseBody(rawText, contentType);
  const nextSessionId = response.headers.get('mcp-session-id') || sessionId || '';

  return { response, rpc, rawText, sessionId: nextSessionId };
}

export default {
  key: 'chatgpt_mcp',
  name: 'GPT',
  async generate({ apiKey, endpoint, model, systemPrompt, history, prompt, timeoutMs }) {
    const resolvedKey = (apiKey || process.env.HASDATA_API_KEY || '').trim();
    if (!resolvedKey) {
      throw new Error(
        'GPT API key is not configured. Add your GPT API key in AI Configuration or set HASDATA_API_KEY.'
      );
    }

    const targetUrl = (endpoint || 'https://mcp.hasdata.com/mcp?apis=chatgpt').trim();
    const effectivePrompt = buildStatelessPrompt({ systemPrompt, history, prompt });

    const callPayload = {
      jsonrpc: '2.0',
      id: Date.now(),
      method: 'tools/call',
      params: {
        name: 'hasdata_chatgpt_chat_getChatgptAnswer',
        arguments: {
          prompt: effectivePrompt,
        },
      },
    };

    let { response, rpc, rawText } = await callMcpJsonRpc({
      endpoint: targetUrl,
      apiKey: resolvedKey,
      body: callPayload,
      timeoutMs,
    });

    // If the MCP endpoint requires an initialized session first, perform initialize handshake and retry once
    if (
      !response.ok &&
      response.status !== 401 &&
      response.status !== 403 &&
      (!rpc || /session|initialize/i.test(JSON.stringify(rpc)))
    ) {
      const initRes = await callMcpJsonRpc({
        endpoint: targetUrl,
        apiKey: resolvedKey,
        body: {
          jsonrpc: '2.0',
          id: Date.now() - 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'sacred-discord-ai-platform', version: '1.0.0' },
          },
        },
        timeoutMs,
      });

      if (initRes.sessionId) {
        await callMcpJsonRpc({
          endpoint: targetUrl,
          apiKey: resolvedKey,
          sessionId: initRes.sessionId,
          body: { jsonrpc: '2.0', method: 'notifications/initialized', params: {} },
          timeoutMs,
        }).catch(() => {});

        const retry = await callMcpJsonRpc({
          endpoint: targetUrl,
          apiKey: resolvedKey,
          sessionId: initRes.sessionId,
          body: callPayload,
          timeoutMs,
        });
        response = retry.response;
        rpc = retry.rpc;
        rawText = retry.rawText;
      }
    }

    if (rpc?.error?.message) {
      throw new Error(rpc.error.message);
    }

    const result = rpc?.result;
    if (result?.isError) {
      const errText = Array.isArray(result.content)
        ? result.content.map((c) => c?.text || '').filter(Boolean).join('\n')
        : '';
      throw new Error(errText || `GPT provider returned an error (HTTP ${response.status}).`);
    }

    if (!response.ok && !result) {
      throw new Error(`GPT provider returned HTTP ${response.status}: ${rawText.slice(0, 240)}`);
    }

    function extractConversationAndAnswer(payload) {
      if (!payload || typeof payload !== 'object') return { conversation: null, answer: '' };
      const conv =
        payload?.json?.conversation ||
        payload?.conversation ||
        payload?.data?.conversation ||
        null;
      const ans =
        conv?.answer ||
        payload?.json?.answer ||
        payload?.answer ||
        (typeof payload?.text === 'string' ? payload.text : '') ||
        '';
      return { conversation: conv, answer: typeof ans === 'string' ? ans.trim() : '' };
    }

    let extracted = extractConversationAndAnswer(result?.structuredContent);

    if (!extracted.answer && Array.isArray(result?.content)) {
      const rawAnswerText = result.content
        .filter((item) => item?.type === 'text' && typeof item.text === 'string')
        .map((item) => item.text)
        .join('\n')
        .trim();

      if (rawAnswerText) {
        try {
          const parsed = JSON.parse(rawAnswerText);
          extracted = extractConversationAndAnswer(parsed);
          if (!extracted.answer && parsed?.json?.requestMetadata?.status && parsed.json.requestMetadata.status !== 'ok') {
            throw new Error(`GPT provider status: ${parsed.json.requestMetadata.status}`);
          }
        } catch (err) {
          if (err instanceof Error && err.message.startsWith('GPT provider status:')) {
            throw err;
          }
          // Only fall back to rawAnswerText if it is plain text, not an unparsed JSON envelope
          if (!rawAnswerText.startsWith('{') && !rawAnswerText.startsWith('[')) {
            extracted = { conversation: null, answer: rawAnswerText };
          }
        }
      }
    }

    const answer = extracted.answer;
    if (!answer) {
      throw new Error('GPT provider returned an empty answer.');
    }

    return {
      text: answer,
      model: extracted.conversation?.model || model || 'gpt-auto',
      tokensUsed: 0,
    };
  },
};
