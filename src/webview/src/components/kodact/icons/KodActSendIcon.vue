<template>
  <!--
    KodAct's send glyph (the user's request, 2026-09-19; the official is a thin
    arrow): a rounded arrow rising, drawn in the mark's round-capped stroke. On
    hover it lifts (styles/kodact-design.css).
    Keeps the official `sendIcon` class, so its size and colour rules still apply.
  -->
  <svg class="fg-footer__sendIcon kodact-send-glyph" viewBox="0 0 20 20" aria-hidden="true">
    <path
      class="kodact-send-arrow"
      d="M10 15.5V4.8M5.4 9.2 10 4.6l4.6 4.6"
      fill="none"
      stroke="currentColor"
      stroke-width="2.1"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
</template>
