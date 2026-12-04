document.getElementById('yr').textContent = new Date().getFullYear();
const inr = (p) => '₹' + (p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const el = (t, props = {}, ...kids) => { const e = document.createElement(t); Object.assign(e, props); kids.flat().forEach((k) => e.append(k)); return e; };

fetch('/api/public/pricing').then((r) => r.json()).then((p) => {
  const rp = document.getElementById('recheck-price');
  rp.textContent = inr(p.analysisPrice);
  rp.append(el('small', { textContent: ' / check' }));
  const grid = document.getElementById('plans-grid');
  grid.replaceChildren(...p.packages.map((pk) => el('div', { className: 'card plan' + (pk.popular ? ' pop' : '') },
    el('h3', { textContent: `${pk.name} · ${pk.weeks} weeks` }), el('div', { className: 'price', textContent: inr(pk.price) }), el('p', { textContent: pk.tagline }),
    el('ul', {}, ...pk.features.map((f) => el('li', { textContent: f }))))));
}).catch(() => { document.getElementById('plans-grid').replaceChildren(el('div', { className: 'card' }, el('p', { textContent: 'See plans and prices inside the app.' }))); });

const form = document.getElementById('enq'), msg = document.getElementById('enq-msg');
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  msg.className = 'msg'; msg.textContent = '';
  const body = Object.fromEntries(new FormData(form));
  const btn = form.querySelector('button'); btn.disabled = true;
  try {
    const r = await fetch('/api/public/partner-enquiry', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'Could not send. Please try again.');
    form.reset(); msg.className = 'msg ok'; msg.textContent = 'Thank you! Our team will contact you soon.';
  } catch (err) { msg.className = 'msg bad'; msg.textContent = err.message; } finally { btn.disabled = false; }
});
