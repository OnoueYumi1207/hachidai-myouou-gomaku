UPDATE department_requests
SET department_key = 'preparation:代理奉納書き(聖院)'
WHERE period = 'preparation'
  AND department_key IN ('preparation:代理奉納書き', 'preparation:代理奉納書き（聖院）');

UPDATE department_requests
SET department_key = 'preparation:聖院TEL・FAX 対応(前日・当日)'
WHERE period = 'preparation'
  AND department_key = 'preparation:聖明王院TEL・FAX対応（前日・当日）';

UPDATE department_requests
SET option1 = replace(option1, '中央手みやげ', '中央手土産')
WHERE period = 'preparation'
  AND department_key = 'preparation:各種購入';

UPDATE department_requests
SET option1 = '仮払い準備'
WHERE period = 'preparation'
  AND department_key = 'preparation:会計（仮払い準備）';

UPDATE department_requests
SET department_key = 'preparation:その他'
WHERE period = 'preparation'
  AND department_key = 'preparation:会計（仮払い準備）';

INSERT INTO department_requests (participant_id, period, department_key, option1, option2, note)
SELECT participant_id, period, 'preparation:道具', '注文', '', note
FROM department_requests r
WHERE period = 'preparation'
  AND department_key = 'preparation:道具注文'
  AND NOT EXISTS (
    SELECT 1 FROM department_requests x
    WHERE x.participant_id = r.participant_id
      AND x.period = r.period
      AND x.department_key = 'preparation:道具'
      AND instr(x.option1, '注文') > 0
  );

INSERT INTO department_requests (participant_id, period, department_key, option1, option2, note)
SELECT participant_id, period, 'preparation:道具', '割り振り', '', note
FROM department_requests r
WHERE period = 'preparation'
  AND department_key = 'preparation:道具割り振り'
  AND NOT EXISTS (
    SELECT 1 FROM department_requests x
    WHERE x.participant_id = r.participant_id
      AND x.period = r.period
      AND x.department_key = 'preparation:道具'
      AND instr(x.option1, '割り振り') > 0
  );

UPDATE department_requests
SET option1 = CASE
  WHEN option1 = '' THEN '割り振り'
  WHEN instr(option1, '割り振り') > 0 THEN option1
  ELSE option1 || ' / 割り振り'
END
WHERE period = 'preparation'
  AND department_key = 'preparation:道具'
  AND participant_id IN (
    SELECT participant_id FROM department_requests
    WHERE period = 'preparation'
      AND department_key = 'preparation:道具割り振り'
  );

DELETE FROM department_requests
WHERE period = 'preparation'
  AND department_key IN ('preparation:道具注文', 'preparation:道具割り振り');

UPDATE department_requests
SET option1 = '注文 / 割り振り'
WHERE id IN (
  SELECT MIN(id)
  FROM department_requests
  WHERE period = 'preparation'
    AND department_key = 'preparation:道具'
  GROUP BY participant_id
  HAVING COUNT(*) > 1
);

DELETE FROM department_requests
WHERE period = 'preparation'
  AND department_key = 'preparation:道具'
  AND id NOT IN (
    SELECT MIN(id)
    FROM department_requests
    WHERE period = 'preparation'
      AND department_key = 'preparation:道具'
    GROUP BY participant_id
  );

INSERT INTO department_requests (participant_id, period, department_key, option1, option2, note)
SELECT participant_id, period, 'preparation:各種手配', '産土', '', note
FROM department_requests r
WHERE period = 'preparation'
  AND department_key = 'preparation:中津地之産土手配'
  AND NOT EXISTS (
    SELECT 1 FROM department_requests x
    WHERE x.participant_id = r.participant_id
      AND x.period = r.period
      AND x.department_key = 'preparation:各種手配'
      AND instr(x.option1, '産土') > 0
  );

INSERT INTO department_requests (participant_id, period, department_key, option1, option2, note)
SELECT participant_id, period, 'preparation:各種手配', '壇木', '', note
FROM department_requests r
WHERE period = 'preparation'
  AND department_key = 'preparation:壇木手配'
  AND NOT EXISTS (
    SELECT 1 FROM department_requests x
    WHERE x.participant_id = r.participant_id
      AND x.period = r.period
      AND x.department_key = 'preparation:各種手配'
      AND instr(x.option1, '壇木') > 0
  );

INSERT INTO department_requests (participant_id, period, department_key, option1, option2, note)
SELECT participant_id, period, 'preparation:各種手配', option1, option2, note
FROM department_requests r
WHERE period = 'preparation'
  AND department_key = 'preparation:その他手配'
  AND NOT EXISTS (
    SELECT 1 FROM department_requests x
    WHERE x.participant_id = r.participant_id
      AND x.period = r.period
      AND x.department_key = 'preparation:各種手配'
  );

DELETE FROM department_requests
WHERE period = 'preparation'
  AND department_key IN ('preparation:中津地之産土手配', 'preparation:壇木手配', 'preparation:その他手配');

INSERT INTO department_requests (participant_id, period, department_key, option1, option2, note)
SELECT participant_id, period, 'preparation:各種注文', '花', '', note
FROM department_requests r
WHERE period = 'preparation'
  AND department_key = 'preparation:花注文'
  AND NOT EXISTS (
    SELECT 1 FROM department_requests x
    WHERE x.participant_id = r.participant_id
      AND x.period = r.period
      AND x.department_key = 'preparation:各種注文'
      AND instr(x.option1, '花') > 0
  );

INSERT INTO department_requests (participant_id, period, department_key, option1, option2, note)
SELECT participant_id, period, 'preparation:各種注文', '御神水', '', note
FROM department_requests r
WHERE period = 'preparation'
  AND department_key = 'preparation:御神水注文'
  AND NOT EXISTS (
    SELECT 1 FROM department_requests x
    WHERE x.participant_id = r.participant_id
      AND x.period = r.period
      AND x.department_key = 'preparation:各種注文'
      AND instr(x.option1, '御神水') > 0
  );

INSERT INTO department_requests (participant_id, period, department_key, option1, option2, note)
SELECT participant_id, period, 'preparation:各種注文', 'ペットボトル', '', note
FROM department_requests r
WHERE period = 'preparation'
  AND department_key = 'preparation:ペットボトル注文（仙丹茶用）'
  AND NOT EXISTS (
    SELECT 1 FROM department_requests x
    WHERE x.participant_id = r.participant_id
      AND x.period = r.period
      AND x.department_key = 'preparation:各種注文'
      AND instr(x.option1, 'ペットボトル') > 0
  );

DELETE FROM department_requests
WHERE period = 'preparation'
  AND department_key IN ('preparation:花注文', 'preparation:御神水注文', 'preparation:ペットボトル注文（仙丹茶用）');

INSERT INTO department_requests (participant_id, period, department_key, option1, option2, note)
SELECT participant_id, period, 'preparation:各署届け出', '警察 / 消防署', '', note
FROM department_requests r
WHERE period = 'preparation'
  AND department_key = 'preparation:警察・消防届け出'
  AND NOT EXISTS (
    SELECT 1 FROM department_requests x
    WHERE x.participant_id = r.participant_id
      AND x.period = r.period
      AND x.department_key = 'preparation:各署届け出'
  );

DELETE FROM department_requests
WHERE period = 'preparation'
  AND department_key = 'preparation:警察・消防届け出';
