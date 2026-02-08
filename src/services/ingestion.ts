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
    custom_args: z.record(z.string(), z.unknown()).optional().nullable(),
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

function resolveCustomFieldRawValue(event: ParsedSendgridEvent, field: CustomFieldDefinition): unknown {
  const key = field.uniqueArg ?? field.name;
  const uniqueArgs = event.unique_args && typeof event.unique_args === 'object' ? event.unique_args : undefined;
  if (uniqueArgs && key in uniqueArgs) {
    return uniqueArgs[key];
  }

  const customArgs = event.custom_args && typeof event.custom_args === 'object' ? event.custom_args : undefined;
  if (customArgs && key in customArgs) {
    return customArgs[key];
  }

  if (key in event) {
    return event[key];
  }

  return undefined;
}

export function extractCustomFields(event: ParsedSendgridEvent, fieldDefs: CustomFieldDefinition[]): Record<string, string | number | null> {
  const extracted: Record<string, string | number | null> = {};

  for (const field of fieldDefs) {
    const raw = resolveCustomFieldRawValue(event, field);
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
  storeRawPayload: boolean;
}

export async function persistEvents({ db, accountKey, events, fieldDefs, storeRawPayload }: PersistInput): Promise<number> {
  if (events.length === 0) {
    return 0;
  }

  const customColumns = fieldDefs.filter((field) => field.column !== false).map((field) => field.name);
  const columns = [
    'account_key',
    'email',
    'event',
    'timestamp',
    'sg_event_id',
    'sg_message_id',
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

    const customValues = extractCustomFields(event, fieldDefs);

    const bindings: Array<string | number | null> = [
      accountKey,
      String(event.email),
      String(event.event),
      timestamp,
      String(event.sg_event_id),
      event.sg_message_id === undefined || event.sg_message_id === null ? null : String(event.sg_message_id),
      event.reason ?? null,
      event.status ?? null,
      storeRawPayload ? JSON.stringify(event) : null,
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
