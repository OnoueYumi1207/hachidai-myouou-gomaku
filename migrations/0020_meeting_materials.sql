CREATE TABLE IF NOT EXISTS meeting_topics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS meeting_topic_answers (
  topic_id INTEGER NOT NULL,
  denokai_id INTEGER NOT NULL,
  answer TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (topic_id, denokai_id),
  FOREIGN KEY (topic_id) REFERENCES meeting_topics(id) ON DELETE CASCADE,
  FOREIGN KEY (denokai_id) REFERENCES denokai(id) ON DELETE CASCADE
);

INSERT INTO meeting_topics (title, description, sort_order)
SELECT 'テーマ', '第32回の全体テーマ案', 1
WHERE NOT EXISTS (SELECT 1 FROM meeting_topics);

INSERT INTO meeting_topics (title, description, sort_order)
SELECT 'キャッチフレーズ', 'ポスターや案内に使う短い言葉', 2
WHERE NOT EXISTS (SELECT 1 FROM meeting_topics WHERE title = 'キャッチフレーズ');
