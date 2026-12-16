'use client';
// PIX6 Me tab (redesign 2026-12-17): the player's season at a glance, alerts,
// the demo, account settings and log out. Logged out it invites to log in.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { API } from '../../../lib/api';
import { rankText } from '../../../lib/pick-six.mjs';
import { initials } from '../../../lib/event-highlights.mjs';
import { isStandalone } from '../../../lib/pix6-install.mjs';
import { useAuth } from '../../../components/auth';
import Pix6Alerts from '../../../components/Pix6Alerts';
import ui from '../../../components/Pix6Ui.module.css';

const ROW = `${ui.press} flex min-h-[56px] items-center gap-3 px-4 text-[15px] font-semibold text-white no-underline`;
const Chevron = () => <span aria-hidden="true" className="ml-auto text-faint">›</span>;

export default function Pix6Me() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const [season, setSeason] = useState(null);
  const [installed, setInstalled] = useState(true);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => { setInstalled(isStandalone()); }, []);
  useEffect(() => {
    if (!user) return;
    fetch(`${API}/pick-six/season`, { credentials: 'include', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null)).then((j) => setSeason(j?.data || null)).catch(() => setSeason(null));
  }, [user]);

  if (loading) return <div className={`mx-auto h-[200px] w-full max-w-[560px] animate-pulse ${ui.card} motion-reduce:animate-none`} aria-busy="true" />;
  if (!user) {
    return (
      <div className="mx-auto flex w-full max-w-[560px] flex-col gap-4">
        <div className={`${ui.hero} p-6 text-center`}>
          <p aria-hidden="true" className="text-[40px]">🏇</p>
          <h1 className="mt-2 font-display text-[24px] font-bold text-white">Play PIX6</h1>
          <p className="mx-auto mt-1 max-w-[32ch] text-[14px] text-muted">Free to play. Log in to pick your teams, get alerts and climb the season board.</p>
          <Link href="/login?next=/picks/me" className={`${ui.play} mt-5 flex h-14 items-center justify-center rounded-2xl text-[16px] font-extrabold uppercase tracking-[0.04em] no-underline`}>Log in</Link>
          <Link href="/register?next=/picks/me" className="mt-3 block text-[14px] font-semibold text-white/80 no-underline">Create a free account</Link>
        </div>
        <Link href="/picks/demo" className={`${ui.card} ${ROW}`}>Try the demo day<Chevron /></Link>
      </div>
    );
  }

  const me = season?.leaderboard?.find((r) => r.me);
  const stats = [
    ['Points', me?.total ?? 0, true],
    ['Place', me ? rankText(me) : '–'],
    ['Game days', me?.days ?? 0],
    ['Day wins', me?.day_wins ?? 0],
  ];
  const signOut = async () => { setLeaving(true); await logout(); router.push('/picks/app'); };

  return (
    <div className="mx-auto flex w-full max-w-[560px] flex-col gap-5 pb-4">
      <div className="flex items-center gap-4">
        <span aria-hidden="true" className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-[#ffe45c] to-[#ffc400] text-[22px] font-bold text-black shadow-[0_0_0_3px_#0a0a0a,0_0_0_5px_rgb(255_215_0/0.45)]">{initials(user.name)}</span>
        <div className="min-w-0">
          <h1 className="truncate font-display text-[24px] font-bold text-white">{user.name}</h1>
          <p className="text-[13px] text-muted">{season?.season ? `${season.season.replace('-', '–')} season` : 'This season'}</p>
        </div>
      </div>

      <ul className={`${ui.card} grid grid-cols-2 gap-px overflow-hidden bg-white/5`} aria-label="Your season">
        {stats.map(([label, value, gold]) => (
          <li key={label} className="bg-[#121212] px-4 py-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">{label}</p>
            <p className={`mt-1 font-display text-[28px] font-bold leading-none tabular-nums ${gold ? 'text-gold' : 'text-white'}`}>{value}</p>
          </li>
        ))}
      </ul>

      <section aria-labelledby="alerts-h" className={`${ui.card} p-4`}>
        <h2 id="alerts-h" className="text-[15px] font-semibold text-white">Alerts</h2>
        <p className="mb-3 mt-0.5 text-[13px] text-muted">A ping 15 minutes before a class locks, and when its results are in.</p>
        <Pix6Alerts />
      </section>

      {!installed && (
        <section className={`${ui.card} p-4`}>
          <h2 className="text-[15px] font-semibold text-white">Get the app</h2>
          <p className="mt-0.5 text-[13px] text-muted">Add PIX6 to your Home Screen: open your browser's Share or menu button, then Add to Home Screen.</p>
        </section>
      )}

      <nav aria-label="More" className={`${ui.card} flex flex-col divide-y divide-white/5 overflow-hidden`}>
        <Link href="/picks/demo" className={ROW}>Demo day<Chevron /></Link>
        <Link href="/picks/leaderboard" className={ROW}>Season leaderboard<Chevron /></Link>
        <Link href="/account" className={ROW}>Account settings<Chevron /></Link>
        <button type="button" onClick={signOut} disabled={leaving} aria-busy={leaving} className={`${ROW} cursor-pointer text-left text-[#ff8098]`}>{leaving ? 'Logging out…' : 'Log out'}</button>
      </nav>
    </div>
  );
}
