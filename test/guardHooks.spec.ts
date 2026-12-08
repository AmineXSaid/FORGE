/**
 * The guard hooks as one module (KodAct SDK): the methods the chat wires as SDK
 * callbacks, and `handle()`, which a terminal CLI reaches over HTTP.
 */
import { describe, expect, it, vi } from 'vitest';
import { createGuardHooks, merge, stepCapMessage } from '../src/kodact-sdk/guards/guardHooks';
import { LoopGuard, STRICT_MAX_TURNS } from '../src/kodact-sdk/guards/loopGuard';
import { RepeatGuard } from '../src/kodact-sdk/guards/repeatGuard';
import { FailureHints } from '../src/kodact-sdk/guards/failureHints';
import { StopGate } from '../src/kodact-sdk/guards/stopGate';
import type { GuardLevel } from '../src/kodact-sdk/guards/levels';
import { resolveGuardLevel } from '../src/kodact-sdk/guards/levels';

function setup(level: GuardLevel = 'strict', stepCap = false) {
    const onStop = vi.fn();
    const log = vi.fn();
    const hooks = createGuardHooks({
        level: () => level,
        log,
        onStop,
        stepCap,
        state: { loop: new LoopGuard(), repeat: new RepeatGuard(), hints: new FailureHints(), gate: new StopGate() },
    });
    return { hooks, onStop, log };
}

const read = { hook_event_name: 'PostToolUse', session_id: 's', tool_name: 'Read', tool_input: { file_path: '/a' }, tool_response: 'same text' };

describe('guard level', () => {
    it('is the profile`s own, else strict for OpenAI wire and standard otherwise', () => {
        expect(resolveGuardLevel({ guards: 'off', wire: 'openai' })).toBe('off');
        expect(resolveGuardLevel({ wire: 'openai' })).toBe('strict');
        expect(resolveGuardLevel({ wire: 'anthropic' })).toBe('standard');
        expect(resolveGuardLevel(undefined)).toBe('standard');
    });
});

describe('handle(): the hooks as one HTTP-reachable answer', () => {
    it('warns a model that repeats a step, then ends the turn and tells the host', async () => {
        const { hooks, onStop } = setup('strict');
        const outputs = [];
        for (let i = 0; i < 8; i++) {
            const out = await hooks.handle(read);
            outputs.push(out);
            if (out.continue === false) break;
        }
        const nudge = outputs.find((o) => (o.hookSpecificOutput as any)?.additionalContext?.includes('Potential loop detected'));
        expect(nudge).toBeDefined();
        const stop = outputs.at(-1)!;
        expect(stop.continue).toBe(false);
        expect(onStop).toHaveBeenCalledTimes(1);
    });

    it('refuses a call that failed the same way before, with the reason', async () => {
        const { hooks } = setup('strict');
        const call = { session_id: 's', tool_name: 'Read', tool_input: { file_path: '/missing' } };
        for (let i = 0; i < 2; i++) {
            await hooks.handle({ ...call, hook_event_name: 'PostToolUseFailure', error: 'File does not exist.' });
        }
        const pre = await hooks.handle({ ...call, hook_event_name: 'PreToolUse' });
        expect((pre.hookSpecificOutput as any)?.permissionDecision).toBe('deny');
        expect((pre.hookSpecificOutput as any)?.permissionDecisionReason).toBeTruthy();
    });

    it('sends an unbacked claim back once before the model may stop', async () => {
        const { hooks } = setup('strict');
        await hooks.handle({ hook_event_name: 'UserPromptSubmit', session_id: 's', source: 'user' });
        const out = await hooks.handle({
            hook_event_name: 'Stop', session_id: 's', stop_hook_active: false,
            last_assistant_message: 'Done: I updated `src/config.ts` and the tests pass.',
        });
        expect((out.hookSpecificOutput as any)?.additionalContext).toMatch(/Before you finish/);
    });

    it('a model that keeps retrying a refused call is warned, then stopped', async () => {
        const { hooks, onStop } = setup('strict');
        const pre = { hook_event_name: 'PreToolUse', session_id: 's', tool_name: 'Read', tool_input: { file_path: '/a' } };
        const outs = [];
        for (let i = 0; i < 12; i++) {
            const p = await hooks.handle(pre);
            outs.push(p);
            if (p.continue === false) break;
            if ((p.hookSpecificOutput as any)?.permissionDecision !== 'deny') await hooks.handle({ ...read, tool_input: pre.tool_input });
        }
        const reasons = outs.map((o) => String((o.hookSpecificOutput as any)?.permissionDecisionReason ?? ''));
        expect(reasons.some((r) => r.includes('Potential loop detected'))).toBe(true);
        expect(outs.at(-1)!.continue).toBe(false);
        expect((outs.at(-1)!.hookSpecificOutput as any)?.permissionDecision).toBe('deny');
        expect(onStop).toHaveBeenCalledTimes(1);
    });

    it('does nothing at all when guards are off', async () => {
        const { hooks } = setup('off', true);
        for (let i = 0; i < 100; i++) expect(await hooks.handle(read)).toEqual({ continue: true });
    });

    it('ignores events it does not guard', async () => {
        const { hooks } = setup();
        expect(await hooks.handle({ hook_event_name: 'SessionStart' })).toEqual({ continue: true });
    });
});

describe('the step cap, for hosts without maxTurns', () => {
    // A step is a model turn: a call, then its result. Parallel calls count once.
    const call = (i: number) => ({ hook_event_name: 'PreToolUse', session_id: 's', tool_name: 'Read', tool_input: { file_path: `/f${i}` } });

    it('stops the turn one step past the strict limit, and a new message starts the count again', async () => {
        const { hooks, onStop } = setup('strict', true);
        const result = (i: number) => hooks.handle({ ...call(i), hook_event_name: 'PostToolUse', tool_response: `r${i}` });
        for (let i = 0; i < STRICT_MAX_TURNS; i++) {
            expect((await hooks.handle(call(i))).continue).toBe(true);
            await result(i);
        }
        const over = await hooks.handle(call(STRICT_MAX_TURNS));
        expect(over.continue).toBe(false);
        expect(over.stopReason).toBe(stepCapMessage(STRICT_MAX_TURNS + 1));
        expect(onStop).toHaveBeenCalledWith(stepCapMessage(STRICT_MAX_TURNS + 1));
        await hooks.handle({ hook_event_name: 'UserPromptSubmit', session_id: 's', source: 'user' });
        expect((await hooks.handle(call(999))).continue).toBe(true);
    });

    it('is not applied when the host sets maxTurns itself (stepCap off) or under standard', async () => {
        for (const [level, cap] of [['strict', false], ['standard', true]] as const) {
            const { hooks } = setup(level, cap);
            for (let i = 0; i < STRICT_MAX_TURNS + 5; i++) {
                expect((await hooks.handle(call(i))).continue).toBe(true);
                await hooks.handle({ ...call(i), hook_event_name: 'PostToolUse', tool_response: `r${i}` });
            }
        }
    });
});

describe('merge', () => {
    it('lets a stop or a deny win, and joins context', () => {
        expect(merge('PostToolUse', [
            { continue: true, hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'a' } },
            { continue: true, hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'b' } },
        ])).toEqual({ continue: true, hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'a\n\nb' } });
        expect(merge('PostToolUse', [{ continue: true }, { continue: false, stopReason: 'x' }])).toEqual({ continue: false, stopReason: 'x' });
        const deny = { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'r' } as any;
        expect(merge('PreToolUse', [{ continue: true }, { continue: true, hookSpecificOutput: deny }]).hookSpecificOutput).toEqual(deny);
        expect(merge('Stop', [{ continue: true }])).toEqual({ continue: true });
    });
});

describe('48b: Alpha mode runs the strict checks on any profile', () => {
    function alphaSetup(level: GuardLevel, opts: { stepCap?: boolean; turnsUsed?: (s: string) => number; alpha?: () => boolean } = {}) {
        const onStop = vi.fn();
        const diags = new (class {
            before = vi.fn();
            after = vi.fn(async () => 'Your edit to /w/a.ts introduced 1 new error(s)');
        })();
        const hooks = createGuardHooks({
            level: () => level,
            alpha: opts.alpha ?? (() => true),
            log: vi.fn(),
            onStop,
            stepCap: opts.stepCap,
            turnsUsed: opts.turnsUsed,
            editDiagnostics: diags as any,
            state: { loop: new LoopGuard(), repeat: new RepeatGuard(), hints: new FailureHints(), gate: new StopGate() },
        });
        return { hooks, onStop, diags };
    }

    for (const level of ['standard', 'off'] as const) {
        it(`${level} + Alpha: claim challenge, edit diagnostics, read-only reminder, 3-repeat loop`, async () => {
            const { hooks, diags } = alphaSetup(level);
            const stop = await hooks.stop({ hook_event_name: 'Stop', session_id: 's', last_assistant_message: 'I updated `src/x.ts`.' });
            expect((stop.hookSpecificOutput as any)?.additionalContext).toMatch(/Before you finish/);

            await hooks.preEdit({ hook_event_name: 'PreToolUse', session_id: 's', tool_name: 'Edit', tool_input: { file_path: '/w/a.ts' }, tool_use_id: 'e1' });
            expect(diags.before).toHaveBeenCalled();
            const edit = await hooks.postEdit({ hook_event_name: 'PostToolUse', session_id: 's', tool_name: 'Edit', tool_input: { file_path: '/w/a.ts' }, tool_use_id: 'e1' });
            expect((edit.hookSpecificOutput as any)?.additionalContext).toMatch(/introduced 1 new error/);

            const outs = [];
            for (let i = 0; i < 20; i++) outs.push(await hooks.postToolUseLoop({ ...read, session_id: 'r', tool_input: { file_path: `/f${i}` }, tool_response: `t${i}` }));
            expect((outs[19].hookSpecificOutput as any)?.additionalContext).toMatch(/20 read-only calls in a row/);
            expect(outs.slice(0, 19).every((o) => !o.hookSpecificOutput)).toBe(true);

            const loop = [];
            for (let i = 0; i < 3; i++) loop.push(await hooks.postToolUseLoop({ ...read, session_id: 'l' }));
            expect((loop[2].hookSpecificOutput as any)?.additionalContext).toMatch(/Potential loop detected/);
        });
    }

    it('Alpha off on standard keeps today: no challenge, no edit check', async () => {
        const { hooks, diags } = alphaSetup('standard', { alpha: () => false });
        expect(await hooks.stop({ hook_event_name: 'Stop', session_id: 's', last_assistant_message: 'I updated `src/x.ts`.' })).toEqual({ continue: true });
        await hooks.preEdit({ hook_event_name: 'PreToolUse', session_id: 's', tool_name: 'Edit', tool_input: { file_path: '/w/a.ts' }, tool_use_id: 'e1' });
        expect(diags.before).not.toHaveBeenCalled();
    });

    it('a toggle applies from the next call', async () => {
        let on = false;
        const { hooks } = alphaSetup('standard', { alpha: () => on });
        const claim = { hook_event_name: 'Stop', session_id: 's', last_assistant_message: 'I updated `src/x.ts`.' };
        expect(await hooks.stop(claim)).toEqual({ continue: true });
        on = true;
        expect((await hooks.stop(claim)).hookSpecificOutput).toBeDefined();
    });

    it('the terminal step counter counts model turns: a parallel batch counts once; it trips at 61 under Alpha', async () => {
        const { hooks, onStop } = alphaSetup('off', { stepCap: true });
        const pre = (i: number) => ({ hook_event_name: 'PreToolUse', session_id: 's', tool_name: 'Read', tool_input: { file_path: `/p${i}` } });
        const post = (i: number) => ({ ...pre(i), hook_event_name: 'PostToolUse', tool_response: `r${i}` });
        for (let turn = 0; turn < 60; turn++) {
            // Three parallel calls, then their three results.
            for (let k = 0; k < 3; k++) expect((await hooks.handle(pre(turn * 3 + k))).continue).toBe(true);
            for (let k = 0; k < 3; k++) await hooks.handle(post(turn * 3 + k));
        }
        const over = await hooks.handle(pre(999));
        expect(over.continue).toBe(false);
        expect(over.stopReason).toBe(stepCapMessage(61, true));
        expect(onStop).toHaveBeenCalledWith(expect.stringMatching(/^KodAct stopped this turn at Alpha mode's step limit \(61 steps\)/));
    });

    it('the wrap-up nudge fires once a turn at turnsUsed 50', async () => {
        let used = 49;
        const { hooks } = alphaSetup('standard', { turnsUsed: () => used });
        const a = await hooks.postToolUseLoop({ ...read, tool_input: { file_path: '/n1' }, tool_response: 'n1' });
        expect(a.hookSpecificOutput).toBeUndefined();
        used = 50;
        const b = await hooks.postToolUseLoop({ ...read, tool_input: { file_path: '/n2' }, tool_response: 'n2' });
        expect((b.hookSpecificOutput as any)?.additionalContext).toMatch(/10 steps left this turn/);
        used = 51;
        const c = await hooks.postToolUseLoop({ ...read, tool_input: { file_path: '/n3' }, tool_response: 'n3' });
        expect(c.hookSpecificOutput).toBeUndefined();
        await hooks.userPromptSubmit({ hook_event_name: 'UserPromptSubmit', session_id: 's', source: 'user' });
        used = 55;
        const d = await hooks.postToolUseLoop({ ...read, tool_input: { file_path: '/n4' }, tool_response: 'n4' });
        expect((d.hookSpecificOutput as any)?.additionalContext).toMatch(/5 steps left this turn/);
    });

    it('handle() at off with Alpha off still returns CONTINUE for everything', async () => {
        const { hooks } = alphaSetup('off', { alpha: () => false, stepCap: true });
        for (let i = 0; i < 100; i++) expect(await hooks.handle(read)).toEqual({ continue: true });
        expect(await hooks.handle({ hook_event_name: 'Stop', session_id: 's', last_assistant_message: 'I updated `a/b.ts`.' })).toEqual({ continue: true });
    });

    it('a resumed session (SessionStart resume) holds the claim check until a call runs', async () => {
        const { hooks } = alphaSetup('standard');
        await hooks.sessionStart({ hook_event_name: 'SessionStart', session_id: 'z', source: 'resume' });
        expect(await hooks.stop({ hook_event_name: 'Stop', session_id: 'z', last_assistant_message: 'I updated `src/x.ts`.' })).toEqual({ continue: true });
    });
});

describe('48b: the Alpha rules reach a running conversation, and are retracted', () => {
    function rulesSetup(opts: { alpha: () => boolean; inSystemPrompt?: boolean; rules?: boolean }) {
        const hooks = createGuardHooks({
            level: () => 'standard',
            alpha: opts.alpha,
            log: vi.fn(),
            onStop: vi.fn(),
            alphaRules: opts.rules === false ? undefined : () => 'ALPHA RULES TEXT',
            alphaRulesOff: 'Alpha mode is off: the Alpha working rules no longer apply.',
            rulesInSystemPrompt: opts.inSystemPrompt,
            state: { loop: new LoopGuard(), repeat: new RepeatGuard(), hints: new FailureHints(), gate: new StopGate() },
        });
        const say = async (source = 'user') =>
            (await hooks.userPromptSubmit({ hook_event_name: 'UserPromptSubmit', session_id: 's', source })).hookSpecificOutput as any;
        return { hooks, say };
    }

    it('on: delivered once on the next message; off: one retraction; on again: delivered again', async () => {
        let on = true;
        const { say } = rulesSetup({ alpha: () => on });
        expect((await say())?.additionalContext).toBe('ALPHA RULES TEXT');
        expect(await say()).toBeUndefined();
        on = false;
        expect((await say())?.additionalContext).toBe('Alpha mode is off: the Alpha working rules no longer apply.');
        expect(await say()).toBeUndefined();
        on = true;
        expect((await say())?.additionalContext).toBe('ALPHA RULES TEXT');
    });

    it('a system continuation is not a user message', async () => {
        const { say } = rulesSetup({ alpha: () => true });
        expect(await say('system')).toBeUndefined();
        expect((await say())?.additionalContext).toBe('ALPHA RULES TEXT');
    });

    it('launched with the rules in the system prompt: nothing on, a retraction when off', async () => {
        let on = true;
        const { say } = rulesSetup({ alpha: () => on, inSystemPrompt: true });
        expect(await say()).toBeUndefined();
        on = false;
        expect((await say())?.additionalContext).toMatch(/^Alpha mode is off/);
    });

    it('after a compaction, rules delivered as history go again; system-prompt rules do not', async () => {
        const delivered = rulesSetup({ alpha: () => true });
        await delivered.say();
        await delivered.hooks.sessionStart({ hook_event_name: 'SessionStart', session_id: 's', source: 'compact' });
        expect((await delivered.say())?.additionalContext).toBe('ALPHA RULES TEXT');

        const standing = rulesSetup({ alpha: () => true, inSystemPrompt: true });
        await standing.hooks.sessionStart({ hook_event_name: 'SessionStart', session_id: 's', source: 'compact' });
        expect(await standing.say()).toBeUndefined();
    });

    it('the terminal (no rules text) never gets them', async () => {
        const { say } = rulesSetup({ alpha: () => true, rules: false });
        expect(await say()).toBeUndefined();
    });
});

describe('48b: every send-back is marked and noted once', () => {
    function noteSetup(level: GuardLevel = 'strict') {
        const onNote = vi.fn();
        const hooks = createGuardHooks({
            level: () => level,
            log: vi.fn(),
            onStop: vi.fn(),
            onNote,
            turnsUsed: () => 50,
            editDiagnostics: { before: vi.fn(), after: vi.fn(async () => 'Your edit to /a.ts introduced 2 new error(s), reported by the editor:\n- x') } as any,
            state: { loop: new LoopGuard(), repeat: new RepeatGuard(), hints: new FailureHints(), gate: new StopGate() },
        });
        return { hooks, onNote };
    }
    const ctx = (o: any) => String(o.hookSpecificOutput?.additionalContext ?? '');

    it('claim and empty answer', async () => {
        const { hooks, onNote } = noteSetup();
        const claim = await hooks.stop({ hook_event_name: 'Stop', session_id: 'c', last_assistant_message: 'I updated `src/x.ts`.' });
        expect(ctx(claim)).toMatch(/^\[KodAct check: claim — not a user message\] Before you finish/);
        expect(onNote).toHaveBeenLastCalledWith('claim', undefined);
        await hooks.postToolUseRecord({ ...read, session_id: 'e' });
        const empty = await hooks.stop({ hook_event_name: 'Stop', session_id: 'e', last_assistant_message: '' });
        expect(ctx(empty)).toMatch(/^\[KodAct check: empty-answer — not a user message\]/);
        expect(onNote).toHaveBeenLastCalledWith('empty-answer', undefined);
    });

    it('edit errors carry the count', async () => {
        const { hooks, onNote } = noteSetup();
        const out = await hooks.postEdit({ hook_event_name: 'PostToolUse', session_id: 's', tool_name: 'Edit', tool_input: { file_path: '/a.ts' }, tool_use_id: 'e1' });
        expect(ctx(out)).toMatch(/^\[KodAct check: edit-errors — not a user message\] Your edit/);
        expect(onNote).toHaveBeenCalledWith('edit-errors', '2');
    });

    it('a loop nudge, a read-only reminder and the step budget in one result: each marked, each noted', async () => {
        const { hooks, onNote } = noteSetup();
        let last: any;
        for (let i = 0; i < 3; i++) last = await hooks.postToolUseLoop({ ...read, session_id: 'l' });
        const text = ctx(last);
        // The step budget (turnsUsed 50) rides on the first result; the loop nudge on the third.
        expect(text).toMatch(/\[KodAct check: loop — not a user message\] Potential loop detected/);
        expect(onNote.mock.calls.map((c) => c[0])).toEqual(['step-budget', 'loop']);
        const { hooks: h2, onNote: n2 } = noteSetup();
        for (let i = 0; i < 8; i++) last = await h2.postToolUseLoop({ ...read, session_id: 'r', tool_input: { file_path: `/f${i}` }, tool_response: `t${i}` });
        expect(ctx(last)).toMatch(/\[KodAct check: read-only — not a user message\]/);
        expect(n2.mock.calls.map((c) => c[0])).toEqual(['step-budget', 'read-only']);
        expect(n2.mock.calls[0][1]).toBe('10');
    });

    it('hints and repeat-guard refusals get no note', async () => {
        const { hooks, onNote } = noteSetup('standard');
        await hooks.postToolUseFailure({ hook_event_name: 'PostToolUseFailure', session_id: 'h', tool_name: 'Read', tool_input: { file_path: '/nope' }, error: 'ENOENT: no such file' });
        expect(onNote).not.toHaveBeenCalled();
    });
});
