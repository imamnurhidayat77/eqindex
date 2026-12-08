// Sponsor and volunteer pages of a show (API routes/showHelp.js, migration 152).

// "07:30 to 12:00", "From 07:30", or '' when the job has no time.
export function jobTime(j) {
  if (j.starts_at && j.ends_at) return `${j.starts_at} to ${j.ends_at}`;
  if (j.starts_at) return `From ${j.starts_at}`;
  if (j.ends_at) return `Until ${j.ends_at}`;
  return '';
}

// "2 of 3 spots left", "Full", "1 spot left".
export function spotsLabel(j) {
  if (!j.spots_left) return 'Full';
  if (j.spots_left === j.people_needed) return `${j.people_needed} ${j.people_needed === 1 ? 'person' : 'people'} needed`;
  return `${j.spots_left} of ${j.people_needed} ${j.spots_left === 1 ? 'spot' : 'spots'} left`;
}

// Jobs -> [{ day: 'YYYY-MM-DD' | null, jobs }] in the API's order (any day first).
export function jobsByDay(jobs) {
  const days = new Map();
  for (const j of jobs || []) {
    const k = j.job_date || null;
    if (!days.has(k)) days.set(k, []);
    days.get(k).push(j);
  }
  return [...days].map(([day, list]) => ({ day, jobs: list }));
}

// POST a public form; resolves with data or throws the API's message.
export async function postForm(url, body) {
  const r = await fetch(url, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong, try again');
  return j.data;
}
