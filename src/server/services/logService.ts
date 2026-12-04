import type { Server as SocketIOServer } from 'socket.io';
import { db } from '../config/database.ts';
import { redactSecrets } from './credentialService.ts';

export type LogLevel = 'info' | 'success' | 'warn' | 'error';
export type LogCategory = 'bot' | 'command' | 'ai' | 'auth' | 'system';

export interface ActivityLogRow {
  id: number;
  level: LogLevel;
  category: LogCategory;
  message: string;
  details: string;
  created_at: string;
}

let ioInstance: SocketIOServer | null = null;

export function attachLogSocket(io: SocketIOServer): void {
  ioInstance = io;
}

export function logActivity(
  level: LogLevel,
  category: LogCategory,
  message: string,
  details?: unknown
): ActivityLogRow {
  const cleanMessage = redactSecrets(message);
  const rawDetails =
    details instanceof Error
      ? details.stack || details.message
      : typeof details === 'string'
        ? details
        : details
          ? JSON.stringify(details)
          : '';
  const cleanDetails = redactSecrets(rawDetails).slice(0, 2000);

  const info = db
    .prepare(
      `INSERT INTO activity_logs (level, category, message, details)
       VALUES (?, ?, ?, ?)`
    )
    .run(level, category, cleanMessage, cleanDetails);

  const row = db
    .prepare('SELECT * FROM activity_logs WHERE id = ?')
    .get(info.lastInsertRowid) as ActivityLogRow;

  if (ioInstance) {
    ioInstance.to('authenticated').emit('log:new', row);
  }

  return row;
}

export function queryLogs(options: {
  search?: string;
  level?: string;
  category?: string;
  limit?: number;
}): ActivityLogRow[] {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (options.level && options.level !== 'all') {
    conditions.push('level = ?');
    params.push(options.level);
  }
  if (options.category && options.category !== 'all') {
    conditions.push('category = ?');
    params.push(options.category);
  }
  if (options.search && options.search.trim()) {
    conditions.push('(message LIKE ? OR details LIKE ?)');
    const pattern = `%${options.search.trim()}%`;
    params.push(pattern, pattern);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(Math.max(Number(options.limit) || 150, 1), 500);
  params.push(limit);

  return db
    .prepare(`SELECT * FROM activity_logs ${where} ORDER BY id DESC LIMIT ?`)
    .all(...params) as ActivityLogRow[];
}

export function clearAllLogs(): void {
  db.prepare('DELETE FROM activity_logs').run();
  logActivity('info', 'system', 'Activity logs cleared by owner');
}
