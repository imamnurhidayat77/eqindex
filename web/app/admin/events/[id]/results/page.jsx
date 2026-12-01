'use client';
// Edit the results of a live event, in the same table as Results review.
// See components/LiveResults.jsx.
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { H1, SUB } from '../../../../../lib/admin-tokens';
import { fmtRange } from '../../../../../lib/dates';
import LiveResults from '../../../../../components/LiveResults';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export default function EditEventResults() {
  const { id } = useParams();
  const [info, setInfo] = useState(null);
  const event = info?.event;
  const classes = info?.classes || [];
  const hiddenN = classes.filter((c) => c.is_active === false).length;
  return (
    <>
      <Link href="/admin/events" className="mb-2 inline-block lg:hidden text-[13px] text-muted no-underline hover:text-white">← Events</Link>
      <h1 className={`${H1} [overflow-wrap:anywhere]`}>{event?.name || 'Edit results'}</h1>
      {event && (
        <p className={SUB}>
          {fmtRange(event.date_start, event.date_end)}{' · '}{plural(classes.length, 'class', 'classes')}{hiddenN ? `, ${hiddenN} hidden` : ''}
        </p>
      )}
      <LiveNote />
      <LiveResults eventId={id} onLoaded={setInfo} />
      <p className="mt-4 text-[12px] text-faint">Deleted results are kept in the Audit log. To take back a whole import, use Undo under <Link href="/admin/import" className="text-body underline decoration-line underline-offset-4 hover:decoration-muted">CSV import</Link>.</p>
    </>
  );
}

function LiveNote() {
  return (
    <p className="mb-4 rounded-lg border border-line bg-card px-4 py-3 text-[13px] text-muted">
      <b className="text-body">These results are live.</b> Click any cell to fix it, it saves when you leave the cell and points are recalculated.
      Use <b className="text-body">Add row</b> inside a class for a missing rider, and <b className="text-body">Hide class</b> to take a class off the site without deleting it.
    </p>
  );
}
