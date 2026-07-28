ALTER TABLE arrangement_details ADD COLUMN quantity_500ml INTEGER NOT NULL DEFAULT 0;
ALTER TABLE arrangement_details ADD COLUMN quantity_izumi INTEGER NOT NULL DEFAULT 0;

UPDATE arrangement_details SET name = '儀式', sort_order = 1 WHERE arrangement_id = 4 AND name = '儀式関連';
UPDATE arrangement_details SET name = '鳴り護摩', sort_order = 2 WHERE arrangement_id = 4 AND name = '護摩壇まわり';
UPDATE arrangement_details SET name = '渉外', sort_order = 3 WHERE arrangement_id = 4 AND name = '運営';
UPDATE arrangement_details SET name = '接待', sort_order = 4 WHERE arrangement_id = 4 AND name = '接待';
UPDATE arrangement_details SET name = '受付', sort_order = 5 WHERE arrangement_id = 4 AND name = '受付案内';
UPDATE arrangement_details SET name = '予備', sort_order = 6 WHERE arrangement_id = 4 AND name = '予備';

DELETE FROM arrangement_details
WHERE arrangement_id = 4 AND name IN ('仙丹茶', '神仙会', '打ち上げ');
