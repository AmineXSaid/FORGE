/**
 * Keybindings that can fire, and settings that exist.
 *
 * Production audit (2026-09-24):
 * - `kodact.sideBarActive` was read by two keybindings (Ctrl+Esc blur, Ctrl+N
 *   new conversation) and set by nothing, so neither could ever fire.
 * - `kodact.activeAgent`, `kodact.agentsDir` and `kodact.agentEndpoints` were read
 *   and written but not declared, so "KodAct: Select Agent" failed its write
 *   ("not a registered configuration").
 *
 * The drift guards below fail when a `when` clause reads a KodAct context key
 * nothing sets, or when the code reads or writes a `kodact.*` setting that
 * package.json does not declare.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { CTX_SIDE_BAR_ACTIVE, SideBarActiveTracker } from '../src/services/webViewService';

const ROOT = join(__dirname, '..');
const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const declared = manifest.contributes.configuration.properties as Record<string, { scope?: string; type?: string }>;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === 'webview' ? [] : sources(full);
    return name.endsWith('.ts') ? [full] : [];
  });
}
const hostFiles = sources(join(ROOT, 'src')).map((file) => ({ file, text: readFileSync(file, 'utf8') }));

describe('kodact.sideBarActive', () => {
  it('is true while either side-bar chat shows, and false when both are hidden', () => {
    const setContext = vi.fn();
    const tracker = new SideBarActiveTracker(setContext);

    tracker.update('kodact.chatView', true);
    tracker.update('kodact.chatViewSecondary', true);
    tracker.update('kodact.chatView', false);
    expect(setContext.mock.calls).toEqual([[CTX_SIDE_BAR_ACTIVE, true]]);

    tracker.update('kodact.chatViewSecondary', false);
    expect(setContext.mock.calls).toEqual([[CTX_SIDE_BAR_ACTIVE, true], [CTX_SIDE_BAR_ACTIVE, false]]);
  });

  it('does not repeat a value it already set', () => {
    const setContext = vi.fn();
    const tracker = new SideBarActiveTracker(setContext);
    tracker.update('kodact.chatView', false);
    tracker.update('kodact.chatView', false);
    expect(setContext).toHaveBeenCalledTimes(1);
  });

  it('survives a setContext that rejects', async () => {
    const tracker = new SideBarActiveTracker(() => Promise.reject(new Error('gone')));
    expect(() => tracker.update('kodact.chatView', true)).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
  });

  it('is the key the side-bar keybinding reads', () => {
    const bindings = (manifest.contributes.keybindings as Array<{ command: string; when?: string }>)
      .filter((b) => b.when?.includes(CTX_SIDE_BAR_ACTIVE))
      .map((b) => b.command)
      .sort();
    expect(bindings).toEqual(['kodact.newConversation']);
  });

  // The official `claude-vscode.blur`: `when: !editorTextFocus`, and it runs
  // `workbench.action.focusFirstEditorGroup`. Found by the end-to-end run
  // (2026-09-24): KodAct's blur only blurred the input, so Ctrl+Esc in the chat
  // left focus in the webview.
  it('Ctrl+Esc outside the editor returns to the editor, as the official', () => {
    const blur = (manifest.contributes.keybindings as Array<{ command: string; key: string; when?: string }>).find((b) => b.command === 'kodact.blur');
    expect(blur).toMatchObject({ key: 'ctrl+escape', when: '!editorTextFocus' });
    const source = readFileSync(join(__dirname, '..', 'src/commands/kodactCommands.ts'), 'utf8');
    expect(source).toMatch(/'kodact\.blur': \(\) => vscode\.commands\.executeCommand\('workbench\.action\.focusFirstEditorGroup'\)/);
  });
});

describe('every KodAct context key a when clause reads is set somewhere', () => {
  const whens = new Set<string>();
  JSON.stringify(manifest.contributes, (key, value) => {
    if ((key === 'when' || key === 'enablement') && typeof value === 'string') whens.add(value);
    return value;
  });
  const viewIds = new Set(
    Object.values(manifest.contributes.views as Record<string, Array<{ id: string }>>).flat().map((v) => v.id),
  );
  const keys = new Set<string>();
  for (const when of whens) {
    for (const match of when.matchAll(/(?<![.\w])(kodact[\w.:-]*)/g)) {
      if (!viewIds.has(match[1])) keys.add(match[1]);
    }
  }

  it.each([...keys])('%s', (key) => {
    const setters = hostFiles.filter(({ text }) => {
      if (!text.includes('setContext')) return false;
      if (text.includes(`'${key}'`)) return true;
      // Set through a named constant: `const CTX_X = '<key>'`.
      const constant = text.match(new RegExp(`const (CTX_\\w+) = '${key.replace(/[.:]/g, '\\$&')}'`));
      return !!constant && text.includes(constant[1]);
    });
    expect(setters.map((s) => s.file), `${key} is read by a when clause but never set`).not.toEqual([]);
  });
});

describe('every kodact.* setting the host reads or writes is declared', () => {
  const used = new Map<string, string>();
  for (const { file, text } of hostFiles) {
    const record = (key: string) => { if (!used.has(key)) used.set(key, file); };
    // getConfiguration('kodact').get('x') / .update('x') / .inspect('x'), across lines.
    for (const m of text.matchAll(/getConfiguration\(\s*'kodact'\s*\)\s*\.(?:get|update|inspect)(?:<[^(]*>)?\(\s*'([\w.]+)'/g)) {
      record(`kodact.${m[1]}`);
    }
    // const config = ...getConfiguration('kodact'); config.get('x')
    for (const v of text.matchAll(/const (\w+) = vscode\.workspace\.getConfiguration\(\s*'kodact'\s*\)/g)) {
      for (const m of text.matchAll(new RegExp(`\\b${v[1]}\\.(?:get|update|inspect)(?:<[^(]*>)?\\(\\s*'([\\w.]+)'`, 'g'))) {
        record(`kodact.${m[1]}`);
      }
    }
    // getConfiguration().get('kodact.x') and affectsConfiguration('kodact.x')
    for (const m of text.matchAll(/(?:affectsConfiguration|\.get(?:<[^(]*>)?|\.update|\.inspect(?:<[^(]*>)?)\(\s*'(kodact\.[\w.]+)'/g)) {
      record(m[1]);
    }
  }

  it('finds the settings the audit named', () => {
    expect([...used.keys()]).toEqual(expect.arrayContaining(['kodact.activeAgent', 'kodact.agentsDir', 'kodact.agentEndpoints', 'kodact.cliArgs']));
  });

  it.each([...used.entries()])('%s (used in %s)', (key) => {
    expect(declared, `${key} is used but not declared in package.json`).toHaveProperty([key]);
  });
});

describe('the agent settings', () => {
  it('are declared with their types', () => {
    expect(declared['kodact.activeAgent']?.type).toBe('string');
    expect(declared['kodact.agentsDir']?.type).toBe('string');
    expect(declared['kodact.agentEndpoints']?.type).toBe('object');
  });

  it('"Select Agent" writes user settings when no folder is open', () => {
    const src = readFileSync(join(ROOT, 'src/commands/kodactCommands.ts'), 'utf8');
    // "Select Agent" and "Create Agent"'s "Use it now" switch through one function.
    const select = src.slice(src.indexOf("'kodact.selectAgent': async"), src.indexOf("'kodact.selectAgent': async") + 4000);
    expect(select).toMatch(/await useHermesAgent\(picked\.agent\)/);
    const start = src.indexOf('const useHermesAgent = async');
    expect(start).toBeGreaterThan(0);
    const block = src.slice(start, start + 2000);
    expect(block).toMatch(/hasFolder \? vscode\.ConfigurationTarget\.Workspace : vscode\.ConfigurationTarget\.Global/);
  });
});
