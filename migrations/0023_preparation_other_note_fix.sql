UPDATE department_requests
SET note = CASE
    WHEN note = '' THEN option1
    ELSE note
  END,
  option1 = ''
WHERE period = 'preparation'
  AND department_key = 'preparation:その他'
  AND option1 <> '';
