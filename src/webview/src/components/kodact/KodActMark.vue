<template>
  <!--
    The KodAct mark, "./<", as the kodact TUI draws it (marks.ts): a dot, a
    slash in paper, and a chevron in the burgundy gloss. Pixel art, so it is
    sized to whole device pixels per art pixel (usePixelSnap) and drawn with
    crisp edges.
  -->
  <svg
    class="fg-mark"
    :width="width"
    :height="height"
    :viewBox="`0 0 ${MARK_W} ${MARK_H}`"
    shape-rendering="crispEdges"
    aria-hidden="true"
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
import { usePixelSnap } from '../../composables/usePixelSnap';
import { MARK_H, MARK_W, markRuns, paintOf } from './marks';

interface Props {
  /** Target height in CSS px; snapped to whole device pixels per art pixel. */
  size?: number;
}

const props = withDefaults(defineProps<Props>(), { size: 12 });
const runs = markRuns();
const height = usePixelSnap(MARK_H, () => props.size);
const width = computed(() => (height.value / MARK_H) * MARK_W);

</script>

<style scoped>
.fg-mark {
  display: block;
  flex-shrink: 0;
}
</style>
