/**
 * The guard policy: one table for every guard, from the profile's level.
 */
import { describe, expect, it } from 'vitest';
import { guardPolicy } from '../src/kodact-sdk/guards/policy';
import { STRICT_MAX_TURNS, thresholdsFor } from '../src/kodact-sdk/guards/loopGuard';
import type { GuardLevel } from '../src/kodact-sdk/guards/levels';

describe('guardPolicy: every level', () => {
  it.each<[GuardLevel, ReturnType<typeof guardPolicy>]>([
    ['strict', { hints: true, emptyAnswer: true, claimChallenge: true, editDiagnostics: true, loop: thresholdsFor('strict'), stepCap: STRICT_MAX_TURNS, smallModelRules: true }],
    ['standard', { hints: true, emptyAnswer: true, claimChallenge: false, editDiagnostics: false, loop: { repeats: 5 }, stepCap: undefined, smallModelRules: false }],
    ['off', { hints: false, emptyAnswer: false, claimChallenge: false, editDiagnostics: false, loop: undefined, stepCap: undefined, smallModelRules: false }],
  ])('%s', (level, expected) => {
    expect(guardPolicy(level)).toEqual(expected);
  });
});
