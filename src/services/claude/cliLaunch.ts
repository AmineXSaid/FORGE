/**
 * Which `kodact` binary KodAct spawns, and the environment it gets.
 *
 * The Agent SDK starts whatever `pathToClaudeCodeExecutable` names and talks
 * stream-json to it. KodAct points that at the `kodact` CLI, which accepts the
 * SDK's launch line and control protocol. It is found, in order: the
 * `kodact.kodactPath` setting, a binary bundled under resources/ (the release
 * layout), then `kodact` on PATH. There is no other backend.
 *
 * Kept free of `vscode` so the build script and the specs can import it.
 */
import { execSync } from 'node:child_process';
import { accessSync, chmodSync, constants as fsConstants, existsSync } from 'node:fs';
import * as path from 'node:path';

export interface ClaudeBinaryHost {
  platform: NodeJS.Platform | string;
  arch: string;
  /** Resolve a path relative to the extension root (`ExtensionContext.asAbsolutePath`). */
  asAbsolutePath(relativePath: string): string;
  exists(absolutePath: string): boolean;
  isMusl(): boolean;
  /** `kodact.kodactPath`, when the user set one. */
  configuredPath?: string;
  /** The directories of PATH, in order. */
  pathDirs?: string[];
}

/** An error carrying the official host's `errorClass` (`Rh0`). */
export class ClaudeBinaryError extends Error {
  constructor(message: string, readonly errorClass: string) {
    super(message);
    this.name = 'ClaudeBinaryError';
  }
}

/** The file name of the KodAct CLI on a platform. */
export function kodactBinaryName(platform: string = process.platform): string {
  return platform === 'win32' ? 'kodact.exe' : 'kodact';
}

/** The official `jh0`: a musl libc on Linux (the loader files, else `ldd /bin/ls`). */
export function isMuslLinux(platform: string = process.platform): boolean {
  if (platform !== 'linux') return false;
  try {
    if (existsSync('/lib/libc.musl-x86_64.so.1') || existsSync('/lib/libc.musl-aarch64.so.1')) return true;
    const out = execSync('ldd /bin/ls 2>/dev/null', {
      env: process.env,
      maxBuffer: 1e6,
      timeout: 20000,
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
    });
    return out.includes('musl');
  } catch {
    return false;
  }
}

/** PATH split the way the platform splits it. */
export function pathDirectories(value: string | undefined = process.env.PATH, platform: string = process.platform): string[] {
  return (value ?? '').split(platform === 'win32' ? ';' : ':').filter(Boolean);
}

/**
 * The `kodact` binary, in this order:
 *   the `kodact.kodactPath` setting (used as given: a wrong path is an error, not a fallback)
 *   resources/native-binaries/<platform>-<arch>[-musl]/kodact[.exe]
 *   resources/native-binaries/win32-x64/kodact.exe      (win32-arm64 only)
 *   resources/native-binary/kodact[.exe]
 *   kodact[.exe] on PATH
 */
export function findClaudeBinary(host: ClaudeBinaryHost): string | undefined {
  const configured = host.configuredPath?.trim();
  if (configured) return host.exists(configured) ? configured : undefined;

  const binary = kodactBinaryName(host.platform);
  const archDir = host.isMusl() ? `${host.arch}-musl` : host.arch;

  const exact = host.asAbsolutePath(path.join('resources', 'native-binaries', `${host.platform}-${archDir}`, binary));
  if (host.exists(exact)) return exact;

  if (host.platform === 'win32' && host.arch === 'arm64') {
    const x64 = host.asAbsolutePath(path.join('resources', 'native-binaries', 'win32-x64', binary));
    if (host.exists(x64)) return x64;
  }

  const single = host.asAbsolutePath(path.join('resources', 'native-binary', binary));
  if (host.exists(single)) return single;

  const join = host.platform === 'win32' ? path.win32.join : path.posix.join;
  for (const dir of host.pathDirs ?? []) {
    const onPath = join(dir, binary);
    if (host.exists(onPath)) return onPath;
  }

  return undefined;
}

/**
 * Make a bundled binary executable, if it is not already. One VSIX serves
 * Windows and Linux; packaged on Windows, it carries no Unix execute bit, and
 * VS Code installs the file with the mode the archive gives it, so on Linux
 * the first launch would fail with EACCES. Nothing to do on Windows, or when
 * the bit is there (the usual case). Returns whether it changed anything.
 */
export function ensureExecutable(
  file: string,
  platform: string = process.platform,
  ops: { canExecute(file: string): boolean; makeExecutable(file: string): void } = {
    canExecute: (f) => {
      try {
        accessSync(f, fsConstants.X_OK);
        return true;
      } catch {
        return false;
      }
    },
    makeExecutable: (f) => chmodSync(f, 0o755),
  },
): boolean {
  if (platform === 'win32' || ops.canExecute(file)) return false;
  ops.makeExecutable(file);
  return true;
}

/** The binary, or a `kodact_not_found` error saying how to get one. */
export function resolveClaudeExecutable(host: ClaudeBinaryHost): string {
  const found = findClaudeBinary(host);
  if (found) return found;
  const configured = host.configuredPath?.trim();
  throw new ClaudeBinaryError(
    configured
      ? `KodAct CLI not found at ${configured} (kodact.kodactPath).`
      : `KodAct CLI not found: no bundled ${kodactBinaryName(host.platform)} for ${host.platform}-${host.arch}, and none on PATH.`,
    'kodact_not_found',
  );
}

/** How to get the CLI, for messages that report it missing. */
export const KODACT_INSTALL_HINT =
  'Install it with `cargo install --git https://github.com/AmineXSaid/KodAct kodact-cli`, or set kodact.kodactPath to the binary.';

/**
 * The variables the official host (`l3`) sets on the CLI environment before the
 * user's own `environmentVariables`:
 * - `MCP_CONNECTION_NONBLOCKING`: MCP servers connect in the background (the
 *   SDK default since 0.3.142, set explicitly by the official host);
 * - `CLAUDE_CODE_ENABLE_TASKS=0`: keep `TodoWrite`. SDK sessions switched to the
 *   Task tools in 0.3.142, and the transcript's todo list reads `TodoWrite`.
 */
export const OFFICIAL_CLI_ENV_DEFAULTS: Readonly<Record<string, string>> = Object.freeze({
  MCP_CONNECTION_NONBLOCKING: 'true',
  CLAUDE_CODE_ENABLE_TASKS: '0',
});

/**
 * The entrypoint the official host (`l3`) stamps on the CLI environment, *after*
 * the user's own `environmentVariables`, so it cannot be overridden.
 *
 * It is not cosmetic. The CLI only sends `unavailable_models` in its initialize
 * response when `CLAUDE_CODE_ENTRYPOINT` is on its allowlist, which is exactly
 * `["claude-vscode"]` in CLI 2.1.274 (`UNAVAILABLE_MODELS_HOST_ENTRYPOINTS`).
 * Without it the SDK fills in `sdk-ts` and the picker's greyed rows never arrive.
 */
export const OFFICIAL_CLI_ENTRYPOINT = 'claude-vscode';

/** The last step of the official `l3`: the entrypoint wins over everything before it. */
export function withOfficialEntrypoint(env: Record<string, string>): Record<string, string> {
  return { ...env, CLAUDE_CODE_ENTRYPOINT: OFFICIAL_CLI_ENTRYPOINT };
}

/**
 * The environment a CLI launch runs with: KodAct's launch defaults, the host's,
 * the official defaults, the endpoint's, and the user's own variables.
 *
 * The user's variables win over the host's and the defaults, but not over the
 * endpoint's relay keys (address, token, model). Those are one choice the user
 * made in the endpoint setup, and a leftover `ANTHROPIC_API_KEY` from an
 * Anthropic-direct setup used to replace the relay token, so every message
 * came back "KodAct relay: bad token". `shadowed` names the user variables that
 * lost, so the caller can say so in the log rather than drop them silently.
 */
export function mergeLaunchEnvironment(
  base: Record<string, string>,
  endpointEnv: Record<string, string>,
  customVars: Record<string, string>,
  kodactDefaults: Record<string, string> = {},
): { env: Record<string, string>; shadowed: string[] } {
  const shadowed = Object.keys(customVars).filter((key) => key in endpointEnv && customVars[key] !== endpointEnv[key]);
  return {
    // KodAct's own defaults (`ConfigurationService.kodactLaunchDefaults`) are the
    // lowest layer: they are only the names nothing else sets.
    env: withOfficialEntrypoint({ ...kodactDefaults, ...base, ...OFFICIAL_CLI_ENV_DEFAULTS, ...customVars, ...endpointEnv }),
    shadowed,
  };
}

/**
 * What the chat says when a launch fails or the CLI stops mid-turn.
 *
 * The webview shows this in its error banner, so it has to make sense to
 * someone who has never seen the output channel: a missing binary and a
 * platform KodAct does not ship for used to reach the chat as nothing at all
 * (production audit, 2026-09-24). Anything not recognised keeps its own text.
 */
/**
 * The platforms the one KodAct VSIX carries a `kodact` binary for, each in
 * `resources/native-binaries/<platform>-<arch>/` (the official layout, which
 * `findClaudeBinary` reads first). Linux is glibc: a musl Linux (Alpine) has
 * no binary here.
 */
export const RELEASE_TARGETS = ['win32-x64', 'linux-x64'] as const;
export type ReleaseTarget = (typeof RELEASE_TARGETS)[number];

/** A target's binary file name. */
export function releaseBinaryName(target: string): string {
  return kodactBinaryName(target.startsWith('win32-') ? 'win32' : 'linux');
}

/**
 * Why this platform is unsupported, or undefined on Windows x64 and Linux x64.
 * Shown once at activation, and by the chat's error banner when a launch fails
 * for want of a binary. A build for another target (a local `pnpm run build`)
 * can still carry a binary, so only the launch failure says it is missing.
 */
export function unsupportedPlatformMessage(
  platform: string = process.platform,
  arch: string = process.arch,
  { binaryMissing = false, musl }: { binaryMissing?: boolean; musl?: boolean } = {},
): string | undefined {
  // The Linux binary is glibc's: a musl Linux (Alpine) is not a release target.
  const onMusl = platform === 'linux' && (musl ?? isMuslLinux(platform));
  if (!onMusl && (RELEASE_TARGETS as readonly string[]).includes(`${platform}-${arch}`)) return undefined;
  const base = `KodAct runs on Windows x64 and Linux x64 (glibc). This VS Code is ${platform}-${arch}${onMusl ? ' on musl libc' : ''}`;
  return binaryMissing ? `${base}, and this build has no KodAct CLI for it. ${KODACT_INSTALL_HINT}` : `${base}, which is untested.`;
}

const MISSING_BINARY = `The KodAct CLI was not found. ${KODACT_INSTALL_HINT}`;

export function describeLaunchError(
  error: unknown,
  platform: string = process.platform,
  arch: string = process.arch,
): string {
  const message = (error instanceof Error ? error.message : String(error ?? '')).replace(/^(\w*Error):\s*/, '').trim();
  if ((error instanceof ClaudeBinaryError && error.errorClass === 'kodact_not_found') || /^KodAct CLI not found\b/.test(message)) {
    return `${message.replace(/\.?$/, '.')} ${KODACT_INSTALL_HINT}`;
  }
  if ((error instanceof ClaudeBinaryError && error.errorClass === 'unsupported_platform') || /^Unsupported platform:/.test(message)) {
    // On a supported platform this error only means the bundled binary is
    // gone (a damaged install, or a musl Linux, which the Linux build does not
    // cover): say that, not "Unsupported platform: win32-x64" (found by the
    // end-to-end run, 2026-09-24).
    return unsupportedPlatformMessage(platform, arch, { binaryMissing: true }) ?? MISSING_BINARY;
  }
  // The SDK's own words when the path it was given is not there.
  const notFound = message.match(/^(?:Claude CLI not found at:|Claude Code (?:native binary|executable) not found at)\s*(.+?)(?:\. (?:Please|Is) .*)?$/);
  if (notFound || /\bspawn\b.*\bENOENT\b/.test(message)) {
    const where = notFound ? ` (${notFound[1].trim()})` : '';
    return `The KodAct CLI was not found${where}. ${KODACT_INSTALL_HINT}`;
  }
  const exited = message.match(/process exited with code (-?\d+)/i);
  if (exited) {
    const reason = stderrReason(message);
    const said = reason ? `: ${reason}${/[.!?]$/.test(reason) ? '' : '.'}` : '.';
    return `The KodAct CLI stopped unexpectedly (exit code ${exited[1]})${said} The KodAct output channel has the details.`;
  }
  const killed = message.match(/process terminated by signal (\w+)/i);
  if (killed) {
    return `The KodAct CLI was stopped by the system (${killed[1]}). The KodAct output channel has the details.`;
  }
  return message || 'The KodAct CLI stopped unexpectedly. The KodAct output channel has the details.';
}

/** A `--debug-to-stderr` line (`2026-09-24T18:24:36.605Z [DEBUG] …`) or a stack frame. */
const STDERR_NOISE = /^(?:\d{4}-\d\d-\d\dT\S+\s+)?\[(?:DEBUG|INFO|WARN|WARNING|ERROR|TRACE|VERBOSE)\]|^\s+at\s/;

/**
 * The CLI's own last word before it exited: the SDK appends the stderr tail to
 * its exit error (`… exited with code 1. stderr: <tail>`, `formatStderrTail`),
 * and the official shows that message whole. KodAct's stderr is mostly debug
 * log, so only the last line that is not one is kept, e.g. "--dangerously-skip-
 * permissions cannot be used with root/sudo privileges for security reasons"
 * or "error: unknown option '--foo'" from `kodact.cliArgs`. The tail's first
 * line can be cut mid-word (the SDK keeps the last N characters), so it is
 * only used when it is the only line.
 */
export function stderrReason(message: string): string | undefined {
  const at = message.indexOf('. stderr: ');
  if (at < 0) return undefined;
  const lines = message.slice(at + '. stderr: '.length).split(/\r?\n/);
  const candidates = (lines.length > 1 ? lines.slice(1) : lines)
    .filter((line) => !STDERR_NOISE.test(line))
    .map((line) => line.trim())
    .filter(Boolean);
  const last = candidates.at(-1);
  return last && last.length > 240 ? `${last.slice(0, 239)}…` : last;
}

/**
 * An abort: the SDK's `AbortError` ("Claude Code process aborted by user",
 * "Operation aborted"), which is what closing a query KodAct no longer needs
 * ends with. Not a failure to report.
 */
export function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  // The SDK's abort class does not set `name`, so its messages are matched too.
  return error.name === 'AbortError' || /^(Claude Code process aborted by user|Operation aborted|Connection aborted)/.test(error.message);
}
