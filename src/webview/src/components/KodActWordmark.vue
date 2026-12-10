<template>
  <!--
    The KodAct wordmark: the kodact TUI's "KodAct", drawn smooth in KodAct's own
    sans. "Kod" in paper (ink on a light theme), "Act" in the burgundy gradient,
    and a soft bloom behind the word.

    Set as text, not an SVG: the official logo slot fixes any SVG in it at 120px,
    and live text renders with the same rasterisation as the rest of the UI.
  -->
  <span
    class="fg-wordmark"
    :class="props.class"
    role="img"
    aria-label="KodAct"
    :style="{ fontSize: `${fontSize}px` }"
  ><span class="fg-wordmark__kod" aria-hidden="true">Kod</span><span class="fg-wordmark__act" aria-hidden="true">Act</span></span>
</template>

<script setup lang="ts">
import { computed } from 'vue';

interface Props {
  class?: string;
  /** Cap height in CSS px: the height of the K. */
  size?: number;
}

const props = withDefaults(defineProps<Props>(), { size: 24 });

/** Anthropic Sans bold's cap height, in em (measured from the bundled face). */
const CAP_HEIGHT = 0.72;
const fontSize = computed(() => Math.round((props.size / CAP_HEIGHT) * 10) / 10);
</script>

<style scoped>
.fg-wordmark {
  align-self: center;
  display: inline-block;
  font-family: var(--kodact-font-sans);
  font-weight: 700;
  isolation: isolate;
  letter-spacing: -0.035em;
  line-height: 1.1;
  padding: 0.12em 0.2em 0.16em;
  position: relative;
  user-select: none;
  white-space: nowrap;
}

/* The bloom: a soft burgundy halo behind the word. */
.fg-wordmark::before {
  background: radial-gradient(closest-side, var(--kodact-bloom), transparent);
  content: '';
  inset: -0.9em -0.6em;
  pointer-events: none;
  position: absolute;
  z-index: -1;
}

.fg-wordmark__kod {
  color: var(--kodact-mark-paper);
}

.fg-wordmark__act {
  -webkit-background-clip: text;
  background-clip: text;
  background-image: linear-gradient(180deg, var(--kodact-mark-hi) 8%, var(--kodact-mark-mid) 52%, var(--kodact-mark-lo) 96%);
  color: transparent;
  filter: drop-shadow(0 0.08em 0.25em var(--kodact-mark-glow));
}
</style>
