// Sponsor deals and volunteer jobs on organiser shows (migration 152, Charles
// 2026-12-08). Public: GET /entries/events/:id/get-involved (sponsors with
// their deals, classes open for sponsorship, volunteer jobs), and the two
// forms. Console: enquiries and volunteer jobs + who signed up.
// No email goes out: the organiser works from the console lists.
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { throttled } = require('../lib/ratelimit');
const { both, UUID_RE } = require('../lib/liveAccess');
const SP = require('../lib/showSponsors');
const H = require('../lib/showHelp');
const { canPreview } = require('./entries');
const { notifyVolunteer } = require('../lib/volunteerNotify');

const refuse = (status, message) => Object.assign(new Error(message), { status });
const FORMS_PER_10_MIN = 10;

// A show the public may see (a draft only for its own team).
async function visibleShow(req) {
  if (!UUID_RE.test(req.params.id)) throw refuse(404, 'Show not found');
  const ev = (await pool.query(`SELECT id, name, venue, date_start::TEXT AS date_start, date_end::TEXT AS date_end, is_active FROM events WHERE id = $1`, [req.params.id])).rows[0];
  if (!ev || (ev.is_active === false && !(await canPreview(req, ev.id)))) throw refuse(404, 'Show not found');
  return ev;
}

const JOBS_SQL = `SELECT j.id, j.title, j.job_date::TEXT AS job_date, to_char(j.starts_at, 'HH24:MI') AS starts_at,
       to_char(j.ends_at, 'HH24:MI') AS ends_at, j.people_needed, j.reward, j.note,
       (SELECT COUNT(*)::INT FROM volunteer_signups v WHERE v.job_id = j.id) AS taken
  FROM volunteer_jobs j WHERE j.event_id = $1 AND j.active
 ORDER BY j.job_date NULLS FIRST, j.starts_at NULLS FIRST, lower(j.title)`;

// Classes still looking for a sponsor, with the asking price.
async function openClasses(eventId) {
  const { rows } = await pool.query(
    `SELECT id, name, class_no, class_date::TEXT AS class_date, ring, height_cm, sponsor_price_cents AS price_cents
       FROM live_classes WHERE event_id = $1 AND sponsor_id IS NULL AND sponsor_price_cents IS NOT NULL AND status <> 'official'
      ORDER BY class_date, starts_at NULLS LAST, class_no NULLS LAST, name`, [eventId]);
  return rows;
}

async function inTx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

module.exports = function mountShowHelpRoutes(app) {
  // ---------- public ----------
  app.get('/entries/events/:id/get-involved', asyncH(async (req, res) => {
    const ev = await visibleShow(req);
    const jobs = (await pool.query(JOBS_SQL, [ev.id])).rows.map(({ taken, ...j }) => ({ ...j, spots_left: H.spotsLeft({ ...j, taken }) }));
    res.set('Cache-Control', 'no-store');
    const { is_active, ...event } = ev;
    res.json({ data: { event, preview: is_active === false, sponsors: await SP.showSponsorsOf(pool, ev.id), classes: await openClasses(ev.id), jobs } });
  }));

  app.post('/entries/events/:id/sponsor-enquiry', asyncH(async (req, res) => {
    const ev = await visibleShow(req);
    if (await throttled(pool, req.ip || 'x', 'sponsor-enquiry', FORMS_PER_10_MIN)) throw refuse(429, 'Too many tries, wait a few minutes');
    const v = H.cleanEnquiry(req.body);
    let className = null;
    if (v.live_class_id) {
      const c = (await pool.query('SELECT name FROM live_classes WHERE id = $1 AND event_id = $2', [v.live_class_id, ev.id])).rows[0];
      if (!c) throw refuse(400, 'That class is not part of this show');
      className = c.name;
    }
    await pool.query(
      `INSERT INTO sponsor_enquiries (event_id, live_class_id, class_name, business, name, email, phone, offer_cents, message)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [ev.id, v.live_class_id, className, v.business, v.name, v.email, v.phone, v.offer_cents, v.message]);
    res.status(201).json({ data: { ok: true } });
  }));

  app.post('/entries/events/:id/volunteer', asyncH(async (req, res) => {
    const ev = await visibleShow(req);
    if (await throttled(pool, req.ip || 'x', 'volunteer-signup', FORMS_PER_10_MIN)) throw refuse(429, 'Too many tries, wait a few minutes');
    const v = H.cleanSignup(req.body);
    const title = await inTx(async (client) => {
      // Lock the job so two people cannot take the last spot at once.
      const job = (await client.query('SELECT id, title, people_needed FROM volunteer_jobs WHERE id = $1 AND event_id = $2 AND active FOR UPDATE', [v.job_id, ev.id])).rows[0];
      if (!job) throw refuse(404, 'That job is no longer listed');
      const taken = (await client.query('SELECT COUNT(*)::INT AS n FROM volunteer_signups WHERE job_id = $1', [job.id])).rows[0].n;
      if (!H.spotsLeft({ ...job, taken })) throw refuse(409, `${job.title} is full. Pick another job.`);
      const ins = await client.query(
        `INSERT INTO volunteer_signups (job_id, event_id, user_id, name, email, phone, note) VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT DO NOTHING RETURNING id`,
        [job.id, ev.id, req.authUser?.id || null, v.name, v.email, v.phone, v.note]);
      if (!ins.rows.length) throw refuse(409, `You are already down for ${job.title}`);
      return job.title;
    });
    res.status(201).json({ data: { ok: true, job: title } });
  }));

  // ---------- console ----------
  both(app, 'get', '/shows/:id/sponsor-enquiries', 'event', asyncH(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT id, live_class_id, class_name, business, name, email, phone, offer_cents, message, status, created_at
         FROM sponsor_enquiries WHERE event_id = $1 ORDER BY created_at DESC LIMIT 200`, [req.params.id]);
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: rows });
  }));

  both(app, 'patch', '/shows/:id/sponsor-enquiries/:enquiryId', 'event', asyncH(async (req, res) => {
    const status = String(req.body?.status || '');
    if (!H.ENQUIRY_STATUSES.includes(status)) throw refuse(400, 'Unknown status');
    if (!UUID_RE.test(req.params.enquiryId)) throw refuse(404, 'Enquiry not found');
    const { rowCount } = await pool.query('UPDATE sponsor_enquiries SET status = $3 WHERE id = $1 AND event_id = $2', [req.params.enquiryId, req.params.id, status]);
    if (!rowCount) throw refuse(404, 'Enquiry not found');
    await audit(req, 'show.sponsor_enquiry.status', 'event', req.params.id, { enquiry_id: req.params.enquiryId, status });
    res.json({ data: { ok: true } });
  }));

  // Jobs with who signed up for each.
  both(app, 'get', '/shows/:id/volunteer-jobs', 'event', asyncH(async (req, res) => {
    const jobs = (await pool.query(JOBS_SQL, [req.params.id])).rows;
    const { rows: people } = await pool.query(
      `SELECT id, job_id, name, email, phone, note, created_at FROM volunteer_signups
        WHERE event_id = $1 AND job_id = ANY($2::UUID[]) ORDER BY created_at`, [req.params.id, jobs.map((j) => j.id)]);
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: jobs.map((j) => ({ ...j, people: people.filter((p) => p.job_id === j.id) })) });
  }), 'view');

  both(app, 'post', '/shows/:id/volunteer-jobs', 'event', asyncH(async (req, res) => {
    const v = H.cleanJob(req.body);
    const n = (await pool.query('SELECT COUNT(*)::INT AS n FROM volunteer_jobs WHERE event_id = $1 AND active', [req.params.id])).rows[0].n;
    if (n >= H.MAX_JOBS) throw refuse(409, `At most ${H.MAX_JOBS} jobs per show`);
    const cols = Object.keys(v);
    const { rows } = await pool.query(
      `INSERT INTO volunteer_jobs (event_id, ${cols.join(', ')}) VALUES ($1, ${cols.map((_, i) => `$${i + 2}`).join(', ')}) RETURNING id`,
      [req.params.id, ...cols.map((c) => v[c])]);
    await audit(req, 'show.volunteer_job.create', 'event', req.params.id, { job_id: rows[0].id, title: v.title });
    res.status(201).json({ data: { id: rows[0].id } });
  }));

  both(app, 'patch', '/shows/:id/volunteer-jobs/:jobId', 'event', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.jobId)) throw refuse(404, 'Job not found');
    const v = H.cleanJob(req.body, { partial: true });
    const cols = Object.keys(v);
    const { rowCount } = await pool.query(
      `UPDATE volunteer_jobs SET ${cols.map((c, i) => `${c} = $${i + 3}`).join(', ')} WHERE id = $1 AND event_id = $2 AND active`,
      [req.params.jobId, req.params.id, ...cols.map((c) => v[c])]);
    if (!rowCount) throw refuse(404, 'Job not found');
    await audit(req, 'show.volunteer_job.update', 'event', req.params.id, { job_id: req.params.jobId, ...v });
    res.json({ data: { ok: true } });
  }));

  // Taking a job off the list keeps who signed up (they can still be called).
  both(app, 'delete', '/shows/:id/volunteer-jobs/:jobId', 'event', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.jobId)) throw refuse(404, 'Job not found');
    const { rowCount } = await pool.query('UPDATE volunteer_jobs SET active = FALSE WHERE id = $1 AND event_id = $2', [req.params.jobId, req.params.id]);
    if (!rowCount) throw refuse(404, 'Job not found');
    await audit(req, 'show.volunteer_job.remove', 'event', req.params.id, { job_id: req.params.jobId });
    res.json({ data: { ok: true } });
  }));

  // The show's one volunteer list: job sign-ups and the EQMedia crew.
  both(app, 'get', '/shows/:id/volunteers', 'event', asyncH(async (req, res) => {
    const { rows } = await pool.query(H.VOLUNTEERS_SQL, [req.params.id]);
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: H.groupVolunteers(rows) });
  }), 'view');

  // Puts someone who signed up for a job on the EQMedia crew, so the
  // organiser can share credit with them. They need an EQIndex account.
  both(app, 'post', '/shows/:id/volunteers/:signupId/crew', 'event', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.signupId)) throw refuse(404, 'Not signed up');
    const v = (await pool.query(
      'SELECT user_id, name, on_crew FROM show_volunteers WHERE event_id = $1 AND signup_id = $2', [req.params.id, req.params.signupId])).rows[0];
    if (!v) throw refuse(404, 'Not signed up');
    if (!v.user_id) throw refuse(409, `${v.name} has no EQIndex account yet. Ask them to sign up with the email they gave.`);
    if (!v.on_crew) {
      await pool.query(
        'INSERT INTO event_volunteers (event_id, user_id, added_by) VALUES ($1, $2, $3) ON CONFLICT (event_id, user_id) DO NOTHING',
        [req.params.id, v.user_id, req.authUser.id]);
      const ev = (await pool.query('SELECT e.name, o.name AS organizer FROM events e LEFT JOIN organizers o ON o.id = e.organizer_id WHERE e.id = $1', [req.params.id])).rows[0];
      notifyVolunteer('added', { userId: v.user_id, eventId: req.params.id, organizer: ev?.organizer || req.authUser.name, event: ev?.name });
      await audit(req, 'event.volunteer.add', 'event', req.params.id, { user_id: v.user_id, signup_id: req.params.signupId });
    }
    res.json({ data: { ok: true } });
  }));

  both(app, 'delete', '/shows/:id/volunteers/:signupId', 'event', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.signupId)) throw refuse(404, 'Not signed up');
    const { rowCount } = await pool.query('DELETE FROM volunteer_signups WHERE id = $1 AND event_id = $2', [req.params.signupId, req.params.id]);
    if (!rowCount) throw refuse(404, 'Not signed up');
    await audit(req, 'show.volunteer.remove', 'event', req.params.id, { signup_id: req.params.signupId });
    res.json({ data: { ok: true } });
  }));
};
