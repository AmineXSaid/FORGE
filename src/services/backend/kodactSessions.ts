/**
 * Session history through the CLI: `kodact sessions … --json` (KodAct's K6).
 *
 * The extension used to read history with the SDK's `listSessions`,
 * `renameSession`, `forkSession` and `getSubagentMessages`, which look in
 * `~/.claude/projects`. KodAct keeps its transcripts in its own state folder,
 * in its own layout, so the CLI is asked instead: it is the one program that
 * knows where its sessions are, and the answer is the same one `kodact
 * --resume` sees.
 *
 *   kodact sessions list --cwd <dir> --json        SDKSessionInfo-shaped rows
 *   kodact sessions show <id> --json               the rows on the live chain
 *   kodact sessions rename <id> <title> --json     appends a title row
 *   kodact sessions fork <id> [--at u] [--title t] --json   {sessionId}
 *   kodact sessions subagent <id> <agentId> --json  the agent's own rows
 *
 * A refusal exits 1 with "Error: …" on stderr; that message is thrown.
 * Kept free of `vscode` so the specs can import it.
 */
import { execFile as nodeExecFile } from 'node:child_process';
import { claudeCommand, type ClaudeBinary, type ExecFileLike } from './permissionRules';
import type { ForkConversationPlan } from './forkConversation';

/** Each subcommand's argument list. Ids and titles go after `--`, so one that starts with `-` is never a flag. */
export const sessionsArgs = {
    list: (cwd: string) => ['sessions', 'list', '--json', '--cwd', cwd],
    show: (id: string) => ['sessions', 'show', '--json', '--', id],
    rename: (id: string, title: string) => ['sessions', 'rename', '--json', '--', id, title],
    fork: (plan: ForkConversationPlan) => [
        'sessions',
        'fork',
        '--json',
        ...(plan.upToMessageId !== undefined ? [`--at=${plan.upToMessageId}`] : []),
        ...(plan.title !== undefined ? [`--title=${plan.title}`] : []),
        '--',
        plan.forkedFromSession,
    ],
    subagent: (id: string, agentId: string) => ['sessions', 'subagent', '--json', '--', id, agentId],
};

/** Run one `kodact sessions` subcommand in `cwd` and parse its JSON answer. */
export async function runKodactSessions(
    binary: ClaudeBinary,
    args: string[],
    cwd: string,
    execFile: ExecFileLike = nodeExecFile as unknown as ExecFileLike,
): Promise<unknown> {
    if (!binary.pathToClaudeCodeExecutable) throw new Error('The KodAct CLI is not installed with this extension.');
    const { command, args: argv } = claudeCommand(binary, args);
    const result = await new Promise<{ code: number | null; stdout: string; stderr: string; spawnError?: Error }>((resolve) => {
        execFile(
            command,
            argv,
            {
                cwd,
                env: { ...process.env, ...binary.env },
                encoding: 'utf-8',
                timeout: 30000,
                windowsHide: true,
                // A long conversation's rows.
                maxBuffer: 64 * 1024 * 1024,
            },
            (error, stdout, stderr) => {
                resolve({
                    code:
                        error && !error.killed && typeof error.code === 'number' ? error.code : error ? null : 0,
                    stdout: typeof stdout === 'string' ? stdout : '',
                    stderr: typeof stderr === 'string' ? stderr : '',
                    ...(error?.syscall && { spawnError: error }),
                });
            },
        );
    });
    if (result.spawnError) throw result.spawnError;
    if (result.code !== 0) {
        const message = result.stderr
            // eslint-disable-next-line no-control-regex -- the CLI's colour codes
            .replace(/\u001B\[[0-9;]*m/g, '')
            .trim()
            .replace(/^Error:\s*/, '');
        throw new Error(
            message ||
                `kodact ${args.slice(0, 2).join(' ')} failed (${result.code === null ? 'stopped or timed out' : `exit code ${result.code}`}).`,
        );
    }
    try {
        return JSON.parse(result.stdout);
    } catch {
        throw new Error(`kodact ${args.slice(0, 2).join(' ')} did not answer with JSON: ${result.stdout.slice(0, 200)}`);
    }
}
