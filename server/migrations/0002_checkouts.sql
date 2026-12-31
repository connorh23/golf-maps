-- The last payment page opened for each player, so a payment counts as soon as they come back, and nobody pays twice while Stripe's message is on its way.
CREATE TABLE checkouts (user_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID;
