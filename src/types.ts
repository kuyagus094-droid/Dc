export type NavSection =
  | 'dashboard'
  | 'messenger'
  | 'commands'
  | 'ai'
  | 'settings'
  | 'moderation'
  | 'community'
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
  nsfw_action: 'ban' | 'mute_then_ban' | 'timeout' | 'delete';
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

export interface LevelConfig {
  enabled: boolean;
  xp_min: number;
  xp_max: number;
  cooldown_sec: number;
  announce_levelup: boolean;
  announce_channel_id: string;
  levelup_message: string;
}

export interface UserLevelEntry {
  guild_id: string;
  user_id: string;
  user_tag: string;
  guild_name: string;
  avatar_url: string;
  xp: number;
  level: number;
  messages_count: number;
  next_level_xp: number;
  current_level_xp: number;
  rank: number;
}

export interface LevelRoleReward {
  id: number;
  guild_id: string;
  level: number;
  role_id: string;
  role_name: string;
}

export interface GiveawayItem {
  id: string;
  guild_id: string;
  guild_name: string;
  channel_id: string;
  message_id: string;
  prize: string;
  description: string;
  winner_count: number;
  host_tag: string;
  ends_at: string;
  status: 'active' | 'ended';
  winners: Array<{ user_id: string; user_tag: string }>;
  entry_count: number;
  created_at: string;
}

export interface RolePanelButtonSpec {
  role_id: string;
  label: string;
  emoji?: string;
  style?: 'primary' | 'secondary' | 'success' | 'danger';
}

export interface RolePanelItem {
  id: string;
  guild_id: string;
  guild_name: string;
  channel_id: string;
  message_id: string;
  title: string;
  description: string;
  roles: RolePanelButtonSpec[];
  created_at: string;
}

export interface TicketConfig {
  enabled: boolean;
  category_id: string;
  support_role_id: string;
  panel_title: string;
  panel_description: string;
  welcome_message: string;
}

export interface TicketItem {
  id: string;
  guild_id: string;
  guild_name: string;
  channel_id: string;
  channel_name: string;
  user_id: string;
  user_tag: string;
  subject: string;
  status: 'open' | 'closed';
  closed_by: string;
  transcript: string;
  created_at: string;
  closed_at: string;
}

export interface SecurityShieldConfig {
  antispam_enabled: boolean;
  spam_max_messages: number;
  spam_window_sec: number;
  spam_mute_minutes: number;
  antilink_enabled: boolean;
  block_invites: boolean;
  block_all_links: boolean;
  allowed_domains: string;
  raid_protection_enabled: boolean;
  raid_join_threshold: number;
  raid_window_sec: number;
  raid_action: 'alert' | 'timeout' | 'kick';
  raid_mode_active: boolean;
  raid_alert_channel_id: string;
}

export interface GuildMetadataItem {
  guildId: string;
  guildName: string;
  channels: Array<{ id: string; name: string }>;
  categories: Array<{ id: string; name: string }>;
  roles: Array<{ id: string; name: string; color: string; assignable: boolean }>;
}

export interface StrangerConfig {
  enabled: boolean;
  filter_profanity: boolean;
  block_links: boolean;
  panel_title: string;
  panel_description: string;
}

export interface StrangerStats {
  waitingCount: number;
  activePairs: number;
  totalSessions: number;
  totalMessages: number;
}

export interface ConfessionConfig {
  enabled: boolean;
  channel_id: string;
  require_approval: boolean;
  mod_channel_id: string;
  filter_profanity: boolean;
  counter: number;
}

export interface ConfessionItem {
  id: string;
  number: number;
  guild_id: string;
  channel_id: string;
  message_id: string;
  content: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
}

export interface AfkUserItem {
  guild_id: string;
  user_id: string;
  user_tag: string;
  reason: string;
  since_at: string;
}

export interface AutoResponderItem {
  id: number;
  guild_id: string;
  trigger_text: string;
  match_type: 'contains' | 'exact' | 'startswith';
  response_text: string;
  use_embed: boolean;
  enabled: boolean;
  hit_count: number;
  created_at: string;
}

export interface VerifyConfig {
  enabled: boolean;
  role_id: string;
  role_name: string;
  channel_id: string;
  require_captcha: boolean;
  panel_title: string;
  panel_description: string;
  verified_count: number;
}

export interface SuggestionConfig {
  enabled: boolean;
  channel_id: string;
  counter: number;
}

export interface SuggestionItem {
  id: string;
  number: number;
  guild_id: string;
  channel_id: string;
  message_id: string;
  author_tag: string;
  content: string;
  status: 'open' | 'approved' | 'denied' | 'implemented';
  staff_note: string;
  upvotes: number;
  downvotes: number;
  created_at: string;
}

export interface ReminderItem {
  id: string;
  guild_id: string;
  channel_id: string;
  user_id: string;
  user_tag: string;
  target_type: 'channel' | 'dm';
  title: string;
  message: string;
  next_run_at: string;
  interval_minutes: number;
  enabled: boolean;
  last_sent_at: string;
  run_count: number;
  created_at: string;
}


