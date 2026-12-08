<template>
  <!--
    48b: a guard sent the model back. Markup copies LLMErrorBlock (one wrapper,
    an icon span, a message span) so the transcript oracle sees the same
    structure as the existing tip rows. KodAct-only: divergence #59.
  -->
  <div class="kodact-note-block" :data-kind="block.kind">
    <span class="kodact-note-icon"><SearchIcon /></span>
    <span class="kodact-note-message">{{ block.text }}</span>
  </div>
</template>

<script setup lang="ts">
import type { KodActNoteBlock as KodActNoteBlockType } from '../../../models/ContentBlock';
import SearchIcon from '../../kodact/icons/SearchIcon.vue';

interface Props {
  block: KodActNoteBlockType;
}

defineProps<Props>();
</script>

<style scoped>
/* The tip-row strip of InterruptBlock / LLMErrorBlock, in a muted tone. */
.kodact-note-block {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background-color: transparent;
}

.kodact-note-icon {
  display: inline-flex;
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  color: var(--kodact-text-muted);
}

.kodact-note-icon :deep(svg) {
  width: 100%;
  height: 100%;
}

.kodact-note-message {
  color: var(--kodact-text-muted);
  font-style: italic;
}
</style>
