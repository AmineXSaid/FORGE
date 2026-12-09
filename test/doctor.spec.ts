/**
 * F5/K8: the health check runs `kodact doctor --json` with the session's binary
 * and environment, and reports each check.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatDoctor, parseDoctor, runDoctor, type DoctorExec } from '../src/services/backend/doctor';
import { KODACT_CLI } from './kodactCli';

const ANSWER = {
  version: '0.1.0',
  entrypoint: 'kodact-vscode',
  ok: false,
  checks: [
    { name: 'endpoint', status: 'ok', detail: 'http://127.0.0.1:5555' },
    { name: 'credentials', status: 'fail', detail: 'no key' },
    { name: 'mcp', status: 'note', detail: 'docs (needs approval)' },
  ],
};

function exec(stdout: string, code?: number | string) {
  const calls: { command: string; args: string[]; env: Record<string, string | undefined> }[] = [];
  const run: DoctorExec = (command, args, options, callback) => {
    calls.push({ command, args, env: options.env });
    callback(code === undefined ? null : Object.assign(new Error('x'), { code }), stdout, '');
    return undefined;
  };
  return { run, calls };
}

const binary = { pathToClaudeCodeExecutable: '/bin/kodact', executableArgs: [], env: { KODACT_BASE_URL: 'http://relay' } };

describe('runDoctor', () => {
  it('runs `doctor --json` with the session environment, and reports each check', async () => {
    const { run, calls } = exec(JSON.stringify(ANSWER), 3);
    const result = await runDoctor(binary, run);
    expect(calls[0]).toMatchObject({ command: '/bin/kodact', args: ['doctor', '--json'] });
    expect(calls[0]!.env.KODACT_BASE_URL).toBe('http://relay');
    // A failed check exits 3 with its JSON: a result, not an error.
    expect(result).toMatchObject({ ok: false, version: '0.1.0' });
    expect(result.error).toBeUndefined();
    expect(result.checks?.map((c) => c.status)).toEqual(['ok', 'fail', 'note']);
    expect(result.output.split('\n')).toEqual([
      'KodAct 0.1.0',
      'ok   endpoint     http://127.0.0.1:5555',
      'FAIL credentials  no key',
      'note mcp          docs (needs approval)',
    ]);
  });

  it('says so when the CLI is too old to answer in JSON, and when it cannot start', async () => {
    const old = await runDoctor(binary, exec('KodAct 0.0.9\nok   settings').run);
    expect(old.ok).toBe(false);
    expect(old.error).toMatch(/older than the extension/);
    const missing = await runDoctor(binary, exec('', 'ENOENT').run);
    expect(missing).toMatchObject({ ok: false, error: 'x' });
  });

  it('drops a check it cannot read, and refuses an answer without the required fields', () => {
    expect(parseDoctor('{"version":"1","ok":true,"checks":[{"name":"a","status":"weird"},{"name":"b","status":"ok"}]}')?.checks).toEqual([
      { name: 'b', status: 'ok', detail: '' },
    ]);
    expect(parseDoctor('{"ok":true,"checks":[]}')).toBeUndefined();
    expect(formatDoctor('1', [])).toBe('KodAct 1');
  });
});

describe.skipIf(!KODACT_CLI)('runDoctor against the real CLI', () => {
  it('reports its version, the endpoint, the key and the MCP servers', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kodact-doctor-'));
    try {
      fs.writeFileSync(path.join(home, 'settings.json'), '{"mcpServers":{"notes":{"command":"echo"}}}');
      const result = await runDoctor({
        pathToClaudeCodeExecutable: KODACT_CLI!,
        executableArgs: [],
        env: { KODACT_HOME: home, KODACT_BASE_URL: 'http://127.0.0.1:9', KODACT_API_KEY: 'k', KODACT_ENTRYPOINT: 'kodact-vscode' },
      });
      expect(result.error).toBeUndefined();
      expect(result.version).toMatch(/^\d+\.\d+\.\d+/);
      const names = result.checks!.map((c) => c.name);
      for (const n of ['endpoint', 'credentials', 'mcp']) expect(names).toContain(n);
      expect(result.checks!.find((c) => c.name === 'mcp')!.detail).toContain('notes');
      expect(result.checks!.find((c) => c.name === 'endpoint')!.detail).toContain('127.0.0.1:9');
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});
