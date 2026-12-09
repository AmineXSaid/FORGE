/**
 * The CLI's health check: `kodact doctor --json`.
 *
 * Run at activation and from "KodAct: Check CLI health", with the binary and
 * the environment a session runs with (`getClaudeBinary()`), so it checks the
 * endpoint, the key and the MCP servers the session will actually use -- not
 * the extension host's own environment. The answer is
 * `{version, entrypoint, ok, checks: [{name, status: ok|note|fail, detail}]}`;
 * each check becomes one line in the output channel.
 *
 * This is advisory only: it never blocks activation and never throws.
 */
import { execFile as nodeExecFile } from 'node:child_process';
import { claudeCommand, type ClaudeBinary } from './permissionRules';

export interface DoctorCheck {
  name: string;
  status: 'ok' | 'note' | 'fail';
  detail: string;
}

export interface DoctorResult {
  ok: boolean;
  version?: string;
  checks?: DoctorCheck[];
  output: string;
  error?: string;
}

const TIMEOUT_MS = 15_000;

export type DoctorExec = (
  command: string,
  args: string[],
  options: { env: Record<string, string | undefined>; timeout: number; windowsHide: boolean; maxBuffer: number },
  callback: (error: (Error & { code?: unknown }) | null, stdout: unknown, stderr: unknown) => void,
) => unknown;

/** The doctor's answer, checked field by field; `undefined` when it is not one. */
export function parseDoctor(stdout: string): { version: string; ok: boolean; checks: DoctorCheck[] } | undefined {
  let v: unknown;
  try {
    v = JSON.parse(stdout);
  } catch {
    return undefined;
  }
  const d = v as { version?: unknown; ok?: unknown; checks?: unknown };
  if (!d || typeof d.version !== 'string' || typeof d.ok !== 'boolean' || !Array.isArray(d.checks)) return undefined;
  const checks = d.checks.flatMap((c: { name?: unknown; status?: unknown; detail?: unknown }) =>
    typeof c?.name === 'string' && (c.status === 'ok' || c.status === 'note' || c.status === 'fail')
      ? [{ name: c.name, status: c.status, detail: typeof c.detail === 'string' ? c.detail : '' } as DoctorCheck]
      : [],
  );
  return { version: d.version, ok: d.ok, checks };
}

/** One line per check, as `kodact doctor` prints them. */
export function formatDoctor(version: string, checks: readonly DoctorCheck[]): string {
  const mark = { ok: 'ok  ', note: 'note', fail: 'FAIL' } as const;
  return [`KodAct ${version}`, ...checks.map((c) => `${mark[c.status]} ${c.name.padEnd(12)} ${c.detail}`)].join('\n');
}

/** Run `kodact doctor --json` with the session's binary and environment. */
export async function runDoctor(
  binary: ClaudeBinary,
  exec: DoctorExec = nodeExecFile as unknown as DoctorExec,
): Promise<DoctorResult> {
  try {
    const { command, args } = claudeCommand(binary, ['doctor', '--json']);
    const { stdout, stderr, spawnError } = await new Promise<{ stdout: string; stderr: string; spawnError?: Error }>(
      (resolve) => {
        exec(
          command,
          args,
          { env: { ...process.env, ...binary.env }, timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 1024 * 1024 },
          (err, out, errOut) =>
            resolve({
              stdout: typeof out === 'string' ? out : String(out ?? ''),
              stderr: typeof errOut === 'string' ? errOut : String(errOut ?? ''),
              // A failed check exits non-zero with its JSON on stdout; only a
              // failure to start is an error here.
              ...(err && typeof err.code !== 'number' && { spawnError: err }),
            }),
        );
      },
    );
    if (spawnError) throw spawnError;
    const parsed = parseDoctor(stdout);
    if (!parsed) {
      return {
        ok: false,
        output: `${stdout}${stderr}`.trim(),
        error: 'kodact doctor did not answer with JSON: this kodact is older than the extension; update it.',
      };
    }
    return { ok: parsed.ok, version: parsed.version, checks: parsed.checks, output: formatDoctor(parsed.version, parsed.checks) };
  } catch (e) {
    return { ok: false, output: '', error: e instanceof Error ? e.message : String(e) };
  }
}
