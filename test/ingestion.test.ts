import { describe, expect, it } from 'vitest';
import { extractCustomFields } from '../src/services/ingestion';
import type { CustomFieldDefinition } from '../src/config/types';

describe('extractCustomFields', () => {
  const fields: CustomFieldDefinition[] = [
    { name: 'site_id', type: 'integer', uniqueArg: 'site_id' },
    { name: 'campaign_type', type: 'text', uniqueArg: 'campaign_type' },
  ];

  it('casts configured integer fields and keeps text fields', () => {
    const values = extractCustomFields({ site_id: '42', campaign_type: 'recall' }, fields);
    expect(values).toEqual({ site_id: 42, campaign_type: 'recall' });
  });

  it('returns null for missing values or non-integer values', () => {
    const values = extractCustomFields({ site_id: 'not-an-int' }, fields);
    expect(values).toEqual({ site_id: null, campaign_type: null });
  });
});
