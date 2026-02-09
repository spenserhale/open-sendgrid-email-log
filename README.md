# Open SendGrid Email Log

Cloudflare Worker service that ingests SendGrid Event Webhook payloads, stores them in D1, exposes a query API, and can sync unsent events to a downstream HTTP endpoint on a schedule.

## Features

- `POST /webhooks/sendgrid/:accountKey` for per-account webhook ingestion
- Optional SendGrid ECDSA signature verification per account
- Normalized `unique_args` JSON column (from `unique_args` + `custom_args`)
- Config-driven custom field extraction from `unique_args`/`custom_args` (or top-level event keys)
- Optional query-only custom fields via `column: false` (no physical D1 column)
- Optional `raw_payload` storage (`webhook.storeRawPayload`), disabled by default
- `GET /api/events` with dynamic filtering across core + custom columns
- `GET /api/health` for runtime and DB health
- Scheduled sync with high-water mark cursor (`sync_cursor`)
- Migration SQL generation from config

## Configuration

Edit `osel.config.ts` to define:

- `accounts`
- `customFields`
- `sync`
- `webhook`
- `api`
- `retention`

`webhook.storeRawPayload` defaults to `false`.  
Query-only fields (`column: false`) still work because filters use the stored `unique_args` JSON column.

## Get started (first-time Cloudflare setup)

1. Install dependencies.

```bash
bun install
```

2. Log in to Cloudflare.

```bash
wrangler login
```

If `wrangler` is not installed globally, use `bunx wrangler` for all commands below.

3. Create your D1 database (required before migrations).

```bash
wrangler d1 create sendgrid-events
```

4. Copy the `database_id` from the command output into:
`wrangler.jsonc` → `d1_databases[0].database_id`

5. Generate Worker types and migration SQL.

```bash
bun run cf-typegen
bun run generate:migration
```

6. Apply migration to your local D1 database for `wrangler dev`.

```bash
wrangler d1 execute sendgrid-events --local --file=./migrations/0001_init.sql
```

7. Start local development.

```bash
bun run dev
```

## Deploy setup

Set secrets referenced by `osel.config.ts`:

```bash
wrangler secret put SENDGRID_WEBHOOK_KEY_TRANSACTIONAL
wrangler secret put SENDGRID_WEBHOOK_KEY_MARKETING
wrangler secret put API_AUTH_TOKEN
```

If your sync endpoint requires auth, also set:

```bash
wrangler secret put SYNC_AUTH_TOKEN
```

If `sync.auth.type` is configured but the sync secret is not set, the worker sends sync requests without an auth header.

Apply migration to remote D1, then deploy:

```bash
wrangler d1 execute sendgrid-events --remote --file=./migrations/0001_init.sql
bun run deploy
```

## API usage

```bash
# health
curl http://127.0.0.1:8787/api/health

# query events (bearer auth example)
curl -H "Authorization: Bearer $API_AUTH_TOKEN" \
  "http://127.0.0.1:8787/api/events?account=transactional&event=delivered&limit=50"
```

## Common setup errors

1. Missing `database_id` in `wrangler.jsonc`
- Symptom: D1 commands fail, or Worker cannot access `DB`.
- Fix:
  1. Run `wrangler d1 create sendgrid-events` (or `bunx wrangler d1 create sendgrid-events`).
  2. Copy the returned `database_id` into `wrangler.jsonc` at `d1_databases[0].database_id`.

2. Secrets not set
- Symptom: API returns auth errors (`401`) or webhook signature verification fails.
- Fix: set required secrets:

```bash
wrangler secret put SENDGRID_WEBHOOK_KEY_TRANSACTIONAL
wrangler secret put SENDGRID_WEBHOOK_KEY_MARKETING
wrangler secret put API_AUTH_TOKEN
```

`SYNC_AUTH_TOKEN` is optional and only needed when your downstream sync endpoint requires authentication.

3. Local D1 migration not applied
- Symptom: runtime errors like `no such table: events` while using `wrangler dev`.
- Fix: apply migration to local D1 before starting dev:

```bash
wrangler d1 execute sendgrid-events --local --file=./migrations/0001_init.sql
```

## Migration generation

```bash
bun run generate:migration
```

The command writes `migrations/0001_init.sql` using current config values.
