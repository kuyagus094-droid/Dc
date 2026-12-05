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

function encodedByteLength(str) {
  return encodeURIComponent(str || '').length;
}

function truncateToEncodedBytes(str, maxBytes) {
  const clean = String(str || '');
  if (maxBytes <= 0 || !clean) return '';
  if (encodedByteLength(clean) <= maxBytes) return clean;

  let lo = 0;
  let hi = clean.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    let candidate = clean.slice(0, mid);
    // Avoid splitting a UTF-16 surrogate pair
    const lastCode = candidate.charCodeAt(candidate.length - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      candidate = candidate.slice(0, -1);
    }
    if (encodedByteLength(candidate) <= maxBytes) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  let result = clean.slice(0, lo);
  const lastCode = result.charCodeAt(result.length - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    result = result.slice(0, -1);
  }
  return result.trim();
}

function compactSystemPrompt(rawSystemPrompt, maxEncodedBytes) {
  const trimmed = String(rawSystemPrompt || '').trim();
  if (!trimmed || maxEncodedBytes <= 40) return '';

  const normalized = trimmed
    .replace(/\r\n/g, '\n')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*/g, '')
    .replace(/\n{2,}/g, '\n')
    .trim();

  if (encodedByteLength(normalized) <= maxEncodedBytes) {
    return normalized;
  }

  // Extract high-signal lines (identity, language, core directives) when systemPrompt is large
  const lines = normalized
    .split('\n')
    .map((l) => l.replace(/^[-•*]\s+/, '').trim())
    .filter(Boolean);

  const selected = [];
  const seen = new Set();
  const pushLine = (line) => {
    if (!line || seen.has(line)) return;
    seen.add(line);
    selected.push(line);
  };

  // Opening identity lines
  for (const line of lines.slice(0, 8)) {
    pushLine(line);
  }
  // High-signal persona, language, and safety rules
  for (const line of lines) {
    if (/never\s+(introduce|say|claim|mention|fabricate|pretend)|identity|tagalog|taglish|english|sacred\s+(ai|team)/i.test(line)) {
      pushLine(line);
    }
  }
  // Closing directive lines
  for (const line of lines.slice(-4)) {
    pushLine(line);
  }

  const condensed = selected.join(' ');
  if (encodedByteLength(condensed) <= maxEncodedBytes) {
    return condensed;
  }
  return truncateToEncodedBytes(condensed, maxEncodedBytes);
}

function buildStatelessPrompt({ systemPrompt, history, prompt, maxEncodedBytes = 2350 }) {
  const cleanPrompt = String(prompt || '').trim();
  const userPrefix = 'User:\n';
  const userPrefixBytes = encodedByteLength(userPrefix);

  const sysBudgetMax = Math.min(900, Math.floor(maxEncodedBytes * 0.42));
  const minUserReserved = Math.min(
    encodedByteLength(cleanPrompt) + userPrefixBytes,
    Math.max(400, maxEncodedBytes - sysBudgetMax - 60)
  );

  const availableForSys = Math.max(0, maxEncodedBytes - minUserReserved - 40);
  const compactSys = compactSystemPrompt(systemPrompt, Math.min(sysBudgetMax, availableForSys));
  const sysBlock = compactSys ? `System: ${compactSys}` : '';
  const sysBytes = sysBlock ? encodedByteLength(`${sysBlock}\n\n`) : 0;

  const remainingForUserAndHistory = Math.max(200, maxEncodedBytes - sysBytes);
  const fittedUserText = truncateToEncodedBytes(
    cleanPrompt,
    Math.max(150, remainingForUserAndHistory - userPrefixBytes)
  );
  const userBlock = sysBlock ? `${userPrefix}${fittedUserText}` : fittedUserText;
  const baseBytes = sysBytes + encodedByteLength(userBlock);

  let historyBlock = '';
  const historyBudget = maxEncodedBytes - baseBytes - 32;
  if (historyBudget > 140 && Array.isArray(history) && history.length > 0) {
    const recent = history.slice(-4);
    const chosen = [];
    let usedBytes = encodedByteLength('Recent:\n');
    // Walk newest-to-oldest within budget
    for (let i = recent.length - 1; i >= 0; i -= 1) {
      const m = recent[i];
      const speaker = m.role === 'assistant' ? 'A' : 'U';
      const snippet = String(m.content || '').replace(/\s+/g, ' ').trim();
      if (!snippet) continue;
      const line = `${speaker}: ${truncateToEncodedBytes(snippet, 220)}`;
      const lineBytes = encodedByteLength(`${line}\n`);
      if (usedBytes + lineBytes > historyBudget) break;
      chosen.unshift(line);
      usedBytes += lineBytes;
    }
    if (chosen.length > 0) {
      historyBlock = `Recent:\n${chosen.join('\n')}`;
    }
  }

  const sections = [sysBlock, historyBlock, userBlock].filter(Boolean);
  const combined = sections.join('\n\n');
  if (encodedByteLength(combined) <= maxEncodedBytes) {
    return combined;
  }
  return truncateToEncodedBytes(combined, maxEncodedBytes);
}

function stripHtmlError(rawText) {
  return String(rawText || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isUriTooLargeError(status, messageText) {
  return (
    status === 414 ||
    /\b414\b/.test(messageText || '') ||
    /request-uri too large|uri too large/i.test(messageText || '')
  );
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

async function executeMcpPrompt({ targetUrl, apiKey, effectivePrompt, timeoutMs }) {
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
    apiKey,
    body: callPayload,
    timeoutMs,
  });

  if (
    !response.ok &&
    response.status !== 401 &&
    response.status !== 403 &&
    response.status !== 414 &&
    (!rpc || /session|initialize/i.test(JSON.stringify(rpc)))
  ) {
    const initRes = await callMcpJsonRpc({
      endpoint: targetUrl,
      apiKey,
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
        apiKey,
        sessionId: initRes.sessionId,
        body: { jsonrpc: '2.0', method: 'notifications/initialized', params: {} },
        timeoutMs,
      }).catch(() => {});

      const retry = await callMcpJsonRpc({
        endpoint: targetUrl,
        apiKey,
        sessionId: initRes.sessionId,
        body: callPayload,
        timeoutMs,
      });
      response = retry.response;
      rpc = retry.rpc;
      rawText = retry.rawText;
    }
  }

  return { response, rpc, rawText };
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

    // HasData's ChatGPT MCP endpoint forwards prompts over HTTP GET, so stay under nginx URI limits
    const uriBudgets = [2350, 1550, 980, 620];
    let response;
    let rpc;
    let rawText = '';

    for (let i = 0; i < uriBudgets.length; i += 1) {
      const effectivePrompt = buildStatelessPrompt({
        systemPrompt,
        history,
        prompt,
        maxEncodedBytes: uriBudgets[i],
      });

      const attempt = await executeMcpPrompt({
        targetUrl,
        apiKey: resolvedKey,
        effectivePrompt,
        timeoutMs,
      });

      response = attempt.response;
      rpc = attempt.rpc;
      rawText = attempt.rawText;

      const errMsgCandidate =
        rpc?.error?.message ||
        (Array.isArray(rpc?.result?.content)
          ? rpc.result.content.map((c) => c?.text || '').join(' ')
          : '') ||
        rawText;

      if (i < uriBudgets.length - 1 && isUriTooLargeError(response.status, errMsgCandidate)) {
        continue;
      }
      break;
    }

    if (rpc?.error?.message) {
      throw new Error(stripHtmlError(rpc.error.message).slice(0, 320));
    }

    const result = rpc?.result;
    if (result?.isError) {
      const errText = Array.isArray(result.content)
        ? result.content.map((c) => c?.text || '').filter(Boolean).join('\n')
        : '';
      throw new Error(
        stripHtmlError(errText).slice(0, 320) || `GPT provider returned an error (HTTP ${response.status}).`
      );
    }

    if (!response.ok && !result) {
      const cleanErr = stripHtmlError(rawText).slice(0, 240);
      throw new Error(`GPT provider returned HTTP ${response.status}: ${cleanErr}`);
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
          if (!rawAnswerText.startsWith('{') && !rawAnswerText.startsWith('[')) {
            extracted = { conversation: null, answer: rawAnswerText };
          }
        }
      }
    }

    const answer = cleanChatGptMarkup(extracted.answer);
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

function cleanChatGptMarkup(rawText) {
  const input = String(rawText || '').replace(/\r\n/g, '\n');
  if (!input.trim()) return '';

  // Remove hidden ChatGPT private-use citation markers (e.g. citeturn0search0)
  const withoutHiddenCites = input
    .replace(/\uE200[\s\S]*?\uE201/g, '')
    .replace(/[\uE200-\uE20F]/g, '');

  // Strip standalone directive fence lines like `:::writing{variant="document" ...}` and `:::`
  // while preserving anything inside triple-backtick code blocks.
  const lines = withoutHiddenCites.split('\n');
  const cleanedLines = [];
  let inCodeBlock = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      inCodeBlock = !inCodeBlock;
      cleanedLines.push(line);
      continue;
    }

    if (!inCodeBlock) {
      // Opening directive e.g. `:::writing{variant="document" title="..." id="58321"}` or `:::canvas`
      if (/^:{3,}\s*[a-zA-Z][a-zA-Z0-9_-]*\s*(\{.*\})?\s*$/.test(trimmed)) {
        continue;
      }
      // Closing directive `:::`
      if (/^:{3,}\s*$/.test(trimmed)) {
        continue;
      }
    }

    cleanedLines.push(line);
  }

  return cleanedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
