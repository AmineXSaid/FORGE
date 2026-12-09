<template>
  <!--
    The KodAct wordmark, as the kodact TUI draws it (marks.ts): "KodAct" in
    heavy 8-bit letters, "Kod" in paper, "Act" in the burgundy gloss, and under
    every letter a burgundy shadow one pixel down and right. One SVG in the
    official logo slot. That slot fixes its SVG at 120px; the wordmark is sized
    by its own attributes and stays centred on the axis of the tip below it.

    Pixel art: each art pixel covers a whole number of device pixels
    (usePixelSnap) and is drawn with crisp edges, so it never smears.
  -->
  <svg
    class="fg-wordmark"
    :class="props.class"
    :width="width"
    :height="height"
    :viewBox="`0 0 ${WORDMARK_W} ${WORDMARK_H}`"
    shape-rendering="crispEdges"
    role="img"
    aria-label="KodAct"
    xmlns="http://www.w3.org/2000/svg"
  >
    <rect
      v-for="(r, i) in runs"
      :key="i"
      :x="r.x"
      :y="r.y"
      :width="r.w"
      height="1"
      :style="{ fill: paintOf(r) }"
    />
  </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { usePixelSnap } from '../composables/usePixelSnap';
import { GLYPH_H, WORDMARK_H, WORDMARK_W, wordmarkRuns, paintOf } from './kodact/marks';

interface Props {
  class?: string;
  /** Cap height in CSS px: the height of the K, snapped to whole device pixels per art pixel. */
  size?: number;
}

const props = withDefaults(defineProps<Props>(), { size: 24 });
const runs = wordmarkRuns();
const cap = usePixelSnap(GLYPH_H, () => props.size);
const cell = computed(() => cap.value / GLYPH_H);
const width = computed(() => WORDMARK_W * cell.value);
const height = computed(() => WORDMARK_H * cell.value);

</script>

<style scoped>
/* The official logo slot fixes its SVG at 120px wide; the wordmark is sized by
   its own attributes instead (see the template note). */
.fg-wordmark {
  width: auto;
  height: auto;
}
</style>
