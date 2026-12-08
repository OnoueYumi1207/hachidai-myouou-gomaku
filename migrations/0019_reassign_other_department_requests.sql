UPDATE department_requests
SET department_key = 'event_day:駐車場'
WHERE department_key = 'event_day:駐車場案内';

INSERT INTO department_requests (participant_id, period, department_key, option1, option2, note)
SELECT r.participant_id, r.period, 'preparation:駐車場割り当て', '', '', r.note
FROM department_requests r
WHERE r.period = 'preparation'
  AND r.department_key = 'preparation:その他'
  AND r.note LIKE '%駐車%'
  AND NOT EXISTS (
    SELECT 1 FROM department_requests x
    WHERE x.participant_id = r.participant_id
      AND x.period = r.period
      AND x.department_key = 'preparation:駐車場割り当て'
  );

INSERT INTO department_requests (participant_id, period, department_key, option1, option2, note)
SELECT r.participant_id, r.period, 'previous_day:駐車場', '', '', r.note
FROM department_requests r
WHERE r.period = 'previous_day'
  AND r.department_key = 'previous_day:その他'
  AND r.note LIKE '%駐車%'
  AND NOT EXISTS (
    SELECT 1 FROM department_requests x
    WHERE x.participant_id = r.participant_id
      AND x.period = r.period
      AND x.department_key = 'previous_day:駐車場'
  );

INSERT INTO department_requests (participant_id, period, department_key, option1, option2, note)
SELECT r.participant_id, r.period, 'event_day:駐車場', '', '', r.note
FROM department_requests r
WHERE r.period = 'event_day'
  AND r.department_key = 'event_day:その他'
  AND r.note LIKE '%駐車%'
  AND NOT EXISTS (
    SELECT 1 FROM department_requests x
    WHERE x.participant_id = r.participant_id
      AND x.period = r.period
      AND x.department_key = 'event_day:駐車場'
  );

INSERT INTO department_requests (participant_id, period, department_key, option1, option2, note)
SELECT r.participant_id, r.period, 'previous_day:フリー', '', '', r.note
FROM department_requests r
WHERE r.period = 'previous_day'
  AND r.department_key = 'previous_day:その他'
  AND r.note LIKE '%フリー%'
  AND NOT EXISTS (
    SELECT 1 FROM department_requests x
    WHERE x.participant_id = r.participant_id
      AND x.period = r.period
      AND x.department_key = 'previous_day:フリー'
  );

INSERT INTO department_requests (participant_id, period, department_key, option1, option2, note)
SELECT r.participant_id, r.period, 'event_day:フリー', '', '', r.note
FROM department_requests r
WHERE r.period = 'event_day'
  AND r.department_key = 'event_day:その他'
  AND r.note LIKE '%フリー%'
  AND NOT EXISTS (
    SELECT 1 FROM department_requests x
    WHERE x.participant_id = r.participant_id
      AND x.period = r.period
      AND x.department_key = 'event_day:フリー'
  );

UPDATE department_requests
SET option1 = CASE
  WHEN option1 = '' THEN '御神体・媽祖様動座'
  WHEN option1 LIKE '%御神体・媽祖様動座%' THEN option1
  ELSE option1 || ' / 御神体・媽祖様動座'
END
WHERE department_key = 'preparation:運搬'
  AND participant_id IN (
    SELECT participant_id FROM department_requests
    WHERE period = 'preparation'
      AND department_key = 'preparation:その他'
      AND (note LIKE '%御神体%' OR note LIKE '%媽祖%' OR note LIKE '%動座%')
  );

INSERT INTO department_requests (participant_id, period, department_key, option1, option2, note)
SELECT r.participant_id, r.period, 'preparation:運搬', '御神体・媽祖様動座', '', r.note
FROM department_requests r
WHERE r.period = 'preparation'
  AND r.department_key = 'preparation:その他'
  AND (r.note LIKE '%御神体%' OR r.note LIKE '%媽祖%' OR r.note LIKE '%動座%')
  AND NOT EXISTS (
    SELECT 1 FROM department_requests x
    WHERE x.participant_id = r.participant_id
      AND x.period = r.period
      AND x.department_key = 'preparation:運搬'
  );

UPDATE department_requests
SET option1 = CASE
  WHEN option1 = '' THEN '御神体・媽祖様動座'
  WHEN option1 LIKE '%御神体・媽祖様動座%' THEN option1
  ELSE option1 || ' / 御神体・媽祖様動座'
END
WHERE department_key = 'after:運搬'
  AND participant_id IN (
    SELECT participant_id FROM department_requests
    WHERE period = 'after'
      AND department_key = 'after:その他'
      AND (note LIKE '%御神体%' OR note LIKE '%媽祖%' OR note LIKE '%動座%')
  );

INSERT INTO department_requests (participant_id, period, department_key, option1, option2, note)
SELECT r.participant_id, r.period, 'after:運搬', '御神体・媽祖様動座', '', r.note
FROM department_requests r
WHERE r.period = 'after'
  AND r.department_key = 'after:その他'
  AND (r.note LIKE '%御神体%' OR r.note LIKE '%媽祖%' OR r.note LIKE '%動座%')
  AND NOT EXISTS (
    SELECT 1 FROM department_requests x
    WHERE x.participant_id = r.participant_id
      AND x.period = r.period
      AND x.department_key = 'after:運搬'
  );

DELETE FROM department_requests
WHERE department_key IN ('preparation:その他', 'previous_day:その他', 'event_day:その他', 'after:その他')
  AND (
    note LIKE '%駐車%'
    OR note LIKE '%御神体%'
    OR note LIKE '%媽祖%'
    OR note LIKE '%動座%'
    OR note LIKE '%フリー%'
  );
