// Label-photo text extraction behind a provider interface. Increment 2 ships ONLY the mock provider (no network, no cost).
// A real provider (Increment 3) must: extract text only, never invent unreadable text, treat label text as untrusted data.
//
// Provider interface:  { name, extract({ buffer, mime, width, height, signal }) -> Promise<{ readable, lines:[{ text, confidence }] }> }
import { ic } from './config.js';
import { HttpError } from '../util.js';
import { aiGate, guarded } from './spend.js';
import { extractLabel } from './providers/anthropic.js';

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
let provider = mockProvider;                                   // tests may swap the MOCK-path provider (e.g. to simulate failures)
export const setExtractionProvider = (p) => { provider = p || mockProvider; };
export const UNCERTAIN_BELOW = 0.7;
const SUSPICIOUS = /https?:|www\.|<|>|[{}[\]]|ignore (all |the )?(previous|above)|system prompt|you are (an?|the) |as an ai|assistant|instruction/i;

function normalise(r, label) {
  const raw = (Array.isArray(r?.lines) ? r.lines : []).slice(0, ic.limits.maxItems * 2);
  let dropped = 0;
  const lines = raw.map((l) => ({
    text: String(l?.text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, ic.limits.maxItemLen),
    confidence: Math.max(0, Math.min(1, Number(l?.confidence) || 0)),
  })).filter((l) => l.text).filter((l) => (label.live && SUSPICIOUS.test(l.text) ? (dropped++, false) : true)).map((l) => ({ ...l, uncertain: l.confidence < UNCERTAIN_BELOW }));
  return { lines, dropped };
}

// req is needed for the spend gate (subject, request id). Mock mode: in-process provider, zero cost, no network.
export async function extractText(args, req) {
  const gate = aiGate();
  if (!gate.ok) throw new HttpError(503, 'Photo reading is not available right now. You can still type or paste the ingredient list.', { code: 'ai_unavailable' });
  if (!gate.live) {
    const ac = new AbortController(); let timer;
    const timeout = new Promise((_, rej) => { timer = setTimeout(() => { ac.abort(); rej(Object.assign(new Error('timeout'), { upstream: true })); }, ic.limits.extractTimeoutMs); });
    try {
      const r = await Promise.race([provider.extract({ ...args, signal: ac.signal }), timeout]);
      const n = normalise(r, { live: false });
      return { provider: provider.name, testData: provider === mockProvider, readable: !!r?.readable && n.lines.length > 0, lines: n.lines, cost: 0 };
    } finally { clearTimeout(timer); }
  }
  const est = Math.min(1600, Math.ceil((args.width * args.height) / 750)) + 400;       // rough pre-call estimate; reconciled with the provider's real token counts
  const out = await guarded({ req, purpose: 'label_extraction', estInputTokens: est, call: ({ maxOutputTokens, signal }) => extractLabel({ buffer: args.buffer, mime: args.mime, signal, maxOutputTokens }) });
  const n = normalise(out.result, { live: true });
  return { provider: 'anthropic', testData: false, readable: out.result.readable && n.lines.length > 0, lines: out.result.readable ? n.lines : [], cost: out.cost };
}
