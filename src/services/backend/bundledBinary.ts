/**
 * What KodAct checks about its `kodact` binary when it activates (phase 5, F7).
 *
 * - **Checksum.** The build writes `<binary>.sha256` beside every `kodact` it
 *   bundles (esbuild.ts). A bundled binary whose bytes no longer match it was
 *   damaged or replaced after install, and is refused, with "reinstall KodAct"
 *   as the fix. A binary without that file (the `kodact.kodactPath` setting,
 *   one on PATH, a dev build) is the user's own, and only its version is checked.
 * - **Minimum version.** The extension speaks to `kodact` over the protocol and
 *   subcommands it gained in its own phases (`sessions --json`,
 *   `doctor --json`, the SDK control requests). `kodact --version` must report
 *   at least `MIN_KODACT_VERSION`, or the user is told to update it.
 *
 * Kept free of `vscode` so the spec drives it against real files.
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';

/** The oldest `kodact` this extension works with. */
export const MIN_KODACT_VERSION = '0.1.0';

/** The checksum file the build writes beside a bundled binary. */
export const checksumFileOf = (binary: string): string => `${binary}.sha256`;

/** `a` compared with `b`, by numeric `major.minor.patch` (a pre-release tag is ignored). */
export function compareVersions(a: string, b: string): number {
    const parts = (v: string) => v.split(/[-+]/)[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
    const [x, y] = [parts(a), parts(b)];
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const d = (x[i] ?? 0) - (y[i] ?? 0);
        if (d) return Math.sign(d);
    }
    return 0;
}

/** The version in `kodact --version` output (`kodact 0.1.0 (KodAct)`). */
export function parseKodactVersion(stdout: string): string | undefined {
    return /\bkodact\s+v?(\d+\.\d+\.\d+(?:[-+][\w.]+)?)/i.exec(stdout)?.[1];
}

/** The SHA-256 of a file, as lowercase hex. */
export function sha256Of(file: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const hash = createHash('sha256');
        createReadStream(file)
            .on('data', (chunk) => hash.update(chunk))
            .on('error', reject)
            .on('end', () => resolve(hash.digest('hex')));
    });
}

export type BinaryCheck =
    | { ok: true; version: string; bundled: boolean }
    | { ok: false; problem: 'checksum' | 'version' | 'unrunnable'; message: string; version?: string };

export interface BinaryCheckDeps {
    /** `kodact --version`'s stdout. */
    version(binary: string): Promise<string>;
    sha256(file: string): Promise<string>;
    /** The expected checksum beside a bundled binary, or undefined when there is none. */
    expected(binary: string): string | undefined;
}

const defaultDeps: BinaryCheckDeps = {
    version: (binary) =>
        new Promise((resolve, reject) =>
            execFile(binary, ['--version'], { timeout: 15_000, windowsHide: true }, (err, stdout) =>
                err ? reject(err) : resolve(String(stdout)),
            ),
        ),
    sha256: sha256Of,
    expected: (binary) => {
        const file = checksumFileOf(binary);
        if (!existsSync(file)) return undefined;
        return /^[0-9a-f]{64}/i.exec(readFileSync(file, 'utf8').trim())?.[0].toLowerCase();
    },
};

/** Check the binary KodAct is about to run: its checksum when bundled, then its version. */
export async function checkKodactBinary(binary: string, deps: BinaryCheckDeps = defaultDeps): Promise<BinaryCheck> {
    const expected = deps.expected(binary);
    if (expected) {
        const actual = await deps.sha256(binary);
        if (actual !== expected) {
            return {
                ok: false,
                problem: 'checksum',
                message: `The kodact binary bundled with KodAct (${binary}) does not match its checksum: it was damaged or replaced after install. Reinstall KodAct.`,
            };
        }
    }
    let output: string;
    try {
        output = await deps.version(binary);
    } catch (error) {
        return {
            ok: false,
            problem: 'unrunnable',
            message: `kodact at ${binary} did not run: ${error instanceof Error ? error.message : String(error)}`,
        };
    }
    const version = parseKodactVersion(output);
    if (!version || compareVersions(version, MIN_KODACT_VERSION) < 0) {
        return {
            ok: false,
            problem: 'version',
            ...(version && { version }),
            message: `kodact ${version ?? '(unknown version)'} at ${binary} is older than ${MIN_KODACT_VERSION}, the oldest this KodAct works with. ${
                expected ? 'Reinstall KodAct.' : 'Update it, or clear kodact.kodactPath to use the bundled one.'
            }`,
        };
    }
    return { ok: true, version, bundled: !!expected };
}
