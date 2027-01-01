/* Bosla: sums for trips and the sea, with no screen in them: measuring, GPX and KML files, the tide, when to head home, the anchor. */
(function (root) {
'use strict';
const Geo = root.Geo || require('./geo.js'), R = Math.PI / 180;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');

/* ---------- measuring: points are { lat, lng } ---------- */
const path = p => p.reduce((s, q, i) => i ? s + Geo.inv(p[i - 1], q).d : 0, 0);
function area(p) {   // square metres, on a flat sheet laid at the middle: right for anything one can walk or sail around in a day
  if (p.length < 3) return 0; const c = p.reduce((s, q) => s + q.lat, 0) / p.length, x = q => (q.lng - p[0].lng) * 111320 * Math.cos(c * R), y = q => (q.lat - p[0].lat) * 110574;
  return Math.abs(p.reduce((s, q, i) => { const n = p[(i + 1) % p.length]; return s + x(q) * y(n) - x(n) * y(q); }, 0)) / 2;
}
function nearest(from, list) {   // the order that always goes to the closest one left
  const left = [...list], out = []; let at = from;
  while (left.length) { let b = 0; left.forEach((w, i) => { if (at && Geo.inv(at, w).d < Geo.inv(at, left[b]).d) b = i; }); at = left.splice(b, 1)[0]; out.push(at); }
  return out;
}

/* ---------- files other apps and boats read ---------- */
const iso = t => t ? new Date(t).toISOString() : '';
function toGPX({ places = [], tracks = [], routes = [], cat = () => '' }) {
  const at = w => `lat="${(+w.lat).toFixed(7)}" lon="${(+w.lng).toFixed(7)}"`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Bosla" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    places.map(w => `<wpt ${at(w)}>${w.t ? `<time>${iso(w.t)}</time>` : ''}<name>${esc(w.name)}</name>${w.note ? `<desc>${esc(w.note)}</desc>` : ''}<type>${esc(cat(w.cat))}</type></wpt>\n`).join('') +
    routes.map(r => `<rte><name>${esc(r.name)}</name>${r.stops.map(w => `<rtept ${at(w)}><name>${esc(w.name)}</name></rtept>`).join('')}</rte>\n`).join('') +
    tracks.map(t => `<trk><name>${esc(t.name)}</name><trkseg>${t.pts.map(q => `<trkpt lat="${q[0]}" lon="${q[1]}">${q[2] ? `<time>${iso(q[2])}</time>` : ''}</trkpt>`).join('')}</trkseg></trk>\n`).join('') + '</gpx>\n';
}
function toKML({ places = [], tracks = [], routes = [], cat = () => '' }) {
  const mark = (n, d, g) => `<Placemark><name>${esc(n)}</name>${d ? `<description>${esc(d)}</description>` : ''}${g}</Placemark>\n`, line = c => `<LineString><tessellate>1</tessellate><coordinates>${c.map(q => q.join(',')).join(' ')}</coordinates></LineString>`;
  const fold = (n, s) => s ? `<Folder><name>${n}</name>\n${s}</Folder>\n` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>بوصلة</name>\n` +
    fold('مواقعي', places.map(w => mark(w.name, [cat(w.cat), w.note].filter(Boolean).join('\n'), `<Point><coordinates>${(+w.lng).toFixed(7)},${(+w.lat).toFixed(7)}</coordinates></Point>`)).join('')) +
    fold('رحلاتي', routes.map(r => mark(r.name, '', line(r.stops.map(w => [w.lng, w.lat])))).join('')) + fold('مساراتي', tracks.map(t => mark(t.name, '', line(t.pts.map(q => [q[1], q[0]])))).join('')) + '</Document></kml>\n';
}
function fromXML(doc) {   // a parsed GPX or KML document -> { places, tracks, routes }, nothing trusted yet
  const all = (e, n) => [...e.getElementsByTagNameNS('*', n)], own = (e, n) => [...e.children].find(c => c.localName === n)?.textContent.trim() || '';
  const out = { places: [], tracks: [], routes: [] }, root = doc.documentElement?.localName;
  if (root === 'gpx') {
    const p = e => [parseFloat(e.getAttribute('lat')), parseFloat(e.getAttribute('lon'))], tm = e => Date.parse(own(e, 'time')) || 0;
    for (const e of all(doc, 'wpt')) { const [lat, lng] = p(e); out.places.push({ lat, lng, name: own(e, 'name'), note: own(e, 'desc') || own(e, 'cmt'), type: own(e, 'type') + ' ' + own(e, 'sym'), t: tm(e) }); }
    for (const e of all(doc, 'rte')) out.routes.push({ name: own(e, 'name'), stops: all(e, 'rtept').map(q => { const [lat, lng] = p(q); return { lat, lng, name: own(q, 'name') }; }) });
    for (const e of all(doc, 'trk')) out.tracks.push({ name: own(e, 'name'), pts: all(e, 'trkpt').map(q => [...p(q), tm(q)]) });
  } else if (root === 'kml') {
    const co = e => (e.textContent || '').trim().split(/\s+/).map(s => s.split(',').map(Number)).filter(a => a.length > 1).map(a => [a[1], a[0], 0]);
    for (const e of all(doc, 'Placemark')) {
      const name = own(e, 'name'), note = own(e, 'description').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').trim();
      for (const g of all(e, 'Point')) { const c = all(g, 'coordinates')[0], q = c && co(c)[0]; if (q) out.places.push({ lat: q[0], lng: q[1], name, note, type: note, t: 0 }); }
      for (const g of [...all(e, 'LineString'), ...all(e, 'LinearRing')]) { const c = all(g, 'coordinates')[0]; if (c) out.tracks.push({ name, pts: co(c) }); }
      for (const g of all(e, 'Track')) { const w = all(g, 'when').map(x => Date.parse(x.textContent) || 0); out.tracks.push({ name, pts: all(g, 'coord').map((x, i) => { const a = x.textContent.trim().split(/\s+/).map(Number); return [a[1], a[0], w[i] || 0]; }) }); }
    }
  } else throw new Error('not GPX or KML');
  return out;
}
async function unzip(buf) {   // KMZ is a zip with one .kml inside
  const d = new DataView(buf); let e = d.byteLength - 22; while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('not a zip');
  let p = d.getUint32(e + 16, true);
  for (let i = d.getUint16(e + 10, true); i > 0; i--) {
    if (d.getUint32(p, true) !== 0x02014b50) break;
    const how = d.getUint16(p + 10, true), size = d.getUint32(p + 20, true), n = d.getUint16(p + 28, true), name = new TextDecoder().decode(new Uint8Array(buf, p + 46, n)), at = d.getUint32(p + 42, true);
    if (/\.kml$/i.test(name)) {
      const s = new Uint8Array(buf, at + 30 + d.getUint16(at + 26, true) + d.getUint16(at + 28, true), size); if (!how) return new TextDecoder().decode(s);
      return new Response(new Blob([s]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    }
    p += 46 + n + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
  }
  throw new Error('no kml inside');
}

/* ---------- tide, between the high and low waters of a published table: [[ms, metres, high?], ...] ---------- */
function level(v, at) { const i = v.findIndex(x => x[0] > at); if (i < 1) return null; const [a, b] = [v[i - 1], v[i]], f = (1 - Math.cos(Math.PI * (at - a[0]) / (b[0] - a[0]))) / 2; return { h: a[1] + (b[1] - a[1]) * f, up: !!b[2], next: b }; }

/* ---------- alerts. The same rules are in android/.../Core.kt for the locked screen ---------- */
const leaveBy = (sunset, metres, speed, spare) => sunset - metres * 1.2 / speed * 1000 - spare;   // a fifth more than the straight line
class Anchor {   // three good fixes in a row outside the circle; quiet for five minutes after the person has answered
  constructor() { this.n = 0; this.quiet = 0; }
  hit(d, r, acc, now) { if (acc >= Math.max(30, r)) return false; this.n = d > r ? this.n + 1 : 0; return this.n >= 3 && now >= this.quiet; }
  hush(now) { this.quiet = now + 3e5; this.n = 0; }
}
const BANDS = { land: [1e4, 5000, 2000, 1000, 500, 200, 100], sea: [18520, 9260, 3704, 1852, 926, 200, 100] };
const passed = (from, to, sea) => BANDS[sea ? 'sea' : 'land'].filter(b => from > b && to <= b).pop() ?? null;   // the round distance just passed

const api = { path, area, nearest, toGPX, toKML, fromXML, unzip, level, leaveBy, Anchor, passed };
if (typeof module === 'object') module.exports = api; else root.Trip = api;
})(typeof window === 'undefined' ? globalThis : window);
