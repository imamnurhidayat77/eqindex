'use client';
// Sell your tack (Charles 2026-12-10: EQ365 is second-hand tack riders post
// themselves). One clean form in four steps: photos and video, details,
// price and location, review. /eq365/sell?edit=<id> changes an existing
// listing. Saved listings are managed on My listings (/eq365/mine). An admin
// approves each new listing; buyers message the seller, EQ365 takes no payment.
// API: /api/my-listings (api/src/routes/eq365.js).
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { money, toCents } from '../../lib/eq365.mjs';
import { tackBody, tackDraft, tackErrors, videoPreview } from '../../lib/eq365-sell.mjs';
import { NZ_REGIONS } from '../../lib/eqx.mjs';
import { eqxCall } from '../../lib/eqx-api';
import { useAuth } from '../auth';
import PhotoPicker, { savedPhotos, syncPhotos } from './PhotoPicker';
import { shopGet } from './shopApi';
import css from './sell.module.css';

const MINE = '/eq365/mine';

function Section({ n, title, line, children }) {
  return (
    <section className={css.section} aria-labelledby={`step-${n}`}>
      <div className={css.sectionHead}>
        <span className={css.step} aria-hidden="true">{n}</span>
        <div>
          <h2 id={`step-${n}`} className={css.sectionTitle}>{title}</h2>
          {line && <p className={css.sectionLine}>{line}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function Field({ id, label, optional, error, help, wide, children }) {
  return (
    <div className={`${css.field} ${wide ? css.wide : ''}`}>
      <label htmlFor={id} className={css.label}>{label}{optional && <span className={css.opt}> (optional)</span>}</label>
      {children}
      {error ? <p id={`${id}-err`} className={css.err}>{error}</p> : help && <p className={css.help}>{help}</p>}
    </div>
  );
}

function SignIn() {
  return (
    <section className={css.empty}>
      <h1 className={css.emptyTitle}>Log in to sell your tack</h1>
      <p className={css.lead}>One EQ account works on EQIndex, EQEvents and EQ365.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/login?next=/eq365/sell" className={css.btn}>Log in <span aria-hidden="true">→</span></Link>
        <Link href="/register?next=/eq365/sell" className={css.action}>Create an account</Link>
      </div>
    </section>
  );
}

function ListingForm({ user, listing, cats }) {
  const router = useRouter();
  const [f, setF] = useState(() => tackDraft(listing, user));
  const [photos, setPhotos] = useState(() => savedPhotos(listing));
  const [errors, setErrors] = useState({});
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState('');
  const [fail, setFail] = useState('');
  // Set once the listing exists, so a retry after a failed photo upload
  // changes it instead of posting it twice.
  const saved = useRef(listing?.id || null);
  const formRef = useRef(null);

  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
  const live = useMemo(() => tackErrors(f, photos.length), [f, photos.length]);
  useEffect(() => { if (tried) setErrors(live); }, [tried, live]);
  const update = (id, patch) => setPhotos((list) => list.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const err = (k) => errors[k];
  const aria = (k) => (errors[k] ? { 'aria-invalid': true, 'aria-describedby': `${k}-err` } : {});
  const video = videoPreview(f.video_url);
  const price = toCents(f.price);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setTried(true);
    setErrors(live);
    if (Object.keys(live).length) {
      const first = formRef.current?.querySelector('[aria-invalid="true"], #photos');
      (live.photos ? formRef.current?.querySelector('#photos') : first)?.scrollIntoView({ block: 'center' });
      return;
    }
    setFail('');
    try {
      setBusy('Saving listing');
      const body = tackBody(f);
      const row = saved.current
        ? await eqxCall(`/api/my-listings/${saved.current}`, { method: 'PUT', body })
        : await eqxCall('/api/my-listings', { method: 'POST', body });
      saved.current = row.id;
      setBusy('Uploading photos');
      await syncPhotos(row.id, photos, update);
      setBusy('Done');
      router.push(`${MINE}?${listing ? 'saved' : 'posted'}=1`);
    } catch (e2) {
      setFail(saved.current && !listing ? `Your listing is saved, but: ${e2.message}` : e2.message);
      setBusy('');
    }
  }

  const done = (k) => !live[k];
  const CHECKS = [['Photos', done('photos')], ['Details', done('title') && done('category_id') && done('description')], ['Price and location', done('price') && done('region') && done('seller_name')]];
  return (
    <form ref={formRef} onSubmit={submit} noValidate className={css.layout}>
      <div className={css.sections}>
        <Section n={1} title="Photos and video" line="Good light, the whole item, then close-ups of any wear.">
          <div id="photos"><PhotoPicker items={photos} onChange={setPhotos} error={err('photos')} disabled={!!busy} /></div>
          <div className={css.video}>
            <Field id="video_url" label="Video link" optional error={err('video_url')} help="A YouTube or Vimeo link, for example showing how a saddle sits.">
              <input id="video_url" className={css.input} type="url" inputMode="url" maxLength={300} value={f.video_url} onChange={set('video_url')} placeholder="https://youtu.be/..." {...aria('video_url')} />
            </Field>
            {video && <iframe src={video} title="Video preview" className={css.videoFrame} loading="lazy" allow="encrypted-media; picture-in-picture" allowFullScreen />}
          </div>
        </Section>

        <Section n={2} title="Details" line="What buyers search for and ask first.">
          <div className={css.grid2}>
            <Field id="title" label="Title" wide error={err('title')}>
              <input id="title" className={css.input} maxLength={120} value={f.title} onChange={set('title')} placeholder='Close contact saddle 17", medium tree' {...aria('title')} />
            </Field>
            <Field id="category_id" label="Category" error={err('category_id')}>
              <select id="category_id" className={css.input} value={f.category_id} onChange={set('category_id')} {...aria('category_id')}>
                <option value="">Choose a category</option>
                {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field id="brand" label="Brand" optional>
              <input id="brand" className={css.input} maxLength={80} value={f.brand} onChange={set('brand')} placeholder="Any brand or maker" />
            </Field>
            <Field id="description" label="Description" wide error={err('description')} help="Size, age, condition, any wear or repairs, and what is included.">
              <textarea id="description" className={css.input} rows={6} maxLength={4000} value={f.description} onChange={set('description')} {...aria('description')} />
            </Field>
          </div>
          <p className={css.help}>EQ365 is for second-hand tack: every listing shows as used.</p>
        </Section>

        <Section n={3} title="Price and location" line="Buyers message you and you agree the sale between you.">
          <div className={css.grid2}>
            <Field id="price" label="Price (NZ$)" error={err('price')}>
              <span className={css.prefix}><span aria-hidden="true">$</span>
                <input id="price" className={css.input} inputMode="decimal" maxLength={12} value={f.price} onChange={set('price')} placeholder="450" {...aria('price')} />
              </span>
            </Field>
            <Field id="region" label="Where it is" error={err('region')}>
              <select id="region" className={css.input} value={f.region} onChange={set('region')} {...aria('region')}>
                <option value="">Choose a region</option>
                {NZ_REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </Field>
            <Field id="seller_name" label="Your name, shown to buyers" wide error={err('seller_name')} help="Your email stays hidden: buyer messages reach you by email.">
              <input id="seller_name" className={css.input} maxLength={100} autoComplete="name" value={f.seller_name} onChange={set('seller_name')} {...aria('seller_name')} />
            </Field>
          </div>
        </Section>
      </div>

      <aside className={css.aside} aria-labelledby="step-4">
        <h2 id="step-4" className={`${css.sectionTitle} hidden lg:block`}>Review and {listing ? 'save' : 'submit'}</h2>
        <div className={css.preview}>
          {photos[0] ? <img src={photos[0].src} alt="" className={css.previewImg} /> : <span className={css.previewImg} />}
          <div className="grid gap-1">
            <span className={css.previewTitle}>{f.title.trim() || 'Your listing'}</span>
            <span className={css.previewPrice}>{price > 0 ? money(price) : '$ —'}</span>
          </div>
        </div>
        <ul className={css.checklist}>
          {CHECKS.map(([label, ok]) => <li key={label} data-done={ok}><span className={css.tick} aria-hidden="true">{ok ? '✓' : ''}</span>{label}<span className="sr-only">{ok ? ', done' : ', to do'}</span></li>)}
        </ul>
        {fail && <p role="alert" className={css.err}>{fail}</p>}
        <button type="submit" className={css.submit} disabled={!!busy}>
          {busy ? <><span className={css.spinner} aria-hidden="true" />{busy}…</> : listing ? 'Save changes' : 'Submit for review'}
        </button>
        <p className={css.note}>{listing ? 'Changes show on your listing straight away.' : 'The EQ365 team checks each listing, usually within a day. You get an email when it is live.'}</p>
      </aside>
    </form>
  );
}

export default function SellPage() {
  const { user, loading } = useAuth();
  const editId = useSearchParams().get('edit');
  const [cats, setCats] = useState([]);
  const [listing, setListing] = useState(editId ? undefined : null);
  const [loadErr, setLoadErr] = useState('');
  useEffect(() => {
    shopGet('/categories').then((j) => setCats(j.data.filter((c) => c.market === 'market'))).catch(() => {});
  }, []);
  useEffect(() => {
    if (!user || !editId) return;
    eqxCall('/api/my-listings').then((rows) => {
      const l = rows.find((r) => r.id === editId && r.market === 'market');
      if (l) setListing(l); else setLoadErr('That listing was not found in your listings');
    }).catch((e) => setLoadErr(e.message));
  }, [user?.id, editId]);

  if (loading) return <div className={`${css.sk} mt-2 h-96 animate-pulse motion-reduce:animate-none`} aria-hidden="true" />;
  if (!user) return <div className={css.page}><SignIn /></div>;
  return (
    <div className={css.page}>
      <header className={css.top}>
        <Link href={MINE} className="text-[13px] font-semibold text-[#aaa] no-underline hover:text-white">← My listings</Link>
        <h1 className={css.title}>{editId ? 'Edit your listing' : 'Sell your tack'}</h1>
        <p className={css.lead}>{editId ? 'Change the details, price or photos.' : 'Free to post. Add photos, describe it honestly, and buyers message you directly.'}</p>
      </header>
      {loadErr ? <p role="alert" className={css.err}>{loadErr}</p>
        : listing === undefined ? <div className={`${css.sk} h-96 animate-pulse motion-reduce:animate-none`} aria-hidden="true" />
        : <ListingForm key={listing?.id || 'new'} user={user} listing={listing} cats={cats} />}
    </div>
  );
}
