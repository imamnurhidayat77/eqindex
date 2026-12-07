// Show documents (migration 147), like the files an Equipe organiser shares
// with riders: prize list, schedule, map, rules. The organiser uploads them in
// the console; riders open them from the entry page (GET /show-documents/:id).
const multer = require('multer');
const pool = require('../db');
const { asyncH } = require('../lib/async');
const { audit } = require('../lib/audit');
const { both, UUID_RE } = require('../lib/liveAccess');
const D = require('../lib/showDocuments');

const refuse = (status, message) => Object.assign(new Error(message), { status });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: D.MAX_BYTES, files: 1 } });
const readFile = (req, res) => new Promise((ok, no) => upload.single('file')(req, res, (e) => {
  if (e?.code === 'LIMIT_FILE_SIZE') return no(refuse(400, 'File is too big, keep it under 4 MB'));
  return e ? no(e) : ok();
}));

// Metadata only: the bytes stay in the row until someone downloads them.
const listOf = async (db, eventId) => (await db.query(
  'SELECT id, title, filename, mime, size_bytes FROM show_documents WHERE event_id = $1 ORDER BY sort, created_at', [eventId])).rows;

module.exports = function mountShowDocumentRoutes(app) {
  // Public: a file of a visible show (a draft show's files are for its team, via the console).
  app.get('/show-documents/:id', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw refuse(404, 'File not found');
    const { rows } = await pool.query(
      `SELECT d.filename, d.mime, d.data FROM show_documents d JOIN events e ON e.id = d.event_id
        WHERE d.id = $1 AND e.is_active IS NOT FALSE`, [req.params.id]);
    if (!rows.length) throw refuse(404, 'File not found');
    const inline = D.INLINE.includes(rows[0].mime);
    res.set('Content-Type', rows[0].mime);
    res.set('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${D.safeName(rows[0].filename)}"`);
    res.set('Cache-Control', 'public, max-age=3600');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    res.send(rows[0].data);
  }));

  both(app, 'get', '/shows/:id/documents', 'event', asyncH(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.json({ data: await listOf(pool, req.params.id) });
  }), 'view');

  // Multipart: file, title (optional, the file name is used when empty).
  both(app, 'post', '/shows/:id/documents', 'event', asyncH(async (req, res) => {
    await readFile(req, res);
    const mime = await D.checkFile(req.file);
    const title = D.cleanTitle(req.body?.title, req.file.originalname);
    const { n } = (await pool.query('SELECT COUNT(*)::INT AS n FROM show_documents WHERE event_id = $1', [req.params.id])).rows[0];
    if (n >= D.MAX_PER_SHOW) throw refuse(409, `A show can have ${D.MAX_PER_SHOW} files. Remove one first.`);
    const id = (await pool.query(
      `INSERT INTO show_documents (event_id, title, filename, mime, size_bytes, data, sort)
       VALUES ($1,$2,$3,$4,$5,$6, $7) RETURNING id`,
      [req.params.id, title, D.safeName(req.file.originalname), mime, req.file.buffer.length, req.file.buffer, n])).rows[0].id;
    await audit(req, 'show.document.add', 'event', req.params.id, { document_id: id, title, bytes: req.file.buffer.length });
    res.status(201).json({ data: { id } });
  }));

  both(app, 'patch', '/shows/:id/documents/:docId', 'event', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.docId)) throw refuse(404, 'File not found');
    const title = D.cleanTitle(req.body?.title);
    const { rowCount } = await pool.query('UPDATE show_documents SET title = $3 WHERE id = $2 AND event_id = $1', [req.params.id, req.params.docId, title]);
    if (!rowCount) throw refuse(404, 'File not found');
    res.json({ data: { ok: true } });
  }));

  both(app, 'delete', '/shows/:id/documents/:docId', 'event', asyncH(async (req, res) => {
    if (!UUID_RE.test(req.params.docId)) throw refuse(404, 'File not found');
    const { rows } = await pool.query('DELETE FROM show_documents WHERE id = $2 AND event_id = $1 RETURNING title', [req.params.id, req.params.docId]);
    if (!rows.length) throw refuse(404, 'File not found');
    await audit(req, 'show.document.remove', 'event', req.params.id, { document_id: req.params.docId, title: rows[0].title });
    res.json({ data: { ok: true } });
  }));

};
module.exports.listOf = listOf;
