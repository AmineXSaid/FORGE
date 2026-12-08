<template>
  <!--
    A list of strings a setting holds: permission rules, directories, server
    names, sandbox commands, announcements. One input the full width of the row
    with its Add button beside it (Enter works too), then the entries as chips.
    Entries inherited from another scope sit after them, locked, so what applies
    is visible without being editable here.
  -->
  <div class="kodact-list" :data-tone="tone">
    <form class="kodact-list__add" @submit.prevent="submit">
      <TextInput
        ref="inputEl"
        v-model="draft"
        class="kodact-list__input"
        :placeholder="placeholder"
        :monospace="monospace"
        :invalid="!!error"
        :aria-label="label"
        @keydown="onKeydown"
      />
      <Button type="button" variant="secondary" class="kodact-list__button" @click="submit">
        <template #icon><span class="codicon codicon-add" aria-hidden="true" /></template>
        {{ addLabel }}
      </Button>
    </form>
    <p v-if="error" class="kodact-list__error" role="alert">{{ error }}</p>

    <TransitionGroup
      v-if="items.length || inherited.length"
      tag="ul"
      name="kodact-list"
      class="kodact-list__chips"
      :aria-label="label"
    >
      <li v-for="(item, index) in items" :key="'own-' + item" class="kodact-list__chip" :class="{ 'kodact-list__chip--mono': monospace }">
        <span class="kodact-list__chipText" :title="item">{{ item }}</span>
        <button
          type="button"
          class="kodact-list__remove"
          :aria-label="`Remove ${item}`"
          :title="`Remove ${item}`"
          @click="$emit('remove', index)"
        >
          <span class="codicon codicon-close" aria-hidden="true" />
        </button>
      </li>
      <li
        v-for="item in inherited"
        :key="'inh-' + item"
        class="kodact-list__chip kodact-list__chip--inherited"
        :class="{ 'kodact-list__chip--mono': monospace }"
        :title="inheritedHint"
      >
        <span class="codicon codicon-lock kodact-list__lock" aria-hidden="true" />
        <span class="kodact-list__chipText">{{ item }}</span>
      </li>
    </TransitionGroup>
    <p v-else-if="emptyText" class="kodact-list__empty">{{ emptyText }}</p>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import TextInput from './TextInput.vue';
import Button from './Button.vue';

const props = withDefaults(defineProps<{
  /** Entries at the scope being edited. */
  items: string[];
  /** Entries that apply from another scope; shown, not editable. */
  inherited?: string[];
  placeholder?: string;
  /** What the list is, for screen readers and the input's label. */
  label: string;
  monospace?: boolean;
  addLabel?: string;
  /** Returns a message when a value cannot be added. */
  validate?: (value: string) => string | undefined;
  /** Colour cue for the chips: deny lists read red, allow lists green. */
  tone?: 'neutral' | 'danger' | 'warning' | 'success';
  inheritedHint?: string;
  emptyText?: string;
}>(), {
  inherited: () => [],
  placeholder: '',
  monospace: false,
  addLabel: 'Add',
  tone: 'neutral',
  inheritedHint: 'Inherited from another scope. Change it there.',
  emptyText: '',
});

const emit = defineEmits<{
  (e: 'add', value: string): void;
  (e: 'remove', index: number): void;
}>();

const draft = ref('');
const error = ref('');
const inputEl = ref<InstanceType<typeof TextInput> | null>(null);

function submit(): void {
  const value = draft.value.trim();
  if (!value) {
    error.value = '';
    inputEl.value?.focus();
    return;
  }
  if (props.items.includes(value) || props.inherited.includes(value)) {
    error.value = `"${value}" is already in the list.`;
    return;
  }
  const problem = props.validate?.(value);
  if (problem) {
    error.value = problem;
    return;
  }
  error.value = '';
  emit('add', value);
  draft.value = '';
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && draft.value) {
    event.preventDefault();
    draft.value = '';
    error.value = '';
  } else if (error.value && event.key !== 'Enter') {
    error.value = '';
  }
}
</script>

<style scoped>
.kodact-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 10px;
  width: 100%;
}

.kodact-list__add {
  display: flex;
  gap: 8px;
  margin: 0;
}

.kodact-list__input {
  flex: 1 1 auto;
}

.kodact-list__button {
  flex: none;
}

.kodact-list__error {
  color: var(--kodact-field-invalid);
  font-size: 11px;
  margin: -2px 0 0;
}

.kodact-list__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  list-style: none;
  margin: 0;
  padding: 0;
}

.kodact-list__chip {
  align-items: center;
  background: var(--kodact-chip-bg);
  border: 1px solid var(--kodact-chip-border);
  border-radius: var(--corner-radius-medium);
  color: var(--kodact-chip-fg);
  display: inline-flex;
  font-size: 12px;
  gap: 4px;
  height: 24px;
  max-width: 100%;
  padding: 0 4px 0 9px;
}

.kodact-list__chip--mono .kodact-list__chipText {
  font-family: var(--app-monospace-font-family);
  font-size: 11.5px;
}

.kodact-list__chipText {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The list's meaning, carried by its Pajamas status hue: deny red, ask orange, allow green. */
.kodact-list[data-tone='danger'] .kodact-list__chip {
  --kodact-tone: var(--kodact-danger);
}

.kodact-list[data-tone='warning'] .kodact-list__chip {
  --kodact-tone: var(--kodact-warning);
}

.kodact-list[data-tone='success'] .kodact-list__chip {
  --kodact-tone: var(--kodact-success);
}

.kodact-list:not([data-tone='neutral']) .kodact-list__chip:not(.kodact-list__chip--inherited) {
  background: color-mix(in srgb, var(--kodact-tone) 11%, transparent);
  border-color: color-mix(in srgb, var(--kodact-tone) 32%, transparent);
  color: var(--kodact-tone);
}

.kodact-list:not([data-tone='neutral']) .kodact-list__chip--inherited {
  border-color: color-mix(in srgb, var(--kodact-tone) 32%, transparent);
  color: color-mix(in srgb, var(--kodact-tone) 80%, var(--cursor-text-secondary));
}

.kodact-list__chip--inherited {
  background: transparent;
  border-style: dashed;
  color: var(--cursor-text-secondary);
  padding-right: 9px;
}

.kodact-list__lock {
  font-size: 11px;
  opacity: 0.7;
}

.kodact-list__remove {
  align-items: center;
  background: transparent;
  border: none;
  border-radius: var(--corner-radius-small);
  color: var(--cursor-text-secondary);
  cursor: pointer;
  display: inline-flex;
  height: 18px;
  justify-content: center;
  padding: 0;
  transition: background-color 120ms cubic-bezier(0.22, 1, 0.36, 1), color 120ms cubic-bezier(0.22, 1, 0.36, 1);
  width: 18px;
}

.kodact-list__remove .codicon {
  font-size: 12px;
}

.kodact-list__remove:hover {
  background: color-mix(in srgb, var(--kodact-danger) 16%, transparent);
  color: var(--kodact-danger);
}

.kodact-list__remove:focus-visible {
  outline: 2px solid var(--kodact-focus-ring);
  outline-offset: 1px;
}

.kodact-list__empty {
  color: var(--cursor-text-tertiary);
  font-size: 12px;
  margin: 0;
}

.kodact-list-enter-active,
.kodact-list-leave-active {
  transition: opacity 160ms cubic-bezier(0.22, 1, 0.36, 1), transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
}

.kodact-list-enter-from,
.kodact-list-leave-to {
  opacity: 0;
  transform: scale(0.94);
}

@media (prefers-reduced-motion: reduce) {
  .kodact-list__remove,
  .kodact-list-enter-active,
  .kodact-list-leave-active {
    transition: none;
  }
}
</style>
