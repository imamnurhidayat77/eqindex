// Organiser notices for a show (delays, ring changes), on the entry page and
// the live class pages. Urgent ones first, in red.
export default function ShowNotices({ notices }) {
  if (!notices?.length) return null;
  return (
    <ul className="mb-6 mt-3 space-y-2" aria-label="Notices from the organiser">
      {notices.map((n) => (
        <li key={n.id} className={`border-l-2 px-4 py-2.5 text-[14px] [overflow-wrap:anywhere] ${n.urgent ? 'border-blood bg-redbg text-white' : 'border-line bg-card text-body'}`}>
          <span className={`mr-2 text-[11px] font-semibold uppercase tracking-[0.08em] ${n.urgent ? 'text-blood' : 'text-muted'}`}>{n.urgent ? 'Urgent' : 'Notice'}</span>
          {n.message}
        </li>
      ))}
    </ul>
  );
}
