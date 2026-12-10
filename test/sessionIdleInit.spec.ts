/**
 * A new conversation is not busy.
 *
 * The kodact CLI sends `system/init` as soon as it starts, before any message
 * (crates/kodact-cli/src/main.rs), and again when a command switches sessions.
 * The webview read every `init` as "a turn started", so a fresh chat showed
 * "Working on it…" and a stop button, with no result ever coming to clear it.
 * Seen in the code-server showcase run, 2026-12-10.
 */
import { describe, expect, it } from 'vitest';
import { signal } from 'alien-signals';
import { Session } from '../src/webview/src/core/Session';

function fakeConnection() {
  const inputs: unknown[] = [];
  const connection = {
    state: signal('connected'),
    config: signal<any>({ defaultCwd: '/w', modelSetting: 'default', initialPermissionMode: 'default' }),
    claudeConfig: signal<any>({ claudeSettings: { effective: {} } }),
    permissionRequested: { add: () => () => {} },
    launchClaude: () => ({ [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }) }),
    sendInput: (...args: unknown[]) => inputs.push(args),
    setPermissionMode: async () => true,
    persistSessionPermissionMode: async () => {},
    listSessions: async () => ({ sessions: [] }),
  };
  return { connection, inputs };
}

const context = { currentSelection: signal(undefined), commandRegistry: { registerAction: () => {} }, fileOpener: {} } as any;
const SID = 'aaaaaaaa-0000-4000-8000-000000000001';
const init = { type: 'system', subtype: 'init', session_id: SID, permissionMode: 'default' };
const result = { type: 'result', subtype: 'success', session_id: SID, result: 'hi', is_error: false };

async function freshSession() {
  const conn = fakeConnection();
  const session = new Session(async () => conn.connection as never, context);
  await session.launchClaude();
  return { session, conn, feed: (e: unknown) => (session as any).processIncomingMessage(e) };
}

describe('the CLI\'s startup init does not make a new conversation busy', () => {
  it('init with nothing sent leaves the session idle', async () => {
    const { session, feed } = await freshSession();
    feed(init);
    expect(session.busy()).toBe(false);
  });

  it('a sent message is busy until its result, and an init during it keeps it busy', async () => {
    const { session, conn, feed } = await freshSession();
    feed(init);
    await session.send('hello');
    expect(conn.inputs).toHaveLength(1);
    expect(session.busy()).toBe(true);
    feed(init);
    expect(session.busy()).toBe(true);
    feed(result);
    expect(session.busy()).toBe(false);
  });

  it('an init after the turn ended (a command switched sessions) does not bring busy back', async () => {
    const { session, feed } = await freshSession();
    await session.send('/clear');
    feed(result);
    feed(init);
    expect(session.busy()).toBe(false);
  });
});
