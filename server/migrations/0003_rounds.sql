-- One row for each round of golf a player keeps in their account.
CREATE TABLE rounds (
  user_id TEXT NOT NULL,
  id      TEXT NOT NULL,              -- made in the browser
  course  TEXT,                       -- null for a course that is not in the app
  played  TEXT NOT NULL,              -- the day, as 2027-05-31
  done    INTEGER NOT NULL DEFAULT 1, -- 0 while it is being played
  rev     INTEGER NOT NULL,           -- the player's count of changes to rounds when this one last changed, so a device can ask for what is new
  at      INTEGER NOT NULL,           -- when, in seconds
  gone    INTEGER NOT NULL DEFAULT 0, -- deleted. The row stays without its data, so that another device does not bring the round back
  data    TEXT NOT NULL,              -- the packed round, see roundsync.js
  PRIMARY KEY (user_id, id)
) WITHOUT ROWID;
