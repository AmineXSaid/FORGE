/**
 * The small-model guards for "Open KodAct in Terminal": the extension as a host
 * of the KodAct SDK's CLI guards. It owns the one hook server (started on the
 * first terminal, never keeping VS Code alive), and supplies what only VS Code
 * has: the language servers' diagnostics and a warning when a guard stops a
 * turn, since a terminal has no chat to show it in.
 */
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
    EditDiagnostics,
    prepareCliGuards,
    startGuardHookServer,
    type CliGuardLaunch,
    type GuardHookServer,
    type GuardLevel,
} from '../../kodact-sdk';
import { vscodeDiagnostics } from './editDiagnosticsVscode';

let server: Promise<GuardHookServer> | undefined;
const editDiagnostics = new EditDiagnostics(vscodeDiagnostics);

/**
 * @param alpha Alpha mode now (48b), read on every hook call. At launch it
 *   decides, with the level, whether the hook server is started at all.
 */
export async function terminalGuards(
    level: GuardLevel,
    alpha: () => boolean,
    log: (line: string) => void,
): Promise<CliGuardLaunch> {
    if (level === 'off' && !alpha()) return { env: {}, dispose: () => {} };
    server ??= startGuardHookServer(log).catch((error) => {
        server = undefined;
        throw error;
    });
    return prepareCliGuards({
        server: await server,
        level,
        alpha,
        dir: path.join(os.tmpdir(), `kodact-guards-${process.pid}`),
        log,
        onStop: (message) => void vscode.window.showWarningMessage(message),
        editDiagnostics,
    });
}

/** On deactivate: stop answering, release the port. */
export async function disposeTerminalGuards(): Promise<void> {
    const running = server;
    server = undefined;
    if (running) await (await running).close();
}
