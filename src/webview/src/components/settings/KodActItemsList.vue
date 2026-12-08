<template>
  <!--
    The Skills, Agents and Slash Commands tabs' list: what the CLI will load here, and the one
    or two ways to add more. The actions sit at the top, where the eye lands
    first, so creating the first skill is one click from an empty tab. Each row
    opens its file, since the file *is* the skill or the agent.
  -->
  <SettingsSection>
    <SettingsSubSection>
      <div class="kodact-items__header">
        <p class="kodact-items__intro">{{ intro }}</p>
        <div class="kodact-items__actions">
          <Button
            v-for="(action, i) in actions"
            :key="action.id"
            :variant="i === 0 ? 'primary' : 'secondary'"
            :aria-busy="busy === action.id"
            @click="run(action.id)"
          >
            <template #icon>
              <span
                class="codicon"
                :class="busy === action.id ? 'codicon-loading kodact-items__spin' : action.icon"
                aria-hidden="true"
              />
            </template>
            {{ action.label }}
          </Button>
        </div>
      </div>

      <div v-if="loading && !items.length" class="kodact-items__state" role="status">
        <span class="codicon codicon-loading kodact-items__spin" aria-hidden="true" />
        Loading…
      </div>

      <div v-else-if="error" class="kodact-items__state" role="alert">
        <span>{{ error }}</span>
        <Button variant="tertiary" size="small" @click="refresh">Retry</Button>
      </div>

      <div v-else-if="!items.length" class="kodact-items__empty">
        <span class="codicon kodact-items__emptyIcon" :class="emptyIcon" aria-hidden="true" />
        <p class="kodact-items__emptyTitle">{{ emptyTitle }}</p>
        <p class="kodact-items__emptyText">{{ emptyText }}</p>
      </div>

      <TransitionGroup v-else tag="ul" name="kodact-items" class="kodact-items__list">
        <li v-for="item in items" :key="item.path">
          <button type="button" class="kodact-items__row" :title="item.path" @click="open(item)">
            <span class="kodact-items__rowMain">
              <span class="kodact-items__name">
                {{ kind === 'commands' ? `/${item.name}` : item.name }}
                <span v-if="item.argumentHint" class="kodact-items__hint">{{ item.argumentHint }}</span>
              </span>
              <span v-if="item.description" class="kodact-items__description">{{ item.description }}</span>
            </span>
            <Badge v-if="item.active" variant="success" size="small">In use</Badge>
            <Badge v-if="item.agentType" variant="subtle" size="small">
              {{ item.agentType === 'hermes' ? 'Hermes' : 'Claude Code' }}
            </Badge>
            <Badge :variant="item.scope === 'project' ? 'primary' : 'subtle'" size="small">
              {{ item.scope === 'project' ? 'Project' : 'Personal' }}
            </Badge>
            <span class="codicon codicon-go-to-file kodact-items__open" aria-hidden="true" />
          </button>
        </li>
      </TransitionGroup>
    </SettingsSubSection>
  </SettingsSection>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import SettingsSection from './SettingsSection.vue';
import SettingsSubSection from './SettingsSubSection.vue';
import Button from '../Common/Button.vue';
import Badge from '../Common/Badge.vue';
import { runHostAction, transport } from '../../core/runtimeTransport';
import type { KodActAction, KodActItemEntry, KodActItemKind } from '../../../../shared/messages';

const props = defineProps<{
  kind: KodActItemKind;
  intro: string;
  emptyTitle: string;
  emptyText: string;
  emptyIcon: string;
  actions: Array<{ id: KodActAction; label: string; icon: string }>;
}>();

const items = ref<KodActItemEntry[]>([]);
const loading = ref(true);
const error = ref('');
/** The action whose prompts are open; the buttons wait until it ends. */
const busy = ref<KodActAction | undefined>(undefined);

async function refresh(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    items.value = (await transport.listKodActItems(props.kind)).items;
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    loading.value = false;
  }
}

// While one flow's prompts are open, the other buttons wait (not greyed out:
// the running one shows its spinner and the rest simply ignore the click).
function run(action: KodActAction): void {
  if (busy.value !== undefined) return;
  busy.value = action;
  runHostAction('finish that', () =>
    transport.runKodActAction(action).finally(() => {
      busy.value = undefined;
      void refresh();
    }),
  );
}

function open(item: KodActItemEntry): void {
  runHostAction(`open ${item.name}`, () => transport.openFile(item.path));
}

onMounted(refresh);
</script>

<style scoped>
.kodact-items__header {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 12px 24px;
  justify-content: space-between;
  padding: 14px;
}

.kodact-items__intro {
  color: var(--cursor-text-secondary);
  flex: 1 1 260px;
  font-size: 12px;
  line-height: 17px;
  margin: 0;
  max-width: 62ch;
}

.kodact-items__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.kodact-items__state {
  align-items: center;
  border-top: 1px solid var(--cursor-stroke-tertiary);
  color: var(--cursor-text-secondary);
  display: flex;
  font-size: 12px;
  gap: 10px;
  padding: 14px;
}

.kodact-items__empty {
  align-items: center;
  border-top: 1px solid var(--cursor-stroke-tertiary);
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 28px 16px 30px;
  text-align: center;
}

.kodact-items__emptyIcon {
  color: var(--kodact-text-subtle);
  font-size: 22px;
  margin-bottom: 6px;
}

.kodact-items__emptyTitle {
  color: var(--cursor-text-primary);
  font-size: 13px;
  font-weight: 500;
  margin: 0;
}

.kodact-items__emptyText {
  color: var(--cursor-text-secondary);
  font-size: 12px;
  line-height: 17px;
  margin: 0;
  max-width: 44ch;
}

.kodact-items__list {
  list-style: none;
  margin: 0;
  padding: 0 6px 6px;
}

.kodact-items__row {
  align-items: center;
  background: transparent;
  border: none;
  border-radius: var(--corner-radius-medium);
  border-top: 1px solid var(--cursor-stroke-tertiary);
  color: inherit;
  cursor: pointer;
  display: flex;
  font: inherit;
  gap: 12px;
  padding: 10px 8px;
  text-align: left;
  transition: background-color 120ms cubic-bezier(0.22, 1, 0.36, 1);
  width: 100%;
}

.kodact-items__row:hover {
  background: var(--kodact-surface-hover);
}

.kodact-items__row:focus-visible {
  outline: 2px solid var(--kodact-focus-ring);
  outline-offset: -2px;
}

.kodact-items__rowMain {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.kodact-items__name {
  color: var(--cursor-text-primary);
  font-family: var(--app-monospace-font-family);
  font-size: 12px;
  font-weight: 500;
}

.kodact-items__hint {
  color: var(--cursor-text-tertiary);
  font-weight: 400;
  margin-left: 4px;
}

.kodact-items__description {
  color: var(--cursor-text-secondary);
  font-size: 12px;
  line-height: 17px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kodact-items__open {
  color: var(--cursor-text-tertiary);
  opacity: 0;
  transition: opacity 120ms cubic-bezier(0.22, 1, 0.36, 1);
}

.kodact-items__row:hover .kodact-items__open,
.kodact-items__row:focus-visible .kodact-items__open {
  opacity: 1;
}

.kodact-items__spin {
  animation: kodact-items-spin 900ms linear infinite;
}

@keyframes kodact-items-spin {
  to { transform: rotate(360deg); }
}

.kodact-items-enter-active {
  transition: opacity 200ms cubic-bezier(0.22, 1, 0.36, 1), transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
}

.kodact-items-enter-from {
  opacity: 0;
  transform: translateY(4px);
}

@media (prefers-reduced-motion: reduce) {
  .kodact-items__row,
  .kodact-items__open,
  .kodact-items-enter-active {
    transition: none;
  }

  .kodact-items__spin {
    animation-duration: 2.4s;
  }
}
</style>
