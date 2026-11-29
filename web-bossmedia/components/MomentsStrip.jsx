'use client';
// "Moments from the crowd": community photos for one event. Vanishes when
// empty and stays compact when there are only a few (see momentsLayout).
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../lib/api';
import SmartImage from './SmartImage';
import { Icon } from './figma';
import { momentsLayout, MOMENTS_STRIP_LIMIT } from '../lib/moments-strip.mjs';
import s from './MomentsStrip.module.css';

export default function MomentsStrip({ eventId }) {
  const [moments, setMoments] = useState(null);

  useEffect(() => {
    if (!eventId) return;
    fetch(`${API}/api/moments?event_id=${eventId}&limit=${MOMENTS_STRIP_LIMIT}`)
      .then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((j) => setMoments(Array.isArray(j?.data) ? j.data : []));
  }, [eventId]);

  const layout = momentsLayout(moments?.length);
  if (layout === 'hidden') return null;
  const viewAll = <Link href={`/moments?event_id=${eventId}`} className="text-link">View all →</Link>;
  return (
    <section className={`event-media-section section-gutter ${s.section}`} aria-label="Moments from the crowd">
      {layout === 'full' ? (
        <div className={`event-media-header ${s.header}`}>
          <div>
            <p className="eyebrow">Community</p>
            <h2>Moments from the crowd.</h2>
          </div>
          <p>Shared by spectators and free to view. Sponsors can license them for reposting. {viewAll}</p>
        </div>
      ) : (
        <div className={s.compactHeader}>
          <div>
            <p className={`eyebrow ${s.eyebrow}`}>Community</p>
            <h2>Moments from the crowd</h2>
          </div>
          <p className={s.compactNote}>Shared by spectators. {viewAll}</p>
        </div>
      )}
      <div className="event-media-grid">
        {moments.map((m) => (
          <Link className="event-media-card photo" key={m.id} href={`/moments/${m.id}`}
            aria-label={`${[m.horse, m.rider].filter(Boolean).join(' and ') || 'Community moment'}`}>
            {m.thumb_url || m.preview_url
              ? <SmartImage src={m.thumb_url || m.preview_url} alt={[m.horse, m.rider].filter(Boolean).join(' and ') || 'Community moment photo'} width={800} height={600} sizes="(max-width: 768px) 100vw, 25vw" />
              : <span className="cover-fallback">{m.kind === 'reel' ? 'Rendering…' : 'No preview'}</span>}
            {m.kind === 'reel' && <span className="media-kind">▶</span>}
            <span className="media-card-footer">
              <small title={m.event_name || ''}>{[m.horse, m.rider].filter(Boolean).join(' × ') || 'Untagged moment'}</small>
              <span className="media-card-title">
                <strong>Shared by a spectator</strong>
                <Icon name="arrow" size={15} />
              </span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
