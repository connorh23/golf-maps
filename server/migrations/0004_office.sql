-- For the private dashboard (office.js). Deadlines are typed in there, never kept in this public repository.
CREATE TABLE deadlines (
  id    INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  due   TEXT NOT NULL,            -- the day, as 2027-01-12
  every TEXT NOT NULL DEFAULT '', -- '', month, quarter or year
  was   TEXT,                     -- the day it was due before it was last ticked off, to undo that
  done  INTEGER                   -- when, in seconds; null while it is open. One that repeats moves to its next day instead
);
-- Every change made on the dashboard.
CREATE TABLE office_log (
  id      INTEGER PRIMARY KEY,
  at      INTEGER NOT NULL,
  who     TEXT NOT NULL,          -- the email Cloudflare Access signed in
  what    TEXT NOT NULL,
  user_id TEXT                    -- the player it was about. Emptied when that player deletes their account
);
