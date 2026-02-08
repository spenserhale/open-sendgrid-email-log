import type { OselConfig } from '../config/types';

function assertIdentifier(identifier: string): void {
  if (!/^[a-z][a-z0-9_]*$/.test(identifier)) {
    throw new Error(`Unsafe SQL identifier: ${identifier}`);
  }
}

function toColumnType(type: 'text' | 'integer'): 'TEXT' | 'INTEGER' {
  return type === 'integer' ? 'INTEGER' : 'TEXT';
}

function toJsonPath(key: string): string {
  const escaped = key.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `$."${escaped}"`;
}

function toGeneratedColumnSql(field: { name: string; type: 'text' | 'integer'; uniqueArg?: string }): string {
  const key = field.uniqueArg ?? field.name;
  const path = toJsonPath(key).replace(/'/g, "''");
  const castType = field.type === 'integer' ? 'INTEGER' : 'TEXT';
  return `    ${field.name} ${toColumnType(field.type)} GENERATED ALWAYS AS (CAST(json_extract(unique_args, '${path}') AS ${castType})) STORED`;
}

export function generateMigrationSql(config: OselConfig): string {
  for (const field of config.customFields) {
    assertIdentifier(field.name);
  }

  const physicalColumns = config.customFields.filter((field) => field.column !== false);

  const customColumnSql = physicalColumns.map((field) => toGeneratedColumnSql(field)).join(',\n');

  const coreColumns = [
    '    id              INTEGER PRIMARY KEY AUTOINCREMENT',
    '    account_key     TEXT NOT NULL',
    '    email           TEXT NOT NULL',
    '    event           TEXT NOT NULL',
    '    timestamp       INTEGER NOT NULL',
    '    sg_event_id     TEXT NOT NULL UNIQUE',
    '    sg_message_id   TEXT',
    '    reason          TEXT',
    '    status          TEXT',
    "    unique_args     TEXT NOT NULL DEFAULT '{}'",
    '    raw_payload     TEXT',
    "    created_at      TEXT DEFAULT (datetime('now'))",
    '    synced_at       TEXT',
  ];

  if (customColumnSql.length > 0) {
    coreColumns.push(customColumnSql);
  }

  const customIndexes = physicalColumns
    .filter((field) => field.indexed !== false)
    .map((field) => `CREATE INDEX IF NOT EXISTS idx_events_${field.name} ON events(${field.name});`)
    .join('\n');

  return `CREATE TABLE IF NOT EXISTS events (\n${coreColumns.join(',\n')}\n);\n\nCREATE INDEX IF NOT EXISTS idx_events_account_key ON events(account_key);\nCREATE INDEX IF NOT EXISTS idx_events_email ON events(email);\nCREATE INDEX IF NOT EXISTS idx_events_event ON events(event);\nCREATE INDEX IF NOT EXISTS idx_events_timestamp ON events(timestamp);\nCREATE INDEX IF NOT EXISTS idx_events_sg_message_id ON events(sg_message_id);\nCREATE INDEX IF NOT EXISTS idx_events_unsynced ON events(created_at) WHERE synced_at IS NULL;\n${customIndexes ? `\n${customIndexes}\n` : ''}\nCREATE TABLE IF NOT EXISTS sync_cursor (\n    id              INTEGER PRIMARY KEY CHECK (id = 1),\n    last_synced_at  TEXT NOT NULL,\n    last_event_id   INTEGER,\n    updated_at      TEXT DEFAULT (datetime('now'))\n);\n\nINSERT OR IGNORE INTO sync_cursor (id, last_synced_at, last_event_id)\nVALUES (1, '1970-01-01T00:00:00Z', 0);\n`;
}
