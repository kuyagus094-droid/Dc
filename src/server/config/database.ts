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
      allow_no_prefix INTEGER NOT NULL DEFAULT 1,
      application_id TEXT NOT NULL DEFAULT '',
      ai_provider TEXT NOT NULL DEFAULT 'chatgpt_mcp',
      auto_reconnect INTEGER NOT NULL DEFAULT 1,
      respond_to_mentions INTEGER NOT NULL DEFAULT 1,
      message_content_intent INTEGER NOT NULL DEFAULT 1,
      server_members_intent INTEGER NOT NULL DEFAULT 0,
      welcome_enabled INTEGER NOT NULL DEFAULT 0,
      welcome_channel_id TEXT NOT NULL DEFAULT '',
      welcome_message TEXT NOT NULL DEFAULT 'Welcome {user} to **{server}**! Say hi in chat and type /help to explore commands. You are member **#{memberCount}**!',
      welcome_dm_enabled INTEGER NOT NULL DEFAULT 0,
      welcome_video_url TEXT NOT NULL DEFAULT 'https://drive.google.com/file/d/1U3ufqSdv4Jr-uhZchWTu6aPPRMWWbBqS/view?usp=drivesdk',
      status_text TEXT NOT NULL DEFAULT 'AI Assistant Ready',
      admin_user_ids TEXT NOT NULL DEFAULT '902566344434794498',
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
      admin_only INTEGER NOT NULL DEFAULT 0,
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

    CREATE TABLE IF NOT EXISTS moderation_rules (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 1,
      profanity_enabled INTEGER NOT NULL DEFAULT 1,
      max_warnings INTEGER NOT NULL DEFAULT 3,
      first_mute_minutes INTEGER NOT NULL DEFAULT 2,
      repeat_mute_minutes INTEGER NOT NULL DEFAULT 5,
      banned_words_json TEXT NOT NULL,
      ai_profanity_check INTEGER NOT NULL DEFAULT 1,
      nsfw_image_enabled INTEGER NOT NULL DEFAULT 1,
      nsfw_action TEXT NOT NULL DEFAULT 'ban',
      mod_log_channel_id TEXT NOT NULL DEFAULT '',
      exempt_admins INTEGER NOT NULL DEFAULT 1,
      rules_title TEXT NOT NULL DEFAULT 'STRICT SERVER RULES & SACRED AI GUARD',
      rules_description TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS moderation_strikes (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_tag TEXT NOT NULL DEFAULT '',
      guild_name TEXT NOT NULL DEFAULT '',
      warnings INTEGER NOT NULL DEFAULT 0,
      mute_count INTEGER NOT NULL DEFAULT 0,
      last_muted_until TEXT NOT NULL DEFAULT '',
      last_reason TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (guild_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS moderation_incidents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL DEFAULT '',
      guild_name TEXT NOT NULL DEFAULT '',
      channel_id TEXT NOT NULL DEFAULT '',
      channel_name TEXT NOT NULL DEFAULT '',
      user_id TEXT NOT NULL DEFAULT '',
      user_tag TEXT NOT NULL DEFAULT '',
      rule_type TEXT NOT NULL CHECK (rule_type IN ('profanity', 'nsfw_image')),
      action_taken TEXT NOT NULL,
      warnings_after INTEGER NOT NULL DEFAULT 0,
      mute_minutes INTEGER NOT NULL DEFAULT 0,
      matched_term TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      message_excerpt TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_logs_created ON activity_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_conversations_source ON conversations(source, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_mod_incidents_created ON moderation_incidents(id DESC);
  `);

  // Seed default strict moderation rules if empty
  const existingModRules = db.prepare('SELECT id FROM moderation_rules WHERE id = 1').get();
  if (!existingModRules) {
    const defaultBannedWords = [
      'boang',
      'buang',
      'yaw',
      'yawa',
      'giatay',
      'atay',
      'piste',
      'pisti',
      'putangina',
      'putang ina',
      'tangina',
      'tang ina',
      'taena',
      'inamo',
      'ina mo',
      'kingina',
      'king ina',
      'pota',
      'puta',
      'gago',
      'gaga',
      'tanga',
      'bobo',
      'bubu',
      'ulol',
      'tarantado',
      'kupal',
      'hinayupak',
      'punyeta',
      'leche',
      'letse',
      'lintik',
      'bwisit',
      'buesit',
      'shuta',
      'pakyu',
      'pakyo',
      'kantot',
      'iyot',
      'hindot',
      'jakol',
      'pokpok',
      'bilat',
      'burat',
      'tite',
      'puke',
      'puki',
      'fuck',
      'motherfucker',
      'shit',
      'bitch',
      'asshole',
      'dick',
      'pussy',
      'cock',
      'slut',
      'whore',
    ];

    const defaultRulesDescription = [
      '1. **Bawal Magmura (Strict No-Profanity Policy)**',
      '• Mahigpit na ipinagbabawal ang pagmumura o bastos na salita (tulad ng *boang, yaw/yawa, putangina, inamo, gago, bobo*, at iba pa).',
      '• **3-Warning Rule:** Mayroon kang **3 warnings** bago ma-mute. Sa pang-3 warning, automatic kang **ma-mute ng 2 minutes**.',
      '• **Repeat Offense:** Kapag inulit mo pa pagkatapos ma-mute, automatic **5 minutes mute** agad ang parusa.',
      '',
      '2. **Bawal ang Malalaswa / NSFW Images (Sacred AI Auto-Ban)**',
      '• Mahigpit na ipinagbabawal ang pagpapadala ng malalaswang litrato, hubad na katawan ng babae o lalaki, o anumang private parts.',
      '• Automatic itong made-detect at made-delete ni **Sacred AI** at **automatic BAN** agad sa server.',
    ].join('\n');

    db.prepare(`
      INSERT INTO moderation_rules (
        id, enabled, profanity_enabled, max_warnings, first_mute_minutes, repeat_mute_minutes,
        banned_words_json, ai_profanity_check, nsfw_image_enabled, nsfw_action,
        mod_log_channel_id, exempt_admins, rules_title, rules_description
      ) VALUES (1, 1, 1, 3, 2, 5, ?, 1, 1, 'ban', '', 1, 'STRICT SERVER RULES & SACRED AI GUARD', ?)
    `).run(JSON.stringify(defaultBannedWords), defaultRulesDescription);
  }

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
  if (!hasCol('welcome_video_url')) {
    db.exec(
      `ALTER TABLE bot_config ADD COLUMN welcome_video_url TEXT NOT NULL DEFAULT 'https://drive.google.com/file/d/1U3ufqSdv4Jr-uhZchWTu6aPPRMWWbBqS/view?usp=drivesdk'`
    );
  }
  if (!hasCol('admin_user_ids')) {
    db.exec(`ALTER TABLE bot_config ADD COLUMN admin_user_ids TEXT NOT NULL DEFAULT '902566344434794498'`);
  }
  if (!hasCol('allow_no_prefix')) {
    db.exec(`ALTER TABLE bot_config ADD COLUMN allow_no_prefix INTEGER NOT NULL DEFAULT 1`);
  }

  const cmdCols = db.prepare(`PRAGMA table_info(commands_config)`).all() as Array<{ name: string }>;
  if (!cmdCols.some((c) => c.name === 'admin_only')) {
    db.exec(`ALTER TABLE commands_config ADD COLUMN admin_only INTEGER NOT NULL DEFAULT 0`);
  }

  // Seed default bot_config row if empty
  const existingBot = db.prepare('SELECT id FROM bot_config WHERE id = 1').get();
  if (!existingBot) {
    db.prepare(`
      INSERT INTO bot_config (id, bot_name, prefix, allow_no_prefix, application_id, ai_provider, auto_reconnect, respond_to_mentions, message_content_intent, server_members_intent, welcome_enabled, status_text, admin_user_ids)
      VALUES (1, 'Sacred AI', '!', 1, '', 'chatgpt_mcp', 1, 1, 1, 0, 0, 'Messenger & Discord AI Ready', '902566344434794498')
    `).run();
  }

  // Seed default AI providers
  const defaultGptSystemPrompt =
    'You are GPT, a concise, helpful, and technically accurate assistant supporting users across Discord and the Sacred web dashboard.';

  const defaultSacredSystemPrompt =
    'You are Sacred AI, a personalized and friendly custom companion on Discord. Be warm, natural, expressive, and adapt smoothly to English, Tagalog, or Taglish depending on how the user talks. Keep replies engaging, clear, and uniquely yours.';

  const providersSeed = [
    {
      provider_key: 'chatgpt_mcp',
      display_name: 'GPT',
      enabled: 1,
      api_endpoint: 'https://mcp.hasdata.com/mcp?apis=chatgpt',
      model_name: 'gpt-auto',
      system_prompt: defaultGptSystemPrompt,
      max_tokens: 2000,
      temperature: 0.7,
      timeout_ms: 45000,
    },
    {
      provider_key: 'sacred_hasdata',
      display_name: 'Sacred AI',
      enabled: 1,
      api_endpoint: 'https://mcp.hasdata.com/mcp?apis=chatgpt',
      model_name: 'gpt-auto',
      system_prompt: defaultSacredSystemPrompt,
      max_tokens: 2000,
      temperature: 0.85,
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

  // If bot_config pointed to a removed provider, fall back cleanly to GPT ('chatgpt_mcp')
  db.prepare(`
    UPDATE bot_config
    SET ai_provider = 'chatgpt_mcp'
    WHERE id = 1 AND ai_provider IN ('gemini', 'openai', 'anthropic', 'grok', 'custom')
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
