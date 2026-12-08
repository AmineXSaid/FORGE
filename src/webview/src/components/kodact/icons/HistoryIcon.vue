<template>
  <!--
    Past conversations: a clock whose rim turns back on itself with an arrow, drawn
    to the reference image supplied for KodAct's header. Stroked in currentColor,
    padded inside the 20px icon-button box to match the new-conversation glyph.
  -->
  <svg
    width="20"
    height="20"
    viewBox="-2 -2 28 28"
    fill="none"
    stroke="currentColor"
    stroke-width="1.9"
    stroke-linecap="round"
    stroke-linejoin="round"
    xmlns="http://www.w3.org/2000/svg"
    style="display: block"
    aria-hidden="true"
  >
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
    <path d="M12 7v5l4 2" />
  </svg>
</template>
