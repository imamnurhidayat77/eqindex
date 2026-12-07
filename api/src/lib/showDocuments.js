// Files attached to a show (migration 147): input checks shared by the
// console and the public download. Routes in routes/showDocuments.js.
const { LiveInputError } = require('./liveScoring');

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_PER_SHOW = 20;
const MAX_TITLE = 120;
// What riders open in the browser; the rest (Word, Excel) downloads.
const INLINE = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
const ALLOWED = [...INLINE,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];

// Title from the console, or the file name without its extension.
function cleanTitle(value, filename) {
  const fallback = String(filename || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  const t = String(value ?? '').trim().replace(/\s+/g, ' ') || fallback.trim();
  if (!t) throw new LiveInputError('Give the file a title');
  if (t.length > MAX_TITLE) throw new LiveInputError(`Title is too long (max ${MAX_TITLE} characters)`);
  return t;
}

// Detected type of an upload (never the client's word), or a refusal.
async function checkFile(file) {
  if (!file?.buffer?.length) throw new LiveInputError('Choose a file to upload');
  if (file.buffer.length > MAX_BYTES) throw new LiveInputError('File is too big, keep it under 5 MB');
  const { fileTypeFromBuffer } = await import('file-type');
  const t = await fileTypeFromBuffer(file.buffer).catch(() => null);
  if (!t || !ALLOWED.includes(t.mime)) throw new LiveInputError('Upload a PDF, image (PNG, JPEG, WebP), Word or Excel file');
  return t.mime;
}

// A file name that is safe in a Content-Disposition header.
const safeName = (name) => String(name || 'file').replace(/[^\w.() -]+/g, '_').slice(0, 100) || 'file';

module.exports = { MAX_BYTES, MAX_PER_SHOW, INLINE, cleanTitle, checkFile, safeName };
