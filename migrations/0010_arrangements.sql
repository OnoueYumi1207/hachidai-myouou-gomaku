CREATE TABLE IF NOT EXISTS arrangements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('注文', '届け出')),
  destination TEXT NOT NULL DEFAULT '',
  handler TEXT NOT NULL DEFAULT '',
  arranged_on TEXT NOT NULL DEFAULT '',
  due_on TEXT NOT NULL DEFAULT '',
  received_on TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '未手配',
  memo TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS arrangement_details (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  arrangement_id INTEGER NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT '',
  handler TEXT NOT NULL DEFAULT '',
  memo TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (arrangement_id) REFERENCES arrangements(id) ON DELETE CASCADE
);

INSERT OR IGNORE INTO arrangements (id, category, kind, destination, sort_order) VALUES
  (1, '道具', '注文', '寺', 1),
  (2, '壇木', '注文', '', 2),
  (3, '土', '注文', '', 3),
  (4, '御神水', '注文', '加賀御神水工場', 4),
  (5, 'ペットボトル', '注文', '', 5),
  (6, 'チラシ', '注文', '天通新聞社', 6),
  (7, '明王札', '注文', '天通新聞社', 7),
  (8, '警察', '届け出', '警察署', 8),
  (9, '消防', '届け出', '消防署', 9);

INSERT OR IGNORE INTO arrangement_details (id, arrangement_id, name, unit, sort_order) VALUES
  (1, 1, '三期滅劫之霊木', '本', 1),
  (2, 1, '三會龍華之御柱', '本', 2),
  (3, 1, '大護摩板', '枚', 3),
  (4, 1, '幟', '本', 4),
  (5, 4, '儀式関連', '箱', 1),
  (6, 4, '護摩壇まわり', '箱', 2),
  (7, 4, '運営', '箱', 3),
  (8, 4, '接待', '箱', 4),
  (9, 4, '受付案内', '箱', 5),
  (10, 4, '仙丹茶', '箱', 6),
  (11, 4, '神仙会', '箱', 7),
  (12, 4, '打ち上げ', '箱', 8),
  (13, 4, '予備', '箱', 9);
