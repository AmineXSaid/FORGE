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
 * (`hook_callback`), and lets a PreToolUse hook stop a command. Phase 2: the
 * controls a running session answers (`getSettings`, `applyFlagSettings`,
 * `listPermissionRules`, `setMcpServers`), the extension's own
 * `edit-permission-rules` run, and the CLI flags the launch gate names.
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
import { nativeRoute } from '../src/services/endpoints/native';
import { kodactBinaryName, withEntrypoint } from '../src/services/backend/cliLaunch';
import { ClaudeSessionService } from '../src/services/backend/ClaudeSessionService';
import { runDoctor } from '../src/services/backend/doctor';
import { launchCommand } from '../src/services/backend/terminalLaunch';
import { readClaudeSettings, toClaudeSettingsSnapshot } from '../src/services/backend/claudeSettings';
import { readPermissionRules, runPermissionRuleEdit } from '../src/services/backend/permissionRules';
import { execFileSync } from 'node:child_process';

const CLI = [process.env.KODACT_CLI_PATH, path.resolve('resources/native-binary', kodactBinaryName())]
  .find((p): p is string => !!p && fs.existsSync(p));
const suite = process.env.KODACT_CLI_E2E === '1' && CLI ? describe : describe.skip;

type Reply = { text?: string; call?: { name: string; args: unknown } };

// Phase 4: every scenario runs twice, through the relay and with kodact talking to
// the gateway itself, on the same profile but for its `route`.
suite.each(['relay', 'native'] as const)('the kodact backend under the Agent SDK (%s)', (route) => {
  const cleanup: (() => Promise<void> | void)[] = [];
  afterEach(async () => {
    for (const fn of cleanup.splice(0)) await fn();
  });

  /** A run's folder, scripted gateway and relay; `env` is the extension's launch environment. */
  async function setup(reply: (n: number, body: any) => Reply) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kodact-backend-e2e-'));
    cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const requests: any[] = [];
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
        const answer: Reply = hasTools ? reply(requests.length, body) : { text: 'Title' };
        if (hasTools) requests.push(body);
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
        if (answer.call) {
          const id = `call_${requests.length}`;
          send({ choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name: answer.call.name, arguments: JSON.stringify(answer.call.args) } }] } }] });
          send({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] });
        } else {
          send({ choices: [{ delta: { content: answer.text ?? '' } }] });
          send({ choices: [{ delta: {}, finish_reason: 'stop' }] });
        }
        send({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 10 } });
        res.end('data: [DONE]\n\n');
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    cleanup.push(() => new Promise<void>((r) => server.close(() => r())));

    const profile = parseProfile({
      name: 'e2e', wire: 'openai', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
      model: 'small', route: route === 'relay' ? 'relay' : 'auto',
      capabilities: { contextWindow: 128_000, vision: true, maxOutputTokens: 16_384 },
    }, 'e2e');
    // The endpoint service's own decision (`native.ts`), with the launch environment below.
    const decided = nativeRoute(profile, () => undefined, {});
    expect(decided.native).toBe(route === 'native');
    let endpoint: Record<string, string>;
    if (decided.native) {
      endpoint = decided.env;
    } else {
      const relay = await startRelay({ profile, secrets: () => undefined, workspaceRoot: dir, log: () => {} });
      cleanup.push(() => relay.close());
      endpoint = relayEnvironment(relay, 'small');
    }
    // The extension's launch environment: the endpoint in KodAct's names, and a home of the run's own.
    const env: Record<string, string> = {
      PATH: process.env.PATH ?? '', HOME: dir, KODACT_HOME: path.join(dir, '.kodact'), ...endpoint,
    };
    return { dir, requests, env };
  }

  async function run(opts: {
    reply: (n: number, body: any) => Reply;
    hooks?: Record<string, unknown>;
    canUseTool?: (tool: string, input: any) => Promise<any>;
    prompt?: string;
  }) {
    const { dir, requests, env } = await setup(opts.reply);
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
          env,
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

  /** A streaming session, as the extension opens one: `fn` drives it while it is open. */
  async function live(fn: (q: any, dir: string, env: Record<string, string>) => Promise<void>) {
    const { dir, env } = await setup(() => ({ text: 'ok' }));
    const { query } = await import('@anthropic-ai/claude-agent-sdk');
    let finish!: () => void;
    const done = new Promise<void>((r) => (finish = r));
    async function* input() {
      await done;
    }
    const q = query({
      prompt: input() as any,
      options: { cwd: dir, pathToClaudeCodeExecutable: CLI, model: 'small', settingSources: ['user', 'project', 'local'], env },
    });
    const drain = (async () => {
      for await (const _ of q) { /* keep the stream moving */ }
    })();
    try {
      await q.initializationResult();
      await fn(q, dir, env);
    } finally {
      finish();
      await drain.catch(() => {});
    }
  }

  it('changes effort through the flag layer and reads back what the CLI applies', async () => {
    await live(async (q, dir) => {
      fs.mkdirSync(path.join(dir, '.kodact'), { recursive: true });
      await q.applyFlagSettings({ effortLevel: 'high' });
      const snap = toClaudeSettingsSnapshot(await readClaudeSettings(q));
      expect(snap?.applied?.effort).toBe('high');
      expect(snap?.effective.effortLevel).toBe('high');
      await expect(q.applyFlagSettings({ effortLevel: 'huge' })).rejects.toThrow(/effortLevel/);
      await q.applyFlagSettings({ effortLevel: null });
      expect(toClaudeSettingsSnapshot(await readClaudeSettings(q))?.applied?.effort ?? null).toBe(null);
    });
  }, 90_000);

  it('saves a rule with the extension`s edit-permission-rules run, and the session lists it by source', async () => {
    await live(async (q, dir, env) => {
      const binary = { pathToClaudeCodeExecutable: CLI!, executableArgs: [], env };
      const out = await runPermissionRuleEdit(binary, { op: 'add', rules: ['Bash(npm test)'], behavior: 'allow', destination: 'localSettings' }, dir);
      expect(out.stored).toEqual(['Bash(npm test)']);
      expect(JSON.parse(fs.readFileSync(path.join(dir, '.kodact', 'settings.local.json'), 'utf8')).permissions.allow).toEqual(['Bash(npm test)']);
      const state = await readPermissionRules(q);
      expect(state.rules).toContainEqual(expect.objectContaining({ behavior: 'allow', source: 'localSettings', rule: 'Bash(npm test)', editability: 'persistent' }));
      await expect(
        runPermissionRuleEdit(binary, { op: 'remove', rule: 'Bash(nope)', behavior: 'allow', source: 'localSettings' }, dir),
      ).rejects.toThrow(/not a allow rule|is not/);
    });
  }, 90_000);

  it('adds an MCP server to the running session and removes it', async () => {
    await live(async (q) => {
      const added = await q.setMcpServers({ ide: { type: 'stdio', command: CLI!, args: ['mcp', 'serve'] } });
      expect(added).toEqual({ added: ['ide'], removed: [], errors: {} });
      const status = await q.mcpServerStatus();
      expect(status.find((s: any) => s.name === 'ide')?.status).toBe('connected');
      const removed = await q.setMcpServers({});
      expect(removed.removed).toEqual(['ide']);
    });
  }, 90_000);

  /**
   * The flags the launch gate (`cliArgs.ts`) names, against the CLI itself: run
   * with the flag alone, kodact either takes it or says "unexpected argument".
   * Hidden flags (`--await-initialize`) count. The ones kodact lacks are the
   * SDK's, emitted only for options KodAct's launches never set; each is named
   * here so a new one cannot slip in unseen.
   */
  it('takes every flag the launch gate names, except the SDK flags KodAct never sends', () => {
    const source = fs.readFileSync(path.resolve('src/services/backend/cliArgs.ts'), 'utf8');
    const protocol = source.match(/PROTOCOL_FLAGS = new Set\(\[([\s\S]*?)\]\)/)![1];
    const named = [
      ...new Set([
        ...[...source.matchAll(/^\s*\['([a-z][a-z0-9-]+)',/gm)].map((m) => m[1]),
        ...[...protocol.matchAll(/'([a-z][a-z0-9-]*)'/g)].map((m) => m[1]),
      ]),
    ];
    expect(named.length).toBeGreaterThan(30);
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kodact-flags-'));
    cleanup.push(() => fs.rmSync(home, { recursive: true, force: true }));
    const unknown = named.filter((f) => {
      const flag = f.length === 1 ? `-${f}` : `--${f}`;
      let out = '';
      try {
        out = execFileSync(CLI!, [flag], { cwd: home, env: { HOME: home, PATH: '/usr/bin:/bin' }, input: '', timeout: 10_000, encoding: 'utf8', stdio: 'pipe' });
      } catch (e: any) {
        out = `${e.stdout ?? ''}${e.stderr ?? ''}`;
      }
      return out.includes(`unexpected argument '${flag}'`);
    });
    expect(unknown.sort()).toEqual([
      'channels', // internal SDK channels, not a public option
      'managed-settings', // Options.managedSettings: KodAct reads /etc/kodact/managed-settings.json
      'plugin-dir-no-mcp', // plugins[].skipMcpDiscovery, never set
      'resume-drops-turn', // Options.resumeDropsTurn, never set
      'resume-session-at', // Options.resumeSessionAt: fork and rewind, phase 3
      'session-mirror', // Options.sessionStore, never set
      'task-budget', // Options.taskBudget, never set
    ]);
  }, 120_000);

  /**
   * Phase 3: history. A real session with a sub-agent, then everything the
   * sessions dropdown, the Agent map, "Fork" and "Open in Terminal" do with it,
   * through the extension's own services against the real CLI.
   */
  it('lists, reads, renames, forks, resumes and opens a session in a terminal; the doctor sees the same CLI', async () => {
    const { dir, requests, env: base } = await setup((n, body) => {
      if (n === 0) return { call: { name: 'Task', args: { description: 'survey', prompt: 'Survey the project.' } } };
      if (n === 1) return { text: 'AGENT-SURVEY-DONE' };
      if (JSON.stringify(body.messages).includes('second question')) return { text: 'second answer' };
      return { text: 'first answer' };
    });
    const env = withEntrypoint(base);
    const { query } = await import('@anthropic-ai/claude-agent-sdk');
    const turn = async (prompt: string, resume?: string) => {
      const out: any[] = [];
      for await (const m of query({
        prompt,
        options: {
          cwd: dir, pathToClaudeCodeExecutable: CLI, model: 'small', maxTurns: 6, env,
          settingSources: ['user', 'project', 'local'], permissionMode: 'bypassPermissions',
          ...(resume && { resume }),
        },
      })) out.push(m);
      return out;
    };
    const first = await turn('first question');
    const sid = first.find((m) => m.type === 'result')?.session_id as string;
    expect(sid).toMatch(/^[0-9a-f-]{36}$/);

    // Resume through the SDK: the model sees the first exchange.
    await turn('second question', sid);
    const resumed = JSON.stringify(requests[requests.length - 1].messages);
    expect(resumed).toContain('first question');
    expect(resumed).toContain('second question');

    const sessions = new ClaudeSessionService(
      { info: () => {}, warn: () => {}, error: () => {} } as any,
      { getClaudeBinary: async () => ({ pathToClaudeCodeExecutable: CLI!, executableArgs: [], env }) },
    );
    // History: one session, under its first prompt.
    const listed = await sessions.listSessions(dir);
    expect(listed.map((s) => [s.id, s.summary])).toEqual([[sid, 'first question']]);

    // The chat view's rows, in order, both turns.
    const rows = await sessions.getSession(sid, dir);
    const textOf = (c: any) => (typeof c === 'string' ? c : c.filter((b: any) => b.type === 'text').map((b: any) => b.text).join(''));
    const said = rows.filter((m: any) => m.type === 'user').map((m: any) => textOf(m.message.content)).filter(Boolean);
    expect(said).toEqual(['first question', 'second question']);

    // Every row the IDE wrote carries its entrypoint.
    const file = path.join(dir, '.kodact', 'state', 'projects');
    const transcript = fs.readdirSync(file).map((d) => path.join(file, d, `${sid}.jsonl`)).find((f) => fs.existsSync(f))!;
    const chained = fs.readFileSync(transcript, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.uuid);
    expect(chained.every((r) => r.entrypoint === 'kodact-vscode')).toBe(true);

    // Rename shows in the list.
    expect(await sessions.renameSession(sid, 'Survey work', dir)).toBe(false);
    expect((await sessions.listSessions(dir)).find((s) => s.id === sid)?.summary).toBe('Survey work');

    // The Agent map's transcript: the sub-agent's own conversation.
    const agentsDir = path.join(dir, '.kodact', 'state', 'projects', 'agents', sid);
    const agentFile = fs.readdirSync(agentsDir, { recursive: true }).map(String).find((f) => f.endsWith('.jsonl'))!;
    const agentId = path.basename(agentFile, '.jsonl');
    const agent = (await sessions.getSubagentMessages(sid, agentId, dir)) as any[];
    expect(JSON.stringify(agent)).toContain('AGENT-SURVEY-DONE');

    // Fork from the first answer: the copy stops there.
    const firstAnswer = rows.find((m: any) => m.type === 'assistant' && JSON.stringify(m.message.content).includes('first answer'));
    const forked = await sessions.forkSession({ forkedFromSession: sid, upToMessageId: firstAnswer.uuid, title: 'Branch' }, dir);
    const branch = await sessions.getSession(forked, dir);
    expect(JSON.stringify(branch)).toContain('first answer');
    expect(JSON.stringify(branch)).not.toContain('second question');

    // "Open in Terminal": the command line the terminal runs, with its variables, resumes the session.
    const flagFile = path.join(dir, '.kodact', 'kodact.json');
    fs.writeFileSync(flagFile, '{}');
    const line = `${launchCommand('linux', 'unknown')} --resume ${sid} -p 'third question'`;
    // Async: the gateway answering the CLI runs in this process.
    const { promisify } = await import('node:util');
    const { execFile } = await import('node:child_process');
    const { stdout: out } = await promisify(execFile)('/bin/sh', ['-c', `${line} < /dev/null`], {
      cwd: dir, encoding: 'utf8', env: { ...env, KODACT_CLI: CLI!, KODACT_SETTINGS: flagFile }, timeout: 60_000,
    });
    // The gateway's reply when the history holds the earlier turns.
    expect(out).toContain('second answer');
    const third = JSON.stringify(requests[requests.length - 1].messages);
    expect(third).toContain('first question');
    expect(third).toContain('third question');

    // The doctor runs the same binary with the same environment.
    const health = await runDoctor({ pathToClaudeCodeExecutable: CLI!, executableArgs: [], env });
    expect(health.error).toBeUndefined();
    expect(health.checks?.find((c) => c.name === 'endpoint')?.detail).toContain('127.0.0.1');
    expect(health.checks?.find((c) => c.name === 'credentials')?.status).toBe('ok');
  }, 180_000);
});
