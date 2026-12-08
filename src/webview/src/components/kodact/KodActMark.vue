<template>
  <!--
    The KodAct mark: the K's stem and arm, with the cube as its lower leg. Sized
    to whole device pixels per module (see usePixelSnap), so the stem's edges
    stay sharp at every display scale; the arm and the cube are antialiased.
  -->
  <svg
    class="fg-mark"
    :width="size"
    :height="size"
    :viewBox="`0 0 ${K_MODULES} ${K_MODULES}`"
    aria-hidden="true"
    xmlns="http://www.w3.org/2000/svg"
  >
    <g class="fg-mark__k">
      <rect v-for="(r, i) in K_SOLID" :key="i" :x="r[0]" :y="r[1]" :width="r[2]" :height="r[3]" shape-rendering="crispEdges" />
      <path :d="facePath(K_ARM)" />
    </g>
    <path v-for="ink in INKS" :key="ink" :class="`fg-mark__cube--${ink}`" :d="facePath(K_CUBE[ink])" />
  </svg>
</template>

<script setup lang="ts">
import { usePixelSnap } from '../../composables/usePixelSnap';
import { K_ARM, K_CUBE, K_MODULES, K_SOLID, facePath } from './marks';

interface Props {
  /** Target size in CSS px; snapped to whole device pixels per module. */
  size?: number;
}

const INKS = ['top', 'lit', 'shade'] as const;

const props = withDefaults(defineProps<Props>(), { size: 12 });
const size = usePixelSnap(K_MODULES, () => props.size);
</script>

<style scoped>
.fg-mark {
  display: block;
  flex-shrink: 0;
}

.fg-mark__k {
  fill: var(--kodact-mark-k);
}

.fg-mark__cube--top {
  fill: var(--kodact-mark-cube-top);
}

.fg-mark__cube--lit {
  fill: var(--kodact-mark-cube-lit);
}

.fg-mark__cube--shade {
  fill: var(--kodact-mark-cube-shade);
}
</style>
