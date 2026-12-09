import { getJSON } from '../../lib/api';
import { CARD, H1, H2, NUM, SUB, TABLE, TD, TH } from '../../lib/tokens';
import { StatCard, StatGrid } from '../../components/StatCard';
import SeasonPicker from '../../components/SeasonPicker';
import { ALL_SEASONS, pickSeason } from '../../lib/profile-season.mjs';

export const revalidate = 300;

const num = (v) => Number(v || 0).toLocaleString('en-NZ');
const pct = (v) => (v == null ? '–' : `${Number(v).toFixed(0)}%`);
const shortDate = (d) => (d ? new Date(d).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' }) : '–');

// Industry (Charles 2026-12-09): the whole sport in one place. Totals for the
// season first, then every venue's share of that activity.
export default async function Industry(props) {
  const searchParams = await props.searchParams;
  const seasonsRes = await getJSON('/seasons').catch(() => ({ data: [] }));
  const seasons = (seasonsRes.data || []).filter((s) => s.events > 0);
  const current = seasons.find((s) => s.is_current)?.key;
  const season = pickSeason(seasons, searchParams?.season || current);
  const q = season === ALL_SEASONS ? '' : `?season=${season}`;
  const [circuit, venuesRes] = await Promise.all([
    getJSON(`/stats/circuit${q}`).catch(() => null),
    getJSON(`/stats/venues${q}`).catch(() => null),
  ]);
  const t = circuit?.data || null;
  const venues = venuesRes?.data || [];
  const totalRounds = t?.rounds || 0;

  return (
    <>
      <h1 className={H1}>Industry</h1>
      <p className={SUB}>All recorded show jumping activity in New Zealand, and where it happens.</p>
      <SeasonPicker seasons={seasons} value={season} />

      {!t ? (
        <section className={CARD}><p className="text-muted text-sm">Industry numbers could not be loaded. Try again in a minute.</p></section>
      ) : (
        <StatGrid cols={7}>
          <StatCard label="Events" value={num(t.events)} />
          <StatCard label="Venues" value={venuesRes ? num(venues.length) : '–'} />
          <StatCard label="Classes" value={num(t.classes)} />
          <StatCard label="Rounds" value={num(t.rounds)} highlight />
          <StatCard label="Riders" value={num(t.riders)} />
          <StatCard label="Horses" value={num(t.horses)} />
          <StatCard label="Clear rounds" value={pct(t.clear_pct)} sub={`${num(t.clears)} clears`} />
        </StatGrid>
      )}

      <section className={CARD}>
        <h2 className={H2}>Venues</h2>
        <p className="mb-3 text-[13px] text-muted">Every venue that ran a show, busiest first. Share is the venue&apos;s part of all rounds jumped.</p>
        <div className="m-cards m-rank overflow-x-auto">
          <table className={TABLE}>
            <thead><tr>
              <th className={TH}>#</th><th className={TH}>Venue</th>
              <th className={`${TH} ${NUM}`}>Events</th><th className={`${TH} ${NUM}`}>Classes</th>
              <th className={`${TH} ${NUM}`}>Rounds</th><th className={`${TH} ${NUM}`}>Share</th>
              <th className={`${TH} ${NUM}`}>Riders</th><th className={`${TH} ${NUM}`}>Horses</th>
              <th className={`${TH} ${NUM}`} title="Share of rounds jumped clear">Clear %</th><th className={TH}>Last show</th>
            </tr></thead>
            <tbody>
              {venues.map((v, i) => (
                <tr key={v.venue}>
                  <td className="tabular-nums text-muted">{i + 1}</td>
                  <td className={TD}><span className="font-semibold text-white">{v.venue}</span>{v.region && <span className="block text-[12px] font-normal text-faint">{v.region}</span>}</td>
                  <td className={`${TD} ${NUM}`}>{num(v.events)}</td>
                  <td className={`${TD} ${NUM} text-muted`}>{num(v.classes)}</td>
                  <td className={`${TD} ${NUM}`}>{num(v.rounds)}</td>
                  <td className={`${TD} ${NUM} text-muted`}>{totalRounds ? `${((100 * v.rounds) / totalRounds).toFixed(1)}%` : '–'}</td>
                  <td className={`${TD} ${NUM} text-muted`}>{num(v.riders)}</td>
                  <td className={`${TD} ${NUM} text-muted`}>{num(v.horses)}</td>
                  <td className={`${TD} ${NUM} text-muted`}>{pct(v.clear_pct)}</td>
                  <td className={`${TD} whitespace-nowrap text-muted`}>{shortDate(v.last_show)}</td>
                </tr>
              ))}
              {!venues.length && (
                <tr><td colSpan={10} className="px-2 py-10 text-center text-muted">
                  {venuesRes ? 'No venues have results in this season yet.' : 'The venue breakdown is not available yet.'}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
