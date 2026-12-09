/**
 * The host's own count of model turns per channel: root assistant messages
 * that carry a `tool_use`, the unit `maxTurns` counts (`loopGuard.ts`), so
 * parallel calls in one message count once. It feeds the guards' wrap-up
 * nudge before the step cap (`turnsUsed`).
 */
export interface TurnCount {
  /** Model turns since the user last spoke. */
  turns: number;
}

/** A root assistant message with at least one tool call: one model turn. */
export function isModelTurn(message: unknown): boolean {
  const m = message as { type?: string; parent_tool_use_id?: unknown; message?: { content?: unknown } };
  if (m?.type !== 'assistant' || m.parent_tool_use_id) return false;
  const content = m.message?.content;
  return Array.isArray(content) && content.some((b) => (b as { type?: string })?.type === 'tool_use');
}

/** The user spoke: a new turn. */
export function resetTurns(count: TurnCount): void {
  count.turns = 0;
}

/** Count one SDK message. */
export function countTurn(count: TurnCount, message: unknown): void {
  if (isModelTurn(message)) count.turns += 1;
}
