/**
 * The extension's backend, end to end: the Agent SDK's `query()` driving the
 * real `kodact` CLI, through KodAct's relay, to a scripted OpenAI-compatible
 * gateway. This is the path every chat message takes.
 *
 * Opt-in, because it spawns the CLI: set KODACT_CLI_E2E=1. The binary is
 * KODACT_CLI_PATH, else the one `pnpm run build` copies into
 * resources/native-binary/kodact. Without one the suite skips.
 *
 * What it proves that the unit specs cannot: kodact accepts the SDK's launch
 * line and the extension's environment, streams a reply back, asks the host
 * before running a tool (`can_use_tool`), runs the host's SDK callback hooks
 * (`hook_callback`), and lets a PreToolUse hook stop a command.
 */
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { startRelay } from '../src/services/endpoints/relay';
import { parseProfile } from '../src/services/endpoints/profile';
import { relayEnvironment } from '../src/services/endpoints/endpointService';
import { kodactBinaryName } from '../src/services/claude/cliLaunch';

const CLI = [process.env.KODACT_CLI_PATH, path.resolve('resources/native-binary', kodactBinaryName())]
  .find((p): p is string => !!p && fs.existsSync(p));
const suite = process.env.KODACT_CLI_E2E === '1' && CLI ? describe : describe.skip;

type Reply = { text?: string; call?: { name: string; args: unknown } };

suite('the kodact backend under the Agent SDK', () => {
  const cleanup: (() => Promise<void> | void)[] = [];
  afterEach(async () => {
    for (const fn of cleanup.splice(0)) await fn();
  });

  async function run(opts: {
    reply: (n: number, body: any) => Reply;
    hooks?: Record<string, unknown>;
    canUseTool?: (tool: string, input: any) => Promise<any>;
    prompt?: string;
  }) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kodact-backend-e2e-'));
    cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const requests: any[] = [];
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
        const reply: Reply = hasTools ? opts.reply(requests.length, body) : { text: 'Title' };
        if (hasTools) requests.push(body);
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
        if (reply.call) {
          const id = `call_${requests.length}`;
          send({ choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name: reply.call.name, arguments: JSON.stringify(reply.call.args) } }] } }] });
          send({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] });
        } else {
          send({ choices: [{ delta: { content: reply.text ?? '' } }] });
          send({ choices: [{ delta: {}, finish_reason: 'stop' }] });
        }
        send({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 10 } });
        res.end('data: [DONE]\n\n');
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    cleanup.push(() => new Promise<void>((r) => server.close(() => r())));

    const relay = await startRelay({
      profile: parseProfile({
        name: 'e2e', wire: 'openai', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
        model: 'small', proxy: { useEnvironment: false }, capabilities: { contextWindow: 128_000 },
      }, 'e2e'),
      secrets: () => undefined,
      workspaceRoot: dir,
      log: () => {},
    });
    cleanup.push(() => relay.close());

    const { query } = await import('@anthropic-ai/claude-agent-sdk');
    const messages: any[] = [];
    let error: unknown;
    try {
      for await (const m of query({
        prompt: opts.prompt ?? 'Do the task.',
        options: {
          cwd: dir,
          pathToClaudeCodeExecutable: CLI,
          model: 'small',
          maxTurns: 6,
          settingSources: ['user', 'project', 'local'],
          permissionMode: 'default',
          canUseTool: opts.canUseTool as any,
          hooks: opts.hooks as any,
          includePartialMessages: true,
          // The extension's launch environment: the relay in KodAct's names,
          // and a home of the run's own.
          env: { PATH: process.env.PATH ?? '', HOME: dir, KODACT_HOME: path.join(dir, '.kodact'), ...relayEnvironment(relay, 'small') },
        },
      })) messages.push(m);
    } catch (e) {
      error = e;
    }
    return { dir, requests, messages, error, result: messages.find((m) => m.type === 'result') };
  }

  const toolResults = (body: any) =>
    JSON.stringify((body.messages ?? []).filter((m: any) => m.role === 'tool'));

  it('streams a reply back and ends the turn with a result', async () => {
    const out = await run({ reply: () => ({ text: 'Hello from the gateway.' }) });
    expect(out.error).toBeUndefined();
    expect(out.messages.find((m) => m.type === 'system' && m.subtype === 'init')).toBeTruthy();
    const text = out.messages
      .filter((m) => m.type === 'assistant')
      .flatMap((m) => m.message.content)
      .filter((b: any) => b.type === 'text')
      .map((b: any) => b.text)
      .join('');
    expect(text).toContain('Hello from the gateway.');
    expect(out.messages.some((m) => m.type === 'stream_event')).toBe(true);
    expect(out.result?.subtype).toBe('success');
  }, 90_000);

  it('asks the host before running a command, then runs it', async () => {
    const asked: string[] = [];
    const out = await run({
      reply: (n) => (n === 0 ? { call: { name: 'Bash', args: { command: 'echo ran > ran.txt', description: 'write a file' } } } : { text: 'Done.' }),
      canUseTool: async (tool, input) => {
        asked.push(tool);
        return { behavior: 'allow', updatedInput: input };
      },
    });
    expect(out.error).toBeUndefined();
    expect(asked).toEqual(['Bash']);
    expect(fs.readFileSync(path.join(out.dir, 'ran.txt'), 'utf8').trim()).toBe('ran');
    expect(out.result?.subtype).toBe('success');
  }, 90_000);

  it('runs the host`s hooks: prompt context reaches the model, and a PreToolUse deny stops the command', async () => {
    const calls: string[] = [];
    const out = await run({
      reply: (n) => (n === 0 ? { call: { name: 'Bash', args: { command: 'echo no > blocked.txt', description: 'write a file' } } } : { text: 'Understood.' }),
      canUseTool: async (_tool, input) => ({ behavior: 'allow', updatedInput: input }),
      hooks: {
        UserPromptSubmit: [{ hooks: [async () => {
          calls.push('UserPromptSubmit');
          return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: 'HOST-RULES-v1' } };
        }] }],
        PreToolUse: [{ matcher: 'Bash', hooks: [async (input: any) => {
          calls.push(`PreToolUse:${input.tool_name}`);
          return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'GUARD: no writes here' } };
        }] }],
      },
    });
    expect(out.error).toBeUndefined();
    expect(calls).toContain('UserPromptSubmit');
    expect(calls).toContain('PreToolUse:Bash');
    expect(JSON.stringify(out.requests[0].messages)).toContain('HOST-RULES-v1');
    expect(fs.existsSync(path.join(out.dir, 'blocked.txt'))).toBe(false);
    expect(toolResults(out.requests[1])).toContain('GUARD: no writes here');
  }, 90_000);
});
