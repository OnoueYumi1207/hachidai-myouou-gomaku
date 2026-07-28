ALTER TABLE external_participation ADD COLUMN previous_transport TEXT NOT NULL DEFAULT 'none';
ALTER TABLE external_participation ADD COLUMN previous_outbound_time_label TEXT NOT NULL DEFAULT '';
ALTER TABLE external_participation ADD COLUMN previous_return_time_label TEXT NOT NULL DEFAULT '';
ALTER TABLE external_participation ADD COLUMN event_transport TEXT NOT NULL DEFAULT 'none';
ALTER TABLE external_participation ADD COLUMN event_outbound_time_label TEXT NOT NULL DEFAULT '';
ALTER TABLE external_participation ADD COLUMN event_return_time_label TEXT NOT NULL DEFAULT '';
