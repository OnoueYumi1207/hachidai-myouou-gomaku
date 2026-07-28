CREATE TABLE IF NOT EXISTS staff_assignments (
  period TEXT NOT NULL CHECK (period IN ('preparation', 'previous_day', 'event_day', 'after')),
  department_key TEXT NOT NULL,
  names TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (period, department_key)
);
