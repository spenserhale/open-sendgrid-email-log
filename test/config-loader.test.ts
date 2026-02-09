import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/loader';
import type { OselConfig } from '../src/config/types';

function makeBaseConfig(): OselConfig {
  return {
    accounts: [
      {
        key: 'transactional',
        label: 'Transactional',
        publicKeySecret: 'SENDGRID_WEBHOOK_KEY_TRANSACTIONAL',
      },
    ],
    customFields: [{ name: 'site_id', type: 'integer' }],
    sync: {
      enabled: true,
      schedule: '0 * * * *',
      batchSize: 100,
      maxEventsPerRun: 1000,
      endpoint: {
        url: 'https://example.com/sync',
        method: 'POST',
      },
      auth: {
        type: 'bearer',
        secretName: 'SYNC_AUTH_TOKEN',
      },
    },
    webhook: {
      verification: true,
    },
    api: {
      auth: {
        type: 'bearer',
        secretName: 'API_AUTH_TOKEN',
      },
    },
    retention: {
      days: 90,
    },
  };
}

describe('loadConfig', () => {
  it('defaults webhook.storeRawPayload to false', () => {
    const loaded = loadConfig(makeBaseConfig());
    expect(loaded.webhook.storeRawPayload).toBe(false);
  });

  it('allows column:false fields with raw payload storage disabled', () => {
    const config = makeBaseConfig();
    config.customFields = [{ name: 'tenant_id', type: 'integer', column: false }];

    const loaded = loadConfig(config);
    expect(loaded.customFields[0].column).toBe(false);
    expect(loaded.webhook.storeRawPayload).toBe(false);
  });

  it('allows sync auth without secretName', () => {
    const config = makeBaseConfig();
    config.sync.auth = { type: 'bearer' };

    const loaded = loadConfig(config);
    expect(loaded.sync.auth.secretName).toBeUndefined();
  });
});
