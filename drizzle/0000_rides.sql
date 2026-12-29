CREATE TABLE rides (
  code TEXT PRIMARY KEY,
  queue_key TEXT,
  revision INTEGER NOT NULL,
  touched INTEGER NOT NULL,
  room TEXT NOT NULL,
  controls TEXT NOT NULL,
  race TEXT
);
--> statement-breakpoint
CREATE INDEX rides_waiting ON rides(queue_key, touched);
--> statement-breakpoint
CREATE INDEX rides_expiry ON rides(touched);
