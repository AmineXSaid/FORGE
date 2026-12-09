/**
 * What a launch puts in place for the small-model guards. The real
 * `ClaudeSdkService.query()` builds its options; the SDK's `query` is mocked
 * to capture them, so nothing is spawned.
 */
import * as path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const captured: any[] = [];
vi.mock('@anthropic-ai/claude-agent-sdk', () => ({
    query: vi.fn((args: any) => {
        captured.push(args.options);
        return { interrupt: async () => {} };
    }),
}));

import { ClaudeSdkService } from '../src/services/backend/ClaudeSdkService';
import { AsyncStream } from '../src/services/backend/transport/AsyncStream';

const ROOT = path.resolve(__dirname, '..');

function service(profile: Record<string, unknown> | undefined) {
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), trace: vi.fn() };
    const s = new (ClaudeSdkService as any)(
        { asAbsolutePath: (p: string) => path.join(ROOT, p), extensionPath: ROOT, globalState: { get: () => undefined } },
        log,
        { getEnvironmentVariables: async () => ({}), getExtensionConfig: async () => ({}) },
        { pathExists: async () => true, stat: async () => ({ size: 1 }), isExecutable: async () => true },
        {
            getStatus: () => ({ profile }),
            listProfiles: () => ({ profiles: profile ? [profile] : [] }),
            resolveActiveProfile: () => profile,
        },
        { getActiveSdkOptions: () => undefined },
    );
    vi.spyOn(s, 'getClaudeExecutablePath').mockResolvedValue('/tmp/claude-0/fakebin/claude');
    vi.spyOn(s, 'getMergedEnvironmentVariables').mockResolvedValue(
        profile ? { KODACT_BASE_URL: 'http://127.0.0.1:1/', KODACT_MODEL: 'm' } : {},
    );
    return s;
}

async function launch(profile: Record<string, unknown> | undefined) {
    captured.length = 0;
    await service(profile).query({
        inputStream: new AsyncStream(),
        resume: null,
        canUseTool: async () => ({ behavior: 'allow', updatedInput: {} }),
        model: null,
        cwd: ROOT,
        permissionMode: 'default',
    });
    return { options: captured[0] };
}

describe('guards at launch', () => {
    beforeEach(() => captured.splice(0));

    it('no profile: no small-model rules and no step cap', async () => {
        const { options } = await launch(undefined);
        expect(options.systemPrompt.append).not.toContain('# Working rules');
        expect(options.maxTurns).toBeUndefined();
    });

    it('strict (an endpoint profile): the small-model rules and maxTurns 60', async () => {
        const { options } = await launch({ name: 'gw', wire: 'openai', baseUrl: 'http://127.0.0.1:1/v1', model: 'm' });
        expect(options.systemPrompt.append).toContain('# Working rules');
        expect(options.maxTurns).toBe(60);
    });

    it('wires a SessionStart hook (resume)', async () => {
        const { options } = await launch(undefined);
        expect(options.hooks.SessionStart).toHaveLength(1);
    });
});
