import type { AuthConfig, EventRow, OselConfig } from '../config/types';
import type { WorkerEnv } from '../types';

interface CursorRow {
  last_synced_at: string;
  last_event_id: number;
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function getSecret(env: WorkerEnv, secretName?: string): string {
  if (!secretName) {
    throw new Error('Missing secretName for auth configuration');
  }

  const value = env[secretName];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Missing secret value for '${secretName}'`);
  }

  return value;
}

function buildAuthHeaders(auth: AuthConfig, env: WorkerEnv): Headers {
  const headers = new Headers();

  if (auth.type === 'none') {
    return headers;
  }

  const secret = getSecret(env, auth.secretName);

  if (auth.type === 'bearer') {
    headers.set('Authorization', `Bearer ${secret}`);
    return headers;
  }

  if (auth.type === 'basic') {
    const token = secret.includes(':') ? btoa(secret) : secret;
    headers.set('Authorization', `Basic ${token}`);
    return headers;
  }

  if (!auth.headerName) {
    throw new Error('header auth requires headerName');
  }

  headers.set(auth.headerName, secret);
  return headers;
}

function makeDefaultPayload(events: EventRow[]) {
  return {
    source: 'open-sendgrid-email-log',
    batch_id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    events,
  };
}

async function ensureCursor(db: D1Database): Promise<CursorRow> {
  await db
    .prepare(
      `INSERT OR IGNORE INTO sync_cursor (id, last_synced_at, last_event_id)
       VALUES (1, '1970-01-01T00:00:00Z', 0)`,
    )
    .run();

  const result = await db
    .prepare('SELECT last_synced_at, last_event_id FROM sync_cursor WHERE id = 1')
    .first<{ last_synced_at: string; last_event_id: number | null }>();

  if (!result) {
    return { last_synced_at: '1970-01-01T00:00:00Z', last_event_id: 0 };
  }

  return {
    last_synced_at: result.last_synced_at,
    last_event_id: result.last_event_id ?? 0,
  };
}

async function fetchPendingEvents(db: D1Database, cursor: CursorRow, limit: number): Promise<EventRow[]> {
  const query = `
    SELECT *
    FROM events
    WHERE (
      created_at > ?
      OR (created_at = ? AND id > ?)
    )
    ORDER BY created_at ASC, id ASC
    LIMIT ?
  `;

  const rows = await db
    .prepare(query)
    .bind(cursor.last_synced_at, cursor.last_synced_at, cursor.last_event_id, limit)
    .all<EventRow>();

  return rows.results;
}

async function markBatchSynced(db: D1Database, events: EventRow[], cursor: CursorRow): Promise<CursorRow> {
  const ids = events.map((event) => event.id);
  const placeholders = ids.map(() => '?').join(', ');
  const lastEvent = events[events.length - 1];

  const statements = [
    db
      .prepare('UPDATE sync_cursor SET last_synced_at = ?, last_event_id = ?, updated_at = datetime(\'now\') WHERE id = 1')
      .bind(lastEvent.created_at, lastEvent.id),
    db.prepare(`UPDATE events SET synced_at = datetime('now') WHERE id IN (${placeholders})`).bind(...ids),
  ];

  await db.batch(statements);

  return {
    ...cursor,
    last_synced_at: lastEvent.created_at,
    last_event_id: lastEvent.id,
  };
}

export async function runSync(env: WorkerEnv, config: OselConfig): Promise<void> {
  if (!config.sync.enabled) {
    return;
  }

  const db = env.DB;
  let cursor = await ensureCursor(db);
  const events = await fetchPendingEvents(db, cursor, config.sync.maxEventsPerRun);

  if (events.length === 0) {
    return;
  }

  const authHeaders = buildAuthHeaders(config.sync.auth, env);
  const batches = chunk(events, config.sync.batchSize);

  for (const batch of batches) {
    const payload = config.sync.transformPayload ? config.sync.transformPayload(batch) : makeDefaultPayload(batch);

    const headers = new Headers(authHeaders);
    headers.set('Content-Type', 'application/json');

    const response = await fetch(config.sync.endpoint.url, {
      method: config.sync.endpoint.method,
      headers,
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Sync endpoint failed (${response.status}): ${body}`);
    }

    cursor = await markBatchSynced(db, batch, cursor);
  }
}
