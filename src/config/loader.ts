import type { OselConfig } from './types';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Config validation error: ${message}`);
  }
}

function isSqlIdentifier(name: string): boolean {
  return /^[a-z][a-z0-9_]*$/.test(name);
}

export function validateConfig(config: OselConfig): OselConfig {
  assert(config.accounts.length > 0, 'at least one account is required');

  const accountKeys = new Set<string>();
  for (const account of config.accounts) {
    assert(isSqlIdentifier(account.key), `account key '${account.key}' must be url-safe (lowercase, numbers, underscore)`);
    assert(account.publicKeySecret.length > 0, `account '${account.key}' missing publicKeySecret`);
    assert(!accountKeys.has(account.key), `duplicate account key '${account.key}'`);
    accountKeys.add(account.key);
  }

  const customNames = new Set<string>();
  for (const field of config.customFields) {
    assert(isSqlIdentifier(field.name), `custom field '${field.name}' is not a safe SQL identifier`);
    const uniqueArg = field.uniqueArg ?? field.name;
    assert(uniqueArg.length > 0, `custom field '${field.name}' has an empty uniqueArg`);
    assert(!customNames.has(field.name), `duplicate custom field name '${field.name}'`);
    if (field.column === false && field.indexed === true) {
      throw new Error(`Config validation error: custom field '${field.name}' cannot be indexed when column is false`);
    }
    customNames.add(field.name);
  }

  const storeRawPayload = config.webhook.storeRawPayload === true;
  if (!storeRawPayload) {
    const queryOnlyField = config.customFields.find((field) => field.column === false);
    if (queryOnlyField) {
      throw new Error(
        `Config validation error: custom field '${queryOnlyField.name}' uses column:false but webhook.storeRawPayload is false`,
      );
    }
  }

  assert(config.sync.batchSize > 0, 'sync.batchSize must be greater than 0');
  assert(config.sync.maxEventsPerRun > 0, 'sync.maxEventsPerRun must be greater than 0');

  if (config.api.auth.type !== 'none') {
    assert(Boolean(config.api.auth.secretName), 'api.auth.secretName is required when auth type is not none');
  }

  if (config.api.auth.type === 'header') {
    assert(Boolean(config.api.auth.headerName), 'api.auth.headerName is required for header auth');
  }

  if (config.sync.auth.type !== 'none') {
    assert(Boolean(config.sync.auth.secretName), 'sync.auth.secretName is required when auth type is not none');
  }

  if (config.sync.auth.type === 'header') {
    assert(Boolean(config.sync.auth.headerName), 'sync.auth.headerName is required for header auth');
  }

  if (config.retention) {
    assert(config.retention.days >= 0, 'retention.days cannot be negative');
  }

  return config;
}

export function loadConfig(config: OselConfig): OselConfig {
  const validated = validateConfig(config);

  return {
    ...validated,
    webhook: {
      ...validated.webhook,
      storeRawPayload: validated.webhook.storeRawPayload === true,
    },
    customFields: validated.customFields.map((field) => ({
      ...field,
      uniqueArg: field.uniqueArg ?? field.name,
      column: field.column !== false,
    })),
  };
}
