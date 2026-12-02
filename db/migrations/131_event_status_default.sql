-- Events imported from the ESNZ calendar got the column default 'Completed'
-- even when they are months away. The admin list now derives Upcoming / Live /
-- Awaiting results / Completed from the dates and results, and only a stored
-- 'Cancelled' wins. This makes the stored value honest too.
-- Safe to re-run. Rollback: db/rollback/131_event_status_default.sql
ALTER TABLE events ALTER COLUMN status SET DEFAULT 'Upcoming';

UPDATE events SET status = 'Upcoming'
 WHERE status = 'Completed'
   AND date_start > (NOW() AT TIME ZONE 'Pacific/Auckland')::date;
