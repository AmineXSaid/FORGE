<template>
  <!--
    The KodAct mark, "./<": the kodact TUI's logo drawn smooth (marks.ts
    MARK_VECTOR). A round dot and a chevron in the burgundy gradient, the slash
    in paper, and, when asked, a soft glow.
  -->
  <svg
    class="fg-mark"
    :class="{ 'fg-mark--glow': glow }"
    :width="width"
    :height="size"
    :viewBox="MARK_VECTOR.viewBox"
    fill="none"
    aria-hidden="true"
    xmlns="http://www.w3.org/2000/svg"
  >
    <defs>
      <linearGradient :id="gradient" x1="0" y1="0" x2="0" y2="12" gradientUnits="userSpaceOnUse">
        <stop offset="0" class="fg-mark__hi" />
        <stop offset="0.5" class="fg-mark__mid" />
        <stop offset="1" class="fg-mark__lo" />
      </linearGradient>
    </defs>
    <circle :cx="MARK_VECTOR.dot.cx" :cy="MARK_VECTOR.dot.cy" :r="MARK_VECTOR.dot.r" :fill="`url(#${gradient})`" />
    <path class="fg-mark__slash" :d="pathOf(MARK_VECTOR.slash)" :stroke-width="MARK_VECTOR.stroke" />
    <path :d="pathOf(MARK_VECTOR.chevron)" :stroke="`url(#${gradient})`" :stroke-width="MARK_VECTOR.stroke" />
  </svg>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';
import { MARK_VECTOR, pathOf } from './marks';

interface Props {
  /** Height in CSS px; the width follows the mark's 20:12 box. */
  size?: number;
  /** A soft burgundy glow around the mark. */
  glow?: boolean;
}

const props = withDefaults(defineProps<Props>(), { size: 12, glow: false });
const gradient = `kodact-mark-${useId()}`;
const width = computed(() => (props.size / MARK_VECTOR.height) * MARK_VECTOR.width);
</script>

<style scoped>
.fg-mark {
  display: block;
  flex-shrink: 0;
  overflow: visible;
}

.fg-mark path {
  stroke-linecap: round;
  stroke-linejoin: round;
}

.fg-mark__slash {
  stroke: var(--kodact-mark-paper);
}

.fg-mark__hi { stop-color: var(--kodact-mark-hi); }
.fg-mark__mid { stop-color: var(--kodact-mark-mid); }
.fg-mark__lo { stop-color: var(--kodact-mark-lo); }

.fg-mark--glow {
  filter: drop-shadow(0 0 0.12em var(--kodact-mark-glow)) drop-shadow(0 0 0.5em var(--kodact-mark-glow));
}
</style>
