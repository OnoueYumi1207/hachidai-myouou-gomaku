INSERT OR IGNORE INTO arrangement_details (id, arrangement_id, name, unit, sort_order) VALUES
  (14, 1, '如意棒', '本', 3),
  (15, 1, '地護摩木', '本', 4);

UPDATE arrangement_details SET sort_order = 1 WHERE arrangement_id = 1 AND name = '三期滅劫之霊木';
UPDATE arrangement_details SET sort_order = 2 WHERE arrangement_id = 1 AND name = '三會龍華之御柱';
UPDATE arrangement_details SET sort_order = 3 WHERE arrangement_id = 1 AND name = '如意棒';
UPDATE arrangement_details SET sort_order = 4 WHERE arrangement_id = 1 AND name = '地護摩木';
UPDATE arrangement_details SET sort_order = 5 WHERE arrangement_id = 1 AND name = '大護摩板';
UPDATE arrangement_details SET sort_order = 6 WHERE arrangement_id = 1 AND name = '幟';
