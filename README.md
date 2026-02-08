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

## Local development

```bash
bun install
bun run cf-typegen
bun run generate:migration
wrangler d1 execute sendgrid-events --file=./migrations/0001_init.sql
bun run dev
```

## API usage

```bash
# health
curl http://127.0.0.1:8787/api/health

# query events (bearer auth example)
curl -H "Authorization: Bearer $API_AUTH_TOKEN" \
  "http://127.0.0.1:8787/api/events?account=transactional&event=delivered&limit=50"
```

## Secrets

Set secrets that are referenced in `osel.config.ts`:

```bash
wrangler secret put SENDGRID_WEBHOOK_KEY_TRANSACTIONAL
wrangler secret put SENDGRID_WEBHOOK_KEY_MARKETING
wrangler secret put API_AUTH_TOKEN
wrangler secret put SYNC_AUTH_TOKEN
```

## Migration generation

```bash
bun run generate:migration
```

The command writes `migrations/0001_init.sql` using current config values.
