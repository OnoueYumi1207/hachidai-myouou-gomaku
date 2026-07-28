CREATE TABLE IF NOT EXISTS nari_assignments (
  period TEXT NOT NULL CHECK (period IN ('previous_day', 'event_day')),
  altar TEXT NOT NULL,
  role TEXT NOT NULL,
  names TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (period, altar, role)
);
