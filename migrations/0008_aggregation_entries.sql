CREATE TABLE IF NOT EXISTS aggregation_entries (
  denokai_id INTEGER NOT NULL,
  item_key TEXT NOT NULL,
  value INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (denokai_id, item_key),
  FOREIGN KEY (denokai_id) REFERENCES denokai(id)
);
