export type NavSection =
  | 'dashboard'
  | 'messenger'
  | 'commands'
  | 'ai'
  | 'settings'
  | 'moderation'
  | 'logs'
  | 'account'
  | 'docs';

export type BotConnectionState = 'offline' | 'connecting' | 'online' | 'reconnecting' | 'error';

export interface BotConfig {
  bot_name: string;
  prefix: string;
  allow_no_prefix: boolean;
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
  welcome_video_url: string;
  status_text: string;
  admin_user_ids: string;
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
  admin_only: boolean;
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

export interface ModerationRulesConfig {
  enabled: boolean;
  profanity_enabled: boolean;
  max_warnings: number;
  first_mute_minutes: number;
  repeat_mute_minutes: number;
  banned_words: string[];
  ai_profanity_check: boolean;
  nsfw_image_enabled: boolean;
  nsfw_action: 'ban' | 'timeout' | 'delete';
  mod_log_channel_id: string;
  exempt_admins: boolean;
  rules_title: string;
  rules_description: string;
  updated_at: string;
}

export interface ModerationStrike {
  guild_id: string;
  user_id: string;
  user_tag: string;
  guild_name: string;
  warnings: number;
  mute_count: number;
  last_muted_until: string;
  last_reason: string;
  updated_at: string;
}

export interface ModerationIncident {
  id: number;
  guild_id: string;
  guild_name: string;
  channel_id: string;
  channel_name: string;
  user_id: string;
  user_tag: string;
  rule_type: 'profanity' | 'nsfw_image';
  action_taken: string;
  warnings_after: number;
  mute_minutes: number;
  matched_term: string;
  reason: string;
  message_excerpt: string;
  created_at: string;
}

export interface GuildModerationPermissionStatus {
  guildId: string;
  guildName: string;
  manageMessages: boolean;
  moderateMembers: boolean;
  banMembers: boolean;
  administrator: boolean;
  botRoleName: string;
  botRolePosition: number;
  highestServerRoleName: string;
  highestServerRolePosition: number;
}
