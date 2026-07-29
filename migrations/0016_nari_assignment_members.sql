ALTER TABLE nari_assignments ADD COLUMN note TEXT NOT NULL DEFAULT '';

UPDATE nari_assignments
SET note = names
WHERE names != '' AND note = '';

CREATE TABLE nari_assignment_members (
  period TEXT NOT NULL CHECK (period IN ('previous_day', 'event_day')),
  altar TEXT NOT NULL,
  role TEXT NOT NULL,
  participant_id INTEGER NOT NULL,
  PRIMARY KEY (period, altar, role, participant_id),
  FOREIGN KEY (period, altar, role) REFERENCES nari_assignments(period, altar, role) ON DELETE CASCADE,
  FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE
);

CREATE INDEX idx_nari_assignment_members_participant ON nari_assignment_members(period, participant_id);
