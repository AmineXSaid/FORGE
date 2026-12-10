<template>
  <!--
    The welcome artwork, "Velvet Bloom": the kodact TUI's "./<" drawn smooth and
    glowing on deep burgundy velvet, with a scatter of sparks. Vector, so it is
    sharp at every panel width and zoom, and the same plate in every theme.
  -->
  <div class="kodact-art" role="img" aria-label="The KodAct mark, ./<, glowing on deep burgundy">
    <span
      v-for="(s, i) in SPARKS"
      :key="i"
      class="kodact-art__spark"
      :style="{ left: `${s.x}%`, top: `${s.y}%`, width: `${s.size}px`, height: `${s.size}px`, opacity: s.opacity, animationDelay: `${s.delay}ms` }"
    />
    <svg class="kodact-art__mark" :viewBox="MARK_VECTOR.viewBox" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="kodact-art-gloss" x1="0" y1="0" x2="0" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0" class="kodact-art__hi" />
          <stop offset="0.45" class="kodact-art__mid" />
          <stop offset="1" class="kodact-art__lo" />
        </linearGradient>
      </defs>
      <circle :cx="MARK_VECTOR.dot.cx" :cy="MARK_VECTOR.dot.cy" :r="MARK_VECTOR.dot.r" fill="url(#kodact-art-gloss)" />
      <path class="kodact-art__slash" :d="pathOf(MARK_VECTOR.slash)" :stroke-width="MARK_VECTOR.stroke" />
      <path :d="pathOf(MARK_VECTOR.chevron)" stroke="url(#kodact-art-gloss)" :stroke-width="MARK_VECTOR.stroke" />
    </svg>
  </div>
</template>

<script setup lang="ts">
import { MARK_VECTOR, pathOf } from '../kodact/marks';

/** Sparks scattered over the velvet: fixed, so the plate is the same every time. */
const SPARKS = Array.from({ length: 24 }, (_, i) => ({
  x: 4 + ((i * 37) % 92),
  y: 6 + ((i * 53) % 80),
  size: 1.5 + (i % 3),
  opacity: 0.25 + (i % 5) * 0.12,
  delay: (i * 430) % 4000,
}));
</script>

<style scoped>
.kodact-art {
  aspect-ratio: 16 / 11;
  /* The card overlaps the plate's foot by 52px: the mark centres above it. */
  box-sizing: border-box;
  padding-bottom: 52px;
  background:
    radial-gradient(ellipse 60% 55% at 50% 48%, var(--kodact-velvet-core) 0%, var(--kodact-velvet-mid) 55%, var(--kodact-velvet-edge) 100%);
  border-radius: 14px;
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--kodact-velvet-paper) 8%, transparent);
  display: grid;
  overflow: hidden;
  place-items: center;
  position: relative;
  user-select: none;
  width: 100%;
}

.kodact-art__spark {
  animation: kodact-art-twinkle 4s ease-in-out infinite;
  background: var(--kodact-velvet-spark);
  border-radius: 50%;
  position: absolute;
}

.kodact-art__mark {
  filter:
    drop-shadow(0 0 4px var(--kodact-velvet-glow))
    drop-shadow(0 0 22px var(--kodact-velvet-bloom));
  overflow: visible;
  position: relative;
  width: 52%;
}

.kodact-art__mark path {
  stroke-linecap: round;
  stroke-linejoin: round;
}

.kodact-art__slash {
  stroke: var(--kodact-velvet-paper);
}

.kodact-art__hi { stop-color: var(--kodact-velvet-hi); }
.kodact-art__mid { stop-color: var(--kodact-velvet-mid-stop); }
.kodact-art__lo { stop-color: var(--kodact-velvet-lo); }

@keyframes kodact-art-twinkle {
  0%, 100% { transform: scale(1); }
  50% { transform: scale(0.4); }
}

@media (prefers-reduced-motion: reduce) {
  .kodact-art__spark {
    animation: none;
  }
}
</style>
