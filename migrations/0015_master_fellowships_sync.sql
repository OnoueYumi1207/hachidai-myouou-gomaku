ALTER TABLE denokai ADD COLUMN master_fellowship_id INTEGER;
ALTER TABLE denokai ADD COLUMN code TEXT;
ALTER TABLE denokai ADD COLUMN master_name TEXT;
ALTER TABLE denokai ADD COLUMN short_name TEXT;
ALTER TABLE denokai ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE denokai ADD COLUMN master_updated_at TEXT;

UPDATE denokai SET master_fellowship_id = 18, code = '31303', master_name = '大江戸準総壇', short_name = '大江戸' WHERE id = 1;
UPDATE denokai SET master_fellowship_id = 20, code = '31305', master_name = 'お台場準総壇', short_name = 'お台場' WHERE id = 2;
UPDATE denokai SET master_fellowship_id = 19, code = '31304', master_name = '羽田準総壇', short_name = '羽田' WHERE id = 3;
UPDATE denokai SET master_fellowship_id = 24, code = '31407', master_name = 'かながわ準総壇', short_name = 'かながわ' WHERE id = 4;
UPDATE denokai SET master_fellowship_id = 27, code = '32204', master_name = '富士山準総壇', short_name = '富士山' WHERE id = 5;
UPDATE denokai SET master_fellowship_id = 28, code = '32205', master_name = '駿天準総壇', short_name = '駿天' WHERE id = 6;
UPDATE denokai SET master_fellowship_id = 15, code = '31101', master_name = '埼玉準公壇', short_name = '埼玉' WHERE id = 7;
UPDATE denokai SET master_fellowship_id = 16, code = '31201', master_name = '千葉準公壇', short_name = '千葉' WHERE id = 8;
UPDATE denokai SET master_fellowship_id = 25, code = '31901', master_name = '山梨伝道会', short_name = '山梨' WHERE id = 9;

CREATE UNIQUE INDEX idx_denokai_master_fellowship_id ON denokai(master_fellowship_id) WHERE master_fellowship_id IS NOT NULL;
