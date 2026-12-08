'use client';
// Show day check-in (staff): scan a rider's ticket QR, see what they paid
// for, check them in and hand over each paid extra once. The QR is a link to
// this page with the entry number, so a phone's own camera app opens it too
// (iPhone Safari has no in-page QR reader). The API only answers for shows
// the signed-in person runs entries for.
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CARD } from '../../lib/admin-tokens';
import { BTN, BTN_PRIMARY, H1, INP } from '../../lib/tokens';
import { money } from '../../lib/live.mjs';
import { checkinPath, refFrom } from '../../lib/qr-svg.mjs';
import { useAdminApi } from '../useAdminApi';
import { TicketClasses, TicketItems } from '../EntryTicket';

const API_BASE = '/organizer/live/checkin';
const SCAN_EVERY_MS = 300;
const STATUS = {
  paid: { text: 'Paid', tone: 'border-moss/40 bg-greenbg text-moss' },
  pending: { text: 'Not paid yet', tone: 'border-ember/40 bg-emberbg text-ember' },
  cancelled: { text: 'Cancelled', tone: 'border-blood/40 bg-redbg text-blood' },
};

// Camera scanning where the browser has a QR reader (Chrome on Android, desktop).
const canScan = () => typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;

function Scanner({ onRef, onClose }) {
  const video = useRef(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let stream, timer, off = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (off) return;
        video.current.srcObject = stream;
        await video.current.play();
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        timer = setInterval(async () => {
          const codes = await detector.detect(video.current).catch(() => []);
          const ref = codes.map((c) => refFrom(c.rawValue)).find(Boolean);
          if (ref && !off) { off = true; clearInterval(timer); onRef(ref); }
        }, SCAN_EVERY_MS);
      } catch {
        setErr('The camera did not open. Allow camera access, or type the entry number below.');
      }
    })();
    return () => { off = true; clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <div className="mt-4">
      {err ? <p role="alert" className="text-[14px] text-ember">{err}</p> : (
        <video ref={video} muted playsInline aria-label="Camera view for scanning" className="aspect-square w-full max-w-sm rounded-lg bg-black object-cover" />
      )}
      <button type="button" className={`${BTN} mt-3`} onClick={onClose}>Stop camera</button>
    </div>
  );
}

function Finder({ onRef }) {
  const [typed, setTyped] = useState('');
  const [scanning, setScanning] = useState(false);
  const [bad, setBad] = useState('');
  const [scanOk, setScanOk] = useState(false);
  useEffect(() => setScanOk(canScan()), []);
  function find(e) {
    e.preventDefault();
    const ref = refFrom(typed);
    if (!ref) { setBad('Entry numbers look like EN-AB12CD.'); return; }
    onRef(ref);
  }
  return (
    <section className={CARD}>
      <h2 className="text-[15px] font-semibold">Scan a ticket</h2>
      {scanOk ? (
        scanning ? <Scanner onRef={onRef} onClose={() => setScanning(false)} /> : (
          <button type="button" className={`${BTN_PRIMARY} mt-3 h-11 px-5`} onClick={() => setScanning(true)}>Open camera</button>
        )
      ) : (
        <p className="mt-2 text-[14px] text-muted">Point your phone's Camera app at the rider's QR code. The ticket opens on this page.</p>
      )}
      <form onSubmit={find} className="mt-5 flex flex-wrap items-end gap-2 border-t border-line pt-4">
        <label className="min-w-[12rem] flex-1 text-[13px] text-muted">Or type the entry number
          <input className={`${INP} mt-1 w-full font-mono uppercase`} value={typed} maxLength={20} autoCapitalize="characters" autoComplete="off"
            onChange={(e) => { setTyped(e.target.value); setBad(''); }} placeholder="EN-AB12CD" aria-invalid={!!bad} aria-describedby={bad ? 'ref-bad' : undefined} />
        </label>
        <button className={`${BTN} h-10`}>Find</button>
      </form>
      {bad && <p id="ref-bad" role="alert" className="mt-2 text-[13px] text-ember">{bad}</p>}
    </section>
  );
}

function Ticket({ refNo }) {
  const call = useAdminApi();
  const [t, setT] = useState(null);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => {
    let off = false;
    setT(null); setErr(''); setNote('');
    call(`${API_BASE}/${encodeURIComponent(refNo)}`).then((d) => { if (!off) setT(d); }).catch((x) => { if (!off) setErr(x.message); });
    return () => { off = true; };
  }, [refNo]);
  async function act(item, undo) {
    setBusy(item); setNote('');
    try {
      setT(await call(undo ? `${API_BASE}/${encodeURIComponent(refNo)}/${item}` : `${API_BASE}/${encodeURIComponent(refNo)}`,
        undo ? { method: 'DELETE' } : { method: 'POST', body: JSON.stringify({ item }) }));
    } catch (x) { setNote(x.message); }
    setBusy('');
  }
  if (err) return <section className={CARD}><p role="alert" className="text-[14px] text-ember">{err}</p></section>;
  if (!t) return <p className="text-[13px] text-muted" role="status">Loading ticket…</p>;
  const s = STATUS[t.status] || STATUS.pending;
  const paid = t.status === 'paid';
  return (
    <section className={CARD} aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[13px] text-muted">{t.ref}</p>
          <p className="mt-1 text-[20px] font-semibold leading-tight text-white [overflow-wrap:anywhere]">{t.rider_name}</p>
          <p className="text-[15px] [overflow-wrap:anywhere]"><span className="text-muted">riding</span> {t.horse_name}</p>
          <p className="mt-1 text-[13px] text-muted [overflow-wrap:anywhere]">{t.event_name}</p>
        </div>
        <span className={`rounded-md border px-2.5 py-1 text-[13px] font-medium ${s.tone}`}>{s.text}{paid && t.total_cents ? ` · ${money(t.total_cents)}` : ''}</span>
      </div>
      {!paid && <p className="mt-3 text-[14px] text-ember">{t.status === 'cancelled' ? 'This entry was cancelled. Nothing to hand over.' : 'Take payment first (Entries tab), then check in.'}</p>}
      <h3 className="mt-5 text-[13px] font-medium text-muted">Hand over</h3>
      <TicketItems items={t.items} action={(x) => (!paid ? null : x.checked_at ? (
        <button type="button" className="h-10 px-2 text-[13px] text-muted underline decoration-line underline-offset-4 hover:text-white" disabled={!!busy}
          onClick={() => act(x.item, true)} aria-label={`Undo check-in of ${x.name}`}>{busy === x.item ? 'Undoing…' : 'Undo'}</button>
      ) : (
        <button type="button" className={`${BTN_PRIMARY} h-10 min-w-[7.5rem] px-4`} disabled={!!busy}
          onClick={() => act(x.item, false)} aria-label={`Check in ${x.name}`}>{busy === x.item ? 'Saving…' : 'Check in'}</button>
      ))} />
      {note && <p role="alert" className="mt-2 text-[14px] text-ember">{note}</p>}
      <h3 className="mt-5 text-[13px] font-medium text-muted">Starts</h3>
      <TicketClasses classes={t.classes} />
      <p className="mt-4 text-[13px]"><Link className="underline decoration-line underline-offset-4" href={`/organizer/shows/${t.event_id}?tab=entries`}>Open in Entries</Link></p>
    </section>
  );
}

export default function CheckIn() {
  const router = useRouter();
  const refNo = refFrom(useSearchParams().get('ref'));
  const open = (ref) => router.push(checkinPath(ref));
  return (
    <div className="max-w-2xl">
      <p className="eyebrow">Show day</p>
      <h1 className={`mt-4 ${H1} text-white`}>Check in.</h1>
      <p className="mb-6 mt-2 text-[15px] text-muted">Scan a rider's ticket to check them in and hand over what they paid for. Each item can be used once.</p>
      {refNo && (
        <>
          <Ticket refNo={refNo} />
          <Link href="/organizer/checkin" className={`${BTN} mb-6 inline-flex h-11 items-center px-5 no-underline`}>Scan the next ticket</Link>
        </>
      )}
      {!refNo && <Finder onRef={open} />}
    </div>
  );
}
