import { describe, expect, it } from 'vitest';
import { normalizeUniqueArgs } from '../src/services/ingestion';

describe('normalizeUniqueArgs', () => {
  it('merges unique_args and custom_args', () => {
    const values = normalizeUniqueArgs({
      email: 'patient@example.com',
      event: 'delivered',
      timestamp: 1,
      sg_event_id: 'evt-1',
      unique_args: { site_id: '42' },
      custom_args: { campaign_type: 'recall' },
    });
    expect(values).toEqual({ site_id: '42', campaign_type: 'recall' });
  });

  it('custom_args values override unique_args on key conflicts', () => {
    const values = normalizeUniqueArgs({
      email: 'patient@example.com',
      event: 'delivered',
      timestamp: 1,
      sg_event_id: 'evt-2',
      unique_args: { siteId: '1000' },
      custom_args: { siteId: '4193' },
    });
    expect(values).toEqual({ siteId: '4193' });
  });
});
