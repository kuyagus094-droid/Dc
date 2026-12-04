import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
}

const DB_PATH = path.join(DATA_DIR, 'sacred.db');

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS auth_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bot_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      bot_name TEXT NOT NULL DEFAULT 'Sacred AI',
      prefix TEXT NOT NULL DEFAULT '!',
      application_id TEXT NOT NULL DEFAULT '',
      ai_provider TEXT NOT NULL DEFAULT 'gemini',
      auto_reconnect INTEGER NOT NULL DEFAULT 1,
      respond_to_mentions INTEGER NOT NULL DEFAULT 1,
      message_content_intent INTEGER NOT NULL DEFAULT 1,
      server_members_intent INTEGER NOT NULL DEFAULT 0,
      welcome_enabled INTEGER NOT NULL DEFAULT 0,
      welcome_channel_id TEXT NOT NULL DEFAULT '',
      welcome_message TEXT NOT NULL DEFAULT 'Welcome {user} to **{server}**! Say hi in chat and type /help to explore commands. You are member **#{memberCount}**!',
      welcome_dm_enabled INTEGER NOT NULL DEFAULT 0,
      status_text TEXT NOT NULL DEFAULT 'AI Assistant Ready',
      token_encrypted TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_providers (
      provider_key TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      api_endpoint TEXT NOT NULL,
      api_key_encrypted TEXT NOT NULL DEFAULT '',
      model_name TEXT NOT NULL,
      system_prompt TEXT NOT NULL,
      max_tokens INTEGER NOT NULL DEFAULT 1024,
      temperature REAL NOT NULL DEFAULT 0.7,
      timeout_ms INTEGER NOT NULL DEFAULT 30000,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS commands_config (
      name TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      usage_count INTEGER NOT NULL DEFAULT 0,
      last_used_at TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      source TEXT NOT NULL CHECK (source IN ('web', 'discord')),
      channel_or_user_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
      content TEXT NOT NULL,
      provider TEXT DEFAULT '',
      model TEXT DEFAULT '',
      latency_ms INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      level TEXT NOT NULL CHECK (level IN ('info', 'success', 'warn', 'error')),
      category TEXT NOT NULL CHECK (category IN ('bot', 'command', 'ai', 'auth', 'system')),
      message TEXT NOT NULL,
      details TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_logs_created ON activity_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_conversations_source ON conversations(source, updated_at DESC);
  `);

  // Migrate existing bot_config table if newer columns are missing
  const botCols = db.prepare(`PRAGMA table_info(bot_config)`).all() as Array<{ name: string }>;
  const hasCol = (col: string) => botCols.some((c) => c.name === col);
  if (!hasCol('message_content_intent')) {
    db.exec(`ALTER TABLE bot_config ADD COLUMN message_content_intent INTEGER NOT NULL DEFAULT 1`);
  }
  if (!hasCol('server_members_intent')) {
    db.exec(`ALTER TABLE bot_config ADD COLUMN server_members_intent INTEGER NOT NULL DEFAULT 0`);
  }
  if (!hasCol('welcome_enabled')) {
    db.exec(`ALTER TABLE bot_config ADD COLUMN welcome_enabled INTEGER NOT NULL DEFAULT 0`);
  }
  if (!hasCol('welcome_channel_id')) {
    db.exec(`ALTER TABLE bot_config ADD COLUMN welcome_channel_id TEXT NOT NULL DEFAULT ''`);
  }
  if (!hasCol('welcome_message')) {
    db.exec(
      `ALTER TABLE bot_config ADD COLUMN welcome_message TEXT NOT NULL DEFAULT 'Welcome {user} to **{server}**! Say hi in chat and type /help to explore commands. You are member **#{memberCount}**!'`
    );
  }
  if (!hasCol('welcome_dm_enabled')) {
    db.exec(`ALTER TABLE bot_config ADD COLUMN welcome_dm_enabled INTEGER NOT NULL DEFAULT 0`);
  }

  // Seed default bot_config row if empty
  const existingBot = db.prepare('SELECT id FROM bot_config WHERE id = 1').get();
  if (!existingBot) {
    db.prepare(`
      INSERT INTO bot_config (id, bot_name, prefix, application_id, ai_provider, auto_reconnect, respond_to_mentions, message_content_intent, server_members_intent, welcome_enabled, status_text)
      VALUES (1, 'Sacred AI', '!', '', 'gemini', 1, 1, 1, 0, 0, 'Messenger & Discord AI Ready')
    `).run();
  }

  // Seed default AI providers
  const defaultSystemPrompt =
    'You are Sacred AI, a concise, helpful, and technically accurate assistant supporting users across Discord and the Sacred web dashboard.';

  const providersSeed = [
    {
      provider_key: 'chatgpt_mcp',
      display_name: 'GPT',
      enabled: 1,
      api_endpoint: 'https://mcp.hasdata.com/mcp?apis=chatgpt',
      model_name: 'gpt-auto',
      system_prompt: defaultSystemPrompt,
      max_tokens: 2000,
      temperature: 0.7,
      timeout_ms: 45000,
    },
  ];

  const insertProvider = db.prepare(`
    INSERT OR IGNORE INTO ai_providers (
      provider_key, display_name, enabled, api_endpoint, model_name,
      system_prompt, max_tokens, temperature, timeout_ms
    ) VALUES (
      @provider_key, @display_name, @enabled, @api_endpoint, @model_name,
      @system_prompt, @max_tokens, @temperature, @timeout_ms
    )
  `);

  for (const p of providersSeed) {
    insertProvider.run(p);
  }

  // Remove unused providers from AI Configuration (Sacred AI runs natively via built-in Gemini secret)
  db.prepare(`
    DELETE FROM ai_providers
    WHERE provider_key IN ('gemini', 'openai', 'anthropic', 'grok', 'custom')
  `).run();

  // If bot_config pointed to a removed external provider, fall back cleanly to Sacred AI ('gemini')
  db.prepare(`
    UPDATE bot_config
    SET ai_provider = 'gemini'
    WHERE id = 1 AND ai_provider IN ('openai', 'anthropic', 'grok', 'custom')
  `).run();

  // Migrate existing chatgpt_mcp label from HasData branding to GPT
  db.prepare(`
    UPDATE ai_providers
    SET display_name = 'GPT'
    WHERE provider_key = 'chatgpt_mcp' AND (display_name LIKE '%HasData%' OR display_name LIKE 'ChatGPT%')
  `).run();
  db.prepare(`
    UPDATE ai_providers
    SET model_name = 'gpt-auto'
    WHERE provider_key = 'chatgpt_mcp' AND model_name = 'chatgpt-mcp-auto'
  `).run();

  // Purge expired sessions on boot
  db.prepare(`DELETE FROM sessions WHERE datetime(expires_at) <= datetime('now')`).run();
}
