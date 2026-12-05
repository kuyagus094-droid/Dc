import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Eraser,
  ImagePlus,
  MessageSquarePlus,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { apiRequest } from '../lib/api';
import type { AIProviderConfig, ChatMessage, Conversation } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface MessengerViewProps {
  token: string;
  socket: Socket | null;
  providers: AIProviderConfig[];
  defaultProvider: string;
  onUnauthorized: () => void;
}

function formatTime(isoOrSqlite: string): string {
  if (!isoOrSqlite) return '';
  const date = new Date(isoOrSqlite.includes('T') ? isoOrSqlite : `${isoOrSqlite.replace(' ', 'T')}Z`);
  if (Number.isNaN(date.getTime())) return isoOrSqlite.slice(11, 16);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const MessengerView: React.FC<MessengerViewProps> = ({
  token,
  socket,
  providers,
  defaultProvider,
  onUnauthorized,
}) => {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProvider, setSelectedProvider] = useState(
    defaultProvider && defaultProvider !== 'gemini' ? defaultProvider : providers[0]?.provider_key || 'chatgpt_mcp'
  );
  const [input, setInput] = useState('');
  const [attachedImages, setAttachedImages] = useState<
    Array<{ id: string; dataUrl: string; mimeType: string; filename: string }>
  >([]);
  const [sending, setSending] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [mobileShowChat, setMobileShowChat] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadConversations = async (selectFirstIfNone = true) => {
    try {
      const data = await apiRequest<{ conversations: Conversation[] }>('/api/ai/conversations?source=web', {
        token,
        onUnauthorized,
      });
      setConversations(data.conversations);
      if (selectFirstIfNone && !activeConvId && data.conversations.length > 0) {
        setActiveConvId(data.conversations[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load conversations.');
    }
  };

  const loadMessages = async (convId: string) => {
    try {
      const data = await apiRequest<{ messages: ChatMessage[] }>(`/api/ai/conversations/${convId}/messages`, {
        token,
        onUnauthorized,
      });
      setMessages(data.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load messages.');
    }
  };

  useEffect(() => {
    loadConversations(true);
  }, []);

  useEffect(() => {
    setSelectedProvider(
      defaultProvider && defaultProvider !== 'gemini' ? defaultProvider : providers[0]?.provider_key || 'chatgpt_mcp'
    );
  }, [defaultProvider, providers]);

  useEffect(() => {
    if (activeConvId) {
      loadMessages(activeConvId);
    } else {
      setMessages([]);
    }
  }, [activeConvId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  useEffect(() => {
    if (!socket) return;
    const onTyping = (payload: { conversationId: string | null; typing: boolean }) => {
      if (!payload.conversationId || payload.conversationId === activeConvId) {
        setIsTyping(payload.typing);
      }
    };
    socket.on('chat:typing', onTyping);
    return () => {
      socket.off('chat:typing', onTyping);
    };
  }, [socket, activeConvId]);

  const handleNewConversation = async () => {
    setError('');
    try {
      const data = await apiRequest<{ conversation: Conversation }>('/api/ai/conversations', {
        method: 'POST',
        token,
        body: { title: 'New Conversation' },
        onUnauthorized,
      });
      setConversations((prev) => [data.conversation, ...prev]);
      setActiveConvId(data.conversation.id);
      setMessages([]);
      setMobileShowChat(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start conversation.');
    }
  };

  const handleClearConversation = async () => {
    if (!activeConvId) return;
    setError('');
    try {
      await apiRequest(`/api/ai/conversations/${activeConvId}/clear`, {
        method: 'POST',
        token,
        onUnauthorized,
      });
      setMessages([]);
      loadConversations(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear conversation.');
    }
  };

  const handleDeleteConversation = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await apiRequest(`/api/ai/conversations/${id}`, {
        method: 'DELETE',
        token,
        onUnauthorized,
      });
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConvId === id) {
        setActiveConvId(null);
        setMessages([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete conversation.');
    }
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    });
  };

  const handlePickImages = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    for (const file of files.slice(0, Math.max(0, 3 - attachedImages.length))) {
      if (!file.type.startsWith('image/')) {
        setError('Only image files (PNG, JPG, WebP, GIF) can be attached.');
        continue;
      }
      if (file.size > 9 * 1024 * 1024) {
        setError('Attached image must be smaller than 9 MB.');
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setAttachedImages((prev) => [
            ...prev.slice(0, 2),
            {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              dataUrl: reader.result as string,
              mimeType: file.type || 'image/jpeg',
              filename: file.name || 'image.png',
            },
          ]);
        }
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawPrompt = input.trim();
    const imagesToSend = attachedImages;
    if ((!rawPrompt && imagesToSend.length === 0) || sending) return;

    const prompt = rawPrompt || 'Identify and describe everything visible in this attached image clearly.';
    const displayContent =
      imagesToSend.length > 0
        ? `[${imagesToSend.length} image${imagesToSend.length > 1 ? 's' : ''} attached]\n${prompt}`
        : prompt;

    setError('');
    setInput('');
    setAttachedImages([]);
    setSending(true);
    setIsTyping(true);

    const optimisticUserMsg: ChatMessage = {
      id: `temp-${Date.now()}`,
      conversation_id: activeConvId || 'pending',
      role: 'user',
      content: displayContent,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    const handleReplyResult = (result: {
      conversationId: string;
      userMessageId: string;
      assistantMessageId: string;
      reply: string;
      provider: string;
      model: string;
      latencyMs: number;
      createdAt: string;
    }) => {
      setActiveConvId(result.conversationId);
      setMessages((prev) => {
        const filtered = prev.filter((m) => m.id !== optimisticUserMsg.id);
        return [
          ...filtered,
          { ...optimisticUserMsg, id: result.userMessageId, conversation_id: result.conversationId },
          {
            id: result.assistantMessageId,
            conversation_id: result.conversationId,
            role: 'assistant',
            content: result.reply,
            provider: result.provider,
            model: result.model,
            latency_ms: result.latencyMs,
            created_at: result.createdAt,
          },
        ];
      });
      loadConversations(false);
    };

    const imagePayload = imagesToSend.map((img) => ({
      base64: img.dataUrl,
      mimeType: img.mimeType,
      filename: img.filename,
    }));

    try {
      if (socket && socket.connected && imagePayload.length === 0) {
        await new Promise<void>((resolve, reject) => {
          socket.emit(
            'chat:send',
            { conversationId: activeConvId || undefined, prompt, provider: selectedProvider },
            (res: { ok?: boolean; error?: string; result?: Parameters<typeof handleReplyResult>[0] }) => {
              if (res?.error) {
                reject(new Error(res.error));
                return;
              }
              if (res?.result) {
                handleReplyResult(res.result);
              }
              resolve();
            }
          );
        });
      } else {
        const result = await apiRequest<Parameters<typeof handleReplyResult>[0]>('/api/ai/chat', {
          method: 'POST',
          token,
          body: {
            conversationId: activeConvId || undefined,
            prompt,
            images: imagePayload.length > 0 ? imagePayload : undefined,
            provider: selectedProvider,
          },
          onUnauthorized,
        });
        handleReplyResult(result);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI request failed.');
    } finally {
      setSending(false);
      setIsTyping(false);
    }
  };

  const filteredConversations = conversations.filter((c) =>
    c.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (c.last_message || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  const activeConv = conversations.find((c) => c.id === activeConvId);
  const providerOptions = providers.filter((p) => p.provider_key !== 'gemini');
  const activeProviderMeta = providerOptions.find((p) => p.provider_key === selectedProvider);

  return (
    <div className="h-[calc(100dvh-5.5rem)] sm:h-[calc(100dvh-6.75rem)] lg:h-[calc(100dvh-7.25rem)] min-h-[420px] bg-white dark:bg-[#14161A] border border-zinc-200/80 dark:border-white/[0.06] rounded-2xl overflow-hidden flex min-w-0">
      {/* Left Conversation List (Messenger Threads) */}
      <aside
        className={`w-full md:w-[clamp(250px,28%,330px)] border-r border-zinc-200/80 dark:border-white/[0.06] flex flex-col shrink-0 min-w-0 ${
          mobileShowChat ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="p-3.5 sm:p-4 border-b border-zinc-200/80 dark:border-white/[0.06] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display font-bold text-lg">Chats</h2>
            <button
              type="button"
              onClick={handleNewConversation}
              title="New Conversation"
              aria-label="New Conversation"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-zinc-100 hover:bg-zinc-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
            >
              <MessageSquarePlus className="w-4 h-4" />
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search conversations..."
              className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl bg-zinc-100 dark:bg-[#0D0E11] border border-transparent focus:border-[#5865F2] text-sm placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#5865F2]/30"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredConversations.length === 0 ? (
            <div className="p-6 text-center text-xs text-zinc-500 dark:text-zinc-400 space-y-2">
              <p>No web conversations yet.</p>
              <button
                type="button"
                onClick={handleNewConversation}
                className="min-h-[40px] px-3 text-[#5865F2] dark:text-[#7C88FF] font-medium hover:underline cursor-pointer"
              >
                Start your first chat
              </button>
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const selected = conv.id === activeConvId;
              return (
                <div
                  key={conv.id}
                  onClick={() => {
                    setActiveConvId(conv.id);
                    setMobileShowChat(true);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      setActiveConvId(conv.id);
                      setMobileShowChat(true);
                    }
                  }}
                  className={`group flex items-center gap-3 p-2.5 sm:p-3 rounded-xl cursor-pointer transition-colors min-w-0 ${
                    selected
                      ? 'bg-[#5865F2]/12 dark:bg-[#5865F2]/20'
                      : 'hover:bg-zinc-100 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <img
                    src="/src/assets/images/sacred_bot_avatar_1796389500584.jpg"
                    alt="AI Assistant"
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-full object-cover shrink-0 border border-zinc-200 dark:border-white/[0.08]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium truncate text-zinc-900 dark:text-zinc-100">
                        {conv.title}
                      </p>
                      <span className="text-[11px] font-mono tabular-nums text-zinc-400 shrink-0">
                        {formatTime(conv.updated_at)}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                      {conv.last_message || 'Empty thread'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteConversation(conv.id, e)}
                    aria-label="Delete conversation"
                    className="opacity-100 md:opacity-0 md:group-hover:opacity-100 min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-red-100 dark:hover:bg-red-950/60 text-zinc-400 hover:text-red-600 transition-all cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Chat Thread */}
      <section className={`flex-1 flex flex-col min-w-0 ${mobileShowChat ? 'flex' : 'hidden md:flex'}`}>
        {/* Thread Top Bar */}
        <div className="px-3 sm:px-4 py-2.5 sm:py-3 border-b border-zinc-200/80 dark:border-white/[0.06] flex items-center justify-between gap-2 sm:gap-3 min-w-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileShowChat(false)}
              className="md:hidden min-h-[42px] min-w-[42px] -ml-1 flex items-center justify-center rounded-xl hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer shrink-0"
              aria-label="Back to chats"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <img
              src="/src/assets/images/sacred_bot_avatar_1796389500584.jpg"
              alt="Sacred AI"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover shrink-0 border border-zinc-200 dark:border-white/[0.08]"
            />
            <div className="min-w-0">
              <h3 className="font-display font-semibold text-sm truncate">
                {activeConv?.title || 'Sacred AI Assistant'}
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                {activeProviderMeta?.display_name || selectedProvider} · {activeProviderMeta?.model_name || 'Model'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <select
              value={selectedProvider}
              onChange={(e) => setSelectedProvider(e.target.value)}
              aria-label="Select AI Provider"
              className="max-w-[125px] sm:max-w-[200px] min-h-[40px] px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-[#0D0E11] border border-zinc-200 dark:border-white/[0.08] text-xs font-medium truncate focus:outline-none focus:border-[#5865F2]"
            >
              {providerOptions.map((p) => (
                <option key={p.provider_key} value={p.provider_key} disabled={!p.enabled}>
                  {p.display_name} {!p.enabled ? '(Disabled)' : ''}
                </option>
              ))}
            </select>

            {activeConvId && (
              <button
                type="button"
                onClick={handleClearConversation}
                aria-label="Clear conversation"
                className="min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-100 dark:hover:bg-white/[0.05] text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            )}
          </div>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 sm:py-5 space-y-4 min-w-0">
          {messages.length === 0 && !isTyping && (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-3 px-2">
              <img
                src="/src/assets/images/sacred_bot_avatar_1796389500584.jpg"
                alt="Sacred AI"
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-2xl object-cover border border-zinc-200 dark:border-white/[0.08]"
              />
              <h4 className="font-display font-semibold text-base">Message your Sacred AI Assistant</h4>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                Web Messenger threads are isolated from Discord channel histories while sharing your active AI provider, model, and system instructions.
              </p>
            </div>
          )}

          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex items-end gap-2 sm:gap-2.5 min-w-0 ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                {!isUser && (
                  <img
                    src="/src/assets/images/sacred_bot_avatar_1796389500584.jpg"
                    alt="AI"
                    referrerPolicy="no-referrer"
                    className="w-7 h-7 rounded-full object-cover shrink-0 mb-5 border border-zinc-200 dark:border-white/[0.08]"
                  />
                )}

                <div className={`max-w-[88%] sm:max-w-[74%] lg:max-w-[68%] min-w-0 flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-full min-w-0 px-3.5 sm:px-4 py-2.5 rounded-2xl ${
                      isUser
                        ? 'bg-[#5865F2] text-white rounded-br-sm'
                        : 'bg-zinc-100 dark:bg-[#1B1D22] text-zinc-900 dark:text-zinc-100 rounded-bl-sm'
                    }`}
                  >
                    <MarkdownRenderer content={msg.content} isUserBubble={isUser} />
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 px-1 text-[11px] text-zinc-400">
                    <span className="font-mono tabular-nums">{formatTime(msg.created_at)}</span>
                    {!isUser && msg.model && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate max-w-[140px] sm:max-w-none">{msg.model}</span>
                      </>
                    )}
                    {!isUser && msg.latency_ms ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{msg.latency_ms}ms</span>
                      </>
                    ) : null}
                    {!isUser && (
                      <button
                        type="button"
                        onClick={() => handleCopy(msg.id, msg.content)}
                        className="inline-flex items-center gap-1 hover:text-zinc-700 dark:hover:text-zinc-200 transition-colors cursor-pointer ml-1 py-0.5"
                      >
                        {copiedId === msg.id ? (
                          <Check className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {isTyping && (
            <div className="flex items-end gap-2.5">
              <img
                src="/src/assets/images/sacred_bot_avatar_1796389500584.jpg"
                alt="AI Typing"
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded-full object-cover shrink-0 border border-zinc-200 dark:border-white/[0.08]"
              />
              <div className="px-4 py-3 rounded-2xl rounded-bl-sm bg-zinc-100 dark:bg-[#1B1D22] flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-zinc-400 typing-dot-1" />
                <span className="w-2 h-2 rounded-full bg-zinc-400 typing-dot-2" />
                <span className="w-2 h-2 rounded-full bg-zinc-400 typing-dot-3" />
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {error && (
          <div className="mx-3 sm:mx-4 mb-2 px-3.5 py-2 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {/* Pending Attached Image Previews */}
        {attachedImages.length > 0 && (
          <div className="px-3 sm:px-4 pt-2.5 flex flex-wrap items-center gap-2 border-t border-zinc-200/80 dark:border-white/[0.06]">
            {attachedImages.map((img) => (
              <div
                key={img.id}
                className="relative group w-16 h-16 rounded-xl overflow-hidden border border-zinc-200 dark:border-white/[0.1] bg-zinc-100 dark:bg-[#0D0E11]"
              >
                <img src={img.dataUrl} alt={img.filename} className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => setAttachedImages((prev) => prev.filter((item) => item.id !== img.id))}
                  aria-label="Remove attached image"
                  className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSend}
          className="p-2.5 sm:p-4 border-t border-zinc-200/80 dark:border-white/[0.06] flex items-end gap-2 sm:gap-2.5 shrink-0"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            onChange={handlePickImages}
            className="sr-only"
          />
          <button
            type="button"
            disabled={sending || attachedImages.length >= 3}
            onClick={() => fileInputRef.current?.click()}
            title="Attach image"
            aria-label="Attach image"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-2xl border border-zinc-200 dark:border-white/[0.08] hover:bg-zinc-100 dark:hover:bg-white/[0.06] disabled:opacity-45 text-zinc-600 dark:text-zinc-300 transition-colors shrink-0 cursor-pointer"
          >
            <ImagePlus className="w-4 h-4" />
          </button>
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend(e);
              }
            }}
            placeholder={attachedImages.length > 0 ? 'Ask about the attached image...' : 'Message Sacred AI...'}
            className="flex-1 min-w-0 min-h-[44px] resize-none px-4 py-2.5 rounded-2xl bg-zinc-100 dark:bg-[#0D0E11] border border-zinc-200/60 dark:border-white/[0.08] focus:border-[#5865F2] text-sm focus:outline-none max-h-32"
          />
          <button
            type="submit"
            disabled={sending || (!input.trim() && attachedImages.length === 0)}
            aria-label="Send message"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-2xl bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-45 text-white transition-colors shrink-0 cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </section>
    </div>
  );
};
