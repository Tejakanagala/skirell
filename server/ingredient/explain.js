// Plain-language explanation of findings. HARD RULES:
//  • Facts come ONLY from the deterministic engine, and only those backed by approved evidence (or reviewed function data). Nothing else is ever sent to an AI.
//  • Personal data (typed allergies, profile, minor flag) is never part of a fact → never sent to a provider.
//  • An AI rewording is accepted per item only if it passes validation against its source fact; otherwise the engine's own sentence is shown verbatim.
//  • No facts → no provider call → zero cost.
import crypto from 'node:crypto';
import { q } from '../db.js';
import { ic } from './config.js';
import { aiGate, guarded } from './spend.js';
import { rephrase } from './providers/anthropic.js';
import { normalizeName } from './normalize.js';
import { log } from './logger.js';

export const PROMPT_VERSION = 'v1';
const FUNCTION_TYPES = /_present$|^moisturizing_ingredients$/;

// Only grounded, public findings. evidenceIds ⇒ approved rule+evidence; function facts need reviewed (approved) ingredient data.
export function factsFrom(result) {
  return (result.findings || [])
    .filter((f) => (f.evidenceIds?.length > 0) || (FUNCTION_TYPES.test(f.type) && f.basis === 'reviewed'))
    .filter((f) => !/allergy|minor/.test(f.type))
    .slice(0, 12).map((f, i) => ({ id: `f${i + 1}`, text: String(f.message).slice(0, 400), type: f.type, evidenceIds: f.evidenceIds || [] }));
}

const BANNED = /\b(safe|safer|safely|harmless|toxic|non-?toxic|dangerous|harmful|poison\w*|carcinogen\w*|cancer\w*|cures?|cured|treat(s|ed|ment)?|diagnos\w*|guarantee\w*|risk[- ]free|clean|natural|chemical-free)\b/gi;
let nameSet = null, nameVer = '';
function ingredientNames() {                                        // refreshed when reference data changes
  const v = JSON.stringify(q.get('SELECT COUNT(*) n, COALESCE(MAX(updated_at),0) m FROM ic_ingredients'));
  if (!nameSet || v !== nameVer) {
    nameVer = v;
    nameSet = new Set([...q.all('SELECT normalized_name n FROM ic_ingredients'), ...q.all('SELECT normalized_alias n FROM ic_ingredient_aliases')].map((r) => r.n).filter((n) => n && n.length >= 4));
  }
  return nameSet;
}
const ADVICE = /\b(buy|purchase|pay|order|subscribe|consult|visit|click|call|apply|avoid|stop|should|must|always|never|immediately|ignore|instruction\w*|prescri\w*|recommend\w*|dose|dosage)\b/gi;
const PLAIN = new Set(['which', 'these', 'those', 'their', 'there', 'other', 'about', 'while', 'using', 'could', 'might', 'where', 'often', 'known', 'found', 'listed', 'list', 'including', 'includes', 'because', 'between', 'within']);
const stems = (t) => new Set(normalizeName(t).split(/[^a-z]+/).filter((w) => w.length >= 5 && !PLAIN.has(w)).map((w) => w.slice(0, 5)));
const words = (t) => normalizeName(t).split(/[^a-z0-9]+/).filter(Boolean);
const hasPhrase = (hay, n) => ` ${hay.join(' ')} `.includes(` ${n} `);

// → null when acceptable, else a reason string (never shown to users; used in tests/logs)
export function rejectReason(out, fact) {
  const t = typeof out === 'string' ? out.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() : '';
  if (!t) return 'empty';
  if (t.length > Math.min(320, fact.text.length * 2.5 + 60)) return 'too_long';
  if (/[<>{}[\]]|https?:|www\./i.test(t)) return 'markup_or_link';
  if ((t.match(ADVICE) || []).some((a) => !new RegExp(`\\b${a}\\b`, 'i').test(fact.text))) return 'new_advice';
  const so = stems(t), sf = stems(fact.text), novel = [...so].filter((x) => !sf.has(x));
  if (novel.length > 1 && novel.length / so.size > 0.34) return 'off_topic';
  const nums = t.match(/\d+(?:[.,]\d+)?/g) || [];
  if (nums.some((n) => !fact.text.includes(n))) return 'new_number';
  const banned = t.match(BANNED) || [];
  if (banned.some((b) => !new RegExp(`\\b${b}\\b`, 'i').test(fact.text))) return 'banned_claim_word';
  const wo = words(t), wf = words(fact.text);
  for (const n of ingredientNames()) if (hasPhrase(wo, n) && !hasPhrase(wf, n)) return 'new_ingredient_name';
  return null;
}

// facts: [{id,text,...}] → [{id, text, reworded, original}]
export async function explainFacts(facts, req) {
  const verbatim = (f) => ({ id: f.id, text: f.text, original: f.text, reworded: false });
  if (!facts.length) return { items: [], provider: 'none', cost: 0, rejected: 0 };
  const g = aiGate();
  if (!g.ok || !g.live) return { items: facts.map(verbatim), provider: g.ok ? 'mock' : 'none', cost: 0, rejected: 0 };    // mock/refused: engine's own sentences, no AI
  const key = `exp|${crypto.createHash('sha256').update(JSON.stringify(facts.map((f) => f.text))).digest('hex').slice(0, 32)}|${ic.ai.model}|${PROMPT_VERSION}`;
  const hit = q.get('SELECT result FROM ic_analysis_cache WHERE cache_key=?', key);
  if (hit) { q.run('UPDATE ic_analysis_cache SET hits=hits+1 WHERE cache_key=?', key); return { ...JSON.parse(hit.result), cost: 0, cached: true }; }
  const est = Math.ceil(facts.reduce((a, f) => a + f.text.length, 0) / 3) + 350;
  let out;
  try { out = await guarded({ req, purpose: 'explanation', estInputTokens: est, call: ({ maxOutputTokens, signal }) => rephrase({ facts, signal, maxOutputTokens }) }); }
  catch (e) { if (e.upstream) return { items: facts.map(verbatim), provider: 'fallback', cost: 0, rejected: 0 }; throw e; }   // provider trouble ⇒ show the verified sentences unchanged
  const byId = new Map(out.result.map((i) => [i.id, i.text])); let rejected = 0;
  const items = facts.map((f) => {
    const r = byId.has(f.id) ? rejectReason(byId.get(f.id), f) : 'missing';
    if (r) { rejected++; log('info', 'explanation_rejected', { requestId: req.id, reason: r }); return verbatim(f); }
    return { id: f.id, text: String(byId.get(f.id)).replace(/\s+/g, ' ').trim(), original: f.text, reworded: true };
  });
  const res = { items, provider: 'anthropic', rejected };
  q.run('INSERT OR REPLACE INTO ic_analysis_cache(cache_key,result,created_at) VALUES(?,?,?)', key, JSON.stringify(res), Date.now());
  return { ...res, cost: out.cost };
}
