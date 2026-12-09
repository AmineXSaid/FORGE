/**
 * Phase 5 (K9): the stream-json traffic between the real Agent SDK and the real
 * `kodact`, captured on the wire, one fixture per control subtype.
 *
 * The SDK's executable is a tee (`tee.mjs`, written per run): it starts
 * `kodact` with the SDK's own arguments and copies every line each way to a
 * log. A streaming session then calls every control the SDK's `Query` sends to
 * a running CLI, and a turn makes the CLI ask the host (`can_use_tool`,
 * `hook_callback`).
 *
 * Each request is paired with its answer by `request_id` and reduced to its
 * shape (keys and value types; ids, paths and versions don't matter). With
 * `KODACT_RECORD_SDK_WIRE=1` the shapes are written to the fixture folder
 * (`KODACT_SDK_WIRE_DIR`, else `../KodAct/docs/fixtures/sdk-wire`), where
 * KodAct's own test replays them; otherwise this run's shapes must equal the
 * recorded ones, so a change on either side shows here.
 *
 * Opt-in, like the backend e2e: KODACT_CLI_E2E=1 and a kodact binary.
 */
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseProfile } from '../src/services/endpoints/profile';
import { nativeRoute } from '../src/services/endpoints/native';
import { KODACT_CLI } from './kodactCli';

const suite = process.env.KODACT_CLI_E2E === '1' && KODACT_CLI ? describe : describe.skip;
const RECORD = process.env.KODACT_RECORD_SDK_WIRE === '1';
const FIXTURES = process.env.KODACT_SDK_WIRE_DIR ?? path.resolve(__dirname, '..', '..', 'KodAct', 'docs', 'fixtures', 'sdk-wire');

/** Every control the SDK sends to a running CLI that this run exercises, and the two the CLI sends back. */
export const HOST_TO_CLI = [
    'initialize',
    'set_permission_mode',
    'set_model',
    'set_max_thinking_tokens',
    'apply_flag_settings',
    'update_settings',
    'mcp_status',
    'mcp_set_servers',
    'mcp_toggle',
    'mcp_reconnect',
    'get_context_usage',
    'rewind_files',
    'interrupt',
] as const;
export const CLI_TO_HOST = ['can_use_tool', 'hook_callback'] as const;

const TEE = `#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
const log = process.env.TEE_LOG;
const child = spawn(process.env.TEE_TARGET, process.argv.slice(2), { stdio: ['pipe', 'pipe', 'inherit'] });
const tap = (dir) => { let buf = ''; return (chunk) => { buf += chunk; let i; while ((i = buf.indexOf('\\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) appendFileSync(log, JSON.stringify({ dir, line }) + '\\n'); } }; };
const toCli = tap('in'), fromCli = tap('out');
process.stdin.on('data', (c) => { toCli(c.toString()); child.stdin.write(c); });
process.stdin.on('end', () => child.stdin.end());
child.stdout.on('data', (c) => { fromCli(c.toString()); process.stdout.write(c); });
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
process.on('SIGTERM', () => child.kill('SIGTERM'));
`;

/** Keys whose value names the message, kept as written: the rest is reduced to its type. */
const LITERAL = new Set(['type', 'subtype']);

/**
 * A value reduced to its shape: object keys (sorted) with their shapes, an
 * array's first item, a primitive's type; `type` and `subtype` keep their value.
 */
export function shapeOf(value: unknown, key = ''): unknown {
    if (value === null) return 'null';
    if (Array.isArray(value)) return value.length ? [shapeOf(value[0])] : [];
    if (typeof value === 'object') {
        return Object.fromEntries(
            Object.keys(value as object)
                .sort()
                .map((k) => [k, shapeOf((value as Record<string, unknown>)[k], k)]),
        );
    }
    if (LITERAL.has(key) && typeof value === 'string') return value;
    return typeof value;
}

/** A request as sent, with this run's folder and binary replaced, so KodAct's test can send it again. */
function example(request: any, dir: string): unknown {
    return JSON.parse(JSON.stringify(request).split(KODACT_CLI!).join('<kodact>').split(dir).join('<dir>'));
}

type Line = { dir: 'in' | 'out'; msg: any };
type Exchange = { request: unknown; response: unknown };

/** Requests paired with their answers by `request_id`, keyed by subtype (first of each). */
export function exchanges(lines: Line[]): Map<string, Exchange & { raw: { request: any; response: any } }> {
    const out = new Map<string, Exchange & { raw: { request: any; response: any } }>();
    for (const { dir, msg } of lines) {
        if (msg.type !== 'control_request') continue;
        const subtype = msg.request?.subtype;
        if (out.has(subtype)) continue;
        const answer = lines.find(
            (l) => l.dir !== dir && l.msg.type === 'control_response' && l.msg.response?.request_id === msg.request_id,
        );
        if (!answer) continue;
        out.set(subtype, { request: shapeOf(msg), response: shapeOf(answer.msg), raw: { request: msg, response: answer.msg } });
    }
    return out;
}

suite('the SDK and kodact on the wire', () => {
    let dir: string;
    let lines: Line[] = [];
    let server: http.Server;
    const errors: string[] = [];

    beforeAll(async () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kodact-sdk-wire-'));
        let calls = 0;
        server = http.createServer((req, res) => {
            const chunks: Buffer[] = [];
            req.on('data', (c) => chunks.push(c));
            req.on('end', () => {
                const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
                const withTools = Array.isArray(body.tools) && body.tools.length > 0;
                res.writeHead(200, { 'content-type': 'text/event-stream' });
                const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
                // The first turn's first step writes a file (so the turn has a checkpoint and asks the host); then text.
                if (withTools && calls++ === 0) {
                    const args = JSON.stringify({ file_path: path.join(dir, 'note.txt'), content: 'hello\n' });
                    send({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'Write', arguments: args } }] } }] });
                    send({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] });
                } else {
                    send({ choices: [{ delta: { content: withTools ? 'done' : 'Title' } }] });
                    send({ choices: [{ delta: {}, finish_reason: 'stop' }] });
                }
                send({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 10 } });
                res.end('data: [DONE]\n\n');
            });
        });
        await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
        const profile = parseProfile({
            name: 'wire', wire: 'openai', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
            model: 'small', capabilities: { contextWindow: 128_000, vision: true, maxOutputTokens: 16_384 },
        }, 'wire');
        const route = nativeRoute(profile, () => undefined, {});
        if (!route.native) throw new Error(`not native: ${route.reasons.join('; ')}`);

        const tee = path.join(dir, 'tee.mjs');
        const log = path.join(dir, 'wire.jsonl');
        fs.writeFileSync(tee, TEE);
        const env = {
            PATH: process.env.PATH ?? '', HOME: dir, KODACT_HOME: path.join(dir, '.kodact'), ...route.env,
            TEE_TARGET: KODACT_CLI!, TEE_LOG: log,
        };

        const { query } = await import('@anthropic-ai/claude-agent-sdk');
        const pending: Array<(m: any) => void> = [];
        const queue: any[] = [];
        let closed = false;
        async function* input() {
            while (!closed) {
                const next = queue.shift() ?? (await new Promise<any>((r) => pending.push(r)));
                if (next === null) return;
                yield next;
            }
        }
        const say = (text: string) => {
            const m = { type: 'user', session_id: '', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'text', text }] } };
            const w = pending.shift();
            if (w) w(m);
            else queue.push(m);
        };
        const results: any[] = [];
        const users: any[] = [];
        let onResult: (() => void) | undefined;
        const q = query({
            prompt: input() as any,
            options: {
                cwd: dir,
                pathToClaudeCodeExecutable: tee,
                model: 'small',
                settingSources: ['user', 'project', 'local'],
                permissionMode: 'default',
                enableFileCheckpointing: true,
                extraArgs: { 'replay-user-messages': null },
                canUseTool: async (_tool: string, input: any) => ({ behavior: 'allow', updatedInput: input }),
                hooks: { PreToolUse: [{ hooks: [async () => ({ continue: true })] }] } as any,
                env,
            },
        });
        const drain = (async () => {
            for await (const m of q as any) {
                if (m.type === 'result') {
                    results.push(m);
                    onResult?.();
                }
                if (m.type === 'user' && !m.parent_tool_use_id && typeof m.uuid === 'string') users.push(m);
            }
        })();
        const turn = (text: string) =>
            new Promise<void>((resolve) => {
                const before = results.length;
                onResult = () => results.length > before && resolve();
                say(text);
            });
        const step = async (name: string, fn: () => Promise<unknown>) => {
            try {
                await fn();
            } catch (e) {
                errors.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
            }
        };

        try {
            await q.initializationResult();
            await step('setPermissionMode', () => q.setPermissionMode('default'));
            await step('setModel', () => q.setModel('small'));
            await step('setMaxThinkingTokens', () => q.setMaxThinkingTokens(2048));
            await step('applyFlagSettings', () => q.applyFlagSettings({ effortLevel: 'high' } as any));
            await step('updateSettings', () => q.updateSettings('localSettings', { outputStyle: 'default' }));
            await step('mcpServerStatus', () => q.mcpServerStatus());
            await step('setMcpServers', () => q.setMcpServers({ wire: { type: 'stdio', command: KODACT_CLI!, args: ['mcp', 'serve'] } }));
            await step('reconnectMcpServer', () => q.reconnectMcpServer('wire'));
            await step('toggleMcpServer', () => q.toggleMcpServer('wire', false));
            await step('getContextUsage', () => (q as any).getContextUsage());
            await turn('Write the note.');
            const first = users[0]?.uuid;
            if (first) await step('rewindFiles', () => q.rewindFiles(first, { dryRun: true } as any));
            else errors.push('rewindFiles: no replayed user message carried a uuid');
            await step('interrupt', () => q.interrupt());
        } finally {
            closed = true;
            (pending.shift() ?? (() => {}))(null);
            await Promise.race([drain.catch(() => {}), new Promise((r) => setTimeout(r, 5_000))]);
            lines = fs.existsSync(log)
                ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).map((l) => ({ dir: l.dir, msg: JSON.parse(l.line) }))
                : [];
        }
    }, 120_000);

    afterAll(async () => {
        await new Promise<void>((r) => server?.close(() => r()));
        if (dir) fs.rmSync(dir, { recursive: true, force: true });
    });

    it('every control the SDK sent was answered, and none failed', () => {
        expect(errors).toEqual([]);
        const seen = exchanges(lines);
        for (const subtype of [...HOST_TO_CLI, ...CLI_TO_HOST]) {
            expect(seen.has(subtype), `no ${subtype} exchange on the wire`).toBe(true);
            expect(seen.get(subtype)!.raw.response.response.subtype, `${subtype} answered with an error`).toBe('success');
        }
    });

    it('requests go the right way: the SDK asks the CLI, and the CLI asks the SDK for permission and hooks', () => {
        const from = (subtype: string) => lines.find((l) => l.msg.type === 'control_request' && l.msg.request?.subtype === subtype)?.dir;
        for (const s of HOST_TO_CLI) expect(from(s), s).toBe('in');
        for (const s of CLI_TO_HOST) expect(from(s), s).toBe('out');
    });

    it(RECORD ? 'records the shapes as fixtures' : 'has the shapes the fixtures recorded', () => {
        const seen = exchanges(lines);
        const subtypes = [...HOST_TO_CLI, ...CLI_TO_HOST];
        if (RECORD) {
            fs.mkdirSync(FIXTURES, { recursive: true });
            for (const s of subtypes) {
                const e = seen.get(s)!;
                const sentByHost = (HOST_TO_CLI as readonly string[]).includes(s);
                const fixture = { request: e.request, response: e.response, ...(sentByHost && { example: example(e.raw.request, dir) }) };
                fs.writeFileSync(path.join(FIXTURES, `${s}.json`), JSON.stringify(fixture, null, 2) + '\n');
            }
            return;
        }
        if (!fs.existsSync(FIXTURES)) return; // No KodAct checkout beside this one: nothing to compare with.
        for (const s of subtypes) {
            const file = path.join(FIXTURES, `${s}.json`);
            expect(fs.existsSync(file), `${file} is missing; record with KODACT_RECORD_SDK_WIRE=1`).toBe(true);
            const recorded = JSON.parse(fs.readFileSync(file, 'utf8'));
            const e = seen.get(s)!;
            expect({ request: e.request, response: e.response }, s).toEqual({ request: recorded.request, response: recorded.response });
        }
    });
});
