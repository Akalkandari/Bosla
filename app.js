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

const S = Object.assign({ theme: 'tac', night: false, sea: false, mag: false, radius: 100, sound: true, ride: true, fmt: 'ddm', tab: 'compass', kind: 'map', sat: false, up: false, range: 4, goal: null, rec: null, back: null, route: null, anchor: null, home: null, risk: true, riskR: 200, voice: false, sos: '', view: { lat: 29.2, lng: 47.9, zoom: 7.5 }, last: null, started: false }, read('s', {}));
const keep = () => { write('s', S); if (N) { clearTimeout(keep.t); keep.t = setTimeout(tell, 300); } };
let places = read('wp', []), areas = read('areas', []), routes = read('routes', []), catches = read('log', []), tracks = [], track = null, shown = null;   // track: being recorded; shown: an old one on the map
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
  pos = p; gpsErr = ''; S.last = { lat: p.lat, lng: p.lng, t: Math.round(t) };
  if (!declAt || Math.abs(declAt.lat - p.lat) + Math.abs(declAt.lng - p.lng) > .1) { declAt = S.last; decl = Geo.declination(p.lat, p.lng); marks(); }
  if (!old) { keep(); marks(); }
  log(p); steer(p); lookout(p); paint(); wake();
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
  if (S.route) { const r = S.route, w = r.stops[r.i]; return { ...Geo.inv(p, w), name: w.name, at: w, route: `${r.i + 1} من ${r.stops.length}`, more: r.stops.slice(r.i) }; }
  if (!S.goal) return null; const w = places.find(x => x.id === S.goal.id) || S.goal; return { ...Geo.inv(p, w), name: w.name, at: w, id: w.id };
}
const aim = o => { Object.assign(S, { goal: null, back: null, route: null }, o); shown = null; armed = true; told.k = ''; keep(); };   // one target at a time
function goTo(w) { aim({ goal: { id: w.id, name: w.name, lat: w.lat, lng: w.lng } }); closeSheet(); tab('compass'); if (!S.started) toast('شغّل البوصلة والـ GPS عشان يبدأ التوجيه.'); awake(); }
function goBack(t) {
  const pts = Geo.simplify(t.pts.map(p => [p[0], p[1]])).reverse(); if (pts.length < 2) return toast('الدرب للحين قصير.');
  let i = 0; if (pos) { let b = Infinity; pts.forEach((q, k) => { const d = Geo.inv(pos, { lat: q[0], lng: q[1] }).d; if (d < b) { b = d; i = k; } }); }
  aim({ back: { name: 'خط العودة', pts, i } }); closeSheet(); tab('compass'); awake();
}
function stopGoal() { aim({}); paint(); awake(); }
function steer(p) {
  const r = S.back;
  if (r) { const P = k => ({ lat: r.pts[k][0], lng: r.pts[k][1] }), i0 = r.i; while (r.i < r.pts.length - 1 && (Geo.inv(p, P(r.i)).d < Math.max(20, Math.min(p.acc, 40)) || Geo.inv(p, P(r.i + 1)).d < Geo.inv(P(r.i), P(r.i + 1)).d)) r.i++; if (r.i !== i0) keep(); }
  const g = goal(); if (!g) return;
  if (g.d <= S.radius && armed && p.acc < Math.max(60, S.radius)) {
    const r = S.route, next = r && r.stops[r.i + 1]; armed = false; told.k = next ? '' : told.k;
    alertUser(next ? `وصلت ${g.name}. الجاي ${next.name}` : `قربت من ${g.name}: باقي ${distT(g.d)}`); if (next) nextStop();
  }
  else if (g.d > S.radius * 1.5) armed = true;
}
function lookout(p) {
  const a = S.anchor; if (a) { const d = Geo.inv(a, p).d; if (guard.hit(d, a.r, p.acc, Date.now())) dragged(d); const e = siren && $('#afar'); if (e) e.textContent = distT(d); }
  risky(p); homeward(); const g = goal(); if (g) guide(g);
}
function flash() { document.body.animate?.(['invert(1)', 'none', 'invert(1)', 'none'].map(filter => ({ filter, easing: 'steps(1)' })), { duration: matchMedia('(prefers-reduced-motion:reduce)').matches ? 1 : 900 }); }
let ac;
function beep(n) {
  try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); for (let i = 0; i < n; i++) { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * .32; o.frequency.value = 1180; o.connect(g).connect(ac.destination); g.gain.setValueAtTime(.5, t); g.gain.exponentialRampToValueAtTime(.001, t + .26); o.start(t); o.stop(t + .28); } } catch { /* no sound here */ }
}
let lock;
async function awake() {   // the screen stays on while it matters: a sleeping phone stops the GPS
  const want = !document.hidden && (S.goal || S.back || S.route || S.rec || S.anchor); if (N) return N.keepOn(!!want && !!(S.goal || S.back || S.route || S.rec));   // there the anchor is watched with the screen off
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

/* ---------- emergency ---------- */
const tel = s => String(s || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^\d+]/g, '').replace(/^00/, '+').slice(0, 16);
function sos() {
  const p = here(), fresh = pos && Date.now() - pos.t < 60000; if (!S.started) start(true);
  if (!p) return sheet('طوارئ', `<p>للحين ما عندنا موقعك. اطلع بمكان مفتوح وافتحها مرة ثانية.</p><a class="primary wide" href="tel:112">اتصل 112</a>`);
  const when = new Date(p.t || pos?.t || Date.now()), text = ['أحتاج مساعدة. هذا موقعي:', Geo.format(p, 'ddm'), Geo.format(p, 'link'), fresh ? `الدقة ${Math.round(pos.acc)} متر، الساعة ${clock(when)}` : p.t ? `آخر موقع معروف، ${day(when, { day: 'numeric', month: 'long' })} الساعة ${clock(when)}` : 'آخر موقع معروف'].join('\n'), q = encodeURIComponent(text), to = tel(S.sos);
  sos.text = text;
  sheet('طوارئ', `<div class="found ${fresh ? 'yes' : ''}"><b class="ltr" style="display:block;text-align:right;font-size:19px">${esc(Geo.format(p, 'ddm'))}</b><small>${fresh ? `الدقة ${Math.round(pos.acc)} متر` : 'هذا آخر موقع معروف. ننتظر إشارة جديدة.'}</small></div>
    <a class="primary wide" href="sms:${to}?body=${q}">رسالة SMS${to ? ' لرقم الطوارئ' : ''}</a><small style="display:block;margin:6px 0 12px">تمشي بدون نت، بس تحتاج تغطية شبكة.</small>
    <div class="two"><a class="second" target="_blank" rel="noopener" href="https://wa.me/${to.replace('+', '')}?text=${q}">واتساب</a><button class="second" data-act="soscopy">نسخ</button></div>
    <div class="two"><a class="second danger" href="tel:112">اتصل 112</a>${to ? `<a class="second" href="tel:${to}">اتصل بالرقم</a>` : '<span></span>'}</div>
    <label class="f" for="sosto">رقم اللي توصله الرسالة (مع 965)</label><input id="sosto" type="tel" dir="ltr" placeholder="+965" value="${esc(S.sos || '')}" autocomplete="off">`);
}

/* ---------- the tools sheet, and the line on the compass that says what is on ---------- */
const TI = { anchor: '<circle cx="12" cy="5" r="2.2"/><path d="M12 7.2V20M8 10.500h8M4.5 13.500c.5 4 3.5 6.5 7.5 6.500s7-2.5 7.5-6.5"/>', home: CATS.home[1], route: '<circle cx="5.5" cy="18" r="2.3"/><circle cx="18.5" cy="6" r="2.3"/><path d="M7.8 18H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.5" transform="translate(0 1)"/>', log: CATS.fish[1], voice: '<path d="M4 9.500v5h3.500L12 19V5L7.5 9.500zM15.5 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>', measure: '<path d="M3 16 16 3l5 5L8 21zM7 12l2 2M10 9l3 3M13 6l2 2"/>' };
function onNow() {   // short words for everything that is watching now
  const o = [], p = here(); if (S.anchor) o.push(`المخطاف: ${p ? distT(Geo.inv(S.anchor, p).d) : '—'} من ${S.anchor.r}`); const h = homeBy(); if (h) o.push(h.late ? `متأخر على الرجعة` : `تحرّك قبل ${clock(h.by)}`); return o;
}
const toolRow = (act, ic, t, s, on) => `<button class="row ${on ? 'on' : ''}" data-act="${act}"><span class="ic">${svg(TI[ic])}</span><span class="t"><b>${t}</b><small style="-webkit-line-clamp:2">${s}</small></span></button>`;
function tools() {
  const h = homeBy(), p = here();
  sheet('أدوات', toolRow('anchor', 'anchor', 'حارس المخطاف', S.anchor ? `شغال. بعدك عنه ${p ? distT(Geo.inv(S.anchor, p).d) : '—'} من ${S.anchor.r} متر` : 'يرن عليك إذا انسحب الطراد', S.anchor) +
    toolRow('homeward', 'home', 'الرجعة قبل الغروب', h ? `${esc(S.home.name)}: تحرّك قبل ${clock(h.by)}` : 'ينبهك متى تتحرك عشان توصل بالنور', h) + toolRow('routes', 'route', 'رحلة بأكثر من نقطة', S.route ? `${esc(S.route.name)}: ${S.route.i + 1} من ${S.route.stops.length}` : 'رتب مواقعك ويوجهك وحدة ورا الثانية', S.route) +
    toolRow('log', 'log', 'سجل الصيد', catches.length ? `${catches.length} صيدة مسجلة` : 'صورة ونوع السمك والعمق مع حالة الماي') + toolRow('measure', 'measure', 'قياس على الخريطة', 'مسافة بين نقاط أو مساحة') +
    sw('voice', S.voice, 'توجيه بالصوت', 'يقول لك لف يمين وكم باقي، والتطبيق مفتوح على الشاشة.'));
}

/* anchor */
const guard = new Trip.Anchor(); let siren = 0;
function anchorSheet() {
  const a = S.anchor, r = a?.r || S.anchorR || 40;
  sheet('حارس المخطاف', `<p>${a ? `المخطاف نازل من ${clock(a.t)}.` : 'نزّل المخطاف، وخل الطراد يستقر، وبعدها شغله.'}</p><label class="f">يرن إذا بعدت أكثر من</label><div class="chips wrap">${[20, 30, 40, 60, 80, 120].map(x => `<button class="chip" data-act="anchorr" data-v="${x}" aria-pressed="${r === x}">${x} متر</button>`).join('')}</div>
    <small>اختر أطول من الحبل بشوي، لأن الطراد يدور حول المخطاف. ${N ? 'يشتغل والشاشة مقفلة. ارفع صوت المنبه، وخل الجوال على الشاحن.' : 'خل الشاشة شغالة والصوت عالي. تطبيق الأندرويد يشتغل والشاشة مقفلة.'}</small>
    ${a ? '<button class="second wide danger" style="margin-top:14px" data-act="anchoroff">ارفع المخطاف</button>' : '<button class="primary wide" style="margin-top:14px" data-act="anchoron">المخطاف نازل هني</button>'}`);
}
function dragged(d) {
  if (siren) return; siren = setInterval(() => { if (!N) { beep(4); navigator.vibrate?.([700, 200, 700]); } }, 2500); if (!N) beep(4); flash();
  sheet('المخطاف انسحب', `<p style="font-size:19px">بعدت <span id="afar">${distT(d)}</span> عن مكان المخطاف.</p><button class="primary wide" data-act="anchorhush">عرفت، سكّت الصوت</button><button class="second wide" style="margin-top:10px" data-act="anchoroff">ارفع المخطاف</button><small>إذا سكّته وأنت للحين برا الدائرة، يرن مرة ثانية بعد 5 دقايق.</small>`);
}
function quiet() { clearInterval(siren); siren = 0; guard.hush(Date.now()); N?.hush(); }

/* places marked as danger */
const riskOn = new Map();   // id -> already told
const risks = () => S.risk ? places.filter(w => w.cat === 'risk') : [];
function risky(p) {
  for (const w of risks()) { const d = Geo.inv(p, w).d; if (d <= S.riskR && !riskOn.get(w.id) && p.acc < Math.max(60, S.riskR)) { riskOn.set(w.id, 1); alertUser(`انتبه، خطر قريب: ${w.name}. باقي ${distT(d)}`, 4); } else if (d > S.riskR * 1.5) riskOn.delete(w.id); }
}
function alertUser(t, n = 3) { navigator.vibrate?.([400, 150, 400, 150, 600]); if (S.sound) beep(n); if (S.voice) say(t); toast(t, null, 9000); flash(); }

/* home before sunset */
function homeBy() {
  const h = S.home, p = here(); if (!h || !p) return null; if (h.day !== midnight(Date.now())) { S.home = null; keep(); return null; }
  const set = Geo.skyDay(h.day, p.lat, p.lng).sun.set; if (!set) return null; const d = Geo.inv(p, h).d, by = Trip.leaveBy(set, d, h.v, h.spare * 6e4); return { set, d, by, late: Date.now() > by };
}
let homeTold = 0;
function homeward() { const h = homeBy(); if (!h || h.d < 300) return; const s = Date.now() > h.by ? 2 : Date.now() > h.by - 9e5 ? 1 : 0; if (s > homeTold) { homeTold = s; alertUser(s > 1 ? `تحرّك الحين عشان توصل ${S.home.name} قبل الغروب` : `باقي ربع ساعة وتتحرك على ${S.home.name}`); } else if (!s && h.by - Date.now() > 18e5) homeTold = 0; }
function homeSheet() {
  const p = here(), h = S.home, L = places.filter(w => w.cat !== 'risk').sort((a, b) => (/home|boat|car|camp/.test(b.cat) - /home|boat|car|camp/.test(a.cat)) || b.t - a.t).slice(0, 30), sp = S.sea ? [8, 12, 16, 20, 25, 30] : [20, 40, 60, 80, 100], k = S.sea ? NM / 3600 : 1 / 3.6, b = homeBy();
  const v = h ? Math.round(h.v / k) : S.sea ? 16 : 60, near = h && sp.reduce((a, x) => Math.abs(x - v) < Math.abs(a - v) ? x : a) || v, spare = h?.spare ?? 30;
  sheet('الرجعة قبل الغروب', `${b ? `<div class="found yes"><b style="font-size:20px">${b.late ? 'تحرّك الحين' : `تحرّك قبل ${clock(b.by)}`}</b><br><small>${distT(b.d)} عن ${esc(h.name)}، والغروب ${clock(b.set)}</small></div>` : ''}<label class="f">وين ترجع؟</label><div class="chips wrap" id="hw">${p ? `<button class="chip" data-act="one" data-v="" aria-pressed="${!h}">مكاني الحين</button>` : ''}${L.map(w => `<button class="chip" data-act="one" data-v="${w.id}" aria-pressed="${h?.id === w.id}">${icon(w.cat)}${esc(w.name)}</button>`).join('')}</div>
    <label class="f">سرعتك بالعادة (${S.sea ? 'عقدة' : 'كم/س'})</label><div class="chips wrap" id="hv">${sp.map(x => `<button class="chip" data-act="one" data-v="${x}" aria-pressed="${x === near}">${x}</button>`).join('')}</div>
    <label class="f">توصل قبل الغروب بـ</label><div class="chips wrap" id="hs">${[0, 15, 30, 60].map(x => `<button class="chip" data-act="one" data-v="${x}" aria-pressed="${x === spare}">${x ? x + ' دقيقة' : 'على الغروب'}</button>`).join('')}</div>
    <small>نحسب الخط المستقيم ونزيد عليه الخُمس للفات. لهاليوم بس.</small><button class="primary wide" style="margin-top:12px" data-act="homeon">${h ? 'حدّث' : 'شغّل التنبيه'}</button>${h ? '<button class="second wide" style="margin-top:10px" data-act="homeoff">إيقاف</button>' : ''}`);
}

/* a trip of many stops */
let plan = null;
const legs = r => Trip.path(r.stops);
function routesSheet() {
  sheet('رحلاتي', (S.route ? `<div class="found yes"><b>${esc(S.route.name)}</b><br><small>رايح لـ ${esc(S.route.stops[S.route.i].name)}، ${S.route.i + 1} من ${S.route.stops.length}</small></div>` : '') + routes.map(r => `<button class="row" data-act="route" data-v="${r.id}"><span class="ic">${svg(TI.route)}</span><span class="t"><b>${esc(r.name)}</b><small>${r.stops.length} نقاط · ${distT(legs(r))}</small></span></button>`).join('') +
    (places.length > 1 ? `<button class="primary wide" style="margin-top:14px" data-act="newroute">رحلة جديدة</button>` : '<div class="empty">احفظ موقعين أو أكثر أول، وبعدها رتبهم برحلة.</div>'));
}
function planSheet() {
  const y = dlg.scrollTop, name = $('#rname')?.value ?? ''; const sum = plan.map(id => places.find(w => w.id === id)).filter(Boolean);
  sheet('رحلة جديدة', `<small>اضغط المواقع بترتيب مرورك عليها.</small>${places.filter(w => w.cat !== 'risk').map(w => { const i = plan.indexOf(w.id); return `<button class="row ${i < 0 ? '' : 'on'}" data-act="stop" data-v="${w.id}" aria-pressed="${i >= 0}"><span class="ic">${i < 0 ? icon(w.cat) : `<b>${i + 1}</b>`}</span><span class="t"><b>${esc(w.name)}</b><small>${CATS[w.cat][0]}</small></span></button>`; }).join('')}
    <div class="stick">${plan.length > 1 ? `<small>${plan.length} نقاط · ${distT(Trip.path(sum))}</small><input id="rname" maxlength="60" placeholder="${nextRoute()}" value="${esc(name)}" aria-label="اسم الرحلة"><div class="two"><button class="primary" data-act="saveroute">احفظ وابدأ</button><button class="second" data-act="sortroute">رتبها بالأقرب</button></div>` : ''}</div>`); dlg.scrollTop = y;
}
const nextRoute = () => 'رحلة ' + (routes.length + 1), clean = w => ({ name: w.name, lat: w.lat, lng: w.lng });
function routeSheet(r) { cur = r; sheet(r.name, `<small>${distT(legs(r))}</small>${r.stops.map((w, i) => `<div class="row"><span class="ic"><b>${i + 1}</b></span><span class="t"><b>${esc(w.name)}</b></span></div>`).join('')}<button class="primary wide" style="margin-top:14px" data-act="startroute">ابدأ</button><div class="two"><button class="second" data-act="backroute">ابدأ بالعكس</button><button class="second danger" data-act="delroute">حذف</button></div>`); }
function drive(r, stops = r.stops) { aim({ route: { id: r.id, t: Date.now(), name: r.name, stops: stops.map(clean), i: 0 } }); closeSheet(); tab('compass'); if (!S.started) toast('شغّل البوصلة والـ GPS عشان يبدأ التوجيه.'); awake(); }
function nextStop() { const r = S.route; if (r && r.i < r.stops.length - 1) { r.i++; armed = true; keep(); paint(); } }

/* what was caught, where and on what water */
const FISH = ['هامور', 'سبيطي', 'شعم', 'نقرور', 'كنعد', 'زبيدي', 'بياح', 'ميد', 'نويبي', 'شيم', 'حمام', 'بالول'];
const water = t => { const m = Geo.moonInfo(t); return `${m.spring ? 'حمل' : 'فساد'}، ${phase(m.elong)}`; };
const stamp = t => { const d = new Date(t - new Date(t).getTimezoneOffset() * 6e4); return d.toISOString().slice(0, 16); };
let shots = {}, photo = null;   // object URLs of photos already opened; the picture of the form now open
const keepLog = () => write('log', catches);
async function pic(id) { if (!shots[id]) { const b = await BMap.Store.get('photos', id).catch(() => null); if (b) shots[id] = URL.createObjectURL(b); } return shots[id]; }
function fillPics() { $$('img[data-p]').forEach(async i => { const u = await pic(i.dataset.p); if (u) i.src = u; else i.hidden = true; }); }
function logSheet(w = null) {
  cur = w; const L = catches.filter(c => !w || c.wid === w.id).sort((a, b) => b.t - a.t), sum = L.reduce((s, c) => s + (c.n || 1), 0);
  const part = (f, names) => names.map((n, i) => [n, L.filter(c => f(c) === i).reduce((s, c) => s + (c.n || 1), 0)]), sp = part(c => Geo.moonInfo(c.t).spring ? 0 : 1, ['حمل', 'فساد']), hr = part(c => { const h = new Date(c.t).getHours(); return h < 4 || h > 19 ? 3 : h < 10 ? 0 : h < 15 ? 1 : 2; }, ['الصبح', 'الظهر', 'العصر', 'الليل']).sort((a, b) => b[1] - a[1]);
  sheet(w ? `صيد ${w.name}` : 'سجل الصيد', (L.length > 2 ? `<div class="found"><b>${sum} سمكة</b><br><small>${sp[0][0]} ${sp[0][1]}، ${sp[1][0]} ${sp[1][1]}. أكثرها ${hr[0][0]}.</small></div>` : '') +
    (L.map(c => `<button class="row" data-act="catch" data-v="${c.id}">${c.photo ? `<img class="thumb" data-p="${c.id}" alt="">` : `<span class="ic">${svg(TI.log)}</span>`}<span class="t"><b>${esc(c.kind || 'صيدة')}${c.n > 1 ? ` × ${c.n}` : ''}</b><small>${[w ? '' : c.place, day(c.t, { day: 'numeric', month: 'long' }), clock(c.t)].filter(Boolean).map(esc).join(' · ')}</small></span></button>`).join('') || '<div class="empty"><b>ما سجلت شي للحين</b>سجل صيدك، وبعد كم طلعة تعرف متى يشتغل كل محدق.</div>') +
    `<button class="primary wide" style="margin-top:14px" data-act="newcatch">سجل صيدة</button>`); fillPics();
}
function catchForm(c) {   // c: an old one, or null for a new one
  const p = here(), w = cur?.cat ? cur : null, near = !c && !w && p ? places.map(x => ({ x, d: Geo.inv(p, x).d })).filter(q => q.d < 300).sort((a, b) => a.d - b.d)[0]?.x : null, used = [...new Set([...catches.map(x => x.kind).filter(Boolean), ...FISH])];
  catchForm.c = c; catchForm.w = w || near; photo = null;
  sheet(c ? 'تعديل الصيدة' : 'سجل صيدة', `<small>${esc(c ? c.place : (w || near)?.name || 'مكانك الحين')}${c ? ` · ${water(c.t)}${c.tide ? '، ' + esc(c.tide) : ''}` : ''}</small><label class="f" for="ck">النوع</label><input id="ck" list="fish" maxlength="40" value="${esc(c?.kind || '')}" autocomplete="off"><datalist id="fish">${used.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
    <div class="two"><div><label class="f" for="cn">العدد</label><input id="cn" inputmode="numeric" value="${c?.n || 1}"></div><div><label class="f" for="cd">العمق (متر)</label><input id="cd" inputmode="decimal" value="${esc(c?.depth ?? '')}"></div></div>
    <label class="f" for="ct">الوقت</label><input id="ct" type="datetime-local" value="${stamp(c?.t || Date.now())}"><label class="f" for="cw">ملاحظة</label><textarea id="cw" maxlength="400" placeholder="الييم، الخيط، حالة الماي">${esc(c?.note || '')}</textarea>
    <img id="cimg" class="photo" ${c?.photo ? `data-p="${c.id}"` : 'hidden'} alt="صورة الصيدة"><button class="second wide" style="margin-top:12px" data-act="shot">${c?.photo ? 'غيّر الصورة' : 'أضف صورة'}</button>
    <button class="primary wide" style="margin-top:12px" data-act="savecatch">احفظ</button>${c ? '<button class="second wide danger" style="margin-top:10px" data-act="delcatch">حذف</button>' : ''}`); fillPics();
}
async function shrink(f) {
  const b = await createImageBitmap(f), k = Math.min(1, 1280 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(x => x ? ok(x) : no(new Error('blob')), 'image/jpeg', .8));
}
async function saveCatch() {
  const old = catchForm.c, w = catchForm.w, p = here(), t = +new Date($('#ct').value) || Date.now(), lv = seaAt(t), ok = v => Number.isFinite(v) && v >= 0;
  const n = parseInt($('#cn').value), dp = parseFloat($('#cd').value), e = { ...(old || { id: uid(), wid: w?.id || '', place: w?.name || '', lat: w?.lat ?? p?.lat ?? null, lng: w?.lng ?? p?.lng ?? null, photo: false }), t, kind: $('#ck').value.trim(), n: ok(n) && n ? Math.min(n, 999) : 1, depth: ok(dp) ? dp : null, note: $('#cw').value.trim() };
  if (lv) e.tide = lv.up ? 'الماي يزيد' : 'الماي ينزل';
  if (photo) { try { await BMap.Store.put('photos', photo, e.id); e.photo = true; URL.revokeObjectURL(shots[e.id]); delete shots[e.id]; } catch { toast('ذاكرة الجهاز رفضت الصورة. انحفظت الصيدة بدونها.'); } }
  catches = old ? catches.map(c => c.id === old.id ? e : c) : [e, ...catches]; keepLog(); persist(); logSheet(w && places.includes(w) ? w : null);
}

/* ---------- voice ---------- */
function say(t) {
  if (N) return N.say(t); const s = window.speechSynthesis; if (!s) return; const u = new SpeechSynthesisUtterance(t), v = s.getVoices().find(x => /^ar/i.test(x.lang)); u.lang = v?.lang || 'ar-SA'; if (v) u.voice = v; s.cancel(); s.speak(u);
}
const aloud = m => { if (S.sea && m >= 900) { const n = m / NM; return n < .7 ? 'نص ميل بحري' : n < 1.1 ? 'ميل بحري' : `${+n.toFixed(n < 5 ? 1 : 0)} ميل بحري`; } return m >= 950 ? `${+(m / 1000).toFixed(m < 3000 ? 1 : 0)} كيلو` : `${Math.round(m / 10) * 10} متر`; };
let told = { k: '', d: 0, t: 0, off: false };
function guide(g) {
  if (!S.voice || document.hidden) return; const k = (S.route ? S.route.id + S.route.i : S.back ? 'b' : g.id || '') + g.name, now = Date.now(), h = trueHdg(), a = h == null ? 0 : Geo.diff(g.brg, h);
  if (told.k !== k) { told = { k, d: g.d, t: now, off: false }; return say(`${g.name}، باقي ${aloud(g.d)}، اتجاه ${wind(g.brg)}`); }
  const b = Trip.passed(told.d, g.d, S.sea); told.d = g.d; if (b && g.d > S.radius) { told.t = now; return say(`باقي ${aloud(b)}`); }
  if (pos.speed > 1 && h != null && now - told.t > (told.off ? 20000 : 8000)) { const off = Math.abs(a) > 30; if (off || told.off && Math.abs(a) < 12) { say(!off ? 'على الخط' : Math.abs(a) > 140 ? 'لف وارجع، الهدف وراك' : `لف ${a > 0 ? 'يمين' : 'يسار'}`); told.t = now; told.off = off; } }
}

/* ---------- wind, waves and tide ---------- */
let wx = read('wx', null), wxBusy = false, wxErr = '';
const wxPlace = () => { const g = S.wxGoal && goal(); return g ? { ...g.at, name: g.name } : here(); };
let tideT = read('tide', null), tideAt = 0;   // the official table of Kuwait's Meteorological Department, kept for the sea
const port = p => p && tideT?.ports.map(q => ({ ...q, d: Geo.inv(p, q).d })).filter(q => q.d < 15e4).sort((a, b) => a.d - b.d)[0] || null, seaAt = t => { const q = port(here() || S.last); return q && Trip.level(q.v, t); };
async function tideTable(force) {
  if (!navigator.onLine || Date.now() - tideAt < (force ? 5000 : 6e5) || (!force && tideT && Date.now() - tideT.got < 108e5)) return; tideAt = Date.now();
  try {
    const j = await fetch('https://raw.githubusercontent.com/Akalkandari/Bosla/data/tide.json', { credentials: 'omit', signal: AbortSignal.timeout?.(20000) }).then(r => r.ok ? r.json() : Promise.reject(r.status));
    const ports = j.ports.map(q => ({ name: str(q.name, 30), lat: +q.lat, lng: +q.lng, v: q.v.map(x => x.map(Number)).filter(x => x.length === 3 && x.every(Number.isFinite)) })).filter(q => okPt(q.lat, q.lng) && q.v.length > 3); if (!ports.length) throw 0;
    tideT = { got: Date.now(), ports }; write('tide', tideT); if (S.tab === 'sky') sky();
  } catch { /* the one we have stays */ }
}
function tideHtml() {
  const now = Date.now(), p = wxPlace(), q = port(p), m0 = midnight(now), head = '<h2>المد والجزر</h2>', by = '<a href="https://www.met.gov.kw/Forecasts/marine.php?lang=arb" target="_blank" rel="noopener">الأرصاد الجوية الكويتية</a>'; if (p && tideT && !q) return '';   // no official table for that sea
  const L = q && Trip.level(q.v, now); if (!L) return head + `<small>${tideT ? 'الجدول المحفوظ خلص. افتح التطبيق وأنت بالنت ويجينا جدول جديد من' : 'افتح التطبيق وأنت بالنت مرة، وينحفظ جدول خمس أيام من'} ${by}.</small>`;
  const end = Math.min(m0 + 1728e5, q.v.at(-1)[0]), hs = q.v.map(x => x[1]), lo = Math.min(...hs), hi = Math.max(...hs), X = t => 350 - (t - m0) / 1728e5 * 340, Y = h => 82 - (h - lo) / (hi - lo) * 66, pts = [];
  for (let t = m0; t <= end; t += 12e5) { const l = Trip.level(q.v, t); if (l) pts.push(`${X(t).toFixed(1)} ${Y(l.h).toFixed(1)}`); }
  const days = []; for (let k = 0; k < 5; k++) { const d = m0 + k * 864e5, v = q.v.filter(x => x[0] >= d && x[0] < d + 864e5); if (v.length) days.push(`<small class="tday">${k ? k > 1 ? day(d) : 'باجر' : 'اليوم'}</small><div class="tides">${v.map(x => `<div class="${x[2] ? 'hi' : ''}"><small>${x[2] ? 'مد' : 'جزر'}</small><b>${clock(x[0])}</b><small>${x[1].toFixed(1)} م</small></div>`).join('')}</div>`); }
  return `<h2>${L.up ? 'الماي يزيد' : 'الماي ينزل'} لين ${clock(L.next[0])}</h2><small>ميناء ${esc(q.name)}، الجدول الرسمي من ${by}</small><svg class="arc" viewBox="0 0 360 92" role="img" aria-label="مستوى الماي ليومين"><path d="M${pts.join('L')}" fill="none" stroke="var(--go)" stroke-width="3.5" stroke-linejoin="round"/><path d="M180 8V88" stroke="var(--line)" stroke-width="1.5" stroke-dasharray="3 4"/><circle cx="${X(now).toFixed(1)}" cy="${Y(L.h).toFixed(1)}" r="7" fill="var(--bg)" stroke="var(--go)" stroke-width="3"/></svg>${days.join('')}<small style="display:block;margin-top:10px">الأوقات والارتفاع مثل ما نشرتها الأرصاد. الهوا القوي يقدّم ويأخّر الماي عن الجدول.</small>`;
}
async function weather(force) {
  const p = wxPlace(); if (!p || wxBusy || !navigator.onLine) return; if (!force && wx && Date.now() - wx.at < 108e5 && Geo.inv(p, wx).d < 15000) return;
  wxBusy = true; wxErr = ''; if (S.tab === 'sky') sky(); const at = `latitude=${p.lat.toFixed(2)}&longitude=${p.lng.toFixed(2)}&timezone=auto&timeformat=unixtime&forecast_days=7&hourly=`, get = u => fetch(u, { credentials: 'omit', signal: AbortSignal.timeout?.(20000) }).then(r => r.ok ? r.json() : Promise.reject(r.status)).then(j => j.hourly);
  const [a, s] = await Promise.allSettled([get(`https://api.open-meteo.com/v1/forecast?${at}wind_speed_10m,wind_gusts_10m,wind_direction_10m,temperature_2m`), get(`https://marine-api.open-meteo.com/v1/marine?${at}wave_height`)]), A = a.value, M = s.value;
  wxBusy = false; if (A || M) {
    const t = (A || M).time.map(x => x * 1000), fit = (o, k) => { if (!o?.[k] || o[k].every(x => x == null)) return null; const m = new Map(o.time.map((x, i) => [x * 1000, o[k][i]])); return t.map(x => m.get(x) ?? null); };
    wx = { at: Date.now(), lat: p.lat, lng: p.lng, name: p.name || '', t, wind: fit(A, 'wind_speed_10m'), gust: fit(A, 'wind_gusts_10m'), dir: fit(A, 'wind_direction_10m'), temp: fit(A, 'temperature_2m'), wave: fit(M, 'wave_height') }; write('wx', wx);
  } else wxErr = 'ما قدرنا نجيب الطقس الحين. جرّب بعد شوي.';
  if (S.tab === 'sky') sky();
}
function weatherHtml() {
  const now = Date.now(), g = goal(), head = `<div class="top" style="margin:26px 0 6px"><h2 style="margin:0">الطقس والبحر</h2><button class="chip" data-act="wx" ${wxBusy ? 'disabled' : ''}>${wxBusy ? 'نجيبه' : 'حدّث'}</button></div>` + (g && !S.back ? `<div class="chips"><button class="chip" data-act="wxat" data-v="" aria-pressed="${!S.wxGoal}">مكاني</button><button class="chip" data-act="wxat" data-v="1" aria-pressed="${!!S.wxGoal}">${esc(g.name)}</button></div>` : '');
  const i = wx ? wx.t.findIndex(x => x > now) - 1 : -1; if (!wx || i < 0) return head + `<small>${wxErr || (navigator.onLine ? 'حدّثه وأنت بالنت، وينحفظ لأسبوع تشوفه بدون نت.' : 'يحتاج نت مرة وحدة، وبعدها ينحفظ لأسبوع.')}</small>`;
  const kt = v => v == null ? '—' : Math.round(S.sea ? v / 1.852 : v), u = S.sea ? 'عقدة' : 'كم/س', blow = d => d == null ? '' : `<svg viewBox="0 0 24 24" style="transform:rotate(${d + 180}deg)"><path d="M12 3 18 20l-6-4-6 4z" fill="currentColor"/></svg>`, far = Geo.inv(wxPlace() || wx, wx).d, old = now - wx.at;
  const cols = []; for (let k = i; k < Math.min(i + 49, wx.t.length); k += 3) cols.push(`<div><small>${k === i ? 'الحين' : new Date(wx.t[k]).getHours() < 3 ? day(wx.t[k], { weekday: 'short' }) : clock(wx.t[k])}</small>${blow(wx.dir?.[k])}<b>${kt(wx.wind?.[k])}</b><small>${wx.gust ? 'هبة ' + kt(wx.gust[k]) : ''}</small>${wx.wave ? `<b class="wv">${wx.wave[k] == null ? '—' : wx.wave[k].toFixed(1)}</b>` : ''}</div>`);
  return `${head}<small>${wxErr || `${wx.name && S.wxGoal ? esc(wx.name) + ' · ' : ''}${far > 15000 ? `لمكان يبعد ${distT(far)} · ` : ''}${old > 216e5 ? `قديم، من ${span(old)}` : `آخر تحديث ${clock(wx.at)}`}`}</small>
    <div class="nums" style="margin-top:8px"><div><small>الهوا ${wx.dir?.[i] != null ? wind(wx.dir[i]) : ''}</small><b>${kt(wx.wind?.[i])}<i>${u}</i></b></div><div><small>الموج</small><b>${wx.wave?.[i] == null ? '—' : wx.wave[i].toFixed(1)}<i>م</i></b></div><div><small>الحرارة</small><b>${wx.temp?.[i] == null ? '—' : Math.round(wx.temp[i])}<i>°</i></b></div></div>
    <div class="hours" aria-label="كل ثلاث ساعات">${cols.join('')}</div><small>السهم وين يروح الهوا${wx.wave ? '، والرقم الملون ارتفاع الموج بالمتر' : ''}. المصدر <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>، ونرسل له مكانك مقرّب لكيلو.</small>`;
}

/* ---------- measuring on the map ---------- */
let meas = null, measA = false;
const sized = a => a < 1e5 ? `${Math.round(a).toLocaleString('en')} متر مربع` : `${(a / 1e6).toFixed(a < 1e7 ? 2 : 1)} كم مربع`;
function measure() { closeSheet(); meas = meas ? null : []; measA = false; S.kind = 'map'; follow = false; S.tab === 'map' ? openMap() : tab('map'); }
function tapped(p) { if (!meas) return false; meas.push({ lat: p.lat, lng: p.lng }); paint(); return true; }
const measBar = () => `<div class="bar"><div><b>${meas.length < 2 ? 'اضغط نقطتين أو أكثر على الخريطة' : measA && meas.length > 2 ? sized(Trip.area(meas)) : distT(Trip.path(meas))}</b><small>${meas.length > 2 ? (measA ? `المحيط ${distT(Trip.path([...meas, meas[0]]))}` : `آخر وصلة ${distT(Geo.inv(meas.at(-2), meas.at(-1)).d)}`) : 'تقدر تضغط على مواقعك بعد'}</small></div></div><div class="bar tight"><button class="chip" data-act="measback" ${meas.length ? '' : 'disabled'}>تراجع</button><button class="chip" data-act="measarea" aria-pressed="${measA}">مساحة</button><button class="chip solid" data-act="measure">تم</button></div>`;

/* ---------- painting ---------- */
function paint() {
  gps(); const g = goal(), v = pos?.speed;
  if (S.tab === 'compass') {
    const el = $('#goto'), p = here();
    let eta = ['—', '']; if (g && pos && v > .5) { const closing = g.back || pos.course == null ? v : v * Math.cos(Geo.diff(g.brg, pos.course) * Math.PI / 180); if (closing > .3) { const ms = g.d / closing * 1000; eta = ms < 1728e5 ? [span(ms), '', clock(Date.now() + ms)] : eta; } }
    const tb = `<button class="round" data-act="tools" aria-label="أدوات">${svg('<path d="M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM16.8 13.5v6.5M13.5 16.8H20"/>')}</button>`, on = onNow();
    const mine = (on.length ? `<button class="coord now" data-act="tools"><span>${on.map(esc).join('، ')}</span></button>` : '') + `<button class="coord" data-act="here"><small>موقعي</small>${p ? ltr(Geo.format(p, S.fmt === 'link' ? 'dd' : S.fmt)) : '<small>يبان أول ما يلقط الـ GPS</small>'}</button>`;
    el.innerHTML = g ? `<div class="goal"><span class="ic">${g.back ? svg('<path d="M9 5 4 10l5 5M4 10h10a6 6 0 0 1 0 12h-3" transform="translate(0 -2)"/>') : icon(places.find(x => x.id === g.id)?.cat)}</span><b>${esc(g.name)}${g.route ? ` <small>${g.route}</small>` : ''}</b>${g.more?.length > 1 ? '<button class="chip" data-act="nextstop">التالي</button>' : ''}<button class="chip" data-act="stopgoal">إنهاء</button>${tb}</div>
      <div class="nums"><div><small>المسافة</small>${num(dist(g.d))}</div><div><small>السرعة</small>${num(speed(v))}</div><div><small>الوصول${eta[2] ? ' ' + eta[2] : ''}</small><b>${eta[0]}</b></div></div>${mine}`
      : `<div class="goal"><b>وين رايح؟</b><button class="chip" data-act="tab" data-v="places">اختر هدف</button>${tb}</div><div class="nums"><div><small>السرعة</small>${num(speed(v))}</div><div><small>الارتفاع</small>${num(pos?.alt != null ? [Math.round(pos.alt), 'م'] : ['—', ''])}</div><div><small>القبلة</small><b class="ltr">${p ? deg(show(Geo.qibla(p).brg)) : '—'}</b></div></div>${mine}`;
    const r = $('#rec'); r.classList.toggle('rec', !!track); r.innerHTML = track ? `${svg('<circle cx="12" cy="12" r="5" fill="currentColor"/>')}${distT(track.m || 0)}` : `${svg('<path d="M5 20c0-4 4-4 7-5s7-2 7-6M5 20v.1"/><circle cx="19" cy="5.5" r="2.5"/>')}سجّل دربي`;
    needle();
  } else if (S.tab === 'map') paintMap(g);
  else if (S.tab === 'places') list();
}
function paintMap(g) {
  const bar = $('#mapbar'), rad = S.kind === 'radar', c = [];
  if (meas && !rad) c.push(measBar());
  else if (g) c.push(`<div class="bar"><div><b>${esc(g.name)}</b><small>${distT(g.d)} · ${wind(g.brg)} <span class="ltr">${deg(show(g.brg))}</span></small></div><button class="chip" data-act="tab" data-v="compass">البوصلة</button></div>`);
  if (shown) c.push(`<div class="bar"><div><b>${esc(shown.name)}</b><small>${distT(shown.m)}</small></div><button class="chip" data-act="hidetrack">إخفاء</button></div>`);
  if (!rad && !navigator.onLine) c.push(`<div class="bar"><small>${areas.length ? 'بدون نت: تشوف المناطق المحفوظة بس.' : 'بدون نت وما فيه منطقة محفوظة. الرادار يشتغل دايماً.'}</small></div>`);
  const h = c.join(''); if (bar.innerHTML !== h) bar.innerHTML = h;
  $$('.onmap').forEach(x => { x.hidden = rad; }); $('#radar').hidden = !rad; $('#map').hidden = rad;
  $$('[data-act=mapkind]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === S.kind)); if (S.night) $('[data-act=sat]').hidden = true; $('[data-act=sat]').setAttribute('aria-pressed', S.sat); $('[data-act=north]').setAttribute('aria-pressed', S.up);
  if (rad) return drawRadar();
  const t = track || shown;
  if (BMap.map) BMap.draw({ pos: pos && { ...pos }, hdg: smooth, line: g && pos ? [[pos.lat, pos.lng], ...(g.back ? S.back.pts.slice(S.back.i) : (g.more || [g.at]).map(w => [w.lat, w.lng]))] : null, trail: t && t.pts, areas, rings: rings(), meas, shut: measA });
}
const rings = () => [...(S.anchor ? [S.anchor] : []), ...risks().slice(0, 100).map(w => ({ lat: w.lat, lng: w.lng, r: S.riskR }))];
let colors;
function drawRadar() {
  const p = here(), R = BMap.ranges(S.sea); S.range = Math.min(S.range, R.length - 1); if (!p) { $('#mapbar').innerHTML = '<div class="bar"><small>الرادار يحتاج موقعك. شغّل الـ GPS من شاشة البوصلة.</small></div>'; }
  colors ||= Object.fromEntries(['ink', 'dim', 'line', 'go', 'bg', 'face', 'north'].map(k => [k, getComputedStyle(document.documentElement).getPropertyValue('--' + k).trim()]));
  const g = goal(), pl = places.map(w => ({ ...w, on: !!g && w.id === g.id })); if (g && !pl.some(w => w.on)) pl.push({ ...g.at, name: g.name, on: true });
  BMap.radar($('#radar'), { pos: p || { lat: 29.37, lng: 47.97 }, hdg: smooth, up: S.up && smooth != null ? smooth : 0, range: R[S.range], places: p ? pl : [], goal: g?.at, rings: rings(), trail: p && (track || shown)?.pts, dist: distT, colors });
}
function mapTurn() { if (!BMap.map || !pos) return; BMap.draw({ hdg: smooth }); if (S.up && follow) BMap.map.jumpTo({ bearing: smooth, center: [pos.lng, pos.lat] }); }
let follow = true;
const mapOpts = () => ({ theme: S.theme, night: S.night, sat: S.sat, sea: S.sea, go: getComputedStyle(document.documentElement).getPropertyValue('--go').trim() });
async function openMap() {
  if (S.kind === 'radar') return paint();
  paint();
  try {
    const fresh = !BMap.map, v = fresh && pos && S.view.zoom < 8 ? { lat: pos.lat, lng: pos.lng, zoom: 11 } : S.view;
    await BMap.open($('#map'), mapOpts(), v, { tap: p => tapped(p) || place(p), drag: () => { follow = false; }, move: v => { S.view = v; keep(); } });
    BMap.map.resize(); setPins(); paint();
  } catch { toast('الخريطة ما فتحت. جرّب الرادار.'); }
}
const setPins = () => BMap.setPins(places.map(w => ({ ...w, icon: icon(w.cat), on: S.goal?.id === w.id })), id => { const w = places.find(x => x.id === id); if (!tapped(w)) details(w); });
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
    <button class="primary wide" style="margin-top:14px" data-act="go">توجّه له</button><div class="two"><button class="second" data-act="share">مشاركة</button><button class="second" data-act="onmap">على الخريطة</button><button class="second" data-act="edit">تعديل</button><button class="second danger" data-act="del">حذف</button></div>${/hook|fish|boat/.test(w.cat) || catches.some(c => c.wid === w.id) ? `<button class="second wide" style="margin-top:10px" data-act="placelog">سجل الصيد${catches.some(c => c.wid === w.id) ? ` (${catches.filter(c => c.wid === w.id).length})` : ''}</button>` : ''}`);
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
  const at = el.querySelector('.hours')?.scrollLeft || 0; weather(); tideTable();
  el.innerHTML = `<h1>${title}</h1><small>${day(now)}</small>
    <svg class="arc" viewBox="0 0 360 150"><clipPath id="day"><path d="M0 0h360v78H0z"/></clipPath><path d="${path}" fill="none" stroke="var(--line)" stroke-width="3"/><path d="${path}" fill="none" stroke="var(--go)" stroke-width="4" clip-path="url(#day)"/><path d="M10 78h340" stroke="var(--dim)" stroke-width="1.5"/><circle cx="${X(now).toFixed(1)}" cy="${Y(s.alt).toFixed(1)}" r="9" fill="${up ? 'var(--go)' : 'var(--bg)'}" stroke="var(--go)" stroke-width="3"/></svg>
    <div class="sunny"><div><small>الشروق</small><b>${clock(d.sun.rise)}</b></div><div><small>الغروب</small><b>${clock(d.sun.set)}</b></div><div><small>أول ضوء</small><b>${clock(d.civil.rise)}</b></div><div><small>آخر ضوء</small><b>${clock(d.civil.set)}</b></div></div>
    ${tideHtml()}
    ${weatherHtml()}
    <h2>القمر</h2><div class="moonrow">${moonSvg(m.elong)}<div><b>${phase(m.elong)}</b><small>مضيء ${Math.round(m.lit * 100)}٪<br>يطلع ${clock(d.moon.rise)} ويغيب ${clock(d.moon.set)}<br>البدر الجاي ${day(m.full, { weekday: 'long', day: 'numeric', month: 'long' })}</small></div></div>
    <h2>${m.spring ? 'الحين حمل: الماي قوي' : 'الحين فساد: الماي هادي'}</h2><small>${turn ? `يبدأ ${turn.spring ? 'الحمل' : 'الفساد'} ${day(turn.t)}. ` : ''}محسوب من القمر.</small>
    <div class="tide" role="img" aria-label="قوة الماي لأربعة عشر يوم">${days.map((x, i) => `<div class="${x.spring ? 'sp' : ''} ${i ? '' : 'now'}"><i style="height:${Math.round(14 + x.pull * 66)}px"></i>${new Date(x.t).getDate()}</div>`).join('')}</div>
    <h2>القبلة</h2><div class="moonrow"><div><b class="ltr">${deg(show(q.brg))}</b><small>${wind(q.brg)}، وعلامتها المربع على البوصلة. تبعد ${distT(q.d)}.</small></div></div>`;
  if (at) el.querySelector('.hours')?.scrollTo(at, 0);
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
    ${sw('risk', S.risk, 'تنبيه مواقع الخطر', 'ينبهك إذا قربت من أي موقع مصنفه خطر. والشاشة مقفلة يشتغل مع التوجيه أو التسجيل أو المخطاف.')}
    ${S.risk ? `<div class="chips wrap">${[100, 200, 500, 1000].map(r => `<button class="chip" data-act="riskr" data-v="${r}" aria-pressed="${S.riskR === r}">${r < 1000 ? r + ' متر' : '1 كم'}</button>`).join('')}</div>` : ''}
    <h2>نقل ونسخة احتياطية</h2><small>مواقعك محفوظة بجهازك بس. الاسترجاع يقرأ نسختنا وملفات GPX وKML وKMZ من قارمن وGoogle Earth.</small><div class="two"><button class="primary" data-act="export">تصدير</button><button class="second" data-act="import">استرجاع</button></div>
    <p style="margin-top:28px"><small>للملاحة المساعدة، مو بديل عن الخرائط البحرية الرسمية. خل معك وسيلة ثانية دايماً.<br>نسخة 4${N ? '، تطبيق أندرويد' : ''}</small></p>`;
}
const expSheet = () => sheet('تصدير', `<p>${places.length} موقع، ${tracks.length} مسار، ${routes.length} رحلة، ${catches.length} صيدة</p><button class="fmt" data-act="expall"><div><b style="text-align:right">نسخة كاملة</b><small>كل شي مع صور الصيد، ترجعها لهالتطبيق</small></div></button><button class="fmt" data-act="expgpx"><div><b style="text-align:right">GPX</b><small>لقارمن وأجهزة الطراد</small></div></button><button class="fmt" data-act="expkml"><div><b style="text-align:right">KML</b><small>لـ Google Earth وخرائط جوجل</small></div></button>`);
const b64 = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); });
async function exportAll() {
  const photos = {}; for (const c of catches) if (c.photo) { const b = await BMap.Store.get('photos', c.id).catch(() => null); if (b) photos[c.id] = await b64(b); }
  return give('json', JSON.stringify({ app: 'bosla', v: 2, t: Date.now(), places, tracks, routes, log: catches, photos }));
}
async function give(ext, text) {
  closeSheet(); if (track) await storeTrack(); const d = new Date(), n = `bosla-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.${ext}`;
  text ||= Trip[ext === 'gpx' ? 'toGPX' : 'toKML']({ places, tracks, routes, cat: k => CATS[k]?.[0] || '' }); const f = new File([text], n, { type: ext === 'json' ? 'application/json' : 'application/octet-stream' });
  if (N) return N.save(n, text);
  if (/iPhone|iPad|Android/.test(navigator.userAgent) && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = n; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); toast('تصدّر الملف');
}
const okPt = (a, o) => Number.isFinite(a) && Number.isFinite(o) && Math.abs(a) <= 90 && Math.abs(o) <= 180, str = (s, n) => String(s ?? '').slice(0, n), idOk = s => /^[a-z0-9]{6,24}$/.test(s) ? s : uid();
async function importAll(file) {
  let j, text; try {
    const raw = await file.arrayBuffer(), zip = new Uint8Array(raw, 0, Math.min(2, raw.byteLength)).join() === '80,75'; text = zip ? await Trip.unzip(raw) : new TextDecoder().decode(raw);
    if (text.trimStart()[0] === '<') return await importXML(text, file.name); j = JSON.parse(text); if (j.app !== 'bosla' || !Array.isArray(j.places)) throw 0;
  } catch { return toast('ما عرفنا هالملف. نقرأ نسختنا وGPX وKML وKMZ.'); }
  const have = new Set(places.map(w => w.id)), ht = new Set(tracks.map(t => t.id)); if (track) ht.add(track.id);
  const w = j.places.filter(x => x && okPt(x.lat, x.lng) && !have.has(x.id)).map(x => ({ id: idOk(x.id), t: +x.t || Date.now(), name: str(x.name, 60) || 'موقع', note: str(x.note, 600), cat: Object.hasOwn(CATS, x.cat) ? x.cat : 'pin', lat: x.lat, lng: x.lng }));
  const t = (Array.isArray(j.tracks) ? j.tracks : []).filter(x => x && !ht.has(x.id) && Array.isArray(x.pts) && x.pts.length > 1 && x.pts.every(q => Array.isArray(q) && okPt(q[0], q[1]))).map(x => ({ id: idOk(x.id), t: +x.t || Date.now(), name: str(x.name, 60) || 'مسار', pts: x.pts.map(q => [q[0], q[1], +q[2] || 0]), m: Geo.length(x.pts) }));
  places = [...places, ...w]; savePlaces(); for (const x of t) await BMap.Store.put('tracks', x).catch(() => {}); tracks = [...tracks, ...t].sort((a, b) => b.t - a.t);
  const hr = new Set(routes.map(r => r.id)), hl = new Set(catches.map(c => c.id)), R = (Array.isArray(j.routes) ? j.routes : []).filter(r => r && !hr.has(r.id)).map(r => ({ id: idOk(r.id), t: +r.t || 0, name: str(r.name, 60) || 'رحلة', stops: stopsOf(r.stops) })).filter(r => r.stops.length > 1);
  const C = (Array.isArray(j.log) ? j.log : []).filter(c => c && !hl.has(c.id) && Number.isFinite(c.t)).map(c => ({ id: idOk(c.id), from: c.id, wid: /^[a-z0-9]{6,24}$/.test(c.wid) ? c.wid : '', place: str(c.place, 60), lat: okPt(c.lat, c.lng) ? c.lat : null, lng: okPt(c.lat, c.lng) ? c.lng : null, t: c.t, kind: str(c.kind, 40), n: Math.min(999, Math.max(1, +c.n || 1)), depth: Number.isFinite(c.depth) ? c.depth : null, note: str(c.note, 400), tide: str(c.tide, 20), photo: false }));
  for (const c of C) { const u = j.photos?.[c.from]; delete c.from; if (typeof u === 'string' && u.startsWith('data:image/jpeg;base64,')) try { await BMap.Store.put('photos', new Blob([Uint8Array.from(atob(u.slice(23)), x => x.charCodeAt(0))], { type: 'image/jpeg' }), c.id); c.photo = true; } catch { /* the entry without its picture */ } }
  routes = [...routes, ...R]; write('routes', routes); catches = [...catches, ...C]; keepLog();
  toast(w.length || t.length || R.length || C.length ? `رجع ${w.length} موقع و${t.length} مسار${R.length ? ` و${R.length} رحلة` : ''}${C.length ? ` و${C.length} صيدة` : ''}` : 'كل اللي بالملف موجود عندك.');
}
const stopsOf = a => (Array.isArray(a) ? a : []).filter(w => w && okPt(w.lat, w.lng)).slice(0, 200).map((w, i) => ({ name: str(w.name, 60) || 'نقطة ' + (i + 1), lat: w.lat, lng: w.lng }));
const KIND = [['risk', /danger|hazard|خطر|قصار|wreck/i], ['fish', /fish|صيد|حداق/i], ['hook', /محدق|reef|قوع/i], ['camp', /camp|tent|مخيم/i], ['boat', /boat|anchor|marina|طراد|مرسى/i], ['water', /water|well|ماي|بير/i], ['home', /home|residence|lodging|بيت/i], ['car', /car\b|parking|سيارة/i]];
async function importXML(text, file) {   // from Garmin, Google Earth or a boat's plotter
  const doc = new DOMParser().parseFromString(text, 'application/xml'); if (doc.querySelector('parsererror')) throw 0; const x = Trip.fromXML(doc), key = w => `${w.lat.toFixed(5)},${w.lng.toFixed(5)}`, have = new Set(places.map(key)), at = Date.now();
  const w = x.places.filter(q => okPt(q.lat, q.lng) && !have.has(key(q)) && have.add(key(q))).map(q => ({ id: uid(), t: q.t || at, name: str(q.name, 60) || 'موقع', note: str(q.note, 600), cat: Object.keys(CATS).find(k => q.type.trim().startsWith(CATS[k][0])) || KIND.find(k => k[1].test(q.type + ' ' + q.name))?.[0] || 'pin', lat: q.lat, lng: q.lng }));
  const old = new Set(tracks.map(t => t.name + t.pts.length)), t = x.tracks.map(q => ({ ...q, pts: q.pts.filter(c => okPt(c[0], c[1])) })).filter(q => q.pts.length > 1 && !old.has((str(q.name, 60) || 'مسار') + q.pts.length)).map(q => ({ id: uid(), t: q.pts[0][2] || at, name: str(q.name, 60) || 'مسار', pts: q.pts, m: Geo.length(q.pts) }));
  const ro = new Set(routes.map(r => r.name + r.stops.length)), R = x.routes.map(r => ({ id: uid(), t: at, name: str(r.name, 60) || 'رحلة', stops: stopsOf(r.stops) })).filter(r => r.stops.length > 1 && !ro.has(r.name + r.stops.length));
  places = [...places, ...w]; savePlaces(); for (const q of t) await BMap.Store.put('tracks', q).catch(() => {}); tracks = [...tracks, ...t].sort((a, b) => b.t - a.t); routes = [...routes, ...R]; write('routes', routes); paint();
  toast(w.length || t.length || R.length ? `دخل ${w.length} موقع و${t.length} مسار و${R.length} رحلة` : x.places.length + x.tracks.length + x.routes.length ? 'كل اللي بالملف موجود عندك.' : 'الملف ما فيه مواقع.');
}

/* ---------- the Android app: what its service and widget need, and what they send back ---------- */
let table = [], tableFor = '';
function tell() {
  const p = here(), c = getComputedStyle(document.documentElement), col = k => c.getPropertyValue('--' + k).trim(), m0 = midnight(Date.now());
  if (p && tableFor !== m0 + p.lat.toFixed(1) + p.lng.toFixed(1)) {   // a month of sunsets and tides, so the widget needs no sums
    tableFor = m0 + p.lat.toFixed(1) + p.lng.toFixed(1);
    table = Array.from({ length: 30 }, (_, i) => { const d = midnight(m0 + i * 864e5 + 432e5), s = Geo.skyDay(d, p.lat, p.lng).sun; return { d, rise: s.rise || 0, set: s.set || 0, ...(({ spring, elong }) => ({ spring, elong }))(Geo.moonInfo(d + 432e5)) }; });
  }
  const end = S.back && S.back.pts.at(-1), g = S.back ? { name: S.back.name, lat: end[0], lng: end[1], back: true } : (S.goal || S.route) && goal()?.at;
  N.sync(JSON.stringify({ goal: g ? { name: S.back ? g.name : goal().name, lat: g.lat, lng: g.lng, back: !!S.back } : null, rec: S.rec, anchor: S.anchor, home: S.home, route: S.route, risks: risks().slice(0, 300).map(w => ({ name: w.name, lat: w.lat, lng: w.lng })), riskR: S.riskR, radius: S.radius, sea: S.sea, sound: S.sound, turn: S.mag ? decl : 0, days: table, at: pos && { lat: pos.lat, lng: pos.lng, t: Math.round(pos.t) }, col: { bg: col('bg'), ink: col('ink'), dim: col('dim'), go: col('go'), goink: col('goink') }, light: S.theme === 'sport' && !S.night }));
}
window.boslaTurn = (a, free, poor) => { mag = a; badMag = false; if (free != null) { gyro = free; gyroAt = performance.now(); magnet(a); } badMag = badMag || poor; if (!$('#start').hidden) started(); wake(); };
window.boslaMute = () => toast('جوالك ما فيه صوت عربي. نزّله من إعدادات الجوال: تحويل النص إلى كلام.', null, 9000);
window.boslaBack = () => { if (job) return true; if (dlg.open) { closeSheet(); return true; } if (S.tab !== 'compass') { tab('compass'); return true; } return false; };
window.boslaDo = async () => {   // the widget's and the icon's buttons, and "stop" in the notification
  if (!ready) return;
  const ri = N.routeAt(); if (S.route && ri > S.route.i && ri < S.route.stops.length) { S.route.i = ri; armed = true; keep(); paint(); }   // stops reached in the dark
  if (N.stopped()) { S.goal = S.back = S.route = S.anchor = S.home = null; clearInterval(siren); siren = 0; if (track) await endRecord(); keep(); paint(); awake(); }
  if (track) { pull(); paint(); }
  const far = S.anchor && N.ringing(); if (far) dragged(far);   // the service's metres: the page's own place is from before the screen went dark
  const a = N.action(); if (!a) return; if (siren) return; closeSheet();
  if (a === 'sos') sos(); else if (a === 'save') { tab('compass'); ACT.savehere(); } else if (a === 'radar') { S.kind = 'radar'; tab('map'); } else if (a === 'places' || a === 'sky') tab(a); else tab('compass');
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
  sos, soscopy: () => copy(sos.text), tools, anchor: anchorSheet, anchorr(b) { S.anchorR = +b.dataset.v; if (S.anchor) S.anchor.r = S.anchorR; keep(); anchorSheet(); paint(); },
  async anchoron() { if (!S.started) await start(true); if (!pos || Date.now() - pos.t > 30000 || pos.acc > 30) return toast('ننتظر إشارة GPS أدق. جرّب بعد ثواني.'); S.anchor = { lat: pos.lat, lng: pos.lng, r: S.anchorR || 40, t: Date.now() }; guard.quiet = guard.n = 0; keep(); closeSheet(); paint(); awake(); toast('المخطاف تحت الحراسة'); },
  anchoroff() { quiet(); S.anchor = null; keep(); closeSheet(); paint(); awake(); toast('وقفت الحراسة'); }, anchorhush() { quiet(); closeSheet(); },
  homeward: homeSheet, one(b) { [...b.parentNode.children].forEach(x => x.setAttribute('aria-pressed', x === b)); },
  homeon() { const v = id => $(`#${id} [aria-pressed=true]`)?.dataset.v, w = places.find(x => x.id === v('hw')), p = here(), keepAt = !w && S.home && !v('hw') && $('#hw [aria-pressed=true]') == null; if (!w && !p) return toast('ننتظر موقعك.'); S.home = { ...(keepAt ? S.home : w ? { id: w.id, name: w.name, lat: w.lat, lng: w.lng } : { name: 'مكان البداية', lat: p.lat, lng: p.lng }), v: +v('hv') * (S.sea ? NM / 3600 : 1 / 3.6), spare: +v('hs'), day: midnight(Date.now()) }; homeTold = 0; keep(); const h = homeBy(); closeSheet(); paint(); toast(h ? (h.late ? 'الوقت ضيق، تحرّك الحين.' : `بننبهك قبل ${clock(h.by)}`) : 'شغّل الـ GPS عشان نحسب الوقت.'); },
  homeoff() { S.home = null; keep(); closeSheet(); paint(); },
  routes: routesSheet, route: b => routeSheet(routes.find(r => r.id === b.dataset.v)), newroute() { plan = []; $('#rname')?.remove(); planSheet(); }, stop(b) { const i = plan.indexOf(b.dataset.v); i < 0 ? plan.push(b.dataset.v) : plan.splice(i, 1); planSheet(); },
  sortroute() { plan = Trip.nearest(here(), plan.map(id => places.find(w => w.id === id))).map(w => w.id); planSheet(); }, saveroute() { const r = { id: uid(), t: Date.now(), name: $('#rname').value.trim() || nextRoute(), stops: plan.map(id => clean(places.find(w => w.id === id))) }; routes.unshift(r); write('routes', routes); drive(r); },
  startroute: () => drive(cur), backroute: () => drive(cur, [...cur.stops].reverse()), delroute() { const r = cur; routes = routes.filter(x => x !== r); write('routes', routes); routesSheet(); toast(`انحذفت ${r.name}`, () => { routes.unshift(r); write('routes', routes); }); }, nextstop: nextStop,
  log: () => logSheet(), placelog: () => logSheet(cur), catch: b => catchForm(catches.find(c => c.id === b.dataset.v)), newcatch: () => catchForm(null), savecatch: saveCatch, shot: () => $('#shot').click(),
  delcatch() { const c = catchForm.c; catches = catches.filter(x => x.id !== c.id); keepLog(); logSheet(); toast('انحذفت الصيدة', () => { catches.push(c); keepLog(); }); },
  voice() { S.voice = !S.voice; told.k = ''; keep(); if (S.voice) say('التوجيه بالصوت شغال'); tools(); }, risk() { S.risk = !S.risk; keep(); more(); }, riskr(b) { S.riskR = +b.dataset.v; riskOn.clear(); keep(); more(); paint(); },
  wx: () => navigator.onLine ? (tideTable(true), weather(true)) : toast('ما فيه نت الحين.'), wxat(b) { S.wxGoal = !!b.dataset.v; keep(); sky(); weather(); }, measure, measback() { meas.pop(); paint(); }, measarea() { measA = !measA; paint(); },
  expall: exportAll, expgpx: () => give('gpx'), expkml: () => give('kml'),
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
  theme(b) { S.theme = b.dataset.v; again(); }, radius(b) { S.radius = +b.dataset.v; armed = true; keep(); more(); }, sound() { S.sound = !S.sound; keep(); if (S.sound) beep(1); more(); }, ride() { S.ride = !S.ride; keep(); more(); }, mag() { S.mag = !S.mag; keep(); marks(); more(); }, export: expSheet, import: () => $('#file').click()
};
document.addEventListener('click', e => { if (e.target === dlg && !job) return closeSheet(); const b = e.target.closest('[data-act],[data-tab]'); if (!b) return; b.dataset.tab ? tab(b.dataset.tab) : ACT[b.dataset.act](b); });
document.addEventListener('input', e => { if (e.target.id === 'find') list(); else if (e.target.id === 'sosto') { S.sos = e.target.value; keep(); } else if (e.target.id === 'paste' || e.target.dataset.c) found(true); });
dlg.addEventListener('cancel', e => { if (job) e.preventDefault(); });
document.addEventListener('change', e => { if (e.target.id === 'sosto') sos(); });
$('#shot').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { photo = await shrink(f); const i = $('#cimg'); if (i) { i.src = URL.createObjectURL(photo); i.hidden = false; $('[data-act=shot]').textContent = 'غيّر الصورة'; } } catch { toast('ما قدرنا نفتح هالصورة.'); } });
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
