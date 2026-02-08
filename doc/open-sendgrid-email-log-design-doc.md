# Design Document: Open SendGrid Email Log

**Author:** Spenser
**Status:** Draft
**Created:** 2026-02-07
**Repository:** `open-sendgrid-email-log`
**Platform:** Cloudflare Workers + D1
**License:** MIT (proposed)

---

## 1. Overview

**Open SendGrid Email Log** is an open-source Cloudflare Workers microservice that captures SendGrid event webhooks, stores them in a D1 database, exposes a query API, and optionally syncs events to a downstream system on a configurable schedule.

The project is designed as a **configurable base** that consumers fork and customize for their specific needs. The base handles all the generic plumbing — webhook ingestion, signature verification, storage, querying, and scheduled sync — while forks define their own custom fields extracted from SendGrid's `unique_args`, sync targets, authentication settings, and multi-account consolidation.

### Two-Layer Model

```
┌─────────────────────────────────────────────────────┐
│  open-sendgrid-email-log  (open source base)        │
│                                                     │
│  • Webhook ingestion + signature verification       │
│  • Core event storage (email, event type, etc.)     │
│  • Config-driven custom column extraction           │
│  • Query API with filtering on any defined column   │
│  • Pluggable scheduled sync with cursor tracking    │
│  • Multi-account consolidation (subusers/domains)   │
│  • Config-driven: accounts, custom_fields, sync     │
└──────────────────────┬──────────────────────────────┘
                       │ fork
┌──────────────────────▼──────────────────────────────┐
│  your-sendgrid-log  (private fork)                  │
│                                                     │
│  • Defines accounts: transactional, marketing, etc. │
│  • Defines custom_fields: site_id (int), etc.       │
│  • Sets sync target: CMS URL + bearer token         │
│  • Sets schedule: hourly                            │
│  • Any additional routes or business logic          │
└─────────────────────────────────────────────────────┘
```

## 2. Motivation

SendGrid provides event webhooks but no built-in queryable event log. Most teams end up building a bespoke ingestion pipeline. This project provides a production-ready, forkable foundation so that:

- **Anyone using SendGrid + Cloudflare** can deploy a queryable email event log in minutes.
- **Teams with custom metadata** (site IDs, campaign tags, tenant IDs) can declare those fields in config and get indexed, queryable columns automatically.
- **Downstream sync** to any HTTP endpoint is built-in and optional — just provide a URL and auth config.
- **Teams with multiple SendGrid subusers or accounts** (e.g., transactional vs. marketing, different sending domains) can consolidate all events into a single store while retaining the ability to filter and query per-account.

## 3. Architecture

```
┌──────────────┐                                      ┌─────────────────────────┐
│  SendGrid    │  POST /webhooks/sendgrid/acct-key    │  Cloudflare Worker      │
│  Account A   │ ──────────────────────────────────► │  open-sendgrid-email-   │
│  (Subuser 1) │                                      │  log                    │
└──────────────┘                                      │                         │
┌──────────────┐  POST /webhooks/sendgrid/acct-key    │                         │
│  SendGrid    │ ──────────────────────────────────► │                         │
│  Account B   │                                      │                         │
│  (Subuser 2) │                                      │                         │
└──────────────┘                                      │                         │
                                                      │                         │
┌──────────────┐       GET /api/events?...            │  ┌───────────────────┐  │
│  Internal    │ ◄──────────────────────────────────► │  │  Router /         │  │
│  Services    │                                      │  │  Handlers         │  │
└──────────────┘                                      │  └────────┬──────────┘  │
                                                      │           │             │
                                                      │  ┌────────▼──────────┐  │
                                                      │  │  D1 Database      │  │
                                                      │  │  (core + custom   │  │
                                                      │  │   columns)        │  │
                                                      │  └────────┬──────────┘  │
                                                      │           │             │
┌──────────────┐       Cron (configurable)            │  ┌────────▼──────────┐  │
│  Downstream  │ ◄─────────────────────────────────── │  │  Scheduled        │  │
│  System      │         Batched event push            │  │  Handler          │  │
└──────────────┘                                      │  └───────────────────┘  │
                                                      └─────────────────────────┘
```

### Technology Stack

| Component | Technology | Rationale |
|---|---|---|
| Compute | Cloudflare Workers | Edge-native, zero cold-start, native D1/cron support |
| Database | Cloudflare D1 (SQLite) | Serverless, co-located with Workers, SQL queries, free tier available |
| Routing | Hono | Lightweight, Workers-native, middleware support, widely adopted |
| Scheduling | Workers Cron Triggers | Native, no external dependencies |
| Validation | Zod | Runtime schema validation for payloads and query params |
| Config | TypeScript config file | Type-safe, validated at build time |

## 4. Configuration System

The configuration file is the primary customization point. It defines which `unique_args` to extract into dedicated columns, how sync behaves, and how auth is handled.

### `osel.config.ts` (Open SendGrid Email Log config)

```typescript
import { defineConfig } from 'open-sendgrid-email-log';

export default defineConfig({
  /**
   * SendGrid accounts (subusers, parent accounts, or separate accounts).
   *
   * Each account gets its own webhook endpoint:
   *   POST /webhooks/sendgrid/:key
   *
   * Events from each account are tagged with an `account_key` column
   * so they can be filtered or aggregated across accounts.
   *
   * Each account can have its own ECDSA verification key, since
   * SendGrid issues separate signing keys per subuser/account.
   *
   * When only one account is defined, the `account_key` column is
   * still created for consistency, but all events share the same value.
   */
  accounts: [
    {
      key: 'transactional',           // URL-safe slug → used in webhook path + stored in DB
      label: 'Transactional Emails',  // Human-readable label (for logs, dashboards)
      publicKeySecret: 'SENDGRID_WEBHOOK_KEY_TRANSACTIONAL',
    },
    {
      key: 'marketing',
      label: 'Marketing Campaigns',
      publicKeySecret: 'SENDGRID_WEBHOOK_KEY_MARKETING',
    },
  ],

  /**
   * Custom fields extracted from SendGrid's unique_args.
   * Each becomes a dedicated, indexed column in the events table
   * and an available filter on the query API.
   */
  customFields: [
    { name: 'site_id',       type: 'integer', uniqueArg: 'site_id'       },
    { name: 'campaign_type', type: 'text',    uniqueArg: 'campaign_type' },
  ],

  /**
   * Downstream sync configuration.
   * Set enabled: false to use this purely as an event store + query API.
   */
  sync: {
    enabled: true,
    schedule: '0 * * * *',       // Cron expression — hourly
    batchSize: 500,               // Events per HTTP request to downstream
    maxEventsPerRun: 5000,        // Cap per cron execution (Worker CPU limits)
    endpoint: {
      url: 'https://cms.example.com/api/email-events',
      method: 'POST',
    },
    auth: {
      type: 'bearer',            // 'bearer' | 'basic' | 'header' | 'none'
      // Token value comes from Worker secrets, not config (never commit secrets)
      secretName: 'SYNC_AUTH_TOKEN',
    },
    /**
     * Optional: Transform events before sending to downstream.
     * Receives the array of event rows; return the request body.
     * Default: sends events array as-is under { source, batch_id, events }.
     */
    // transformPayload: (events) => ({ ... }),
  },

  /**
   * Global webhook settings.
   * Per-account ECDSA keys are defined in `accounts` above.
   */
  webhook: {
    verification: true,           // Set false for local dev / testing
  },

  /**
   * API authentication for query endpoints.
   */
  api: {
    auth: {
      type: 'bearer',
      secretName: 'API_AUTH_TOKEN',
    },
  },

  /**
   * Data retention. Set to 0 or omit to keep events indefinitely.
   */
  retention: {
    days: 90,
  },
});
```

### Config Type Definitions

```typescript
// src/config/types.ts

export interface AccountDefinition {
  /** URL-safe slug used in the webhook path and stored as `account_key` column value */
  key: string;
  /** Human-readable label for logs and dashboards */
  label: string;
  /**
   * Name of the Worker secret containing this account's ECDSA public key.
   * SendGrid issues separate signing keys per subuser/account.
   */
  publicKeySecret: string;
}

export interface CustomFieldDefinition {
  /** Column name in the events table */
  name: string;
  /** SQLite column type */
  type: 'text' | 'integer';
  /** Key to extract from SendGrid's unique_args object */
  uniqueArg: string;
  /** Whether to create an index on this column (default: true) */
  indexed?: boolean;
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

export interface AuthConfig {
  type: 'bearer' | 'basic' | 'header' | 'none';
  secretName?: string;
  headerName?: string;  // For type: 'header'
}

export interface OselConfig {
  accounts: AccountDefinition[];
  customFields: CustomFieldDefinition[];
  sync: SyncConfig;
  webhook: { verification: boolean };
  api: { auth: AuthConfig };
  retention?: { days: number };
}
```

## 5. Database Schema Generation

The base project generates the D1 schema dynamically from the config. A CLI command produces the migration SQL.

### Core Columns (always present)

```sql
CREATE TABLE IF NOT EXISTS events (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    account_key     TEXT NOT NULL,
    email           TEXT NOT NULL,
    event           TEXT NOT NULL,
    timestamp       INTEGER NOT NULL,
    sg_event_id     TEXT NOT NULL UNIQUE,
    sg_message_id   TEXT,
    url             TEXT,
    reason          TEXT,
    status          TEXT,
    raw_payload     TEXT,
    created_at      TEXT DEFAULT (datetime('now')),
    synced_at       TEXT
    -- custom columns are appended here by the schema generator
);

-- Core indexes (always created)
CREATE INDEX IF NOT EXISTS idx_events_account_key ON events(account_key);
CREATE INDEX IF NOT EXISTS idx_events_email ON events(email);
CREATE INDEX IF NOT EXISTS idx_events_event ON events(event);
CREATE INDEX IF NOT EXISTS idx_events_timestamp ON events(timestamp);
CREATE INDEX IF NOT EXISTS idx_events_sg_message_id ON events(sg_message_id);
CREATE INDEX IF NOT EXISTS idx_events_unsynced ON events(created_at) WHERE synced_at IS NULL;
```

### Generated Custom Columns

For the example config above, the schema generator appends:

```sql
-- Generated from customFields config
ALTER TABLE events ADD COLUMN site_id INTEGER;
ALTER TABLE events ADD COLUMN campaign_type TEXT;

CREATE INDEX IF NOT EXISTS idx_events_site_id ON events(site_id);
CREATE INDEX IF NOT EXISTS idx_events_campaign_type ON events(campaign_type);
```

### CLI

```bash
# Generate migration SQL from config
npx osel generate-migration

# Apply to D1
npx wrangler d1 execute sendgrid-events --file=./migrations/0001_init.sql
```

### `sync_cursor` Table

```sql
CREATE TABLE IF NOT EXISTS sync_cursor (
    id              INTEGER PRIMARY KEY CHECK (id = 1),
    last_synced_at  TEXT NOT NULL,
    last_event_id   INTEGER,
    updated_at      TEXT DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO sync_cursor (id, last_synced_at) VALUES (1, '1970-01-01T00:00:00Z');
```

## 6. Feature Details

### 6.1 Webhook Ingestion

**Endpoint:** `POST /webhooks/sendgrid/:accountKey`

Each account defined in the config gets its own webhook URL. SendGrid's event webhook does not include a subuser identifier in the payload, so the account is determined by which URL received the event. This also means each account can have its own ECDSA signing key for verification.

**Example webhook URLs:**
- `https://your-worker.your-domain.workers.dev/webhooks/sendgrid/transactional`
- `https://your-worker.your-domain.workers.dev/webhooks/sendgrid/marketing`

#### Processing Pipeline

1. **Resolve account** — Match `:accountKey` from the URL path against `config.accounts`. If no match, return `404`.
2. **Verify signature** — If `webhook.verification` is enabled, validate the ECDSA signature using the Web Crypto API against the matched account's `publicKeySecret`.
3. **Parse payload** — SendGrid delivers events as a JSON array. Parse and validate each event.
4. **Tag with account** — Set `account_key` on every event to the matched account's `key` value.
5. **Extract custom fields** — Iterate over `config.customFields` and pull matching keys from `unique_args` into their respective columns, casting to the declared type.
6. **Batch insert** — Insert all events via `db.batch()` in a single transaction.
7. **Return 200** — Acknowledge receipt. SendGrid retries on non-2xx.

#### Account Resolution & Signature Verification

```typescript
async function resolveAndVerify(
  accountKey: string,
  request: Request,
  env: Env,
  config: OselConfig
): Promise<AccountDefinition | Response> {
  const account = config.accounts.find(a => a.key === accountKey);
  if (!account) {
    return new Response('Unknown account', { status: 404 });
  }

  if (config.webhook.verification) {
    const publicKey = env[account.publicKeySecret] as string;
    const signature = request.headers.get('X-Twilio-Email-Event-Webhook-Signature') ?? '';
    const timestamp = request.headers.get('X-Twilio-Email-Event-Webhook-Timestamp') ?? '';
    const body = await request.clone().text();

    const valid = await verifyEcdsaSignature(publicKey, body, signature, timestamp);
    if (!valid) {
      return new Response('Invalid signature', { status: 403 });
    }
  }

  return account;
}
```

#### Custom Field Extraction (core logic)

```typescript
function extractCustomFields(
  uniqueArgs: Record<string, unknown>,
  fieldDefs: CustomFieldDefinition[]
): Record<string, string | number | null> {
  const extracted: Record<string, string | number | null> = {};

  for (const field of fieldDefs) {
    const raw = uniqueArgs[field.uniqueArg];
    if (raw === undefined || raw === null) {
      extracted[field.name] = null;
      continue;
    }
    if (field.type === 'integer') {
      const parsed = parseInt(String(raw), 10);
      extracted[field.name] = isNaN(parsed) ? null : parsed;
    } else {
      extracted[field.name] = String(raw);
    }
  }

  return extracted;
}
```

#### Error Handling

- Payload parse failure → `400` (SendGrid won't retry 4xx).
- D1 insert failure → `500` (SendGrid retries with backoff).
- Duplicate `sg_event_id` → silently ignored via `INSERT OR IGNORE`.

### 6.2 Query API

**Base path:** `/api/events`
**Auth:** Configured via `api.auth` in config.

#### `GET /api/events`

All core columns and all declared `customFields` are available as query parameters. The query builder dynamically constructs WHERE clauses based on which parameters are present.

| Parameter | Type | Description |
|---|---|---|
| `account` | string | Filter by account key (e.g., `transactional`, `marketing`) |
| `email` | string | Filter by recipient email |
| `event` | string | Filter by event type |
| `sg_message_id` | string | Filter by SendGrid message ID |
| `from` | ISO 8601 | Start of date range (maps to `timestamp`) |
| `to` | ISO 8601 | End of date range |
| `limit` | integer | Results per page (default: 50, max: 200) |
| `offset` | integer | Pagination offset |
| `<custom_field>` | string\|int | Any field declared in `customFields` config |

At least one filter parameter beyond `limit`/`offset` is required.

#### Dynamic Query Builder

```typescript
function buildQuery(
  params: Record<string, string>,
  fieldDefs: CustomFieldDefinition[]
): { sql: string; bindings: unknown[] } {
  const conditions: string[] = [];
  const bindings: unknown[] = [];

  // Core filters
  if (params.account)        { conditions.push('account_key = ?');   bindings.push(params.account); }
  if (params.email)          { conditions.push('email = ?');          bindings.push(params.email); }
  if (params.event)          { conditions.push('event = ?');          bindings.push(params.event); }
  if (params.sg_message_id)  { conditions.push('sg_message_id = ?'); bindings.push(params.sg_message_id); }
  if (params.from)           { conditions.push('timestamp >= ?');     bindings.push(toUnix(params.from)); }
  if (params.to)             { conditions.push('timestamp <= ?');     bindings.push(toUnix(params.to)); }

  // Custom field filters — only allow declared fields (prevents injection)
  const validCustomNames = new Set(fieldDefs.map(f => f.name));
  for (const [key, value] of Object.entries(params)) {
    if (validCustomNames.has(key)) {
      const def = fieldDefs.find(f => f.name === key)!;
      conditions.push(`${key} = ?`);
      bindings.push(def.type === 'integer' ? parseInt(value, 10) : value);
    }
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(parseInt(params.limit ?? '50', 10), 200);
  const offset = parseInt(params.offset ?? '0', 10);

  return {
    sql: `SELECT * FROM events ${where} ORDER BY timestamp DESC LIMIT ? OFFSET ?`,
    bindings: [...bindings, limit, offset],
  };
}
```

#### `GET /api/health`

Returns `200 OK` with service version and D1 connectivity.

### 6.3 Scheduled Sync

**Trigger:** Cron expression from `sync.schedule` config.

#### High-Water Mark Pattern

1. **Read cursor** — `SELECT last_synced_at, last_event_id FROM sync_cursor WHERE id = 1`.
2. **Fetch unsent events** — `SELECT * FROM events WHERE created_at > ? ORDER BY created_at ASC LIMIT ?` (limited by `maxEventsPerRun`).
3. **Batch and POST** — Chunk events into groups of `batchSize` and send to `sync.endpoint.url`.
4. **Apply auth** — Attach the appropriate auth header based on `sync.auth.type`, reading the token from the Worker secret named in `sync.auth.secretName`.
5. **Transform** — If `sync.transformPayload` is defined, call it. Otherwise use the default envelope.
6. **Advance cursor** — On success, update `last_synced_at` and `last_event_id`.
7. **Partial failure** — Cursor only advances to the last successful batch.

#### Default Sync Payload

```json
{
  "source": "open-sendgrid-email-log",
  "batch_id": "<uuid>",
  "timestamp": "2026-02-07T12:00:00Z",
  "events": [
    {
      "account_key": "transactional",
      "email": "patient@example.com",
      "event": "delivered",
      "timestamp": 1738900000,
      "sg_message_id": "...",
      "site_id": 4521,
      "campaign_type": "recall_reminder"
    }
  ]
}
```

#### wrangler.toml Cron (generated from config)

```toml
[triggers]
crons = ["0 * * * *"]
```

## 7. Project Structure

```
open-sendgrid-email-log/
├── src/
│   ├── index.ts                # Worker entry point: fetch + scheduled
│   ├── router.ts               # Hono route definitions
│   ├── handlers/
│   │   ├── webhook.ts          # POST /webhooks/sendgrid/:accountKey
│   │   ├── events.ts           # GET /api/events
│   │   └── health.ts           # GET /api/health
│   ├── services/
│   │   ├── ingestion.ts        # Parse, validate, extract, insert
│   │   ├── query.ts            # Dynamic query builder
│   │   └── sync.ts             # Cursor-based CMS sync
│   ├── middleware/
│   │   ├── auth.ts             # API key validation (config-driven)
│   │   ├── resolve-account.ts  # Account lookup + per-account signature verification
│   │   └── verify-sendgrid.ts  # ECDSA webhook signature verification
│   ├── db/
│   │   └── schema-generator.ts # Generates SQL from config
│   ├── config/
│   │   ├── types.ts            # Config type definitions
│   │   └── loader.ts           # Config loader + validator
│   └── lib/
│       └── define-config.ts    # defineConfig() helper
├── cli/
│   └── generate-migration.ts   # CLI: npx osel generate-migration
├── osel.config.ts              # <-- User customizes this
├── wrangler.toml
├── package.json
├── tsconfig.json
├── LICENSE
└── README.md
```

## 8. Worker Entry Point

```typescript
// src/index.ts
import { app } from './router';
import { runSync } from './services/sync';
import config from '../osel.config';

export interface Env {
  DB: D1Database;
  [key: string]: unknown;  // Dynamic secret access
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return app.fetch(request, env, ctx);
  },

  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    if (!config.sync.enabled) return;
    ctx.waitUntil(runSync(env, config));
  },
};
```

## 9. Security

| Concern | Approach |
|---|---|
| Webhook authenticity | Per-account ECDSA signature verification using each account's signing key |
| API authentication | Config-driven: bearer, basic, or custom header |
| Query injection | Parameterized queries; custom field names validated against config whitelist |
| Rate limiting | Cloudflare rate limiting rules (configured outside the worker) |
| Secrets | Stored via `wrangler secret put`, referenced by name in config |
| HTTPS | Enforced by Cloudflare |

## 10. D1 Limits & Considerations

- **Row size:** 1MB max — `raw_payload` keeps the full event JSON for debugging but can be disabled in config if volume is high.
- **Database size:** 10GB on paid Workers plans. Retention policy (`retention.days`) helps manage growth.
- **Write throughput:** ~1,000 writes/sec. Batch inserts via `db.batch()` help. Monitor during bulk sends.
- **Read replicas:** D1 auto-replicates reads at the edge. Query API benefits with no extra config.
- **Deduplication:** `sg_event_id UNIQUE` constraint with `INSERT OR IGNORE` handles SendGrid's at-least-once delivery.

## 11. Observability

- **Cloudflare Dashboard** — Request counts, error rates, CPU time per invocation.
- **Structured Logging** — `console.log(JSON.stringify({ level, message, ... }))` for Workers Logs / Logpush.
- **Sync Lag Monitoring** — Compare `sync_cursor.last_synced_at` to `now()`. Alert if delta exceeds 2× the schedule interval.
- **Health Endpoint** — `GET /api/health` returns version, D1 status, and sync cursor position.

## 12. Deployment

```toml
# wrangler.toml
name = "open-sendgrid-email-log"
main = "src/index.ts"
compatibility_date = "2026-02-01"

[[d1_databases]]
binding = "DB"
database_name = "sendgrid-events"
database_id = "<your-database-id>"

[triggers]
crons = ["0 * * * *"]
```

```bash
# Generate schema from config
npx osel generate-migration

# Apply migration
npx wrangler d1 execute sendgrid-events --file=./migrations/0001_init.sql

# Set secrets (one ECDSA key per account)
wrangler secret put SENDGRID_WEBHOOK_KEY_TRANSACTIONAL
wrangler secret put SENDGRID_WEBHOOK_KEY_MARKETING
wrangler secret put API_AUTH_TOKEN
wrangler secret put SYNC_AUTH_TOKEN

# Deploy
wrangler deploy
```

---

## 13. Fork Example: RevenueWell DMP Integration

This section illustrates how the base project is forked and customized for a specific deployment.

### `osel.config.ts` (in the fork)

```typescript
import { defineConfig } from 'open-sendgrid-email-log';

export default defineConfig({
  accounts: [
    {
      key: 'transactional',
      label: 'Transactional (appts, recalls, forms)',
      publicKeySecret: 'SENDGRID_WEBHOOK_KEY_TRANSACTIONAL',
    },
    {
      key: 'marketing',
      label: 'Marketing Campaigns',
      publicKeySecret: 'SENDGRID_WEBHOOK_KEY_MARKETING',
    },
  ],

  customFields: [
    { name: 'site_id',       type: 'integer', uniqueArg: 'site_id'       },
    { name: 'campaign_type', type: 'text',    uniqueArg: 'campaign_type' },
  ],

  sync: {
    enabled: true,
    schedule: '0 * * * *',  // Hourly
    batchSize: 500,
    maxEventsPerRun: 5000,
    endpoint: {
      url: 'https://dmp.revenuewell.com/api/v1/email-events/ingest',
      method: 'POST',
    },
    auth: {
      type: 'bearer',
      secretName: 'DMP_SYNC_TOKEN',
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
});
```

### Generated Schema (for this fork)

```sql
-- Core table + custom columns
CREATE TABLE IF NOT EXISTS events (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    account_key     TEXT NOT NULL,
    email           TEXT NOT NULL,
    event           TEXT NOT NULL,
    timestamp       INTEGER NOT NULL,
    sg_event_id     TEXT NOT NULL UNIQUE,
    sg_message_id   TEXT,
    url             TEXT,
    reason          TEXT,
    status          TEXT,
    raw_payload     TEXT,
    created_at      TEXT DEFAULT (datetime('now')),
    synced_at       TEXT,
    site_id         INTEGER,
    campaign_type   TEXT
);

-- Core indexes
CREATE INDEX IF NOT EXISTS idx_events_account_key ON events(account_key);
CREATE INDEX IF NOT EXISTS idx_events_email ON events(email);
CREATE INDEX IF NOT EXISTS idx_events_event ON events(event);
CREATE INDEX IF NOT EXISTS idx_events_timestamp ON events(timestamp);
CREATE INDEX IF NOT EXISTS idx_events_sg_message_id ON events(sg_message_id);
CREATE INDEX IF NOT EXISTS idx_events_unsynced ON events(created_at) WHERE synced_at IS NULL;

-- Custom field indexes
CREATE INDEX IF NOT EXISTS idx_events_site_id ON events(site_id);
CREATE INDEX IF NOT EXISTS idx_events_campaign_type ON events(campaign_type);
```

### Secrets (for this fork)

```bash
wrangler secret put SENDGRID_WEBHOOK_KEY_TRANSACTIONAL
wrangler secret put SENDGRID_WEBHOOK_KEY_MARKETING
wrangler secret put API_AUTH_TOKEN
wrangler secret put DMP_SYNC_TOKEN
```

### SendGrid Webhook Configuration

In each SendGrid subuser's dashboard (Settings → Mail Settings → Event Webhook), set the Post URL:

| Subuser | Post URL |
|---|---|
| Transactional | `https://your-worker.workers.dev/webhooks/sendgrid/transactional` |
| Marketing | `https://your-worker.workers.dev/webhooks/sendgrid/marketing` |

### Example API Queries

```
# All bounces for a site, across all accounts
GET /api/events?site_id=4521&event=bounce&from=2026-02-01T00:00:00Z

# Only transactional delivery events for an email
GET /api/events?account=transactional&email=patient@example.com&event=delivered

# All events for marketing account
GET /api/events?account=marketing&limit=100
```

---

## 14. Rollout Plan

| Phase | Scope | Duration |
|---|---|---|
| **Phase 1: Base** | Build and publish the open-source base with core ingestion, query API, and sync. Test with a default config using only core columns. | 2 weeks |
| **Phase 2: Fork** | Fork repo. Configure accounts (`transactional`, `marketing`), `site_id` + `campaign_type` custom fields. Deploy to staging. Point a test SendGrid subuser webhook at `/webhooks/sendgrid/transactional`. Validate ingestion, query, and cron sync against a mock CMS endpoint. | 1 week |
| **Phase 3: Production** | Point each production SendGrid subuser's webhook at its respective account URL. Enable CMS sync disabled initially (dry-run mode). Monitor D1 write volume and event throughput. | 1 week |
| **Phase 4: Sync Live** | Enable CMS sync. Monitor batch delivery, latency, error rates, and cursor lag. | 1 week |
| **Phase 5: Integrate** | Connect internal services to the query API for support tooling and dashboards. | Ongoing |

## 15. Open Questions

1. **CMS ingest contract** — Exact payload shape and endpoint for the DMP fork's sync target.
2. **Event type filtering** — Should the base support an `eventTypes` config to only ingest a subset (e.g., skip `processed`)?
3. **`unique_args` prerequisite** — Are `site_id` and `campaign_type` already being set on outgoing SendGrid emails, or does that require upstream changes?
4. **Volume estimates** — Expected events/day to validate D1 throughput and retention sizing.
5. **`raw_payload` toggle** — Should storing the full raw JSON be configurable (on/off) for high-volume deployments?
6. **npm package vs. template repo** — Should the base be published as an npm package (import and configure) or a GitHub template repo (fork and modify)?

## 16. Future Enhancements

- **`GET /api/events/stats`** — Aggregate counts by event type, grouped by account and custom fields.
- **Per-account sync cursors** — Separate sync cursors per account for independent sync schedules or targets.
- **Per-account sync targets** — Allow each account to sync to a different downstream endpoint.
- **Webhook replay** — Re-process events from `raw_payload` if schema or downstream logic changes.
- **KV caching** — Cache frequent lookups (e.g., latest delivery status per email + site) in Workers KV.
- **Dashboard UI** — Optional static site (Workers Sites / Pages) for browsing events.
- **Multi-database support** — Shard by a custom field (e.g., site_id ranges) for very high volume.
- **`transformPayload` examples** — Ship common transforms for popular downstream systems.
- **Alerting hooks** — Config-driven notifications (webhook/email) on bounce rate thresholds.
