import { describe, expect, it } from 'vitest';
import { buildQuery } from '../src/services/query';
import type { CustomFieldDefinition } from '../src/config/types';

const fields: CustomFieldDefinition[] = [
  { name: 'site_id', type: 'integer' },
  { name: 'campaign_type', type: 'text', uniqueArg: 'campaign_type' },
  { name: 'tenant_id', type: 'integer', uniqueArg: 'tenant-id', column: false },
];

describe('buildQuery', () => {
  it('builds query with core and custom filters', () => {
    const query = buildQuery(
      {
        account: 'transactional',
        event: 'delivered',
        site_id: '45',
        limit: '10',
        offset: '5',
      },
      fields,
    );

    expect(query.hasFilter).toBe(true);
    expect(query.sql).toContain('WHERE account_key = ? AND event = ? AND site_id = ?');
    expect(query.bindings).toEqual(['transactional', 'delivered', 45, 10, 5]);
  });

  it('marks no-filter queries correctly', () => {
    const query = buildQuery({ limit: '20', offset: '0' }, fields);
    expect(query.hasFilter).toBe(false);
  });

  it('caps limit at 200', () => {
    const query = buildQuery({ account: 'marketing', limit: '9999' }, fields);
    expect(query.bindings.at(-2)).toBe(200);
  });

  it('uses unique_args JSON filtering for query-only fields', () => {
    const query = buildQuery({ tenant_id: '8' }, fields);
    expect(query.sql).toContain('json_extract(unique_args, ?)');
    expect(query.bindings).toEqual(['$."tenant-id"', 8, 50, 0]);
  });
});
