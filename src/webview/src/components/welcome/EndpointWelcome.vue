<template>
  <!--
    The first-run welcome. Divergence #55 in `docs/kodact-design.md`.

    Since 2026-12-10 it is drawn the way the official sign-in page is
    (`container_nqbmpA` in the reference `newLook.css`): flat on the panel's own
    ground, left-aligned, at most 31em wide;
    a small ink mark and name, plain paragraphs, compact buttons -- one filled,
    one outlined -- and a quiet note beneath. No art plate, no glow, no
    gradient: the user found the earlier version too shiny.

    Like the official login page it stands in for, it is a gate: the composer
    is hidden behind it, and the chat's header is too. KodAct gates on where
    your work is sent, and on whether anything there answers:

      no-profiles  -> Set up an endpoint   · Use the terminal
      unchecked    -> Check models         · Use the terminal
      none-healthy -> Check again          · Skip to chat

    "Skip to chat" is the one deliberate softening of the gate: a stored verdict
    can be wrong (the gateway was down for the minute the sweep ran).

    Only the official container remains (`fg-welcome__container`: the ground,
    the scrolling); everything inside is KodAct's own, on `kodact-welcome__*`
    classes, so no ported rule is overridden (rule 4).
  -->
  <div class="fg-welcome__container kodact-welcome">
    <div class="kodact-welcome__layout">
      <div class="kodact-welcome__brand" role="heading" aria-level="1" aria-label="Welcome to KodAct">
        <KodActMark :size="14" />
        <span class="kodact-welcome__name" aria-hidden="true">KodAct</span>
      </div>

      <template v-if="state === 'no-profiles'">
        <p class="kodact-welcome__headline">Connect a model to start.</p>
        <p class="kodact-welcome__lede">
          KodAct runs the <code class="kodact-welcome__code">kodact</code> agent on a model you choose: a local
          server such as <template v-for="part in PROVIDER_PARTS" :key="part.name">{{ part.name }}{{ part.after }}</template>,
          or any OpenAI- or Anthropic-compatible gateway.
        </p>
      </template>
      <template v-else>
        <p class="kodact-welcome__headline">{{ copy.title }}</p>
        <p class="kodact-welcome__lede">{{ copy.lede }}</p>

        <div class="kodact-welcome__summary" aria-live="polite">
          <p class="kodact-welcome__count" :data-tone="summary.count.tone">
            {{ summary.count.value }}<span class="kodact-welcome__countUnit">{{ summary.count.unit }}</span>
            <span class="kodact-welcome__countLabel">{{ summary.count.label }}</span>
          </p>

          <div class="kodact-welcome__bar" aria-hidden="true">
            <span
              v-for="(segment, i) in summary.segments"
              :key="i"
              class="kodact-welcome__segment"
              :data-kind="segment.kind"
              :data-ticked="segment.ticks > 0 || undefined"
              :style="{ flexGrow: segment.weight }"
            >
              <template v-if="segment.ticks > 0">
                <span
                  v-for="t in segment.ticks"
                  :key="t"
                  class="kodact-welcome__tick"
                  :data-on="t <= Math.round(segment.fill * segment.ticks) || undefined"
                  :style="{ animationDelay: `${(t - 1) * 80}ms` }"
                />
              </template>
              <span v-else class="kodact-welcome__segmentFill" :style="{ width: `${Math.round(segment.fill * 100)}%` }" />
            </span>
          </div>

          <ul class="kodact-welcome__rows" aria-label="Your endpoints">
            <li
              v-for="chip in summary.chips"
              :key="chip.name"
              class="kodact-welcome__row"
              :title="chip.detail"
            >
              <span class="kodact-welcome__dot" :data-tone="chip.tone" aria-hidden="true" />
              <span class="kodact-welcome__rowName">{{ chip.name }}</span>
              <span class="kodact-welcome__rowStatus">{{ chip.status }}</span>
            </li>
          </ul>
        </div>
      </template>

      <div class="kodact-welcome__actions">
        <button
          type="button"
          class="kodact-welcome__primary"
          :disabled="primary.busy"
          :aria-busy="primary.busy"
          :title="primary.title"
          @click="onPrimary"
        >
          <svg v-if="primary.busy" class="kodact-welcome__spinner" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M8 2a6 6 0 1 1-6 6" /></svg>
          {{ primary.label }}
        </button>
        <button
          v-if="state === 'none-healthy'"
          type="button"
          class="kodact-welcome__secondary"
          title="Open the composer anyway. Sending still works; a model that cannot answer will say so."
          @click="emit('skip')"
        >
          Skip to chat
        </button>
        <button
          v-else
          type="button"
          class="kodact-welcome__secondary"
          title="Open a terminal running KodAct"
          @click="openTerminal"
        >
          Use the terminal
        </button>
        <button
          v-if="state !== 'no-profiles'"
          type="button"
          class="kodact-welcome__secondary"
          :disabled="adding"
          title="Find a local model server, or connect a gateway"
          @click="emit('add')"
        >
          {{ adding ? 'Adding…' : 'Add another' }}
        </button>
      </div>

      <p v-if="adding" class="kodact-welcome__note kodact-welcome__note--hint" role="status">
        Answer the prompts at the top of the window.
      </p>
      <p v-else-if="state === 'no-profiles'" class="kodact-welcome__note">
        <LockIcon class="kodact-welcome__noteIcon" />
        <span>Keys stay in your OS keychain, never in <code class="kodact-welcome__code">settings.json</code>.</span>
      </p>
      <p v-else class="kodact-welcome__note">A check costs one four-token request per model.</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import KodActMark from '../kodact/KodActMark.vue';
import LockIcon from '../kodact/icons/LockIcon.vue';
import { runHostAction, transport } from '../../core/runtimeTransport';
import type { EndpointHealth } from '../../../../shared/messages';
// Which of the three states the page is in is decided by the gate, not here.
import type { EndpointWelcomeState } from '../../utils/endpointWelcome';
import { welcomeSummary } from '../../utils/welcomeSummary';

const props = defineProps<{
  state: EndpointWelcomeState;
  /** One row per profile. Empty in state A, where there are none. */
  health?: EndpointHealth[];
  /**
   * The setup flow is open. The host answers `run_endpoint_action` only when
   * the flow ends -- saved, or dismissed -- so this spans exactly the time the
   * prompts are up, and the button says so instead of looking idle.
   */
  adding?: boolean;
}>();

/** The runtimes the setup flow probes, in the order it lists them (`discover.ts`). */
const PROVIDERS = ['Ollama', 'LM Studio', 'vLLM', 'llama.cpp', 'Jan'] as const;

/** Each name with what follows it in the sentence: ", ", " and ", or nothing. */
const PROVIDER_PARTS = PROVIDERS.map((name, i) => ({
  name,
  after: i < PROVIDERS.length - 2 ? ', ' : i === PROVIDERS.length - 2 ? ' and ' : '',
}));

const emit = defineEmits<{
  /** Open the guided "Add endpoint" flow. */
  (e: 'add'): void;
  /** Sweep every profile now. */
  (e: 'check'): void;
  /** Put the gate away and show the composer. */
  (e: 'skip'): void;
}>();

const endpoints = computed<EndpointHealth[]>(() => props.health ?? []);
const checking = computed(() => endpoints.value.some((row) => row.syncing));
const summary = computed(() => welcomeSummary(endpoints.value));

/** The card's words once endpoints exist; state A has its own. */
const copy = computed(() => {
  if (checking.value) {
    return {
      title: props.state === 'none-healthy' ? 'Checking your endpoints again' : 'Your endpoints are set up',
      lede: 'KodAct is asking every model for a four-token reply. The ones that answer reach the model picker.',
    };
  }
  if (props.state === 'unchecked') {
    return {
      title: 'Your endpoints are set up',
      lede: 'KodAct has not asked their models to reply yet. Check which ones answer, and only those reach the model picker.',
    };
  }
  return {
    title: 'None of your endpoints answered',
    lede: 'A gateway can be down for a minute, a token can expire, or you may be on another network.',
  };
});

/** The one filled action: setting up in state A, checking once endpoints exist. */
const primary = computed(() => {
  if (props.state === 'no-profiles') {
    return {
      action: 'add' as const,
      busy: !!props.adding,
      // "Setting up your endpoint…" (the mock) does not fit beside "Use the
      // terminal" at a 420px sidebar; the caption above already says what to do.
      label: props.adding ? 'Setting up…' : 'Set up an endpoint',
      title: 'Find a local model server, or connect a gateway',
    };
  }
  return {
    action: 'check' as const,
    busy: checking.value,
    label: checking.value ? 'Checking…' : props.state === 'unchecked' ? 'Check models' : 'Check again',
    title: 'Send every model one four-token request and keep what answers',
  };
});

function onPrimary(): void {
  if (primary.value.action === 'add') emit('add');
  else emit('check');
}

function openTerminal(): void {
  runHostAction('open KodAct in the terminal', () =>
    transport.openClaudeInTerminal(undefined, undefined, 'bottom'),
  );
}
</script>

<style scoped>
/* ---------------------------------------------------------------------------
 * The page, after the official sign-in page's new look (reference
 * `newLook.css`, `*_nqbmpA`): padding 16px 8px, line-height 1.5, a column at
 * most 31em wide (centred by the ported container, not re-aligned here), the name about
 * 1.5em tall with 14px below it, buttons min-height 28px, padding 4px 12px,
 * 8px apart, the filled one weight 600, the other a hairline outline.
 * Sizes in em off the host's chat font size, like the rest of the webview.
 * The ground is the panel's own: the official container paints it.
 * ------------------------------------------------------------------------ */
.kodact-welcome {
  --kodact-ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  line-height: 1.5;
}

.kodact-welcome__layout {
  animation: kodact-welcome-rise 360ms var(--kodact-ease-out) both;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  max-width: 31em;
  padding: 16px 8px;
  text-align: left;
  width: 100%;
}

.kodact-welcome__brand {
  align-items: center;
  color: var(--kodact-welcome-fg);
  display: flex;
  gap: 8px;
  margin-bottom: 14px;
}

.kodact-welcome__name {
  font-size: 1.385em;
  font-weight: 600;
  letter-spacing: -0.01em;
  line-height: 1;
}

.kodact-welcome__headline {
  color: var(--kodact-welcome-fg);
  font-size: 1em;
  font-weight: 600;
  margin: 0;
}

.kodact-welcome__lede {
  color: var(--kodact-welcome-lede);
  margin: 4px 0 0;
  text-wrap: pretty;
}

.kodact-welcome__code {
  font-family: var(--app-monospace-font-family);
  font-size: 0.92em;
}

/* ---- Endpoints, once there are some ------------------------------------- */

.kodact-welcome__summary {
  display: flex;
  flex-direction: column;
  margin-top: 14px;
}

.kodact-welcome__count {
  align-items: baseline;
  color: var(--kodact-welcome-fg);
  display: flex;
  font-size: 1em;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  gap: 2px;
  margin: 0;
}

.kodact-welcome__count[data-tone='dead'] { color: var(--kodact-welcome-danger-text); }
.kodact-welcome__count[data-tone='ok'] { color: var(--kodact-welcome-success-text); }

.kodact-welcome__countUnit {
  color: var(--kodact-welcome-muted);
  font-weight: 400;
}

.kodact-welcome__countLabel {
  color: var(--kodact-welcome-muted);
  font-weight: 400;
  margin-left: 6px;
}

.kodact-welcome__bar {
  display: flex;
  gap: 6px;
  margin-top: 8px;
}

.kodact-welcome__segment {
  background: var(--kodact-welcome-track);
  border-radius: 1px;
  flex-basis: 0;
  height: 4px;
  min-width: 4px;
  overflow: hidden;
}

.kodact-welcome__segment[data-kind='hollow'] {
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--kodact-welcome-track-ring);
}

.kodact-welcome__segment[data-ticked] {
  background: transparent;
  display: flex;
  gap: 2px;
}

.kodact-welcome__tick {
  background: var(--kodact-welcome-track);
  border-radius: 1px;
  flex: 1 1 0;
  height: 4px;
}

.kodact-welcome__segment[data-kind='answered'] .kodact-welcome__tick[data-on] {
  background: var(--kodact-welcome-fill-ok);
}

.kodact-welcome__segment[data-kind='live'] .kodact-welcome__tick {
  animation: kodact-welcome-wait 1.4s ease-in-out infinite;
  background: var(--kodact-welcome-fill-live);
}

.kodact-welcome__segment[data-kind='live'] .kodact-welcome__tick[data-on] {
  animation: none;
  opacity: 1;
}

.kodact-welcome__segmentFill {
  display: block;
  height: 100%;
  transition: width 320ms var(--kodact-ease-out);
}

.kodact-welcome__segment[data-kind='live'] .kodact-welcome__segmentFill {
  animation: kodact-welcome-pulse 1.4s ease-in-out infinite;
  background: var(--kodact-welcome-fill-live);
}

.kodact-welcome__segment[data-kind='answered'] .kodact-welcome__segmentFill {
  background: var(--kodact-welcome-fill-ok);
}

/* One row per endpoint, like the official method rows: hairline, stacked. */
.kodact-welcome__rows {
  list-style: none;
  margin: 12px 0 0;
  padding: 0;
}

.kodact-welcome__row {
  align-items: center;
  border: 1px solid var(--kodact-welcome-square-border);
  display: flex;
  gap: 8px;
  padding: 6px 11px;
}

.kodact-welcome__row + .kodact-welcome__row {
  margin-top: -1px;
}

.kodact-welcome__row:first-child { border-radius: 4px 4px 0 0; }
.kodact-welcome__row:last-child { border-radius: 0 0 4px 4px; }
.kodact-welcome__row:only-child { border-radius: 4px; }

.kodact-welcome__rowName {
  color: var(--kodact-welcome-fg);
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kodact-welcome__rowStatus {
  color: var(--kodact-welcome-muted);
  flex: none;
}

.kodact-welcome__dot {
  border-radius: 50%;
  flex: none;
  height: 6px;
  width: 6px;
}

.kodact-welcome__dot[data-tone='plain'] { background: var(--kodact-welcome-dot-idle); }
.kodact-welcome__dot[data-tone='dead'] { background: var(--kodact-welcome-dot-dead); }
.kodact-welcome__dot[data-tone='ok'] { background: var(--kodact-welcome-dot-ok); }
.kodact-welcome__dot[data-tone='live'] {
  animation: kodact-welcome-pulse 1.4s ease-in-out infinite;
  background: var(--kodact-welcome-dot-live);
}

/* ---- Actions and the note ------------------------------------------------ */

.kodact-welcome__actions {
  display: flex;
  flex-wrap: wrap;
}

.kodact-welcome__primary,
.kodact-welcome__secondary {
  align-items: center;
  border: 1px solid transparent;
  border-radius: 4px;
  cursor: pointer;
  display: inline-flex;
  font-family: inherit;
  font-size: 1em;
  gap: 6px;
  line-height: 1.4;
  margin: 12px 8px 0 0;
  min-height: 28px;
  padding: 4px 12px;
  white-space: nowrap;
}

.kodact-welcome__primary {
  background-color: var(--app-button-background);
  color: var(--app-button-foreground);
  font-weight: 600;
}

.kodact-welcome__primary:hover:not(:disabled) {
  background-color: var(--app-button-hover-background);
}

.kodact-welcome__primary:disabled {
  cursor: progress;
  opacity: 0.75;
}

.kodact-welcome__secondary {
  background-color: transparent;
  border-color: var(--kodact-welcome-square-border);
  color: var(--kodact-welcome-lede);
}

.kodact-welcome__secondary:hover:not(:disabled) {
  background-color: var(--kodact-welcome-square-hover);
  color: var(--kodact-welcome-fg);
}

.kodact-welcome__secondary:disabled {
  cursor: progress;
  opacity: 0.6;
}

.kodact-welcome__primary:focus-visible,
.kodact-welcome__secondary:focus-visible {
  outline: 1px solid var(--kodact-welcome-ring);
  outline-offset: 2px;
}

.kodact-welcome__note {
  align-items: center;
  color: var(--kodact-welcome-muted);
  display: flex;
  font-size: 0.923em;
  gap: 6px;
  margin: 12px 0 0;
}

.kodact-welcome__note--hint {
  color: var(--kodact-welcome-accent-text);
}

.kodact-welcome__noteIcon {
  flex: none;
  height: 12px;
  width: 12px;
}

.kodact-welcome__spinner {
  animation: kodact-welcome-spin 900ms linear infinite;
  flex: none;
  height: 12px;
  width: 12px;
}

@keyframes kodact-welcome-rise {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}

@keyframes kodact-welcome-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}

@keyframes kodact-welcome-wait {
  0%, 100% { opacity: 0.55; }
  50% { opacity: 0.2; }
}

@keyframes kodact-welcome-spin {
  to { transform: rotate(360deg); }
}

@media (prefers-reduced-motion: reduce) {
  .kodact-welcome__layout,
  .kodact-welcome__segment[data-kind='live'] .kodact-welcome__segmentFill,
  .kodact-welcome__segment[data-kind='live'] .kodact-welcome__tick,
  .kodact-welcome__dot[data-tone='live'] {
    animation: none;
  }

  .kodact-welcome__spinner {
    animation-duration: 2.4s;
  }

  .kodact-welcome__segmentFill {
    transition: none;
  }
}
</style>
