// Shown event status, shared by Admin > Events and the Season page.
// The stored status only matters for 'Cancelled'. Everything else follows the
// dates (NZ time) and whether results exist, so a calendar import can never
// leave a 2027 show marked Completed.
const STORED_EVENT_STATUSES = ['Upcoming', 'Live', 'Completed', 'Cancelled'];
const EVENT_STATUS_SQL = `CASE
    WHEN e.status = 'Cancelled' THEN 'Cancelled'
    WHEN e.date_start > (NOW() AT TIME ZONE 'Pacific/Auckland')::date THEN 'Upcoming'
    WHEN COALESCE(e.date_end, e.date_start) >= (NOW() AT TIME ZONE 'Pacific/Auckland')::date THEN 'Live'
    WHEN NOT EXISTS (SELECT 1 FROM round_results rr WHERE rr.event_id = e.id) THEN 'Awaiting results'
    ELSE 'Completed' END`;

module.exports = { EVENT_STATUS_SQL, STORED_EVENT_STATUSES };
