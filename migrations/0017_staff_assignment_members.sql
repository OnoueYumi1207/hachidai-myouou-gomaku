ALTER TABLE staff_assignments ADD COLUMN note TEXT NOT NULL DEFAULT '';
UPDATE staff_assignments SET note = names WHERE names != '' AND note = '';
CREATE TABLE staff_assignment_members (
  period TEXT NOT NULL,
  department_key TEXT NOT NULL,
  participant_id INTEGER NOT NULL,
  PRIMARY KEY (period, department_key, participant_id),
  FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE
);
