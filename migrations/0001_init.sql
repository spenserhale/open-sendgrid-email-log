CREATE TABLE IF NOT EXISTS events (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    account_key     TEXT NOT NULL,
    email           TEXT NOT NULL,
    event           TEXT NOT NULL,
    timestamp       INTEGER NOT NULL,
    sg_event_id     TEXT NOT NULL UNIQUE,
    sg_message_id   TEXT,
    reason          TEXT,
    status          TEXT,
    unique_args     TEXT NOT NULL DEFAULT '{}',
    raw_payload     TEXT,
    created_at      TEXT DEFAULT (datetime('now')),
    synced_at       TEXT,
    site_id INTEGER GENERATED ALWAYS AS (CAST(json_extract(unique_args, '$."site_id"') AS INTEGER)) STORED,
    campaign_type TEXT GENERATED ALWAYS AS (CAST(json_extract(unique_args, '$."campaign_type"') AS TEXT)) STORED
);

CREATE INDEX IF NOT EXISTS idx_events_account_key ON events(account_key);
CREATE INDEX IF NOT EXISTS idx_events_email ON events(email);
CREATE INDEX IF NOT EXISTS idx_events_event ON events(event);
CREATE INDEX IF NOT EXISTS idx_events_timestamp ON events(timestamp);
CREATE INDEX IF NOT EXISTS idx_events_sg_message_id ON events(sg_message_id);
CREATE INDEX IF NOT EXISTS idx_events_unsynced ON events(created_at) WHERE synced_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_events_site_id ON events(site_id);
CREATE INDEX IF NOT EXISTS idx_events_campaign_type ON events(campaign_type);

CREATE TABLE IF NOT EXISTS sync_cursor (
    id              INTEGER PRIMARY KEY CHECK (id = 1),
    last_synced_at  TEXT NOT NULL,
    last_event_id   INTEGER,
    updated_at      TEXT DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO sync_cursor (id, last_synced_at, last_event_id)
VALUES (1, '1970-01-01T00:00:00Z', 0);
