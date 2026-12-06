import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from '../config/database.ts';
import { hashPassword, hashToken, verifyPassword } from '../services/credentialService.ts';
import { logActivity } from '../services/logService.ts';

export interface AuthStatus {
  setupRequired: boolean;
  envManaged: boolean;
}

export function getAuthStatus(): AuthStatus {
  const envPass = process.env.ADMIN_PASSWORD?.trim();
  if (envPass) {
    return { setupRequired: false, envManaged: true };
  }
  const row = db.prepare('SELECT id FROM auth_config WHERE id = 1').get();
  return { setupRequired: !row, envManaged: false };
}

export function setupInitialPassword(password: string): { ok: boolean; token?: string; error?: string } {
  const envPass = process.env.ADMIN_PASSWORD?.trim();
  if (envPass) {
    return { ok: false, error: 'Owner password is managed via environment configuration.' };
  }
  const existing = db.prepare('SELECT id FROM auth_config WHERE id = 1').get();
  if (existing) {
    return { ok: false, error: 'Owner account is already initialized.' };
  }
  if (!password || password.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters long.' };
  }

  const { hash, salt } = hashPassword(password);
  const insert = db.prepare(`
    INSERT INTO auth_config (id, password_hash, salt)
    VALUES (1, ?, ?)
  `);

  try {
    insert.run(hash, salt);
  } catch {
    return { ok: false, error: 'Owner account is already initialized.' };
  }

  const token = issueSessionToken();
  logActivity('success', 'auth', 'Owner credentials claimed and initialized');
  return { ok: true, token };
}

export function verifyOwnerLogin(password: string): { ok: boolean; token?: string; error?: string } {
  const envPass = process.env.ADMIN_PASSWORD?.trim();
  if (envPass) {
    const a = Buffer.from(password, 'utf8');
    const b = Buffer.from(envPass, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      const token = issueSessionToken();
      logActivity('info', 'auth', 'Owner signed in using environment credentials');
      return { ok: true, token };
    }
    logActivity('warn', 'auth', 'Failed login attempt');
    return { ok: false, error: 'Invalid credentials.' };
  }

  const row = db
    .prepare('SELECT password_hash, salt FROM auth_config WHERE id = 1')
    .get() as { password_hash: string; salt: string } | undefined;

  if (!row) {
    return { ok: false, error: 'Owner setup is required before signing in.' };
  }

  if (!verifyPassword(password, row.password_hash, row.salt)) {
    logActivity('warn', 'auth', 'Failed login attempt');
    return { ok: false, error: 'Invalid credentials.' };
  }

  const token = issueSessionToken();
  logActivity('info', 'auth', 'Owner signed in to dashboard');
  return { ok: true, token };
}

export function issueSessionToken(): string {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)').run(tokenHash, expiresAt);
  return token;
}

export function validateSessionToken(rawToken: string | undefined): boolean {
  if (!rawToken) return false;
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(`SELECT token_hash FROM sessions WHERE token_hash = ? AND datetime(expires_at) > datetime('now')`)
    .get(tokenHash);
  return Boolean(row);
}

export function revokeSessionToken(rawToken: string | undefined): void {
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function revokeOtherSessions(rawToken: string | undefined): number {
  if (!rawToken) return 0;
  const currentHash = hashToken(rawToken);
  const info = db.prepare('DELETE FROM sessions WHERE token_hash != ?').run(currentHash);
  logActivity('info', 'auth', `Revoked ${info.changes} other active session(s)`);
  return info.changes;
}

export function changeOwnerPassword(
  currentPassword: string,
  newPassword: string
): { ok: boolean; error?: string } {
  const envPass = process.env.ADMIN_PASSWORD?.trim();
  if (envPass) {
    return {
      ok: false,
      error: 'Passcode is managed via ADMIN_PASSWORD environment variable and cannot be changed from the UI.',
    };
  }

  const row = db
    .prepare('SELECT password_hash, salt FROM auth_config WHERE id = 1')
    .get() as { password_hash: string; salt: string } | undefined;

  if (!row) {
    return { ok: false, error: 'Owner account is not initialized.' };
  }
  if (!verifyPassword(currentPassword, row.password_hash, row.salt)) {
    logActivity('warn', 'auth', 'Failed passcode change attempt (incorrect current passcode)');
    return { ok: false, error: 'Current passcode is incorrect.' };
  }
  if (!newPassword || newPassword.length < 8) {
    return { ok: false, error: 'New passcode must be at least 8 characters long.' };
  }

  const { hash, salt } = hashPassword(newPassword);
  db.prepare(`UPDATE auth_config SET password_hash = ?, salt = ?, updated_at = datetime('now') WHERE id = 1`).run(
    hash,
    salt
  );
  logActivity('success', 'auth', 'Owner passcode updated via Account Settings');
  return { ok: true };
}

export function extractBearerToken(authHeader: string | undefined): string | undefined {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return undefined;
  return authHeader.slice(7).trim() || undefined;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req.headers.authorization);
  if (!validateSessionToken(token)) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  next();
}
