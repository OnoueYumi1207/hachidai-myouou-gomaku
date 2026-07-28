CREATE TABLE IF NOT EXISTS external_participation (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seiin_name TEXT NOT NULL DEFAULT '',
  denokai_name TEXT NOT NULL DEFAULT '',
  previous_participants INTEGER NOT NULL DEFAULT 0,
  previous_breakfast INTEGER NOT NULL DEFAULT 0,
  previous_lunch INTEGER NOT NULL DEFAULT 0,
  previous_dinner INTEGER NOT NULL DEFAULT 0,
  previous_shuttle INTEGER NOT NULL DEFAULT 0,
  event_participants INTEGER NOT NULL DEFAULT 0,
  event_breakfast INTEGER NOT NULL DEFAULT 0,
  event_lunch_count INTEGER NOT NULL DEFAULT 0,
  sendan_tea_count INTEGER NOT NULL DEFAULT 0,
  event_shuttle INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
