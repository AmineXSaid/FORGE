/**
 * KodAct brand geometry -- the one source for every place the logo is drawn in
 * the extension: the KodActMark component, the wordmark, the terminal banner
 * and the packaged icons written by scripts/gen-kodact-marks.mjs (which reads
 * these arrays as text, so keep them plain string literals).
 *
 * Both are copied from the kodact TUI, so the extension and the CLI wear one
 * logo (crates/kodact-cli/src/tui/brand.rs in AmineXSaid/KodAct):
 *
 * - The mark, "./<", which reads as a K: a dot, a slash, and a chevron opening
 *   to the right with its tip against the slash's middle. 20 by 12 pixels.
 *   The slash is paper (ink on a light background); the dot and the chevron
 *   wear the burgundy gloss, one colour per pixel row.
 * - The wordmark, "KodAct" in heavy 8-bit letters: seven pixels wide, ten tall,
 *   two-pixel strokes, two columns between letters. "Kod" in paper, "Act" in the
 *   gloss, and under every letter a burgundy shadow one pixel down and right.
 *
 * test/kodactMarks.spec.ts checks these rows against brand.rs's.
 *
 * The pixel rows draw the logo where only cells exist: the terminal banner.
 * Everywhere else -- the webview, the packaged icons -- the mark is the vector
 * cut below (MARK_VECTOR): the same "./<" on the same 20 by 12 box, drawn as a
 * round dot and two round-capped strokes, so it stays smooth at every size.
 */

/**
 * The mark as vectors, in the pixel mark's 20 by 12 box: the dot, the slash and
 * the chevron. Both strokes are `stroke` wide with round caps and joins; each
 * follows the centre line of its pixel run.
 */
export const MARK_VECTOR = {
  viewBox: '0 0 20 12',
  width: 20,
  height: 12,
  stroke: 2.2,
  dot: { cx: 1.35, cy: 10.65, r: 1.3 },
  slash: [[9.5, 1.1], [4.5, 10.9]],
  chevron: [[18.8, 1.1], [11.3, 6], [18.8, 10.9]],
} as const;

/** A polyline as SVG path data. */
export const pathOf = (points: ReadonlyArray<readonly [number, number]>): string =>
  'M' + points.map(([x, y]) => `${x} ${y}`).join(' L');

/**
 * The mark's pixel rows: `D` the dot, `S` the slash, `C` the chevron. brand.rs `MARK`.
 */
export const MARK: readonly string[] = [
  '........SS.......CCC',
  '........SS.....CCC..',
  '.......SS.....CCC...',
  '.......SS...CCC.....',
  '......SS...CCC......',
  '......SS.CCC........',
  '.....SS..CCC........',
  '.....SS....CCC......',
  '....SS......CCC.....',
  '....SS........CCC...',
  'DD.SS..........CCC..',
  'DD.SS............CCC',
];

/** The mark's size in pixels. */
export const MARK_W = 20;
export const MARK_H = 12;

/**
 * The wordmark's letters, K o d A c t: `X` is ink. brand.rs `GLYPHS`.
 */
export const GLYPHS: readonly (readonly string[])[] = [
  ['XX...XX', 'XX...XX', 'XX..XX.', 'XX.XX..', 'XXXX...', 'XXXX...', 'XX.XX..', 'XX..XX.', 'XX...XX', 'XX...XX'],
  ['.......', '.......', '.......', 'XXXXXXX', 'XXXXXXX', 'XX...XX', 'XX...XX', 'XX...XX', 'XXXXXXX', 'XXXXXXX'],
  ['.....XX', '.....XX', '.....XX', 'XXXXXXX', 'XXXXXXX', 'XX...XX', 'XX...XX', 'XX...XX', 'XXXXXXX', 'XXXXXXX'],
  ['XXXXXXX', 'XXXXXXX', 'XX...XX', 'XX...XX', 'XX...XX', 'XXXXXXX', 'XXXXXXX', 'XX...XX', 'XX...XX', 'XX...XX'],
  ['.......', '.......', '.......', 'XXXXXXX', 'XXXXXXX', 'XX.....', 'XX.....', 'XX.....', 'XXXXXXX', 'XXXXXXX'],
  ['.XX....', '.XX....', '.XX....', 'XXXXXX.', 'XXXXXX.', '.XX....', '.XX....', '.XX....', '.XXXXX.', '..XXXX.'],
];

/** Columns between letters. */
export const GAP = 2;
/** A letter's size in pixels. */
export const GLYPH_W = 7;
export const GLYPH_H = 10;
/** The wordmark's size in pixels: the letters, and their shadow one pixel down and right. */
export const WORDMARK_W = GLYPHS.length * GLYPH_W + (GLYPHS.length - 1) * GAP + 1;
export const WORDMARK_H = GLYPH_H + 1;

/** The gloss has one stop per pixel row of a letter: ten. */
export const GLOSS_STOPS = 10;

/** What a run of pixels is painted with. `gloss` carries its stop, 0 (top) to 9 (foot). */
export type Ink = 'paper' | 'gloss' | 'shadow';

/** A horizontal run of same-ink pixels: x, y, width, ink, and the gloss stop. */
export interface Run {
  x: number;
  y: number;
  w: number;
  ink: Ink;
  stop: number;
}

/** Merges a grid of inks (null is empty) into runs, row by row. */
function runsOf(grid: ReadonlyArray<ReadonlyArray<{ ink: Ink; stop: number } | null>>): Run[] {
  const runs: Run[] = [];
  grid.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const px = row[x];
      if (!px) {
        x++;
        continue;
      }
      let end = x + 1;
      while (end < row.length && row[end]?.ink === px.ink && row[end]?.stop === px.stop) end++;
      runs.push({ x, y, w: end - x, ink: px.ink, stop: px.stop });
      x = end;
    }
  });
  return runs;
}

/**
 * The mark as runs. The slash is paper; the dot and the chevron take the gloss
 * stop of their row, spread over the mark's twelve rows (brand.rs `mark_grid`).
 */
export function markRuns(): Run[] {
  const n = MARK.length;
  return runsOf(
    MARK.map((row, y) => {
      const stop = Math.floor((y * (GLOSS_STOPS - 1)) / (n - 1));
      return [...row].map((c) => (c === 'S' ? { ink: 'paper' as const, stop: 0 } : c === 'C' || c === 'D' ? { ink: 'gloss' as const, stop } : null));
    }),
  );
}

/** The letter (0 to 5) inked at pixel (x, y) of the wordmark, or null. */
function letterAt(x: number, y: number): number | null {
  if (x < 0 || y < 0 || y >= GLYPH_H) return null;
  const g = Math.floor(x / (GLYPH_W + GAP));
  const gx = x % (GLYPH_W + GAP);
  return g < GLYPHS.length && gx < GLYPH_W && GLYPHS[g][y][gx] === 'X' ? g : null;
}

/**
 * The wordmark as runs: "Kod" in paper, "Act" in the gloss of its row, and the
 * shadow where a letter's pixel up and to the left is inked but this one is not
 * (brand.rs `wordmark_grid`).
 */
export function wordmarkRuns(): Run[] {
  const grid = Array.from({ length: WORDMARK_H }, (_, y) =>
    Array.from({ length: WORDMARK_W }, (_, x) => {
      const g = letterAt(x, y);
      if (g !== null) return g < 3 ? { ink: 'paper' as const, stop: 0 } : { ink: 'gloss' as const, stop: y };
      return letterAt(x - 1, y - 1) !== null ? { ink: 'shadow' as const, stop: 0 } : null;
    }),
  );
  return runsOf(grid);
}

