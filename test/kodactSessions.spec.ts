/**
 * F4: session history through `kodact sessions … --json`.
 *
 * The argument lists and the runner are checked with a stand-in `execFile`;
 * the service itself runs against the real CLI when one is built (the
 * `KODACT_CLI_PATH` or `resources/native-binary/kodact`), on transcripts
 * written where the CLI keeps them -- which also proves the extension's copy of
 * the CLI's path rules (`kodactStateDir`, `kodactProjectKey`) agrees with it.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runKodactSessions, sessionsArgs } from '../src/services/backend/kodactSessions';
import { kodactProjectKey, kodactSessionDir, kodactStateDir } from '../src/services/backend/kodactPaths';
import { ClaudeSessionService, findTranscriptFile, getProjectHistoryDir } from '../src/services/backend/ClaudeSessionService';
import type { ExecFileLike } from '../src/services/backend/permissionRules';
import { KODACT_CLI, cliSdkService } from './kodactCli';

const SID = '22222222-2222-4222-8222-222222222222';
const U = (n: number) => `33333333-3333-4333-8333-33333333333${n}`;
const binary = { pathToClaudeCodeExecutable: '/bin/kodact', executableArgs: [], env: { KODACT_HOME: '/h' } };

function fakeExec(answer: { code?: number; stdout?: string; stderr?: string }) {
    const calls: { command: string; args: string[]; cwd: string; env: Record<string, string | undefined> }[] = [];
    const exec: ExecFileLike = (command, args, options, callback) => {
        calls.push({ command, args, cwd: options.cwd, env: options.env });
        const error = answer.code ? Object.assign(new Error('exit'), { code: answer.code }) : null;
        callback(error, answer.stdout ?? '', answer.stderr ?? '');
        return { stdin: null };
    };
    return { exec, calls };
}

describe('the argument lists', () => {
    it('put ids and titles after `--`, so one that starts with `-` is never a flag', () => {
        expect(sessionsArgs.list('/w')).toEqual(['sessions', 'list', '--json', '--cwd', '/w']);
        expect(sessionsArgs.show(SID)).toEqual(['sessions', 'show', '--json', '--', SID]);
        expect(sessionsArgs.rename(SID, '--help me')).toEqual(['sessions', 'rename', '--json', '--', SID, '--help me']);
        expect(sessionsArgs.subagent(SID, 'a1')).toEqual(['sessions', 'subagent', '--json', '--', SID, 'a1']);
    });

    it('fork passes the message and the title as `--opt=value`', () => {
        expect(sessionsArgs.fork({ forkedFromSession: SID })).toEqual(['sessions', 'fork', '--json', '--', SID]);
        expect(sessionsArgs.fork({ forkedFromSession: SID, upToMessageId: U(1), title: '-x' })).toEqual([
            'sessions', 'fork', '--json', `--at=${U(1)}`, '--title=-x', '--', SID,
        ]);
    });
});

describe('runKodactSessions', () => {
    it('runs the binary in the folder with the session environment, and parses the answer', async () => {
        const { exec, calls } = fakeExec({ stdout: '[{"sessionId":"x"}]' });
        expect(await runKodactSessions(binary, sessionsArgs.list('/w'), '/w', exec)).toEqual([{ sessionId: 'x' }]);
        expect(calls[0]).toMatchObject({ command: '/bin/kodact', args: sessionsArgs.list('/w'), cwd: '/w' });
        expect(calls[0]!.env.KODACT_HOME).toBe('/h');
    });

    it("throws the CLI's own refusal, without colour or `Error:`", async () => {
        const { exec } = fakeExec({ code: 1, stderr: '\u001b[31mError: no session 2222\u001b[0m\n' });
        await expect(runKodactSessions(binary, sessionsArgs.show(SID), '/w', exec)).rejects.toThrow(/^no session 2222$/);
    });

    it('refuses an answer that is not JSON, and a missing binary', async () => {
        const { exec } = fakeExec({ stdout: 'KodAct 1.0' });
        await expect(runKodactSessions(binary, sessionsArgs.show(SID), '/w', exec)).rejects.toThrow(/did not answer with JSON/);
        await expect(runKodactSessions({ ...binary, pathToClaudeCodeExecutable: '' }, [], '/w', exec)).rejects.toThrow(/not installed/);
    });
});

describe("the CLI's state folder and project keys", () => {
    const no = () => false;
    it('follows KODACT_HOME, then XDG_STATE_HOME, then the platform folder', () => {
        expect(kodactStateDir({ env: { KODACT_HOME: '/k' }, home: '/u', platform: 'linux', exists: no })).toBe('/k/state');
        expect(kodactStateDir({ env: { XDG_STATE_HOME: '/s' }, home: '/u', platform: 'linux', exists: no })).toBe('/s/kodact');
        expect(kodactStateDir({ env: {}, home: '/u', platform: 'linux', exists: no })).toBe('/u/.local/state/kodact');
        expect(kodactStateDir({ env: {}, home: '/u', platform: 'darwin', exists: no })).toBe('/u/Library/Application Support/kodact');
        // The old name, where only it exists.
        expect(kodactStateDir({ env: { XDG_STATE_HOME: '/s' }, home: '/u', platform: 'linux', exists: (p) => p === '/s/forge' })).toBe('/s/forge');
    });

    it('keys a project by its path, hashed past 200 characters', () => {
        expect(kodactProjectKey('/home/me/my repo.git')).toBe('-home-me-my-repo-git');
        expect(kodactProjectKey('/tmp/é')).toBe('-tmp--');
        const long = `/${'a'.repeat(250)}`;
        const key = kodactProjectKey(long);
        expect(key).toHaveLength(193);
        expect(key.startsWith(`-${'a'.repeat(179)}-`)).toBe(true);
        expect(key).toMatch(/-[0-9a-f]{12}$/);
        expect(kodactSessionDir('/w', { env: { KODACT_HOME: '/k' } })).toBe(path.join('/k/state/projects', '-w'));
    });
});

describe.skipIf(!KODACT_CLI)('the session service, against the real CLI', () => {
    let home: string;
    let work: string;
    const previous = process.env.KODACT_HOME;
    const quiet = { info: () => {}, warn: () => {}, error: () => {} } as any;

    beforeEach(() => {
        home = fs.mkdtempSync(path.join(os.tmpdir(), 'kodact-sessions-'));
        // A path past 200 characters, so the hashed key is checked against the CLI's.
        work = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kodact-work-')), 'w'.repeat(220));
        fs.mkdirSync(work, { recursive: true });
        process.env.KODACT_HOME = home;
    });
    afterEach(() => {
        if (previous === undefined) delete process.env.KODACT_HOME;
        else process.env.KODACT_HOME = previous;
        fs.rmSync(home, { recursive: true, force: true });
    });

    function writeSession(): void {
        const t = (s: number) => new Date(Date.UTC(2026, 11, 1, 9, 0, s)).toISOString();
        const row = (n: number, type: string, content: unknown) => ({
            type, uuid: U(n), parentUuid: n ? U(n - 1) : null, sessionId: SID, timestamp: t(n), cwd: work, version: '0.1.0',
            message: { role: type, content },
        });
        const rows = [
            row(0, 'user', 'first question'),
            row(1, 'assistant', [{ type: 'text', text: 'first answer' }]),
            row(2, 'user', 'second question'),
            row(3, 'assistant', [{ type: 'text', text: 'second answer' }]),
        ];
        const dir = getProjectHistoryDir(work);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, `${SID}.jsonl`), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    }

    it('lists, reads, renames and forks a session where the CLI keeps it', async () => {
        writeSession();
        const sessions = new ClaudeSessionService(quiet, cliSdkService());

        const listed = await sessions.listSessions(work);
        expect(listed.map((s) => [s.id, s.summary, s.firstPrompt])).toEqual([[SID, 'first question', 'first question']]);
        expect(await findTranscriptFile(SID, work)).toBe(path.join(home, 'state', 'projects', kodactProjectKey(work), `${SID}.jsonl`));

        const read = await sessions.getSession(SID, work);
        expect(read.map((m: any) => [m.type, m.uuid])).toEqual([['user', U(0)], ['assistant', U(1)], ['user', U(2)], ['assistant', U(3)]]);

        expect(await sessions.renameSession(SID, '  Parser   work ', work)).toBe(false);
        const renamed = (await sessions.listSessions(work))[0]!;
        expect([renamed.summary, renamed.customTitle]).toEqual(['Parser work', 'Parser work']);

        const forked = await sessions.forkSession({ forkedFromSession: SID, upToMessageId: U(1), title: 'Branch' }, work);
        expect(forked).toMatch(/^[0-9a-f-]{36}$/);
        expect(forked).not.toBe(SID);
        const branch = await sessions.getSession(forked, work);
        expect(branch.map((m: any) => m.message.content[0]?.text ?? m.message.content)).toEqual(['first question', 'first answer']);
        expect((await sessions.listSessions(work)).find((s) => s.id === forked)?.summary).toBe('Branch');
    });

    it("reports the CLI's refusals the way the official host does", async () => {
        writeSession();
        const sessions = new ClaudeSessionService(quiet, cliSdkService());
        // Rename of an unknown session: skipped, not thrown.
        expect(await sessions.renameSession('44444444-4444-4444-8444-444444444444', 'x', work)).toBe(true);
        // Fork of an unknown message: thrown, with the CLI's reason.
        await expect(sessions.forkSession({ forkedFromSession: SID, upToMessageId: U(9) }, work)).rejects.toThrow(/./);
        // An unknown sub-agent: thrown.
        await expect(sessions.getSubagentMessages(SID, 'nope', work)).rejects.toThrow(/./);
        // An unknown session reads as nothing.
        expect(await sessions.getSession('44444444-4444-4444-8444-444444444444', work)).toEqual([]);
    });
});
