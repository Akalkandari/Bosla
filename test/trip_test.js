// node test/trip_test.js
const assert = require('assert'), T = require('../trip.js'); let n = 0;
const near = (a, b, e, w) => { assert(Math.abs(a - b) <= e, `${w}: ${a} instead of ${b}`); n++; }, eq = (a, b, w) => { assert.deepEqual(a, b, w); n++; };
const P = (lat, lng, name) => ({ lat, lng, name });
near(T.path([P(29, 48), P(29.01, 48), P(29.01, 48.01)]), 1108.5 + 974, 5, 'path'); near(T.area([P(29, 48), P(29.01, 48), P(29.01, 48.01), P(29, 48.01)]), 1105.7 * 973.6, 3000, 'area'); eq(T.area([P(1, 1), P(2, 2)]), 0);
eq(T.nearest(P(29, 48), [P(29.3, 48, 'c'), P(29.1, 48, 'a'), P(29.2, 48, 'b')]).map(w => w.name), ['a', 'b', 'c']); eq(T.nearest(null, [P(1, 1, 'x'), P(2, 2, 'y')]).length, 2);
const all = { places: [{ lat: 29.1, lng: 48.1, name: 'محدق <1> & "2"', note: 'عمق 12', cat: 'hook', t: 1798750800000 }], tracks: [{ name: 'درب', pts: [[29, 48, 1798750800000], [29.1, 48.1, 0]] }], routes: [{ name: 'رحلة', stops: [P(29, 48, 'أ'), P(29.2, 48.2, 'ب')] }], cat: () => 'محدق' };
const g = T.toGPX(all), k = T.toKML(all); assert(g.includes('<wpt lat="29.1000000" lon="48.1000000"><time>2026-12-31T21:00:00.000Z</time><name>محدق &#60;1&#62; &#38; &#34;2&#34;</name>')); assert(k.includes('<coordinates>48.1000000,29.1000000</coordinates>') && k.includes('48,29 48.2,29.2')); n += 2;
// the official table of Shuwaikh for 1 January 2027: low 00:27, high 05:58, low 11:51
const at = h => Date.parse(`2027-01-01T${h}:00+03:00`), v = [[at('00:27'), 1.9, 0], [at('05:58'), 2.9, 1], [at('11:51'), 1.6, 0]];
eq(T.level(v, at('00:10')), null); eq(T.level(v, at('12:00')), null); near(T.level(v, at('00:27')).h, 1.9, .001, 'low water'); near(T.level(v, (v[0][0] + v[1][0]) / 2).h, 2.4, .001, 'half way'); near(T.level(v, at('05:57')).h, 2.9, .001, 'high water'); eq(T.level(v, at('03:00')).up, true); eq(T.level(v, at('08:00')).up, false); eq(T.level(v, at('08:00')).next[0], v[2][0]);
const H = 36e5; near(T.leaveBy(100 * H, 50000, 50000 / 3600, 36e5 / 2), (100 - 1.2 - .5) * H, 1, 'leave by');
const a = new T.Anchor(); eq([20, 45, 46, 20, 45, 46, 47, 48].map(d => a.hit(d, 40, 5, 0)), [false, false, false, false, false, false, true, true]); a.hush(1000); eq([50, 50, 50, 50].map(d => a.hit(d, 40, 5, 2000)), [false, false, false, false]); eq(a.hit(50, 40, 5, 400000), true); eq(new T.Anchor().hit(500, 40, 90, 0), false);
eq(T.passed(520, 480), 500); eq(T.passed(480, 470), null); eq(T.passed(2500, 900), 1000); eq(T.passed(1900, 1800, true), 1852);
console.log(`TRIP: ${n} checks passed`);
