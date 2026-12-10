import { signal, computed, effect } from 'alien-signals';
import { EMPTY_SIDE_STATE, appendItem, itemFrom, openPanel, toHistory, type SideItem, type SideState } from './sideQuestions';
import type { BaseTransport } from '../transport/BaseTransport';
import type { PermissionRequest } from './PermissionRequest';
import type {
  AddPermissionRulesResponse,
  AppliedSettings,
  CreateOutputStyleResult,
  EditableRuleDestination,
  ListPermissionRulesResponse,
  ModelOption,
  OutputStyleDraftPayload,
  PlanComment,
  RemovePermissionRuleResponse,
  RewindCodeResponse,
} from '../../../shared/messages';
import type { SessionSummary } from './types';
import type { PermissionBehavior, PermissionMode } from '@anthropic-ai/claude-agent-sdk';
import { processAndAttachMessage, retireStreamedRows /*, mergeConsecutiveReadMessages */ } from '../utils/messageUtils';
import { Message as MessageModel } from '../models/Message';
import type { Message } from '../models/Message';
import { ContentBlockWrapper } from '../models/ContentBlockWrapper';
import { StreamAssembler } from '../models/StreamAssembler';
import { allModelRows, currentModelInfo, findModelRow, modelFamily, servedModelOf } from '../components/kodact/modelCatalog';
import { DEFAULT_EFFORT_LEVELS, NO_EFFORT, isUltracodeAvailable, type EffortState } from '../components/kodact/effort';
import { ModePersist } from './modePersist';
import { ideContextBlock } from './ideContext';
import { classifyAttachment, decodeBase64Text } from '../types/attachment';
import { BrowserAttachError, browserMentionBlocks } from './browserMentions';
import {
  EMPTY_AGENT_MAP,
  agentsFromTranscript,
  applyTaskEvent,
  isProvisionalId,
  markStopped,
  stopWorkingAgents,
  type AgentMap,
  type SubagentTask,
  type TaskState,
} from './agentMap';
import { EMPTY_TASKS, applyOtherTaskEvent, markTaskStopped, stopRunningTasks, type OtherTasks } from './backgroundTasks';
import { guardNoteText, isGuardNoteKind } from '../../../shared/guardNotes';

/** The model name the CLI puts on messages it synthesizes itself (the official `JT`). */
const SYNTHETIC_MODEL = '<synthetic>';

export interface SelectionRange {
  filePath: string;
  startLine: number;
  endLine: number;
  startColumn?: number;
  endColumn?: number;
  selectedText?: string;
}

export interface UsageData {
  totalTokens: number;
  totalCost: number;
  contextWindow: number;
}

export interface AttachmentPayload {
  fileName: string;
  mediaType: string;
  data: string;
  fileSize?: number;
  /** Saved into the workspace by the host (`stage_attachment`): sent as this text. */
  staged?: { path: string; text: string };
}

export interface SessionOptions {
  isExplicit?: boolean;
  existingWorktree?: { name: string; path: string };
  resumeId?: string;
}

export interface SessionContext {
  currentSelection: ReturnType<typeof signal<SelectionRange | undefined>>;
  commandRegistry: { registerAction: (...args: any[]) => void };
  fileOpener: {
    open: (filePath: string, location?: any) => Promise<void> | void;
    openContent: (
      content: string,
      fileName: string,
      editable: boolean
    ) => Promise<string | undefined>;
  };
  showNotification?: (
    message: string,
    severity: 'info' | 'warning' | 'error',
    buttons?: string[],
    onlyIfNotVisible?: boolean
  ) => Promise<string | undefined>;
  startNewConversationTab?: (initialPrompt?: string) => boolean;
  renameTab?: (title: string) => boolean;
  openURL?: (url: string) => void;
}

/** The official `Gv`: the error banner's text when a conversation cannot be read. */
export const SESSION_LOAD_FAILED = "Couldn't open this session.";

export class Session {
  private readonly claudeChannelId = signal<string | undefined>(undefined);
  private currentConnectionPromise?: Promise<BaseTransport>;

  // The official session's effort bookkeeping, same names and meaning.
  /** Ultracode has been seeded (or chosen), so a late settings read must not re-seed it. */
  private ultracodeSeeded = false;
  /** Bumped on every user effort change, so a reply that raced it is not adopted. */
  private effortChangeCount = 0;
  /** A flag layer may hold `ultracode:true`, so the next level pick must clear it first. */
  private ultracodeFlagMayBeSet = false;
  /** The level shown came from the CLI, not a pick, so picking it again still writes. */
  private shownLevelUnpicked = false;
  /** Bumped on every model pick, so a reread that raced it is not adopted. */
  private modelSelectionWrites = 0;
  /** A slash command was sent: re-read what the CLI applied when the turn ends. */
  private rereadAppliedOnResult = false;
  /**
   * The official `slashSendUuids`: slash commands typed by the user, by uuid.
   * The re-read of what the CLI applied is armed when the CLI takes the
   * command (its `isReplay` echo), not when it is sent. A `/model` sent while
   * the model works is queued; arming at send time re-read at the end of the
   * turn it was sent during, before the command had run.
   */
  private readonly slashSendUuids = new Set<string>();
  /** The official `settingsApplyChain`: settings writes go out one at a time, in order. */
  private settingsApplyChain: Promise<unknown> = Promise.resolve();

  // The official session's mode persistence (step 18), same names and meaning.
  /** The official `modePersist`: keeps this conversation's deliberate mode on the host. */
  private readonly modePersist = new ModePersist(() => this.flushSessionModePersist());
  /** The mode came from the host's store, so the mode the CLI reports at init wins over it. */
  private permissionModeIsRestoreSeed = false;
  /** The session id the CLI last confirmed, to notice when it replaces it. */
  private lastConfirmedSessionId?: string;
  private lastSentSelection?: SelectionRange;
  private effectCleanup?: () => void;

  /** The official `hasStreamingMessages`: set by the first stream_event. */
  private hasStreamingMessages = false;
  /** The official `streamedAttempt`: the root API message streaming now, and the rows built for it. */
  private streamedAttempt?: { betaMessageId: string; rows: Message[] };
  private readonly assembler = new StreamAssembler(
    (betaMessageId, parentToolUseId) => {
      // The official: `new _Z("assistant",[],{uuid:void 0,betaMessageId:X,parentToolUseId:Q})`.
      const row = new MessageModel('assistant', { role: 'assistant', content: [] }, Date.now(), {
        betaMessageId,
        parentToolUseId,
      });
      if (parentToolUseId === null && this.streamedAttempt?.betaMessageId === betaMessageId) {
        this.streamedAttempt.rows.push(row);
      }
      this.messages([...this.messages(), row]);
      return row;
    },
    (betaMessageId) => {
      this.messages(this.retireAbandonedStreamedRows(this.messages()));
      this.streamedAttempt = { betaMessageId, rows: [] };
    }
  );

  readonly connection = signal<BaseTransport | undefined>(undefined);

  readonly busy = signal(false);
  /**
   * Messages sent to the CLI that have not had their `result` yet. The
   * reference CLI sends `system/init` when a turn starts, so the official
   * webview reads `init` as "busy". The kodact CLI also sends one when it
   * starts and when a command switches sessions, with no turn running: read
   * as "busy" then, a new conversation showed "Working on it" and a stop button
   * until a result that never came. So `init` marks busy only while a sent
   * message is still waiting for its result.
   */
  private inputsAwaitingResult = 0;

  /**
   * The API retry the CLI is currently sitting in, if any.
   *
   * Fed by the SDK's `system`/`api_retry` (`sdk.d.ts` L3361), which carries
   * `attempt`, `max_retries` and `error_status`. KodAct-only: the official
   * webview ignores this subtype, which is a reasonable choice when the
   * endpoint is `api.anthropic.com`. KodAct exists to point the CLI at gateways
   * and self-hosted servers, and those fail far more often -- measured with the
   * wifi off, the CLI retried 13 times over several minutes while the UI showed
   * a whimsical verb and nothing else, then rendered the CLI's own "no visible
   * output" nudge as if the user had typed it.
   */
  readonly apiRetry = signal<{ attempt: number; maxRetries: number; status: number | null } | undefined>(undefined);
  /**
   * The official `status`: the CLI's `system/status` (`SDKStatus`,
   * sdk.d.ts L5532 -- 'compacting' | 'requesting' | null). The working
   * indicator reads "Compacting" from it, as the official spinner does.
   */
  readonly status = signal<string | undefined>(undefined);
  readonly isLoading = signal(false);
  readonly error = signal<string | undefined>(undefined);
  /**
   * The official `loadFailed`: opening this conversation failed, and the error
   * banner offers "Retry" (`loadFromServer({retry:true})`).
   */
  readonly loadFailed = signal(false);
  readonly sessionId = signal<string | undefined>(undefined);
  readonly isExplicit = signal(false);
  readonly lastModifiedTime = signal<number>(Date.now());
  readonly messages = signal<Message[]>([]);
  readonly messageCount = signal<number>(0);
  readonly cwd = signal<string | undefined>(undefined);
  readonly permissionMode = signal<PermissionMode>('default');
  readonly summary = signal<string | undefined>(undefined);
  /**
   * The official `hasPersistedTitle`: the summary came from a `custom-title`
   * line rather than from the first prompt, so nothing should overwrite it
   * (step 20).
   */
  readonly hasPersistedTitle = signal(false);
  /** The official `archived`: the host keeps this id in `hiddenSessionIds` (step 21). */
  readonly archived = signal(false);
  /**
   * The official `sessionIdFromCli`: the CLI has named this conversation, so its
   * id addresses a real transcript. `reportActiveSessionUnread` refuses to mark
   * anything unread before that (`if(!$?.sessionIdFromCli.value) return
   * "not_applicable"`), which is what keeps a conversation that never started
   * out of the unread list. Step 22.
   */
  readonly sessionIdFromCli = signal(false);
  /** The official `gitBranch`: the branch at the end of the session (step 23). */
  readonly gitBranch = signal<string | undefined>(undefined);
  /** The official `fileSize`: transcript size in bytes. */
  readonly fileSize = signal<number | undefined>(undefined);
  /** `SDKSessionInfo.tag`: the user-set session tag. */
  readonly tag = signal<string | undefined>(undefined);
  /** `SDKSessionInfo.firstPrompt`: the first meaningful user prompt. */
  readonly firstPrompt = signal<string | undefined>(undefined);
  /**
   * The official `initialPrompt`: a draft to put in the composer when this
   * conversation is opened. `activateSessionFromServer` sets it, and the chat
   * page consumes it once (step 25) -- it is how a fork arrives with the prompt
   * you forked at ready to edit and re-send.
   */
  readonly initialPrompt = signal<string | undefined>(undefined);
  /** `SDKSessionInfo.createdAt`: when the session started, ms since epoch. */
  readonly createdAt = signal<number | undefined>(undefined);
  readonly modelSelection = signal<string | undefined>(undefined);
  /**
   * The official `lastServedModel`: the model the CLI reports on the last
   * top-level assistant message. The pill names it when it differs from the
   * selection (Default served by Opus reads "Opus 5"). Cleared on a model switch.
   */
  readonly lastServedModel = signal<string | undefined>(undefined);
  /** The official `thinkingLevelOverride`: what this session's toggle last set. */
  readonly thinkingLevelOverride = signal<string | undefined>(undefined);
  /**
   * The official `effortLevel`: the level the effort controls show. It starts
   * unset and is seeded from what the CLI reports it applied, never from a
   * KodAct default. Separate from `thinkingLevel` -- choosing an effort must not
   * touch thinking, and the other way round.
   */
  readonly effortLevel = signal<string | undefined>(undefined);
  /** The official `ultracodeEnabled`: `xhigh` plus the session-scoped `ultracode` flag. */
  readonly ultracodeEnabled = signal(false);

  // The official session's task state (index.js @3480122), fed by the CLI's
  // task events (`agentMap.ts`). Same names and meaning.
  /** The official `subagentTasks`: subagents still running, by task id. */
  readonly subagentTasks = signal<ReadonlyMap<string, SubagentTask>>(new Map());
  /** The official `agentMapAgents`: every agent of this conversation, for the pill and the Agent map. */
  readonly agentMapAgents = signal<AgentMap>(EMPTY_AGENT_MAP);
  /** The official `subagentSpawnToolUseIds`: task id -> spawning tool_use id, LRU-bounded. */
  private readonly subagentSpawnToolUseIds = new Map<string, string>();
  /** The official `backgroundTaskIds`: background `local_agent` and `local_workflow` tasks. */
  readonly backgroundTaskIds = signal<ReadonlySet<string>>(new Set());
  /** KodAct's tasks pane: workflows, background shells and MCP tasks (`backgroundTasks.ts`). */
  readonly otherTasks = signal<OtherTasks>(EMPTY_TASKS);

  /**
   * KodAct-only: the mode menu's Expert row (production audit, Phase 6). The
   * `kodact:Expert` output style lives in the CLI's session-scoped flag layer,
   * which a relaunch starts empty, so it is re-applied after every launch and
   * a send waits for that (`expertApply`) before its message goes in.
   */
  readonly expertMode = signal(false);
  private expertApply: Promise<void> | undefined;
  /** The chat's error is a failed browser attach, which the next send clears. */
  private browserAttachFailed = false;
  /**
   * Step 29, the official output-style state (index.js @3480721):
   *
   *   outputStyle=t1(void 0)            the style the picker ticks
   *   outputStyleList=t1(void 0)        the styles it lists
   *   outputStyleSource="unset"         "unset" | "init" | "pick" | "write"
   *   outputStyleWriteSeq=0             every write gets a number
   *   outputStyleSettled={value,source} what to fall back to when a write fails
   *   outputStyleSettledSeq=0
   *
   * The bookkeeping is not decoration: the picker shows the new style straight
   * away, and a failed `apply_settings` has to put back exactly what was there,
   * even if a second pick was made in between.
   */
  readonly outputStyle = signal<string | undefined>(undefined);
  readonly outputStyleList = signal<string[] | undefined>(undefined);
  private outputStyleSource: 'unset' | 'init' | 'pick' | 'write' = 'unset';
  private outputStyleWriteSeq = 0;
  private outputStyleSettled: { value: string | undefined; source: 'unset' | 'init' | 'pick' | 'write' } = {
    value: undefined,
    source: 'unset',
  };
  private outputStyleSettledSeq = 0;
  readonly todos = signal<any[]>([]);
  readonly worktree = signal<{ name: string; path: string } | undefined>(undefined);
  readonly selection = signal<SelectionRange | undefined>(undefined);
  readonly usageData = signal<UsageData>({
    totalTokens: 0,
    totalCost: 0,
    contextWindow: 200000
  });

  readonly claudeConfig = computed(() => {
    const conn = this.connection();
    return conn?.claudeConfig?.();
  });

  readonly config = computed(() => {
    const conn = this.connection();
    return conn?.config?.();
  });

  /**
   * The official `browserIntegrationSupported: J.config.value?.browserIntegrationSupported`
   * (index.js @5085744). It is a host field on the init state, not something
   * the webview works out, and it gates both the "+" row and the send path.
   * Step 28.
   */
  readonly browserIntegrationSupported = computed(() => this.config()?.browserIntegrationSupported ?? false);

  /**
   * The official `focusViewEnabled` (index.js @4700510):
   *
   *   get focusViewEnabled(){return this.comms.connection.value?.config.value?.focusViewEnabled??!1}
   *
   * Step 30. It is host state, not session state, so it survives a reload and
   * is the same in every conversation.
   */
  readonly focusViewEnabled = computed(() => this.config()?.focusViewEnabled ?? false);

  /** The official `IH`: selectable models, then the greyed ones. */
  readonly modelRows = computed(() => allModelRows(this.claudeConfig()));

  /** The official `currentModelInfo`: the selected model's row, where its capabilities live. */
  readonly currentModelInfo = computed(() => currentModelInfo(this.modelRows(), this.modelSelection()));

  /** The official `currentModelSupportsEffort`: gates both effort rows (step 13). */
  readonly currentModelSupportsEffort = computed(() => this.currentModelInfo()?.supportsEffort ?? false);

  /** The official `currentModelSupportsFastMode`: gates "Toggle fast mode" (step 15). */
  readonly currentModelSupportsFastMode = computed(() => this.currentModelInfo()?.supportsFastMode ?? false);

  /**
   * The official `currentModelSupportsAutoMode`: `undefined` while the model is
   * unknown, as the official keeps it, so "unknown" is not read as "no".
   */
  readonly currentModelSupportsAutoMode = computed(() => {
    const info = this.currentModelInfo();
    return info ? (info.supportsAutoMode ?? false) : undefined;
  });

  /**
   * The official `thinkingLevel`: this session's toggle, else the persisted level
   * the host reported at init, else "off". Independent of effort in both
   * directions.
   */
  readonly thinkingLevel = computed(
    () => this.thinkingLevelOverride() ?? this.connection()?.config()?.thinkingLevel ?? 'off'
  );

  /** The official `config.claudeSettings`: the CLI's own settings read (`applied`, `effective`). */
  readonly claudeSettings = computed(() => this.claudeConfig()?.claudeSettings);

  /** The official `ultracodeAvailable`: settings read, workflows on, model lists `xhigh`. */
  readonly ultracodeAvailable = computed(() =>
    isUltracodeAvailable(this.claudeSettings(), this.currentModelInfo()?.supportedEffortLevels)
  );

  /**
   * What every effort control renders from. The official reads the model with
   * `bK` for the footer and the "/" row (`if (Y1?.supportsEffort) ...`), and
   * falls back to `["low","medium","high"]` when the model lists no levels.
   */
  readonly effortState = computed<EffortState>(() => {
    const row = findModelRow(this.modelRows(), this.modelSelection());
    if (!row?.supportsEffort) return NO_EFFORT;
    return {
      supported: true,
      level: this.effortLevel(),
      levels: row.supportedEffortLevels ?? DEFAULT_EFFORT_LEVELS,
      ultracodeAvailable: this.ultracodeAvailable(),
      ultracodeSelected: this.ultracodeEnabled(),
    };
  });

  /** `ModelInfo.supportsAdaptiveThinking`: whether Claude decides when and how much to think. */
  readonly currentModelSupportsAdaptiveThinking = computed(
    () => this.currentModelInfo()?.supportsAdaptiveThinking ?? false
  );

  readonly permissionRequests = computed<PermissionRequest[]>(() => {
    const conn = this.connection();
    const channelId = this.claudeChannelId();
    if (!conn || !channelId) {
      return [];
    }

    return conn
      .permissionRequests()
      .filter((request) => request.channelId === channelId);
  });

  isOffline(): boolean {
    return (
      !this.connection() &&
      !!this.sessionId() &&
      this.messages().length === 0 &&
      !this.currentConnectionPromise
    );
  }

  constructor(
    private readonly connectionProvider: () => Promise<BaseTransport>,
    private readonly context: SessionContext,
    options: SessionOptions = {}
  ) {
    this.isExplicit(options.isExplicit ?? true);

    effect(() => {
      this.selection(this.context.currentSelection());
    });

    // The official flush effect: commit a pending mode as soon as there is a
    // session id and a live connection to commit it through.
    effect(() => {
      this.flushSessionModePersist();
    });

    // The official seeding effect: show the effort the CLI reports it applied,
    // until the user picks one; and seed Ultracode once, from the same read.
    effect(() => {
      const claudeSettings = this.claudeSettings();
      const applied = claudeSettings?.applied;
      const seed = applied !== undefined ? (applied.effort ?? undefined) : claudeSettings?.effective.effortLevel;
      if (seed && !this.effortLevel()) this.effortLevel(seed);
      if (!this.ultracodeSeeded && claudeSettings) {
        this.ultracodeSeeded = true;
        const on = applied !== undefined ? applied.ultracode === true : claudeSettings.effective.ultracode === true;
        this.ultracodeFlagMayBeSet ||= claudeSettings.effective.ultracode === true;
        if (on) {
          this.ultracodeEnabled(true);
          this.ultracodeFlagMayBeSet = true;
          this.effortLevel('xhigh');
        }
      }
    });
  }

  static fromServer(
    summary: SessionSummary,
    connectionProvider: () => Promise<BaseTransport>,
    context: SessionContext
  ): Session {
    const session = new Session(connectionProvider, context, { isExplicit: true });
    session.sessionId(summary.id);
    session.lastModifiedTime(summary.lastModified);
    session.summary(summary.summary);
    session.hasPersistedTitle(!!summary.customTitle);
    session.worktree(summary.worktree);
    if (summary.worktree) session.cwd(summary.worktree.path);
    session.gitBranch(summary.gitBranch);
    session.fileSize(summary.fileSize);
    session.tag(summary.tag);
    session.firstPrompt(summary.firstPrompt);
    session.createdAt(summary.createdAt);
    session.archived(summary.archived === true);
    return session;
  }

  async getConnection(): Promise<BaseTransport> {
    const current = this.connection();
    if (current) {
      return current;
    }
    if (this.currentConnectionPromise) {
      return this.currentConnectionPromise;
    }

    this.currentConnectionPromise = this.connectionProvider().then((conn) => {
      this.connection(conn);
      return conn;
    });

    return this.currentConnectionPromise;
  }

  async preloadConnection(): Promise<void> {
    await this.getConnection();
    await this.launchClaude();
  }

  /**
   * Read the conversation from disk and relaunch its CLI.
   *
   * The official's failure path is ported: a read that fails sets the
   * banner's "Couldn't open this session." and `loadFailed`, and a later call
   * does nothing until one asks to retry. It used to reject with nobody
   * catching it, and the chat stayed blank.
   */
  async loadFromServer(options?: { retry?: boolean }): Promise<void> {
    if (this.loadFailed()) {
      if (!options?.retry) return;
      this.loadFailed(false);
      if (this.error() === SESSION_LOAD_FAILED) this.error(undefined);
    }
    const sessionId = this.sessionId();
    if (!sessionId) return;

    this.isLoading(true);
    let loaded = false;
    try {
      const connection = await this.getConnection();
      const response = await connection.getSession(sessionId);
      const accumulator: Message[] = [];
      for (const raw of response?.messages ?? []) {
        this.processMessage(raw);
        // 使用 processAndAttachMessage 来绑定 tool_result
        // 这样历史消息中的 tool_result 也会正确绑定到 tool_use
        processAndAttachMessage(accumulator, raw);
      }
      // 移除 ReadCoalesced 合并逻辑
      // this.messages(mergeConsecutiveReadMessages(accumulator));
      this.messages(accumulator);
      // The official load/replay reset (@3494280, @3495946).
      this.resetTaskState();
      this.agentMapAgents(agentsFromTranscript(accumulator));
      loaded = true;
      await this.launchClaude();
    } catch (error) {
      if (!loaded) {
        this.error(SESSION_LOAD_FAILED);
        this.loadFailed(true);
      }
      throw error;
    } finally {
      this.isLoading(false);
    }
  }

  async send(
    input: string,
    attachments: AttachmentPayload[] = [],
    includeSelection = false,
    /** The official passes `{kind:"human"}` for everything typed in the composer (`W5`). */
    origin?: { kind: 'human' }
  ): Promise<void> {
    const connection = await this.getConnection();

    // 官方路线：不在 slash 命令时临时切换 thinkingLevel，保持会话一致性，
    // 由 SDK/服务端在 assistant 消息中提供 thinking/redacted_thinking 块以满足约束
    const isSlash = this.isSlashCommand(input);

    // 启动 channel（确保已带上当前 thinkingLevel）
    await this.launchClaude();
    // A fresh launch re-applies Expert; the message waits for it, so the first
    // turn of a relaunched conversation is already in the Expert style.
    if (this.expertApply) {
      const applying = this.expertApply;
      this.expertApply = undefined;
      await applying;
    }

    const shouldIncludeSelection = includeSelection && !isSlash;
    let selectionPayload: SelectionRange | undefined;

    if (shouldIncludeSelection && !this.isSameSelection(this.lastSentSelection, this.selection())) {
      selectionPayload = this.selection();
      this.lastSentSelection = selectionPayload;
    }

    // Step 28. The official expands `@browser` mentions here, between the
    // attachments and the prompt text, and only when the host says the browser
    // integration is supported:
    //
    //   z=await dR1($,J,Q,G?(K)=>this.getTerminalContents(K):…,
    //     G?()=>this.ensureChromeMcpEnabled():async()=>!1,
    //     ()=>this.createNewBrowserTab(),
    //     G&&(this.config?.value?.browserIntegrationSupported??!1))
    //
    // `launchClaude()` above has already run, so the channel exists by the time
    // `ensureChromeMcpEnabled` needs one.
    //
    // A mention that cannot be attached stops the send, as the official's
    // does, but says why in the chat (production audit, Phase 6, item 4); the
    // next send clears it.
    if (this.browserAttachFailed) {
      this.browserAttachFailed = false;
      if (this.error()?.startsWith("Couldn't attach a browser tab")) this.error(undefined);
    }
    let browserBlocks: Awaited<ReturnType<typeof browserMentionBlocks>> = [];
    if (this.browserIntegrationSupported()) {
      try {
        browserBlocks = await browserMentionBlocks(
          input,
          () => this.ensureChromeMcpEnabled(),
          () => this.createNewBrowserTab()
        );
      } catch (error) {
        if (error instanceof BrowserAttachError) {
          this.browserAttachFailed = true;
          this.error(error.message);
        }
        throw error;
      }
    }

    const userMessage = this.buildUserMessage(input, attachments, selectionPayload, browserBlocks, origin);
    // `/effort`, `/model` and friends change settings inside the CLI; the
    // official re-reads what it applied once the turn that ran it ends:
    //   if(Y?.kind==="human"&&$.trimStart().startsWith("/"))this.slashSendUuids.add(q)
    if (origin?.kind === 'human' && input.trimStart().startsWith('/')) this.slashSendUuids.add(userMessage.uuid);
    const messageModel = MessageModel.fromRaw(userMessage);

    if (messageModel) {
      this.messages([...this.messages(), messageModel]);
    }

    if (!this.summary()) {
      this.summary(input);
    }
    this.isExplicit(false);
    this.lastModifiedTime(Date.now());
    this.busy(true);

    try {
      const channelId = this.claudeChannelId();
      if (!channelId) throw new Error('No active channel');
      connection.sendInput(channelId, userMessage, false);
      this.inputsAwaitingResult++;
    } catch (error) {
      this.busy(false);
      throw error;
    }
  }

  async launchClaude(): Promise<string> {
    const existingChannel = this.claudeChannelId();
    if (existingChannel) {
      return existingChannel;
    }

    this.error(undefined);
    const channelId = Math.random().toString(36).slice(2);
    this.claudeChannelId(channelId);

    const connection = await this.getConnection();

    if (!this.cwd()) {
      this.cwd(connection.config()?.defaultCwd);
    }

    if (!this.modelSelection()) {
      this.modelSelection(connection.config()?.modelSetting);
    }

    const stream = connection.launchClaude(
      channelId,
      this.sessionId() ?? undefined,
      this.cwd() ?? undefined,
      this.modelSelection() ?? undefined,
      this.permissionMode(),
      this.thinkingLevel()
    );

    void this.readMessages(stream);
    if (this.expertMode()) {
      this.expertApply = connection.setExpertMode(channelId, true).then(
        () => undefined,
        (error) => console.warn('[Session] could not re-apply Expert after the launch', error)
      );
    }
    return channelId;
  }

  /**
   * Turn Expert on or off. With no running CLI it only takes effect at the
   * next launch; with one, the flag is set now and the signal follows only
   * once the host confirms it.
   */
  async setExpertMode(enabled: boolean): Promise<void> {
    const channelId = this.claudeChannelId();
    if (!channelId) {
      this.expertMode(enabled);
      return;
    }
    const connection = await this.getConnection();
    await connection.setExpertMode(channelId, enabled);
    this.expertMode(enabled);
  }

  // ---- `/btw` side questions (core/sideQuestions.ts) ------------------------

  /** The side panel: visible, folded, its thread and the question in flight. */
  readonly sideQuestions = signal<SideState>(EMPTY_SIDE_STATE);
  private sideAborter: AbortController | null = null;

  /** The official `DK1`: show the panel and focus its input. */
  openSideQuestions(): void {
    this.sideQuestions(openPanel(this.sideQuestions()));
  }

  /** The official `iG0`: hide it; the thread and a question in flight remain. */
  hideSideQuestions(): void {
    const state = this.sideQuestions();
    if (state.visible) this.sideQuestions({ ...state, visible: false, focusRequested: false });
  }

  /** KodAct: fold the panel to its title bar, or unfold it. */
  toggleSideMinimized(): void {
    const state = this.sideQuestions();
    this.sideQuestions({ ...state, minimized: !state.minimized, focusRequested: state.minimized });
  }

  /** The official `sG0`: the one-shot focus request, consumed by the panel. */
  consumeSideFocus(): boolean {
    const state = this.sideQuestions();
    if (!state.focusRequested) return false;
    this.sideQuestions({ ...state, focusRequested: false });
    return true;
  }

  /** Clear the thread, cancelling a question still in flight. */
  clearSideQuestions(): void {
    this.sideAborter?.abort();
    this.sideAborter = null;
    this.sideQuestions({ ...this.sideQuestions(), thread: [], pending: null });
  }

  /**
   * The official `Po($,J)`: a question already in flight is cancelled (and
   * recorded as such); the new one goes with the answered exchanges as its
   * history, and its answer -- or failure -- joins the thread.
   */
  async askSideQuestion(question: string): Promise<void> {
    const state = this.sideQuestions();
    if (this.sideAborter && state.pending) {
      this.sideAborter.abort();
      this.sideQuestions(appendItem(this.sideQuestions(), { kind: 'cancelled', question: state.pending.question }));
    }
    const history = toHistory(this.sideQuestions().thread);
    const aborter = new AbortController();
    this.sideAborter = aborter;
    this.sideQuestions({ ...this.sideQuestions(), visible: true, minimized: false, focusRequested: true, pending: { question } });
    let item: SideItem;
    try {
      const channelId = this.claudeChannelId();
      if (!channelId) throw new Error('No running Claude process');
      const connection = await this.getConnection();
      item = itemFrom(question, await connection.sideQuestion(channelId, question, history, aborter.signal));
    } catch (error) {
      item = { kind: 'error', question, message: error instanceof Error ? error.message : String(error) };
    }
    if (aborter.signal.aborted) return;
    this.sideAborter = null;
    this.sideQuestions(appendItem(this.sideQuestions(), item));
  }

  /**
   * The official `stopSubagent` (@3511265): `query.stopTask` on the host; a
   * still-working agent is then marked stopped without waiting for the
   * CLI's `task_notification`.
   */
  async stopSubagent(taskId: string): Promise<void> {
    const channelId = this.claudeChannelId();
    if (!channelId) throw new Error('No running Claude process');
    const connection = await this.getConnection();
    const response = await connection.stopSubagent(channelId, taskId);
    if (response.error !== undefined) throw new Error(response.error);
    this.agentMapAgents(markStopped(this.agentMapAgents(), taskId));
    this.otherTasks(markTaskStopped(this.otherTasks(), taskId));
  }

  /** The official `getSubagentTranscript`: a provisional agent has no transcript of its own. */
  async getSubagentTranscript(agentId: string): Promise<any[]> {
    const sessionId = this.sessionId();
    if (sessionId === undefined || isProvisionalId(agentId)) return [];
    const connection = await this.getConnection();
    const response = await connection.getSubagentTranscript(sessionId, agentId);
    if (response.error !== undefined) throw new Error(response.error);
    return response.messages ?? [];
  }

  /**
   * The official session wrappers (index.js @3507738, @3509816):
   *
   *   async ensureChromeMcpEnabled(){let $=this.claudeChannelId;if(!$)return!1;
   *     return(await(await this.getConnection()).ensureChromeMcpEnabled($)).wasDisabled}
   *   async disableChromeMcp(){let $=this.claudeChannelId;if(!$)return;
   *     await(await this.getConnection()).disableChromeMcp($)}
   *   async createNewBrowserTab(){let J=await(await this.getConnection()).createNewBrowserTab();
   *     return{tabGroupId:J.tabGroupId,tabId:J.tabId}}
   *
   * `ensureChromeMcpEnabled` resolving to `wasDisabled` is what makes the long
   * `<browser_instruction>` block a once-per-connection cost.
   */
  async ensureChromeMcpEnabled(): Promise<boolean> {
    const channelId = this.claudeChannelId();
    if (!channelId) return false;
    const connection = await this.getConnection();
    return (await connection.ensureChromeMcpEnabled(channelId)).wasDisabled;
  }

  async disableChromeMcp(): Promise<void> {
    const channelId = this.claudeChannelId();
    if (!channelId) return;
    const connection = await this.getConnection();
    await connection.disableChromeMcp(channelId);
  }

  async createNewBrowserTab(): Promise<{ tabGroupId: string; tabId: number }> {
    const connection = await this.getConnection();
    const tab = await connection.createNewBrowserTab();
    return { tabGroupId: tab.tabGroupId, tabId: tab.tabId };
  }

  async interrupt(): Promise<void> {
    const channelId = this.claudeChannelId();
    if (!channelId) {
      return;
    }
    const connection = await this.getConnection();
    connection.interruptClaude(channelId);
  }

  async restartClaude(): Promise<void> {
    await this.interrupt();
    this.claudeChannelId(undefined);
    this.resetPerProcessTaskState();
    this.busy(false);
    this.inputsAwaitingResult = 0;
    await this.launchClaude();
  }

  async listFiles(pattern?: string, signal?: AbortSignal): Promise<any> {
    const connection = await this.getConnection();
    return connection.listFiles(pattern, signal);
  }

  /**
   * The official `rewindCode($,J)` (step 24):
   *
   *   async rewindCode($,J){
   *     if(!this.claudeChannelId||!this.connection.value)throw Error("No active session");
   *     return this.connection.value.rewindCode(this.claudeChannelId,$,J)}
   *
   * No options is the real run; `{dryRun:true}` is the preview the confirm
   * dialog opens with. A failure rejects, because the host throws.
   */
  async rewindCode(userMessageId: string, options?: { dryRun?: boolean }): Promise<RewindCodeResponse> {
    const channelId = this.claudeChannelId();
    const connection = this.connection();
    if (!channelId || !connection) throw new Error('No active session');
    return connection.rewindCode(channelId, userMessageId, options);
  }

  // --------------------------------------------------------------------------
  // Step 29: output styles
  // --------------------------------------------------------------------------

  /** The official `outputStylePickInFlight()`: a write is on the wire. */
  private outputStylePickInFlight(): boolean {
    return this.outputStyleSource === 'write';
  }

  /**
   * The official `refreshOutputStyleForPicker()` (index.js @3523909), which the
   * "Output styles" row runs as it opens the picker:
   *
   *   if(this.outputStylePickInFlight()||!this.claudeChannelId)return;
   *   let $;try{$=await(await this.getConnection()).getOutputStyle(this.claudeChannelId)}catch{return}
   *   if($.availableStyles!==void 0)this.outputStyleList.value=$.availableStyles;
   *   let J=$.outputStyle;if(J===void 0||this.outputStylePickInFlight())return;
   *   this.outputStyle.value=J;let Z=this.outputStyleSource==="pick"?"pick":"init";…
   *
   * Both checks on `outputStylePickInFlight` matter: a refresh must never
   * overwrite a pick that is still being written.
   */
  async refreshOutputStyleForPicker(): Promise<void> {
    if (this.outputStylePickInFlight()) return;
    const channelId = this.claudeChannelId();
    if (!channelId) return;
    let response;
    try {
      response = await (await this.getConnection()).getOutputStyle(channelId);
    } catch {
      return;
    }
    if (response.availableStyles !== undefined) this.outputStyleList(response.availableStyles);
    const style = response.outputStyle;
    if (style === undefined || this.outputStylePickInFlight()) return;
    this.outputStyle(style);
    const source = this.outputStyleSource === 'pick' ? 'pick' : 'init';
    this.outputStyleSource = source;
    this.outputStyleSettled = { value: style, source };
    this.outputStyleSettledSeq = this.outputStyleWriteSeq;
  }

  /**
   * The official `setFocusView($)` (index.js @4700579):
   *
   *   async setFocusView($){let J=this.comms.connection.value;if(J)await J.setFocusView($)}
   *
   * The transport patches `config.focusViewEnabled` before it sends, so the
   * transcript switches at once and the host's push only confirms it.
   */
  async setFocusView(enabled: boolean): Promise<void> {
    const connection = this.connection();
    if (connection) await connection.setFocusView(enabled);
  }

  /** The official `getOutputStyleLocations()`: the wizard's "Save to" paths. */
  async getOutputStyleLocations(): Promise<{ project: string; user: string }> {
    const channelId = this.claudeChannelId();
    if (!channelId) throw new Error('No active Claude channel');
    return (await this.getConnection()).getOutputStyleLocations(channelId);
  }

  /**
   * The official `createOutputStyle($,J,Z)`: write the file, and adopt the
   * reloaded list when the CLI managed to produce one.
   */
  async createOutputStyle(
    draft: OutputStyleDraftPayload,
    level: 'project' | 'user',
    replace?: boolean
  ): Promise<CreateOutputStyleResult> {
    const channelId = this.claudeChannelId();
    if (!channelId) throw new Error('No active Claude channel');
    const result = await (await this.getConnection()).createOutputStyle(channelId, draft, level, replace);
    if (result.kind === 'saved' && result.availableStyles !== undefined) this.outputStyleList(result.availableStyles);
    return result;
  }

  /**
   * The official `setOutputStyle($)` (index.js @3524912), sequence numbers and
   * all: show the pick at once, write `outputStyle` to **localSettings**, and on
   * failure put back whatever was last settled -- unless a newer write has
   * started, in which case that write owns the value.
   */
  async setOutputStyle(style: string): Promise<void> {
    if (this.outputStyleSource !== 'write') {
      this.outputStyleSettled = { value: this.outputStyle(), source: this.outputStyleSource };
      this.outputStyleSettledSeq = this.outputStyleWriteSeq;
    }
    this.outputStyleSource = 'write';
    this.outputStyle(style);
    const seq = ++this.outputStyleWriteSeq;
    let failed = false;
    try {
      await this.queueSettingsApply(async () => {
        await this.applySettings({ outputStyle: style }, { scope: 'localSettings' });
        if (seq >= this.outputStyleSettledSeq) {
          this.outputStyleSettled = { value: style, source: 'pick' };
          this.outputStyleSettledSeq = seq;
        }
      });
    } catch (error) {
      failed = true;
      void this.context.showNotification?.(
        `Failed to set output style: ${error instanceof Error ? error.message : String(error)}`,
        'error'
      );
    } finally {
      if (seq === this.outputStyleWriteSeq && this.outputStyleSource === 'write') {
        if (failed) {
          this.outputStyle(this.outputStyleSettled.value);
          this.outputStyleSource = this.outputStyleSettled.source;
        } else {
          this.outputStyleSource = 'pick';
        }
      }
    }
  }

  /**
   * The official `insertMetaMessage($)`:
   *
   *   insertMetaMessage($){let J=I51($),…;this.messages.value=[...this.messages.value,J];…}
   *   function I51($){return new _Z("meta",[new kJ({type:"text",text:$})],
   *                                {uuid:globalThis.crypto.randomUUID()})}
   *
   * A transcript row the host never sent: one text block, a fresh uuid, and the
   * `metaMessage metaMessageLines` renderer. KodAct has no `replayInsertIndex`
   * (it does not replay user messages), so the append is the whole method.
   */
  /**
   * The official `showNotification` on the session (`J.showNotification($,"warning")`),
   * which is how the rewind and fork flows report a failure. KodAct already
   * routes it through `AppContext.showNotification`; this exposes the same
   * method on the session so the ported components call what the official calls.
   */
  showNotification(message: string, severity: 'info' | 'warning' | 'error'): void {
    void this.context.showNotification?.(message, severity);
  }

  insertMetaMessage(text: string): void {
    const block = new ContentBlockWrapper({ type: 'text', text });
    const message = new MessageModel('meta', { role: 'meta', content: [block] }, Date.now(), {
      uuid: globalThis.crypto.randomUUID(),
    });
    this.messages([...this.messages(), message]);
  }

  /**
   * The official `setPermissionMode(mode, push, userInitiated = true)`: set it
   * here, then (when `push`) on the CLI. A deliberate pick (`userInitiated` and
   * `push`) is also what this conversation keeps (step 18): it is committed to
   * the host once the CLI accepts it, or at once when there is no live CLI to
   * ask (the next launch applies it). A prompt answer passes `userInitiated:
   * false` and is not kept. Leaving `dontAsk` is recorded as `dontAsk`, which is
   * not a kept mode, so the stored one is cleared.
   */
  async setPermissionMode(mode: PermissionMode, applyToConnection = true, userInitiated = true): Promise<boolean> {
    const previous = this.permissionMode();
    const leavingDontAsk = previous === 'dontAsk';
    this.permissionMode(mode);
    this.permissionModeIsRestoreSeed = false;

    let token: number | undefined;
    if (userInitiated && applyToConnection) {
      if (leavingDontAsk) {
        this.modePersist.deliberateCycle('dontAsk', { exitingMode: previous, pushDeliverable: false });
      } else {
        token = this.modePersist.deliberateCycle(mode, { exitingMode: previous, pushDeliverable: this.pushDeliverable() });
      }
      this.flushSessionModePersist();
    }

    const channelId = this.claudeChannelId();
    if (!channelId || !applyToConnection) {
      return true;
    }
    const connection = await this.getConnection();
    let success: boolean;
    try {
      success = await connection.setPermissionMode(channelId, mode, userInitiated && !leavingDontAsk);
    } catch (error) {
      if (token !== undefined) {
        this.modePersist.pushUnsettled(token);
        this.flushSessionModePersist();
      }
      throw error;
    }
    if (token !== undefined) {
      this.modePersist.pushResolved(token, success);
      this.flushSessionModePersist();
    }
    if (!success) {
      this.permissionMode(previous);
    }
    return success;
  }

  /** A push reaches a live CLI: a channel on a connected connection. */
  private pushDeliverable(): boolean {
    const connection = this.connection();
    return Boolean(this.claudeChannelId() && connection && (connection.state?.() ?? 'connected') === 'connected');
  }

  /** The official `flushSessionModePersist`: commit the pending mode for this session id. */
  flushSessionModePersist(): void {
    const sessionId = this.sessionId();
    const connection = this.connection();
    if (!sessionId || !connection || (connection.state?.() ?? 'connected') !== 'connected') return;
    this.modePersist.tryCommit(connection, sessionId);
  }

  /**
   * The official `adoptPersistedSessionMode`: a listed session reopens in the
   * mode its host entry holds. The CLI's init may still overrule it.
   */
  adoptPersistedSessionMode(mode: PermissionMode): void {
    this.permissionMode(mode);
    this.modePersist.seedMirror(mode);
    this.permissionModeIsRestoreSeed = true;
  }

  /**
   * The official `reconcilePersistedSessionMode`: a list refresh says the host
   * now holds `mode` for this (not yet launched) session. A mode still showing
   * the old restore follows it; a pick the user made meanwhile is kept.
   */
  reconcilePersistedSessionMode(
    mode: PermissionMode | undefined,
    options?: { bypassGateDecidablyOpen?: boolean }
  ): void {
    if (this.claudeChannelId() !== undefined || this.modePersist.hasPendingDeliberateChoice()) return;
    // A bypass that vanished from the list may only be hidden by the gate.
    if (mode === undefined && this.modePersist.mirror === 'bypassPermissions' && options?.bypassGateDecidablyOpen !== true) {
      return;
    }
    if (this.modePersist.mirror === undefined || mode === this.modePersist.mirror) return;
    if (this.permissionModeIsRestoreSeed && this.permissionMode() === this.modePersist.mirror) {
      // KodAct's mode is never unset: without a stored mode the session shows Manual.
      this.permissionMode(mode ?? 'default');
      this.permissionModeIsRestoreSeed = mode !== undefined;
    }
    this.modePersist.reconcileMirror(mode);
  }

  /**
   * The official `confirmCliSessionId`: the CLI's init names the session. If it
   * replaced the id, a pending pick also clears the old entry, and a kept mode
   * with nothing pending moves to the new id.
   */
  confirmCliSessionId(sessionId: string): void {
    const previous = this.lastConfirmedSessionId;
    this.lastConfirmedSessionId = sessionId;
    // The official sets `sessionIdFromCli` here: from now on the id names a
    // transcript, so the unread feed may address it (step 22).
    this.sessionIdFromCli(true);
    const replaced = previous !== undefined && previous !== sessionId ? previous : undefined;
    if (replaced !== undefined) this.modePersist.noteSessionIdChange(replaced);
    const connection = this.connection();
    if (!connection) return;
    if (this.modePersist.tryCommit(connection, sessionId, replaced)) return;
    if (
      replaced !== undefined &&
      !this.modePersist.hasStaleEntryDebt() &&
      this.permissionMode() === this.modePersist.mirror
    ) {
      this.modePersist.moveCommittedEntry(connection, sessionId, replaced);
    }
  }

  /**
   * The official `setModel`: select optimistically, forget the last served model
   * (it belonged to the old selection), and on failure put both back and say so.
   * The official response has no `success` field -- a failure is an error
   * response, which the transport raises.
   */
  async setModel(model: ModelOption): Promise<boolean> {
    const previous = this.modelSelection();
    const previousServed = this.lastServedModel();
    this.modelSelection(model.value);
    this.modelSelectionWrites++;
    this.lastServedModel(undefined);

    // Sent with or without a channel. In KodAct a row is an endpoint and its
    // model, and choosing one selects that endpoint on the host (which then
    // resumes this conversation on it from the next message). The official
    // skipped the request before a channel existed because it only switched a
    // live CLI; skipping it here would leave the old endpoint selected.
    const channelId = this.claudeChannelId() ?? '';

    const connection = await this.getConnection();
    try {
      // The new model may not run the old effort (Sonnet has no Max): adopt
      // what the CLI says it applied, unless the user picked an effort meanwhile.
      const changes = this.effortChangeCount;
      const response = await this.queueSettingsApply(() => connection.setModel(channelId, model));
      if (this.effortChangeCount === changes) this.adoptAppliedEffort(response?.applied);
      return true;
    } catch (error) {
      if (this.modelSelection() === model.value) {
        this.modelSelection(previous);
        this.modelSelectionWrites++;
        this.lastServedModel(previousServed);
      }
      void this.context.showNotification?.(
        `Failed to set model: ${error instanceof Error ? error.message : String(error)}`,
        'error'
      );
      return false;
    }
  }

  /** The official `applySettings`: make sure a channel exists, then write. */
  async applySettings(settings: Record<string, unknown>, opts?: { flagsOnly?: boolean; scope?: string }): Promise<void> {
    const connection = await this.getConnection();
    const channelId = await this.launchClaude();
    await connection.applySettings(settings, opts, channelId);
  }

  /** The official `queueSettingsApply`: one settings write at a time, in order. */
  private queueSettingsApply<T>(work: () => Promise<T>): Promise<T> {
    const next = this.settingsApplyChain.then(work, work);
    this.settingsApplyChain = next.then(
      () => {},
      () => {}
    );
    return next;
  }

  /**
   * The official `setEffortLevel`: show the level at once, then -- in order --
   * switch Ultracode off if it may be on, and write `effortLevel` to user
   * settings, which the host also pushes to the running CLI.
   */
  async setEffortLevel(level: string): Promise<void> {
    this.ultracodeSeeded = true;
    const clearUltracode = this.ultracodeEnabled() || this.ultracodeFlagMayBeSet;
    if (this.effortLevel() === level && !clearUltracode && !this.shownLevelUnpicked) return;
    this.effortChangeCount++;
    this.effortLevel(level);
    this.ultracodeEnabled(false);
    this.ultracodeFlagMayBeSet = false;
    this.shownLevelUnpicked = false;
    await this.queueSettingsApply(async () => {
      if (clearUltracode) await this.applySettings({ ultracode: null }, { flagsOnly: true });
      await this.applySettings({ effortLevel: level });
    });
  }

  /**
   * The official `enableUltracode`: Extra high effort, persisted like any
   * level, then the session-scoped `ultracode` flag.
   */
  async enableUltracode(): Promise<void> {
    this.ultracodeSeeded = true;
    if (this.ultracodeEnabled()) return;
    this.effortChangeCount++;
    this.effortLevel('xhigh');
    this.ultracodeEnabled(true);
    this.ultracodeFlagMayBeSet = true;
    this.shownLevelUnpicked = false;
    await this.queueSettingsApply(async () => {
      await this.applySettings({ effortLevel: 'xhigh' });
      await this.applySettings({ ultracode: true }, { flagsOnly: true });
    });
  }

  /**
   * The official `adoptAppliedEffort`: show the effort the CLI says it runs at
   * -- after `maxEffortLevel` caps and model downgrades -- and whether
   * Ultracode is on.
   */
  adoptAppliedEffort(applied: AppliedSettings | undefined): void {
    if (applied === undefined || typeof applied.effort !== 'string') return;
    this.ultracodeSeeded = true;
    if (this.effortLevel() !== applied.effort) {
      this.effortLevel(applied.effort);
      this.shownLevelUnpicked = true;
    }
    const ultracode = applied.ultracode ?? (applied.effort === 'xhigh' ? undefined : false);
    if (ultracode !== undefined) {
      this.ultracodeEnabled(ultracode);
      this.ultracodeFlagMayBeSet ||= ultracode;
    }
  }

  /**
   * The official `rereadAppliedSettings`: ask the CLI what it applied and adopt
   * the effort and the model, unless the user changed either in the meantime.
   */
  async rereadAppliedSettings(opts: { effort?: boolean; model?: boolean } = {}): Promise<void> {
    const connection = this.connection();
    const channelId = this.claudeChannelId();
    if (!connection || !channelId) return;
    const changes = this.effortChangeCount;
    const modelWrites = this.modelSelectionWrites;
    let applied: AppliedSettings | undefined;
    try {
      applied = await this.queueSettingsApply(() => connection.getAppliedSettings(channelId));
    } catch (error) {
      console.error('Failed to re-read applied Claude settings:', error);
      return;
    }
    if (applied === undefined || this.claudeChannelId() !== channelId) return;
    if (opts.effort !== false && this.effortChangeCount === changes) this.adoptAppliedEffort(applied);
    if (opts.model !== false && applied.model && this.modelSelectionWrites === modelWrites) {
      this.lastServedModel(undefined);
      this.adoptCliReportedModel(applied.model);
    }
  }

  /**
   * The official `adoptCliReportedModel`: point the picker at the row for the
   * model the CLI reports, when that is not already the current row.
   */
  private adoptCliReportedModel(model: string): void {
    const rows = this.claudeConfig()?.models;
    if (!rows) return;
    if (this.currentModelInfo()?.resolvedModel === model) return;
    const row =
      rows.find((r) => r.value !== 'default' && r.resolvedModel === model) ??
      rows.find((r) => r.value === model) ??
      rows.find((r) => r.value === modelFamily(model));
    if (row) {
      this.modelSelection(row.value);
      this.modelSelectionWrites++;
    }
  }

  /** The official `setThinkingLevel`: show it at once, then tell the host. */
  async setThinkingLevel(level: string): Promise<void> {
    this.thinkingLevelOverride(level);

    const channelId = this.claudeChannelId();
    if (!channelId) {
      return;
    }

    const connection = await this.getConnection();
    await connection.setThinkingLevel(channelId, level);
  }

  /** The official `getPlanComments(channelId)`, for this session's channel. */
  readonly planComments = computed<PlanComment[]>(() => {
    const channelId = this.claudeChannelId();
    const conn = this.connection();
    if (!channelId || !conn) return [];
    return conn.planCommentsByChannel().get(channelId) ?? [];
  });

  /** The official session's `openMarkdownPreview(content, title, enableComments)`. */
  openMarkdownPreview(content: string, title: string, enableComments: boolean): void {
    const channelId = this.claudeChannelId();
    const conn = this.connection();
    if (!conn || !channelId) return;
    void conn.openMarkdownPreview(channelId, content, title, enableComments);
  }

  /** The official `closePlanPreview()`. */
  closePlanPreview(): void {
    const channelId = this.claudeChannelId();
    const conn = this.connection();
    if (!conn || !channelId) return;
    void conn.closePlanPreview(channelId);
  }

  /** The official `removePlanComment(channelId, id)`, for this session's channel. */
  removePlanComment(commentId: string): void {
    const channelId = this.claudeChannelId();
    const conn = this.connection();
    if (!conn || !channelId) return;
    void conn.removePlanComment(channelId, commentId);
  }

  /** The official session's `listPermissionRules()`: on this session's CLI, launching it if needed. */
  async listPermissionRules(): Promise<ListPermissionRulesResponse> {
    const connection = await this.getConnection();
    const channelId = await this.launchClaude();
    return connection.listPermissionRules(channelId);
  }

  /** The official `addPermissionRules(rules, behavior, destination)`. */
  async addPermissionRules(
    rules: string[],
    behavior: PermissionBehavior,
    destination: EditableRuleDestination
  ): Promise<AddPermissionRulesResponse> {
    const connection = await this.getConnection();
    const channelId = await this.launchClaude();
    return connection.addPermissionRules(channelId, rules, behavior, destination);
  }

  /** The official `removePermissionRule(rule, behavior, source)`. */
  async removePermissionRule(
    rule: string,
    behavior: PermissionBehavior,
    source: EditableRuleDestination
  ): Promise<RemovePermissionRuleResponse> {
    const connection = await this.getConnection();
    const channelId = await this.launchClaude();
    return connection.removePermissionRule(channelId, rule, behavior, source);
  }

  async getMcpServers(): Promise<any> {
    const connection = await this.getConnection();
    const channelId = await this.launchClaude();
    return connection.getMcpServers(channelId);
  }

  async openConfigFile(configType: string): Promise<void> {
    const connection = await this.getConnection();
    await connection.openConfigFile(configType);
  }

  /**
   * Called for every permission request on this session's channel. The store
   * subscribes when the session is created, which is before its connection
   * exists, so the listener attaches once the connection is set (it used to
   * return a no-op then, and nothing ever fired).
   */
  onPermissionRequested(callback: (request: PermissionRequest) => void): () => void {
    let detach: (() => void) | undefined;
    const stop = effect(() => {
      const connection = this.connection();
      detach?.();
      detach = undefined;
      if (!connection) return;
      detach = connection.permissionRequested.add((request) => {
        // 动态获取当前 channelId，避免闭包捕获旧值
        if (request.channelId === this.claudeChannelId()) {
          callback(request);
        }
      });
    });
    return () => {
      stop();
      detach?.();
    };
  }

  dispose(): void {
    if (this.effectCleanup) {
      this.effectCleanup();
    }
  }

  private async readMessages(stream: AsyncIterable<any>): Promise<void> {
    try {
      for await (const event of stream) {
        this.processIncomingMessage(event);
      }
    } catch (error) {
      this.error(error instanceof Error ? error.message : String(error));
      this.busy(false);
    } finally {
      this.claudeChannelId(undefined);
      this.inputsAwaitingResult = 0;
      this.resetPerProcessTaskState();
    }
  }

  /** The official `clearBackgroundTasks`. */
  private clearBackgroundTasks(): void {
    if (this.backgroundTaskIds().size > 0) this.backgroundTaskIds(new Set());
  }

  /** The official load/replay reset: the transcript rebuilds the map afresh. */
  private resetTaskState(): void {
    if (this.subagentTasks().size > 0) this.subagentTasks(new Map());
    this.subagentSpawnToolUseIds.clear();
    this.clearBackgroundTasks();
    this.agentMapAgents(EMPTY_AGENT_MAP);
    // A transcript records no shell or workflow tasks, so a load starts empty.
    this.otherTasks(EMPTY_TASKS);
  }

  /**
   * The task part of the official `resetPerProcessState` (@3507376): the CLI
   * process went away, so nothing is running any more and every working
   * agent reads "Stopped".
   */
  private resetPerProcessTaskState(): void {
    this.status(undefined);
    this.clearBackgroundTasks();
    if (this.subagentTasks().size > 0) this.subagentTasks(new Map());
    this.subagentSpawnToolUseIds.clear();
    this.agentMapAgents(stopWorkingAgents(this.agentMapAgents(), Date.now()));
    this.otherTasks(stopRunningTasks(this.otherTasks(), Date.now()));
  }

  /** Apply a `system` task event (the official dispatch @3538206). */
  private applyTaskEvent(event: { type?: string; subtype?: string }): void {
    const state: TaskState = {
      subagentTasks: this.subagentTasks(),
      agentMapAgents: this.agentMapAgents(),
      backgroundTaskIds: this.backgroundTaskIds(),
      subagentSpawnToolUseIds: this.subagentSpawnToolUseIds,
    };
    const others = applyOtherTaskEvent(this.otherTasks(), event);
    if (others !== this.otherTasks()) this.otherTasks(others);
    const next = applyTaskEvent(state, event, this.messages());
    if (!next) return;
    if (next.subagentTasks !== state.subagentTasks) this.subagentTasks(next.subagentTasks);
    if (next.agentMapAgents !== state.agentMapAgents) this.agentMapAgents(next.agentMapAgents);
    if (next.backgroundTaskIds !== state.backgroundTaskIds) this.backgroundTaskIds(next.backgroundTaskIds);
  }


  /** The official `retireAbandonedStreamedRows`: drop rows of the previous stream that no final message replaced. */
  private retireAbandonedStreamedRows(messages: Message[]): Message[] {
    const attempt = this.streamedAttempt;
    this.streamedAttempt = undefined;
    if (!attempt) return messages;
    return retireStreamedRows(messages, attempt.rows);
  }

  private processIncomingMessage(event: any): void {
    // 处理 LLM 请求错误（来自 SDK stderr 致命错误）
    // 双路分发：
    //   - 用户触发的请求（busy=true）→ 以 tip 消息追加到消息流，由 LLMErrorBlock 渲染
    //   - 非用户触发（busy=false，如 Profile 切换预热）→ VSCode Notification
    if (event?.type === '__llm_request_error__') {
      if (this.busy()) {
        // 用户主动请求期间的 LLM 错误：构造标准 raw 事件，走统一的 fromRaw → contentParsers 路径
        // 与 Interrupt 消息的分化方式一致：user 消息 → llm_error content block → tip 类型分化
        const syntheticEvent = {
          type: 'user',
          message: {
            role: 'user',
            content: [{ type: 'llm_error', message: event.error }],
          },
        };
        const currentMessages = [...this.messages()] as Message[];
        processAndAttachMessage(currentMessages, syntheticEvent);
        this.messages(currentMessages);
        this.busy(false);
      } else {
        // 非用户触发（Profile 切换预热、channel 启动探测等）：VSCode Notification
        this.context.showNotification?.(event.error, 'error');
      }
      return;
    }

    // 48b: a guard sent the model back. One tip row in place of the
    // model-facing text; unlike an error, the turn goes on, so busy stays.
    if (event?.type === '__kodact_guard_note__') {
      if (!isGuardNoteKind(event.kind)) return;
      const currentMessages = [...this.messages()] as Message[];
      processAndAttachMessage(currentMessages, {
        type: 'user',
        message: {
          role: 'user',
          content: [{ type: 'kodact_note', kind: event.kind, text: guardNoteText(event.kind, event.detail) }],
        },
      });
      this.messages(currentMessages);
      return;
    }

    // 🔥 使用完整的消息处理流程

    // 0. Stream events feed the assembler, which appends partial rows and grows
    //    them in place (the official `processMessage`, ahead of the message copy).
    if (event?.type === 'stream_event') {
      this.hasStreamingMessages = true;
      this.assembler.processStreamEvent(event.event, event.parent_tool_use_id ?? null);
    }

    // The CLI took a slash command this webview sent: re-read what it applied
    // when the turn that ran it ends (the official replay branch).
    if (event?.type === 'user' && event.isReplay === true && typeof event.uuid === 'string' && this.slashSendUuids.delete(event.uuid)) {
      this.rereadAppliedOnResult = true;
    }

    // A note the CLI added for the model (a `<system-reminder>`: the mode
    // switched, a change went unchecked), marked `isSynthetic`. A conversation
    // loaded from disk drops these rows (`convertMessage` skips `isMeta`), and
    // the official never offers one as a prompt (`BL1`); shown live, it took the
    // place of the user's last message, so "Rewind code to here" rewound to it.
    if (isSyntheticNote(event)) return;

    // 1. 获取当前消息数组（转为可变数组）
    let currentMessages = [...this.messages()] as Message[];

    // 2. 处理特殊消息（TodoWrite, usage 等）
    this.processMessage(event);

    // A root final message for a different API message than the one streaming means
    // that stream was abandoned (a retry): retire its rows, as the official does.
    if (
      event?.type === 'assistant' &&
      !event.parent_tool_use_id &&
      event.message?.model &&
      event.message.model !== SYNTHETIC_MODEL &&
      this.streamedAttempt !== undefined &&
      event.message.id !== this.streamedAttempt.betaMessageId
    ) {
      currentMessages = this.retireAbandonedStreamedRows(currentMessages);
    }

    // 3. 使用工具函数处理消息：
    //    - 关联 tool_result 到 tool_use（响应式更新）
    //    - 流式时用最终 assistant 消息替换对应的部分行（官方 `ZM`）
    //    - 将原始事件转换为 Message 并添加到数组
    processAndAttachMessage(currentMessages, event, this.hasStreamingMessages);

    // 4. 合并连续 Read 消息为 ReadCoalesced（已禁用，保留作为参考）
    // const merged = mergeConsecutiveReadMessages(currentMessages);

    // 5. 更新 messages signal
    // this.messages(merged);
    this.messages(currentMessages);

    // 6. 更新其他状态
    // Real progress ends the retry loop. Cleared here rather than only on
    // `result`, because the first streamed chunk is the moment the endpoint
    // came back and the notice stops being true.
    if (event?.type === 'stream_event' || event?.type === 'assistant' || event?.type === 'result') {
      if (this.apiRetry()) this.apiRetry(undefined);
    }

    if (event?.type === 'system') {
      this.sessionId(event.session_id);

      // task_started / task_progress / task_notification / task_updated /
      // background_tasks_changed (the official dispatch @3538206).
      this.applyTaskEvent(event);

      // `SDKAPIRetryMessage`. The CLI is between attempts and will keep going
      // on its own -- the only thing missing was saying so.
      // The official: `else if($.type==="system"&&$.subtype==="status"){this.status.value=$.status||void 0;…`
      if (event.subtype === 'status') {
        this.status(typeof event.status === 'string' && event.status ? event.status : undefined);
      }

      if (event.subtype === 'api_retry') {
        this.apiRetry({
          attempt: Number(event.attempt) || 0,
          maxRetries: Number(event.max_retries) || 0,
          status: typeof event.error_status === 'number' ? event.error_status : null,
        });
      }

      if (event.subtype === 'init') {
        if (this.inputsAwaitingResult > 0) this.busy(true);
        // The official init: the CLI says which mode it started in; a mode
        // restored from the host's store gives way to it.
        if (typeof event.permissionMode === 'string') {
          if (this.permissionModeIsRestoreSeed && this.permissionMode() !== event.permissionMode) {
            this.permissionMode(event.permissionMode as PermissionMode);
          }
          this.permissionModeIsRestoreSeed = false;
        }
        if (event.session_id) this.confirmCliSessionId(event.session_id);
      }
    } else if (event?.type === 'result') {
      this.busy(false);
      this.inputsAwaitingResult = Math.max(0, this.inputsAwaitingResult - 1);
      if (this.rereadAppliedOnResult) {
        this.rereadAppliedOnResult = false;
        void this.rereadAppliedSettings();
      }
    }
  }

  /**
   * 处理特殊消息（TodoWrite, usage 统计）
   */
  private processMessage(event: any): void {
    if (
      event.type === 'assistant' &&
      event.message?.content &&
      Array.isArray(event.message.content)
    ) {
      // 处理 TodoWrite
      for (const block of event.message.content) {
        if (
          block.type === 'tool_use' &&
          block.name === 'TodoWrite' &&
          block.input &&
          typeof block.input === 'object' &&
          'todos' in block.input
        ) {
          this.todos(block.input.todos);
        }
      }

      // 处理 usage 统计
      if (event.message.usage) {
        this.updateUsage(event.message.usage);
      }

      // The official records which model served each top-level turn.
      const served = servedModelOf(event);
      if (served) {
        this.lastServedModel(served);
      }
    }
  }

  /**
   * 更新 token 使用统计
   */
  private updateUsage(usage: any): void {
    const totalTokens =
      usage.input_tokens +
      (usage.cache_creation_input_tokens ?? 0) +
      (usage.cache_read_input_tokens ?? 0) +
      usage.output_tokens;

    const current = this.usageData();
    this.usageData({
      totalTokens,
      totalCost: current.totalCost,
      contextWindow: current.contextWindow
    });
  }

  private buildUserMessage(
    input: string,
    attachments: AttachmentPayload[],
    selection?: SelectionRange,
    /** Step 28: the `@browser` blocks, in the official's position. */
    browserBlocks: Array<{ type: 'text'; text: string }> = [],
    origin?: { kind: 'human' }
  ): any {
    const content: any[] = [];

    // The official `dR1`: with a selection, `<ide_selection>` when something is
    // highlighted and `<ide_opened_file>` when it is only a cursor. KodAct had
    // the first arm and not the second, so an open file the user had not
    // highlighted reached the model as nothing at all.
    const ideContext = ideContextBlock(selection);
    if (ideContext) content.push(ideContext);

    for (const attachment of attachments) {
      const { fileName, mediaType, data } = attachment;
      // An archive, a workbook or a binary file: the host saved it in the
      // workspace, and the model is told where (and, for a workbook, its CSV).
      if (attachment.staged) {
        content.push({ type: 'text', text: attachment.staged.text });
        continue;
      }
      if (!data) {
        console.error(`Attachment missing data: ${fileName}`);
        continue;
      }

      const normalizedType = (mediaType || 'application/octet-stream').toLowerCase();

      // The official's `switch(lR1(mediaType, name))`. It used to be a chain of
      // exact MIME comparisons -- `text/plain` and nothing else -- which meant
      // every source file the browser labelled `application/octet-stream` (or
      // `video/mp2t`, which is what `.ts` often gets) fell through to the error
      // below and was dropped without telling anyone.
      switch (classifyAttachment(normalizedType, fileName)) {
        case 'image':
          content.push({
            type: 'image',
            source: { type: 'base64', media_type: normalizedType, data }
          });
          break;

        case 'text':
          try {
            content.push({
              type: 'document',
              source: { type: 'text', media_type: 'text/plain', data: decodeBase64Text(data) },
              title: fileName
            });
          } catch (error) {
            console.error('Failed to decode text attachment', error);
          }
          break;

        case 'pdf':
          content.push({
            type: 'document',
            source: { type: 'base64', media_type: 'application/pdf', data },
            title: fileName
          });
          break;

        case 'unsupported':
          // Should be unreachable: the picker rejects these before they become
          // chips. Kept because the official keeps it, and because a file that
          // got here anyway must not be swallowed in silence.
          console.error(`Unsupported file type: ${fileName} (${normalizedType})`);
          break;
      }
    }

    content.push(...browserBlocks);

    content.push({ type: 'text', text: input });

    // The official mints the uuid here and sends it to the CLI, which stores it
    // on the transcript row (step 24):
    //
    //   q=crypto.randomUUID(),
    //   U={type:"user",uuid:q,session_id:"",parent_tool_use_id:null,message:{role:"user",content:z}}
    //
    // It is what `rewind_code` and `fork_conversation` key off, and it is also
    // how the replayed copy of this message is recognised as one already on
    // screen (`messageUtils` step 2a) instead of appearing twice.
    //   U={type:"user",uuid:q,session_id:"",parent_tool_use_id:null,...Y&&{origin:Y},message:…}
    // `origin` (sdk.d.ts:5007, SDKMessageOrigin) tells the CLI a person typed
    // it; the CLI holds `channel` and `peer` messages differently.
    return {
      type: 'user',
      uuid: globalThis.crypto.randomUUID(),
      session_id: '',
      parent_tool_use_id: null,
      ...(origin && { origin }),
      message: {
        role: 'user',
        content
      }
    };
  }

  private isSlashCommand(input: string): boolean {
    return input.trim().startsWith('/');
  }

  private isSameSelection(a?: SelectionRange, b?: SelectionRange): boolean {
    if (!a && !b) return true;
    if (!a || !b) return false;
    return (
      a.filePath === b.filePath &&
      a.startLine === b.startLine &&
      a.endLine === b.endLine &&
      a.startColumn === b.startColumn &&
      a.endColumn === b.endColumn &&
      a.selectedText === b.selectedText
    );
  }
}

/**
 * A user message the CLI wrote for the model, not the user: `isSynthetic`,
 * with no tool result in it (a tool result must still reach its tool call).
 */
export function isSyntheticNote(event: unknown): boolean {
  const e = event as { type?: unknown; isSynthetic?: unknown; parent_tool_use_id?: unknown; message?: { content?: unknown } } | null;
  if (e?.type !== 'user' || e.isSynthetic !== true || e.parent_tool_use_id) return false;
  const content = e.message?.content;
  return !(Array.isArray(content) && content.some((b: { type?: unknown } | null) => b?.type === 'tool_result'));
}
