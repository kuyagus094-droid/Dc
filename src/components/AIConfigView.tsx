import React, { useEffect, useState } from 'react';
import { CheckCircle2, FlaskConical, KeyRound, Save, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AIProviderConfig } from '../types';

interface AIConfigViewProps {
  token: string;
  providers: AIProviderConfig[];
  onProvidersUpdated: (providers: AIProviderConfig[]) => void;
  onUnauthorized: () => void;
}

const MODEL_SUGGESTIONS: Record<string, string[]> = {
  chatgpt_mcp: ['gpt-auto'],
  sacred_hasdata: ['gpt-auto'],
};

const SACRED_PERSONA_PRESETS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Taglish Companion',
    prompt:
      'You are Sacred AI, a friendly and natural Discord companion. Match the user’s language (Tagalog, Taglish, or English), keep replies conversational, helpful, and easy to read without sounding robotic.',
  },
  {
    label: 'Chill & Witty',
    prompt:
      'You are Sacred AI, a laid-back, witty Discord buddy with great humor. Keep answers clever, concise, and fun while still actually helping the user.',
  },
  {
    label: 'Community Host',
    prompt:
      'You are Sacred AI, the warm and welcoming community host of this Discord server. Greet members enthusiastically, answer server questions clearly, and keep the vibe positive.',
  },
  {
    label: 'Direct & Sharp',
    prompt:
      'You are Sacred AI, a sharp, direct, no-fluff assistant. Give straight-to-the-point answers with zero filler.',
  },
];

export const AIConfigView: React.FC<AIConfigViewProps> = ({
  token,
  providers,
  onProvidersUpdated,
  onUnauthorized,
}) => {
  const [selectedKey, setSelectedKey] = useState<string>(providers[0]?.provider_key || 'chatgpt_mcp');
  const current = providers.find((p) => p.provider_key === selectedKey) || providers[0];

  const [enabled, setEnabled] = useState(true);
  const [endpoint, setEndpoint] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [modelName, setModelName] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [maxTokens, setMaxTokens] = useState(1200);
  const [temperature, setTemperature] = useState(0.7);
  const [timeoutMs, setTimeoutMs] = useState(30000);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!current) return;
    setEnabled(current.enabled);
    setEndpoint(current.api_endpoint);
    setApiKeyInput('');
    setModelName(current.model_name);
    setSystemPrompt(current.system_prompt);
    setMaxTokens(current.max_tokens);
    setTemperature(current.temperature);
    setTimeoutMs(current.timeout_ms);
    setFeedback(null);
  }, [selectedKey, current?.updated_at]);

  if (!current) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const data = await apiRequest<{ provider: AIProviderConfig }>(
        `/api/ai/providers/${current.provider_key}`,
        {
          method: 'PUT',
          token,
          body: {
            enabled,
            api_endpoint: endpoint,
            api_key: apiKeyInput.trim() || undefined,
            model_name: modelName,
            system_prompt: systemPrompt,
            max_tokens: Number(maxTokens),
            temperature: Number(temperature),
            timeout_ms: Number(timeoutMs),
          },
          onUnauthorized,
        }
      );
      onProvidersUpdated(
        providers.map((p) => (p.provider_key === data.provider.provider_key ? data.provider : p))
      );
      setApiKeyInput('');
      setFeedback({ type: 'success', text: `Saved ${data.provider.display_name} configuration.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save provider.' });
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const data = await apiRequest<{ provider: AIProviderConfig }>(
        `/api/ai/providers/${current.provider_key}`,
        {
          method: 'PUT',
          token,
          body: { clear_api_key: true },
          onUnauthorized,
        }
      );
      onProvidersUpdated(
        providers.map((p) => (p.provider_key === data.provider.provider_key ? data.provider : p))
      );
      setFeedback({ type: 'success', text: `Cleared stored API key for ${data.provider.display_name}.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to clear API key.' });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setFeedback(null);
    try {
      const result = await apiRequest<{
        ok: boolean;
        model: string;
        latencyMs: number;
        preview: string;
      }>(`/api/ai/providers/${current.provider_key}/test`, {
        method: 'POST',
        token,
        onUnauthorized,
      });
      setFeedback({
        type: 'success',
        text: `Connected to ${result.model} in ${result.latencyMs}ms — "${result.preview}"`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Connection test failed.' });
    } finally {
      setTesting(false);
    }
  };

  const suggestions = MODEL_SUGGESTIONS[current.provider_key] || [];

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Provider Selector */}
      <div className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-2 sm:p-3 flex items-center gap-1.5 overflow-x-auto sm:flex-wrap">
        {providers.map((p) => {
          const active = p.provider_key === current.provider_key;
          return (
            <button
              key={p.provider_key}
              type="button"
              onClick={() => setSelectedKey(p.provider_key)}
              className={`min-h-[44px] px-3.5 sm:px-4 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2 ${
                active
                  ? 'bg-[#5865F2] text-white'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.05]'
              }`}
            >
              <span>{p.display_name}</span>
              <span className={`text-[11px] ${active ? 'text-white/80' : 'text-zinc-400'}`}>
                {p.enabled ? 'On' : 'Off'}
              </span>
            </button>
          );
        })}
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs flex items-start gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="break-words">{feedback.text}</span>
        </div>
      )}

      {/* Provider Form */}
      <form
        onSubmit={handleSave}
        className="bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl p-4 sm:p-6 space-y-5 sm:space-y-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4 pb-4 sm:pb-5 border-b border-zinc-100 dark:border-white/[0.06]">
          <div className="min-w-0">
            <h2 className="font-display font-bold text-lg">{current.display_name} Configuration</h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 break-words">
              {current.provider_key === 'sacred_hasdata'
                ? 'Used by /sacred command · Powered by HasData with image detection & personalized persona'
                : `Provider adapter: providers/${current.provider_key}.js · Keys remain encrypted on the server`}
            </p>
          </div>

          <label className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-2.5 cursor-pointer select-none shrink-0">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="w-4 h-4 accent-[#5865F2] rounded shrink-0"
            />
            <span className="text-sm font-medium">Enable {current.display_name}</span>
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Model Name
            </label>
            <input
              type="text"
              value={modelName}
              onChange={(e) => setModelName(e.target.value)}
              required
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
            />
            {suggestions.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-2">
                <span className="text-[11px] text-zinc-400">Presets:</span>
                {suggestions.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setModelName(m)}
                    className="py-1 text-[11px] font-mono text-[#5865F2] dark:text-[#7C88FF] hover:underline cursor-pointer"
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              API Endpoint
            </label>
            <input
              type="url"
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
              required
              disabled={current.provider_key === 'gemini'}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono text-sm disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
            />
          </div>

          <div className="lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 inline-flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-zinc-400" />
                <span>Server-Side API Key</span>
              </label>
              <span className="text-xs text-zinc-500 dark:text-zinc-400 font-mono">
                {current.has_api_key
                  ? `Stored in vault (${current.api_key_hint})`
                  : current.env_key_available
                    ? current.provider_key === 'sacred_hasdata'
                      ? 'Sharing GPT HasData key / env secret'
                      : 'Using environment secret'
                    : 'Not configured'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                autoComplete="off"
                placeholder={
                  current.has_api_key
                    ? 'Leave blank to keep existing key, or paste new key'
                    : current.provider_key === 'sacred_hasdata'
                      ? 'Optional — shares your GPT HasData key if left blank'
                      : current.provider_key === 'chatgpt_mcp'
                        ? 'Paste your GPT API key (stored encrypted server-side)'
                        : 'Paste API key (stored encrypted server-side)'
                }
                className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
              />
              {current.has_api_key && (
                <button
                  type="button"
                  onClick={handleClearKey}
                  disabled={saving}
                  aria-label="Remove stored API key"
                  title="Remove stored API key"
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-red-50 dark:hover:bg-red-950/50 text-zinc-500 hover:text-red-600 transition-colors shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
            {current.provider_key === 'chatgpt_mcp' && (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1.5">
                Connects to the HasData GPT endpoint with web search support — no OpenAI billing account required.
              </p>
            )}
            {current.provider_key === 'sacred_hasdata' && (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1.5">
                Powered by HasData. Automatically shares your saved GPT HasData key (or <code className="font-mono">HASDATA_API_KEY</code>) unless you enter a separate key here.
              </p>
            )}
          </div>

          <div className="lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {current.provider_key === 'sacred_hasdata'
                  ? 'Personalized Persona & System Instructions'
                  : 'System Prompt'}
              </label>
              {current.provider_key === 'sacred_hasdata' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-zinc-400 mr-1">Presets:</span>
                  {SACRED_PERSONA_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setSystemPrompt(preset.prompt)}
                      className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-white/[0.06] hover:bg-[#5865F2]/15 text-[11px] font-medium text-[#5865F2] dark:text-[#7C88FF] transition-colors cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <textarea
              rows={4}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder={
                current.provider_key === 'sacred_hasdata'
                  ? 'Describe Sacred AI’s custom personality, tone, language (e.g. Taglish), rules, or how it should address you...'
                  : undefined
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Maximum Response Length (tokens)
            </label>
            <input
              type="number"
              min={64}
              max={32000}
              value={maxTokens}
              onChange={(e) => setMaxTokens(Number(e.target.value))}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono tabular-nums text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Temperature ({temperature.toFixed(1)})
              </label>
              <input
                type="range"
                min={0}
                max={2}
                step={0.1}
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                className="w-full min-h-[44px] accent-[#5865F2]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Timeout (ms)
              </label>
              <input
                type="number"
                min={3000}
                max={120000}
                step={1000}
                value={timeoutMs}
                onChange={(e) => setTimeoutMs(Number(e.target.value))}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] font-mono tabular-nums text-sm focus:outline-none focus:ring-2 focus:ring-[#5865F2]/40 focus:border-[#5865F2]"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 min-[420px]:flex min-[420px]:flex-wrap items-center justify-end gap-2.5 sm:gap-3 pt-4 border-t border-zinc-100 dark:border-white/[0.06]">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing || saving}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-50 dark:hover:bg-white/[0.04] text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FlaskConical className="w-4 h-4 text-[#5865F2] dark:text-[#7C88FF]" />
            <span>{testing ? 'Testing...' : 'Test Connection'}</span>
          </button>

          <button
            type="submit"
            disabled={saving || testing}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save Provider'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
