// Illustrated "journey to the clinic" scenes (inline SVG, transform/opacity animations only → cheap on mobile).
// Modes:  walk    – avatar leaves home, follows the dotted path, arrives at the clinic (≈4 s)
//         static  – avatar already at the clinic (reduced motion / results header)
//         arrive  – short arrival at the clinic door (booking confirmation)
const HEX = /^#[0-9a-f]{6}$/i;
const hex = (v, d) => (HEX.test(v) ? v : d);
export const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

const PATH_WALK = 'M46 160 C 96 144, 126 180, 176 164 S 248 158, 284 166';
const PATH_ARRIVE = 'M190 168 C 226 160, 256 160, 284 166';
const END = [284, 166];

function walker({ tone, hair, hairColor }) {
  const long = hair === 0 || hair === 1;
  return `<g class="walker-in" transform="scale(1.1)">
    <ellipse cx="0" cy="1" rx="10" ry="2.6" fill="#2f2536" opacity=".12"/>
    <g class="bob">
      <rect class="leg a" x="-4.6" y="-14" width="4" height="14.5" rx="2" fill="#7a6791"/>
      <rect class="leg b" x="0.6" y="-14" width="4" height="14.5" rx="2" fill="#7a6791"/>
      ${long ? `<path d="M-10 -38 q-3 18 1 24 h18 q4 -6 1 -24z" fill="${hairColor}"/>` : ''}
      <path d="M-8.5 -15 q-.5 -14 8.5 -14 q9 0 8.5 14z" fill="#b8a6d6"/>
      <rect class="arm a" x="-11" y="-27" width="3.6" height="12" rx="1.8" fill="${tone}"/>
      <rect class="arm b" x="7.4" y="-27" width="3.6" height="12" rx="1.8" fill="${tone}"/>
      <circle cx="0" cy="-36" r="9.4" fill="${tone}"/>
      <path d="M-9.6 -37 a9.6 9.6 0 0 1 19.2 0 q-4 -6 -9.6 -5.4 q-5.6 -.6 -9.6 5.4z" fill="${hairColor}"/>
      ${hair === 2 ? `<circle cx="0" cy="-47" r="4.4" fill="${hairColor}"/>` : ''}
      <circle cx="-3.4" cy="-35.6" r="1.2" fill="#2b2230"/><circle cx="3.4" cy="-35.6" r="1.2" fill="#2b2230"/>
      <circle cx="-6" cy="-32.6" r="1.8" fill="#e76f7a" opacity=".35"/><circle cx="6" cy="-32.6" r="1.8" fill="#e76f7a" opacity=".35"/>
      <path d="M-2.6 -31.8 q2.6 2.4 5.2 0" stroke="#b9525f" stroke-width="1.2" fill="none" stroke-linecap="round"/>
    </g></g>`;
}

const art = () => `
  <defs><linearGradient id="sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbeee6"/><stop offset="1" stop-color="#efe6f6"/></linearGradient></defs>
  <rect width="360" height="190" fill="url(#sk)"/>
  <circle cx="318" cy="32" r="16" fill="#fbd9c4" opacity=".85"/>
  <g fill="#fff" opacity=".85"><ellipse cx="70" cy="34" rx="22" ry="7"/><ellipse cx="86" cy="29" rx="14" ry="7"/><ellipse cx="200" cy="48" rx="20" ry="6"/><ellipse cx="214" cy="43" rx="12" ry="6"/></g>
  <path d="M0 132 q60 -26 120 -6 t120 -4 t120 -10 V190 H0z" fill="#eadcf0"/>
  <path d="M0 150 q90 -16 180 -2 t180 -6 V190 H0z" fill="#dfeadf"/>
  <path d="M0 166 q90 -10 180 0 t180 -4 V190 H0z" fill="#e7f0e4"/>
  <g><!-- home -->
    <rect x="15" y="120" width="54" height="36" rx="3" fill="#fffaf7" stroke="#e4d9e2"/><path d="M9 122 L42 94 L75 122z" fill="#c9b5de"/><rect x="56" y="98" width="7" height="14" fill="#b9a3d3"/>
    <rect x="36" y="134" width="13" height="22" rx="2" fill="#9a87bc"/><rect x="21" y="129" width="11" height="11" rx="2" fill="#f6e3dc"/><rect x="54" y="129" width="10" height="11" rx="2" fill="#f6e3dc"/></g>
  <g><!-- neighbourhood -->
    <rect x="104" y="130" width="34" height="26" rx="2" fill="#fffaf7" stroke="#e4d9e2"/><path d="M100 132 L121 114 L142 132z" fill="#f3c4cf"/><rect x="116" y="141" width="10" height="15" rx="2" fill="#d9a7b4"/>
    <rect x="186" y="126" width="38" height="30" rx="2" fill="#fffaf7" stroke="#e4d9e2"/><path d="M181 128 L205 108 L229 128z" fill="#f3d6c8"/><rect x="199" y="140" width="11" height="16" rx="2" fill="#d9b8a4"/>
    <rect x="89" y="142" width="3" height="14" fill="#a99a8d"/><circle cx="90.5" cy="138" r="11" fill="#bcd9c3"/>
    <rect x="158" y="140" width="3" height="16" fill="#a99a8d"/><circle cx="159.5" cy="135" r="12" fill="#c9e1cc"/>
    <rect x="222" y="138" width="3" height="18" fill="#a99a8d"/><circle cx="223.5" cy="132" r="12" fill="#bcd9c3"/>
    <rect x="140" y="132" width="2.5" height="24" fill="#8d79b2"/><circle cx="141.2" cy="130" r="4" fill="#fbe7b8"/></g>
  <g><!-- clinic -->
    <rect x="268" y="84" width="78" height="72" rx="4" fill="#fff" stroke="#e4d9e2"/><rect x="268" y="84" width="78" height="9" rx="4" fill="#cdb9e3"/>
    <circle cx="307" cy="73" r="11" fill="#fff" stroke="#9a87bc" stroke-width="2"/><path d="M307 67v12M301 73h12" stroke="#8d79b2" stroke-width="3" stroke-linecap="round"/>
    <rect x="276" y="97" width="62" height="14" rx="3" fill="#9a87bc"/><text x="307" y="107.2" font-size="8" text-anchor="middle" fill="#fff" font-weight="600" letter-spacing=".6">SKIN CLINIC</text>
    <rect x="304" y="116" width="26" height="12" rx="2" fill="#efe3f7"/><rect x="334" y="116" width="8" height="12" rx="2" fill="#efe3f7"/><rect x="272" y="116" width="26" height="12" rx="2" fill="#efe3f7"/>
    <rect x="298" y="130" width="20" height="26" rx="2" fill="#b9a3d3"/><path d="M308 130v26" stroke="#fff" stroke-width="1.5"/>
    <path d="M294 130h28l-3 -5h-22z" fill="#f3c4cf"/></g>
  <path d="${PATH_WALK}" fill="none" stroke="#9a87bc" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="0.1 8.5"/>`;

const pinSvg = (shown) => `<g class="pin${shown ? ' on' : ''}" transform="translate(250 162)"><g class="pin-shape">
  <ellipse class="ripple" cx="0" cy="0" rx="10" ry="3" fill="#8d79b2" opacity=".28"/>
  <path d="M0 0 C -9 -11 -13 -17 -13 -24 a13 13 0 1 1 26 0 c0 7 -4 13 -13 24z" fill="#8d79b2"/><circle cx="0" cy="-24" r="5" fill="#fff"/></g></g>`;

const sparkles = (shown) => `<g class="sparkles${shown ? ' on' : ''}" fill="#f2b84b">
  <path d="M334 70 l2 6 6 2 -6 2 -2 6 -2 -6 -6 -2 6 -2z"/><path d="M262 88 l1.5 4.5 4.5 1.5 -4.5 1.5 -1.5 4.5 -1.5 -4.5 -4.5 -1.5 4.5 -1.5z" fill="#e5586d"/><path d="M344 112 l1.2 3.6 3.6 1.2 -3.6 1.2 -1.2 3.6 -1.2 -3.6 -3.6 -1.2 3.6 -1.2z" fill="#9a87bc"/></g>`;

export function journeyScene({ mode = 'walk', avatar = null, compact = false, label } = {}) {
  const reduced = prefersReducedMotion();
  const animated = !reduced && mode !== 'static';
  const a = { tone: hex(avatar?.tone, '#d9a98f'), hair: Number.isInteger(avatar?.hair) ? avatar.hair % 4 : 0, hairColor: hex(avatar?.hairColor, '#3b2a24') };
  const path = mode === 'arrive' ? PATH_ARRIVE : PATH_WALK;
  const dur = mode === 'arrive' ? '1.8s' : '4.2s';
  const person = walker(a);
  const mover = animated
    ? `<g class="walker"><animateMotion dur="${dur}" begin="${mode === 'arrive' ? '0.1s' : '0.35s'}" fill="freeze" path="${path}" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.4 0 0.25 1"/>${person}</g>`
    : `<g class="walker" transform="translate(${END[0]} ${END[1]})">${person}</g>`;
  const pinVisible = mode === 'static';
  const vb = compact ? '0 58 360 132' : '0 0 360 190';
  const wrap = document.createElement('div');
  wrap.className = `scene-wrap${animated ? ' moving' : ''}${compact ? ' compact' : ''}`;
  wrap.innerHTML = `<svg class="scene" viewBox="${vb}" role="img" aria-label="${label || 'Illustration: you walk from home to a skin clinic'}">${art()}${pinSvg(pinVisible)}${mode === 'arrive' ? sparkles(!animated) : ''}${mover}</svg>`;
  const svg = wrap.firstElementChild;
  const stopLegs = () => wrap.classList.add('done');
  let timer;
  if (animated) timer = setTimeout(() => { if (wrap.isConnected || true) stopLegs(); if (mode === 'arrive') svg.querySelector('.sparkles')?.classList.add('on'); }, mode === 'arrive' ? 2000 : 4700);
  else stopLegs();
  return Object.assign(wrap, {
    // jump to the end of the walk (e.g. location found before the avatar arrived)
    finish() { clearTimeout(timer); try { svg.setCurrentTime(30); } catch {} stopLegs(); },
    // pin drops next to the avatar; resolves when it has landed
    drop() {
      const pin = svg.querySelector('.pin');
      pin.classList.add('on');
      if (reduced) return Promise.resolve();
      pin.classList.add('drop');
      return new Promise((r) => setTimeout(r, 750));
    },
  });
}

export function emptyArt() {
  const d = document.createElement('div');
  d.className = 'empty-art';
  d.innerHTML = `<svg viewBox="0 0 220 120" role="img" aria-label="No clinics found nearby">
    <rect x="8" y="10" width="204" height="100" rx="16" fill="#f1e9f6"/>
    <path d="M30 86 C 70 60, 100 100, 140 70 S 176 54, 194 62" fill="none" stroke="#b9a3d3" stroke-width="3" stroke-linecap="round" stroke-dasharray="0.1 8"/>
    <circle cx="48" cy="40" r="9" fill="#fff"/><rect x="40" y="48" width="16" height="3" rx="1.5" fill="#d8c8e8"/>
    <g transform="translate(150 66)"><path d="M0 0 C -8 -10 -11 -15 -11 -21 a11 11 0 1 1 22 0 c0 6 -3 11 -11 21z" fill="#b9a3d3"/><text x="0" y="-16" font-size="13" font-weight="700" text-anchor="middle" fill="#fff">?</text></g>
    <g transform="translate(176 30)" stroke="#8d79b2" stroke-width="3" fill="none" stroke-linecap="round"><circle cx="0" cy="0" r="8"/><path d="M6 6 l8 8"/></g></svg>`;
  return d;
}
