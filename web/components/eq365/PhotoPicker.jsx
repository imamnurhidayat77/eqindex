'use client';
// Photos for an EQ365 listing: drop, choose or take photos (the file input
// offers camera and gallery on phones), see them at once, reorder by drag or
// with the arrow buttons (phones, keyboard), remove. The first is the cover.
// Photos are kept in the browser until the listing is saved; syncPhotos then
// uploads the new ones (POST /api/my-listings/:id/images, one per request,
// as the EQX form) and saves the order (PUT .../images, which also deletes
// removed ones).
import { useRef, useState } from 'react';
import { API } from '../../lib/api';
import { eqxCall } from '../../lib/eqx-api';
import { MAX_PHOTOS, PHOTO_MAX_MB, PHOTO_TYPES, movePhoto, photoProblem } from '../../lib/eq365-sell.mjs';
import css from './sell.module.css';

let nextId = 0;
const newId = () => `p${(nextId += 1)}`;

// Saved photos of a listing as picker items.
export const savedPhotos = (l) => (l?.image_keys || []).map((key, i) => ({ id: newId(), key, src: l.images[i] }));

// One upload with progress (fetch cannot report upload progress).
function uploadOne(listingId, file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API}/api/my-listings/${listingId}/images`);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      let j = {};
      try { j = JSON.parse(xhr.responseText); } catch { /* keeps the generic message */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(j.data);
      else reject(new Error(j.error || 'A photo did not upload, try again'));
    };
    xhr.onerror = () => reject(new Error('A photo did not upload, check your connection'));
    const fd = new FormData();
    fd.set('image', file);
    xhr.send(fd);
  });
}

// Uploads new photos in order, then saves the order (first is the cover).
// update(id, patch) shows progress on each tile. Returns the saved photos.
export async function syncPhotos(listingId, items, update) {
  const keys = new Map(items.filter((p) => p.key).map((p) => [p.id, p.key]));
  for (const p of items.filter((x) => !x.key)) {
    update(p.id, { progress: 0, error: '' });
    try {
      const data = await uploadOne(listingId, p.file, (progress) => update(p.id, { progress }));
      const known = new Set(keys.values());
      const key = data.image_keys.find((k) => !known.has(k));
      keys.set(p.id, key);
      update(p.id, { key, progress: 100 });
    } catch (e) {
      update(p.id, { progress: null, error: e.message });
      throw e;
    }
  }
  return eqxCall(`/api/my-listings/${listingId}/images`, { method: 'PUT', body: { keys: items.map((p) => keys.get(p.id)).filter(Boolean) } });
}

export default function PhotoPicker({ items, onChange, error, disabled = false }) {
  const [hint, setHint] = useState('');
  const [over, setOver] = useState(false);
  const dragFrom = useRef(null);
  const room = MAX_PHOTOS - items.length;

  function add(files) {
    const list = [...(files || [])];
    const bad = list.map(photoProblem).filter(Boolean);
    const good = list.filter((f) => !photoProblem(f)).slice(0, Math.max(room, 0));
    const skipped = list.length - bad.length - good.length;
    setHint([bad[0], skipped > 0 ? `Only ${MAX_PHOTOS} photos per listing` : ''].filter(Boolean).join('. '));
    if (good.length) onChange([...items, ...good.map((file) => ({ id: newId(), file, src: URL.createObjectURL(file) }))]);
  }
  function remove(id) {
    const p = items.find((x) => x.id === id);
    if (p?.file) URL.revokeObjectURL(p.src);
    onChange(items.filter((x) => x.id !== id));
  }
  const move = (from, to) => onChange(movePhoto(items, from, to));
  const isFileDrag = (e) => [...(e.dataTransfer?.types || [])].includes('Files');

  return (
    <div className="grid gap-3">
      {room > 0 && (
        <label className={`${css.drop} ${over ? css.dropOver : ''} ${disabled ? 'pointer-events-none opacity-60' : ''}`}
          onDragOver={(e) => { if (isFileDrag(e)) { e.preventDefault(); setOver(true); } }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { if (!isFileDrag(e)) return; e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="text-[#ffc400]">
            <path d="M4 7h3l2-2.5h6L17 7h3v12H4z M12 10.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
          <span className={css.dropTitle}>Add photos</span>
          <span className={css.dropLine}>Drag them here, or tap to choose or take one. JPEG, PNG or WebP, up to {PHOTO_MAX_MB} MB each.</span>
          <input type="file" multiple accept={PHOTO_TYPES.join(',')} className="sr-only" disabled={disabled}
            onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
        </label>
      )}
      {items.length > 0 && (
        <ul className={css.thumbs} aria-label="Photos, first is the cover">
          {items.map((p, i) => (
            <li key={p.id} className={css.thumb} draggable={!disabled}
              onDragStart={(e) => { dragFrom.current = i; e.dataTransfer.effectAllowed = 'move'; }}
              onDragOver={(e) => { if (dragFrom.current !== null) e.preventDefault(); }}
              onDrop={(e) => { if (dragFrom.current === null) return; e.preventDefault(); move(dragFrom.current, i); dragFrom.current = null; }}
              onDragEnd={() => { dragFrom.current = null; }}>
              <img src={p.src} alt={`Photo ${i + 1}${i === 0 ? ', cover' : ''}`} className={css.thumbImg} />
              {i === 0 && <span className={css.cover}>Cover</span>}
              {p.progress != null && p.progress < 100 && (
                <span className={css.progress} role="progressbar" aria-label={`Uploading photo ${i + 1}`} aria-valuenow={p.progress} aria-valuemin={0} aria-valuemax={100}>
                  <span style={{ transform: `scaleX(${p.progress / 100})` }} />
                </span>
              )}
              {p.error && <span className={css.thumbErr}>Not uploaded</span>}
              <span className={css.tools}>
                <button type="button" className={css.tool} disabled={disabled || i === 0} onClick={() => move(i, i - 1)} aria-label={`Move photo ${i + 1} left`}>←</button>
                <button type="button" className={css.tool} disabled={disabled || i === items.length - 1} onClick={() => move(i, i + 1)} aria-label={`Move photo ${i + 1} right`}>→</button>
                <button type="button" className={css.tool} disabled={disabled} onClick={() => remove(p.id)} aria-label={`Remove photo ${i + 1}`}>×</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className={css.help}>{items.length} of {MAX_PHOTOS} photos. The first is the cover: drag or use the arrows to change it.</p>
      {(error || hint) && <p role="alert" className={css.err}>{hint || error}</p>}
    </div>
  );
}
