// Bosla : reading positions, grids, distance, compass correction, sun, moon, tracks, map tiles.
// Run: node test/geo_test.js
const assert = require('assert'), G = require('../geo.js');
let n = 0;
const near = (a, b, e, why) => { assert(Math.abs(a - b) <= e, `${why}: ${a} is not ${b} ± ${e}`); n++; };
const LAT = 29.3759, LNG = 47.9774;
const at = (text, kind, lat = LAT, lng = LNG, e = 2e-4) => { const r = G.parse(text); assert(r && r.lat !== undefined, 'not read: ' + text); near(r.lat, lat, e, text); near(r.lng, lng, e, text); if (kind) { assert.equal(r.kind, kind, text); n++; } };
// every way people write a position
at('29.3759, 47.9774', 'dd'); at('29.3759 47.9774', 'dd'); at('29.3759,47.9774', 'dd'); at('٢٩٫٣٧٥٩، ٤٧٫٩٧٧٤', 'dd'); at('29,3759 47,9774', 'dd');
at("N 29° 22.554' E 47° 58.644'", 'ddm'); at("N29 22.554 E47 58.644", 'ddm'); at("29°22.554'N 47°58.644'E", 'ddm'); at('29 22.554 47 58.644', 'ddm'); at('29 22.554, 47 58.644', 'ddm'); at('N 29-22.554 E 047-58.644', 'ddm');
at(`29° 22' 33.2" N 47° 58' 38.6" E`, 'dms'); at('29°22′33.2″N 47°58′38.6″E', 'dms'); at(`29°22'33.2''N, 47°58'38.6''E`, 'dms'); at('29 22 33.2 47 58 38.6', 'dms'); at('29:22:33.2 N 47:58:38.6 E', 'dms'); at(`29° 22' 33.2", 47° 58' 38.6"`, 'dms');
at('شمال 29.3759 شرق 47.9774', 'dd'); at('29.3759 شمال، 47.9774 شرق', 'dd'); at('ش 29 22.554 ق 47 58.644', 'ddm'); at('29 درجة 22.554 دقيقة شمال 47 درجة 58.644 دقيقة شرق', 'ddm');
at('E 47.9774 N 29.3759', 'dd'); at('lat: 29.3759 lng: 47.9774'); at('Longitude: 47.9774 Latitude: 29.3759'); at('-33.8568, 151.2153', 'dd', -33.8568, 151.2153); at('33.8568 S 151.2153 E', 'dd', -33.8568, 151.2153); at('151.2153, -33.8568', 'dd', -33.8568, 151.2153);
// links and messages
at('https://maps.google.com/?q=29.3759,47.9774', 'link'); at('https://www.google.com/maps?q=29.3759%2C47.9774&z=17', 'link'); at('https://www.google.com/maps/@29.3759,47.9774,15z', 'link');
at('https://www.google.com/maps/place/Kuwait/@29.1,47.1,10z/data=!3m1!4b1!4m5!3m4!1s0x0!8m2!3d29.3759!4d47.9774', 'link'); at('https://www.google.com/maps/search/29.3759,+47.9774', 'link'); at('https://maps.apple.com/?ll=29.3759,47.9774&q=Pin', 'link'); at('geo:29.3759,47.9774?z=12', 'link'); at('https://waze.com/ul?ll=29.3759,47.9774&navigate=yes', 'link'); at('https://www.openstreetmap.org/?mlat=29.3759&mlon=47.9774#map=12/1/1', 'link');
at(`https://www.google.com/maps/place/29%C2%B022'33.2%22N+47%C2%B058'38.6%22E/`, 'dms');
at('[1/1/27, 5:30 PM] بو علي: السلام عليكم هذا الموقع 29.3759, 47.9774 العمق 12 متر'); at("المحدق N 29° 22.554' E 47° 58.644' العمق 12 متر", 'ddm'); at('N 29 22.554 E 47 58.644 12 متر', 'ddm');
assert(G.parse('https://maps.app.goo.gl/AbCd12345').short); assert(G.parse('شوف https://maps.app.goo.gl/AbCd12345?g_st=iw').short); at('29.3759, 47.9774 https://maps.app.goo.gl/AbCd12'); n += 2;
for (const bad of ['', 'السلام عليكم', '12345', 'اتصل 99887766', '29 75.5 47 58.6', '200.1234, 300.1234', 'Order 5 of 7 items']) { assert(!G.parse(bad), 'read from: ' + bad); n++; }
// grids, there and back
const u = G.toUTM(LAT, LNG); assert.equal(u.zone + u.band, '38R'); n++;
at(`38R ${u.e.toFixed(0)} ${u.n.toFixed(0)}`, 'utm'); at(`38 R ${u.e.toFixed(0)}mE ${u.n.toFixed(0)}mN`, 'utm'); at(`38R E 788896 N 3253000`, 'utm', ...Object.values(G.fromUTM(38, false, 788896, 3253000))); at(G.toMGRS(LAT, LNG), 'mgrs'); at(G.toMGRS(LAT, LNG).replace(/ /g, ''), 'mgrs');
const e = G.toUTM(48.8582, 2.2945); near(e.e, 448251.8, 1, 'Eiffel E'); near(e.n, 5411932.7, 1, 'Eiffel N'); assert(G.toMGRS(48.8582, 2.2945).startsWith('31U DQ 48251 1193')); n++;
at('8FVC2222+22', 'plus', 47.0000625, 8.0000625, 1e-6); at('849VCWC8+R9 Mountain View', 'plus', 37.4221, -122.0841);
for (const p of [[LAT, LNG], [-33.85, 151.2], [0.5, -0.5], [-54.8, -68.3], [70.1, 25.7]]) for (const f of ['dd', 'ddm', 'dms', 'utm', 'mgrs', 'link']) at(G.format({ lat: p[0], lng: p[1] }, f), f, p[0], p[1], 6e-5);
assert.equal(G.format({ lat: 29.3759, lng: 47.9774 }, 'ddm'), "N 29° 22.554' E 47° 58.644'"); assert.equal(G.format({ lat: 29.99999999, lng: 47 }, 'ddm'), "N 30° 00.000' E 47° 00.000'"); assert.equal(G.format({ lat: 29.99999999, lng: 47 }, 'dms'), `30° 00' 00.0" N 47° 00' 00.0" E`); n += 3;
// distance (Geoscience Australia's published line), and turns across north
const v = G.inv({ lat: -(37 + 57 / 60 + 3.7203 / 3600), lng: 144 + 25 / 60 + 29.5244 / 3600 }, { lat: -(37 + 39 / 60 + 10.1561 / 3600), lng: 143 + 55 / 60 + 35.3839 / 3600 });
near(v.d, 54972.271, .01, 'distance'); near(v.brg, 306.868, .001, 'bearing'); near(G.diff(10, 350), 20, 1e-9, 'turn'); near(G.diff(350, 10), -20, 1e-9, 'turn'); assert.equal(G.inv({ lat: 1, lng: 1 }, { lat: 1, lng: 1 }).d, 0); n++;
// the phone's direction: flat, rolled, raised, held up, past upright, sideways
for (const h of [0, 90, 200, 359]) for (const b of [0, 20, 45, 70, 85, 89.9]) near(G.diff(G.pointing(360 - h, b, 0), h), 0, .01, `raised ${b} facing ${h}`);
near(G.pointing(270, 10, 35), 90, .01, 'flat and rolled'); near(G.diff(G.pointing(90, 80, 180), 90), 0, .01, 'past upright, as browsers report it'); near(G.pointing(270, 110, 0), 90, .01, 'past upright');
near(G.pointing(0, 0, 0, 90), 90, .01, 'screen turned'); near(G.pointing(180, 0, -80, 90), G.pointing(180, 0, -88, 90), 12, 'screen turned and raised');
{ // held up facing east and twisted 10 degrees: the top edge alone said 45
  const r = Math.PI / 180, turn = (p, tw) => { const a = 270 * r, b = p * r, t = tw * r, X = [Math.cos(a), Math.sin(a), 0], Y = [-Math.cos(b) * Math.sin(a), Math.cos(b) * Math.cos(a), Math.sin(b)], Z = [Math.sin(a) * Math.sin(b), -Math.cos(a) * Math.sin(b), Math.cos(b)], x = X.map((v, i) => v * Math.cos(t) + Y[i] * Math.sin(t)), y = Y.map((v, i) => v * Math.cos(t) - X[i] * Math.sin(t)), s = Z[2] < 0 ? -1 : 1, be = Math.asin(y[2]); return [Math.atan2(-y[0] * s, y[1] * s) / r, (s < 0 ? Math.PI - be : be) / r, Math.atan2(-x[2] * s, Z[2] * s) / r]; };
  for (const p of [70, 80, 88, 95, 110]) near(G.pointing(...turn(p, 10)), 90, 1, `held up at ${p}, twisted`);
}
// NOAA's WMM2025 values for 1 Jan 2025 at sea level
near(G.declination(80, 0, Date.UTC(2025, 0, 1)), 1.28, .02, 'WMM'); near(G.declination(0, 120, Date.UTC(2025, 0, 1)), -.16, .02, 'WMM'); near(G.declination(-80, 240, Date.UTC(2025, 0, 1)), 68.78, .02, 'WMM');
near(G.qibla({ lat: LAT, lng: LNG }).brg, 224.6, .6, 'qibla from Kuwait');
// sun and moon
const day = G.skyDay(Date.UTC(2026, 11, 31, 21), LAT, LNG), hm = t => (t + 3 * 36e5) % 864e5 / 6e4;
near(hm(day.sun.rise), 6 * 60 + 42, 3, 'sunrise in Kuwait, 1 Jan'); near(hm(day.sun.set), 17 * 60 + 1, 3, 'sunset in Kuwait, 1 Jan');
near(G.moonInfo(Date.UTC(2025, 2, 5)).full, Date.UTC(2025, 2, 14, 6, 55), 15 * 6e4, 'full moon'); near(G.moonInfo(Date.UTC(2026, 7, 1)).new, Date.UTC(2026, 7, 12, 17, 37), 15 * 6e4, 'new moon');
const f = G.moonInfo(Date.UTC(2025, 2, 14, 7)), q = G.moonInfo(Date.UTC(2025, 2, 23, 12)); near(f.lit, 1, .01, 'full'); near(q.lit, .4, .15, 'quarter'); assert(f.spring && !q.spring); n++;
// tracks and tiles
const line = Array.from({ length: 50 }, (_, i) => [29 + i * 1e-4, 48]).concat(Array.from({ length: 50 }, (_, i) => [29.0049, 48 + i * 1e-4]));
assert.equal(G.simplify(line).length, 3); n++; near(G.length(line), 542 + 477, 8, 'track length');
const box = [47.5, 29, 48.5, 30], t = G.tiles(box, 0, 12); assert.equal(t.length, G.count(box, 0, 12)); assert(t.some(x => x.join() === '12,2594,1700')); assert(t.every(x => x[1] >= 0 && x[2] >= 0)); n += 3;
console.log(`BOSLA: ${n} checks passed`);
