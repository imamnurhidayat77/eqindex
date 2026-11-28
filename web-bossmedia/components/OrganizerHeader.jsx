'use client';
// Shared hero + section tabs for the organizer dashboard, so My events,
// Balance and Volunteers read as one place.
import Link from 'next/link';
import s from './Organizer.module.css';

const SECTIONS = [
  ['events', 'My events', '/organizer'],
  ['balance', 'Balance', '/organizer?tab=balance'],
  ['volunteers', 'Volunteers', '/organizer/volunteers'],
];

export default function OrganizerHeader({ active, title, lead, action = null }) {
  return (
    <div className="st-hero">
      <p className="eyebrow">Boss Media · Organizer</p>
      <div className={s.heroRow}>
        <div>
          <h1>{title}</h1>
          {lead && <p className={s.heroLead}>{lead}</p>}
        </div>
        {action}
      </div>
      <nav className="st-tabs" aria-label="Organizer sections">
        {SECTIONS.map(([key, label, href]) => (
          <Link key={key} href={href} scroll={false} className={`${s.tab}${active === key ? ' active' : ''}`}
            aria-current={active === key ? 'page' : undefined}>
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
