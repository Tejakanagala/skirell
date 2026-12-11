// Upload inspection WITHOUT decoding pixels: magic bytes, header-declared dimensions (decompression-bomb guard),
// structural sanity (truncation / trailing data / embedded script markers). The image is never written to disk or forwarded.
import { ic } from './config.js';
import { HttpError } from '../util.js';

export const ALLOWED = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const bad = (code, message, status = 422) => new HttpError(status, message, { code });

export function sniff(b) {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function jpegDims(b) {
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    while (b[i + 1] === 0xff) i++;
    const m = b[i + 1];
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    if (m === 0xd9 || m === 0xda) return null;                       // end/scan before any frame header
    const len = b.readUInt16BE(i + 2);
    if (len < 2) return null;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (i + 9 > b.length) return null;
      return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}
function pngDims(b) {
  if (b.length < 33 || b.readUInt32BE(8) !== 13 || b.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
function webpDims(b) {
  if (b.length < 30) return null;
  const t = b.toString('latin1', 12, 16);
  if (t === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  if (t === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  if (t === 'VP8L' && b[20] === 0x2f) { const v = b.readUInt32LE(21); return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff) }; }
  return null;
}

// Throws HttpError (422/415) for anything that is not a plain, sanely-sized JPEG/PNG/WebP. Returns { type, mime, width, height }.
export function inspectImage(buf, declaredMime) {
  if (!Buffer.isBuffer(buf) || buf.length < 24) throw bad('invalid_image', 'That file is not a readable photo.');
  const type = sniff(buf);
  if (!type) throw bad('unsupported_type', 'Please upload a JPEG, PNG or WebP photo.', 415);
  if (declaredMime !== ALLOWED[type]) throw bad('type_mismatch', 'The file type does not match its contents. Please upload a normal JPEG, PNG or WebP photo.');
  const d = type === 'jpeg' ? jpegDims(buf) : type === 'png' ? pngDims(buf) : webpDims(buf);
  if (!d || !d.w || !d.h) throw bad('invalid_image', 'That photo looks damaged. Please take or choose another one.');
  const L = ic.limits;
  if (d.w > L.maxImageSide || d.h > L.maxImageSide || d.w * d.h > L.maxImagePixels) throw bad('image_dimensions_too_large', 'That photo is too large in pixels. Please use a smaller photo.', 413);
  if (d.w < L.minImageSide || d.h < L.minImageSide) throw bad('image_too_small', 'That photo is too small to read.');
  // structure: no data appended after the image (classic polyglot trick) and no script/markup markers
  if (type === 'png') { const e = buf.lastIndexOf('IEND'); if (e < 0 || buf.length - (e + 8) !== 0) throw bad('invalid_image', 'That photo looks damaged or modified. Please choose another one.'); }
  if (type === 'jpeg') { let end = buf.length; while (end > 0 && buf[end - 1] === 0) end--; if (!(buf[end - 2] === 0xff && buf[end - 1] === 0xd9)) throw bad('invalid_image', 'That photo looks damaged or modified. Please choose another one.'); }
  if (type === 'webp' && buf.readUInt32LE(4) + 8 !== buf.length) throw bad('invalid_image', 'That photo looks damaged or modified. Please choose another one.');
  if (/<script|<\?php|<html|<svg|<iframe|javascript:/i.test(buf.toString('latin1'))) throw bad('suspicious_file', 'That file can’t be used. Please upload a plain photo.');
  return { type, mime: ALLOWED[type], width: d.w, height: d.h };
}
