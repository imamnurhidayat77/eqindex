-- Undo migration 131. Future events go back to the old default 'Completed'.
ALTER TABLE events ALTER COLUMN status SET DEFAULT 'Completed';

UPDATE events SET status = 'Completed'
 WHERE status = 'Upcoming'
   AND date_start > (NOW() AT TIME ZONE 'Pacific/Auckland')::date;
