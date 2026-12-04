const KEY = 'skirell.cart';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const write = (c) => { localStorage.setItem(KEY, JSON.stringify(c)); document.dispatchEvent(new CustomEvent('cartchange')); };
export const cart = {
  items: read,
  count: () => read().reduce((s, i) => s + i.qty, 0),
  add(id, qty = 1) { const c = read(); const i = c.find((x) => x.id === id); if (i) i.qty = Math.min(10, i.qty + qty); else c.push({ id, qty }); write(c); },
  set(id, qty) { write(read().map((x) => (x.id === id ? { ...x, qty: Math.max(1, Math.min(10, qty)) } : x))); },
  remove(id) { write(read().filter((x) => x.id !== id)); },
  clear() { write([]); },
};
