// Label-photo text extraction behind a provider interface. Increment 2 ships ONLY the mock provider (no network, no cost).
// A real provider (Increment 3) must: extract text only, never invent unreadable text, treat label text as untrusted data.
//
// Provider interface:  { name, extract({ buffer, mime, width, height, signal }) -> Promise<{ readable, lines:[{ text, confidence }] }> }
import { ic } from './config.js';

const MOCK_LINES = [   // TEST DATA – fixed sample so UI/flows can be exercised. Not read from the uploaded image.
  { text: 'Aqua', confidence: 0.97 }, { text: 'Glycerin', confidence: 0.95 }, { text: 'Niacinamide', confidence: 0.93 },
  { text: 'Sodium Hyalur0nate', confidence: 0.41 }, { text: 'Phenoxyethanol', confidence: 0.9 }, { text: 'Parfum', confidence: 0.88 },
];
export const mockProvider = {
  name: 'mock',
  async extract({ width, height }) {
    if (width * height < 100 * 100) return { readable: false, lines: [] };      // deterministic "unreadable" case for tests
    return { readable: true, lines: MOCK_LINES.map((l) => ({ ...l })) };
  },
};
let provider = mockProvider;
export const setExtractionProvider = (p) => { provider = p || mockProvider; };
export const UNCERTAIN_BELOW = 0.7;

export async function extractText(args) {
  if (ic.aiMode !== 'mock' && provider === mockProvider) throw new Error('no extraction provider configured for this AI mode');   // never silently "pretend"
  const ac = new AbortController();
  let timer;
  const timeout = new Promise((_, rej) => { timer = setTimeout(() => { ac.abort(); rej(Object.assign(new Error('timeout'), { upstream: true })); }, ic.limits.extractTimeoutMs); });
  try {
    const r = await Promise.race([provider.extract({ ...args, signal: ac.signal }), timeout]);
    const lines = (Array.isArray(r?.lines) ? r.lines : []).slice(0, ic.limits.maxItems * 2).map((l) => ({
      text: String(l?.text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, ic.limits.maxItemLen),
      confidence: Math.max(0, Math.min(1, Number(l?.confidence) || 0)),
    })).filter((l) => l.text).map((l) => ({ ...l, uncertain: l.confidence < UNCERTAIN_BELOW }));
    return { provider: provider.name, testData: provider === mockProvider, readable: !!r?.readable && lines.length > 0, lines };
  } finally { clearTimeout(timer); }
}
