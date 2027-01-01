/* Bosla: screens, sensors, saved places, go-to, tracks, alerts, backup. Calculations are in geo.js, maps in map.js. */
(function () {
'use strict';
const N = window.BoslaNative;   // the Android app's own side (android/); undefined on the web
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), ltr = s => `<span class="ltr">${esc(s)}</span>`;
const svg = d => `<svg viewBox="0 0 24 24">${d}</svg>`, uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const read = (k, d) => { try { return JSON.parse(localStorage.getItem('bosla.' + k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem('bosla.' + k, JSON.stringify(v)); return true; } catch { toast('ذاكرة الجهاز رفضت الحفظ. صدّر نسخة احتياطية الحين.'); return false; } };

const CATS = {
  hook: ['محدق', '<path d="M14 6.5V15a4.5 4.5 0 0 1-9 0v-3l3.5 2.5"/><circle cx="14" cy="4.5" r="2"/>'],
  fish: ['موقع صيد', '<path d="M2.5 12c3.5-5.5 10-6 14-1.5l5-3.5v10l-5-3.5c-4 4.5-10.5 4-14-1.5z"/><path d="M7.5 11v.1"/>'],
  camp: ['مخيم', '<path d="M12 4 2.5 20h19zM12 11l-4 9M12 11l4 9"/>'],
  car: ['سيارة', '<path d="M3 17v-4.5l2.5-6h13l2.5 6V17zM3 12.5h18M6 17v2.5M18 17v2.5M6.5 14.8h1.5M16 14.8h1.5"/>'],
  boat: ['طراد', '<path d="M2.5 14h19l-3.5 6H6zM12 14V3.5l6.5 7.5H12"/>'],
  water: ['ماي', '<path d="M12 3c4 5 6.5 8 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 11 8 8 12 3z"/>'],
  home: ['بيت', '<path d="M4 10.5 12 4l8 6.5V20H4zM10 20v-5.5h4V20"/>'],
  risk: ['خطر', '<path d="M12 4 2.5 20h19zM12 10v4.5M12 17.3v.1"/>'],
  pin: ['علامة', '<path d="M6 21V4h12l-3 4.5 3 4.5H6"/>']
};
const icon = c => svg((CATS[c] || CATS.pin)[1]);
const WA = ['شمال', 'شمال شرق', 'شرق', 'جنوب شرق', 'جنوب', 'جنوب غرب', 'غرب', 'شمال غرب'], wind = d => WA[Math.round(d / 45) % 8];
const FMT = [['dd', 'درجات عشرية (جوجل ماب)'], ['ddm', 'قارمن والبحر'], ['dms', 'درجات ودقائق وثواني'], ['utm', 'UTM'], ['mgrs', 'شبكة MGRS العسكرية'], ['link', 'رابط جوجل ماب']];

const S = Object.assign({ theme: 'tac', night: false, sea: false, mag: false, radius: 100, sound: true, ride: true, fmt: 'ddm', tab: 'compass', kind: 'map', sat: false, up: false, range: 4, goal: null, rec: null, back: null, view: { lat: 29.2, lng: 47.9, zoom: 7.5 }, last: null, started: false }, read('s', {}));
const keep = () => { write('s', S); if (N) { clearTimeout(keep.t); keep.t = setTimeout(tell, 300); } };
let places = read('wp', []), areas = read('areas', []), tracks = [], track = null, shown = null;   // track: being recorded; shown: an old one on the map
let pos = null, mag = null, smooth = null, decl = 0, declAt = null, gpsErr = '', noSensor = false, armed = true, cat = '', watch = null;

/* ---------- numbers as people read them ---------- */
const NM = 1852;
function dist(m) {
  if (S.sea) { const n = m / NM; return n < .1 ? [Math.round(m), 'متر'] : [n.toFixed(n < 10 ? 2 : n < 100 ? 1 : 0), 'ميل بحري']; }
  return m < 1000 ? [Math.round(m), 'متر'] : [(m / 1000).toFixed(m < 1e4 ? 2 : m < 1e5 ? 1 : 0), 'كم'];
}
const distT = m => dist(m).join(' ');
const speed = v => v == null ? ['—', ''] : S.sea ? [(v * 3600 / NM).toFixed(1), 'عقدة'] : [(v * 3.6).toFixed(v < 2.7 ? 1 : 0), 'كم/س'];
const clock = t => t ? new Date(t).toLocaleTimeString('ar-KW-u-nu-latn', { hour: 'numeric', minute: '2-digit' }) : '—';
const span = ms => { const m = Math.max(1, Math.round(ms / 6e4)), h = Math.floor(m / 60); return h ? `${h} س ${m % 60} د` : `${m} د`; };
const day = (t, o = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(t).toLocaleDateString('ar-KW-u-nu-latn-ca-gregory', o);
const num = ([v, u]) => `<b>${v}<i>${u}</i></b>`;
const here = () => pos || S.last;

/* ---------- heading: always kept as true north, shown as the person chose ---------- */
// A phone lying still sends nothing, so a quiet sensor is still right. On the move, among engines and steel, the GPS
// course beats any magnet: it takes over at 18 km/h and gives back below 11.
let byGps = false;
function trueHdg() {
  const moving = pos && pos.course != null && Date.now() - pos.t < 5000, v = moving ? pos.speed : 0;
  byGps = mag == null ? v > 1 : S.ride && v > (byGps ? 3 : 5);
  return byGps ? pos.course : mag == null ? null : Geo.norm360(mag + decl);
}
const show = d => Geo.norm360(d - (S.mag ? decl : 0)), deg = d => String(Math.round(Geo.norm360(d)) % 360).padStart(3, '0') + '°';
function onTurn(e) {
  let h = null; const turn = screen.orientation?.angle ?? window.orientation ?? 0;
  if (typeof e.webkitCompassHeading === 'number') { h = e.webkitCompassHeading; badMag = e.webkitCompassAccuracy < 0 || e.webkitCompassAccuracy > 25; }
  else if (e.alpha != null) { const a = Geo.pointing(e.alpha, e.beta, e.gamma, turn); if (e.absolute) { h = a - turn; magnet(a); } else { gyro = a; gyroAt = e.timeStamp; } }
  if (h == null) return;
  mag = Geo.norm360(h + turn); if ($('#start').hidden === false) started(); wake();
}
// Android also tells how far the phone turned with no magnet involved. If the compass swings and the phone did not, it is metal or a magnet.
let gyro = null, gyroAt = 0, gap = null, slow = null, magT = 0;
function magnet(a) {
  const now = performance.now(), dt = Math.min(1, (now - magT) / 1000); magT = now; if (gyro == null || now - gyroAt > 1000) return;
  const g = Geo.diff(a, gyro); if (gap == null) { gap = slow = g; return; }
  gap += Geo.diff(g, gap) * Math.min(1, dt / .8); slow += Geo.diff(gap, slow) * Math.min(1, dt / 45); badMag = Math.abs(Geo.diff(gap, slow)) > 15;
}
let badMag = false, raf = 0, denied = false;
function wake() { if (!raf && !document.hidden) raf = requestAnimationFrame(spin); }
let lastMap = 0;
function spin(t) {
  raf = 0; const h = trueHdg(); if (h == null) { smooth = null; return; }
  const d = smooth == null ? 0 : Geo.diff(h, smooth); smooth = smooth == null ? h : Geo.norm360(smooth + (Math.abs(d) < .05 ? d : d * .22));
  if (S.tab === 'compass') needle();
  else if (S.tab === 'map' && t - lastMap > 60) { lastMap = t; S.kind === 'radar' ? drawRadar() : mapTurn(); }
  if (Math.abs(d) > .05) wake();
}

/* ---------- the compass face, one drawing per look ---------- */
const around = (n, f) => Array.from({ length: n }, (_, i) => f(i * 360 / n, i)).join('');
const tick = (a, r0, r1, w, c, o = 1) => `<path d="M0 ${-r0}V${-r1}" transform="rotate(${a})" stroke="${c}" stroke-width="${w}" opacity="${o}"/>`;
const word = (a, r, s, size, c, w = 700) => `<text transform="rotate(${a}) translate(0 ${-r})" font-size="${size}" font-weight="${w}" fill="${c}">${s}</text>`;
const CARD = { 0: 'ش', 90: 'ق', 180: 'ج', 270: 'غ' }, I = 'var(--ink)', DM = 'var(--dim)', LN = 'var(--line)', NO = 'var(--north)';
const FACE = {
  tac: () => `<circle r="196" fill="var(--face)" stroke="${LN}" stroke-width="2"/><circle r="163" fill="var(--bg)"/>` + around(64, (a, i) => tick(a, 163, i % 8 ? 169 : 175, 1.5, DM, .8)) + around(8, (a, i) => word(a, 184, i * 800, 11, DM, 500)) +
    around(72, (a, i) => tick(a, i % 2 ? 152 : i % 6 ? 147 : 143, 160, i % 6 ? 1.8 : 3.5, I, i % 2 ? .55 : 1)) + around(12, a => a in CARD ? word(a, 126, CARD[a], 30, a ? I : NO) : word(a, 128, a, 16, I)) + `<path d="M0-166-9-150H9z" fill="${NO}"/><circle r="104" fill="none" stroke="${LN}" stroke-width="1.5"/>`,
  gold: () => `<defs><linearGradient id="au" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f7e2a4"/><stop offset=".5" stop-color="#c8963c"/><stop offset="1" stop-color="#8f6522"/></linearGradient></defs><circle r="196" fill="var(--face)" stroke="var(--g)" stroke-width="3"/><circle r="172" fill="none" stroke="var(--g)" stroke-width="1"/>` +
    around(120, (a, i) => tick(a, i % 5 ? 184 : 177, 190, i % 5 ? 1 : 2.2, 'var(--g1)', i % 5 ? .6 : 1)) +
    around(4, a => `<g transform="rotate(${a + 45})"><path d="M0-136 9-98H0z" fill="var(--g1)" opacity=".75"/><path d="M0-136-9-98H0z" fill="var(--g1)" opacity=".35"/></g>`) +
    around(4, a => `<g transform="rotate(${a})"><path d="M0-144 15-96H0z" fill="var(--g)"/><path d="M0-144-15-96H0z" fill="var(--g1)" opacity=".4"/></g>`) + around(12, a => a in CARD ? word(a, 158, CARD[a], 27, a ? I : 'var(--g1)') : word(a, 159, a, 13, DM, 500)) + `<circle r="94" fill="var(--bg)" stroke="var(--g)" stroke-width="1.5"/>`,
  sport: () => `<circle r="196" fill="var(--ink)"/><circle r="166" fill="var(--face)"/>` + around(72, (a, i) => i % 6 ? tick(a, i % 2 ? 183 : 178, 192, 2.5, 'var(--bg)', .75) : '') + around(12, a => a in CARD ? `<g transform="rotate(${a})"><path d="M-17-196H17L12-166H-12z" fill="${a ? 'var(--bg)' : NO}" opacity="${a ? .9 : 1}"/></g>` : tick(a, 170, 192, 6, 'var(--bg)')) +
    around(12, a => a in CARD ? word(a, 138, CARD[a], 38, a ? I : NO) : word(a, 142, a, 21, DM)) + `<circle r="108" fill="none" stroke="${LN}" stroke-width="3" stroke-dasharray="2 9.310"/>`
};
function face() {
  const q = `<g id="sunmark" hidden><circle r="9" cy="-112" fill="var(--bg)"/><circle r="5.5" cy="-112" fill="${I}"/>${around(8, a => `<path d="M0-8.5V-11" transform="translate(0 -112) rotate(${a})" stroke="${I}" stroke-width="2"/>`)}</g><g id="qibla" hidden><path d="M-9-121h18v18h-18z" fill="${I}" stroke="var(--bg)" stroke-width="3"/><path d="M-9-115.5h18" stroke="var(--bg)" stroke-width="2.5"/></g>`;
  $('#dial').innerHTML = `<g id="rose">${FACE[S.theme]()}${q}</g><path id="lub" d="M0-163-11-202H11z" fill="${I}" stroke="var(--bg)" stroke-width="3"/><g id="arrow" hidden><path d="M0-204 25-158 0-169-25-158z" fill="var(--go)" stroke="var(--bg)" stroke-width="4" stroke-linejoin="round"/></g>`;
  const d = $('#dial').style; d.setProperty('--g', S.night ? 'var(--ink)' : 'url(#au)'); d.setProperty('--g1', S.night ? 'var(--ink)' : '#e0b65c');
  marks(); needle();
}
function marks() {
  const p = here(); if (!p || !$('#rose')) return;
  const s = Geo.sun(Date.now(), p.lat, p.lng), set = (id, on, a) => { const g = $(id); g.toggleAttribute('hidden', !on); g.setAttribute('transform', `rotate(${show(a)})`); };
  set('#sunmark', s.alt > 0, s.az); set('#qibla', true, Geo.qibla(p).brg);
}
function needle() {
  const h = smooth, live = h != null, g = goal(); if (!$('#rose')) return;
  $('#rose').setAttribute('transform', `rotate(${live ? -show(h) : 0})`);
  $('#hdg').textContent = live ? deg(show(h)) : '—';
  const a = g && live ? Geo.diff(g.brg, h) : null, on = a != null && Math.abs(a) <= 4;
  $('#arrow').toggleAttribute('hidden', a == null); if (a != null) $('#arrow').setAttribute('transform', `rotate(${a})`);
  $('#lub').setAttribute('fill', on ? 'var(--ok)' : I);
  $('#hdgName').textContent = !live ? (noSensor ? 'ما فيه حساس بوصلة' : denied ? 'البوصلة تبي إذنك' : S.started ? 'ننتظر البوصلة' : 'البوصلة واقفة') : a == null ? wind(h) : on ? 'على الخط' : `لف ${a > 0 ? 'يمين' : 'يسار'} ${Math.round(Math.abs(a))}°`;
  $('#hdgNote').textContent = !live ? (noSensor ? 'تحرّك والاتجاه يجي من الـ GPS' : '') : byGps ? 'الاتجاه من حركة الـ GPS' : badMag ? 'يمكن قربك مغناطيس أو حديد. ابعد وحرّك الجوال على شكل 8' : '';
}

/* ---------- position ---------- */
function onFix(g) {
  const c = g.coords, old = pos, t = g.timestamp || Date.now(); let v = c.speed, course = Number.isFinite(c.heading) ? c.heading : null;
  const p = { lat: c.latitude, lng: c.longitude, acc: c.accuracy, alt: c.altitude, t };
  if (old && (v == null || v < 0)) { const m = Geo.inv(old, p), dt = (t - old.t) / 1000; v = dt > 0 && m.d > Math.min(c.accuracy, 12) / 2 ? m.d / dt : 0; if (v > 1 && course == null) course = m.brg; }
  p.speed = v == null ? null : old?.speed != null && t - old.t < 15000 ? old.speed * .5 + v * .5 : v; p.course = course ?? (p.speed > 1 ? old?.course ?? null : null);
  pos = p; gpsErr = ''; S.last = { lat: p.lat, lng: p.lng };
  if (!declAt || Math.abs(declAt.lat - p.lat) + Math.abs(declAt.lng - p.lng) > .1) { declAt = S.last; decl = Geo.declination(p.lat, p.lng); marks(); }
  if (!old) { keep(); marks(); }
  log(p); steer(p); paint(); wake();
  if (wantSave && p.acc <= 50) { const late = Date.now() - wantSave > 9e4; wantSave = 0; if (!late) ACT.savehere(); }
}
let wantSave = 0;
function onGpsErr(e) { gpsErr = e.code === 1 ? 'GPS مرفوض' : 'ما فيه إشارة'; if (e.code === 1) { clearWatch(); } gps(); }
const clearWatch = () => { if (watch != null) navigator.geolocation.clearWatch(watch); watch = null; };
function gps() {
  const el = $('#gps'), fresh = pos && Date.now() - pos.t < 30000; el.className = 'gps' + (gpsErr || !fresh ? '' : pos.acc <= 25 ? ' on' : ' weak');
  el.lastElementChild.innerHTML = gpsErr ? gpsErr : !pos ? (S.started ? 'يدوّر GPS' : 'GPS') : fresh ? `دقة ${Math.round(pos.acc)} م` : 'إشارة قديمة';
}
async function start(tap) {
  if (tap) beep(0);   // unlocks sound on the iPhone
  S.started = true; keep();
  if (watch == null && navigator.geolocation) watch = navigator.geolocation.watchPosition(onFix, onGpsErr, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  if (N) { N.sensors(); started(); setTimeout(() => { if (mag == null) { noSensor = true; needle(); } }, 4000); gps(); needle(); awake(); return; }
  const D = window.DeviceOrientationEvent; let allowed = true;
  if (D?.requestPermission) { try { allowed = await D.requestPermission() === 'granted'; } catch { allowed = false; } }
  denied = !allowed; if (!allowed) { needle(); if (tap) toast('البوصلة مرفوضة. سكّر التطبيق وافتحه مرة ثانية ووافق.'); gps(); return; }
  // both: the iPhone answers on the first, Android's real compass on the second (onTurn drops what is not a compass)
  addEventListener('deviceorientation', onTurn); addEventListener('deviceorientationabsolute', onTurn);
  started(); setTimeout(() => { if (mag == null) { noSensor = true; needle(); } }, 4000); gps(); needle(); awake();
}
function started() { $('#start').hidden = true; noSensor = false; }

/* ---------- go to a place, or back along a track ---------- */
function goal() {   // where the arrow points now, and what is left
  const p = here(); if (!p) return null;
  if (S.back) { const r = S.back, q = r.pts[r.i], m = Geo.inv(p, { lat: q[0], lng: q[1] }); return { name: r.name, brg: m.brg, d: m.d + Geo.length(r.pts.slice(r.i)), at: { lat: q[0], lng: q[1] }, back: true, left: r.pts.length - r.i }; }
  if (!S.goal) return null; const w = places.find(x => x.id === S.goal.id) || S.goal; return { ...Geo.inv(p, w), name: w.name, at: w, id: w.id };
}
function goTo(w) { S.goal = { id: w.id, name: w.name, lat: w.lat, lng: w.lng }; S.back = null; shown = null; armed = true; keep(); closeSheet(); tab('compass'); if (!S.started) toast('شغّل البوصلة والـ GPS عشان يبدأ التوجيه.'); awake(); }
function goBack(t) {
  const pts = Geo.simplify(t.pts.map(p => [p[0], p[1]])).reverse(); if (pts.length < 2) return toast('الدرب للحين قصير.');
  let i = 0; if (pos) { let b = Infinity; pts.forEach((q, k) => { const d = Geo.inv(pos, { lat: q[0], lng: q[1] }).d; if (d < b) { b = d; i = k; } }); }
  S.back = { name: 'خط العودة', pts, i }; S.goal = null; armed = true; keep(); closeSheet(); tab('compass'); awake();
}
function stopGoal() { S.goal = S.back = null; keep(); paint(); awake(); }
function steer(p) {
  const r = S.back;
  if (r) { const P = k => ({ lat: r.pts[k][0], lng: r.pts[k][1] }), i0 = r.i; while (r.i < r.pts.length - 1 && (Geo.inv(p, P(r.i)).d < Math.max(20, Math.min(p.acc, 40)) || Geo.inv(p, P(r.i + 1)).d < Geo.inv(P(r.i), P(r.i + 1)).d)) r.i++; if (r.i !== i0) keep(); }
  const g = goal(); if (!g) return;
  if (g.d <= S.radius && armed && p.acc < Math.max(60, S.radius)) { armed = false; navigator.vibrate?.([400, 150, 400, 150, 600]); if (S.sound) beep(3); toast(`قربت من ${g.name}: باقي ${distT(g.d)}`, null, 8000); flash(); }
  else if (g.d > S.radius * 1.5) armed = true;
}
function flash() { document.body.animate?.([{ filter: 'invert(1)' }, { filter: 'none' }, { filter: 'invert(1)' }, { filter: 'none' }], { duration: matchMedia('(prefers-reduced-motion:reduce)').matches ? 1 : 900, easing: 'steps(4)' }); }
let ac;
function beep(n) {
  try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); for (let i = 0; i < n; i++) { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * .32; o.frequency.value = 1180; o.connect(g).connect(ac.destination); g.gain.setValueAtTime(.5, t); g.gain.exponentialRampToValueAtTime(.001, t + .26); o.start(t); o.stop(t + .28); } } catch { /* no sound here */ }
}
let lock;
async function awake() {   // the screen stays on while it matters: a sleeping phone stops the GPS
  const want = !document.hidden && (S.goal || S.back || S.rec); if (N) return N.keepOn(!!want);
  if (!want) { lock?.release().catch(() => {}); lock = null; return; }
  if (!lock && navigator.wakeLock) try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch { /* low battery */ }
}

/* ---------- my track ---------- */
let unsaved = 0;
function pull() {   // Android: the service writes the track, also with the screen off; take what is new
  if (!track) return; const a = JSON.parse(N.points(track.id, track.n || 0)); if (!a.length) return;
  for (const q of a) { const l = track.pts.at(-1); if (l) track.m = (track.m || 0) + Geo.inv({ lat: l[0], lng: l[1] }, { lat: q[0], lng: q[1] }).d; track.pts.push(q); }
  track.n = (track.n || 0) + a.length; if ((unsaved += a.length) >= 5 || track.pts.length < 3) storeTrack();
}
function log(p) {
  if (N) return pull(); if (!track || p.acc > 50) return; const l = track.pts.at(-1), d = l ? Geo.inv({ lat: l[0], lng: l[1] }, p).d : Infinity;
  if (d < Math.max(5, Math.min(p.acc / 2, 15))) return;
  track.pts.push([+p.lat.toFixed(6), +p.lng.toFixed(6), p.t]); if (l) track.m = (track.m || 0) + d; if (++unsaved >= 5 || track.pts.length < 3) storeTrack();
}
const storeTrack = () => { unsaved = 0; return track ? BMap.Store.put('tracks', track).catch(() => toast('ما قدرنا نخزن المسار بذاكرة الجهاز.')) : null; };
async function record() {
  if (!S.started) await start(true); const t = Date.now(); track = { id: uid(), t, name: `مسار ${day(t, { day: 'numeric', month: 'long' })} ${clock(t)}`, pts: [], m: 0 }; S.rec = track.id; shown = null; keep();
  if (pos && Date.now() - pos.t < 15000) log(pos); persist(); paint(); awake(); toast('بدأ رسم الأثر. ' + (N ? 'يكمل حتى لو قفلت الشاشة.' : 'خل الشاشة شغالة عشان ما ينقطع.'));
}
async function endRecord() { if (N) pull(); const t = track; await storeTrack(); N?.drop(t.id); track = null; S.rec = null; keep(); if (t.pts.length > 1) { tracks.unshift(t); toast(`انحفظ المسار: ${distT(t.m)}`); } else BMap.Store.del('tracks', t.id); closeSheet(); paint(); awake(); }
const persist = () => navigator.storage?.persist?.().catch(() => {});

/* ---------- painting ---------- */
function paint() {
  gps(); const g = goal(), v = pos?.speed;
  if (S.tab === 'compass') {
    const el = $('#goto'), p = here();
    let eta = ['—', '']; if (g && pos && v > .5) { const closing = g.back || pos.course == null ? v : v * Math.cos(Geo.diff(g.brg, pos.course) * Math.PI / 180); if (closing > .3) { const ms = g.d / closing * 1000; eta = ms < 1728e5 ? [span(ms), '', clock(Date.now() + ms)] : eta; } }
    const mine = `<button class="coord" data-act="here"><small>موقعي</small>${p ? ltr(Geo.format(p, S.fmt === 'link' ? 'dd' : S.fmt)) : '<small>يبان أول ما يلقط الـ GPS</small>'}</button>`;
    el.innerHTML = g ? `<div class="goal"><span class="ic">${g.back ? svg('<path d="M9 5 4 10l5 5M4 10h10a6 6 0 0 1 0 12h-3" transform="translate(0 -2)"/>') : icon(places.find(x => x.id === g.id)?.cat)}</span><b>${esc(g.name)}</b><button class="chip" data-act="stopgoal">إنهاء</button></div>
      <div class="nums"><div><small>المسافة</small>${num(dist(g.d))}</div><div><small>السرعة</small>${num(speed(v))}</div><div><small>الوصول${eta[2] ? ' ' + eta[2] : ''}</small><b>${eta[0]}</b></div></div>${mine}`
      : `<div class="goal"><b>وين رايح؟</b><button class="chip" data-act="tab" data-v="places">اختر هدف</button></div><div class="nums"><div><small>السرعة</small>${num(speed(v))}</div><div><small>الارتفاع</small>${num(pos?.alt != null ? [Math.round(pos.alt), 'م'] : ['—', ''])}</div><div><small>القبلة</small><b class="ltr">${p ? deg(show(Geo.qibla(p).brg)) : '—'}</b></div></div>${mine}`;
    const r = $('#rec'); r.classList.toggle('rec', !!track); r.innerHTML = track ? `${svg('<circle cx="12" cy="12" r="5" fill="currentColor"/>')}${distT(track.m || 0)}` : `${svg('<path d="M5 20c0-4 4-4 7-5s7-2 7-6M5 20v.1"/><circle cx="19" cy="5.5" r="2.5"/>')}سجّل دربي`;
    needle();
  } else if (S.tab === 'map') paintMap(g);
  else if (S.tab === 'places') list();
}
function paintMap(g) {
  const bar = $('#mapbar'), rad = S.kind === 'radar', c = [];
  if (g) c.push(`<div class="bar"><div><b>${esc(g.name)}</b><small>${distT(g.d)} · ${wind(g.brg)} <span class="ltr">${deg(show(g.brg))}</span></small></div><button class="chip" data-act="tab" data-v="compass">البوصلة</button></div>`);
  if (shown) c.push(`<div class="bar"><div><b>${esc(shown.name)}</b><small>${distT(shown.m)}</small></div><button class="chip" data-act="hidetrack">إخفاء</button></div>`);
  if (!rad && !navigator.onLine) c.push(`<div class="bar"><small>${areas.length ? 'بدون نت: تشوف المناطق المحفوظة بس.' : 'بدون نت وما فيه منطقة محفوظة. الرادار يشتغل دايماً.'}</small></div>`);
  const h = c.join(''); if (bar.innerHTML !== h) bar.innerHTML = h;
  $$('.onmap').forEach(x => { x.hidden = rad; }); $('#radar').hidden = !rad; $('#map').hidden = rad;
  $$('[data-act=mapkind]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === S.kind)); if (S.night) $('[data-act=sat]').hidden = true; $('[data-act=sat]').setAttribute('aria-pressed', S.sat); $('[data-act=north]').setAttribute('aria-pressed', S.up);
  if (rad) return drawRadar();
  const t = track || shown;
  if (BMap.map) BMap.draw({ pos: pos && { ...pos }, hdg: smooth, line: g && pos ? [[pos.lat, pos.lng], ...(g.back ? S.back.pts.slice(S.back.i) : [[g.at.lat, g.at.lng]])] : null, trail: t && t.pts, areas });
}
let colors;
function drawRadar() {
  const p = here(), R = BMap.ranges(S.sea); S.range = Math.min(S.range, R.length - 1); if (!p) { $('#mapbar').innerHTML = '<div class="bar"><small>الرادار يحتاج موقعك. شغّل الـ GPS من شاشة البوصلة.</small></div>'; }
  colors ||= Object.fromEntries(['ink', 'dim', 'line', 'go', 'bg', 'face', 'north'].map(k => [k, getComputedStyle(document.documentElement).getPropertyValue('--' + k).trim()]));
  const g = goal(), pl = places.map(w => ({ ...w, on: !!g && w.id === g.id })); if (g && !pl.some(w => w.on)) pl.push({ ...g.at, name: g.name, on: true });
  BMap.radar($('#radar'), { pos: p || { lat: 29.37, lng: 47.97 }, hdg: smooth, up: S.up && smooth != null ? smooth : 0, range: R[S.range], places: p ? pl : [], goal: g?.at, trail: p && (track || shown)?.pts, dist: distT, colors });
}
function mapTurn() { if (!BMap.map || !pos) return; BMap.draw({ hdg: smooth }); if (S.up && follow) BMap.map.jumpTo({ bearing: smooth, center: [pos.lng, pos.lat] }); }
let follow = true;
const mapOpts = () => ({ theme: S.theme, night: S.night, sat: S.sat, sea: S.sea, go: getComputedStyle(document.documentElement).getPropertyValue('--go').trim() });
async function openMap() {
  if (S.kind === 'radar') return paint();
  paint();
  try {
    const fresh = !BMap.map, v = fresh && pos && S.view.zoom < 8 ? { lat: pos.lat, lng: pos.lng, zoom: 11 } : S.view;
    await BMap.open($('#map'), mapOpts(), v, { tap: p => place(p), drag: () => { follow = false; }, move: v => { S.view = v; keep(); } });
    BMap.map.resize(); setPins(); paint();
  } catch { toast('الخريطة ما فتحت. جرّب الرادار.'); }
}
const setPins = () => BMap.setPins(places.map(w => ({ ...w, icon: icon(w.cat), on: S.goal?.id === w.id })), id => details(places.find(w => w.id === id)));
const restyle = () => { colors = null; if (BMap.map) BMap.map.setStyle(BMap.style(mapOpts()), { diff: false }); };

/* ---------- my places ---------- */
const ARROW = '<svg viewBox="0 0 24 24"><path d="M12 3 18 20l-6-4-6 4z" fill="currentColor"/></svg>';
function list() {
  const q = $('#find').value.trim(), p = here(), used = [...new Set(places.map(w => w.cat))];
  const ch = used.length > 1 ? [['', 'الكل'], ...used.map(k => [k, CATS[k][0]])].map(([k, n]) => `<button class="chip" data-act="cat" data-v="${k}" aria-pressed="${cat === k}">${n}</button>`).join('') : '';
  if ($('#cats').innerHTML !== ch) $('#cats').innerHTML = ch; $('#cats').hidden = !ch; $('#find').hidden = places.length < 5;
  const L = places.filter(w => (!cat || w.cat === cat) && (!q || (w.name + ' ' + w.note).includes(q))).map(w => ({ w, m: p && Geo.inv(p, w) })).sort((a, b) => p ? a.m.d - b.m.d : b.w.t - a.w.t);
  const rows = L.map(({ w, m }) => `<button class="row ${S.goal?.id === w.id ? 'on' : ''}" data-act="open" data-v="${w.id}"><span class="ic">${icon(w.cat)}</span><span class="t"><b>${esc(w.name)}</b><small>${esc(w.note || CATS[w.cat][0])}</small></span>${m ? `<span class="d" data-brg="${m.brg}">${ARROW}<small>${distT(m.d)}</small></span>` : ''}</button>`).join('');
  const tr = tracks.length ? `<h2>مساراتي</h2>` + tracks.map(t => `<button class="row" data-act="track" data-v="${t.id}"><span class="ic">${svg('<path d="M5 20c0-4 4-4 7-5s7-2 7-6"/><circle cx="19" cy="5.5" r="2.5"/>')}</span><span class="t"><b>${esc(t.name)}</b><small>${distT(t.m)}</small></span></button>`).join('') : '';
  $('#list').innerHTML = (rows || (places.length ? '<div class="empty">ما فيه موقع بهالاسم.</div>' : '<div class="empty"><b>ما عندك مواقع للحين</b>احفظ مكانك من شاشة البوصلة، أو الصق إحداثية جتك بالواتساب.</div>')) + tr; arrows();
}
const arrows = () => { if (S.tab === 'places') $$('[data-brg]').forEach(e => { e.firstChild.style.transform = `rotate(${e.dataset.brg - (smooth ?? 0)}deg)`; }); };
const savePlaces = () => { write('wp', places); if (BMap.map) setPins(); persist(); paint(); };
function add(w) { const n = { id: uid(), t: Date.now(), cat: 'pin', note: '', ...w, lat: +w.lat.toFixed(7), lng: +w.lng.toFixed(7) }; places.unshift(n); savePlaces(); return n; }
const nextName = () => { let i = places.length + 1; while (places.some(w => w.name === 'موقع ' + i)) i++; return 'موقع ' + i; };

/* ---------- sheets ---------- */
const dlg = $('#sheet');
function sheet(title, html) { $('#sheetIn').innerHTML = `<div class="head"><h1>${esc(title)}</h1><button class="round" data-act="close" aria-label="إغلاق">${svg('<path d="m6 6 12 12M18 6 6 18"/>')}</button></div>${html}`; if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; }
const closeSheet = () => dlg.open && dlg.close();
let cur = null, draft = null, mode = 'paste';
const coordsLine = p => `<p class="ltr" style="text-align:right">${esc(Geo.format(p, 'ddm'))}</p><p class="ltr" style="text-align:right"><small>${esc(Geo.format(p, 'dd'))}</small></p>`;
function away(p) { const h = here(); if (!h) return ''; const m = Geo.inv(h, p); return `<small>${distT(m.d)} ${wind(m.brg)} منك</small>`; }
function details(w) {
  cur = w; sheet(w.name, `<small>${CATS[w.cat][0]} · ${day(w.t)}</small>${w.note ? `<p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(w.note)}</p>` : ''}${coordsLine(w)}${away(w)}
    <button class="primary wide" style="margin-top:14px" data-act="go">توجّه له</button><div class="two"><button class="second" data-act="share">مشاركة</button><button class="second" data-act="onmap">على الخريطة</button><button class="second" data-act="edit">تعديل</button><button class="second danger" data-act="del">حذف</button></div>`);
}
function place(p) { cur = { ...p, name: 'نقطة على الخريطة' }; sheet('نقطة على الخريطة', `${coordsLine(p)}${away(p)}<button class="primary wide" style="margin-top:14px" data-act="go">توجّه لها</button><div class="two"><button class="second" data-act="savepoint">احفظها</button><button class="second" data-act="share">مشاركة</button></div>`); }
const catPick = c => `<label class="f">التصنيف</label><div class="chips wrap" id="pick">${Object.entries(CATS).map(([k, v]) => `<button type="button" class="chip" data-act="pick" data-v="${k}" aria-pressed="${k === c}">${svg(v[1])}${v[0]}</button>`).join('')}</div>`;
const form = w => `<label class="f" for="name">الاسم</label><input id="name" value="${esc(w.name || '')}" placeholder="${nextName()}" maxlength="60" autocomplete="off">${catPick(w.cat || 'pin')}<label class="f" for="note">ملاحظة</label><textarea id="note" maxlength="600" placeholder="العمق، نوع القاع، وصف المكان">${esc(w.note || '')}</textarea>`;
function edit(w, title = 'تعديل الموقع') { cur = w; draft = { lat: w.lat, lng: w.lng }; sheet(title, `${form(w)}<details style="margin-top:14px"><summary style="min-height:44px;line-height:44px">غيّر الإحداثية</summary>${entry()}</details><button class="primary wide" style="margin-top:14px" data-act="saveedit">تم</button>`); found(); }
function adding() { cur = null; draft = null; mode = 'paste'; sheet('أضف إحداثية', `${entry()}<div id="rest" hidden>${form({})}<div class="two"><button class="primary" data-act="saveadd">احفظ</button><button class="second" data-act="goadd">احفظ وتوجّه</button></div></div>`); }
const MODES = [['paste', 'لصق ذكي'], ['dd', 'عشري'], ['ddm', 'قارمن'], ['dms', 'د ° \' "'], ['utm', 'UTM']];
const entry = () => `<div class="chips" style="margin-inline:-18px;padding-inline:18px">${MODES.map(([k, n]) => `<button type="button" class="chip" data-act="how" data-v="${k}" aria-pressed="${k === mode}">${n}</button>`).join('')}</div><div id="how">${how()}</div><div id="found" class="found" aria-live="polite"></div>`;
function how() {
  const i = (n, ph, t = 'decimal') => `<input data-c="${n}" inputmode="${t}" placeholder="${ph}" aria-label="${n}" autocomplete="off">`, hemi = (k, a, b) => `<button type="button" class="chip" data-act="hemi" data-h="${k}" data-v="${a}" data-o="${b}">${a}</button>`;
  if (mode === 'paste') return `<textarea id="paste" dir="auto" placeholder="الصق رسالة الواتساب أو رابط جوجل ماب أو الإحداثية بأي صيغة"></textarea>${navigator.clipboard?.readText || N ? '<button type="button" class="second wide" style="margin-top:8px" data-act="paste">الصق من الحافظة</button>' : ''}`;
  if (mode === 'utm') return `<div class="fields"><div>${i('zone', '38R', 'text')}</div><div><span>E</span>${i('e', '788896')}</div><div><span>N</span>${i('n', '3253000')}</div></div>`;
  const f = (k, d, m, s) => mode === 'dd' ? i(k + 'd', d) + '<span>°</span>' : i(k + 'd', d, 'numeric') + '<span>°</span>' + i(k + 'm', m) + "<span>'</span>" + (mode === 'dms' ? i(k + 's', s) + '<span>"</span>' : '');
  return mode === 'dd' ? `<div class="fields"><div>${hemi('a', 'N', 'S')}${f('a', '29.3759')}</div><div>${hemi('o', 'E', 'W')}${f('o', '47.9774')}</div></div>` : `<div class="fields"><div>${hemi('a', 'N', 'S')}${f('a', '29', mode === 'dms' ? '22' : '22.554', '33.2')}</div><div>${hemi('o', 'E', 'W')}${f('o', '47', mode === 'dms' ? '58' : '58.644', '38.6')}</div></div>`;
}
function typed() {
  if (mode === 'paste') return $('#paste')?.value || '';
  const v = k => $(`[data-c="${k}"]`)?.value.trim() || ''; if (mode === 'utm') return v('zone') && v('e') && v('n') ? `${v('zone')} ${v('e')} ${v('n')}` : '';
  const half = k => [v(k + 'd'), ...(mode === 'dd' ? [] : [v(k + 'm') || '0']), ...(mode === 'dms' ? [v(k + 's') || '0'] : [])].join(' ');
  return v('ad') && v('od') ? `${$('[data-h=a]').dataset.v} ${half('a')} ${$('[data-h=o]').dataset.v} ${half('o')}` : '';
}
function found(fromInput) {
  const el = $('#found'); if (!el) return; const t = typed(), r = t ? Geo.parse(t) : null;
  if (fromInput) draft = r && !r.short ? { lat: r.lat, lng: r.lng } : cur ? { lat: cur.lat, lng: cur.lng } : null;
  el.classList.toggle('yes', !!draft && !(t && !r)); if ($('#rest')) $('#rest').hidden = !draft;
  el.innerHTML = r?.short ? 'هذا رابط مختصر والإحداثية مو مكتوبة فيه. افتحه بجوجل ماب، وانسخ الأرقام اللي تطلع لك والصقها هني.' : t && !r ? 'ما لقينا إحداثية صحيحة هني. تأكد من الأرقام.' : draft ? `${coordsLine(draft)}<div style="display:flex;justify-content:space-between;align-items:center">${away(draft) || '<span></span>'}<button type="button" class="chip" data-act="swap">اقلب العرض والطول</button></div>` : '<small>الإحداثية تبان هني أول ما نقراها.</small>';
}
const fields = () => ({ name: $('#name').value.trim() || nextName(), note: $('#note').value.trim(), cat: $('#pick [aria-pressed=true]')?.dataset.v || 'pin' });
function share(p) {
  cur = p; const text = () => [p.name, Geo.format(p, S.fmt), S.fmt === 'link' ? '' : Geo.format(p, 'link')].filter(Boolean).join('\n');
  sheet('مشاركة الموقع', FMT.map(([k, n]) => `<button class="fmt" data-act="fmt" data-v="${k}" aria-pressed="${S.fmt === k}"><div><small>${n}</small><b dir="ltr">${esc(Geo.format(p, k))}</b></div>${S.fmt === k ? `<span style="color:var(--go)">${svg('<path d="m4 12.5 5.5 5.5L20 7"/>')}</span>` : ''}</button>`).join('') + `<div class="two"><a class="primary" style="text-decoration:none" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text())}">واتساب</a><button class="second" data-act="copy">نسخ</button></div>${navigator.share || N ? '<button class="second wide" style="margin-top:10px" data-act="sys">تطبيق ثاني</button>' : ''}`); share.text = text;
}
async function copy(t) { if (N) { N.copy(t); return toast('انتسخ'); } try { await navigator.clipboard.writeText(t); toast('انتسخ'); } catch { toast('المتصفح رفض النسخ. اضغط مطوّل على الأرقام وانسخها.'); } }
function trackSheet(t) { cur = t; sheet(t.name, `<p>${distT(t.m)} · ${span(t.pts.at(-1)[2] - t.pts[0][2])}</p><button class="primary wide" data-act="back">ارجع على هالدرب</button><div class="two"><button class="second" data-act="showtrack">على الخريطة</button><button class="second danger" data-act="deltrack">حذف</button></div>`); }

let job = null;
function areaSheet() {
  const m = BMap.map; if (!m) return toast('الخريطة للحين تفتح.'); const b = m.getBounds(), box = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], p = BMap.plan(box, S.sat, S.sea);
  const old = areas.map(a => `<div class="row"><span class="t"><b>${esc(a.name)}</b><small>${Math.max(1, Math.round(a.bytes / 1e6))} ميجا${a.sat ? ' · قمر صناعي' : ''}${a.sea ? ' · علامات بحرية' : ''}</small></span><button class="chip" data-act="showarea" data-v="${a.id}">افتح</button><button class="chip danger" data-act="delarea" data-v="${a.id}">حذف</button></div>`).join('');
  sheet('خرائط أوفلاين', (!p ? '<p>المنطقة وايد كبيرة. قرّب الخريطة على المكان اللي رايح له.</p>' : !navigator.onLine ? '<p>الحفظ يحتاج نت.</p>' : `<p>تنحفظ المنطقة اللي على الشاشة الحين${p.z < 14 ? '. قرّب أكثر لو تبي تفاصيل أدق.' : ' بأدق تفاصيل متوفرة.'}</p><small>تقريباً ${p.mb} ميجا${S.sat ? '، مع صور القمر الصناعي' : '. لو تبي صور القمر الصناعي، شغّلها من زر الطبقات قبل'}</small><label class="f" for="aname">اسم المنطقة</label><input id="aname" placeholder="منطقة ${areas.length + 1}" maxlength="40" autocomplete="off"><button class="primary wide" style="margin-top:12px" data-act="savearea">احفظ</button>`) + (old ? `<h2>المحفوظة</h2>${old}` : '')); areaSheet.box = box; areaSheet.plan = p;
}
async function saveArea() {
  const a = { id: uid(), name: $('#aname').value.trim() || $('#aname').placeholder, box: areaSheet.box, z: areaSheet.plan.z, sat: S.sat, sea: S.sea, bytes: 0, t: Date.now() };
  job = new AbortController(); persist(); sheet('نحفظ الخريطة', '<progress id="pg" max="1" value="0"></progress><p id="pn">نبدأ</p><button class="second wide" data-act="stoparea">إيقاف</button>');
  let r, err; try { r = await BMap.saveArea(a, job.signal, (d, n) => { const g = $('#pg'); if (g) { g.value = d / n; $('#pn').textContent = `${Math.round(d / n * 100)}٪`; } }); } catch (e) { err = e; }
  const stopped = job.signal.aborted; job.abort(); job = null;
  if (stopped || err || r.fail > r.total / 2) { await BMap.dropArea(a, areas).catch(() => {}); closeSheet(); return toast(stopped ? 'وقف الحفظ.' : err ? 'ذاكرة الجهاز ما تكفي. احذف منطقة قديمة أو اختر أصغر.' : 'النت ضعيف وما كمل الحفظ. جرّب مرة ثانية.'); }
  a.bytes = r.bytes; areas.unshift(a); write('areas', areas); closeSheet(); paint(); toast(r.fail ? `انحفظت ${a.name}، بس ${r.fail} قطعة ما نزلت.` : `انحفظت ${a.name}. تشتغل بدون نت.`);
}

/* ---------- sun and moon ---------- */
const midnight = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return +d; };
function moonSvg(e) {   // lit side: right while it grows, left while it shrinks
  const r = 46, k = Math.cos(e * Math.PI / 180) * r, wax = e < 180;
  return `<svg viewBox="-50 -50 100 100"><circle r="46" fill="var(--card)" stroke="var(--line)" stroke-width="2"/><path d="M0 ${-r}A${r} ${r} 0 0 ${wax ? 1 : 0} 0 ${r}A${Math.abs(k)} ${r} 0 0 ${(k > 0) === wax ? 0 : 1} 0 ${-r}z" fill="var(--ink)"/></svg>`;
}
const phase = e => ['محاق', 'هلال', 'تربيع أول', 'أحدب متزايد', 'بدر', 'أحدب متناقص', 'تربيع أخير', 'هلال آخر الشهر'][Math.round(e / 45) % 8];
function sky() {
  const p = here(), el = $('#v-sky'), now = Date.now(); if (!p) { el.innerHTML = '<h1>السما</h1><div class="empty"><b>نحتاج موقعك</b>شغّل الـ GPS من شاشة البوصلة وكل شي ينحسب بدون نت.</div>'; return; }
  const m0 = midnight(now), d = Geo.skyDay(m0, p.lat, p.lng), s = Geo.sun(now, p.lat, p.lng), m = Geo.moonInfo(now), q = Geo.qibla(p), up = s.alt > -.833;
  const next = up ? d.sun.set : now < d.sun.rise ? d.sun.rise : Geo.skyDay(m0 + 864e5, p.lat, p.lng).sun.rise, title = next ? `باقي ${span(next - now)} على ${up ? 'الغروب' : 'الشروق'}` : up ? 'الشمس ما تغيب اليوم' : 'الشمس ما تطلع اليوم';
  const X = t => 340 - (t - m0) / 864e5 * 320, Y = a => 78 - a * .72, path = Array.from({ length: 49 }, (_, i) => { const t = m0 + i * 18e5; return `${i ? 'L' : 'M'}${X(t).toFixed(1)} ${Y(Geo.sun(t, p.lat, p.lng).alt).toFixed(1)}`; }).join('');
  const days = Array.from({ length: 14 }, (_, i) => { const t = m0 + i * 864e5 + 432e5, x = Geo.moonInfo.call(null, t); return { t, ...x }; });
  const turn = days.find(x => x.spring !== m.spring);
  el.innerHTML = `<h1>${title}</h1><small>${day(now)}</small>
    <svg class="arc" viewBox="0 0 360 150"><clipPath id="day"><path d="M0 0h360v78H0z"/></clipPath><path d="${path}" fill="none" stroke="var(--line)" stroke-width="3"/><path d="${path}" fill="none" stroke="var(--go)" stroke-width="4" clip-path="url(#day)"/><path d="M10 78h340" stroke="var(--dim)" stroke-width="1.5"/><circle cx="${X(now).toFixed(1)}" cy="${Y(s.alt).toFixed(1)}" r="9" fill="${up ? 'var(--go)' : 'var(--bg)'}" stroke="var(--go)" stroke-width="3"/></svg>
    <div class="sunny"><div><small>الشروق</small><b>${clock(d.sun.rise)}</b></div><div><small>الغروب</small><b>${clock(d.sun.set)}</b></div><div><small>أول ضوء</small><b>${clock(d.civil.rise)}</b></div><div><small>آخر ضوء</small><b>${clock(d.civil.set)}</b></div></div>
    <h2>القمر</h2><div class="moonrow">${moonSvg(m.elong)}<div><b>${phase(m.elong)}</b><small>مضيء ${Math.round(m.lit * 100)}٪<br>يطلع ${clock(d.moon.rise)} ويغيب ${clock(d.moon.set)}<br>البدر الجاي ${day(m.full, { weekday: 'long', day: 'numeric', month: 'long' })}</small></div></div>
    <h2>${m.spring ? 'الحين حمل: الماي قوي' : 'الحين فساد: الماي هادي'}</h2><small>${turn ? `يبدأ ${turn.spring ? 'الحمل' : 'الفساد'} ${day(turn.t)}. ` : ''}تقدير من القمر، مو جدول مد وجزر.</small>
    <div class="tide" role="img" aria-label="قوة الماي لأربعة عشر يوم">${days.map((x, i) => `<div class="${x.spring ? 'sp' : ''} ${i ? '' : 'now'}"><i style="height:${Math.round(14 + x.pull * 66)}px"></i>${new Date(x.t).getDate()}</div>`).join('')}</div>
    <h2>القبلة</h2><div class="moonrow"><div><b class="ltr">${deg(show(q.brg))}</b><small>${wind(q.brg)}، وعلامتها المربع على البوصلة. تبعد ${distT(q.d)}.</small></div></div>`;
}

/* ---------- settings ---------- */
const LOOK = { tac: ['عسكري', '#0e110b', '#e6ecd9', '#ff9a2e'], gold: ['أسود وذهبي', '#080706', '#e0b65c', '#f6ecd8'], sport: ['رياضي للشمس', '#ffffff', '#10130f', '#e03a00'] };
const sw = (act, on, t, s) => `<button class="row" role="switch" aria-checked="${!!on}" data-act="${act}"><span class="t"><b>${t}</b><small style="-webkit-line-clamp:3">${s}</small></span><span class="sw"></span></button>`;
function more() {
  const ios = /iPhone|iPad/.test(navigator.userAgent), app = N || navigator.standalone || matchMedia('(display-mode:standalone)').matches;
  $('#v-more').innerHTML = `<h1>الإعدادات</h1>${app ? '' : `<div class="found yes"><b>ثبّته على الشاشة الرئيسية</b><p><small>${ios ? 'من سفاري: زر المشاركة، بعدين "إضافة إلى الشاشة الرئيسية". بدونها الآيفون ممكن يمسح مواقعك إذا ما فتحته أسبوع.' : 'من قائمة المتصفح اختر "تثبيت التطبيق". يفتح بعدها مثل أي تطبيق وبدون نت.'}</small></p></div>`}
    <h2>شكل البوصلة</h2><div class="looks">${Object.entries(LOOK).map(([k, [n, b, i, g]]) => `<button data-act="theme" data-v="${k}" aria-pressed="${S.theme === k}"><svg viewBox="-50 -50 100 100"><circle r="46" fill="${b}" stroke="${i}" stroke-width="3"/>${around(12, a => tick(a, a % 90 ? 36 : 30, 41, a % 90 ? 2 : 5, i))}<path d="M0-26 10 8 0 2-10 8z" fill="${g}"/></svg>${n}</button>`).join('')}</div>
    <h2>التنبيه والاتجاه</h2><label class="f">نبّهني قبل الهدف بـ</label><div class="chips wrap">${[50, 100, 200, 500, 1000].map(r => `<button class="chip" data-act="radius" data-v="${r}" aria-pressed="${S.radius === r}">${r < 1000 ? r + ' متر' : '1 كم'}</button>`).join('')}</div>
    ${sw('sound', S.sound, 'صوت مع التنبيه', ios ? 'الآيفون ما يسمح للمواقع تهز الجهاز، فالتنبيه صوت ووميض.' : 'اهتزاز ووميض، ومعهم صوت.')}
    ${sw('ride', S.ride, 'اتبع الـ GPS وأنا أمشي', 'فوق 18 كم/س الاتجاه يجي من حركتك، لأن حديد السيارة والطراد يخرب البوصلة.')}
    ${sw('mag', S.mag, 'شمال مغناطيسي', `للي يمشي على بوصلة عادية. ${declAt ? `الفرق بمكانك ${Math.abs(decl).toFixed(1)}° ${decl >= 0 ? 'شرق' : 'غرب'}.` : 'الافتراضي الشمال الحقيقي، مثل الخريطة.'}`)}
    <h2>نسخة احتياطية</h2><small>مواقعك محفوظة بجهازك بس. صدّرها لملف واحفظه بالملفات أو دزه لنفسك.</small><div class="two"><button class="primary" data-act="export">تصدير</button><button class="second" data-act="import">استرجاع</button></div>
    <p style="margin-top:28px"><small>للملاحة المساعدة، مو بديل عن الخرائط البحرية الرسمية. خل معك وسيلة ثانية دايماً.<br>نسخة 3${N ? '، تطبيق أندرويد' : ''}</small></p>`;
}
async function exportAll() {
  if (track) await storeTrack(); const d = new Date(), n = `bosla-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  const text = JSON.stringify({ app: 'bosla', v: 1, t: +d, places, tracks }), f = new File([text], n, { type: 'application/json' });
  if (N) return N.save(n, text);
  if (/iPhone|iPad|Android/.test(navigator.userAgent) && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = n; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); toast(`تصدّر ${places.length} موقع`);
}
const okPt = (a, o) => Number.isFinite(a) && Number.isFinite(o) && Math.abs(a) <= 90 && Math.abs(o) <= 180, str = (s, n) => String(s ?? '').slice(0, n), idOk = s => /^[a-z0-9]{6,24}$/.test(s) ? s : uid();
async function importAll(file) {
  let j; try { j = JSON.parse(await file.text()); if (j.app !== 'bosla' || !Array.isArray(j.places)) throw 0; } catch { return toast('هذا الملف مو نسخة احتياطية من البوصلة.'); }
  const have = new Set(places.map(w => w.id)), ht = new Set(tracks.map(t => t.id)); if (track) ht.add(track.id);
  const w = j.places.filter(x => x && okPt(x.lat, x.lng) && !have.has(x.id)).map(x => ({ id: idOk(x.id), t: +x.t || Date.now(), name: str(x.name, 60) || 'موقع', note: str(x.note, 600), cat: Object.hasOwn(CATS, x.cat) ? x.cat : 'pin', lat: x.lat, lng: x.lng }));
  const t = (Array.isArray(j.tracks) ? j.tracks : []).filter(x => x && !ht.has(x.id) && Array.isArray(x.pts) && x.pts.length > 1 && x.pts.every(q => Array.isArray(q) && okPt(q[0], q[1]))).map(x => ({ id: idOk(x.id), t: +x.t || Date.now(), name: str(x.name, 60) || 'مسار', pts: x.pts.map(q => [q[0], q[1], +q[2] || 0]), m: Geo.length(x.pts) }));
  places = [...places, ...w]; savePlaces(); for (const x of t) await BMap.Store.put('tracks', x).catch(() => {}); tracks = [...tracks, ...t].sort((a, b) => b.t - a.t);
  toast(w.length || t.length ? `رجع ${w.length} موقع و${t.length} مسار` : 'كل اللي بالملف موجود عندك.');
}

/* ---------- the Android app: what its service and widget need, and what they send back ---------- */
let table = [], tableFor = '';
function tell() {
  const p = here(), c = getComputedStyle(document.documentElement), col = k => c.getPropertyValue('--' + k).trim(), m0 = midnight(Date.now());
  if (p && tableFor !== m0 + p.lat.toFixed(1) + p.lng.toFixed(1)) {   // a month of sunsets and tides, so the widget needs no sums
    tableFor = m0 + p.lat.toFixed(1) + p.lng.toFixed(1);
    table = Array.from({ length: 30 }, (_, i) => { const d = midnight(m0 + i * 864e5 + 432e5), s = Geo.skyDay(d, p.lat, p.lng).sun; return { d, rise: s.rise || 0, set: s.set || 0, spring: Geo.moonInfo(d + 432e5).spring }; });
  }
  const end = S.back && S.back.pts.at(-1), g = S.back ? { name: S.back.name, lat: end[0], lng: end[1], back: true } : S.goal && goal()?.at;
  N.sync(JSON.stringify({ goal: g ? { name: S.back ? g.name : goal().name, lat: g.lat, lng: g.lng, back: !!S.back } : null, rec: S.rec, radius: S.radius, sea: S.sea, sound: S.sound, turn: S.mag ? decl : 0, days: table, at: pos && { lat: pos.lat, lng: pos.lng, t: Math.round(pos.t) }, col: { bg: col('bg'), ink: col('ink'), dim: col('dim'), go: col('go'), goink: col('goink') }, light: S.theme === 'sport' && !S.night }));
}
window.boslaTurn = (a, free, poor) => { mag = a; badMag = false; if (free != null) { gyro = free; gyroAt = performance.now(); magnet(a); } badMag = badMag || poor; if (!$('#start').hidden) started(); wake(); };
window.boslaBack = () => { if (job) return true; if (dlg.open) { closeSheet(); return true; } if (S.tab !== 'compass') { tab('compass'); return true; } return false; };
window.boslaDo = async () => {   // the widget's and the icon's buttons, and "stop" in the notification
  if (!ready) return;
  if (N.stopped()) { S.goal = S.back = null; if (track) await endRecord(); keep(); paint(); awake(); }
  if (track) { pull(); paint(); }
  const a = N.action(); if (!a) return; closeSheet();
  if (a === 'save') { tab('compass'); ACT.savehere(); } else if (a === 'radar') { S.kind = 'radar'; tab('map'); } else if (a === 'places') tab('places'); else tab('compass');
};
let ready = false;

/* ---------- toast, tabs, looks ---------- */
let tt; function toast(s, undo, ms = 4000) { const el = $('#toast'), host = dlg.open ? dlg : document.body; if (el.parentNode !== host) host.append(el); el.innerHTML = `<span>${esc(s)}</span>${undo ? '<button>تراجع</button>' : ''}`; if (undo) el.lastChild.onclick = () => { undo(); el.classList.remove('on'); }; el.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('on'), undo ? 7000 : ms); }
function tab(t) {
  S.tab = t; keep(); $$('.view').forEach(v => { v.hidden = v.id !== 'v-' + t; }); $$('nav button').forEach(b => b.dataset.tab === t ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (t === 'map') openMap(); else if (t === 'sky') sky(); else if (t === 'more') more(); else paint(); wake();
}
function look() {
  const r = document.documentElement; r.dataset.theme = S.theme; r.toggleAttribute('data-night', S.night); $('#night').setAttribute('aria-pressed', S.night); colors = null;
  $$('[data-act=mode]').forEach(b => b.setAttribute('aria-pressed', (b.dataset.v === 'sea') === S.sea)); $('meta[name=theme-color]').content = getComputedStyle(r).getPropertyValue('--bg').trim(); face();
}
const again = () => { look(); restyle(); tab(S.tab); };

/* ---------- every button ---------- */
const ACT = {
  start: () => start(true), night() { S.night = !S.night; again(); }, mode(b) { const sea = b.dataset.v === 'sea'; if (S.sea !== sea) { S.sea = sea; again(); } }, tab: b => tab(b.dataset.v), close: closeSheet,
  here() { if (!S.started || gpsErr) return start(true); const p = here(); p ? share({ lat: p.lat, lng: p.lng, name: 'موقعي' }) : toast('للحين ندوّر إشارة الـ GPS. اطلع بمكان مفتوح.'); },
  savehere() {
    if (!S.started || watch == null) start(true); if (!pos || Date.now() - pos.t > 30000) { wantSave = Date.now(); return toast('ننتظر إشارة الـ GPS، وينحفظ موقعك أول ما توصل.', null, 8000); }
    const w = add({ lat: pos.lat, lng: pos.lng, name: nextName(), cat: S.sea ? 'hook' : 'pin' }); navigator.vibrate?.(60); edit(w, 'انحفظ موقعك'); if (pos.acc > 30) toast(`انحفظ، بس الدقة ${Math.round(pos.acc)} متر.`);
  },
  rec() { if (!track) return record(); cur = track; sheet('دربي', `<p>مشيت ${distT(track.m || 0)}، والتسجيل شغال.</p><button class="primary wide" data-act="back">ارجع على نفس دربي</button><div class="two"><button class="second" data-act="endrec">وقّف واحفظ</button><button class="second" data-act="seerec">على الخريطة</button></div>`); },
  endrec: endRecord, seerec() { closeSheet(); tab('map'); ACT.center(); }, back: () => goBack(cur), stopgoal: stopGoal,
  add: adding, open: b => details(places.find(w => w.id === b.dataset.v)), cat(b) { cat = b.dataset.v; list(); }, go: () => goTo(cur), share: () => share(cur), edit: () => edit(cur), onmap() { const w = cur; closeSheet(); S.kind = 'map'; S.view = { lat: w.lat, lng: w.lng, zoom: 13 }; follow = false; tab('map'); BMap.map?.jumpTo({ center: [w.lng, w.lat], zoom: 13 }); },
  del() { const w = cur, i = places.indexOf(w), g = S.goal; places.splice(i, 1); if (g?.id === w.id) S.goal = null; keep(); closeSheet(); savePlaces(); toast(`انحذف ${w.name}`, () => { places.splice(i, 0, w); S.goal = S.goal || g; keep(); savePlaces(); }); },
  savepoint() { const w = add({ lat: cur.lat, lng: cur.lng, name: nextName(), cat: S.sea ? 'hook' : 'pin' }); edit(w, 'انحفظت النقطة'); },
  pick(b) { $$('#pick .chip').forEach(x => x.setAttribute('aria-pressed', x === b)); }, how(b) { mode = b.dataset.v; $$('[data-act=how]').forEach(x => x.setAttribute('aria-pressed', x === b)); $('#how').innerHTML = how(); found(true); $('#how input, #how textarea').focus(); },
  hemi(b) { [b.dataset.v, b.dataset.o] = [b.dataset.o, b.dataset.v]; b.textContent = b.dataset.v; found(true); },
  async paste() { try { $('#paste').value = N ? N.paste() : await navigator.clipboard.readText(); found(true); } catch { $('#paste').focus(); toast('اضغط مطوّل داخل المربع واختر لصق.'); } },
  swap() { if (Math.abs(draft.lng) > 90) return toast('ما تنقلب: خط العرض ما يتعدى 90.'); draft = { lat: draft.lng, lng: draft.lat }; found(); },
  saveadd() { const w = add({ ...draft, ...fields() }); closeSheet(); toast(`انحفظ ${w.name}`); }, goadd() { goTo(add({ ...draft, ...fields() })); },
  saveedit() { Object.assign(cur, fields(), draft); if (S.goal?.id === cur.id) Object.assign(S.goal, { name: cur.name, ...draft }); keep(); closeSheet(); savePlaces(); },
  fmt(b) { S.fmt = b.dataset.v; keep(); const y = dlg.scrollTop; share(cur); dlg.scrollTop = y; paint(); }, copy: () => copy(share.text()), sys: () => N ? N.share(share.text()) : navigator.share({ text: share.text() }).catch(() => {}),
  mapkind(b) { S.kind = b.dataset.v; keep(); openMap(); }, sat() { S.sat = !S.sat; keep(); restyle(); paint(); }, north() { S.up = !S.up; keep(); if (S.up) { follow = true; if (smooth == null) toast('شغّل البوصلة عشان تدور الخريطة معك.'); } else BMap.map?.easeTo({ bearing: 0 }); paint(); mapTurn(); },
  center() { const p = here(); if (!p) return start(true); follow = true; BMap.map?.easeTo({ center: [p.lng, p.lat], zoom: Math.max(13, BMap.map.getZoom()) }); },
  zin() { if (S.kind === 'radar') { S.range = Math.max(0, S.range - 1); keep(); drawRadar(); } else BMap.map?.zoomIn(); }, zout() { if (S.kind === 'radar') { S.range = Math.min(BMap.ranges(S.sea).length - 1, S.range + 1); keep(); drawRadar(); } else BMap.map?.zoomOut(); },
  area: areaSheet, savearea: saveArea, stoparea: () => job?.abort(), showarea(b) { const a = areas.find(x => x.id === b.dataset.v); closeSheet(); BMap.map.fitBounds([[a.box[0], a.box[1]], [a.box[2], a.box[3]]], { animate: false }); if (a.sat !== S.sat) ACT.sat(); },
  delarea(b) { if (b.dataset.sure) { const a = areas.find(x => x.id === b.dataset.v); areas = areas.filter(x => x !== a); write('areas', areas); BMap.dropArea(a, areas).catch(() => {}); areaSheet(); paint(); } else { b.dataset.sure = 1; b.textContent = 'متأكد؟'; } },
  track: b => trackSheet(tracks.find(t => t.id === b.dataset.v)), hidetrack() { shown = null; paint(); }, showtrack() { shown = cur; closeSheet(); S.kind = 'map'; follow = false; const la = cur.pts.map(p => p[0]), lo = cur.pts.map(p => p[1]), b = [[Math.min(...lo), Math.min(...la)], [Math.max(...lo), Math.max(...la)]]; tab('map'); openMap().then(() => BMap.map?.fitBounds(b, { padding: 70, maxZoom: 16, animate: false })); },
  deltrack() { const t = cur; tracks = tracks.filter(x => x !== t); if (shown === t) shown = null; BMap.Store.del('tracks', t.id); closeSheet(); list(); toast(`انحذف ${t.name}`, () => { tracks.push(t); tracks.sort((a, b) => b.t - a.t); BMap.Store.put('tracks', t); paint(); }); },
  theme(b) { S.theme = b.dataset.v; again(); }, radius(b) { S.radius = +b.dataset.v; armed = true; keep(); more(); }, sound() { S.sound = !S.sound; keep(); if (S.sound) beep(1); more(); }, ride() { S.ride = !S.ride; keep(); more(); }, mag() { S.mag = !S.mag; keep(); marks(); more(); }, export: exportAll, import: () => $('#file').click()
};
document.addEventListener('click', e => { if (e.target === dlg && !job) return closeSheet(); const b = e.target.closest('[data-act],[data-tab]'); if (!b) return; b.dataset.tab ? tab(b.dataset.tab) : ACT[b.dataset.act](b); });
document.addEventListener('input', e => { if (e.target.id === 'find') list(); else if (e.target.id === 'paste' || e.target.dataset.c) found(true); });
dlg.addEventListener('cancel', e => { if (job) e.preventDefault(); });
$('#file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) importAll(f); });
addEventListener('resize', () => S.tab === 'map' && paint()); addEventListener('online', paint); addEventListener('offline', paint); addEventListener('pagehide', () => { keep(); storeTrack(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { keep(); if (N) tell(); storeTrack(); } else { if (N) boslaDo(); wake(); paint(); awake(); if (S.tab === 'sky') sky(); } });
setInterval(() => { if (document.hidden) return; gps(); if (S.tab === 'compass') needle(); else arrows(); }, 400);
setInterval(() => { if (document.hidden) return; marks(); if (S.tab === 'sky') sky(); }, 6e4);

(async () => {
  look(); tab(S.tab); if (S.started) { start(false); }
  try { tracks = (await BMap.Store.all('tracks')).sort((a, b) => b.t - a.t); track = tracks.find(t => t.id === S.rec) || null; if (!track) S.rec = null; tracks = tracks.filter(t => t !== track && t.pts.length > 1); } catch { S.rec = null; }
  ready = true; paint(); awake(); if (N) { tell(); boslaDo(); return; }
  const sw = navigator.serviceWorker; if (sw?.controller) sw.addEventListener('controllerchange', () => { if (!dlg.open && performance.now() < 20000) location.reload(); }, { once: true });   // a new version: take it at once
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
})();
