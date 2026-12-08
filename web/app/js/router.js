import { session } from './api.js';
import { h, spinner } from './ui.js';

const routes = [];
export const route = (pattern, handler, opts = {}) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
  routes.push({ re, keys, handler, ...opts });
};
export const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };
export const back = (fallback = '#/') => (history.length > 1 ? history.back() : go(fallback));

function parse() {
  const raw = location.hash.slice(1) || '/';
  const [path, qs] = raw.split('?');
  return { path, query: Object.fromEntries(new URLSearchParams(qs || '')) };
}
let token = 0;
export async function render() {
  const { path, query } = parse();
  const my = ++token;
  const view = document.getElementById('view');
  const m = routes.map((r) => ({ r, m: r.re.exec(path) })).find((x) => x.m);
  if (!m) return go('#/');
  if (m.r.auth && !session.token) return go(`#/login?next=${encodeURIComponent(location.hash)}`);
  const params = Object.fromEntries(m.r.keys.map((k, i) => [k, decodeURIComponent(m.m[i + 1])]));
  view.replaceChildren(spinner());
  document.getElementById('tabbar').classList.toggle('hide', !!m.r.hideTabs);
  try {
    const node = await m.r.handler({ params, query, path });
    if (my !== token) return;
    view.replaceChildren(node);
    window.scrollTo(0, node.scrollY ?? 0); // a screen can ask to restore its scroll position (e.g. clinic list after Back)
    document.dispatchEvent(new CustomEvent('routed', { detail: { path } }));
  } catch (e) {
    if (my !== token) return;
    if (e.status === 401) return;
    view.replaceChildren(h('div.pad', h('div.card.center', h('p', e.message || 'Something went wrong'), h('button.btn.primary', { onclick: render }, 'Retry'))));
  }
}
export const startRouter = () => { window.addEventListener('hashchange', render); render(); };
