/**
 * Tests for the `kodact` binary the extension spawns, and the environment
 * defaults it copies from the official host's `l3`.
 *
 * `kodact` is the only backend: a `claude` binary or the old cli.js must never
 * be picked, and a missing binary must fail with a message that says how to
 * get one.
 */
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import {
  ClaudeBinaryError,
  findClaudeBinary,
  isMuslLinux,
  resolveClaudeExecutable,
  KODACT_INSTALL_HINT,
  pathDirectories,
  type ClaudeBinaryHost,
} from '../src/services/backend/cliLaunch';

const ROOT = path.join('/ext');

function host(overrides: Partial<ClaudeBinaryHost> & { files?: string[] } = {}): ClaudeBinaryHost {
  const files = new Set((overrides.files ?? []).map((f) => path.join(ROOT, f)));
  return {
    platform: 'win32',
    arch: 'x64',
    asAbsolutePath: (relativePath) => path.join(ROOT, relativePath),
    exists: (absolutePath) => files.has(absolutePath),
    isMusl: () => false,
    ...overrides,
  };
}

const rel = (...parts: string[]) => path.join(...parts);

describe('findClaudeBinary (the kodact CLI)', () => {
  it('prefers resources/native-binaries/<platform>-<arch>', () => {
    const h = host({
      files: [rel('resources', 'native-binaries', 'win32-x64', 'kodact.exe'), rel('resources', 'native-binary', 'kodact.exe')],
    });
    expect(findClaudeBinary(h)).toBe(path.join(ROOT, 'resources', 'native-binaries', 'win32-x64', 'kodact.exe'));
  });

  it('falls back to resources/native-binary/kodact[.exe]', () => {
    expect(findClaudeBinary(host({ files: [rel('resources', 'native-binary', 'kodact.exe')] }))).toBe(
      path.join(ROOT, 'resources', 'native-binary', 'kodact.exe')
    );
    const linux = host({ platform: 'linux', files: [rel('resources', 'native-binary', 'kodact')] });
    expect(findClaudeBinary(linux)).toBe(path.join(ROOT, 'resources', 'native-binary', 'kodact'));
  });

  it('names the binary kodact.exe only on win32', () => {
    const darwin = host({ platform: 'darwin', arch: 'arm64', files: [rel('resources', 'native-binaries', 'darwin-arm64', 'kodact')] });
    expect(findClaudeBinary(darwin)).toBe(path.join(ROOT, 'resources', 'native-binaries', 'darwin-arm64', 'kodact'));
    const wrongName = host({ platform: 'darwin', arch: 'arm64', files: [rel('resources', 'native-binaries', 'darwin-arm64', 'kodact.exe')] });
    expect(findClaudeBinary(wrongName)).toBeUndefined();
  });

  it('adds -musl to the directory on a musl Linux, and does not use the glibc one', () => {
    const musl = host({
      platform: 'linux',
      isMusl: () => true,
      files: [rel('resources', 'native-binaries', 'linux-x64-musl', 'kodact'), rel('resources', 'native-binaries', 'linux-x64', 'kodact')],
    });
    expect(findClaudeBinary(musl)).toBe(path.join(ROOT, 'resources', 'native-binaries', 'linux-x64-musl', 'kodact'));
    const onlyGlibc = host({ platform: 'linux', isMusl: () => true, files: [rel('resources', 'native-binaries', 'linux-x64', 'kodact')] });
    expect(findClaudeBinary(onlyGlibc)).toBeUndefined();
  });

  it('runs the win32-x64 binary on win32-arm64 when there is no arm64 one', () => {
    const arm = host({ arch: 'arm64', files: [rel('resources', 'native-binaries', 'win32-x64', 'kodact.exe')] });
    expect(findClaudeBinary(arm)).toBe(path.join(ROOT, 'resources', 'native-binaries', 'win32-x64', 'kodact.exe'));
    const armLinux = host({ platform: 'linux', arch: 'arm64', files: [rel('resources', 'native-binaries', 'win32-x64', 'kodact.exe')] });
    expect(findClaudeBinary(armLinux)).toBeUndefined();
  });

  it('never picks a claude binary or the old bundled cli.js', () => {
    const h = host({
      files: [rel('resources', 'claude-code', 'cli.js'), rel('resources', 'native-binary', 'claude.exe'), rel('resources', 'native-binaries', 'win32-x64', 'claude.exe')],
      pathDirs: [path.join(ROOT, 'bin')],
    });
    expect(findClaudeBinary(h)).toBeUndefined();
  });

  it('uses kodact.kodactPath first, and only it when it is set', () => {
    const bundled = rel('resources', 'native-binary', 'kodact');
    const own = path.join(ROOT, 'own', 'kodact');
    const set = host({ platform: 'linux', files: [bundled, rel('own', 'kodact')], configuredPath: ` ${own} ` });
    expect(findClaudeBinary(set)).toBe(own);
    // A wrong path is an error, not a quiet switch to another CLI.
    const wrong = host({ platform: 'linux', files: [bundled], configuredPath: '/nowhere/kodact' });
    expect(findClaudeBinary(wrong)).toBeUndefined();
    const blank = host({ platform: 'linux', files: [bundled], configuredPath: '  ' });
    expect(findClaudeBinary(blank)).toBe(path.join(ROOT, bundled));
  });

  it('finds kodact on PATH after the bundled binary', () => {
    const bin = path.join(ROOT, 'bin');
    const onPath = host({ platform: 'linux', files: [rel('bin', 'kodact')], pathDirs: ['/usr/bin', bin] });
    expect(findClaudeBinary(onPath)).toBe(`${bin}/kodact`);
    const both = host({ platform: 'linux', files: [rel('bin', 'kodact'), rel('resources', 'native-binary', 'kodact')], pathDirs: [bin] });
    expect(findClaudeBinary(both)).toBe(path.join(ROOT, 'resources', 'native-binary', 'kodact'));
  });
});

describe('pathDirectories', () => {
  it('splits PATH the way the platform does', () => {
    expect(pathDirectories('/a:/b::/c', 'linux')).toEqual(['/a', '/b', '/c']);
    expect(pathDirectories('C:\\a;C:\\b', 'win32')).toEqual(['C:\\a', 'C:\\b']);
    expect(pathDirectories('', 'linux')).toEqual([]);
  });
});

describe('resolveClaudeExecutable', () => {
  it('returns the binary when one is there', () => {
    const h = host({ files: [rel('resources', 'native-binary', 'kodact.exe')] });
    expect(resolveClaudeExecutable(h)).toBe(path.join(ROOT, 'resources', 'native-binary', 'kodact.exe'));
  });

  it('throws kodact_not_found when none is there, even with cli.js present', () => {
    const h = host({ platform: 'freebsd', arch: 'x64', files: [rel('resources', 'claude-code', 'cli.js')] });
    let caught: unknown;
    try {
      resolveClaudeExecutable(h);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ClaudeBinaryError);
    expect((caught as ClaudeBinaryError).errorClass).toBe('kodact_not_found');
    expect((caught as Error).message).toBe('KodAct CLI not found: no bundled kodact for freebsd-x64, and none on PATH.');
  });

  it('names the setting when kodact.kodactPath points nowhere', () => {
    expect(() => resolveClaudeExecutable(host({ configuredPath: 'D:/tools/kodact.exe' }))).toThrow(
      'KodAct CLI not found at D:/tools/kodact.exe (kodact.kodactPath).',
    );
    expect(KODACT_INSTALL_HINT).toMatch(/kodact\.kodactPath/);
  });
});

describe('isMuslLinux (official jh0)', () => {
  it('is false off Linux without probing', () => {
    expect(isMuslLinux('win32')).toBe(false);
    expect(isMuslLinux('darwin')).toBe(false);
  });
});

describe('the launch environment', () => {
  it("sends none of the reference CLI's launch variables: kodact reads none of them", async () => {
    const { mergeLaunchEnvironment } = await import('../src/services/backend/cliLaunch');
    const { env } = mergeLaunchEnvironment({ PATH: '/bin' }, {}, {});
    for (const name of ['CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_ENABLE_TASKS', 'MCP_CONNECTION_NONBLOCKING']) {
      expect(env).not.toHaveProperty(name);
    }
  });
});

describe('ClaudeSdkService.checkCliHealth without a kodact binary', () => {
  it('reports kodact_not_found instead of throwing', async () => {
    // Nothing on PATH either, wherever the suite runs.
    const savedPath = process.env.PATH;
    process.env.PATH = '';
    try {
    const vscode = await import('vscode');
    const { InstantiationServiceBuilder } = await import('../src/di/instantiationServiceBuilder');
    const { registerServices } = await import('../src/services/serviceRegistry');
    const { IClaudeSdkService } = await import('../src/services/backend/ClaudeSdkService');
    const context = {
      extensionMode: vscode.ExtensionMode.Test,
      subscriptions: [],
      extensionPath: path.join(ROOT, 'no-such-extension'),
      asAbsolutePath: (p: string) => path.join(ROOT, 'no-such-extension', p),
      globalState: { get: () => undefined, update: () => Promise.resolve() },
      workspaceState: { get: () => undefined, update: () => Promise.resolve() },
    } as unknown as import('vscode').ExtensionContext;
    const builder = new InstantiationServiceBuilder();
    registerServices(builder, context);
    const result = await builder.seal().invokeFunction((accessor) => accessor.get(IClaudeSdkService).checkCliHealth());
    expect(result.ok).toBe(false);
    expect(result.error).toBe(`KodAct CLI not found: no bundled kodact for ${process.platform}-${process.arch}, and none on PATH.`);
    } finally {
      process.env.PATH = savedPath;
    }
    // Its own timeout, because the four dynamic imports above pull in the whole
    // service graph and `registerServices` instantiates it. Cold, that alone
    // exceeds vitest's 5s default; warm it takes milliseconds -- so on the
    // default this test failed or passed depending on whether another spec had
    // already loaded those modules, which made the whole suite roughly a
    // coin-flip. Nothing here is slow on purpose; only the import is.
  }, 60_000);
});

describe('the launch environment on an endpoint', () => {
  it('lets the endpoint`s relay keys win over a leftover custom variable, and names it', async () => {
    const { mergeLaunchEnvironment } = await import('../src/services/backend/cliLaunch');
    const { env, shadowed } = mergeLaunchEnvironment(
      { PATH: '/bin', ANTHROPIC_API_KEY: 'from-shell' },
      { ANTHROPIC_BASE_URL: 'http://127.0.0.1:5555', ANTHROPIC_API_KEY: 'relay-token', ANTHROPIC_MODEL: 'qwen3-coder' },
      { ANTHROPIC_API_KEY: 'sk-ant-old', ANTHROPIC_MODEL: 'claude-opus-5', MY_FLAG: '1' },
    );
    // A relay token replaced by an old key was "KodAct relay: bad token" on every message.
    expect(env.ANTHROPIC_API_KEY).toBe('relay-token');
    expect(env.ANTHROPIC_MODEL).toBe('qwen3-coder');
    expect(env.MY_FLAG).toBe('1');
    expect(env.PATH).toBe('/bin');
    expect(env.KODACT_ENTRYPOINT).toBe('kodact-vscode');
    expect(shadowed.sort()).toEqual(['ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL']);
  });

  it('still lets custom variables override the host', async () => {
    const { mergeLaunchEnvironment } = await import('../src/services/backend/cliLaunch');
    const { env, shadowed } = mergeLaunchEnvironment({ HTTP_PROXY: 'a' }, {}, { HTTP_PROXY: 'b', CLAUDE_CODE_ENABLE_TASKS: '1' });
    expect(env.HTTP_PROXY).toBe('b');
    expect(env.CLAUDE_CODE_ENABLE_TASKS).toBe('1');
    expect(shadowed).toEqual([]);
  });
});
