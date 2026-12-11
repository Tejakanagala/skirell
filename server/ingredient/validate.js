// Minimal strict request validation (no dependency). Unknown keys are DROPPED (mass-assignment protection).
import { HttpError } from '../util.js';
const fail = (path, message) => { throw new HttpError(422, 'Invalid request', { code: 'validation_failed', fields: [{ path: path || '(body)', message }] }); };

export const s = {
  str: (o = {}) => ({ t: 'str', min: 0, max: 200, trim: true, ...o }),
  int: (o = {}) => ({ t: 'int', min: -1e9, max: 1e9, ...o }),
  bool: (o = {}) => ({ t: 'bool', ...o }),
  enum: (values, o = {}) => ({ t: 'enum', values, ...o }),
  arr: (item, o = {}) => ({ t: 'arr', item, max: 100, ...o }),
  obj: (shape, o = {}) => ({ t: 'obj', shape, ...o }),
};

export function parse(sc, v, path = '') {
  if (v === undefined || v === null) { if (sc.optional) return sc.default; fail(path, 'is required'); }
  switch (sc.t) {
    case 'str': {
      if (typeof v !== 'string') fail(path, 'must be text');
      const x = sc.trim ? v.trim() : v;
      if (x.length < sc.min) fail(path, `must be at least ${sc.min} characters`);
      if (x.length > sc.max) throw new HttpError(413, 'Input too large', { code: 'input_too_large', fields: [{ path, message: `max ${sc.max} characters` }] });
      if (sc.pattern && !sc.pattern.test(x)) fail(path, 'has an invalid format');
      return x;
    }
    case 'int': { const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v; if (!Number.isInteger(n) || n < sc.min || n > sc.max) fail(path, `must be a whole number between ${sc.min} and ${sc.max}`); return n; }
    case 'bool': if (typeof v === 'boolean') return v; if (v === 'true' || v === '1') return true; if (v === 'false' || v === '0') return false; return fail(path, 'must be true or false');
    case 'enum': if (!sc.values.includes(v)) fail(path, `must be one of ${sc.values.join(', ')}`); return v;
    case 'arr': {
      if (!Array.isArray(v)) fail(path, 'must be a list');
      if (v.length > sc.max) throw new HttpError(413, 'Input too large', { code: 'input_too_large', fields: [{ path, message: `max ${sc.max} items` }] });
      return v.map((x, i) => parse(sc.item, x, `${path}[${i}]`));
    }
    case 'obj': {
      if (typeof v !== 'object' || Array.isArray(v)) fail(path, 'must be an object');
      const out = {};
      for (const [k, child] of Object.entries(sc.shape)) { const r = parse(child, v[k], path ? `${path}.${k}` : k); if (r !== undefined) out[k] = r; }
      return out;
    }
    default: return fail(path, 'unsupported schema');
  }
}
