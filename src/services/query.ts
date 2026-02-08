import type { CustomFieldDefinition } from '../config/types';

const NON_FILTER_PARAMS = new Set(['limit', 'offset']);

export interface QueryBuildResult {
  sql: string;
  bindings: unknown[];
  hasFilter: boolean;
}

function toUnix(isoDate: string): number {
  const value = Date.parse(isoDate);
  if (Number.isNaN(value)) {
    throw new Error(`Invalid date value: ${isoDate}`);
  }
  return Math.floor(value / 1000);
}

function parseIntSafe(value: string, label: string): number {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) {
    throw new Error(`Invalid integer for ${label}: ${value}`);
  }
  return parsed;
}

function toJsonPath(root: 'unique_args' | 'custom_args' | 'root', key: string): string {
  const escaped = key.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  if (root === 'root') {
    return `$."${escaped}"`;
  }
  return `$."${root}"."${escaped}"`;
}

function buildJsonFilterCondition(field: CustomFieldDefinition): { condition: string; pathBindings: string[] } {
  const key = field.uniqueArg ?? field.name;
  const pathBindings = [toJsonPath('unique_args', key), toJsonPath('custom_args', key), toJsonPath('root', key)];

  if (field.type === 'integer') {
    return {
      condition: `COALESCE(
        CAST(json_extract(raw_payload, ?) AS INTEGER),
        CAST(json_extract(raw_payload, ?) AS INTEGER),
        CAST(json_extract(raw_payload, ?) AS INTEGER)
      ) = ?`,
      pathBindings,
    };
  }

  return {
    condition: `COALESCE(
      CAST(json_extract(raw_payload, ?) AS TEXT),
      CAST(json_extract(raw_payload, ?) AS TEXT),
      CAST(json_extract(raw_payload, ?) AS TEXT)
    ) = ?`,
    pathBindings,
  };
}

export function buildQuery(
  params: Record<string, string | undefined>,
  fieldDefs: CustomFieldDefinition[],
): QueryBuildResult {
  const conditions: string[] = [];
  const bindings: unknown[] = [];

  if (params.account) {
    conditions.push('account_key = ?');
    bindings.push(params.account);
  }

  if (params.email) {
    conditions.push('email = ?');
    bindings.push(params.email);
  }

  if (params.event) {
    conditions.push('event = ?');
    bindings.push(params.event);
  }

  if (params.sg_message_id) {
    conditions.push('sg_message_id = ?');
    bindings.push(params.sg_message_id);
  }

  if (params.from) {
    conditions.push('timestamp >= ?');
    bindings.push(toUnix(params.from));
  }

  if (params.to) {
    conditions.push('timestamp <= ?');
    bindings.push(toUnix(params.to));
  }

  const customMap = new Map(fieldDefs.map((field) => [field.name, field]));
  for (const [key, value] of Object.entries(params)) {
    if (!value || !customMap.has(key)) {
      continue;
    }

    const definition = customMap.get(key);
    if (!definition) {
      continue;
    }

    const bindingValue = definition.type === 'integer' ? parseIntSafe(value, key) : value;
    if (definition.column === false) {
      const { condition, pathBindings } = buildJsonFilterCondition(definition);
      conditions.push(condition);
      bindings.push(...pathBindings, bindingValue);
      continue;
    }

    conditions.push(`${key} = ?`);
    bindings.push(bindingValue);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = params.limit ? Math.min(parseIntSafe(params.limit, 'limit'), 200) : 50;
  const offset = params.offset ? parseIntSafe(params.offset, 'offset') : 0;

  const hasFilter = Object.entries(params).some(([key, value]) => {
    if (!value) {
      return false;
    }
    return !NON_FILTER_PARAMS.has(key);
  });

  return {
    sql: `SELECT * FROM events ${where} ORDER BY timestamp DESC LIMIT ? OFFSET ?`,
    bindings: [...bindings, limit, offset],
    hasFilter,
  };
}
