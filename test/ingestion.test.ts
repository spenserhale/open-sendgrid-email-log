import { describe, expect, it } from 'vitest';
import { extractCustomFields } from '../src/services/ingestion';
import type { CustomFieldDefinition } from '../src/config/types';

describe('extractCustomFields', () => {
  const fields: CustomFieldDefinition[] = [
    { name: 'site_id', type: 'integer' },
    { name: 'campaign_type', type: 'text', uniqueArg: 'campaign_type' },
  ];

  it('casts configured integer fields and keeps text fields', () => {
    const values = extractCustomFields(
      {
        email: 'patient@example.com',
        event: 'delivered',
        timestamp: 1,
        sg_event_id: 'evt-1',
        unique_args: { site_id: '42' },
        custom_args: { campaign_type: 'recall' },
      },
      fields,
    );
    expect(values).toEqual({ site_id: 42, campaign_type: 'recall' });
  });

  it('returns null for missing values or non-integer values', () => {
    const values = extractCustomFields(
      {
        email: 'patient@example.com',
        event: 'delivered',
        timestamp: 1,
        sg_event_id: 'evt-2',
        site_id: 'not-an-int',
      },
      fields,
    );
    expect(values).toEqual({ site_id: null, campaign_type: null });
  });
});
