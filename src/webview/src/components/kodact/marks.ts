/**
 * KodAct brand geometry -- the one source for every place the mark is drawn: the
 * KodActMark component, the wordmark, the terminal banner and the packaged icons
 * written by scripts/gen-kodact-marks.mjs. The generator reads these arrays as
 * text, so keep them plain numeric literals.
 *
 * The mark is "K + cube" on a six-module grid: the K's stem, its upper arm, and
 * in place of the lower leg the KodAct cube, kicked out of the letter -- the
 * code (the K) and the act (the cube it sets moving). The cube is the finished
 * cube of cube.ts (28 degree tilt, a vertical edge toward the viewer, lit from
 * the upper left), so the mark and the working indicator show the same object
 * from the same angle under the same light.
 *
 * Proportions: the arm is a 45 degree band, thinner than the stem (1.41 against
 * 2 modules, the stress of a geometric K). The cube keeps half a module of
 * clear space from the stem and from the arm, and stands on the baseline.
 */

/** Modules per side. Every rendered size should be a whole multiple of this. */
export const K_MODULES = 6;

/** The K's stem, as [x, y, width, height] modules. Drawn with crisp edges. */
export const K_SOLID: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 0, 2, 6], // stem
];

/**
 * The K's upper arm: the band between the lines x + y = 3.2 and x + y = 5.2,
 * from the stem to the top edge, as corner points [x, y].
 */
export const K_ARM: ReadonlyArray<readonly [number, number]> = [[2, 1.2], [3.2, 0], [5.2, 0], [2, 3.2]];

/** A cube face as its corner points [x, y], in modules. */
export type CubeFace = ReadonlyArray<readonly [number, number]>;

/**
 * The cube, as the K's lower leg: three modules wide, its left edge half a
 * module off the stem, standing on the baseline. Faces in paint order.
 * test/kodactMarks.spec.ts re-derives these from cube.ts's projection.
 */
export const K_CUBE: Readonly<Record<'top' | 'lit' | 'shade', CubeFace>> = {
  top: [[4, 2.719], [5.5, 3.423], [4, 4.127], [2.5, 3.423]],
  lit: [[2.5, 3.423], [4, 4.127], [4, 6], [2.5, 5.296]],
  shade: [[4, 4.127], [5.5, 3.423], [5.5, 5.296], [4, 6]],
};

/**
 * Face opacities for single-colour cuts (the activity bar masks its icon to one
 * colour, so only alpha separates the faces).
 */
export const K_CUBE_FLAT: Readonly<Record<'top' | 'lit' | 'shade', number>> = { top: 1, lit: 0.6, shade: 0.3 };

/** SVG path data for a polygon (a cube face, or the arm). */
export const facePath = (face: CubeFace) => 'M' + face.map(([x, y]) => `${x} ${y}`).join('L') + 'Z';
