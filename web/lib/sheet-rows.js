// Reads the rows of an uploaded .xlsx or .csv into objects keyed by the
// header row, in the browser, with no library: an .xlsx is a zip of XML
// files, unzipped here with the built-in DecompressionStream. Used by the
// breeder sheet import (Admin > Missing breeders).
// headerHint picks the sheet whose first row contains that header.

const decoder = new TextDecoder();
const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return XML_ENTITIES[e] ?? m;
});

// Zip central directory → { name: Uint8Array of the (still compressed) entry + method }.
function zipEntries(buf) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('This file is not a valid .xlsx.');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = {};
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = decoder.decode(buf.subarray(p + 46, p + 46 + nameLen));
    const dataStart = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    out[name] = { method, data: buf.subarray(dataStart, dataStart + size) };
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

async function inflate({ method, data }) {
  if (method === 0) return decoder.decode(data);
  if (method !== 8) throw new Error('This .xlsx uses a compression the importer does not support. Save it as CSV instead.');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return decoder.decode(new Uint8Array(await new Response(stream).arrayBuffer()));
}

const colIndex = (ref) => [...ref.replace(/\d+/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
const textOf = (xml) => unescapeXml([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));

// Sheet XML (+ shared strings) → array of rows, each an array of cell strings.
export function sheetGrid(sheetXml, shared = []) {
  const rows = [];
  for (const row of sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = [];
    for (const c of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1], inner = c[2] || '';
      const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
      const type = /\bt="(\w+)"/.exec(attrs)?.[1];
      const raw = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      const value = type === 's' ? shared[Number(raw)] ?? ''
        : type === 'inlineStr' ? textOf(inner)
        : raw !== undefined ? unescapeXml(raw) : '';
      cells[ref ? colIndex(ref) : cells.length] = value;
    }
    rows.push(Array.from(cells, (x) => x ?? ''));
  }
  return rows;
}

export function sharedStrings(xml) {
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
}

export function csvGrid(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',' || ch === ';') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// Grid → objects keyed by the trimmed header row; empty rows dropped.
export function gridObjects(grid) {
  const [head = [], ...rest] = grid;
  const keys = head.map((h) => String(h).trim());
  return rest.filter((r) => r.some((c) => String(c).trim()))
    .map((r) => Object.fromEntries(keys.map((k, i) => [k, String(r[i] ?? '').trim()])));
}

export async function readSheetFile(file, headerHint) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const isZip = buf[0] === 0x50 && buf[1] === 0x4b;
  if (!isZip) return gridObjects(csvGrid(decoder.decode(buf)));
  const entries = zipEntries(buf);
  const shared = entries['xl/sharedStrings.xml'] ? sharedStrings(await inflate(entries['xl/sharedStrings.xml'])) : [];
  const sheets = Object.keys(entries).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort();
  for (const name of sheets) {
    const grid = sheetGrid(await inflate(entries[name]), shared);
    if (!headerHint || (grid[0] || []).some((h) => String(h).trim() === headerHint)) return gridObjects(grid);
  }
  throw new Error(`No sheet in this file has a "${headerHint}" column.`);
}
