-- First-party website traffic analytics (Cloudflare Workers + D1).
--
-- Applied with:
--   wrangler d1 execute <db-name> --local  --file=schema.sql
--   wrangler d1 execute <db-name> --remote --file=schema.sql
--
-- `CREATE TABLE IF NOT EXISTS` never alters an already-existing table. If you
-- are adding a column to an existing database, run the additive migration
-- below (or the matching one for the column you add); keep it documented here.
--   ALTER TABLE analytics_events ADD COLUMN host TEXT;
--   ALTER TABLE analytics_events ADD COLUMN bot_reason TEXT;
--   UPDATE analytics_events SET host = '<original-host>' WHERE host IS NULL;

CREATE TABLE IF NOT EXISTS analytics_events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id   TEXT NOT NULL,
  visitor_id   TEXT,
  event_type   TEXT NOT NULL,
  host         TEXT,
  page         TEXT,
  referrer     TEXT,
  utm_source   TEXT,
  utm_medium   TEXT,
  utm_campaign TEXT,
  duration     INTEGER,
  device       TEXT,
  browser      TEXT,
  os           TEXT,
  language     TEXT,
  screen       TEXT,
  timezone     TEXT,
  country      TEXT,
  city         TEXT,
  region       TEXT,
  postal_code  TEXT,
  bot_reason   TEXT,
  timestamp    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_analytics_session ON analytics_events(session_id);
CREATE INDEX IF NOT EXISTS idx_analytics_visitor ON analytics_events(visitor_id);
CREATE INDEX IF NOT EXISTS idx_analytics_timestamp ON analytics_events(timestamp);
CREATE INDEX IF NOT EXISTS idx_analytics_host ON analytics_events(host);
