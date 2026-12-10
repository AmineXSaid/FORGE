<template>
  <!--
    The working indicator: the KodAct mark "./<" (marks.ts MARK_VECTOR), its
    three strokes lighting in turn -- the dot, the slash, the chevron -- under a
    soft glow, then resting together before the next pass.

    It is painted in currentColor, so it takes the permission-mode tint the
    official spinner glyph takes (styles/official/spinner.css). With reduced
    motion it holds still, fully lit.
  -->
  <svg
    class="fg-pulse"
    :width="width"
    :height="height"
    :viewBox="MARK_VECTOR.viewBox"
    fill="none"
    aria-hidden="true"
    xmlns="http://www.w3.org/2000/svg"
  >
    <circle class="fg-pulse__part fg-pulse__dot" :cx="MARK_VECTOR.dot.cx" :cy="MARK_VECTOR.dot.cy" :r="MARK_VECTOR.dot.r" />
    <path class="fg-pulse__part fg-pulse__slash" :d="pathOf(MARK_VECTOR.slash)" :stroke-width="MARK_VECTOR.stroke" />
    <path class="fg-pulse__part fg-pulse__chevron" :d="pathOf(MARK_VECTOR.chevron)" :stroke-width="MARK_VECTOR.stroke" />
  </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { MARK_VECTOR, pathOf } from './marks';

interface Props {
  /** The box the mark sits in, in CSS px; the mark keeps its 20:12 shape inside it. */
  size?: number;
}

const props = withDefaults(defineProps<Props>(), { size: 16 });
const width = computed(() => props.size);
const height = computed(() => (props.size / MARK_VECTOR.width) * MARK_VECTOR.height);
</script>

<style scoped>
.fg-pulse {
  display: inline-block;
  vertical-align: middle;
  overflow: visible;
  filter: drop-shadow(0 0 0.15em color-mix(in srgb, currentColor 55%, transparent));
}

.fg-pulse path {
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.fg-pulse__dot {
  fill: currentColor;
}

.fg-pulse__part {
  opacity: 0.3;
  animation: fg-pulse-light 1.6s cubic-bezier(0.4, 0, 0.2, 1) infinite;
}

.fg-pulse__slash { animation-delay: 0.18s; }
.fg-pulse__chevron { animation-delay: 0.36s; }

@keyframes fg-pulse-light {
  0%, 100% { opacity: 0.3; }
  30%, 60% { opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .fg-pulse__part {
    animation: none;
    opacity: 1;
  }
}
</style>
