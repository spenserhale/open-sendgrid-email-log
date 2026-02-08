import { z } from 'zod';

const rawEventSchema = z
  .object({
    email: z.string().min(1),
    event: z.string().min(1),
    timestamp: z.union([z.number().int(), z.string().min(1)]),
    sg_event_id: z.string().min(1),
    sg_message_id: z.union([z.string(), z.number()]).optional().nullable(),
    url: z.string().optional().nullable(),
    reason: z.string().optional().nullable(),
    status: z.string().optional().nullable(),
    unique_args: z.record(z.string(), z.unknown()).optional().nullable(),
    custom_args: z.record(z.string(), z.unknown()).optional().nullable(),
  })
  .passthrough();

export type ParsedSendgridEvent = z.infer<typeof rawEventSchema>;

function parseTimestamp(value: string | number): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.floor(value);
  }

  const asString = String(value).trim();
  if (/^\d+$/.test(asString)) {
    const parsed = Number.parseInt(asString, 10);
    return Number.isNaN(parsed) ? null : parsed;
  }

  const parsedDate = Date.parse(asString);
  if (!Number.isNaN(parsedDate)) {
    return Math.floor(parsedDate / 1000);
  }

  return null;
}

export function normalizeUniqueArgs(event: ParsedSendgridEvent): Record<string, unknown> {
  const normalized: Record<string, unknown> = {};

  if (event.unique_args && typeof event.unique_args === 'object') {
    Object.assign(normalized, event.unique_args);
  }

  if (event.custom_args && typeof event.custom_args === 'object') {
    Object.assign(normalized, event.custom_args);
  }

  return normalized;
}

export function parseWebhookPayload(payload: unknown): ParsedSendgridEvent[] {
  return z.array(rawEventSchema).parse(payload);
}

interface PersistInput {
  db: D1Database;
  accountKey: string;
  events: ParsedSendgridEvent[];
  storeRawPayload: boolean;
}

export async function persistEvents({ db, accountKey, events, storeRawPayload }: PersistInput): Promise<number> {
  if (events.length === 0) {
    return 0;
  }

  const columns = [
    'account_key',
    'email',
    'event',
    'timestamp',
    'sg_event_id',
    'sg_message_id',
    'reason',
    'status',
    'unique_args',
    'raw_payload',
  ];

  const valueExpressions = columns.map((column) => (column === 'unique_args' ? 'json(?)' : '?'));
  const sql = `INSERT OR IGNORE INTO events (${columns.join(', ')}) VALUES (${valueExpressions.join(', ')})`;

  const statements: D1PreparedStatement[] = [];

  for (const event of events) {
    const timestamp = parseTimestamp(event.timestamp);
    if (timestamp === null) {
      continue;
    }

    const uniqueArgs = normalizeUniqueArgs(event);

    const bindings: Array<string | number | null> = [
      accountKey,
      String(event.email),
      String(event.event),
      timestamp,
      String(event.sg_event_id),
      event.sg_message_id === undefined || event.sg_message_id === null ? null : String(event.sg_message_id),
      event.reason ?? null,
      event.status ?? null,
      JSON.stringify(uniqueArgs),
      storeRawPayload ? JSON.stringify(event) : null,
    ];

    statements.push(db.prepare(sql).bind(...bindings));
  }

  if (statements.length === 0) {
    return 0;
  }

  await db.batch(statements);
  return statements.length;
}
