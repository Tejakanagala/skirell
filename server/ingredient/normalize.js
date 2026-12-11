// Ingredient-list parsing and name normalisation. Pure functions, no DB access.
// Never invents text: it only splits, trims and canonicalises what the user/label provided.
import { ic } from './config.js';

export const normalizeName = (s) => String(s ?? '')
  .normalize('NFKD').replace(/\p{M}/gu, '')               // strip diacritics
  .toLowerCase()
  .replace(/[*†‡•·]+/g, ' ')                                // footnote / bullet marks
  .replace(/&/g, ' and ')
  .replace(/[^a-z0-9()+.\-/ ]/g, ' ')
  .replace(/\s*([()/])\s*/g, '$1')
  .replace(/\s+/g, ' ')
  .replace(/^[.\-\s]+|[.\-\s]+$/g, '')
  .trim();

const HEAD = /^\s*(?:ingredients?|ingr[eé]dients?|inci|composition|contains?)\s*[:\-–]\s*/i;
const OPTIONAL_MARK = /(?:\+\/-|may contain|peut contenir|\[\s*may contain)/i;

// Split on commas / semicolons / bullets / newlines that are NOT inside brackets.
function splitTop(text) {
  const out = []; let depth = 0, cur = '';
  for (const ch of text) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (depth === 0 && /[,;\n\r•·|]/.test(ch)) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

export function parseIngredientText(raw) {
  const warnings = [];
  let text = String(raw ?? '').replace(/\u00a0/g, ' ');
  if (text.length > ic.limits.maxTextChars) { text = text.slice(0, ic.limits.maxTextChars); warnings.push('too_long_truncated'); }
  text = text.replace(HEAD, '');
  // an "ingredients:" label on later lines (multi-language labels) is just another list start → treat as separator
  text = text.replace(/\n\s*(?:ingredients?|ingr[eé]dients?)\s*[:\-–]\s*/gi, ',');
  const items = [];
  let optional = false, pos = 0;
  const queue = splitTop(text);
  while (queue.length) {
    let piece = queue.shift().replace(/^\s*\d{1,3}[.)]\s+/, '').replace(/\s+/g, ' ').trim();           // "1. Aqua" → "Aqua"
    if (!piece) continue;
    const mark = piece.match(OPTIONAL_MARK);
    if (mark) {                                                                              // "…Niacinamide. May contain: Titanium Dioxide"
      const before = piece.slice(0, mark.index).trim();
      const after = piece.slice(mark.index + mark[0].length).replace(/^[\s:\-–]+/, '').trim();
      if (before) queue.unshift('\u0000OPT', after);   // flag first, then the part after the marker
      else { optional = true; if (after) queue.unshift(after); continue; }
      piece = before;
    }
    if (piece === '\u0000OPT') { optional = true; continue; }
    piece = piece.replace(/[.]+$/, '').trim();
    if (!piece) continue;
    if (piece.length > ic.limits.maxItemLen) { piece = piece.slice(0, ic.limits.maxItemLen); warnings.push('item_truncated'); }
    if (items.length >= ic.limits.maxItems) { warnings.push('too_many_items'); break; }
    // candidates: "Aqua (Water)", "Aqua/Water/Eau", "Fragrance (Limonene, Linalool)"
    const main = piece.replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[()\[\]]/g, ' ').replace(/\s+/g, ' ').trim();   // balanced groups removed, stray brackets dropped
    const inner = [...piece.matchAll(/[(\[]([^)\]]+)[)\]]/g)].map((m) => m[1]);
    const cand = new Set();
    for (const part of main.split('/')) { const n = normalizeName(part); if (n) cand.add(n); }
    const subs = [];
    for (const group of inner) for (const sub of group.split(/[,/;]/)) { const n = normalizeName(sub); if (n) { cand.add(n); subs.push(n); } }
    const primary = normalizeName(main.split('/')[0]) || [...cand][0];
    if (!primary) continue;
    items.push({ position: ++pos, original: piece, primary, candidates: [...cand], subIngredients: subs, optional });
  }
  return { items, warnings };
}

// Levenshtein with early exit (used only to SUGGEST corrections the user must confirm)
export function editDistance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let rowMin = i;
    for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); rowMin = Math.min(rowMin, cur[j]); }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}
