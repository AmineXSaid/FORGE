<template>
  <!--
    The KodAct wordmark: the mark -- the K's stem and arm, with the cube as its
    lower leg -- then "odAct" in KodAct's own sans. One SVG in the official
    logo slot. That slot fixes its SVG at 120px; KodAct's wordmark is set larger,
    so the SVG takes its own width and stays centred on the same axis as the
    mascot and tip below it.

    The viewBox matches the rendered size 1:1, so nothing is scaled: the letters
    render at their true size with the same rasterisation as the rest of the
    UI's text, and the K's stem lands on whole device pixels. The K is sized
    first (see usePixelSnap); the text is sized so its cap height equals the K
    and set on the K's baseline.
  -->
  <svg
    class="fg-wordmark"
    :class="props.class"
    :width="width"
    :height="height"
    :viewBox="`0 0 ${width} ${height}`"
    fill="none"
    role="img"
    aria-label="KodAct"
    xmlns="http://www.w3.org/2000/svg"
  >
    <g :transform="`translate(${markX} ${markY}) scale(${module})`">
      <g class="fg-wordmark__k">
        <rect v-for="(r, i) in K_SOLID" :key="i" :x="r[0]" :y="r[1]" :width="r[2]" :height="r[3]" shape-rendering="crispEdges" />
        <path :d="facePath(K_ARM)" />
      </g>
      <path v-for="ink in INKS" :key="ink" :class="`fg-wordmark__cube--${ink}`" :d="facePath(K_CUBE[ink])" />
    </g>
    <text
      :x="nameX"
      :y="baseline"
      fill="var(--app-primary-foreground)"
      font-family="var(--kodact-font-sans)"
      :font-size="nameSize"
      font-weight="600"
    >odAct</text>
  </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { usePixelSnap } from '../composables/usePixelSnap';
import { K_ARM, K_CUBE, K_MODULES, K_SOLID, facePath } from './kodact/marks';

interface Props {
  class?: string;
  /**
   * Cap height in CSS px: the height of the K. Snapped to whole device pixels
   * per module, so the K's stem stays sharp; everything else scales from it.
   */
  size?: number;
}

const props = withDefaults(defineProps<Props>(), { size: 24 });

const INKS = ['top', 'lit', 'shade'] as const;

/** Clear space either side of the word, so antialiasing at its edges is never clipped. */
const MARGIN = 2;

/*
  KodAct Sans semibold metrics, in em, measured from the bundled face:
  cap height, the left side bearing of "o", the advance of "odAct", the
  ascender of "d" and "t" (above the cap height), and the overshoot of "o"
  below the baseline. Measured with canvas measureText at 1000px.
*/
const CAP_HEIGHT = 0.72;
const O_BEARING = 0.0375;
const NAME_ADVANCE = 2.9515;
const ASCENDER = 0.75;
const DESCENDER = 0.016;

/**
 * Where the mark's ink nearest the "o" ends, in modules: the cube's right
 * edge (K_CUBE reaches 5.5; the arm above it ends at 5.2).
 */
const CUBE_END = 5.5;
/**
 * The ink gap from the cube to the "o", in em: the word's own gap between
 * letters at this weight, so the mark reads as the word's first letter.
 */
const K_TO_O = 0.114;

const markSize = usePixelSnap(K_MODULES, () => props.size);
const module = computed(() => markSize.value / K_MODULES);
const nameSize = computed(() => markSize.value / CAP_HEIGHT);

/** From the K's left edge to the first ink of the "o". */
const oInk = computed(() => CUBE_END * module.value + K_TO_O * nameSize.value);

const wordWidth = computed(() => oInk.value + (NAME_ADVANCE - O_BEARING) * nameSize.value);
const below = computed(() => DESCENDER * nameSize.value);
/** The K sits on the baseline, with clear space above the taller of the K and the "d". */
const baseline = computed(() => MARGIN + Math.max(markSize.value, ASCENDER * nameSize.value));
/** Tall enough for the ascenders and the overshoot of the round letters. */
const height = computed(() => Math.ceil(baseline.value + below.value + MARGIN));

const width = computed(() => Math.ceil(wordWidth.value + 2 * MARGIN));
const markX = computed(() => (width.value - wordWidth.value) / 2);
const markY = computed(() => baseline.value - markSize.value);
const nameX = computed(() => markX.value + oInk.value - O_BEARING * nameSize.value);
</script>

<style scoped>
/* The official logo slot fixes its SVG at 120px wide; the wordmark is sized by
   its own attributes instead (see the template note). */
.fg-wordmark {
  width: auto;
  height: auto;
}

.fg-wordmark__k {
  fill: var(--kodact-mark-k);
}

.fg-wordmark__cube--top {
  fill: var(--kodact-mark-cube-top);
}

.fg-wordmark__cube--lit {
  fill: var(--kodact-mark-cube-lit);
}

.fg-wordmark__cube--shade {
  fill: var(--kodact-mark-cube-shade);
}
</style>
