CREATE TABLE IF NOT EXISTS meetings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meeting_date TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  decisions TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO meetings (id, meeting_date, title, sort_order)
SELECT 1, '', '次回会議', 1
WHERE NOT EXISTS (SELECT 1 FROM meetings);

ALTER TABLE meeting_topics ADD COLUMN meeting_id INTEGER NOT NULL DEFAULT 1;

DROP TABLE IF EXISTS meeting_topic_answers_next;

CREATE TABLE meeting_topic_answers_next (
  meeting_id INTEGER NOT NULL DEFAULT 1,
  topic_id INTEGER NOT NULL,
  denokai_id INTEGER NOT NULL,
  answer TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (meeting_id, topic_id, denokai_id),
  FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE,
  FOREIGN KEY (topic_id) REFERENCES meeting_topics(id) ON DELETE CASCADE,
  FOREIGN KEY (denokai_id) REFERENCES denokai(id) ON DELETE CASCADE
);

INSERT INTO meeting_topic_answers_next (meeting_id, topic_id, denokai_id, answer, updated_at)
SELECT 1, topic_id, denokai_id, answer, updated_at
FROM meeting_topic_answers;

DROP TABLE meeting_topic_answers;

ALTER TABLE meeting_topic_answers_next RENAME TO meeting_topic_answers;
