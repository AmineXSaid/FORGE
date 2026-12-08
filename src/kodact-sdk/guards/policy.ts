/**
 * What the guards do, from the endpoint profile's guard level. One table,
 * read by every guard (`test/guardPolicy.spec.ts` asserts it).
 *
 *   strict            every check, small-model thresholds, the 60-step cap and
 *                     the small-model rules.
 *   standard          hints, empty-answer nudge, a loose loop threshold (5).
 *   off               nothing.
 *
 * The repeat guard is not in the policy: the chat runs it at every level, and
 * the terminal hook server only when it runs at all.
 */
import type { GuardLevel } from './levels';
import { thresholdsFor, type LoopThresholds } from './loopGuard';

export interface GuardPolicy {
  /** Failure hints on a failed tool (`failureHints.ts`). */
  hints: boolean;
  /** "Give your final answer" after an empty reply (`stopGate.ts`). */
  emptyAnswer: boolean;
  /** Claims no tool call backs go back once a turn (`stopGate.ts`). */
  claimChallenge: boolean;
  /** Errors an edit introduced, from the language servers (`editDiagnostics.ts`). */
  editDiagnostics: boolean;
  /** The loop guard's thresholds, or undefined for no loop guard. */
  loop: LoopThresholds | undefined;
  /** Most model turns per user message, or undefined for no cap. */
  stepCap: number | undefined;
  /** `resources/endpoint-rules/_small-models.md` in the system prompt. */
  smallModelRules: boolean;
}

export function guardPolicy(level: GuardLevel): GuardPolicy {
  if (level === 'strict') {
    const loop = thresholdsFor('strict');
    return {
      hints: true,
      emptyAnswer: true,
      claimChallenge: true,
      editDiagnostics: true,
      loop,
      stepCap: loop?.maxTurns,
      smallModelRules: true,
    };
  }
  const on = level === 'standard';
  return {
    hints: on,
    emptyAnswer: on,
    claimChallenge: false,
    editDiagnostics: false,
    loop: thresholdsFor(level),
    stepCap: undefined,
    smallModelRules: false,
  };
}
