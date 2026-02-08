import { defineConfig } from './src/lib/define-config';

export default defineConfig({
  accounts: [
    {
      key: 'transactional',
      label: 'Transactional Emails',
      publicKeySecret: 'SENDGRID_WEBHOOK_KEY_TRANSACTIONAL',
    },
    {
      key: 'marketing',
      label: 'Marketing Campaigns',
      publicKeySecret: 'SENDGRID_WEBHOOK_KEY_MARKETING',
    },
  ],
  customFields: [
    { name: 'site_id', type: 'integer' },
    { name: 'campaign_type', type: 'text', uniqueArg: 'campaign_type' },
  ],
  sync: {
    enabled: true,
    schedule: '0 * * * *',
    batchSize: 500,
    maxEventsPerRun: 5000,
    endpoint: {
      url: 'https://cms.example.com/api/email-events',
      method: 'POST',
    },
    auth: {
      type: 'bearer',
      secretName: 'SYNC_AUTH_TOKEN',
    },
  },
  webhook: {
    verification: true,
    storeRawPayload: false,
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
});
