UPDATE arrangement_details
SET name = ''
WHERE arrangement_id = 4 AND name = '追加部署';

UPDATE arrangement_details
SET sort_order = 900
WHERE arrangement_id = 4 AND name = '予備';
