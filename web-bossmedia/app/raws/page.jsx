import Link from 'next/link';
import { getJSON } from '../../lib/api';
import PageShell from '../../components/PageShell';
import SmartImage from '../../components/SmartImage';
import { Icon } from '../../components/figma';
import RawsEventPicker from '../../components/RawsEventPicker';
import { rawsUploadHref } from '../../lib/raws-events.mjs';
import s from './raws.module.css';

export const revalidate = 60;

export const metadata = { title: 'Raws' };

const LIMIT = 24;

const INTRO = 'Photos and clips shared by spectators, free to view. Every upload is checked by our team before it goes live.';

// Raws: pick an event, then see and share what the crowd captured there.
export default async function RawsPage(props) {
  const searchParams = await props.searchParams;
  const eventId = String(searchParams?.event_id || '');
  if (!eventId) {
    const { data } = await getJSON('/api/raws/events').catch(() => ({ data: [] }));
    return (
      <PageShell eyebrow="From the crowd" title="Raws." wide intro={INTRO}>
        <RawsEventPicker events={Array.isArray(data) ? data : []} />
      </PageShell>
    );
  }
  return <EventRaws eventId={eventId} page={Math.max(1, parseInt(searchParams?.page, 10) || 1)} />;
}

async function EventRaws({ eventId, page }) {
  const q = new URLSearchParams({ limit: String(LIMIT + 1), offset: String((page - 1) * LIMIT) });
  if (eventId) q.set('event_id', eventId);
  const [{ data }, uploadEvent] = await Promise.all([
    getJSON(`/api/moments?${q}`).catch(() => ({ data: [] })),
    getJSON(`/api/upload/event?event_id=${encodeURIComponent(eventId)}`).then((r) => r.data).catch(() => null),
  ]);
  const all = Array.isArray(data) ? data : [];
  const items = all.slice(0, LIMIT);
  const hasMore = all.length > LIMIT;
  const eventName = uploadEvent?.name || items[0]?.event_name || null;
  const pageHref = (n) => {
    const p = new URLSearchParams();
    if (eventId) p.set('event_id', eventId);
    if (n > 1) p.set('page', String(n));
    const s = p.toString();
    return `/raws${s ? `?${s}` : ''}`;
  };
  return (
    <PageShell eyebrow="Raws" title={eventName ? `${eventName}.` : 'Raws.'} wide intro={INTRO}>
      <div className={s.actions}>
        <Link href="/raws" className="text-link">← All events</Link>
        {uploadEvent && <Link href={rawsUploadHref(eventId)} className={`primary-link ${s.share}`}>Share your Raws <Icon name="arrow" size={15} /></Link>}
      </div>
      {!items.length ? (
        <div className="event-media-empty">
          <p className="eyebrow">{page > 1 ? 'End of Raws' : 'Nothing yet'}</p>
          <h3>{page > 1 ? 'You’ve seen them all.' : 'No Raws for this event yet.'}</h3>
          <p>{page > 1
            ? <Link href={pageHref(1)} className="primary-link">Back to the start</Link>
            : uploadEvent ? 'Were you there? Be the first to share a photo or clip.' : 'Check back soon.'}</p>
        </div>
      ) : (
        <>
          <div className="event-media-grid">
            {items.map((m) => (
              <Link className="event-media-card photo" key={m.id} href={`/raws/${m.id}`}
                aria-label={`${[m.horse, m.rider].filter(Boolean).join(' and ') || 'Raw'}`}>
                {m.thumb_url || m.preview_url
                  ? <SmartImage src={m.thumb_url || m.preview_url} alt={[m.horse, m.rider].filter(Boolean).join(' and ') || 'Raw photo'} width={800} height={600} sizes="(max-width: 768px) 100vw, 25vw" />
                  : <span className="cover-fallback">{m.kind === 'reel' ? 'Rendering…' : 'No preview'}</span>}
                {m.kind === 'reel' && <span className="media-kind">▶</span>}
                <span className="media-card-footer">
                  <small title={m.event_name || ''}>{m.event_name || '—'}</small>
                  <span className="media-card-title">
                    <strong>{[m.horse, m.rider].filter(Boolean).join(' × ') || 'Untagged Raw'}</strong>
                    <Icon name="arrow" size={15} />
                  </span>
                </span>
              </Link>
            ))}
          </div>
          {(page > 1 || hasMore) && (
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 20 }}>
              {page > 1 && <Link href={pageHref(page - 1)} className="text-link">← Newer</Link>}
              <small style={{ color: '#777' }}>Page {page}</small>
              {hasMore && <Link href={pageHref(page + 1)} className="text-link">Older →</Link>}
            </div>
          )}
        </>
      )}
    </PageShell>
  );
}
