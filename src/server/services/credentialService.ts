import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const KEY_FILE = path.join(DATA_DIR, '.vault_key');

let cachedMasterKey: Buffer | null = null;
const registeredSecrets = new Set<string>();

function getMasterKey(): Buffer {
  if (cachedMasterKey) return cachedMasterKey;

  const envKey = process.env.ENCRYPTION_KEY?.trim();
  if (envKey && envKey.length >= 16) {
    cachedMasterKey = crypto.scryptSync(envKey, 'sacred-discord-vault-salt-v1', 32);
    return cachedMasterKey;
  }

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }

  if (fs.existsSync(KEY_FILE)) {
    const hex = fs.readFileSync(KEY_FILE, 'utf8').trim();
    if (hex.length === 64) {
      cachedMasterKey = Buffer.from(hex, 'hex');
      return cachedMasterKey;
    }
  }

  const generated = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE, generated.toString('hex'), { mode: 0o600 });
  cachedMasterKey = generated;
  return cachedMasterKey;
}

export function registerSecretForRedaction(secret: string | undefined | null): void {
  if (secret && secret.trim().length >= 8) {
    registeredSecrets.add(secret.trim());
  }
}

export function encryptSecret(plaintext: string): string {
  const clean = plaintext.trim();
  if (!clean) return '';
  registerSecretForRedaction(clean);
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string | null | undefined): string {
  if (!payload || !payload.includes(':')) return '';
  try {
    const parts = payload.split(':');
    if (parts.length !== 3) return '';
    const [ivHex, tagHex, dataHex] = parts;
    const key = getMasterKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]).toString('utf8');
    registerSecretForRedaction(decrypted);
    return decrypted;
  } catch {
    return '';
  }
}

export function maskSecretHint(secret: string | null | undefined): string {
  if (!secret || secret.length < 6) return secret ? '••••' : '';
  return `••••••${secret.slice(-4)}`;
}

export function redactSecrets(input: unknown): string {
  let text = typeof input === 'string' ? input : String(input ?? '');
  if (!text) return '';

  // Redact explicitly registered secrets
  for (const secret of registeredSecrets) {
    if (secret.length >= 8 && text.includes(secret)) {
      text = text.split(secret).join('[REDACTED]');
    }
  }

  // Redact common API key & Discord bot token patterns
  text = text
    .replace(/[MN][A-Za-z\d]{23,28}\.[A-Za-z\d_-]{6}\.[A-Za-z\d_-]{27,40}/g, '[REDACTED_DISCORD_TOKEN]')
    .replace(/sk-ant-[A-Za-z0-9_-]{12,}/g, '[REDACTED_ANTHROPIC_KEY]')
    .replace(/sk-[A-Za-z0-9_-]{16,}/g, '[REDACTED_API_KEY]')
    .replace(/xai-[A-Za-z0-9_-]{16,}/g, '[REDACTED_XAI_KEY]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_GEMINI_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._-]{16,}/gi, 'Bearer [REDACTED]');

  return text;
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}
