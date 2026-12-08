<template>
  <button
    class="cursor-button"
    :class="[
      `cursor-button-${variant}`,
      size === 'small' ? 'cursor-button-small' : '',
      clickable && !disabled ? `cursor-button-${variant}-clickable` : 'cursor-button-not-clickable',
      { disabled }
    ]"
    :disabled="disabled"
    @click="handleClick"
  >
    <slot name="icon"></slot>
    <slot></slot>
  </button>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  variant?: 'primary' | 'secondary' | 'tertiary' | 'danger'
  size?: 'small' | 'medium'
  disabled?: boolean
  clickable?: boolean
}>(), {
  variant: 'primary',
  size: 'medium',
  clickable: true
})

const emit = defineEmits<{
  (e: 'click', event: MouseEvent): void
}>()

const handleClick = (event: MouseEvent) => {
  emit('click', event)
}
</script>

<style>
/*
 * Settings buttons. One geometry for every variant -- 28px tall, 6px corners,
 * 12px text at weight 500, 12px of side padding -- so a row of mixed buttons
 * lines up, and one set of states: a colour step on hover, a small give on
 * press, a ring for the keyboard. Primary is the brand fill KodAct's composer
 * uses for send; the rest step down from it.
 */
.cursor-button {
    align-items: center;
    border: 1px solid transparent;
    border-radius: var(--corner-radius-medium);
    color: var(--vscode-foreground);
    cursor: pointer;
    display: inline-flex;
    flex: none;
    font-family: inherit;
    font-size: 12px;
    font-weight: 500;
    gap: 6px;
    justify-content: center;
    line-height: 16px;
    min-height: 28px;
    padding: 0 12px;
    background: transparent;
    white-space: nowrap;
    transition:
        background-color 140ms cubic-bezier(0.22, 1, 0.36, 1),
        border-color 140ms cubic-bezier(0.22, 1, 0.36, 1),
        box-shadow 140ms cubic-bezier(0.22, 1, 0.36, 1),
        transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
}

.cursor-button .codicon {
    font-size: 14px;
}

.cursor-button-small {
    font-size: 12px;
    min-height: 24px;
    padding: 0 9px;
}

.cursor-button:focus-visible {
    outline: 2px solid var(--kodact-focus-ring);
    outline-offset: 2px;
}

.cursor-button:not(.disabled):not(.cursor-button-not-clickable):active {
    transform: scale(0.97);
}

/*
 * Primary: the one accent (kodact-style), flat, with the signature bottom-only
 * radius. One per view: the decisive action. Hover is the accent's own
 * pressed step, never a glow.
 */
.cursor-button-primary {
    background-color: var(--kodact-action);
    border-radius: 0 0 8px 8px;
}

.cursor-button-primary, .cursor-button-primary .codicon {
    color: var(--kodact-action-fg);
}

.cursor-button-primary-clickable:not(.disabled):hover {
    background-color: var(--kodact-action-hover);
}

/* Secondary: outlined, 8px all round, on the surface it sits on. */
.cursor-button-secondary {
    background-color: transparent;
    border-color: var(--kodact-outline);
    border-radius: 8px;
    color: var(--kodact-text);
}

.cursor-button-secondary-clickable:not(.disabled):hover {
    background-color: var(--kodact-surface-hover);
    border-color: var(--kodact-text-subtle);
}

/* Tertiary: a text button; hover is a tonal step, never the accent. */
.cursor-button-tertiary {
    border-color: transparent;
    color: var(--kodact-text-muted);
}

.cursor-button-tertiary-clickable:not(.disabled):hover {
    background-color: var(--kodact-surface-hover);
    color: var(--kodact-text);
}

.cursor-button-danger {
    background-color: var(--kodact-danger);
}

.cursor-button-danger, .cursor-button-danger .codicon {
    color: var(--kodact-on-brand);
}

.cursor-button-danger-clickable:not(.disabled):hover {
    background-color: color-mix(in srgb, var(--kodact-danger) 86%, var(--kodact-on-brand));
}

.cursor-button.disabled,
.cursor-button:disabled {
    cursor: not-allowed !important;
    opacity: .5;
}

/* Working, not unavailable: the button keeps its colour and shows a spinner. */
.cursor-button[aria-busy='true'],
.cursor-button[aria-busy='true']:disabled {
    cursor: progress !important;
    opacity: 1;
}

.cursor-button-not-clickable {
    cursor: default!important
}

.cursor-button-not-clickable:hover {
    background-color: transparent!important
}

.cursor-button.tab-focusable:focus-visible {
    outline: 2px solid var(--kodact-focus-ring);
    outline-offset: 2px
}

@media (prefers-reduced-motion: reduce) {
    .cursor-button {
        transition: none;
    }

    .cursor-button:not(.disabled):not(.cursor-button-not-clickable):active {
        transform: none;
    }
}
</style>
