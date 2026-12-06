import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import {
  closePostgresPool,
  flushDatabaseToPostgres,
  getDatabaseSyncStatus,
  initPostgresAndFetchSnapshot,
  isPostgresConfigured,
  registerSnapshotSerializer,
  schedulePostgresSync,
} from './pgSync.ts';

export { flushDatabaseToPostgres, getDatabaseSyncStatus };

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
}

const DB_PATH = path.join(DATA_DIR, 'sacred.db');
const MUTATING_SQL_RE = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP|VACUUM)\b/i;

function openLocalSqlite(): Database.Database {
  const instance = new Database(DB_PATH);
  instance.pragma('journal_mode = WAL');
  instance.pragma('foreign_keys = ON');
  return instance;
}

let activeDb: Database.Database = openLocalSqlite();
let syncTrackingEnabled = false;

function removeSqliteSidecars(): void {
  for (const suffix of ['-wal', '-shm']) {
    const p = `${DB_PATH}${suffix}`;
    if (fs.existsSync(p)) {
      try {
        fs.unlinkSync(p);
      } catch {
        // ignore cleanup errors
      }
    }
  }
}

export const db: Database.Database = new Proxy({} as Database.Database, {
  get(_target, prop) {
    if (prop === 'prepare') {
      return (sql: string) => {
        const stmt = activeDb.prepare(sql);
        if (!MUTATING_SQL_RE.test(sql)) {
          return stmt;
        }
        const origRun = stmt.run.bind(stmt);
        stmt.run = ((...args: unknown[]) => {
          const result = origRun(...args);
          if (syncTrackingEnabled && result.changes > 0) {
            schedulePostgresSync();
          }
          return result;
        }) as typeof stmt.run;
        return stmt;
      };
    }

    if (prop === 'exec') {
      return (sql: string) => {
        const res = activeDb.exec(sql);
        if (syncTrackingEnabled && MUTATING_SQL_RE.test(sql)) {
          schedulePostgresSync();
        }
        return res;
      };
    }

    if (prop === 'transaction') {
      return <F extends (...args: never[]) => unknown>(fn: F) => {
        const wrapped = activeDb.transaction(fn);
        const invoke = (...args: Parameters<F>): ReturnType<F> => {
          const result = (wrapped as unknown as (...a: Parameters<F>) => ReturnType<F>)(...args);
          if (syncTrackingEnabled) {
            schedulePostgresSync();
          }
          return result;
        };
        return Object.assign(invoke, {
          default: invoke,
          deferred: invoke,
          immediate: invoke,
          exclusive: invoke,
        }) as unknown as typeof wrapped;
      };
    }

    const value = Reflect.get(activeDb, prop, activeDb);
    return typeof value === 'function' ? value.bind(activeDb) : value;
  },
});

export async function closeDatabaseGracefully(): Promise<void> {
  syncTrackingEnabled = false;
  await closePostgresPool();
  try {
    activeDb.close();
  } catch {
    // ignore close error
  }
}

export async function initializeDatabase(): Promise<void> {
  let restoredFromPg = false;
  if (isPostgresConfigured()) {
    const snapshot = await initPostgresAndFetchSnapshot();
    if (snapshot && snapshot.byteLength > 0) {
      try {
        activeDb.close();
      } catch {
        // ignore
      }
      removeSqliteSidecars();
      const tmpPath = `${DB_PATH}.pg-restore.tmp`;
      fs.writeFileSync(tmpPath, snapshot, { mode: 0o600 });
      fs.renameSync(tmpPath, DB_PATH);
      activeDb = openLocalSqlite();
      restoredFromPg = true;
    }
  }

  registerSnapshotSerializer(() => activeDb.serialize());

  activeDb.exec(`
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

    CREATE TABLE IF NOT EXISTS user_levels (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_tag TEXT NOT NULL DEFAULT '',
      guild_name TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      xp INTEGER NOT NULL DEFAULT 0,
      level INTEGER NOT NULL DEFAULT 0,
      messages_count INTEGER NOT NULL DEFAULT 0,
      last_xp_at INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (guild_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS level_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 1,
      xp_min INTEGER NOT NULL DEFAULT 15,
      xp_max INTEGER NOT NULL DEFAULT 25,
      cooldown_sec INTEGER NOT NULL DEFAULT 45,
      announce_levelup INTEGER NOT NULL DEFAULT 1,
      announce_channel_id TEXT NOT NULL DEFAULT '',
      levelup_message TEXT NOT NULL DEFAULT 'Congratulations {user}! You reached **Level {level}**!',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS level_role_rewards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL DEFAULT '',
      level INTEGER NOT NULL,
      role_id TEXT NOT NULL,
      role_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS giveaways (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL DEFAULT '',
      guild_name TEXT NOT NULL DEFAULT '',
      channel_id TEXT NOT NULL DEFAULT '',
      message_id TEXT NOT NULL DEFAULT '',
      prize TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      winner_count INTEGER NOT NULL DEFAULT 1,
      host_tag TEXT NOT NULL DEFAULT 'Admin',
      ends_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
      winners_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS giveaway_entries (
      giveaway_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_tag TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (giveaway_id, user_id),
      FOREIGN KEY (giveaway_id) REFERENCES giveaways(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS role_panels (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL DEFAULT '',
      guild_name TEXT NOT NULL DEFAULT '',
      channel_id TEXT NOT NULL DEFAULT '',
      message_id TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      roles_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ticket_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 1,
      category_id TEXT NOT NULL DEFAULT '',
      support_role_id TEXT NOT NULL DEFAULT '',
      panel_title TEXT NOT NULL DEFAULT 'Support Tickets',
      panel_description TEXT NOT NULL DEFAULT 'Need help, want to report an issue, or contact staff? Click the button below to open a private support ticket.',
      welcome_message TEXT NOT NULL DEFAULT 'Welcome {user}! A staff member will be with you shortly. Please describe your request below.',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tickets (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL DEFAULT '',
      guild_name TEXT NOT NULL DEFAULT '',
      channel_id TEXT NOT NULL DEFAULT '',
      channel_name TEXT NOT NULL DEFAULT '',
      user_id TEXT NOT NULL DEFAULT '',
      user_tag TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT 'General Support',
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
      closed_by TEXT NOT NULL DEFAULT '',
      transcript TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      closed_at TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS security_shield (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      antispam_enabled INTEGER NOT NULL DEFAULT 1,
      spam_max_messages INTEGER NOT NULL DEFAULT 5,
      spam_window_sec INTEGER NOT NULL DEFAULT 6,
      spam_mute_minutes INTEGER NOT NULL DEFAULT 2,
      antilink_enabled INTEGER NOT NULL DEFAULT 0,
      block_invites INTEGER NOT NULL DEFAULT 1,
      block_all_links INTEGER NOT NULL DEFAULT 0,
      allowed_domains TEXT NOT NULL DEFAULT 'youtube.com, youtu.be, github.com, tenor.com, giphy.com',
      raid_protection_enabled INTEGER NOT NULL DEFAULT 1,
      raid_join_threshold INTEGER NOT NULL DEFAULT 6,
      raid_window_sec INTEGER NOT NULL DEFAULT 15,
      raid_action TEXT NOT NULL DEFAULT 'alert' CHECK (raid_action IN ('alert', 'timeout', 'kick')),
      raid_mode_active INTEGER NOT NULL DEFAULT 0,
      raid_alert_channel_id TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stranger_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 1,
      filter_profanity INTEGER NOT NULL DEFAULT 1,
      block_links INTEGER NOT NULL DEFAULT 1,
      panel_title TEXT NOT NULL DEFAULT 'Talk to a Stranger (Anonymous)',
      panel_description TEXT NOT NULL DEFAULT 'Match with a random member in private DMs. Completely anonymous and **text messages only** — images, files, and stickers are disabled.',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stranger_queue (
      user_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL DEFAULT '',
      last_partner_id TEXT NOT NULL DEFAULT '',
      joined_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stranger_sessions (
      id TEXT PRIMARY KEY,
      user_a_id TEXT NOT NULL,
      user_b_id TEXT NOT NULL,
      guild_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
      message_count INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      ended_at TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS confession_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 1,
      channel_id TEXT NOT NULL DEFAULT '',
      require_approval INTEGER NOT NULL DEFAULT 0,
      mod_channel_id TEXT NOT NULL DEFAULT '',
      filter_profanity INTEGER NOT NULL DEFAULT 1,
      counter INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS confessions (
      id TEXT PRIMARY KEY,
      number INTEGER NOT NULL DEFAULT 0,
      guild_id TEXT NOT NULL DEFAULT '',
      channel_id TEXT NOT NULL DEFAULT '',
      message_id TEXT NOT NULL DEFAULT '',
      author_id TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('pending', 'approved', 'rejected')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS afk_users (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_tag TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT 'AFK',
      since_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (guild_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS auto_responders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL DEFAULT '',
      trigger_text TEXT NOT NULL,
      match_type TEXT NOT NULL DEFAULT 'contains' CHECK (match_type IN ('contains', 'exact', 'startswith')),
      response_text TEXT NOT NULL,
      use_embed INTEGER NOT NULL DEFAULT 1,
      enabled INTEGER NOT NULL DEFAULT 1,
      hit_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS verify_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 1,
      role_id TEXT NOT NULL DEFAULT '',
      role_name TEXT NOT NULL DEFAULT '',
      channel_id TEXT NOT NULL DEFAULT '',
      require_captcha INTEGER NOT NULL DEFAULT 1,
      panel_title TEXT NOT NULL DEFAULT 'Server Verification',
      panel_description TEXT NOT NULL DEFAULT 'Click **Verify Me** below to unlock access to all server channels.',
      verified_count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS suggestion_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 1,
      channel_id TEXT NOT NULL DEFAULT '',
      counter INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS suggestions (
      id TEXT PRIMARY KEY,
      number INTEGER NOT NULL DEFAULT 0,
      guild_id TEXT NOT NULL DEFAULT '',
      channel_id TEXT NOT NULL DEFAULT '',
      message_id TEXT NOT NULL DEFAULT '',
      author_id TEXT NOT NULL DEFAULT '',
      author_tag TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'denied', 'implemented')),
      staff_note TEXT NOT NULL DEFAULT '',
      upvotes_json TEXT NOT NULL DEFAULT '[]',
      downvotes_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS reminders (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL DEFAULT '',
      channel_id TEXT NOT NULL DEFAULT '',
      user_id TEXT NOT NULL DEFAULT '',
      user_tag TEXT NOT NULL DEFAULT '',
      target_type TEXT NOT NULL DEFAULT 'channel' CHECK (target_type IN ('channel', 'dm')),
      title TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      next_run_at TEXT NOT NULL,
      interval_minutes INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      last_sent_at TEXT NOT NULL DEFAULT '',
      run_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_logs_created ON activity_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_conversations_source ON conversations(source, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_mod_incidents_created ON moderation_incidents(id DESC);
    CREATE INDEX IF NOT EXISTS idx_user_levels_rank ON user_levels(guild_id, xp DESC);
    CREATE INDEX IF NOT EXISTS idx_giveaways_status ON giveaways(status, ends_at);
    CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_stranger_sessions_status ON stranger_sessions(status, started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(enabled, next_run_at);
    CREATE INDEX IF NOT EXISTS idx_suggestions_created ON suggestions(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_confessions_created ON confessions(created_at DESC);
  `);

  db.prepare(`INSERT OR IGNORE INTO level_config (id) VALUES (1)`).run();
  db.prepare(`INSERT OR IGNORE INTO ticket_config (id) VALUES (1)`).run();
  db.prepare(`INSERT OR IGNORE INTO security_shield (id) VALUES (1)`).run();
  db.prepare(`INSERT OR IGNORE INTO stranger_config (id) VALUES (1)`).run();
  db.prepare(`INSERT OR IGNORE INTO confession_config (id) VALUES (1)`).run();
  db.prepare(`INSERT OR IGNORE INTO verify_config (id) VALUES (1)`).run();
  db.prepare(`INSERT OR IGNORE INTO suggestion_config (id) VALUES (1)`).run();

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
      '1. **Strict No-Profanity Policy**',
      '• Swearing, slurs, and abusive language (English, Filipino, or Bisaya) are strictly prohibited.',
      '• **3-Warning Rule:** You receive **3 warnings** before a mute. On the 3rd warning, you are automatically **muted for 2 minutes**.',
      '• **Repeat Offense:** Continued profanity after being muted results in an automatic **5-minute mute**.',
      '',
      '2. **No Explicit / NSFW Images (Sacred AI Guard)**',
      '• Sending explicit nudity, pornography, or exposed private parts is strictly prohibited.',
      '• Violating images are automatically detected and deleted by **Sacred AI** (**1st attempt:** 2-minute mute · **2nd attempt:** permanent BAN).',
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

  syncTrackingEnabled = true;

  if (isPostgresConfigured() && !restoredFromPg) {
    await flushDatabaseToPostgres(true);
  }
}

export interface ResetDatabaseOptions {
  includePanelsAndRewards?: boolean;
}

export interface ResetDatabaseSummary {
  messages: number;
  conversations: number;
  activityLogs: number;
  moderationStrikes: number;
  moderationIncidents: number;
  userLevels: number;
  giveaways: number;
  tickets: number;
  rolePanels: number;
  levelRoleRewards: number;
}

export function resetDatabaseData(options: ResetDatabaseOptions = {}): ResetDatabaseSummary {
  const runReset = db.transaction((): ResetDatabaseSummary => {
    const messages = db.prepare(`DELETE FROM messages`).run().changes;
    const conversations = db.prepare(`DELETE FROM conversations`).run().changes;
    const activityLogs = db.prepare(`DELETE FROM activity_logs`).run().changes;
    const moderationStrikes = db.prepare(`DELETE FROM moderation_strikes`).run().changes;
    const moderationIncidents = db.prepare(`DELETE FROM moderation_incidents`).run().changes;
    const userLevels = db.prepare(`DELETE FROM user_levels`).run().changes;
    db.prepare(`DELETE FROM giveaway_entries`).run();
    const giveaways = db.prepare(`DELETE FROM giveaways`).run().changes;
    const tickets = db.prepare(`DELETE FROM tickets`).run().changes;
    db.prepare(`DELETE FROM stranger_queue`).run();
    db.prepare(`DELETE FROM stranger_sessions`).run();
    db.prepare(`DELETE FROM confessions`).run();
    db.prepare(`DELETE FROM afk_users`).run();
    db.prepare(`DELETE FROM suggestions`).run();
    db.prepare(`DELETE FROM reminders`).run();
    db.prepare(`UPDATE confession_config SET counter = 0 WHERE id = 1`).run();
    db.prepare(`UPDATE suggestion_config SET counter = 0 WHERE id = 1`).run();
    db.prepare(`UPDATE verify_config SET verified_count = 0 WHERE id = 1`).run();
    db.prepare(`UPDATE commands_config SET usage_count = 0, last_used_at = NULL`).run();

    let rolePanels = 0;
    let levelRoleRewards = 0;
    if (options.includePanelsAndRewards) {
      rolePanels = db.prepare(`DELETE FROM role_panels`).run().changes;
      levelRoleRewards = db.prepare(`DELETE FROM level_role_rewards`).run().changes;
      db.prepare(`DELETE FROM auto_responders`).run();
    }

    db.prepare(
      `INSERT INTO activity_logs (level, category, message, details) VALUES ('warn', 'system', ?, ?)`
    ).run(
      'Database reset executed from web dashboard',
      options.includePanelsAndRewards
        ? 'Cleared messages, logs, warnings, XP, giveaways, tickets, role panels, and level rewards.'
        : 'Cleared messages, logs, warnings, XP, giveaways, and tickets (kept config, keys, rules & panels).'
    );

    return {
      messages,
      conversations,
      activityLogs,
      moderationStrikes,
      moderationIncidents,
      userLevels,
      giveaways,
      tickets,
      rolePanels,
      levelRoleRewards,
    };
  });

  return runReset();
}

