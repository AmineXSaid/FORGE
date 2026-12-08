#!/usr/bin/env node
/**
 * Draws the welcome artwork and renders the two PNGs the welcome page ships.
 *
 *     node scripts/gen-welcome-art.mjs
 *
 * The scene is the mark in three dimensions: the K's stem and arm extruded
 * into a slab, with code lines etched into the stem's face, and the cube kicked
 * out of the K's leg, sending a trail of smaller cubes up and away -- the code
 * and the acts it sets moving. It stands on a dotted floor, with a few marks
 * in the sky.
 *
 * Every solid is drawn with the projection of the mark's cube (cube.ts: a 28
 * degree tilt, a vertical edge toward the viewer, lit from the upper left), so
 * the artwork, the logo and the working indicator show one object from one
 * angle. Faces are read off the light the same way: the top in the palest
 * purple, the left face lit, the right face in shade.
 *
 * Two cuts, as the official ships `welcome-art-dark.svg` and
 * `welcome-art-light.svg` (see KodActWelcomeArt.vue):
 *   resources/kodact-welcome-dark.png   white ink, for a dark panel;
 *   resources/kodact-welcome-light.png  near-black ink, for a light one.
 * The purple solids are identical in both; only the ink (floor, trail, sky)
 * changes. Both are transparent, 1500 x 646.
 *
 * Needs Playwright and its Chromium, to rasterise the SVG.
 */
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RES = join(ROOT, 'resources');
const W = 1500;
const H = 646;

// ------------------------------------------------------------------ palette ---
// Pajamas purple stops (kodact-pajamas.css), the mark's own inks among them.
const P = {
  50: '#f4f0ff', 100: '#e1d8f9', 200: '#cbbbf2', 300: '#ac93e6', 400: '#9475db',
  500: '#7b58cf', 600: '#694cc0', 700: '#5c47a6', 800: '#493c83', 900: '#342d59', 950: '#27243e',
  brand: '#7759c2',
};
const INK = { dark: '#ffffff', light: '#18171d' };

// --------------------------------------------------------------- projection ---
// One unit is one module of the mark. The ratios are the mark's cube (marks.ts:
// three modules wide, a top face 1.408 tall, vertical edges 1.873 long).
const U = 66;
const A = U / 2;
const B = U * (0.704 / 3);
const C = U * (1.873 / 3);
/** Toward the viewer: a face is seen when its outward normal points this way. */
const VIEW = [1, 1, (2 * B) / C];
let OX = 0;
let OY = 0;
const project = ([x, y, z]) => [OX + (x - y) * A, OY + (x + y) * B - z * C];
const seen = ([nx, ny, nz]) => nx * VIEW[0] + ny * VIEW[1] + nz * VIEW[2] > 1e-9;
const f = (n) => Number(n.toFixed(2));
const pts = (poly) => poly.map(project).map(([x, y]) => `${f(x)},${f(y)}`).join(' ');

// ------------------------------------------------------------------- solids ---
/**
 * A prism: a convex outline in the letter's plane (X right, Z up), extruded
 * along Y from y0 (back) to y1 (front). Returns its visible faces, back to
 * front, each with the normal it is shaded by.
 */
function prism(outline, y0, y1) {
  const faces = [];
  const n = outline.length;
  // Outline must be counter-clockwise in (X, Z) for outward normals.
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [ax, az] = outline[i];
    const [bx, bz] = outline[(i + 1) % n];
    area += ax * bz - bx * az;
  }
  const ring = area > 0 ? outline : [...outline].reverse();
  for (let i = 0; i < n; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % n];
    const len = Math.hypot(bx - ax, bz - az);
    const normal = [(bz - az) / len, 0, -(bx - ax) / len];
    if (!seen(normal)) continue;
    faces.push({ normal, poly: [[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]] });
  }
  faces.push({ normal: [0, 1, 0], poly: ring.map(([x, z]) => [x, y1, z]), front: true });
  return faces;
}

/** An axis-aligned cube with its near-bottom corner at (x, y, z). */
const cube = (x, y, z, s) => prism([[x, z], [x + s, z], [x + s, z + s], [x, z + s]], y - s, y);

// ------------------------------------------------------------------- scene ----
// The K, in the mark's modules (marks.ts), turned upright: X = x, Z = 6 - y.
const DEPTH = 1.15;
const STEM = [[0, 0], [2, 0], [2, 6], [0, 6]];
const ARM = [[2, 6 - 1.2], [3.2, 6], [5.2, 6], [2, 6 - 3.2]];
const KICK = { x: 3.55, y: 1.05, z: 0.3, s: 2.45 }; // the cube, kicked out of the leg
const TRAIL = [
  { x: 7.2, y: -0.2, z: 3.1, s: 1.05 },
  { x: 8.5, y: -1.3, z: 4.7, s: 0.7 },
  { x: 9.6, y: -2.2, z: 5.9, s: 0.45 },
  { x: 10.5, y: -2.9, z: 6.8, s: 0.28 },
];

// Centre the scene's solids in the frame, a little left of centre so the
// trail has room to rise.
{
  const corners = [];
  for (const [x, z] of [...STEM, ...ARM]) corners.push([x, -DEPTH, z], [x, 0, z]);
  for (const c of [KICK, ...TRAIL]) {
    for (const dx of [0, c.s]) for (const dy of [0, -c.s]) for (const dz of [0, c.s]) corners.push([c.x + dx, c.y + dy, c.z + dz]);
  }
  const xy = corners.map(project);
  const minX = Math.min(...xy.map((p) => p[0]));
  const maxX = Math.max(...xy.map((p) => p[0]));
  const minY = Math.min(...xy.map((p) => p[1]));
  const maxY = Math.max(...xy.map((p) => p[1]));
  OX = W / 2 - (minX + maxX) / 2 - 10;
  OY = H / 2 - (minY + maxY) / 2 + 4;
}

// ------------------------------------------------------------------ drawing ---
const defs = `
  <defs>
    <linearGradient id="kFront" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${P[400]}"/><stop offset="1" stop-color="${P.brand}"/>
    </linearGradient>
    <linearGradient id="kTop" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${P[200]}"/><stop offset="1" stop-color="${P[300]}"/>
    </linearGradient>
    <linearGradient id="kSide" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${P[600]}"/><stop offset="1" stop-color="${P[800]}"/>
    </linearGradient>
    <linearGradient id="cTop" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${P[50]}"/><stop offset="1" stop-color="${P[200]}"/>
    </linearGradient>
    <linearGradient id="cLit" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${P[300]}"/><stop offset="1" stop-color="${P[500]}"/>
    </linearGradient>
    <linearGradient id="cShade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${P[600]}"/><stop offset="1" stop-color="${P[800]}"/>
    </linearGradient>
    <radialGradient id="pool">
      <stop offset="0" stop-color="${P[500]}" stop-opacity="0.42"/>
      <stop offset="0.6" stop-color="${P[500]}" stop-opacity="0.12"/>
      <stop offset="1" stop-color="${P[500]}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="halo">
      <stop offset="0" stop-color="${P[400]}" stop-opacity="0.30"/>
      <stop offset="1" stop-color="${P[400]}" stop-opacity="0"/>
    </radialGradient>
  </defs>`;

const fillFor = (face, kind) => {
  const [nx, , nz] = face.normal;
  if (face.front) return kind === 'k' ? 'url(#kFront)' : 'url(#cLit)';
  if (nz > 0.5) return kind === 'k' ? 'url(#kTop)' : 'url(#cTop)';
  return nx > 0 ? (kind === 'k' ? 'url(#kSide)' : 'url(#cShade)') : 'url(#kSide)';
};
const solid = (faces, kind) =>
  faces.map((face) => `<polygon points="${pts(face.poly)}" fill="${fillFor(face, kind)}"/>`).join('');

/** Hairline highlights on the edges that catch the light. */
const edge = (a, b, colour, width, opacity) => {
  const [[x1, y1], [x2, y2]] = [project(a), project(b)];
  return `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${colour}" stroke-width="${width}" stroke-opacity="${opacity}" stroke-linecap="round"/>`;
};
const cubeGlints = ({ x, y, z, s }) =>
  edge([x + s, y, z], [x + s, y, z + s], P[100], 2.2, 0.75) + // the edge toward the viewer
  edge([x, y, z + s], [x + s, y, z + s], P[50], 2.2, 0.9) + // the top's front-left edge
  edge([x + s, y, z + s], [x + s, y - s, z + s], P[100], 1.6, 0.55);

/** A soft pool of light on the floor under a solid. */
const pool = (cx, cy, r) => {
  const [px, py] = project([cx, cy, 0]);
  return `<ellipse cx="${f(px)}" cy="${f(py)}" rx="${f(r * U * 0.95)}" ry="${f(r * U * 0.38)}" fill="url(#pool)"/>`;
};

/** Code etched into the stem's face: indented lines, as a file reads. */
function codeLines() {
  const rows = [
    [0.3, 1.1], [0.55, 0.95], [0.55, 1.15], [0.8, 0.7], [0.55, 0.55],
    [0.3, 0.8], [0.3, 1.25], [0.55, 0.9], [0.55, 0.6], [0.3, 1.0],
  ];
  return rows
    .map(([indent, length], i) => {
      const z = 5.45 - i * 0.5;
      return edge([indent, 0, z], [Math.min(indent + length, 1.75), 0, z], P[100], 4.2, i % 4 === 2 ? 0.75 : 0.42);
    })
    .join('');
}

/** The floor: a dot on every grid point, fading out from the scene's centre. */
function floor(ink) {
  const dots = [];
  for (let gx = -9; gx <= 17; gx++) {
    for (let gy = -9; gy <= 9; gy++) {
      const [px, py] = project([gx, gy, 0]);
      if (px < 8 || px > W - 8 || py < 8 || py > H - 8) continue;
      const dx = (px - W * 0.47) / (W * 0.5);
      const dy = (py - H * 0.84) / (H * 0.32);
      const fade = 1 - Math.hypot(dx, dy);
      if (fade <= 0.04) continue;
      dots.push(`<circle cx="${f(px)}" cy="${f(py)}" r="2.3" fill="${ink}" fill-opacity="${f(0.34 * Math.min(1, fade * 1.6))}"/>`);
    }
  }
  return dots.join('');
}

/** The trail's path: a dotted arc from the kicked cube up through the small ones. */
function trailArc(ink) {
  const centre = (c) => project([c.x + c.s / 2, c.y - c.s / 2, c.z + c.s / 2]);
  const points = [KICK, ...TRAIL].map(centre);
  const [first, ...rest] = points;
  let d = `M${f(first[0] + 34)},${f(first[1] - 44)}`;
  for (let i = 0; i < rest.length; i++) {
    const [x, y] = rest[i];
    const [px, py] = i === 0 ? [first[0] + 34, first[1] - 44] : rest[i - 1];
    d += ` Q${f((px + x) / 2 - 6)},${f(Math.min(py, y) - 14)} ${f(x)},${f(y)}`;
  }
  return `<path d="${d}" fill="none" stroke="${ink}" stroke-opacity="0.38" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="0.1 11"/>`;
}

/** Marks in the sky: plus signs in ink, small diamonds in purple. */
function sky(ink) {
  const plus = (x, y, r, o) =>
    `<path d="M${x - r},${y}H${x + r}M${x},${y - r}V${y + r}" stroke="${ink}" stroke-opacity="${o}" stroke-width="3" stroke-linecap="round"/>`;
  const diamond = (x, y, r, c, o) => `<path d="M${x},${y - r}L${x + r * 0.62},${y}L${x},${y + r}L${x - r * 0.62},${y}Z" fill="${c}" fill-opacity="${o}"/>`;
  return [
    plus(196, 168, 11, 0.55), plus(318, 318, 8, 0.4), plus(1268, 132, 12, 0.6),
    plus(1352, 368, 8, 0.4), plus(905, 92, 9, 0.45), plus(118, 452, 7, 0.32),
    diamond(1182, 238, 13, P[300], 0.9), diamond(260, 92, 9, P[400], 0.75), diamond(1410, 262, 8, P[200], 0.8),
  ].join('');
}

function scene(ink) {
  const k = { x: 2.6, y: -DEPTH / 2 };
  const [hx, hy] = project([KICK.x + KICK.s / 2, KICK.y - KICK.s / 2, KICK.z + KICK.s / 2]);
  return [
    floor(ink),
    `<ellipse cx="${f(hx)}" cy="${f(hy)}" rx="${f(U * 3.3)}" ry="${f(U * 2.6)}" fill="url(#halo)"/>`,
    pool(k.x, k.y, 3.6),
    pool(KICK.x + KICK.s / 2, KICK.y - KICK.s / 2, 2.4),
    sky(ink),
    trailArc(ink),
    // Back to front: the K (stem, then the arm beside it), the kicked cube, the trail.
    solid(prism(STEM, -DEPTH, 0), 'k'),
    solid(prism(ARM, -DEPTH, 0), 'k'),
    edge([0, 0, 6], [2, 0, 6], P[100], 2.4, 0.8),
    edge([3.2, 0, 6], [5.2, 0, 6], P[100], 2.4, 0.8),
    edge([0, 0, 0], [0, 0, 6], P[200], 2.0, 0.5),
    codeLines(),
    solid(cube(KICK.x, KICK.y, KICK.z, KICK.s), 'c'),
    cubeGlints(KICK),
    ...TRAIL.map((c) => solid(cube(c.x, c.y, c.z, c.s), 'c') + (c.s >= 0.8 ? cubeGlints(c) : '')),
  ].join('\n');
}

const svg = (ink) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${defs}\n${scene(ink)}\n</svg>`;

// ------------------------------------------------------------------ render ---
const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  playwright = await import('playwright');
}
const browser = await playwright.chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
for (const theme of ['dark', 'light']) {
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(INK[theme])}</body></html>`);
  const file = join(RES, `kodact-welcome-${theme}.png`);
  writeFileSync(file, await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: W, height: H } }));
}
await browser.close();
console.log(`welcome art -> kodact-welcome-dark.png, kodact-welcome-light.png (${W} x ${H})`);
