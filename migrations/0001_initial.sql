CREATE TABLE IF NOT EXISTS denokai (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS participants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  denokai_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (denokai_id) REFERENCES denokai(id)
);

CREATE TABLE IF NOT EXISTS participant_period_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  participant_id INTEGER NOT NULL,
  period TEXT NOT NULL CHECK (period IN ('preparation', 'previous_day', 'event_day', 'after')),
  participates INTEGER NOT NULL DEFAULT 0,
  previous_lunch TEXT CHECK (previous_lunch IN ('need', 'none') OR previous_lunch IS NULL),
  previous_dinner TEXT CHECK (previous_dinner IN ('need', 'none') OR previous_dinner IS NULL),
  event_breakfast TEXT CHECK (event_breakfast IN ('need', 'none') OR event_breakfast IS NULL),
  event_lunch_count INTEGER NOT NULL DEFAULT 0,
  sendan_tea_count INTEGER NOT NULL DEFAULT 0,
  hotel_name TEXT NOT NULL DEFAULT '',
  transport TEXT NOT NULL DEFAULT 'none' CHECK (transport IN ('none', 'driver', 'passenger', 'shuttle')),
  shuttle_outbound INTEGER NOT NULL DEFAULT 0,
  shuttle_outbound_station TEXT CHECK (shuttle_outbound_station IN ('鴻巣', '北本') OR shuttle_outbound_station IS NULL),
  shuttle_outbound_time_label TEXT NOT NULL DEFAULT '',
  shuttle_return INTEGER NOT NULL DEFAULT 0,
  shuttle_return_station TEXT CHECK (shuttle_return_station IN ('鴻巣', '北本') OR shuttle_return_station IS NULL),
  shuttle_return_time_label TEXT NOT NULL DEFAULT '',
  car_role TEXT NOT NULL DEFAULT '',
  parking_place TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (participant_id, period),
  FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS department_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  participant_id INTEGER NOT NULL,
  period TEXT NOT NULL CHECK (period IN ('preparation', 'previous_day', 'event_day', 'after')),
  department_key TEXT NOT NULL,
  option1 TEXT NOT NULL DEFAULT '',
  option2 TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS department_leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period TEXT NOT NULL CHECK (period IN ('preparation', 'previous_day', 'event_day', 'after')),
  department_key TEXT NOT NULL,
  overseer_name TEXT NOT NULL DEFAULT '',
  leader_name TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (period, department_key)
);

CREATE TABLE IF NOT EXISTS event_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role_name TEXT NOT NULL,
  person_name TEXT NOT NULL,
  sort_order INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS external_counts (
  item_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO denokai (id, name, sort_order) VALUES
  (1, '大江戸', 1),
  (2, 'お台場', 2),
  (3, '羽田', 3),
  (4, 'かながわ', 4),
  (5, '富士山', 5),
  (6, '駿天', 6),
  (7, '埼玉', 7),
  (8, '千葉', 8),
  (9, '山梨', 9);

INSERT OR IGNORE INTO event_roles (id, role_name, person_name, sort_order) VALUES
  (1, '実行委員長', '伊藤正夫', 1),
  (2, '副実行委員長', '千代田隆', 2),
  (3, '副実行委員長', '加藤裕美子', 3),
  (4, '副実行委員長', '樫村百合子', 4),
  (5, '事務局', '尾ノ上裕美', 5),
  (6, '集計', '尾ノ上裕美', 6);
