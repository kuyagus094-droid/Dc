export type NavSection =
  | 'dashboard'
  | 'messenger'
  | 'commands'
  | 'ai'
  | 'settings'
  | 'logs'
  | 'account'
  | 'docs';

export type BotConnectionState = 'offline' | 'connecting' | 'online' | 'reconnecting' | 'error';

export interface BotConfig {
  bot_name: string;
  prefix: string;
  application_id: string;
  ai_provider: string;
  auto_reconnect: boolean;
  respond_to_mentions: boolean;
  message_content_intent: boolean;
  server_members_intent: boolean;
  welcome_enabled: boolean;
  welcome_channel_id: string;
  welcome_message: string;
  welcome_dm_enabled: boolean;
  status_text: string;
  has_token: boolean;
  token_source: 'vault' | 'env' | 'none';
  token_hint: string;
  updated_at: string;
}

export interface BotStatus {
  status: BotConnectionState;
  connected: boolean;
  lastError: string;
  botUsername: string;
  botTag: string;
  botId: string;
  botAvatarUrl: string;
  ping: number;
  uptimeMs: number;
  guildCount: number;
  userCount: number;
  commandCount: number;
  activeCommandCount: number;
  config: BotConfig;
}

export interface CommandSummary {
  name: string;
  filename: string;
  description: string;
  aliases: string[];
  usage: string;
  category: string;
  enabled: boolean;
  usage_count: number;
  last_used_at: string | null;
}

export interface AIProviderConfig {
  provider_key: string;
  display_name: string;
  enabled: boolean;
  api_endpoint: string;
  has_api_key: boolean;
  api_key_hint: string;
  env_key_available: boolean;
  model_name: string;
  system_prompt: string;
  max_tokens: number;
  temperature: number;
  timeout_ms: number;
  updated_at: string;
}

export interface Conversation {
  id: string;
  title: string;
  source: 'web' | 'discord';
  channel_or_user_id: string;
  created_at: string;
  updated_at: string;
  last_message?: string | null;
  message_count?: number;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  provider?: string;
  model?: string;
  latency_ms?: number;
  created_at: string;
}

export interface ActivityLog {
  id: number;
  level: 'info' | 'success' | 'warn' | 'error';
  category: 'bot' | 'command' | 'ai' | 'auth' | 'system';
  message: string;
  details: string;
  created_at: string;
}
