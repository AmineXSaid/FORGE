/**
 * ClaudeSessionService - 历史会话加载和管理
 *
 * 职责：
 * 1. 通过 `kodact sessions list --json` 加载会话历史
 * 2. 解析 .jsonl 文件（每行一个 JSON 对象）
 * 3. 组织会话消息和生成摘要
 * 4. 支持会话列表查询和消息检索
 *
 * 依赖：
 * - ILogService: 日志服务
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import { createDecorator } from '../../di/instantiation';
import { ILogService } from '../logService';
import { toSessionList, type SdkSessionInfoLike, type SessionListRow } from './sessionList';
import { IClaudeSdkService } from './ClaudeSdkService';
import { kodactProjectsDir, kodactSessionDir } from './kodactPaths';
import { runKodactSessions, sessionsArgs } from './kodactSessions';
import { plannedRename } from './sessionIdentity';
import type { ForkConversationPlan } from './forkConversation';
import { guardMarkersIn, guardNoteText, type GuardNoteKind } from '../../shared/guardNotes';

export const IClaudeSessionService = createDecorator<IClaudeSessionService>('claudeSessionService');

// ============================================================================
// 类型定义
// ============================================================================

/**
 * 会话消息类型
 */
interface SessionMessage {
    uuid: string;
    sessionId: string;
    parentUuid?: string;
    timestamp: string;
    type: "user" | "assistant" | "attachment" | "system" | "summary";
    message?: any;
    isMeta?: boolean;
    isSidechain?: boolean;
    leafUuid?: string;
    summary?: string;
    toolUseResult?: any;
    /** An `attachment` row's payload, e.g. `{type:'hook_additional_context', content:string[]}`. */
    attachment?: { type?: string; content?: unknown };
    gitBranch?: string;
    cwd?: string;

}

/**
 * 会话信息
 *
 * The official row (`buildSessionList`), which is the SDK's `SDKSessionInfo`
 * plus the archived flag and the worktree/workspace fields — see
 * `sessionList.ts` for the port.
 */
export type SessionInfo = SessionListRow;

/**
 * 会话服务接口
 */
export interface IClaudeSessionService {
    readonly _serviceBrand: undefined;

    /**
     * 列出指定工作目录的所有会话
     */
    listSessions(cwd: string, archivedIds?: ReadonlySet<string>): Promise<SessionInfo[]>;

    /**
     * 获取指定会话的所有消息
     */
    getSession(sessionIdOrPath: string, cwd: string): Promise<any[]>;

    /**
     * Append a `custom-title` line to a session's transcript (step 20).
     * Resolves to `true` when the rename was skipped, as the official's
     * `rename_session_response.skipped` does.
     */
    renameSession(sessionId: string, title: string, cwd: string): Promise<boolean>;

    /**
     * Copy a conversation's transcript into a new session, optionally stopping
     * at a message (step 25). Resolves to the new session's id; throws the way
     * the official's store throws when the source or the message is unknown.
     */
    forkSession(plan: ForkConversationPlan, cwd: string): Promise<string>;

    /**
     * A subagent's own transcript (the Agent map's "Open transcript"), read
     * through the SDK's `getSubagentMessages` (sdk.d.ts L866). Ids must
     * already be validated; an unknown agent reads as no messages.
     */
    getSubagentMessages(sessionId: string, agentId: string, cwd: string): Promise<unknown[]>;
}

// ============================================================================
// 路径管理函数
// ============================================================================

/** Every project's transcripts: the CLI's `<state>/projects`. */
function getProjectsDir(): string {
    return kodactProjectsDir();
}

/**
 * One project's transcripts folder, where the CLI writes a session started in
 * `cwd`: `<state>/projects/<project key>` (`kodactPaths.ts`).
 */
export function getProjectHistoryDir(cwd: string): string {
    return kodactSessionDir(cwd);
}

/**
 * Whether the CLI can resume `sessionId`: a transcript for it exists, in this
 * project's history directory or any other project's (the CLI finds a session
 * by id wherever it was recorded).
 *
 * A conversation that never carried a message has an id -- the CLI names it
 * in its first `system/init` -- but no transcript, and `--resume` of that id
 * fails with "No conversation found with session ID". KodAct relaunches idle
 * channels when the endpoint changes (picking another model in a fresh
 * conversation does it), so this is checked before every resume. The id is
 * validated before it touches the filesystem (B3): anything but a UUID is
 * "nothing to resume".
 */
export async function sessionTranscriptExists(
    sessionId: string,
    cwd: string,
    exists: (file: string) => Promise<boolean> = (file) => fs.access(file).then(() => true, () => false),
    list: (dir: string) => Promise<string[]> = (dir) => fs.readdir(dir),
): Promise<boolean> {
    const id = validateSessionId(sessionId);
    if (!id) return false;
    if (await exists(path.join(getProjectHistoryDir(cwd), `${id}.jsonl`))) return true;
    let projects: string[];
    try {
        projects = await list(getProjectsDir());
    } catch {
        return false;
    }
    for (const project of projects) {
        if (await exists(path.join(getProjectsDir(), project, `${id}.jsonl`))) return true;
    }
    return false;
}

/**
 * UUID 正则表达式
 */
/** The transcript file of a session: this workspace's project folder first, then any other. */
export async function findTranscriptFile(sessionId: string, cwd: string): Promise<string | undefined> {
    const id = validateSessionId(sessionId);
    if (!id) return undefined;
    const exists = (file: string) => fs.access(file).then(() => true, () => false);
    const local = path.join(getProjectHistoryDir(cwd), `${id}.jsonl`);
    if (await exists(local)) return local;
    let projects: string[] = [];
    try {
        projects = await fs.readdir(getProjectsDir());
    } catch {
        return undefined;
    }
    for (const project of projects) {
        const file = path.join(getProjectsDir(), project, `${id}.jsonl`);
        if (await exists(file)) return file;
    }
    return undefined;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 验证 UUID
 */
function validateSessionId(id: string): string | null {
    return typeof id !== "string" ? null : UUID_REGEX.test(id) ? id : null;
}

/**
 * 读取 JSONL 文件
 */
async function readJSONL(filePath: string): Promise<SessionMessage[]> {
    try {
        const content = await fs.readFile(filePath, "utf8");
        if (!content.trim()) {
            return [];
        }

        return content
            .split("\n")
            .filter(line => line.trim())
            .map(line => {
                try {
                    return JSON.parse(line);
                } catch {
                    return null;
                }
            })
            .filter(obj => obj !== null) as SessionMessage[];
    } catch {
        return [];
    }
}

/**
 * 48b: the guard notes a transcript row carries, as one-line rows for the
 * chat -- the reload half of what `kodact_guard_note` shows live, and the
 * equivalent of AlphaCode's `session/render.rs`.
 *
 * Measured on CLI 2.1.274 (`cliGuardsE2E`): a hook's `additionalContext` (the
 * Stop hook's, a PostToolUse's) is written as an `attachment` row of type
 * `hook_additional_context` with `content: string[]`; a loop nudge that rides
 * on a refused call is inside that call's `tool_result`. One row per marker,
 * because the chat makes a tip row only from a single-block message; each uuid
 * is derived from the row it came from, so it never collides.
 */
export interface GuardNoteRow {
    type: "user";
    message: { role: "user"; content: [{ type: "kodact_note"; kind: GuardNoteKind; text: string }] };
    uuid: string;
    session_id: string;
    parent_tool_use_id: null;
}

export function guardNotesFrom(msg: SessionMessage): GuardNoteRow[] {
    const texts: string[] = [];
    if (msg.type === "attachment" && msg.attachment?.type === "hook_additional_context") {
        const content = msg.attachment.content;
        for (const part of Array.isArray(content) ? content : [content]) {
            if (typeof part === "string") texts.push(part);
        }
    } else if (msg.type === "user" && Array.isArray(msg.message?.content)) {
        for (const block of msg.message.content as { type?: string; content?: unknown }[]) {
            if (block?.type !== "tool_result") continue;
            const c = block.content;
            if (typeof c === "string") texts.push(c);
            else if (Array.isArray(c)) {
                for (const b of c as { text?: unknown }[]) if (typeof b?.text === "string") texts.push(b.text);
            }
        }
    }
    const kinds = texts.flatMap((t) => guardMarkersIn(t));
    return kinds.map((kind, i) => ({
        type: "user" as const,
        message: { role: "user" as const, content: [{ type: "kodact_note" as const, kind, text: guardNoteText(kind) }] as [{ type: "kodact_note"; kind: GuardNoteKind; text: string }] },
        uuid: `${msg.uuid}#note${i}`,
        session_id: msg.sessionId,
        parent_tool_use_id: null,
    }));
}

/**
 * 转换消息格式（用于返回给前端）
 */
export function convertMessage(msg: SessionMessage): any | undefined {
    if (msg.isMeta) {
        return undefined;
    }

    // `msg.uuid` is the **transcript row's** uuid and `msg.sessionId` is the
    // session's. Both rows used to put the row uuid into `session_id` and the
    // assistant row overwrote `uuid` with the API message id -- so a conversation
    // loaded from disk arrived with no message uuids at all, and `rewind_code` /
    // `fork_conversation` had nothing to key off (step 24).
    //
    // `Message.fromRaw` already derives `betaMessageId` from `message.id`
    // itself, so the API id does not need carrying separately.
    if (msg.type === "user") {
        return {
            type: "user",
            message: msg.message,
            uuid: msg.uuid,
            session_id: msg.sessionId,
            parent_tool_use_id: null,
            toolUseResult: msg.toolUseResult
        };
    }

    if (msg.type === "assistant") {
        return {
            type: "assistant",
            message: msg.message,
            uuid: msg.uuid,
            session_id: msg.sessionId,
            parent_tool_use_id: null
        };
    }

    if (msg.type === "system" || msg.type === "attachment") {
        return undefined;
    }

    return undefined;
}

// ============================================================================
// ClaudeSessionService 实现
// ============================================================================

/**
 * Claude 会话服务实现
 */
export class ClaudeSessionService implements IClaudeSessionService {
    readonly _serviceBrand: undefined;

    constructor(
        @ILogService private readonly logService: ILogService,
        @IClaudeSdkService private readonly sdkService: Pick<IClaudeSdkService, 'getClaudeBinary'>
    ) {
        this.logService.info('[ClaudeSessionService] Initialized');
    }

    /** `kodact sessions <args> --json`, run with the binary and environment a session runs with. */
    private async sessions(args: string[], cwd: string): Promise<unknown> {
        return runKodactSessions(await this.sdkService.getClaudeBinary(), args, cwd);
    }

    /**
     * 列出指定工作目录的所有会话
     *
     * The official host reads the list through the SDK (`Lb$` is the bundled
     * SDK's `listSessions`) and maps `SDKSessionInfo` onto the rows. KodAct's
     * transcripts are not where the SDK looks, so the CLI lists them: `kodact
     * sessions list --cwd <dir> --json` answers the same `SDKSessionInfo` fields
     * (`summary` is the latest title, else the first prompt; `customTitle`,
     * `gitBranch`, `fileSize`, `createdAt`), newest first.
     */
    async listSessions(cwd: string, archivedIds: ReadonlySet<string> = new Set()): Promise<SessionInfo[]> {
        try {
            this.logService.info(`[ClaudeSessionService] Listing sessions: ${cwd}`);
            const infos = await this.sessions(sessionsArgs.list(cwd), cwd);
            if (!Array.isArray(infos)) throw new Error('kodact sessions list did not answer with a list');
            const sessions = toSessionList(infos as SdkSessionInfoLike[], cwd, archivedIds);
            this.logService.info(`[ClaudeSessionService] Found ${sessions.length} session(s)`);
            return sessions;
        } catch (error) {
            // Thrown on, not swallowed into `[]`: an empty list is what "no
            // history" looks like, so a failure has to stay distinguishable from
            // it. The handler turns this into an answer that carries the error.
            this.logService.error(`[ClaudeSessionService] Could not list sessions:`, error);
            throw error;
        }
    }

    /**
     * Append one title row to the session's transcript (step 20).
     *
     * The official host validates the types, caps the title with `GX`, and
     * hands both to its store; the store answers `skipped` rather than
     * throwing when the id is unusable or the transcript cannot be found.
     * `kodact sessions rename` performs the append (whitespace collapsed, 200
     * characters), so a refusal is reported the same way: `skipped`.
     */
    async renameSession(sessionId: string, title: string, cwd: string): Promise<boolean> {
        const planned = plannedRename(sessionId, title);
        if (!planned) {
            this.logService.warn(`[ClaudeSessionService] rename_session skipped: bad id or empty title`);
            return true;
        }

        try {
            await this.sessions(sessionsArgs.rename(planned.sessionId, planned.title), cwd);
            this.logService.info(`[ClaudeSessionService] Session renamed: ${planned.sessionId}`);
            return false;
        } catch (error) {
            this.logService.warn(`[ClaudeSessionService] rename_session skipped: ${error}`);
            return true;
        }
    }

    /**
     * Fork a conversation (step 25): `kodact sessions fork <id> [--at <uuid>]
     * [--title <t>]` copies the chain (up to the message when one is given) and
     * the file history into a new session, and answers `{sessionId}`; the
     * official's response field is the bare string, so it is unwrapped here.
     *
     * Errors are **not** swallowed: the official's store throws for an unknown
     * session or an unknown message, the handler lets that reach the transport,
     * and the webview shows "Failed to fork conversation: …". Rename can answer
     * `skipped` because the official's rename can; fork cannot.
     */
    async forkSession(plan: ForkConversationPlan, cwd: string): Promise<string> {
        const result = (await this.sessions(sessionsArgs.fork(plan), cwd)) as { sessionId?: unknown } | null;
        const sessionId = result?.sessionId;
        if (typeof sessionId !== 'string') throw new Error('kodact sessions fork did not name the new session');
        this.logService.info(
            `[ClaudeSessionService] Session forked: ${plan.forkedFromSession} -> ${sessionId}` +
            (plan.upToMessageId ? ` (up to ${plan.upToMessageId})` : ' (whole conversation)')
        );
        return sessionId;
    }

    /**
     * The official reads the subagent's JSONL through its own store
     * (`X.readSessionForHost($,(z,W)=>Jf$(z,Q,W,void 0,J))`, extension.js
     * @3049731). KodAct asks the CLI (`kodact sessions subagent <id> <agentId>`)
     * and converts its rows as a session's are, into the SDK's
     * `SessionMessage` shape the Agent map reads.
     */
    async getSubagentMessages(sessionId: string, agentId: string, cwd: string): Promise<unknown[]> {
        const rows = await this.sessions(sessionsArgs.subagent(sessionId, agentId), cwd);
        if (!Array.isArray(rows)) return [];
        return (rows as SessionMessage[]).map((m) => convertMessage(m)).filter((m) => !!m);
    }

    /**
     * 获取指定会话的所有消息
     *
     * A session id is read through `kodact sessions show <id>`, which answers
     * the rows on the chain that ends at the last one (a rewind's or a fork's
     * abandoned branch is left out, as `--resume` leaves it out). A `.jsonl`
     * path (an export's own file) is read as it is.
     */
    async getSession(sessionIdOrPath: string, cwd: string): Promise<any[]> {
        try {
            this.logService.info(`[ClaudeSessionService] Reading session: ${sessionIdOrPath}`);

            if (sessionIdOrPath.endsWith(".jsonl")) {
                return await readJSONL(sessionIdOrPath);
            }
            if (!validateSessionId(sessionIdOrPath)) {
                return [];
            }

            const rows = await this.sessions(sessionsArgs.show(sessionIdOrPath), cwd);
            if (!Array.isArray(rows)) return [];

            // Guard notes come first, before the `isMeta` drop in
            // `convertMessage`, and each row's own conversion after them.
            const result = (rows as SessionMessage[])
                .flatMap((m) => [...guardNotesFrom(m), convertMessage(m)])
                .filter(msg => !!msg);

            this.logService.info(`[ClaudeSessionService] Read ${result.length} message(s)`);
            return result;
        } catch (error) {
            this.logService.error(`[ClaudeSessionService] Could not read the session:`, error);
            return [];
        }
    }

}
