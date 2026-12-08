/**
 * The small-model guards against the real `kodact` CLI.
 *
 * Opt-in, because it spawns the CLI binary: set KODACT_CLI_E2E=1. The binary
 * is KODACT_CLI_PATH, else the one `pnpm run build` copies into
 * resources/native-binary (the version KodAct ships). Without one the suite skips.
 *
 * Each scenario puts a scripted OpenAI-compatible gateway behind KodAct's
 * relay and drives the CLI through the Agent SDK with the hooks wired the way
 * `ClaudeSdkService` wires them. What these prove that the unit specs cannot:
 * that the CLI really runs a recovered tool call, really delivers a hook's
 * additionalContext to the model, really ends a turn on continue:false, and
 * really continues a turn on a Stop hook's additionalContext.
 */
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { relayEnvironment } from '../src/services/endpoints/endpointService';
import { kodactBinaryName } from '../src/services/claude/cliLaunch';
import { startRelay, type RunningRelay } from '../src/services/endpoints/relay';
import { parseProfile } from '../src/services/endpoints/profile';
import { LoopGuard } from '../src/kodact-sdk/guards/loopGuard';
import { StopGate } from '../src/kodact-sdk/guards/stopGate';
import { toolResponseText } from '../src/kodact-sdk/guards/smartStream';
import { prepareCliGuards, startGuardHookServer } from '../src/kodact-sdk';
import { createGuardHooks } from '../src/kodact-sdk/guards/guardHooks';
import { RepeatGuard } from '../src/kodact-sdk/guards/repeatGuard';
import { FailureHints } from '../src/kodact-sdk/guards/failureHints';
import { spawn } from 'node:child_process';

const CLI = [process.env.KODACT_CLI_PATH, path.resolve('resources/native-binary', kodactBinaryName())]
  .find((p): p is string => !!p && fs.existsSync(p));
const suite = process.env.KODACT_CLI_E2E === '1' && CLI ? describe : describe.skip;

type Reply = { text?: string; call?: { name: string; args: unknown; raw?: string }; calls?: { name: string; args: unknown }[]; finish?: string };

interface Scenario {
  /** The gateway's reply to the n-th request that carries tools (0-based). */
  reply: (n: number, body: any) => Reply;
  capabilities?: Record<string, unknown>;
  promptTokens?: (body: any) => number;
  allowedTools?: string[];
  hooks?: Record<string, unknown>;
  /** Runs with the scenario's working directory before the CLI starts. */
  setup?: (dir: string) => void;
  /** SDK `maxTurns` for this run (default 10). */
  maxTurns?: number;
  /** Keep the working directory (and its transcript) for the test to read; removed in afterEach anyway. */
  keepTranscript?: boolean;
  /**
   * CLI mode: launch the CLI itself (`-p`) with the KodAct SDK's HTTP-hook guards
   * at this level, as "Open KodAct in Terminal" does, instead of SDK callbacks.
   */
  cli?: 'strict' | 'standard';
}

suite('small-model guards against the real CLI', () => {
  const cleanup: (() => Promise<void> | void)[] = [];
  afterEach(async () => {
    for (const fn of cleanup.splice(0)) await fn();
  });

  async function run(s: Scenario) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kodact-cli-e2e-'));
    cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    s.setup?.(dir);
    const requests: any[] = [];
    // Unique per run: the relay caches hints by tool_use id across requests.
    const runId = Math.random().toString(36).slice(2, 8);
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
        const reply: Reply = hasTools ? s.reply(requests.length, body) : { text: 'Title' };
        if (hasTools) requests.push(body);
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
        if (reply.calls) {
          send({ choices: [{ delta: { tool_calls: reply.calls.map((c, i) => ({ index: i, id: `c${runId}_${requests.length}_${i}`, function: { name: c.name, arguments: JSON.stringify(c.args) } })) } }] });
          send({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] });
        } else if (reply.call) {
          send({ choices: [{ delta: { tool_calls: [{ index: 0, id: `c${runId}_${requests.length}`, function: { name: reply.call.name, arguments: reply.call.raw ?? JSON.stringify(reply.call.args) } }] } }] });
          send({ choices: [{ delta: {}, finish_reason: reply.finish ?? 'tool_calls' }] });
        } else {
          if (reply.text) send({ choices: [{ delta: { content: reply.text } }] });
          send({ choices: [{ delta: {}, finish_reason: 'stop' }] });
        }
        const prompt = s.promptTokens?.(body) ?? Math.ceil(JSON.stringify(body).length / 3.5);
        send({ choices: [], usage: { prompt_tokens: prompt, completion_tokens: 10 } });
        res.end('data: [DONE]\n\n');
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    cleanup.push(() => new Promise<void>((r) => server.close(() => r())));

    const logs: string[] = [];
    const truncations: string[] = [];
    const relay: RunningRelay = await startRelay({
      profile: parseProfile({
        name: 'e2e', wire: 'openai', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
        model: 'small', proxy: { useEnvironment: false },
        capabilities: { contextWindow: 128_000, ...(s.capabilities ?? {}) },
      }, 'e2e'),
      secrets: () => undefined,
      workspaceRoot: dir,
      log: (m) => logs.push(m),
      onTruncation: (advice) => truncations.push(advice),
    });
    cleanup.push(() => relay.close());

    const baseEnv = {
      PATH: process.env.PATH ?? '', HOME: dir, TMPDIR: dir,
      KODACT_HOME: path.join(dir, '.kodact'), ...relayEnvironment(relay, 'small'),
    };
    if (s.cli) {
      const hookServer = await startGuardHookServer((m) => logs.push(m));
      cleanup.push(() => hookServer.close());
      const stops: string[] = [];
      const guards = prepareCliGuards({
        server: hookServer, level: s.cli, dir: path.join(dir, '.kodact-guards'),
        log: (m) => logs.push(m), onStop: (m) => stops.push(m),
      });
      const args = ['-p', 'Do the task.', '--settings', guards.settingsFile!, '--model', 'small',
        '--output-format', 'json', '--allowedTools', (s.allowedTools ?? ['Read', 'Edit', 'Bash']).join(',')];
      const child = spawn(CLI!, args, { cwd: dir, env: { ...baseEnv, ...guards.env }, stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      child.stdout.on('data', (d) => (stdout += d));
      await new Promise<void>((r) => {
        const t = setTimeout(() => { child.kill(); r(); }, 80_000);
        child.on('close', () => { clearTimeout(t); r(); });
      });
      let result: any;
      try { result = JSON.parse(stdout); } catch { result = undefined; }
      return { dir, requests, messages: [] as any[], logs, truncations, stops, result };
    }

    const { query } = await import('@anthropic-ai/claude-agent-sdk');
    const messages: any[] = [];
    try {
      for await (const m of query({
        prompt: 'Do the task.',
        options: {
          cwd: dir,
          pathToClaudeCodeExecutable: CLI,
          model: 'small',
          maxTurns: s.maxTurns ?? 10,
          settingSources: [],
          allowedTools: s.allowedTools ?? ['Read', 'Edit', 'Bash'],
          hooks: s.hooks as any,
          env: baseEnv,
        },
      })) messages.push(m);
    } catch {
      // A turn that ends on an error result throws at the end; the messages
      // collected so far are what the assertions look at.
    }
    return { dir, requests, messages, logs, truncations, stops: [] as string[], result: messages.find((m) => m.type === 'result') };
  }

  /** The guard hooks wired as SDK callbacks, the way `ClaudeSdkService` wires them. */
  function sdkHooks(guards: ReturnType<typeof createGuardHooks>) {
    const one = (fn: (i: any) => Promise<any>) => [{ hooks: [fn] }];
    return {
      PreToolUse: one((i) => guards.preToolUse(i)),
      UserPromptSubmit: one((i) => guards.userPromptSubmit(i)),
      SessionStart: one((i) => guards.sessionStart(i)),
      Stop: one((i) => guards.stop(i)),
      PostToolUseFailure: one((i) => guards.postToolUseFailure(i)),
      PostToolUse: [
        { hooks: [async (i: any) => guards.postToolUseRecord(i)] },
        { hooks: [async (i: any) => guards.postToolUseLoop(i)] },
      ],
    };
  }

  /** Every transcript row the CLI wrote under the run's home. */
  function transcriptRows(dir: string): any[] {
    const projects = path.join(dir, '.claude', 'projects');
    if (!fs.existsSync(projects)) return [];
    const rows: any[] = [];
    for (const p of fs.readdirSync(projects)) {
      for (const f of fs.readdirSync(path.join(projects, p))) {
        if (!f.endsWith('.jsonl')) continue;
        for (const line of fs.readFileSync(path.join(projects, p, f), 'utf8').split('\n')) {
          if (line.trim()) rows.push(JSON.parse(line));
        }
      }
    }
    return rows;
  }

  it('runs a tool call the model wrote as text, with its name and argument repaired', async () => {
    const out = await run({
      reply: (n) => n === 0
        ? { text: `I'll write it.\n<tool_call>\n{"name": "bash", "arguments": {"cmd": "echo ok > marker.txt"}}\n</tool_call>` }
        : { text: 'Done.' },
      allowedTools: ['Bash'],
    });
    expect(fs.readFileSync(path.join(out.dir, 'marker.txt'), 'utf8').trim()).toBe('ok');
    expect(out.logs.some((l) => l.includes('recovered 1 tool call(s)'))).toBe(true);
    expect(out.logs.some((l) => l.includes('renamed argument "cmd" to "command"'))).toBe(true);
  }, 90_000);

  it('warns a model that repeats itself, then ends the turn', async () => {
    const guard = new LoopGuard();
    const verdicts: string[] = [];
    let file = '';
    const out = await run({
      setup: (dir) => { file = path.join(dir, 'a.txt'); fs.writeFileSync(file, 'hello\n'); },
      reply: () => ({ call: { name: 'Read', args: { file_path: file } } }),
      allowedTools: ['Read'],
      hooks: {
        PostToolUse: [{
          hooks: [async (i: any) => {
            const v = guard.record(i.session_id, 'strict', i.tool_name, i.tool_input, toolResponseText(i.tool_response));
            verdicts.push(v.action);
            if (v.action === 'stop') return { continue: false, stopReason: v.message };
            if (v.action === 'nudge') return { continue: true, hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: v.message } };
            return { continue: true };
          }],
        }],
      },
    });
    expect(verdicts).toContain('nudge');
    expect(verdicts.at(-1)).toBe('stop');
    expect(out.requests.length).toBeLessThanOrEqual(8);
    expect(JSON.stringify(out.requests.map((r) => r.messages))).toContain('Potential loop detected');
  }, 90_000);

  it('makes the model answer for a claim no tool call backs', async () => {
    const gate = new StopGate();
    const out = await run({
      reply: (n) => ({ text: n === 0 ? 'Done: I updated `src/config.ts` and the tests pass.' : 'Correction: I changed nothing yet.' }),
      hooks: {
        UserPromptSubmit: [{ hooks: [async (i: any) => { gate.beginTurn(i.session_id); return { continue: true }; }] }],
        Stop: [{
          hooks: [async (i: any) => {
            const feedback = gate.onStop(i.session_id, 'strict', i.last_assistant_message, i.stop_hook_active);
            return feedback
              ? { continue: true, hookSpecificOutput: { hookEventName: 'Stop', additionalContext: feedback } }
              : { continue: true };
          }],
        }],
      },
    });
    expect(out.requests).toHaveLength(2);
    expect(JSON.stringify(out.requests[1].messages)).toContain('Before you finish');
    expect(out.result?.result).toMatch(/Correction/);
  }, 90_000);

  it('adds the fix to an Edit whose old_string is not in the file', async () => {
    let file = '';
    const out = await run({
      setup: (dir) => { file = path.join(dir, 'f.ts'); fs.writeFileSync(file, 'function f() {\n    return 1;\n}\n'); },
      reply: (n) => {
        if (n === 0) return { call: { name: 'Read', args: { file_path: file } } };
        // Not in the file: line 2 returns 1. (A tab-for-spaces mismatch alone
        // is not a failure on kodact: its Edit re-indents and succeeds.)
        if (n === 1) return { call: { name: 'Edit', args: { file_path: file, old_string: '    return 7;', new_string: '    return 2;' } } };
        return { text: 'Stopping.' };
      },
    });
    const toolResults = JSON.stringify(out.requests.at(-1)?.messages ?? []);
    expect(toolResults).toContain('old_string must match the file exactly');
    // The relay's pointer, or kodact's own ("Closest match, lines 2-2").
    expect(toolResults).toMatch(/(near|at) line 2|Closest match, lines 2-2/);
  }, 90_000);

  it('48a: a Write cut off by the token limit is not run, and the model is told why', async () => {
    let file = '';
    const original = 'export const keep = 1;\nexport const also = 2;\n';
    const out = await run({
      setup: (dir) => { file = path.join(dir, 'big.ts'); fs.writeFileSync(file, original); },
      reply: (n) => {
        if (n === 0) return { call: { name: 'Read', args: { file_path: file } } };
        if (n === 1) {
          const raw = JSON.stringify({ file_path: file, content: 'line1\nline2 that never finish' }).slice(0, -10);
          return { call: { name: 'Write', args: {}, raw }, finish: 'length' };
        }
        return { text: 'Stopping.' };
      },
      allowedTools: ['Read', 'Write'],
    });
    expect(fs.readFileSync(file, 'utf8')).toBe(original);
    const results = JSON.stringify(out.requests.at(-1)?.messages ?? []);
    expect(results).toContain('nothing was written to');
    expect(results).toContain('cut off by the output token limit');
    expect(out.logs.some((l) => l.includes('arguments were cut off; kept 1 complete field(s)'))).toBe(true);
  }, 90_000);

  it('48b Alpha on a standard profile: rules on the first message, a loop note, a claim challenge, all marked in the transcript', async () => {
    let file = '';
    const notes: string[] = [];
    const guards = createGuardHooks({
      level: () => 'standard',
      alpha: () => true,
      log: () => {},
      onStop: () => {},
      onNote: (kind) => notes.push(kind),
      alphaRules: () => 'ALPHA-RULES-E2E-MARKER: follow the Alpha rules.',
      alphaRulesOff: 'Alpha mode is off.',
      state: { loop: new LoopGuard(), repeat: new RepeatGuard(), hints: new FailureHints(), gate: new StopGate() },
    });
    const out = await run({
      setup: (dir) => { file = path.join(dir, 'a.txt'); fs.writeFileSync(file, 'hello\n'); },
      reply: (n) => {
        // The CLI dedups the 2nd Read and the repeat guard refuses the 3rd;
        // the refusals repeated are the loop.
        if (n < 6) return { call: { name: 'Read', args: { file_path: file } } };
        if (n === 6) return { text: 'Done: I updated `src/config.ts` and the tests pass.' };
        return { text: 'Correction: I changed nothing yet.' };
      },
      allowedTools: ['Read'],
      hooks: sdkHooks(guards),
    });
    // UserPromptSubmit additionalContext reaches the model with the first message.
    expect(JSON.stringify(out.requests[0].messages)).toContain('ALPHA-RULES-E2E-MARKER: follow the Alpha rules.');
    const all = JSON.stringify(out.requests.map((r) => r.messages));
    expect(all).toContain('[KodAct check: loop — not a user message] Potential loop detected');
    expect(all).toContain('[KodAct check: claim — not a user message] Before you finish');
    expect(notes).toEqual(['loop', 'claim']);
    expect(out.result?.result).toMatch(/Correction/);

    // How the transcript records each hook's context (the reload format).
    const rows = transcriptRows(out.dir);
    const marked = rows.filter((r) => JSON.stringify(r).includes('[KodAct check:'));
    const shapes = marked.map((r) => `${r.type}:${r.attachment?.type ?? r.subtype ?? ''}:${r.isMeta ? 'meta' : ''}`);
    // eslint-disable-next-line no-console
    console.log('[48b] transcript rows carrying a KodAct marker:', shapes);
    // Measured on 2.1.274: the Stop hook's context is an attachment of type
    // hook_additional_context (content: string[]); a loop nudge riding on a
    // refusal is inside the refused call's tool_result.
    expect(rows.some((r) => r.type === 'attachment' && r.attachment?.type === 'hook_additional_context'
      && Array.isArray(r.attachment.content) && r.attachment.content[0].startsWith('[KodAct check: claim'))).toBe(true);
    expect(rows.some((r) => r.type === 'user' && JSON.stringify(r.message?.content).includes('[KodAct check: loop'))).toBe(true);
  }, 90_000);

  it('48b which unit maxTurns counts: model turns, not calls (parallel calls count once)', async () => {
    let dir = '';
    let n = 0;
    const out = await run({
      setup: (d) => { dir = d; },
      // Every request answers with three parallel Bash calls (fresh output each
      // time, so nothing dedups or repeats); never a final answer.
      reply: () => {
        n++;
        return { calls: [0, 1, 2].map((i) => ({ name: 'Bash', args: { command: `echo r${n}c${i} > ${path.join(dir, `f${n}_${i}.txt`)}` } })) };
      },
      allowedTools: ['Bash'],
      maxTurns: 3,
    });
    expect(out.result?.subtype).toBe('error_max_turns');
    // eslint-disable-next-line no-console
    console.log(`[48b] maxTurns 3, 3 parallel calls per request: ${out.requests.length} model requests, num_turns ${out.result?.num_turns}`);
    // Counting calls would stop after the first request (3 calls); model turns allow three.
    expect(out.requests.length).toBe(3);
  }, 90_000);

  it('forced tool mode: the ExitTool answer is the result', async () => {
    const out = await run({
      reply: (_n, body) => {
        expect(body.tool_choice).toBe('required');
        return { call: { name: 'ExitTool', args: { response: 'Answered through ExitTool.' } } };
      },
      capabilities: { forceToolUse: true },
    });
    expect(out.result?.result).toBe('Answered through ExitTool.');
  }, 90_000);

  it('warns when the gateway reads only the start of the prompt', async () => {
    const out = await run({
      reply: () => ({ text: 'ok' }),
      // Well under half of what kodact sends (its system prompt and tools
      // alone): the check is conservative and fires only below half.
      promptTokens: () => 1024,
    });
    expect(out.truncations[0]).toMatch(/processed only 1,024 of about/);
  }, 90_000);

  // CLI mode ("Open KodAct in Terminal"): the same guards, reached by the CLI's
  // own HTTP hooks through the KodAct SDK's hook server.
  it('CLI mode: warns a model that repeats itself, then ends the turn', async () => {
    let file = '';
    const out = await run({
      cli: 'strict',
      setup: (dir) => { file = path.join(dir, 'a.txt'); fs.writeFileSync(file, 'hello\n'); },
      reply: () => ({ call: { name: 'Read', args: { file_path: file } } }),
      allowedTools: ['Read'],
    });
    expect(JSON.stringify(out.requests.map((r) => r.messages))).toContain('Potential loop detected');
    expect(out.stops.length).toBe(1);
    expect(out.requests.length).toBeLessThanOrEqual(8);
  }, 90_000);

  it('CLI mode: makes the model answer for a claim no tool call backs', async () => {
    const out = await run({
      cli: 'strict',
      reply: (n) => ({ text: n === 0 ? 'Done: I updated `src/config.ts` and the tests pass.' : 'Correction: I changed nothing yet.' }),
    });
    expect(out.requests).toHaveLength(2);
    expect(JSON.stringify(out.requests[1].messages)).toContain('Before you finish');
    expect(out.result?.result).toMatch(/Correction/);
  }, 90_000);
});
