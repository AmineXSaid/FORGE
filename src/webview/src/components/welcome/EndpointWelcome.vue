<template>
  <!--
    The first-run welcome: "C · Summary", the design the user chose on the design
    canvas (2026-09-26). Divergence #55 in `docs/kodact-design.md`.

    Like the official login page it stands in for, it is a gate: the composer
    is hidden behind it, and the chat's header is too (the official renders its
    login page without the header). KodAct gates on where your work is sent, and
    on whether anything there answers:

      no-profiles  -> Set up an endpoint   · Use the terminal
      unchecked    -> Check models         · Use the terminal
      none-healthy -> Check again          · Skip to chat

    plus two passing states on any of them: setting up (the add flow is open)
    and checking (a sweep is running). "Skip to chat" is the one deliberate
    softening of the gate: a stored verdict can be wrong (the gateway was down
    for the minute the sweep ran), and a hard gate on a wrong verdict strands
    the user worse than no check at all.

    Only the official container remains (`fg-welcome__container`: the ground,
    the scrolling, the centring); everything inside is KodAct's own, on
    `kodact-welcome__*` classes, so no ported rule is overridden (rule 4).
  -->
  <div class="fg-welcome__container kodact-welcome">
    <div class="kodact-welcome__layout">
      <div class="kodact-welcome__stage">
        <div class="kodact-welcome__panel">
          <KodActWelcomeArt />
        </div>

        <header class="kodact-welcome__card">
          <p class="kodact-welcome__eyebrow">KodAct for VS Code</p>
          <template v-if="state === 'no-profiles'">
            <h1 class="kodact-welcome__headline">
              From code to impact,<br><span class="kodact-welcome__accent">with any model.</span>
            </h1>
            <p class="kodact-welcome__lede">
              KodAct runs the <code class="kodact-welcome__code">kodact</code> agent in VS Code, on any endpoint:
              edits you watch live, guards against loops.
            </p>
          </template>
          <template v-else>
            <h1 class="kodact-welcome__headline">{{ copy.title }}</h1>
            <p class="kodact-welcome__lede">{{ copy.lede }}</p>
          </template>
        </header>
      </div>

      <div class="kodact-welcome__middle">
        <div v-if="state === 'no-profiles'" class="kodact-welcome__intro">
          <span class="kodact-welcome__rule" aria-hidden="true" />
          <p class="kodact-welcome__statement">
            <template v-for="part in PROVIDER_PARTS" :key="part.name">
              <span class="kodact-welcome__name">{{ part.name }}</span>{{ part.after }}
            </template>, found the moment they run. Or any
            <span class="kodact-welcome__name">OpenAI</span>- or
            <span class="kodact-welcome__name">Anthropic</span>-compatible gateway.
          </p>
        </div>

        <div v-else class="kodact-welcome__summary" aria-live="polite">
          <p class="kodact-welcome__count" :data-tone="summary.count.tone">
            {{ summary.count.value }}<span class="kodact-welcome__countUnit">{{ summary.count.unit }}</span>
          </p>
          <p class="kodact-welcome__countLabel">{{ summary.count.label }}</p>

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

          <ul class="kodact-welcome__chips" aria-label="Your endpoints">
            <li
              v-for="chip in summary.chips"
              :key="chip.name"
              class="kodact-welcome__chip"
              :title="chip.detail"
            >
              <span class="kodact-welcome__dot" :data-tone="chip.tone" aria-hidden="true" />
              {{ chip.name }} · {{ chip.status }}
            </li>
          </ul>

          <button
            type="button"
            class="kodact-welcome__add"
            :disabled="adding"
            title="Find a local model server, or connect a gateway"
            @click="emit('add')"
          >
            <PlusIcon class="kodact-welcome__addIcon" />
            {{ adding ? 'Setting up an endpoint…' : 'Add another endpoint' }}
          </button>
        </div>
      </div>

      <div class="kodact-welcome__foot">
        <p v-if="adding" class="kodact-welcome__caption kodact-welcome__caption--hint" role="status">
          <svg class="kodact-welcome__captionIcon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3M4 7l4-4 4 4" /></svg>
          <span>Answer the prompts at the top of the window.</span>
        </p>
        <p v-else-if="state === 'no-profiles'" class="kodact-welcome__caption">
          <LockIcon class="kodact-welcome__captionIcon" />
          <span>Keys stay in your OS keychain, never in <code class="kodact-welcome__code">settings.json</code>.</span>
        </p>
        <p v-else class="kodact-welcome__caption">
          <svg class="kodact-welcome__captionIcon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12.5h2M6 12.5V9M9 12.5V6M12 12.5V3" /></svg>
          <span>A check costs one four-token request per model.</span>
        </p>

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
            <ArrowRightIcon class="kodact-welcome__secondaryIcon" />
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
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import KodActWelcomeArt from './KodActWelcomeArt.vue';
import ArrowRightIcon from '../kodact/icons/ArrowRightIcon.vue';
import LockIcon from '../kodact/icons/LockIcon.vue';
import PlusIcon from '../kodact/icons/PlusIcon.vue';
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
 * The page. Divergence #55 in `docs/kodact-design.md`.
 *
 * The ported container paints with `--app-primary-background` and
 * `--app-primary-foreground`; they are re-pointed here, inside this subtree
 * only, at the welcome tokens, so the official rule still does the painting.
 * Sizes are in em off the host's chat font size (13px by default), like the
 * rest of the webview, so the page follows the user's font setting.
 * ------------------------------------------------------------------------ */
.kodact-welcome {
  --app-primary-background: var(--kodact-welcome-bg);
  --app-primary-foreground: var(--kodact-welcome-fg);
  --kodact-ease-out: cubic-bezier(0.22, 1, 0.36, 1);
}

/* A column as tall as the panel: the stage at the top, the actions at the foot. */
.kodact-welcome__layout {
  box-sizing: border-box;
  display: flex;
  flex: 1 0 auto;
  flex-direction: column;
  max-width: 460px;
  text-align: left;
  width: 100%;
}

/* ---- The art on its panel, and the card over its foot -------------------- */

.kodact-welcome__stage {
  animation: kodact-welcome-rise 600ms var(--kodact-ease-out) both;
  display: flex;
  flex-direction: column;
}

.kodact-welcome__panel {
  display: flex;
}

/* Glass over the foot of the velvet plate. */
.kodact-welcome__card {
  -webkit-backdrop-filter: blur(14px) saturate(1.2);
  backdrop-filter: blur(14px) saturate(1.2);
  background: var(--kodact-welcome-card);
  border: 1px solid var(--kodact-welcome-card-border);
  border-radius: 14px;
  box-shadow: var(--kodact-welcome-card-shadow);
  display: flex;
  flex-direction: column;
  margin: -52px 16px 0;
  padding: 18px 18px 20px;
  position: relative;
}

.kodact-welcome__eyebrow {
  color: var(--kodact-welcome-eyebrow);
  font-family: var(--app-monospace-font-family);
  font-size: 0.846em;
  font-weight: 500;
  letter-spacing: 0.14em;
  line-height: 1.4;
  margin: 0;
  text-transform: uppercase;
}

.kodact-welcome__headline {
  color: var(--kodact-welcome-fg);
  font-size: 1.846em;
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.12;
  margin: 10px 0 0;
  text-wrap: balance;
}

.kodact-welcome__accent {
  -webkit-background-clip: text;
  background-clip: text;
  background-image: linear-gradient(90deg, var(--kodact-mark-hi), var(--kodact-mark-mid) 55%, var(--kodact-mark-lo));
  color: transparent;
}

.kodact-welcome__lede {
  color: var(--kodact-welcome-lede);
  font-size: 1.077em;
  line-height: 1.5;
  margin: 10px 0 0;
  text-wrap: pretty;
}

.kodact-welcome__code {
  color: var(--kodact-welcome-fg);
  font-family: var(--app-monospace-font-family);
  font-size: 0.9em;
}

/* ---- The middle: one statement, or one count ---------------------------- */

.kodact-welcome__middle {
  animation: kodact-welcome-rise 600ms var(--kodact-ease-out) 120ms both;
  display: flex;
  flex: 1 0 auto;
  flex-direction: column;
  justify-content: center;
  padding: 24px 14px;
}

.kodact-welcome__intro {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.kodact-welcome__rule {
  background: var(--kodact-welcome-rule);
  height: 2px;
  width: 28px;
}

.kodact-welcome__statement {
  color: var(--kodact-welcome-connector);
  font-size: 1.538em;
  font-weight: 500;
  letter-spacing: -0.015em;
  line-height: 1.4;
  margin: 0;
  text-wrap: pretty;
}

.kodact-welcome__name {
  color: var(--kodact-welcome-fg);
}

.kodact-welcome__summary {
  display: flex;
  flex-direction: column;
}

.kodact-welcome__count {
  color: var(--kodact-welcome-fg);
  font-size: 3.385em;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  letter-spacing: -0.04em;
  line-height: 1;
  margin: 0;
}

.kodact-welcome__count[data-tone='live'] { color: var(--kodact-welcome-accent-text); }
.kodact-welcome__count[data-tone='dead'] { color: var(--kodact-welcome-danger-text); }
.kodact-welcome__count[data-tone='ok'] { color: var(--kodact-welcome-success-text); }

.kodact-welcome__countUnit {
  color: var(--kodact-welcome-dim);
}

.kodact-welcome__countLabel {
  color: var(--kodact-welcome-muted);
  font-size: 1em;
  margin: 6px 0 0;
}

/* One segment per endpoint, 9px apart; inside it, one tick per model 3px apart. */
.kodact-welcome__bar {
  display: flex;
  gap: 9px;
  margin-top: 16px;
}

.kodact-welcome__segment {
  background: var(--kodact-welcome-track);
  border-radius: 1px;
  box-shadow: inset 0 0 0 1px var(--kodact-welcome-track-edge);
  flex-basis: 0;
  height: 6px;
  min-width: 6px;
  overflow: hidden;
}

.kodact-welcome__segment[data-kind='hollow'] {
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--kodact-welcome-track-ring);
}

.kodact-welcome__segment[data-ticked] {
  background: transparent;
  box-shadow: none;
  display: flex;
  gap: 3px;
}

.kodact-welcome__tick {
  background: var(--kodact-welcome-track);
  border-radius: 1px;
  box-shadow: inset 0 0 0 1px var(--kodact-welcome-track-edge);
  flex: 1 1 0;
  height: 6px;
}

.kodact-welcome__segment[data-kind='answered'] .kodact-welcome__tick[data-on] {
  background: var(--kodact-welcome-fill-ok);
}

/* A check in progress: what is done holds, what is still being asked pulses. */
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

.kodact-welcome__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  list-style: none;
  margin: 14px 0 0;
  padding: 0;
}

.kodact-welcome__chip {
  align-items: center;
  background: var(--kodact-welcome-chip);
  border: 1px solid var(--kodact-welcome-chip-border);
  border-radius: 9999px;
  color: var(--kodact-welcome-chip-text);
  display: flex;
  font-size: 1em;
  gap: 6px;
  padding: 4px 11px;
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

.kodact-welcome__add {
  align-items: center;
  align-self: flex-start;
  background: transparent;
  border: 0;
  border-radius: 4px;
  color: var(--kodact-welcome-accent-text);
  cursor: pointer;
  display: flex;
  font-family: inherit;
  font-size: 1.077em;
  font-weight: 500;
  gap: 8px;
  margin: 14px -6px 0;
  min-height: 32px;
  padding: 0 6px;
}

.kodact-welcome__add:hover:not(:disabled) {
  background: var(--kodact-welcome-square-hover);
}

.kodact-welcome__add:disabled {
  cursor: progress;
  opacity: 0.7;
}

.kodact-welcome__addIcon {
  flex: none;
  height: 12px;
  width: 12px;
}

/* ---- The foot: one line of context, then the two actions ---------------- */

.kodact-welcome__foot {
  animation: kodact-welcome-rise 600ms var(--kodact-ease-out) 200ms both;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.kodact-welcome__caption {
  align-items: center;
  color: var(--kodact-welcome-muted);
  display: flex;
  font-size: 0.923em;
  gap: 8px;
  line-height: 1.45;
  margin: 0;
}

.kodact-welcome__caption--hint {
  color: var(--kodact-welcome-accent-text);
}

.kodact-welcome__captionIcon {
  flex: none;
  height: 13px;
  width: 13px;
}

.kodact-welcome__actions {
  align-items: stretch;
  display: flex;
  gap: 10px;
}

.kodact-welcome__primary,
.kodact-welcome__secondary {
  align-items: center;
  cursor: pointer;
  display: flex;
  font-family: inherit;
  font-size: 1.077em;
  font-weight: 500;
  gap: 10px;
  justify-content: center;
  letter-spacing: -0.01em;
  min-height: 44px;
  transition:
    background-color 160ms var(--kodact-ease-out),
    color 160ms var(--kodact-ease-out);
  white-space: nowrap;
}

/* The page's one filled action, in the brand gradient with a soft glow. */
.kodact-welcome__primary {
  background: linear-gradient(135deg, var(--kodact-gradient-from), var(--kodact-gradient-via) 60%, var(--kodact-gradient-to));
  border: 0;
  border-radius: 12px;
  box-shadow:
    inset 0 1px 0 color-mix(in srgb, var(--kodact-gradient-fg) 22%, transparent),
    0 10px 28px -10px var(--kodact-gradient-glow);
  color: var(--kodact-gradient-fg);
  flex: 1 1 auto;
  font-weight: 600;
  padding: 0 20px;
  transition: filter 160ms var(--kodact-ease-out), box-shadow 160ms var(--kodact-ease-out);
}

.kodact-welcome__primary:hover:not(:disabled) {
  box-shadow:
    inset 0 1px 0 color-mix(in srgb, var(--kodact-gradient-fg) 28%, transparent),
    0 12px 32px -8px var(--kodact-gradient-glow);
  filter: brightness(1.08);
}

.kodact-welcome__primary:disabled {
  cursor: progress;
  filter: saturate(0.6) brightness(0.9);
}

/* The quiet action beside it. */
.kodact-welcome__secondary {
  background: transparent;
  border: 1px solid var(--kodact-welcome-square-border);
  border-radius: 12px;
  color: var(--kodact-welcome-fg);
  flex: 0 0 auto;
  padding: 0 20px;
}

.kodact-welcome__secondary:hover {
  background: var(--kodact-welcome-square-hover);
}

.kodact-welcome__primary:focus-visible,
.kodact-welcome__secondary:focus-visible,
.kodact-welcome__add:focus-visible {
  outline: 2px solid var(--kodact-welcome-ring);
  outline-offset: 2px;
}

.kodact-welcome__secondaryIcon {
  flex: none;
  height: 12px;
  transition: transform 160ms var(--kodact-ease-out);
  width: 12px;
}

.kodact-welcome__secondary:hover .kodact-welcome__secondaryIcon {
  transform: translateX(2px);
}

.kodact-welcome__spinner {
  animation: kodact-welcome-spin 900ms linear infinite;
  flex: none;
  height: 14px;
  width: 14px;
}

@keyframes kodact-welcome-rise {
  from { opacity: 0; transform: translateY(6px); }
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

/* A very narrow panel: the pair stacks rather than squeezing its labels. */
@media (max-width: 300px) {
  .kodact-welcome__actions {
    flex-direction: column;
  }
}

@media (prefers-reduced-motion: reduce) {
  .kodact-welcome__stage,
  .kodact-welcome__middle,
  .kodact-welcome__foot,
  .kodact-welcome__segment[data-kind='live'] .kodact-welcome__segmentFill,
  .kodact-welcome__segment[data-kind='live'] .kodact-welcome__tick,
  .kodact-welcome__dot[data-tone='live'] {
    animation: none;
  }

  .kodact-welcome__spinner {
    animation-duration: 2.4s;
  }

  .kodact-welcome__primary,
  .kodact-welcome__secondary,
  .kodact-welcome__segmentFill,
  .kodact-welcome__secondaryIcon {
    transition: none;
  }

  .kodact-welcome__secondary:hover .kodact-welcome__secondaryIcon {
    transform: none;
  }
}
</style>
