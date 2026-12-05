import zlib from 'zlib';
import { Pool } from 'pg';

export interface PgSyncStatus {
  mode: 'postgresql' | 'sqlite';
  connected: boolean;
  host: string;
  lastSyncedAt: string | null;
  lastError: string | null;
  lastByteSize: number;
  pendingSync: boolean;
}

let pool: Pool | null = null;
let connected = false;
let hostLabel = '';
let lastSyncedAt: string | null = null;
let lastError: string | null = null;
let lastByteSize = 0;
let pendingSync = false;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let syncInFlight: Promise<{ ok: boolean; syncedAt?: string; byteSize?: number; error?: string }> | null = null;
let serializeFn: (() => Buffer) | null = null;

const DEBOUNCE_MS = 2500;
const SNAPSHOT_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS sacred_db_snapshots (
    id INTEGER PRIMARY KEY,
    payload BYTEA NOT NULL,
    byte_size INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
`;

function getDatabaseUrl(): string {
  return (process.env.DATABASE_URL || '').trim();
}

function parseSafeHost(urlStr: string): string {
  try {
    const parsed = new URL(urlStr);
    return parsed.hostname || 'postgres';
  } catch {
    return 'postgres';
  }
}

function shouldUseSsl(urlStr: string): boolean | { rejectUnauthorized: false } {
  const lower = urlStr.toLowerCase();
  if (lower.includes('sslmode=disable')) return false;
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) return false;
  return { rejectUnauthorized: false };
}

export function isPostgresConfigured(): boolean {
  const url = getDatabaseUrl();
  return /^postgres(ql)?:\/\//i.test(url);
}

export function registerSnapshotSerializer(fn: () => Buffer): void {
  serializeFn = fn;
}

export async function initPostgresAndFetchSnapshot(): Promise<Buffer | null> {
  const url = getDatabaseUrl();
  if (!isPostgresConfigured()) {
    connected = false;
    hostLabel = '';
    return null;
  }

  hostLabel = parseSafeHost(url);

  try {
    pool = new Pool({
      connectionString: url,
      ssl: shouldUseSsl(url),
      max: 3,
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 15000,
    });

    pool.on('error', (err) => {
      lastError = err.message;
      connected = false;
    });

    await pool.query(SNAPSHOT_TABLE_SQL);
    connected = true;
    lastError = null;

    const res = await pool.query<{ payload: Buffer; byte_size: number; updated_at: Date }>(
      `SELECT payload, byte_size, updated_at FROM sacred_db_snapshots WHERE id = 1`
    );

    const row = res.rows[0];
    if (row?.payload && Buffer.isBuffer(row.payload) && row.payload.byteLength > 0) {
      const rawSqlite = zlib.gunzipSync(row.payload);
      lastSyncedAt = row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString();
      lastByteSize = row.payload.byteLength;
      console.log(
        `[DB] Restored database snapshot from PostgreSQL (${hostLabel}, ${(rawSqlite.byteLength / 1024).toFixed(1)} KB uncompressed).`
      );
      return rawSqlite;
    }

    console.log(`[DB] Connected to PostgreSQL (${hostLabel}). No existing snapshot found — will initialize fresh.`);
    return null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    lastError = msg;
    connected = false;
    console.error(`[DB] PostgreSQL connection failed (${hostLabel}), falling back to local SQLite:`, msg);
    return null;
  }
}

export function schedulePostgresSync(): void {
  if (!pool || !isPostgresConfigured()) return;
  pendingSync = true;
  if (syncTimer) {
    clearTimeout(syncTimer);
  }
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void flushDatabaseToPostgres(false);
  }, DEBOUNCE_MS);
}

export async function flushDatabaseToPostgres(
  force = false
): Promise<{ ok: boolean; syncedAt?: string; byteSize?: number; error?: string }> {
  if (!isPostgresConfigured()) {
    return { ok: false, error: 'DATABASE_URL is not configured.' };
  }
  if (!pool) {
    return { ok: false, error: lastError || 'PostgreSQL pool is not initialized.' };
  }
  if (!force && !pendingSync) {
    return { ok: true, syncedAt: lastSyncedAt || undefined, byteSize: lastByteSize };
  }
  if (!serializeFn) {
    return { ok: false, error: 'Database serializer is not registered.' };
  }

  if (syncTimer) {
    clearTimeout(syncTimer);
    syncTimer = null;
  }

  if (syncInFlight) {
    await syncInFlight;
    if (!force && !pendingSync) {
      return { ok: true, syncedAt: lastSyncedAt || undefined, byteSize: lastByteSize };
    }
  }

  const run = (async () => {
    try {
      pendingSync = false;
      const rawBuf = serializeFn!();
      const compressed = zlib.gzipSync(rawBuf, { level: 6 });

      const res = await pool!.query<{ updated_at: Date }>(
        `INSERT INTO sacred_db_snapshots (id, payload, byte_size, updated_at)
         VALUES (1, $1, $2, NOW())
         ON CONFLICT (id) DO UPDATE
         SET payload = EXCLUDED.payload,
             byte_size = EXCLUDED.byte_size,
             updated_at = NOW()
         RETURNING updated_at`,
        [compressed, compressed.byteLength]
      );

      connected = true;
      lastError = null;
      lastByteSize = compressed.byteLength;
      lastSyncedAt = res.rows[0]?.updated_at
        ? new Date(res.rows[0].updated_at).toISOString()
        : new Date().toISOString();

      return { ok: true, syncedAt: lastSyncedAt, byteSize: lastByteSize };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastError = msg;
      connected = false;
      pendingSync = true;
      console.error('[DB] Failed to sync snapshot to PostgreSQL:', msg);
      return { ok: false, error: msg };
    } finally {
      syncInFlight = null;
    }
  })();

  syncInFlight = run;
  return run;
}

export function getDatabaseSyncStatus(): PgSyncStatus {
  const configured = isPostgresConfigured();
  return {
    mode: configured ? 'postgresql' : 'sqlite',
    connected: configured ? connected : true,
    host: configured ? hostLabel : 'local-sqlite',
    lastSyncedAt,
    lastError,
    lastByteSize,
    pendingSync,
  };
}

export async function closePostgresPool(): Promise<void> {
  if (syncTimer) {
    clearTimeout(syncTimer);
    syncTimer = null;
  }
  if (pool && pendingSync) {
    await flushDatabaseToPostgres(true);
  }
  if (pool) {
    await pool.end().catch(() => {});
    pool = null;
  }
}
