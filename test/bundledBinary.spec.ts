/**
 * Phase 5 (F7): the `kodact` KodAct ships is checked when the extension
 * activates — a bundled binary against the `<binary>.sha256` the build wrote
 * beside it, and any binary's `--version` against `MIN_KODACT_VERSION`.
 *
 * The service test drives `ClaudeSdkService.verifyKodactBinary()`, what
 * `extension.ts` calls at activation, against a real `kodact` laid out the way
 * the VSIX lays it out.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
    MIN_KODACT_VERSION,
    checkKodactBinary,
    checksumFileOf,
    compareVersions,
    parseKodactVersion,
    sha256Of,
} from '../src/services/backend/bundledBinary';
import { ClaudeSdkService } from '../src/services/backend/ClaudeSdkService';
import { releaseBinaryName } from '../src/services/backend/cliLaunch';
import { KODACT_CLI } from './kodactCli';

describe('versions', () => {
    it('compares major.minor.patch numerically', () => {
        expect(compareVersions('0.1.0', '0.1.0')).toBe(0);
        expect(compareVersions('0.10.0', '0.9.9')).toBe(1);
        expect(compareVersions('0.0.9', '0.1.0')).toBe(-1);
        expect(compareVersions('1.0.0-rc.1', '1.0.0')).toBe(0);
    });

    it('reads the version kodact --version prints', () => {
        expect(parseKodactVersion('kodact 0.1.0 (KodAct)\n')).toBe('0.1.0');
        expect(parseKodactVersion('kodact v2.3.4-beta.1')).toBe('2.3.4-beta.1');
        expect(parseKodactVersion('claude 2.0.76 (Claude Code)')).toBeUndefined();
    });
});

describe('checkKodactBinary', () => {
    const deps = (over: Partial<Parameters<typeof checkKodactBinary>[1]> = {}) => ({
        version: async () => `kodact ${MIN_KODACT_VERSION} (KodAct)`,
        sha256: async () => 'a'.repeat(64),
        expected: () => 'a'.repeat(64) as string | undefined,
        ...over,
    });

    it('passes a bundled binary that matches its checksum and is new enough', async () => {
        expect(await checkKodactBinary('/x/kodact', deps())).toEqual({ ok: true, version: MIN_KODACT_VERSION, bundled: true });
    });

    it('refuses a bundled binary whose bytes changed, before running it', async () => {
        const version = vi.fn(async () => 'kodact 9.9.9');
        const r = await checkKodactBinary('/x/kodact', deps({ sha256: async () => 'b'.repeat(64), version }));
        expect(r).toMatchObject({ ok: false, problem: 'checksum' });
        expect(!r.ok && r.message).toMatch(/does not match its checksum.*Reinstall KodAct/);
        expect(version).not.toHaveBeenCalled();
    });

    it('checks only the version of a binary the user chose (no checksum beside it)', async () => {
        const sha256 = vi.fn(async () => 'x');
        expect(await checkKodactBinary('/usr/bin/kodact', deps({ expected: () => undefined, sha256 }))).toMatchObject({ ok: true, bundled: false });
        expect(sha256).not.toHaveBeenCalled();
    });

    it('refuses a kodact older than the minimum, and anything that is not kodact', async () => {
        const old = await checkKodactBinary('/usr/bin/kodact', deps({ expected: () => undefined, version: async () => 'kodact 0.0.1' }));
        expect(old).toMatchObject({ ok: false, problem: 'version', version: '0.0.1' });
        expect(!old.ok && old.message).toMatch(new RegExp(`older than ${MIN_KODACT_VERSION}.*kodact\\.kodactPath`));
        const other = await checkKodactBinary('/usr/bin/claude', deps({ expected: () => undefined, version: async () => '2.0.76 (Claude Code)' }));
        expect(other).toMatchObject({ ok: false, problem: 'version' });
    });

    it('says when the binary does not run at all', async () => {
        const r = await checkKodactBinary('/x/kodact', deps({ version: async () => { throw new Error('spawn EACCES'); } }));
        expect(r).toMatchObject({ ok: false, problem: 'unrunnable' });
    });
});

const target = `${process.platform}-${process.arch}`;
const canRun = !!KODACT_CLI && (target === 'linux-x64' || target === 'win32-x64');

describe.skipIf(!canRun)('at activation, against a real kodact laid out as the VSIX lays it out', () => {
    let root: string;
    let binary: string;

    beforeAll(async () => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'kodact-ext-'));
        binary = path.join(root, 'resources', 'native-binaries', target, releaseBinaryName(target));
        fs.mkdirSync(path.dirname(binary), { recursive: true });
        fs.copyFileSync(KODACT_CLI!, binary);
        fs.chmodSync(binary, 0o755);
        fs.writeFileSync(checksumFileOf(binary), `${await sha256Of(binary)}  ${path.basename(binary)}\n`);
    });
    afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

    function service() {
        const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), trace: vi.fn() };
        const s = new (ClaudeSdkService as any)(
            { asAbsolutePath: (p: string) => path.join(root, p), extensionPath: root, globalState: { get: () => undefined } },
            log,
            {},
            {},
            {},
            {},
        );
        return { s, log };
    }

    it('finds the bundled binary, matches its checksum and reads its version', async () => {
        const { s, log } = service();
        const check = await s.verifyKodactBinary();
        expect(check).toMatchObject({ ok: true, bundled: true });
        expect(compareVersions(check.version, MIN_KODACT_VERSION)).toBeGreaterThanOrEqual(0);
        expect(log.info).toHaveBeenCalledWith(expect.stringContaining('(bundled, checksum ok)'));
    });

    it('refuses it once its bytes no longer match, and says so in the log', async () => {
        const sumFile = checksumFileOf(binary);
        const good = fs.readFileSync(sumFile, 'utf8');
        fs.writeFileSync(sumFile, `${createHash('sha256').update('something else').digest('hex')}  kodact\n`);
        try {
            const { s, log } = service();
            expect(await s.verifyKodactBinary()).toMatchObject({ ok: false, problem: 'checksum' });
            expect(log.error).toHaveBeenCalledWith(expect.stringMatching(/does not match its checksum/));
        } finally {
            fs.writeFileSync(sumFile, good);
        }
    });
});
