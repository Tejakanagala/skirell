// Optional AI layer (Anthropic Claude vision). Used ONLY when AI_PROVIDER=anthropic, an API key is set and the user
// ticked the consent box for that upload. Any failure falls back to the rule-based estimate.
import { config } from './config.js';
import { cleanRegions } from './report.js';

export const aiEnabled = () => config.ai.provider === 'anthropic' && !!config.ai.apiKey;

const SYSTEM = `You are a cosmetic skin-observation assistant for a skincare app. You look at a customer's face photo and describe visible, cosmetic skin characteristics (hydration, oiliness/shine, texture, redness, spots, dark circles, fine lines).
Rules: never diagnose diseases or name medical conditions as facts; use "may", "appears". If something looks like it needs a professional, say to see a dermatologist. Be kind, specific and concise. Do not identify the person.
Respond with ONE JSON object only, no markdown, no extra text.`;

async function call(content, maxTokens = 1400) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 30000);
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: ctl.signal,
      headers: { 'x-api-key': config.ai.apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: config.ai.model, max_tokens: maxTokens, system: SYSTEM, messages: [{ role: 'user', content }] }),
    });
    if (!r.ok) throw new Error(`AI HTTP ${r.status}`);
    const data = await r.json();
    const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('AI returned no JSON');
    return JSON.parse(m[0]);
  } finally { clearTimeout(t); }
}
const img = (buf) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: buf.toString('base64') } });
const s = (v, n) => String(v ?? '').slice(0, n);
const SEV = ['Mild', 'Moderate', 'Severe'];

export async function aiReport({ buffer, a, concerns, skinLabel }) {
  const ctx = `Estimated skin type: ${skinLabel || 'unknown'}. Rule-based estimate: score ${a.score}/100, hydration ${a.hydration}, oil ${a.oil}, texture ${a.texture}, sensitivity ${a.sensitivity}. Customer-reported concerns: ${(concerns || []).map((c) => `${c.name} (${c.severity})`).join(', ') || 'none'}.`;
  const out = await call([img(buffer), { type: 'text', text: `${ctx}
Analyse the face photo. Return JSON: {"headline": string, "summary": string (2-3 sentences), "problems": [{"name": string, "severity": "Mild"|"Moderate"|"Severe", "note": string}], "strengths": [string], "areas": [{"x": 0-1, "y": 0-1, "r": 0.04-0.15, "label": string, "note": string}], "see_doctor": boolean}.
"areas" are approximate normalized positions (x from left, y from top of the image) of up to 6 visible concerns. Max 6 problems.` }]);
  const areas = cleanRegions((out.areas || []).map((r) => ({ ...r, type: 'Area of attention' })), 6);
  return {
    provider: 'ai',
    headline: s(out.headline, 140) || `Your skin score is ${a.score}/100`,
    summary: s(out.summary, 700),
    problems: (Array.isArray(out.problems) ? out.problems : []).slice(0, 6).map((p) => ({ name: s(p.name, 60), severity: SEV.includes(p.severity) ? p.severity : 'Mild', note: s(p.note, 260) })),
    strengths: (Array.isArray(out.strengths) ? out.strengths : []).slice(0, 5).map((x) => s(x, 80)),
    areas: areas.map((r, i) => ({ ...r, n: i + 1 })),
    seeDoctor: !!out.see_doctor,
  };
}

export async function aiCompare({ bufA, bufB, A, B }) {
  const out = await call([
    { type: 'text', text: 'Photo 1 is the BEFORE photo.' }, img(bufA), { type: 'text', text: 'Photo 2 is the AFTER photo.' }, img(bufB),
    { type: 'text', text: `Scores: before ${A.score}/100, after ${B.score}/100. Compare visible cosmetic changes (redness, texture, spots, hydration/glow, dark circles). Return JSON: {"summary": string (2-4 sentences), "changes": [{"area": string, "direction": "better"|"worse"|"same", "note": string}]} with at most 6 changes. Be honest – lighting differences can affect photos; mention it if relevant.` },
  ], 1000);
  return {
    provider: 'ai',
    summary: s(out.summary, 700),
    changes: (Array.isArray(out.changes) ? out.changes : []).slice(0, 6).map((c) => ({ metric: s(c.area, 60), note: s(c.note, 240), direction: ['better', 'worse', 'same'].includes(c.direction) ? c.direction : 'same' })),
  };
}
