// Geometry test for the pen tool: runs the REAL penRdp/penFlat source out of www/js/features/pen.js
// (no DOM needed) plus the closing heuristic. Run: node tools/test-pen.js
'use strict';
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '../www/js/features/pen.js'), 'utf8');
const util = fs.readFileSync(path.join(__dirname, '../www/js/core/util.js'), 'utf8');
function grab(name, from) {
  const box = from || src;
  const i = box.indexOf('function ' + name);
  if (i < 0) throw new Error('cannot find ' + name);
  let d = 0, j = box.indexOf('{', i);
  for (let k = j; k < box.length; k++) {
    if (box[k] === '{') d++;
    else if (box[k] === '}') { d--; if (!d) return box.slice(i, k + 1); }
  }
  throw new Error('unbalanced braces in ' + name);
}
const haversineMi = new Function(grab('haversineMi', util) + '; return haversineMi;')();
const penFlat = new Function(grab('penFlat') + '; return penFlat;')();
const penRdp = new Function('penFlat', grab('penRdp') + '; return penRdp;')(penFlat);

let fails = 0;
function ok(label, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  [' + extra + ']' : ''));
  if (!cond) fails++;
}
const cosLat = Math.cos(39.5 * Math.PI / 180);
const eps = 4 / 111320;   // 4 m in degrees (same maths as pen.js)
const toLL = a => a.map(p => ({ lat: p.lat, lng: p.lng }));

// 1. a straight line sampled every ~1 m stays 2 points
let straight = [];
for (let i = 0; i <= 100; i++) straight.push({ lat: 39.5 + i * 0.00001, lng: -89.5 });
let r = penRdp(penFlat(straight, cosLat), eps).map(p => ({ lat: p.lat, lng: p.lng }));
ok('straight 101 pts -> 2', r.length === 2, r.length + ' pts, ends kept: ' +
  (r[0].lat === straight[0].lat && r[r.length - 1].lat === straight[100].lat));

// 2. a right-angle track keeps its corner
let corner = [];
for (let i = 0; i <= 40; i++) corner.push({ lat: 39.5 + i * 0.00001, lng: -89.5 });
for (let i = 1; i <= 40; i++) corner.push({ lat: 39.5 + 0.0004, lng: -89.5 + i * 0.00001 });
r = penRdp(penFlat(corner, cosLat), eps).map(p => ({ lat: p.lat, lng: p.lng }));
ok('L-shape keeps the corner', r.length === 3, r.length + ' pts');

// 3. jitter on a straight line (GPS noise ~1 m) is smoothed away
let noisy = [];
for (let i = 0; i <= 100; i++) noisy.push({ lat: 39.5 + i * 0.00001, lng: -89.5 + (i % 2 ? 0.000009 : -0.000009) });
r = penRdp(penFlat(noisy, cosLat), eps).map(p => ({ lat: p.lat, lng: p.lng }));
ok('1 m jitter on a straight line is removed', r.length <= 4, r.length + ' pts');

// 4. closing heuristic: circle it and the ends land together -> closed
function strokeClosed(pts) {
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += haversineMi(pts[i - 1], pts[i]);
  const gap = haversineMi(pts[0], pts[pts.length - 1]);
  return { closed: pts.length > 5 && d > 0 && gap < d * 0.12, d: d, gap: gap };
}
let circle = [];
for (let a = 0; a <= 360; a += 6) {
  const rad = a * Math.PI / 180;
  circle.push({ lat: 39.5 + Math.sin(rad) * 0.002, lng: -89.5 + (Math.cos(rad) * 0.0026) });
}
let c = strokeClosed(toLL(penRdp(penFlat(circle, cosLat), eps)));
ok('circled area closes', c.closed, 'len ' + (c.d * 1609).toFixed(0) + ' m, gap ' + (c.gap * 1609).toFixed(0) + ' m');

// 5. an open stroke whose ends stay apart does NOT close
let arc = circle.slice(0, 40);
c = strokeClosed(arc);
ok('open arc stays open', !c.closed, 'gap ' + (c.gap * 1609).toFixed(0) + ' m of ' + (c.d * 1609).toFixed(0) + ' m');

// 6. a long drag that ends near the start but is far from closing (a big U) stays open
let u = [{ lat: 39.5, lng: -89.5 }];
for (let i = 1; i <= 60; i++) u.push({ lat: 39.5, lng: -89.5 + i * 0.0002 });
for (let i = 1; i <= 60; i++) u.push({ lat: 39.5 + i * 0.0002, lng: -89.488 });
c = strokeClosed(u);
ok('big U stays open', !c.closed, 'gap ' + (c.gap * 1609).toFixed(0) + ' m of ' + (c.d * 1609).toFixed(0) + ' m');

console.log(fails ? '\n' + fails + ' FAILED' : '\nall geometry tests passed');
process.exit(fails ? 1 : 0);
