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
