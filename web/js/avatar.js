// Procedural face avatar that matches the user's skin tone and visible concerns.
const HEX = /^#[0-9a-f]{6}$/i;
const safeHex = (v, d) => (HEX.test(v) ? v : d);
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v + amt)));
  return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => f(v).toString(16).padStart(2, '0')).join('');
}
export const HAIR_STYLES = ['Long', 'Bob', 'Bun', 'Short'];
export const HAIR_COLORS = ['#2b1d17', '#4a3226', '#7a4b2a', '#b7843f', '#1d1d24'];

export function avatarSVG(av = {}) {
  const tone = safeHex(av.tone, '#d9a98f'), hairC = safeHex(av.hairColor, '#3b2a24');
  const hair = Number.isInteger(av.hair) ? av.hair % 4 : 0;
  const m = new Set(av.markers || []);
  const dk = shade(tone, -28), lt = shade(tone, 20);
  const back = { 0: `<path d="M22 70c-6 40 4 62 14 66h56c10-4 20-26 14-66-4-34-22-48-42-48S26 36 22 70z" fill="${hairC}"/>`, 1: `<path d="M24 62c-2 26 2 40 8 46h64c6-6 10-20 8-46-4-28-22-40-40-40S28 34 24 62z" fill="${hairC}"/>`, 2: `<circle cx="64" cy="20" r="15" fill="${hairC}"/><path d="M28 64c0-26 16-42 36-42s36 16 36 42z" fill="${hairC}"/>`, 3: '' }[hair];
  const front = `<path d="M30 62c2-22 16-34 34-34s32 12 34 34c-10-10-22-14-34-14s-24 4-34 14z" fill="${hairC}"/>`;
  let marks = '';
  if (m.has('Acne')) marks += [[44, 76], [50, 84], [80, 78], [84, 86], [70, 92]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.4" fill="#c4554f" opacity=".85"/>`).join('');
  if (m.has('Redness') || m.has('Barrier damage')) marks += '<circle cx="42" cy="84" r="9" fill="#e76f7a" opacity=".28"/><circle cx="86" cy="84" r="9" fill="#e76f7a" opacity=".28"/>';
  if (m.has('Dark spots') || m.has('Pigmentation')) marks += [[48, 72], [78, 70], [58, 92], [88, 80]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2" fill="${dk}" opacity=".8"/>`).join('');
  if (m.has('Dark circles')) marks += `<ellipse cx="50" cy="73" rx="8" ry="3" fill="#7a5a86" opacity=".28"/><ellipse cx="78" cy="73" rx="8" ry="3" fill="#7a5a86" opacity=".28"/>`;
  if (m.has('Fine lines')) marks += `<path d="M44 66q6-2 12 0M72 66q6-2 12 0" stroke="${dk}" stroke-width="1.2" fill="none"/>`;
  if (m.has('Dryness') || m.has('Uneven texture') || m.has('Open pores')) marks += [[46, 90], [54, 96], [74, 96], [82, 90], [64, 80]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1" fill="${dk}" opacity=".6"/>`).join('');
  return `<svg viewBox="0 0 128 140" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Your avatar">
  <defs><radialGradient id="fg" cx="50%" cy="40%" r="70%"><stop offset="0" stop-color="${lt}"/><stop offset="1" stop-color="${tone}"/></radialGradient><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f1e6f6"/><stop offset="1" stop-color="#f8e7e3"/></linearGradient></defs>
  <rect width="128" height="140" fill="url(#bg)"/>${back}
  <path d="M40 120c4-14 14-18 24-18s20 4 24 18v20H40z" fill="#b8a6d6"/>
  <rect x="56" y="96" width="16" height="16" rx="6" fill="${dk}"/>
  <ellipse cx="64" cy="76" rx="30" ry="34" fill="url(#fg)"/>
  ${front}${marks}
  <ellipse cx="52" cy="74" rx="3.2" ry="3.6" fill="#2b2230"/><ellipse cx="76" cy="74" rx="3.2" ry="3.6" fill="#2b2230"/>
  <path d="M45 66q7-4 14 0M69 66q7-4 14 0" stroke="${hairC}" stroke-width="2.4" fill="none" stroke-linecap="round"/>
  <path d="M64 78q-3 8 1 10" stroke="${dk}" stroke-width="1.6" fill="none" stroke-linecap="round"/>
  <path d="M55 96q9 6 18 0" stroke="#b9525f" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`;
}
export function avatarEl(av, size) {
  const s = document.createElement('span');
  s.style.display = 'block'; s.style.width = '100%'; s.style.height = '100%';
  if (size) { s.style.width = size + 'px'; s.style.height = size + 'px'; }
  s.innerHTML = avatarSVG(av); // every interpolated value is validated above
  return s;
}
