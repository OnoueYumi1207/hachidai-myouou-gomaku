UPDATE department_requests
SET department_key = 'preparation:会計(仮払い準備)',
  note = '',
  option1 = '',
  option2 = ''
WHERE period = 'preparation'
  AND department_key = 'preparation:その他'
  AND note = '仮払い準備';

UPDATE department_requests
SET department_key = 'preparation:会計(仮払い準備)'
WHERE period = 'preparation'
  AND department_key = 'preparation:会計（仮払い準備）';
