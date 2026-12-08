/**
 * useSession - Vue Composable for Session
 *
 * 核心功能：
 * 1. 将 Session 类的 alien-signals 转换为 Vue refs
 * 2. 将 alien computed 转换为 Vue computed
 * 3. 提供 Vue-friendly 的 API
 *
 * 使用方法：
 * ```typescript
 * const session = new Session(...);
 * const sessionAPI = useSession(session);
 * // sessionAPI.messages 是 Vue Ref<any[]>
 * // sessionAPI.busy 是 Vue Ref<boolean>
 * ```
 */

import { computed } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import { useSignal } from '@gn8/alien-signals-vue';
import type { PermissionMode } from '@anthropic-ai/claude-agent-sdk';
import type { Session, SelectionRange } from '../core/Session';
import type { PlanComment } from '../../../shared/messages';
import type { PermissionRequest } from '../core/PermissionRequest';
import type { BaseTransport } from '../transport/BaseTransport';
import type { ModelOption } from '../../../shared/messages';
import type { ModelRow } from '../components/kodact/modelCatalog';
import type { EffortState } from '../components/kodact/effort';
import type { AgentMap, SubagentTask } from '../core/agentMap';
import type { OtherTasks } from '../core/backgroundTasks';

/**
 * useSession 返回类型
 */
export interface UseSessionReturn {
  // 基础状态
  connection: Ref<BaseTransport | undefined>;
  busy: Ref<boolean>;
  /** The SDK's `system`/`api_retry` currently in flight, if any. */
  apiRetry: Ref<{ attempt: number; maxRetries: number; status: number | null } | undefined>;
  isLoading: Ref<boolean>;
  error: Ref<string | undefined>;
  /** The official `loadFailed`: the error banner offers "Retry". */
  loadFailed: Ref<boolean>;
  /** The official `initialPrompt`: a draft for the composer, consumed once. */
  initialPrompt: Ref<string | undefined>;
  sessionId: Ref<string | undefined>;
  isExplicit: Ref<boolean>;
  lastModifiedTime: Ref<number>;

  // 核心数据
  messages: Ref<any[]>;
  messageCount: Ref<number>;
  cwd: Ref<string | undefined>;
  permissionMode: Ref<PermissionMode>;
  summary: Ref<string | undefined>;
  /** The list fields the host reads off SDKSessionInfo (steps 20, 21, 23). */
  hasPersistedTitle: Ref<boolean>;
  archived: Ref<boolean>;
  gitBranch: Ref<string | undefined>;
  fileSize: Ref<number | undefined>;
  tag: Ref<string | undefined>;
  firstPrompt: Ref<string | undefined>;
  createdAt: Ref<number | undefined>;
  modelSelection: Ref<string | undefined>;
  /** The official `lastServedModel`: the model that served the last top-level turn. */
  lastServedModel: Ref<string | undefined>;
  /** The official task state: running subagents, every agent of the map, background task ids. */
  subagentTasks: Ref<ReadonlyMap<string, SubagentTask>>;
  agentMapAgents: Ref<AgentMap>;
  backgroundTaskIds: Ref<ReadonlySet<string>>;
  /** KodAct's tasks pane: workflows, shells and MCP tasks. */
  otherTasks: Ref<OtherTasks>;
  /** The official `status` ('compacting' | 'requesting'). */
  status: Ref<string | undefined>;
  thinkingLevel: Ref<string>;
  /** Step 29: the style the picker ticks, and the list it offers. */
  outputStyle: Ref<string | undefined>;
  outputStyleList: Ref<string[] | undefined>;
  /** The official `effortLevel` / `ultracodeEnabled`, separate from thinking. */
  effortLevel: Ref<string | undefined>;
  ultracodeEnabled: Ref<boolean>;
  /** KodAct-only: the mode menu's Expert row. */
  expertMode: Ref<boolean>;
  todos: Ref<any[]>;
  worktree: Ref<{ name: string; path: string } | undefined>;
  selection: Ref<SelectionRange | undefined>;

  // 使用统计
  usageData: Ref<{
    totalTokens: number;
    totalCost: number;
    contextWindow: number;
  }>;

  // 计算属性
  claudeConfig: ComputedRef<any>;
  config: ComputedRef<any>;
  permissionRequests: ComputedRef<PermissionRequest[]>;
  /** The official `getPlanComments(channel)`: comments made in this session's plan preview. */
  planComments: ComputedRef<PlanComment[]>;
  /** The official `currentModelInfo` and the capabilities read off it. */
  currentModelInfo: ComputedRef<ModelRow | undefined>;
  currentModelSupportsEffort: ComputedRef<boolean>;
  currentModelSupportsFastMode: ComputedRef<boolean>;
  /** The official `browserIntegrationSupported` on the init state (step 28). */
  browserIntegrationSupported: ComputedRef<boolean>;
  /** The official `focusViewEnabled` on the same config (step 30). */
  focusViewEnabled: ComputedRef<boolean>;
  /** KodAct-only (48b): Alpha mode on the same config. */
  alphaModeEnabled: ComputedRef<boolean>;
  currentModelSupportsAutoMode: ComputedRef<boolean | undefined>;
  currentModelSupportsAdaptiveThinking: ComputedRef<boolean>;
  ultracodeAvailable: ComputedRef<boolean>;
  /** What every effort control renders from. */
  effortState: ComputedRef<EffortState>;

  // 派生状态
  isOffline: ComputedRef<boolean>;

  // 方法
  getConnection: () => Promise<BaseTransport>;
  preloadConnection: () => Promise<void>;
  loadFromServer: () => Promise<void>;
  send: (
    input: string,
    attachments?: Array<{ fileName: string; mediaType: string; data: string }>,
    includeSelection?: boolean,
    origin?: { kind: 'human' }
  ) => Promise<void>;
  launchClaude: () => Promise<string>;
  interrupt: () => Promise<void>;
  restartClaude: () => Promise<void>;
  listFiles: (pattern?: string) => Promise<any>;
  setPermissionMode: (mode: PermissionMode, applyToConnection?: boolean, userInitiated?: boolean) => Promise<boolean>;
  setModel: (model: ModelOption) => Promise<boolean>;
  setThinkingLevel: (level: string) => Promise<void>;
  setEffortLevel: (level: string) => Promise<void>;
  setExpertMode: (enabled: boolean) => Promise<void>;
  enableUltracode: () => Promise<void>;
  getMcpServers: () => Promise<any>;
  listPermissionRules: Session['listPermissionRules'];
  addPermissionRules: Session['addPermissionRules'];
  removePermissionRule: Session['removePermissionRule'];
  removePlanComment: Session['removePlanComment'];
  openConfigFile: (configType: string) => Promise<void>;
  onPermissionRequested: (callback: (request: PermissionRequest) => void) => () => void;
  dispose: () => void;

  // 原始实例（用于高级场景）
  __session: Session;
}

/**
 * useSession - 将 Session 实例包装为 Vue Composable API
 *
 * @param session Session 实例
 * @returns Vue-friendly API
 */
export function useSession(session: Session): UseSessionReturn {
  //  使用官方 useSignal 桥接 signals/computed
  const connection = useSignal(session.connection);
  const busy = useSignal(session.busy);
  const apiRetry = useSignal(session.apiRetry);
  const isLoading = useSignal(session.isLoading);
  const error = useSignal(session.error);
  const loadFailed = useSignal(session.loadFailed);
  const initialPrompt = useSignal(session.initialPrompt);
  const sessionId = useSignal(session.sessionId);
  const isExplicit = useSignal(session.isExplicit);
  const lastModifiedTime = useSignal(session.lastModifiedTime);
  const messages = useSignal(session.messages);
  const messageCount = useSignal(session.messageCount);
  const cwd = useSignal(session.cwd);
  const permissionMode = useSignal(session.permissionMode);
  const summary = useSignal(session.summary);
  const hasPersistedTitle = useSignal(session.hasPersistedTitle);
  const archived = useSignal(session.archived);
  const gitBranch = useSignal(session.gitBranch);
  const fileSize = useSignal(session.fileSize);
  const tag = useSignal(session.tag);
  const firstPrompt = useSignal(session.firstPrompt);
  const createdAt = useSignal(session.createdAt);
  const modelSelection = useSignal(session.modelSelection);
  const lastServedModel = useSignal(session.lastServedModel);
  const subagentTasks = useSignal(session.subagentTasks);
  const agentMapAgents = useSignal(session.agentMapAgents);
  const backgroundTaskIds = useSignal(session.backgroundTaskIds);
  const otherTasks = useSignal(session.otherTasks);
  const status = useSignal(session.status);
  const thinkingLevel = useSignal(session.thinkingLevel);
  const outputStyle = useSignal(session.outputStyle);
  const outputStyleList = useSignal(session.outputStyleList);
  const effortLevel = useSignal(session.effortLevel);
  const ultracodeEnabled = useSignal(session.ultracodeEnabled);
  const expertMode = useSignal(session.expertMode);
  const todos = useSignal(session.todos);
  const worktree = useSignal(session.worktree);
  const selection = useSignal(session.selection);
  const usageData = useSignal(session.usageData);

  //  使用 useSignal 包装 alien computed（读-only 使用，不调用 setter）
  const claudeConfig = useSignal(session.claudeConfig as any);
  const config = useSignal(session.config as any);
  const permissionRequests = useSignal(session.permissionRequests) as unknown as ComputedRef<PermissionRequest[]>;
  const planComments = useSignal(session.planComments) as unknown as ComputedRef<PlanComment[]>;
  const currentModelInfo = useSignal(session.currentModelInfo) as unknown as ComputedRef<ModelRow | undefined>;
  const currentModelSupportsEffort = useSignal(session.currentModelSupportsEffort) as unknown as ComputedRef<boolean>;
  const currentModelSupportsFastMode = useSignal(session.currentModelSupportsFastMode) as unknown as ComputedRef<boolean>;
  const browserIntegrationSupported = useSignal(session.browserIntegrationSupported) as unknown as ComputedRef<boolean>;
  const focusViewEnabled = useSignal(session.focusViewEnabled) as unknown as ComputedRef<boolean>;
  const alphaModeEnabled = useSignal(session.alphaModeEnabled) as unknown as ComputedRef<boolean>;
  const currentModelSupportsAutoMode = useSignal(session.currentModelSupportsAutoMode) as unknown as ComputedRef<boolean | undefined>;
  const currentModelSupportsAdaptiveThinking = useSignal(session.currentModelSupportsAdaptiveThinking) as unknown as ComputedRef<boolean>;
  const ultracodeAvailable = useSignal(session.ultracodeAvailable) as unknown as ComputedRef<boolean>;
  const effortState = useSignal(session.effortState) as unknown as ComputedRef<EffortState>;

  //  派生状态（临时保留 Vue computed）
  const isOffline = computed(() => session.isOffline());

  //  绑定所有方法（确保 this 指向正确）
  const getConnection = session.getConnection.bind(session);
  const preloadConnection = session.preloadConnection.bind(session);
  const loadFromServer = session.loadFromServer.bind(session);
  const send = session.send.bind(session);
  const launchClaude = session.launchClaude.bind(session);
  const interrupt = session.interrupt.bind(session);
  const restartClaude = session.restartClaude.bind(session);
  const listFiles = session.listFiles.bind(session);
  const setPermissionMode = session.setPermissionMode.bind(session);
  const setModel = session.setModel.bind(session);
  const setThinkingLevel = session.setThinkingLevel.bind(session);
  const setEffortLevel = session.setEffortLevel.bind(session);
  const setExpertMode = session.setExpertMode.bind(session);
  const enableUltracode = session.enableUltracode.bind(session);
  const getMcpServers = session.getMcpServers.bind(session);
  const listPermissionRules = session.listPermissionRules.bind(session);
  const addPermissionRules = session.addPermissionRules.bind(session);
  const removePermissionRule = session.removePermissionRule.bind(session);
  const removePlanComment = session.removePlanComment.bind(session);
  const openConfigFile = session.openConfigFile.bind(session);
  const onPermissionRequested = session.onPermissionRequested.bind(session);
  const dispose = session.dispose.bind(session);

  return {
    // 状态
    connection,
    busy,
    apiRetry,
    isLoading,
    error,
    loadFailed,
    initialPrompt,
    sessionId,
    isExplicit,
    lastModifiedTime,
    messages,
    messageCount,
    cwd,
    permissionMode,
    summary,
    hasPersistedTitle,
    archived,
    gitBranch,
    fileSize,
    tag,
    firstPrompt,
    createdAt,
    modelSelection,
    lastServedModel,
    subagentTasks,
    agentMapAgents,
    backgroundTaskIds,
    otherTasks,
    status,
    thinkingLevel,
    outputStyle,
    outputStyleList,
    effortLevel,
    ultracodeEnabled,
    expertMode,
    todos,
    worktree,
    selection,
    usageData,

    // 计算属性
    claudeConfig,
    config,
    permissionRequests,
    planComments,
    currentModelInfo,
    currentModelSupportsEffort,
    currentModelSupportsFastMode,
    browserIntegrationSupported,
    focusViewEnabled,
    alphaModeEnabled,
    currentModelSupportsAutoMode,
    currentModelSupportsAdaptiveThinking,
    ultracodeAvailable,
    effortState,
    isOffline,

    // 方法
    getConnection,
    preloadConnection,
    loadFromServer,
    send,
    launchClaude,
    interrupt,
    restartClaude,
    listFiles,
    setPermissionMode,
    setModel,
    setThinkingLevel,
    setEffortLevel,
    setExpertMode,
    enableUltracode,
    getMcpServers,
    listPermissionRules,
    addPermissionRules,
    removePermissionRule,
    removePlanComment,
    openConfigFile,
    onPermissionRequested,
    dispose,

    // 原始实例
    __session: session,
  };
}
