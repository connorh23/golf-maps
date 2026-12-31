-- One row for each thing a player saves, under the same keys sync.js already uses (bag, set.x, fav.x, plan.x).
CREATE TABLE items (
  user_id TEXT NOT NULL,
  key     TEXT NOT NULL,
  value   TEXT NOT NULL,
  at      INTEGER NOT NULL DEFAULT 0, -- when a plan was saved, in seconds; 0 for other items
  PRIMARY KEY (user_id, key)
) WITHOUT ROWID;

-- Players whose saved items have been brought over from Clerk. Without this, someone who deletes everything would get it all back.
CREATE TABLE players (user_id TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID;

-- Who has Pro, and where they bought it. One row for each seller, so web and app store purchases can sit side by side.
CREATE TABLE entitlements (
  user_id     TEXT NOT NULL,
  source      TEXT NOT NULL,  -- stripe, later also revenuecat or gift
  status      TEXT NOT NULL,
  pro_until   INTEGER NOT NULL, -- seconds
  customer_id TEXT,
  ref         TEXT,           -- subscription id
  PRIMARY KEY (user_id, source)
) WITHOUT ROWID;
CREATE INDEX entitlements_customer ON entitlements (customer_id);

-- Webhook messages already handled, so a repeat does nothing.
CREATE TABLE events (id TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID;
