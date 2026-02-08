export type SqliteColumnType = 'text' | 'integer';

export interface AccountDefinition {
  key: string;
  label: string;
  publicKeySecret: string;
}

export interface CustomFieldDefinition {
  name: string;
  type: SqliteColumnType;
  uniqueArg?: string;
  column?: boolean;
  indexed?: boolean;
  description?: string;
  meta?: Record<string, unknown>;
}

export interface AuthConfig {
  type: 'bearer' | 'basic' | 'header' | 'none';
  secretName?: string;
  headerName?: string;
}

export interface SyncConfig {
  enabled: boolean;
  schedule: string;
  batchSize: number;
  maxEventsPerRun: number;
  endpoint: {
    url: string;
    method: 'POST' | 'PUT';
  };
  auth: AuthConfig;
  transformPayload?: (events: EventRow[]) => unknown;
}

export interface OselConfig {
  accounts: AccountDefinition[];
  customFields: CustomFieldDefinition[];
  sync: SyncConfig;
  webhook: {
    verification: boolean;
    storeRawPayload?: boolean;
  };
  api: { auth: AuthConfig };
  retention?: { days: number };
}

export interface EventRow {
  id: number;
  account_key: string;
  email: string;
  event: string;
  timestamp: number;
  sg_event_id: string;
  sg_message_id: string | null;
  reason: string | null;
  status: string | null;
  unique_args: string;
  raw_payload: string | null;
  created_at: string;
  synced_at: string | null;
  [key: string]: string | number | null;
}
