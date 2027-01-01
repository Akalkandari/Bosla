/* Bosla's map: the tiles kept on the phone, the map itself, and the radar that needs no map at all. */
(function () {
'use strict';
const SAT = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/GoogleMapsCompatible/', OFM = 'https://tiles.openfreemap.org/', SEA = 'https://tiles.openseamap.org/seamark/';
const FONT = 'Noto Sans Regular', RANGES = ['0-255', '256-511', '1536-1791', '8192-8447', '64256-64511', '64512-64767', '64768-65023', '65024-65279'];
const MAXZ = 14, MAXTILES = 6000;

/* ---------- storage: one small database, for tiles and tracks ---------- */
let dbp;
const db = () => dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open('bosla', 2);
  r.onupgradeneeded = () => { const has = r.result.objectStoreNames; if (!has.contains('tiles')) r.result.createObjectStore('tiles'); if (!has.contains('tracks')) r.result.createObjectStore('tracks', { keyPath: 'id' }); if (!has.contains('photos')) r.result.createObjectStore('photos'); };
  r.onsuccess = () => { r.result.onclose = () => { dbp = null; }; r.result.onversionchange = () => { r.result.close(); dbp = null; }; ok(r.result); }; r.onerror = () => { dbp = null; no(r.error); };
});
const run = (store, mode, f) => db().then(d => new Promise((ok, no) => { const t = d.transaction(store, mode), q = f(t.objectStore(store)); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error || q?.error); }));
const Store = {
  get: (s, k) => run(s, 'readonly', o => o.get(k)), all: s => run(s, 'readonly', o => o.getAll()), has: (s, k) => run(s, 'readonly', o => o.count(k)),
  put: (s, v, k) => run(s, 'readwrite', o => k === undefined ? o.put(v) : o.put(v, k)), del: (s, keys) => run(s, 'readwrite', o => { for (const k of [].concat(keys)) o.delete(k); })
};

/* ---------- tiles: the saved copy first, the network after ---------- */
let tmpl;
const vector = () => tmpl ||= fetch(OFM + 'planet').then(r => r.json()).then(j => j.tiles[0]).catch(e => { tmpl = null; throw e; });
async function address(key) {   // keys: v/z/x/y (map), s/z/x/y (satellite), m/z/x/y (sea marks), g/font/range (letters)
  const [k, a, b, c] = key.split('/');
  if (k === 'v') return (await vector()).replace('{z}', a).replace('{x}', b).replace('{y}', c);
  if (k === 's') return `${SAT}${a}/${c}/${b}.jpg`;
  if (k === 'm') return `${SEA}${a}/${b}/${c}.png`;
  return `${OFM}fonts/${encodeURIComponent(a)}/${b}.pbf`;
}
async function pull(key, signal) {
  const r = await fetch(await address(key), { signal, credentials: 'omit' });
  if (r.status === 404 || r.status === 204) return new ArrayBuffer(0);   // nothing there (open sea): remembered as empty
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.arrayBuffer();
}
const BLANK = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
async function load(req, ctl) {
  const key = decodeURIComponent(req.url.slice(8)); let data;
  try { data = await Store.get('tiles', key); } catch { /* storage refused: use the network */ }
  data ||= await pull(key, ctl.signal);
  if (!data.byteLength && /^[sm]/.test(key)) data = BLANK.slice().buffer;
  return { data };
}

const keysOf = a => [...Geo.tiles(a.box, 0, a.z).map(t => 'v/' + t.join('/')), ...(a.sat ? Geo.tiles(a.box, 5, a.z).map(t => 's/' + t.join('/')) : []), ...(a.sea ? Geo.tiles(a.box, 9, Math.min(a.z, 13)).map(t => 'm/' + t.join('/')) : []), ...RANGES.map(r => `g/${FONT}/${r}`)];
function plan(box, sat, sea) {   // the deepest zoom that still fits
  for (let z = MAXZ; z > 5; z--) {
    const v = Geo.count(box, 0, z), s = sat ? Geo.count(box, 5, z) : 0, m = sea ? Geo.count(box, 9, Math.min(z, 13)) : 0;
    if (v + s + m <= MAXTILES) return { z, n: v + s + m, mb: Math.max(1, Math.round((5000 + v * 12 + s * 9 + m * .3) / 1000)) };
  }
  return null;
}
async function saveArea(a, signal, step) {
  const keys = keysOf(a); let done = 0, fail = 0, bytes = 0, i = 0;
  const one = async () => {
    while (i < keys.length && !signal.aborted) {
      const k = keys[i++];
      try {
        const old = await Store.get('tiles', k);
        if (old) bytes += old.byteLength;
        else { const d = await pull(k, signal).catch(e => { if (signal.aborted) throw e; return pull(k, signal); }); await Store.put('tiles', d, k); bytes += d.byteLength; }
      } catch (e) { if (signal.aborted) return; if (e?.name === 'QuotaExceededError') throw e; fail++; }
      step(++done, keys.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, one));
  return { bytes, fail, total: keys.length };
}
async function dropArea(a, rest) {   // tiles another saved area also needs stay
  const keep = new Set(rest.flatMap(keysOf)); await Store.del('tiles', keysOf(a).filter(k => !keep.has(k) && k[0] !== 'g'));
}

/* ---------- the map ---------- */
const PAL = {
  tac: { land: '#1d2217', sea: '#0c1a1f', sand: '#252a1b', green: '#22301a', town: '#2b3022', road: '#7f8a68', major: '#c3cda6', track: '#9a8f5e', line: '#5d6a48', text: '#dfe6cf', halo: '#0e110b' },
  gold: { land: '#14110c', sea: '#070b0f', sand: '#1a160f', green: '#171a10', town: '#211b12', road: '#77684a', major: '#c9a558', track: '#8c7646', line: '#59492c', text: '#f1e4c6', halo: '#080706' },
  sport: { land: '#f3f0e6', sea: '#a9d3e6', sand: '#efe4c4', green: '#d5e6c2', town: '#e2ddd0', road: '#9a958a', major: '#c9701a', track: '#8a6b34', line: '#8d8a82', text: '#14170f', halo: '#ffffff' },
  night: { land: '#120303', sea: '#000000', sand: '#170404', green: '#150303', town: '#1f0605', road: '#7a1d14', major: '#b52d1f', track: '#8a2217', line: '#571410', text: '#ff5a45', halo: '#000000' }
};
function style(o) {
  const p = PAL[o.night ? 'night' : o.theme], V = (id, type, layer, extra) => ({ id, type, source: 'v', 'source-layer': layer, ...extra });
  const name = ['coalesce', ['get', 'name:ar'], ['get', 'name']], w = (...s) => ['interpolate', ['exponential', 1.5], ['zoom'], ...s];
  const text = (id, layer, size, extra = {}) => V(id, 'symbol', layer, { ...extra, layout: { 'text-field': name, 'text-font': [FONT], 'text-size': size, 'text-max-width': 7, ...extra.layout }, paint: { 'text-color': p.text, 'text-halo-color': p.halo, 'text-halo-width': 1.5 } });
  const fill = (id, layer, c, filter, op = 1) => V(id, 'fill', layer, { ...(filter && { filter }), paint: { 'fill-color': c, 'fill-opacity': op } });
  const road = (id, cls, c, width, dash) => V(id, 'line', 'transportation', { filter: ['in', ['get', 'class'], ['literal', cls]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c, 'line-width': width, ...(dash && { 'line-dasharray': dash }) } });
  const sat = o.sat && !o.night;   // no photo is dark enough for night eyes
  return {
    version: 8, glyphs: 'bosla://g/{fontstack}/{range}',
    sources: {
      v: { type: 'vector', tiles: ['bosla://v/{z}/{x}/{y}'], maxzoom: 14, attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' },
      ...(sat && { s: { type: 'raster', tiles: ['bosla://s/{z}/{x}/{y}'], tileSize: 256, maxzoom: 14, attribution: '<a href="https://s2maps.eu">Sentinel-2 cloudless</a> by EOX (Copernicus 2016)' } }),
      ...(o.sea && { m: { type: 'raster', tiles: ['bosla://m/{z}/{x}/{y}'], tileSize: 256, minzoom: 9, maxzoom: 13, attribution: '© OpenSeaMap' } }),
      me: { type: 'geojson', data: EMPTY }, go: { type: 'geojson', data: EMPTY }, trail: { type: 'geojson', data: EMPTY }, areas: { type: 'geojson', data: EMPTY }, rings: { type: 'geojson', data: EMPTY }, meas: { type: 'geojson', data: EMPTY }
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': p.land } },
      ...(sat ? [{ id: 'sat', type: 'raster', source: 's', paint: {} }] : [
        fill('sand', 'landcover', p.sand, ['==', ['get', 'class'], 'sand']), fill('green', 'landcover', p.green, ['in', ['get', 'class'], ['literal', ['grass', 'wood', 'farmland', 'wetland']]], .8),
        fill('town', 'landuse', p.town, ['in', ['get', 'class'], ['literal', ['residential', 'industrial', 'commercial', 'military']]]), fill('water', 'water', p.sea),
        V('stream', 'line', 'waterway', { paint: { 'line-color': p.sea, 'line-width': 1.4 } }),
        V('build', 'fill', 'building', { minzoom: 14, paint: { 'fill-color': p.line, 'fill-opacity': .45 } })]),
      road('path', ['path', 'track'], p.track, w(8, .8, 16, 3), [2, 1.6]),
      road('minor', ['minor', 'service', 'tertiary', 'secondary'], p.road, w(8, .5, 16, 6)),
      road('major', ['motorway', 'trunk', 'primary'], p.major, w(5, .6, 16, 9)),
      V('border', 'line', 'boundary', { filter: ['all', ['<=', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': p.text, 'line-opacity': .55, 'line-width': 1.2, 'line-dasharray': [4, 2, 1, 2] } }),
      ...(o.sea ? [{ id: 'marks', type: 'raster', source: 'm', paint: o.night ? { 'raster-saturation': -1, 'raster-brightness-max': .35 } : {} }] : []),
      text('roads', 'transportation_name', 12, { minzoom: 12, layout: { 'symbol-placement': 'line' } }),
      text('waters', 'water_name', 13), text('peaks', 'mountain_peak', 12, { minzoom: 10 }),
      text('villages', 'place', 13, { minzoom: 9, filter: ['!', ['in', ['get', 'class'], ['literal', ['city', 'town', 'country', 'state', 'continent']]]] }),
      text('towns', 'place', 15, { minzoom: 6, filter: ['==', ['get', 'class'], 'town'] }), text('cities', 'place', 18, { filter: ['in', ['get', 'class'], ['literal', ['city', 'country']]] }),
      { id: 'areas', type: 'line', source: 'areas', paint: { 'line-color': p.text, 'line-width': 1.5, 'line-dasharray': [3, 3], 'line-opacity': .6 } },
      { id: 'trail0', type: 'line', source: 'trail', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': p.halo, 'line-width': 7 } },
      { id: 'trail', type: 'line', source: 'trail', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': p.text, 'line-width': 3.5 } },
      { id: 'go0', type: 'line', source: 'go', paint: { 'line-color': p.halo, 'line-width': 7 } },
      { id: 'go', type: 'line', source: 'go', layout: { 'line-cap': 'round' }, paint: { 'line-color': o.go, 'line-width': 4 } },
      { id: 'rings', type: 'line', source: 'rings', paint: { 'line-color': o.go, 'line-width': 2.5, 'line-dasharray': [2, 1.5] } },
      { id: 'meas0', type: 'line', source: 'meas', paint: { 'line-color': p.halo, 'line-width': 7 } }, { id: 'meas', type: 'line', source: 'meas', paint: { 'line-color': o.go, 'line-width': 3.5, 'line-dasharray': [2, 1] } },
      { id: 'measdots', type: 'circle', source: 'meas', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 6, 'circle-color': o.go, 'circle-stroke-color': p.halo, 'circle-stroke-width': 2.5 } },
      { id: 'acc', type: 'fill', source: 'me', paint: { 'fill-color': o.go, 'fill-opacity': .14 } }
    ]
  };
}
const EMPTY = { type: 'FeatureCollection', features: [] };
const line = pts => pts && pts.length > 1 ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts.map(p => [p[1], p[0]]) } } : EMPTY;
const ring = (p, r) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [Array.from({ length: 49 }, (_, i) => { const a = i / 24 * Math.PI; return [p.lng + r * Math.sin(a) / (111320 * Math.cos(p.lat * Math.PI / 180)), p.lat + r * Math.cos(a) / 110574]; })] } });
const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.append(s); });

let map, me, pins = [], data = {}, libs;
async function open(el, opts, view, on) {
  if (map) return map;
  await (libs ||= script('lib/maplibre-gl-csp.js').catch(e => { libs = null; throw e; }));
  if (map) return map;
  maplibregl.setWorkerUrl(new URL('lib/maplibre-gl-csp-worker.js', document.baseURI).href);
  maplibregl.addProtocol('bosla', load);
  if (maplibregl.getRTLTextPluginStatus() === 'unavailable') maplibregl.setRTLTextPlugin(new URL('lib/mapbox-gl-rtl-text.js', document.baseURI).href, false).catch(() => {});
  map = new maplibregl.Map({ container: el, style: style(opts), center: [view.lng, view.lat], zoom: view.zoom, maxZoom: 18, attributionControl: false, pitchWithRotate: false, touchPitch: false, fadeDuration: 0 });
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
  map.on('style.load', () => draw()); map.on('click', e => on.tap({ lat: e.lngLat.lat, lng: e.lngLat.wrap().lng }));
  map.on('dragstart', on.drag); map.on('moveend', () => { const c = map.getCenter(); on.move({ lat: c.lat, lng: c.lng, zoom: map.getZoom() }); });
  map.on('error', e => on.error?.(e.error));
  const m = document.createElement('div'); m.className = 'me'; m.innerHTML = '<svg viewBox="-15 -15 30 30"><path d="M0-14 10 11 0 5.5-10 11z" fill="var(--go)" stroke="var(--bg)" stroke-width="2.5"/></svg>';
  me = new maplibregl.Marker({ element: m, rotationAlignment: 'map', pitchAlignment: 'map' });
  return map;
}
function draw(d) {
  if (d) data = { ...data, ...d };
  if (!map || !map.getSource('go')) return;
  const { pos, hdg, line: l, trail, areas } = data, set = (k, v) => map.getSource(k).setData(v);
  if (!d || d.pos || d.hdg !== undefined) { if (pos) { me.setLngLat([pos.lng, pos.lat]).setRotation(hdg || 0).addTo(map); } }
  if (!d || d.pos) set('me', pos && pos.acc > 15 ? ring(pos, pos.acc) : EMPTY);
  if (!d || 'line' in d) set('go', line(l)); if (!d || 'trail' in d) set('trail', line(trail));
  if (!d || 'rings' in d) set('rings', { type: 'FeatureCollection', features: (data.rings || []).map(r => ring(r, r.r)) });
  if (!d || 'meas' in d) { const m = data.meas || []; set('meas', { type: 'FeatureCollection', features: [...(m.length > 1 ? [line((m.length > 2 && data.shut ? [...m, m[0]] : m).map(q => [q.lat, q.lng]))] : []), ...m.map(q => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [q.lng, q.lat] } }))] }); }
  if (!d || 'areas' in d) set('areas', { type: 'FeatureCollection', features: (areas || []).map(a => { const [w, s, e, n] = a.box; return line([[s, w], [s, e], [n, e], [n, w], [s, w]]); }) });
}
function setPins(list, tap) {
  pins.forEach(p => p.remove()); if (!map) return;
  pins = list.map(w => { const b = document.createElement('button'); b.className = 'pin' + (w.on ? ' on' : ''); b.setAttribute('aria-label', w.name); b.innerHTML = w.icon; b.addEventListener('click', e => { e.stopPropagation(); tap(w.id); }); return new maplibregl.Marker({ element: b }).setLngLat([w.lng, w.lat]).addTo(map); });
}

/* ---------- radar: my position in the middle, everything saved around it ---------- */
const STEPS = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000], NM = 1852;
function radar(cv, o) {   // o: pos, hdg, up (degrees at the top), range, places, goal, trail, sea, dist(), colors
  const k = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight, c = cv.getContext('2d'); if (!W) return;
  if (cv.width !== Math.round(W * k) || cv.height !== Math.round(H * k)) { cv.width = Math.round(W * k); cv.height = Math.round(H * k); }
  c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, W, H);
  const X = W / 2, Y = H * .47, rad = Math.min(W / 2 - 22, H * .47 - 76), { ink, dim, line: ln, go, bg, face } = o.colors, D = Math.PI / 180, px = rad / o.range;
  const at = (brg, d) => { const a = (brg - o.up) * D; return [X + Math.sin(a) * d * px, Y - Math.cos(a) * d * px]; };
  c.direction = 'rtl'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillStyle = face; c.beginPath(); c.arc(X, Y, rad, 0, 7); c.fill();
  c.lineWidth = 1; c.strokeStyle = ln;
  for (let i = 1; i <= 4; i++) { c.beginPath(); c.arc(X, Y, rad * i / 4, 0, 7); c.stroke(); }
  for (let a = 0; a < 360; a += 30) { const r0 = a % 90 ? rad * .965 : rad / 4, t = (a - o.up) * D; c.beginPath(); c.moveTo(X + Math.sin(t) * r0, Y - Math.cos(t) * r0); c.lineTo(X + Math.sin(t) * rad, Y - Math.cos(t) * rad); c.stroke(); }
  c.font = '700 17px Plex, Num, sans-serif'; for (const [n, a] of [['ش', 0], ['ق', 90], ['ج', 180], ['غ', 270]]) { const t = (a - o.up) * D; c.fillStyle = a ? dim : o.colors.north; c.fillText(n, X + Math.sin(t) * (rad + 12), Y - Math.cos(t) * (rad + 12)); }
  c.save(); c.beginPath(); c.arc(X, Y, rad, 0, 7); c.clip();
  const spot = p => { const v = Geo.inv(o.pos, p); return { ...v, xy: at(v.brg, v.d) }; };
  if (o.trail?.length > 1) { c.strokeStyle = ink; c.lineWidth = 2.5; c.lineJoin = 'round'; c.globalAlpha = .7; c.beginPath(); const st = Math.ceil(o.trail.length / 1500); o.trail.forEach((p, i) => { if (i % st && i !== o.trail.length - 1) return; const [x, y] = spot({ lat: p[0], lng: p[1] }).xy; i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke(); c.globalAlpha = 1; }
  for (const g of o.rings || []) { const [x, y] = spot(g).xy; c.strokeStyle = go; c.lineWidth = 2; c.setLineDash([6, 5]); c.beginPath(); c.arc(x, y, Math.max(3, g.r * px), 0, 7); c.stroke(); c.setLineDash([]); }
  if (o.goal) { const [x, y] = spot(o.goal).xy; c.strokeStyle = go; c.lineWidth = 3.5; c.beginPath(); c.moveTo(X, Y); c.lineTo(x, y); c.stroke(); }
  c.restore();
  c.font = '500 13px Plex, Num, sans-serif'; const boxes = [];
  const label = (s, x, y, col) => { const w = c.measureText(s).width / 2 + 5; x = Math.max(w + 2, Math.min(W - w - 2, x)); if (boxes.some(b => Math.abs(b[0] - x) < b[2] + w && Math.abs(b[1] - y) < 18)) return; boxes.push([x, y, w]); c.fillStyle = bg; c.globalAlpha = .78; c.fillRect(x - w, y - 9, 2 * w, 18); c.globalAlpha = 1; c.fillStyle = col; c.fillText(s, x, y); };
  const dots = o.places.map(p => ({ p, on: p.on, ...spot(p) })).sort((a, b) => (b.on ? 1 : 0) - (a.on ? 1 : 0) || a.d - b.d).slice(0, 120);
  for (const q of dots) {
    const out = q.d > o.range; if (out && !q.on) continue;
    const [x, y] = out ? at(q.brg, o.range * .97) : q.xy; c.fillStyle = q.on ? go : ink; c.strokeStyle = bg; c.lineWidth = 2;
    c.beginPath();
    if (out) { const t = (q.brg - o.up) * D; c.moveTo(x + Math.sin(t) * 12, y - Math.cos(t) * 12); c.lineTo(x + Math.sin(t + 2.3) * 11, y - Math.cos(t + 2.3) * 11); c.lineTo(x + Math.sin(t - 2.3) * 11, y - Math.cos(t - 2.3) * 11); c.closePath(); }
    else c.arc(x, y, q.on ? 8 : 6, 0, 7);
    c.fill(); c.stroke(); label(`${q.p.name} · ${o.dist(q.d)}`, x, y + (y > Y + rad * .85 ? -19 : 19), q.on ? go : ink);
  }
  c.save(); c.translate(X, Y); c.rotate(((o.hdg ?? o.up) - o.up) * D); c.fillStyle = go; c.strokeStyle = bg; c.lineWidth = 2.5; c.beginPath(); c.moveTo(0, -15); c.lineTo(10, 11); c.lineTo(0, 5); c.lineTo(-10, 11); c.closePath(); c.fill(); c.stroke(); c.restore();
  for (const i of [2, 4]) label(o.dist(o.range * i / 4), X + Math.sin(.6) * rad * i / 4, Y - Math.cos(.6) * rad * i / 4, dim);
}
const ranges = sea => sea ? [.05, .1, .2, .5, 1, 2, 5, 10, 20, 50, 100, 200].map(x => x * NM) : STEPS;

window.BMap = { Store, plan, saveArea, dropArea, open, style, draw, setPins, radar, ranges, get map() { return map; } };
})();
