import { z } from 'zod';
import type { CustomFieldDefinition } from '../config/types';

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
  })
  .passthrough();

export type ParsedSendgridEvent = z.infer<typeof rawEventSchema>;

function parseTimestamp(value: string | number): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.floor(value);
  }

  const parsed = Number.parseInt(String(value), 10);
  return Number.isNaN(parsed) ? null : parsed;
}

export function extractCustomFields(
  uniqueArgs: Record<string, unknown>,
  fieldDefs: CustomFieldDefinition[],
): Record<string, string | number | null> {
  const extracted: Record<string, string | number | null> = {};

  for (const field of fieldDefs) {
    const raw = uniqueArgs[field.uniqueArg];
    if (raw === undefined || raw === null) {
      extracted[field.name] = null;
      continue;
    }

    if (field.type === 'integer') {
      const parsed = Number.parseInt(String(raw), 10);
      extracted[field.name] = Number.isNaN(parsed) ? null : parsed;
      continue;
    }

    extracted[field.name] = String(raw);
  }

  return extracted;
}

export function parseWebhookPayload(payload: unknown): ParsedSendgridEvent[] {
  return z.array(rawEventSchema).parse(payload);
}

interface PersistInput {
  db: D1Database;
  accountKey: string;
  events: ParsedSendgridEvent[];
  fieldDefs: CustomFieldDefinition[];
}

export async function persistEvents({ db, accountKey, events, fieldDefs }: PersistInput): Promise<number> {
  if (events.length === 0) {
    return 0;
  }

  const customColumns = fieldDefs.map((field) => field.name);
  const columns = [
    'account_key',
    'email',
    'event',
    'timestamp',
    'sg_event_id',
    'sg_message_id',
    'url',
    'reason',
    'status',
    'raw_payload',
    ...customColumns,
  ];

  const placeholders = columns.map(() => '?').join(', ');
  const sql = `INSERT OR IGNORE INTO events (${columns.join(', ')}) VALUES (${placeholders})`;

  const statements: D1PreparedStatement[] = [];

  for (const event of events) {
    const timestamp = parseTimestamp(event.timestamp);
    if (timestamp === null) {
      continue;
    }

    const uniqueArgs =
      event.unique_args && typeof event.unique_args === 'object' ? event.unique_args : ({} as Record<string, unknown>);
    const customValues = extractCustomFields(uniqueArgs, fieldDefs);

    const bindings: Array<string | number | null> = [
      accountKey,
      String(event.email),
      String(event.event),
      timestamp,
      String(event.sg_event_id),
      event.sg_message_id === undefined || event.sg_message_id === null ? null : String(event.sg_message_id),
      event.url ?? null,
      event.reason ?? null,
      event.status ?? null,
      JSON.stringify(event),
      ...customColumns.map((column) => customValues[column]),
    ];

    statements.push(db.prepare(sql).bind(...bindings));
  }

  if (statements.length === 0) {
    return 0;
  }

  await db.batch(statements);
  return statements.length;
}
