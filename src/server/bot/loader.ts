import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { db } from '../config/database.ts';
import { isValidCommandFilename } from '../middleware/validation.ts';
import { logActivity } from '../services/logService.ts';

export interface SlashOptionSpec {
  name: string;
  description: string;
  type: 'string' | 'user' | 'role' | 'channel' | 'boolean' | 'integer' | 'attachment';
  required?: boolean;
  choices?: Array<{ name: string; value: string }>;
}

export interface CommandModule {
  name: string;
  description: string;
  aliases?: string[];
  usage?: string;
  category?: string;
  adminOnly?: boolean;
  slashOptions?: SlashOptionSpec[];
  execute: (ctx: unknown) => Promise<void>;
}

export interface LoadedCommand {
  name: string;
  filename: string;
  description: string;
  aliases: string[];
  usage: string;
  category: string;
  slashOptions: SlashOptionSpec[];
  enabled: boolean;
  admin_only: boolean;
  usage_count: number;
  last_used_at: string | null;
  module: CommandModule;
}

const COMMANDS_DIR = path.resolve(process.cwd(), 'commands');
const registry = new Map<string, LoadedCommand>();

function ensureCommandsDir(): void {
  if (!fs.existsSync(COMMANDS_DIR)) {
    fs.mkdirSync(COMMANDS_DIR, { recursive: true });
  }
}

function resolveCommandPath(filename: string): string {
  if (!isValidCommandFilename(filename)) {
    throw new Error('Command filename must be lowercase alphanumeric/dash/underscore ending in .js (max 32 chars).');
  }
  const resolved = path.resolve(COMMANDS_DIR, filename);
  if (!resolved.startsWith(COMMANDS_DIR + path.sep)) {
    throw new Error('Invalid command file path.');
  }
  return resolved;
}

export async function loadCommands(): Promise<LoadedCommand[]> {
  ensureCommandsDir();
  const files = fs.readdirSync(COMMANDS_DIR).filter((f) => f.endsWith('.js')).sort();
  registry.clear();

  const upsertCfg = db.prepare(`
    INSERT OR IGNORE INTO commands_config (name, enabled, admin_only, usage_count)
    VALUES (?, 1, ?, 0)
  `);

  for (const file of files) {
    try {
      const fullPath = path.resolve(COMMANDS_DIR, file);
      if (!fullPath.startsWith(COMMANDS_DIR + path.sep)) continue;
      const url = `${pathToFileURL(fullPath).href}?v=${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const imported = await import(url);
      const cmd = imported.default as Partial<CommandModule> | undefined;

      if (!cmd || typeof cmd.name !== 'string' || typeof cmd.execute !== 'function') {
        logActivity('warn', 'command', `Skipped invalid command module '${file}' (missing name or execute)`);
        continue;
      }

      const name = cmd.name.trim().toLowerCase();
      upsertCfg.run(name, cmd.adminOnly ? 1 : 0);
      const cfg = db
        .prepare('SELECT enabled, admin_only, usage_count, last_used_at FROM commands_config WHERE name = ?')
        .get(name) as { enabled: number; admin_only: number; usage_count: number; last_used_at: string | null };

      registry.set(name, {
        name,
        filename: file,
        description: (cmd.description || 'No description provided.').trim(),
        aliases: Array.isArray(cmd.aliases) ? cmd.aliases.map((a) => String(a).toLowerCase()) : [],
        usage: (cmd.usage || `!${name}`).trim(),
        category: (cmd.category || 'general').trim(),
        slashOptions: Array.isArray(cmd.slashOptions) ? cmd.slashOptions : [],
        enabled: Boolean(cfg?.enabled ?? 1),
        admin_only: Boolean(cfg?.admin_only ?? 0),
        usage_count: cfg?.usage_count ?? 0,
        last_used_at: cfg?.last_used_at ?? null,
        module: cmd as CommandModule,
      });
    } catch (err) {
      logActivity('error', 'command', `Failed to load command '${file}'`, err);
    }
  }

  // Prune stale command config rows whose module files were removed
  const loadedNames = Array.from(registry.keys());
  if (loadedNames.length === 0) {
    db.prepare('DELETE FROM commands_config').run();
  } else {
    const placeholders = loadedNames.map(() => '?').join(', ');
    db.prepare(`DELETE FROM commands_config WHERE name NOT IN (${placeholders})`).run(...loadedNames);
  }

  return getLoadedCommands();
}

export function getLoadedCommands(): LoadedCommand[] {
  const rows = db
    .prepare('SELECT name, enabled, admin_only, usage_count, last_used_at FROM commands_config')
    .all() as Array<{
    name: string;
    enabled: number;
    admin_only: number;
    usage_count: number;
    last_used_at: string | null;
  }>;
  const map = new Map(rows.map((r) => [r.name, r]));

  return Array.from(registry.values()).map((cmd) => {
    const dbRow = map.get(cmd.name);
    return {
      ...cmd,
      enabled: dbRow ? Boolean(dbRow.enabled) : cmd.enabled,
      admin_only: dbRow ? Boolean(dbRow.admin_only) : cmd.admin_only,
      usage_count: dbRow ? dbRow.usage_count : cmd.usage_count,
      last_used_at: dbRow ? dbRow.last_used_at : cmd.last_used_at,
    };
  });
}

export function getPublicCommandSummaries() {
  return getLoadedCommands().map(({ module: _mod, ...rest }) => rest);
}

export function findCommandByNameOrAlias(input: string): LoadedCommand | undefined {
  const key = input.trim().toLowerCase();
  const direct = registry.get(key);
  if (direct) return direct;
  for (const cmd of registry.values()) {
    if (cmd.aliases.includes(key)) return cmd;
  }
  return undefined;
}

export function isCommandEnabled(name: string): boolean {
  const row = db.prepare('SELECT enabled FROM commands_config WHERE name = ?').get(name) as
    | { enabled: number }
    | undefined;
  return row ? Boolean(row.enabled) : true;
}

export function setCommandEnabled(name: string, enabled: boolean): boolean {
  const cmd = registry.get(name.toLowerCase());
  if (!cmd) return false;
  db.prepare(`UPDATE commands_config SET enabled = ?, updated_at = datetime('now') WHERE name = ?`).run(
    enabled ? 1 : 0,
    cmd.name
  );
  cmd.enabled = enabled;
  logActivity('info', 'command', `Command '${cmd.name}' ${enabled ? 'enabled' : 'disabled'}`);
  return true;
}

export function isCommandAdminOnly(name: string): boolean {
  const row = db.prepare('SELECT admin_only FROM commands_config WHERE name = ?').get(name) as
    | { admin_only: number }
    | undefined;
  return row ? Boolean(row.admin_only) : false;
}

export function setCommandAdminOnly(name: string, adminOnly: boolean): boolean {
  const cmd = registry.get(name.toLowerCase());
  if (!cmd) return false;
  db.prepare(`UPDATE commands_config SET admin_only = ?, updated_at = datetime('now') WHERE name = ?`).run(
    adminOnly ? 1 : 0,
    cmd.name
  );
  cmd.admin_only = adminOnly;
  logActivity(
    'info',
    'command',
    `Command '${cmd.name}' admin-only access set to ${adminOnly ? 'true (admins only)' : 'false (everyone)'}`
  );
  return true;
}

export function recordCommandUsage(name: string): void {
  db.prepare(`
    UPDATE commands_config
    SET usage_count = usage_count + 1, last_used_at = datetime('now'), updated_at = datetime('now')
    WHERE name = ?
  `).run(name);
}

export function readCommandSource(filename: string): string {
  const fullPath = resolveCommandPath(filename);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Command file '${filename}' does not exist.`);
  }
  return fs.readFileSync(fullPath, 'utf8');
}

export async function saveCommandSource(filename: string, content: string): Promise<LoadedCommand[]> {
  const fullPath = resolveCommandPath(filename);
  if (!content || !content.includes('export default')) {
    throw new Error('Command file must use `export default { name, description, execute(ctx) }`.');
  }
  if (content.length > 50000) {
    throw new Error('Command file exceeds maximum size (50KB).');
  }
  fs.writeFileSync(fullPath, content, 'utf8');
  logActivity('info', 'command', `Saved command module '${filename}'`);
  return loadCommands();
}

export async function deleteCommandFile(filename: string): Promise<LoadedCommand[]> {
  const fullPath = resolveCommandPath(filename);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Command file '${filename}' not found.`);
  }
  fs.unlinkSync(fullPath);
  logActivity('warn', 'command', `Deleted command module '${filename}'`);
  return loadCommands();
}
