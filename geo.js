/* Bosla: every calculation, with no page and no network. Used by app.js, map.js and test/geo_test.js */
(function (root) {
'use strict';
const R = Math.PI / 180, { sin, cos, tan, atan2, sqrt, abs, floor, PI } = Math;
const norm360 = d => ((d % 360) + 360) % 360;
const diff = (a, b) => ((a - b + 540) % 360 + 360) % 360 - 180;   // signed turn from b to a
const A = 6378137, F = 1 / 298.257223563, B = A * (1 - F);

/* ---------- distance and direction (WGS84, Vincenty) ---------- */
function inv(p, q) {
  const L = (q.lng - p.lng) * R, U1 = Math.atan((1 - F) * tan(p.lat * R)), U2 = Math.atan((1 - F) * tan(q.lat * R));
  const s1 = sin(U1), c1 = cos(U1), s2 = sin(U2), c2 = cos(U2);
  let l = L, i = 0, ss, cs, sg, ca, c2m, prev;
  do {
    const sl = sin(l), cl = cos(l);
    ss = sqrt((c2 * sl) ** 2 + (c1 * s2 - s1 * c2 * cl) ** 2);
    if (ss < 1e-15) return { d: 0, brg: 0 };
    cs = s1 * s2 + c1 * c2 * cl; sg = atan2(ss, cs);
    const sa = c1 * c2 * sl / ss; ca = 1 - sa * sa; c2m = ca ? cs - 2 * s1 * s2 / ca : 0;
    const C = F / 16 * ca * (4 + F * (4 - 3 * ca));
    prev = l; l = L + (1 - C) * F * sa * (sg + C * ss * (c2m + C * cs * (2 * c2m * c2m - 1)));
  } while (abs(l - prev) > 1e-11 && ++i < 60);
  const brg = norm360(atan2(c2 * sin(l), c1 * s2 - s1 * c2 * cos(l)) / R);
  if (i >= 60) return { d: 6371008.8 * sg, brg };   // opposite sides of the earth: a sphere is close enough
  const u = ca * (A * A - B * B) / (B * B), a = 1 + u / 16384 * (4096 + u * (-768 + u * (320 - 175 * u))),
    b = u / 1024 * (256 + u * (-128 + u * (74 - 47 * u)));
  const ds = b * ss * (c2m + b / 4 * (cs * (2 * c2m * c2m - 1) - b / 6 * c2m * (4 * ss * ss - 3) * (4 * c2m * c2m - 3)));
  return { d: B * a * (sg - ds), brg };
}

/* ---------- where the phone points, from its three angles (W3C Z-X'-Y'') ----------
   Lying down it is the top edge; held up it is what the back camera sees, because the top edge then points at the sky
   and its compass angle means nothing. Between the two it slides from one to the other. turn: the screen's rotation. */
function pointing(alpha, beta, gamma, turn = 0) {
  const a = alpha * R, b = (beta || 0) * R, g = (gamma || 0) * R, t = turn * R, sa = sin(a), ca = cos(a), sb = sin(b), cb = cos(b), sg = sin(g), cg = cos(g);
  const x = [ca * cg - sa * sb * sg, cg * sa + ca * sb * sg, -cb * sg], y = [-cb * sa, ca * cb, sb], back = [-(ca * sg + cg * sa * sb), -(sa * sg - ca * cg * sb)];
  const top = [0, 1, 2].map(i => y[i] * cos(t) + x[i] * sin(t)), k = Math.max(0, Math.min(1, (top[2] - .6) / .25)), w = k * k * (3 - 2 * k);
  const unit = v => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; }, p = unit(top), q = unit(back);
  return norm360(atan2(p[0] * (1 - w) + q[0] * w, p[1] * (1 - w) + q[1] * w) / R);
}

/* ---------- UTM and MGRS ---------- */
const BANDS = 'CDEFGHJKLMNPQRSTUVWX', N1 = F / (2 - F), K0 = .9996;
const AA = A / (1 + N1) * (1 + N1 ** 2 / 4 + N1 ** 4 / 64);
const AL = [N1 / 2 - 2 / 3 * N1 ** 2 + 5 / 16 * N1 ** 3, 13 / 48 * N1 ** 2 - 3 / 5 * N1 ** 3, 61 / 240 * N1 ** 3];
const BE = [N1 / 2 - 2 / 3 * N1 ** 2 + 37 / 96 * N1 ** 3, N1 ** 2 / 48 + N1 ** 3 / 15, 17 / 480 * N1 ** 3];
const DE = [2 * N1 - 2 / 3 * N1 ** 2 - 2 * N1 ** 3, 7 / 3 * N1 ** 2 - 8 / 5 * N1 ** 3, 56 / 15 * N1 ** 3];
function toUTM(lat, lng) {
  if (lat < -80 || lat > 84) return null;
  const zone = Math.min(60, floor((lng + 180) / 6) + 1), l = (lng - (zone * 6 - 183)) * R, e = 2 * sqrt(N1) / (1 + N1);
  const t = Math.sinh(Math.atanh(sin(lat * R)) - e * Math.atanh(e * sin(lat * R)));
  const x0 = Math.atan2(t, cos(l)), y0 = Math.atanh(sin(l) / sqrt(1 + t * t));
  let x = x0, y = y0;
  AL.forEach((a, j) => { const k = 2 * (j + 1); x += a * sin(k * x0) * Math.cosh(k * y0); y += a * cos(k * x0) * Math.sinh(k * y0); });
  return { zone, band: BANDS[Math.min(19, floor((lat + 80) / 8))], e: 5e5 + K0 * AA * y, n: (lat < 0 ? 1e7 : 0) + K0 * AA * x };
}
function fromUTM(zone, south, e, n) {
  const x0 = (n - (south ? 1e7 : 0)) / (K0 * AA), y0 = (e - 5e5) / (K0 * AA);
  let x = x0, y = y0;
  BE.forEach((b, j) => { const k = 2 * (j + 1); x -= b * sin(k * x0) * Math.cosh(k * y0); y -= b * cos(k * x0) * Math.sinh(k * y0); });
  const c = Math.asin(sin(x) / Math.cosh(y));
  let p = c; DE.forEach((d, j) => { p += d * sin(2 * (j + 1) * c); });
  return { lat: p / R, lng: zone * 6 - 183 + atan2(Math.sinh(y), cos(x)) / R };
}
const COLS = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'], ROWS = 'ABCDEFGHJKLMNPQRSTUV';
function toMGRS(lat, lng) {
  const u = toUTM(lat, lng); if (!u) return null;
  const e = floor(u.e), n = floor(u.n), p = v => String(v % 1e5).padStart(5, '0');
  return `${u.zone}${u.band} ${COLS[(u.zone - 1) % 3][floor(e / 1e5) - 1]}${ROWS[(floor(n / 1e5) + (u.zone % 2 ? 0 : 5)) % 20]} ${p(e)} ${p(n)}`;
}
function fromMGRS(zone, band, c, r, digits) {
  const col = COLS[(zone - 1) % 3].indexOf(c) + 1, row = ROWS.indexOf(r), bi = BANDS.indexOf(band);
  if (!col || row < 0 || bi < 0 || digits.length % 2) return null;
  const h = digits.length / 2, k = 10 ** (5 - h), mid = h < 5 ? k / 2 : 0;   // a short grid means its square: take the middle
  const e = col * 1e5 + (+digits.slice(0, h) || 0) * k + mid;
  let n = ((row - (zone % 2 ? 0 : 5) + 20) % 20) * 1e5 + (+digits.slice(h) || 0) * k + mid;
  const low = toUTM(bi * 8 - 80, zone * 6 - 183).n;
  while (n < low - 1e5) n += 2e6;
  return fromUTM(zone, bi < 10, e, n);
}

/* ---------- full plus codes ---------- */
const OLC = '23456789CFGHJMPQRVWX';
function fromPlus(code) {
  const s = code.toUpperCase().replace('+', ''); let lat = -90, lng = -180, st = 20, la = 0, lo = 0;
  for (let i = 0; i < Math.min(10, s.length); i += 2) { lat += OLC.indexOf(s[i]) * st; lng += OLC.indexOf(s[i + 1]) * st; la = lo = st; st /= 20; }
  if (s.length > 10) { const k = OLC.indexOf(s[10]); la /= 5; lo /= 4; lat += floor(k / 4) * la; lng += (k % 4) * lo; }
  return { lat: lat + la / 2, lng: lng + lo / 2 };
}

/* ---------- read a position out of any text ---------- */
function clean(t) {
  return String(t).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\u00a0/g, ' ')
    .replace(/[٠-٩]/g, c => c.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, c => c.charCodeAt(0) - 0x6f0)
    .replace(/٫/g, '.').replace(/٬/g, '').replace(/[،؛]/g, ',').replace(/[−–—]/g, '-')
    .replace(/''|’’|′′|[″”“„]/g, '"').replace(/[′’‘´`]/g, "'").replace(/[º˚]/g, '°')
    .replace(/درجات|درجة|درجه|degrees?|deg\b/gi, '°').replace(/دقيقة|دقيقه|دقائق|minutes?|min\b/gi, "'").replace(/ثانية|ثانيه|ثواني|seconds?|sec\b/gi, '"')
    .replace(/شمالا|شمال|\bnorth\b/gi, ' N ').replace(/جنوبا|جنوب|\bsouth\b/gi, ' S ').replace(/شرقا|شرق|\beast\b/gi, ' E ').replace(/غربا|غرب|\bwest\b/gi, ' W ')
    .replace(/(^|[\s,\d°'"])ش(?=[\s,:\d]|$)/g, '$1 N ').replace(/(^|[\s,\d°'"])ق(?=[\s,:\d]|$)/g, '$1 E ');
}
const ok = (lat, lng, kind) => {
  if (abs(lat) > 90 && abs(lng) <= 90) [lat, lng] = [lng, lat];
  return isFinite(lat) && isFinite(lng) && abs(lat) <= 90 && abs(lng) <= 180 ? { lat, lng, kind } : null;
};
const SD = "(?:\\s*[°:]\\s*-?\\s*|\\s+|-)", SM = "(?:\\s*[':]\\s*-?\\s*|\\s+|-)", END = '(?![\\d.]*\\d)';
const ANG = `(?:(-?\\d{1,3})${SD}(\\d{1,2})${SM}(\\d{1,2}(?:\\.\\d+)?)${END}\\s*"?|(-?\\d{1,3})${SD}(\\d{1,2}(?:\\.\\d+)?)${END}\\s*'?|(-?\\d{1,3}(?:\\.\\d+)?)${END}\\s*°?)`;
const HEMI = s => `(?<![A-Za-z])([${s}])(?![A-Za-z])`;
const PRE = (a, b) => new RegExp(`${HEMI(a)}\\s*[:.=]?\\s*${ANG}[\\s,;/|-]*${HEMI(b)}\\s*[:.=]?\\s*${ANG}`, 'i');
const SUF = (a, b) => new RegExp(`(?<![\\d.])${ANG}\\s*${HEMI(a)}[\\s,;/|-]*${ANG}\\s*${HEMI(b)}`, 'i');
const PAT = [[PRE('NS', 'EW'), 1, 0], [PRE('EW', 'NS'), 1, 1], [SUF('NS', 'EW'), 0, 0], [SUF('EW', 'NS'), 0, 1]];
const DEG2 = new RegExp(`(?<![\\d.])(?=-?\\d{1,3}(?:\\.\\d+)?\\s*°)${ANG}[\\s,;/|]*(?=-?\\d{1,3}(?:\\.\\d+)?\\s*°)${ANG}`);
function dms(g) {
  const v = g[0] !== undefined ? [g[0], g[1], g[2]] : g[3] !== undefined ? [g[3], g[4], 0] : [g[5], 0, 0];
  return join(v);
}
function join(v) {
  const [d, m = 0, s = 0] = v; if (+m >= 60 || +s >= 60) return NaN;
  return (String(d)[0] === '-' ? -1 : 1) * (abs(+d) + m / 60 + s / 3600);
}
const kindOf = g => g[0] !== undefined ? 'dms' : g[3] !== undefined ? 'ddm' : 'dd';
const P = '(-?\\d{1,3}(?:\\.\\d+)?)', URLS = [
  new RegExp(`!3d${P}!4d${P}`, 'g'),
  new RegExp(`[?&](?:q|query|ll|sll|daddr|saddr|destination|center|coordinate|viewpoint|cp|loc)=(?:loc:)?[^&\\d-]{0,12}${P}\\s*[,~]\\s*\\+?${P}`, 'gi'),
  new RegExp(`mlat=${P}&mlon=${P}`, 'g'),
  new RegExp(`/(?:search|place|dir|dir/[^/@]*)/+${P},[\\s+]*${P}`, 'g'),
  new RegExp(`geo:${P},${P}`, 'gi'),
  new RegExp(`@${P},${P}`, 'g'),
  new RegExp(`#map=[\\d.]+/${P}/${P}`, 'g')];
function parse(text) {
  let raw = String(text || ''); if (!raw.trim()) return null;
  try { raw = decodeURIComponent(raw.replace(/%(?![0-9a-f]{2})/gi, '%25')); } catch { /* keep it as it came */ }
  let t = clean(raw), m;
  for (const re of URLS) {
    const all = [...t.matchAll(re)];
    for (const x of all.reverse()) { const r = ok(+x[1], +x[2], 'link'); if (r && (r.lat || r.lng)) return r; }
  }
  const short = /https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl|g\.co|apple\.co|waze\.com\/ul\/h|maps\.apple\/)\S*/i.test(t);
  t = t.replace(/\+(?=[NSEW\d-])/gi, c => c);
  const body = t.replace(/https?:\/\/\S+/g, s => /\d°/.test(s) ? s.replace(/\+/g, ' ') : ' ');
  if (m = /(?<![\d.])(\d{1,2})\s*([C-HJ-NP-X])\s*([A-HJ-NP-Z])([A-HJ-NP-V])\s*(\d{2,5})\s*(\d{2,5})?(?![\d.])/i.exec(body)) {
    const g = (m[5] + (m[6] || '')), r = (!m[6] || m[5].length === m[6].length) && +m[1] >= 1 && +m[1] <= 60 && fromMGRS(+m[1], m[2].toUpperCase(), m[3].toUpperCase(), m[4].toUpperCase(), g);
    if (r) return ok(r.lat, r.lng, 'mgrs');
  }
  if (m = /(?<![\d.])(\d{1,2})\s*([C-HJ-NP-X])(?:orth|outh)?\b[\s,:]*(?:E|X|Easting)?[\s:=]*(\d{6}(?:\.\d+)?)\s*(?:m\s*)?E?[\s,/]*(?:N|Y|Northing)?[\s:=]*(\d{5,8}(?:\.\d+)?)/i.exec(body)) {
    const z = +m[1]; if (z >= 1 && z <= 60) { const r = fromUTM(z, m[2].toUpperCase() < 'N', +m[3], +m[4]); return ok(r.lat, r.lng, 'utm'); }
  }
  if (m = /(?<![A-Z\d])([2-9CFGHJMPQRVWX]{8}\+[2-9CFGHJMPQRVWX]{2,3})(?![A-Z\d])/i.exec(body)) { const r = fromPlus(m[1]); return ok(r.lat, r.lng, 'plus'); }
  let best = null;
  for (const [re, pre, swap] of PAT) {
    const x = re.exec(body); if (!x || (best && best.i <= x.index)) continue;
    const h1 = (pre ? x[1] : x[7]).toUpperCase(), g1 = pre ? x.slice(2, 8) : x.slice(1, 7);
    const h2 = (pre ? x[8] : x[14]).toUpperCase(), g2 = pre ? x.slice(9, 15) : x.slice(8, 14);
    const v1 = abs(dms(g1)) * (/[SW]/.test(h1) ? -1 : 1), v2 = abs(dms(g2)) * (/[SW]/.test(h2) ? -1 : 1);
    const lat = swap ? v2 : v1, lng = swap ? v1 : v2;
    if (abs(lat) <= 90 && abs(lng) <= 180) best = { i: x.index, r: { lat, lng, kind: kindOf(g1) } };
  }
  if (best) return best.r;
  if (m = DEG2.exec(body)) { const r = ok(dms(m.slice(1, 7)), dms(m.slice(7, 13)), kindOf(m.slice(1, 7))); if (r) return r; }
  if (m = /^\D*(\d{1,3}),(\d{3,})[\s;]+(\d{1,3}),(\d{3,})\D*$/.exec(body)) return ok(+`${m[1]}.${m[2]}`, +`${m[3]}.${m[4]}`, 'dd');
  if (m = /(?<![\d.])(-?\d{1,3}\.\d{3,})\D{1,24}?(-?\d{1,3}\.\d{3,})/.exec(body)) {
    const back = /lon|lng|الطول/i.exec(body), fwd = /lat|العرض/i.exec(body), flip = back && fwd && back.index < fwd.index;
    const r = flip ? ok(+m[2], +m[1], 'dd') : ok(+m[1], +m[2], 'dd'); if (r) return r;
  }
  if (!/[A-Za-z\u0621-\u064a]/.test(body)) {   // bare numbers: 2, 4 or 6 of them
    const halves = body.split(/[,;\n]/).map(h => (h.match(/-?\d+(?:\.\d+)?/g) || [])).filter(h => h.length);
    let a = halves.flat();
    if (halves.length === 2 && halves.every(h => h.length <= 3)) return ok(join(halves[0]), join(halves[1]), ['dd', 'ddm', 'dms'][halves[0].length - 1]);
    if (a.length === 2 || a.length === 4 || a.length === 6) { const h = a.length / 2; return ok(join(a.slice(0, h)), join(a.slice(h)), ['dd', 'ddm', 'dms'][h - 1]); }
  }
  return short ? { short: true } : null;
}

/* ---------- write a position ---------- */
const H = (v, a, b) => v < 0 ? b : a, pad = (v, n, d) => v.toFixed(d).padStart(d ? n + 1 + d : n, '0');
function parts(v, dec, secs) {   // whole units first, so 59.9996' never prints as 60.000'
  const k = 10 ** dec, u = Math.round(abs(v) * (secs ? 3600 : 60) * k);
  if (!secs) return [floor(u / (60 * k)), (u % (60 * k)) / k];
  const s = (u % (60 * k)) / k, mins = floor(u / (60 * k)); return [floor(mins / 60), mins % 60, s];
}
const FORMATS = {
  dd: (a, o) => `${a.toFixed(6)}, ${o.toFixed(6)}`,
  ddm: (a, o) => { const x = parts(a, 3), y = parts(o, 3); return `${H(a, 'N', 'S')} ${x[0]}° ${pad(x[1], 2, 3)}' ${H(o, 'E', 'W')} ${y[0]}° ${pad(y[1], 2, 3)}'`; },
  dms: (a, o) => { const x = parts(a, 1, 1), y = parts(o, 1, 1); return `${x[0]}° ${pad(x[1], 2, 0)}' ${pad(x[2], 2, 1)}" ${H(a, 'N', 'S')} ${y[0]}° ${pad(y[1], 2, 0)}' ${pad(y[2], 2, 1)}" ${H(o, 'E', 'W')}`; },
  utm: (a, o) => { const u = toUTM(a, o); return u ? `${u.zone}${u.band} ${Math.round(u.e)} ${Math.round(u.n)}` : '—'; },
  mgrs: (a, o) => toMGRS(a, o) || '—',
  link: (a, o) => `https://maps.google.com/?q=${a.toFixed(6)},${o.toFixed(6)}`
};
const format = (p, f) => FORMATS[f](p.lat, p.lng);

/* ---------- magnetic declination: World Magnetic Model 2025 (NOAA / BGS), valid to the end of 2029 ---------- */
const WMM = [[0,-29351.8,-1410.8,-2556.6,2951.1,1649.3,1361,-2404.1,1243.8,453.6,895,799.5,55.7,-281.1,12.1,-233.2,368.9,187.2,-138.7,-142,20.9,64.4,63.8,76.9,-115.7,-40.9,14.9,-60.7,79.5,-77,-8.8,59.3,15.8,2.5,-11.1,14.2,23.2,10.8,-17.5,2,-21.7,16.9,15,-16.8,.9,4.6,7.8,3,-.2,-2.5,-13.1,2.4,8.6,-8.7,-12.9,-1.3,-6.4,.2,2,-1,-.6,-.9,1.5,.9,-2.7,-3.9,2.9,-1.5,-2.5,2.4,-.6,-.1,-.6,-.1,1.1,-1,-.2,2.6,-2,-.2,.3,1.2,-1.3,.6,.6,.5,-.1,-.4,-.2,-1.3,-.7],[0,0,4545.4,0,-3133.6,-815.1,0,-56.6,237.5,-549.5,0,278.6,-133.9,212,-375.6,0,45.4,220.2,-122.9,43,106.1,0,-18.4,16.8,48.8,-59.8,10.9,72.7,0,-48.9,-14.4,-1,23.4,-7.4,-25.1,-2.3,0,7.1,-12.6,11.4,-9.7,12.7,.7,-5.2,3.9,0,-24.8,12.2,8.3,-3.3,-5.2,7.2,-.6,.8,10,0,3.3,0,2.4,5.3,-9.1,.4,-4.2,-3.8,.9,-9.1,0,0,2.9,-.6,.2,.5,-.3,-1.2,-1.7,-2.9,-1.8,-2.3,0,-1.3,.7,1,-1.4,0,.6,-.1,.8,.1,-1,.1,.2],[0,12,9.7,-11.6,-5.2,-8,-1.3,-4.2,.4,-15.6,-1.6,-2.4,-6,5.6,-7,.6,1.4,0,.6,2.2,.9,-.2,-.4,.9,1.2,-.9,.3,.9,0,-.1,-.1,.5,-.1,-.8,-.8,.8,-.1,.2,0,.5,-.1,.3,.2,0,.2,0,-.1,.1,.3,-.3,0,.3,-.1,.1,-.1,.1,0,.1,.1,0,-.3,0,-.1,-.1,0,0,0,0,0,0,0,-.1,0,0,-.1,-.1,-.1,-.1,0,0,0,0,0,0,.1,0,0,0,-.1,0,-.1],[0,0,-21.5,0,-27.7,-12.1,0,4,-.3,-4.1,0,-1.1,4.1,1.6,-4.4,0,-.5,2.2,.4,1.7,1.9,0,.3,-1.6,-.4,.9,.7,.9,0,.6,.5,-.8,0,-1,.6,-.2,0,-.2,.5,-.4,.4,-.5,-.6,.3,.2,0,-.3,.3,-.3,.3,.2,-.1,-.2,.4,.1,0,0,0,-.2,.1,-.1,.1,0,-.1,.2,0,0,0,.1,0,.1,0,0,.1,0,0,0,0,0,0,0,-.1,.1,0,0,0,0,0,0,0,-.1]];
function declination(lat, lng, when = Date.now()) {
  const dy = (when - Date.UTC(2025, 0, 1)) / 31557600000, e2 = F * (2 - F), ph = lat * R, rc = A / sqrt(1 - e2 * sin(ph) ** 2);
  const x = rc * cos(ph), z = rc * (1 - e2) * sin(ph), r = sqrt(x * x + z * z), sp = z / r, cp = Math.max(1e-9, sqrt(1 - sp * sp)), gc = Math.asin(sp);
  const P = [1], D = [0]; let bx = 0, by = 0, bz = 0;
  const S = [1];
  for (let n = 1; n <= 12; n++) for (let m = 0; m <= n; m++) {
    const i = n * (n + 1) / 2 + m, a = (n - 1) * n / 2 + m, b = (n - 2) * (n - 1) / 2 + m;
    if (m === n) { P[i] = cp * P[a - 1]; D[i] = cp * D[a - 1] + sp * P[a - 1]; }
    else { const k = n > 1 && m < n - 1 ? ((n - 1) ** 2 - m * m) / ((2 * n - 1) * (2 * n - 3)) : 0; P[i] = sp * P[a] - k * (P[b] || 0); D[i] = sp * D[a] - cp * P[a] - k * (D[b] || 0); }
    S[i] = m ? S[i - 1] * sqrt((n - m + 1) * (m === 1 ? 2 : 1) / (n + m)) : S[a] * (2 * n - 1) / n;
  }
  for (let n = 1; n <= 12; n++) {
    const q = (6371200 / r) ** (n + 2);
    for (let m = 0; m <= n; m++) {
      const i = n * (n + 1) / 2 + m, g = WMM[0][i] + dy * WMM[2][i], h = WMM[1][i] + dy * WMM[3][i], c = cos(m * lng * R), s = sin(m * lng * R);
      bx += q * (g * c + h * s) * D[i] * S[i]; by += q * m * (g * s - h * c) * P[i] * S[i]; bz -= q * (n + 1) * (g * c + h * s) * P[i] * S[i];
    }
  }
  const psi = gc - ph; return atan2(by / cp, bx * cos(psi) - bz * sin(psi)) / R;
}

/* ---------- sun and moon ---------- */
const DAY = 864e5, jc = t => (t / DAY + 2440587.5 - 2451545) / 36525;
function sunLon(T) {
  const M = (357.52911 + 35999.05029 * T) * R;
  return norm360(280.46646 + 36000.76983 * T + (1.914602 - .004817 * T) * sin(M) + .019993 * sin(2 * M) + .000289 * sin(3 * M) - .00569);
}
const ML = [[6.288774,0,0,1,0],[1.274027,2,0,-1,0],[.658314,2,0,0,0],[.213618,0,0,2,0],[-.185116,0,1,0,0],[-.114332,0,0,0,2],[.058793,2,0,-2,0],[.057066,2,-1,-1,0],[.053322,2,0,1,0],[.045758,2,-1,0,0],[-.040923,0,1,-1,0],[-.03472,1,0,0,0],[-.030383,0,1,1,0],[.015327,2,0,0,-2],[-.012528,0,0,1,2],[.01098,0,0,1,-2],[.010675,4,0,-1,0],[.010034,0,0,3,0],[.008548,4,0,-2,0],[-.007888,2,1,-1,0],[-.006766,2,1,0,0],[-.005163,1,0,-1,0],[.004987,1,1,0,0],[.004036,2,-1,1,0]];
const MB = [[5.128122,0,0,0,1],[.280602,0,0,1,1],[.277693,0,0,1,-1],[.173237,2,0,0,-1],[.055413,2,0,-1,1],[.046271,2,0,-1,-1],[.032573,2,0,0,1],[.017198,0,0,2,1],[.009266,2,0,1,-1],[.008822,0,0,2,-1]];
function moonEcl(T) {
  const L = 218.3164477 + 481267.88123421 * T, D = (297.8501921 + 445267.1114034 * T) * R, M = (357.5291092 + 35999.0502909 * T) * R, m = (134.9633964 + 477198.8675055 * T) * R, f = (93.272095 + 483202.0175233 * T) * R;
  const s = a => a.reduce((z, c) => z + c[0] * sin(c[1] * D + c[2] * M + c[3] * m + c[4] * f), 0);
  return { lon: norm360(L + s(ML)), lat: s(MB) };
}
function horizon(t, lat, lng, lon, beta) {
  const T = jc(t), ep = (23.439291 - .0130042 * T) * R, l = lon * R, b = beta * R;
  const ra = atan2(sin(l) * cos(ep) - tan(b) * sin(ep), cos(l)), dec = Math.asin(sin(b) * cos(ep) + cos(b) * sin(ep) * sin(l));
  const h = (280.46061837 + 360.98564736629 * (T * 36525) + lng) * R - ra;
  return { alt: Math.asin(sin(lat * R) * sin(dec) + cos(lat * R) * cos(dec) * cos(h)) / R, az: norm360(atan2(sin(h), cos(h) * sin(lat * R) - tan(dec) * cos(lat * R)) / R + 180) };
}
const sun = (t, lat, lng) => horizon(t, lat, lng, sunLon(jc(t)), 0);
const moon = (t, lat, lng) => { const m = moonEcl(jc(t)); return horizon(t, lat, lng, m.lon, m.lat); };
function cross(f, a, b, step) {   // every moment f changes sign between a and b
  const out = []; let t0 = a, v0 = f(a);
  for (let t = a + step; t <= b; t += step) {
    const v = f(t);
    if (v0 < 0 !== v < 0) { let x = t0, y = t; while (y - x > 2000) { const c = (x + y) / 2; f(c) < 0 === v0 < 0 ? x = c : y = c; } out.push({ t: y, up: v > v0 }); }
    t0 = t; v0 = v;
  }
  return out;
}
function skyDay(dayStart, lat, lng) {   // dayStart: local midnight, ms
  const get = (f, h) => { const c = cross(t => f(t, lat, lng).alt - h, dayStart, dayStart + DAY, 6e5); return { rise: c.find(x => x.up)?.t, set: c.find(x => !x.up)?.t }; };
  return { sun: get(sun, -.833), civil: get(sun, -6), moon: get(moon, .125) };
}
const elong = t => norm360(moonEcl(jc(t)).lon - sunLon(jc(t)));
function moonInfo(t) {
  const e = elong(t), next = deg => cross(x => diff(elong(x), deg), t, t + 31 * DAY, 6 * 36e5).find(c => c.up)?.t;
  // Spring tides (الحمل) come about a day and a half after new and full moon, neaps (الفساد) after the quarters.
  const x = (e - 18 + 180) % 180;
  return { elong: e, lit: (1 - cos(e * R)) / 2, age: e / 360 * 29.530588, full: next(180), new: next(0), spring: x < 45 || x > 135, pull: abs(cos(x * R)) };
}

const KAABA = { lat: 21.422487, lng: 39.826206 };
const qibla = p => inv(p, KAABA);   // true bearing and distance

/* ---------- tracks ---------- */
const local = (o, p) => [(p[1] - o[1]) * 111320 * cos(o[0] * R), (p[0] - o[0]) * 110574];
function simplify(pts, tol = 12) {   // Ramer-Douglas-Peucker, in metres
  if (pts.length < 3) return pts.slice();
  const keep = new Set([0, pts.length - 1]), st = [[0, pts.length - 1]];
  while (st.length) {
    const [i, j] = st.pop(), b = local(pts[i], pts[j]), L = b[0] ** 2 + b[1] ** 2; let k = -1, mx = tol;
    for (let n = i + 1; n < j; n++) { const p = local(pts[i], pts[n]), u = L ? Math.max(0, Math.min(1, (p[0] * b[0] + p[1] * b[1]) / L)) : 0, d = Math.hypot(p[0] - u * b[0], p[1] - u * b[1]); if (d > mx) { mx = d; k = n; } }
    if (k > 0) { keep.add(k); st.push([i, k], [k, j]); }
  }
  return [...keep].sort((a, b) => a - b).map(i => pts[i]);
}
const length = pts => pts.reduce((s, p, i) => i ? s + Math.hypot(...local(pts[i - 1], p)) : 0, 0);

/* ---------- map tiles of an area ---------- */
const tx = (lng, z) => floor((lng + 180) / 360 * 2 ** z), ty = (lat, z) => floor((1 - Math.asinh(tan(lat * R)) / PI) / 2 * 2 ** z);
function tiles(b, z0, z1) {   // b: [west, south, east, north]
  const out = [];
  for (let z = z0; z <= z1; z++) { const mx = 2 ** z - 1, c = v => Math.max(0, Math.min(mx, v)); for (let x = c(tx(b[0], z)); x <= c(tx(b[2], z)); x++) for (let y = c(ty(b[3], z)); y <= c(ty(b[1], z)); y++) out.push([z, x, y]); }
  return out;
}
const count = (b, z0, z1) => { let n = 0; for (let z = z0; z <= z1; z++) n += (tx(b[2], z) - tx(b[0], z) + 1) * (ty(b[1], z) - ty(b[3], z) + 1); return n; };

const api = { pointing, inv, diff, norm360, toUTM, fromUTM, toMGRS, parse, format, declination, sun, moon, skyDay, moonInfo, qibla, simplify, length, tiles, count };
if (typeof module !== 'undefined') module.exports = api; else root.Geo = api;
})(typeof self !== 'undefined' ? self : this);
