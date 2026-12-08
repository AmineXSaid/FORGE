/**
 * Bypass permissions in Pajamas deep red (production audit, Phase 6, item 1).
 *
 * The official tints bypass and its `auto` mode with the error foreground.
 * KodAct gives bypass its own role: `--kodact-bypass` (red-700) for the glyph
 * and the focus ring, `--kodact-bypass-strong` (red-800) for the filled send
 * button, in kodact-design.css (loaded after the ported official rules, same
 * selectors). The ported files are untouched, so `auto` keeps the official
 * colour.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..');
// LF whatever the checkout: git on Windows converts to CRLF, and the patterns below say \n.
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const design = read('src/webview/src/styles/kodact-design.css');

describe('bypass in deep red', () => {
  it('the tokens are Pajamas red-700 and red-800', () => {
    const tokens = read('src/webview/src/styles/kodact-tokens.css');
    expect(tokens).toMatch(/--kodact-bypass:\s*var\(--pajamas-red-700\);/);
    expect(tokens).toMatch(/--kodact-bypass-strong:\s*var\(--pajamas-red-800\);/);
  });

  it('kodact-design.css re-points the three official bypass selectors', () => {
    expect(design).toMatch(/\.fg-footer__sendButton\[data-permission-mode=bypassPermissions\] \{\n  background-color: var\(--kodact-bypass-strong\);/);
    expect(design).toMatch(/\.fg-spinner__container\[data-permission-mode=bypassPermissions\] \.fg-spinner__icon \{\n  color: var\(--kodact-bypass\);/);
    expect(design).toMatch(/\.fg-composer__inputContainer\[data-permission-mode=bypassPermissions\]:focus-within \{\n  --focus-ring-color: var\(--kodact-bypass\);/);
  });

  it('those are exactly the selectors the official tints with the error colour', () => {
    const official = ['footer', 'spinner', 'composer'].map((m) => read(`src/webview/src/styles/official/${m}.css`)).join('\n');
    const tinted = [...official.matchAll(/([^{}]+)\{[^}]*var\(--app-error-foreground\)[^}]*\}/g)]
      .flatMap((m) => m[1].split(',').map((s) => s.trim()))
      .filter((s) => s.includes('bypassPermissions'));
    expect(tinted.sort()).toEqual([
      '.fg-composer__inputContainer[data-permission-mode=bypassPermissions]:focus-within',
      '.fg-footer__sendButton[data-permission-mode=bypassPermissions]',
      '.fg-spinner__container[data-permission-mode=bypassPermissions] .fg-spinner__icon',
    ]);
    for (const selector of tinted) expect(design).toContain(`${selector} {`);
  });

  it('auto keeps the official colour: no auto rule in kodact-design.css', () => {
    expect(design).not.toMatch(/data-permission-mode=auto/);
  });

  it('kodact-design.css loads after the ported official rules', () => {
    const theme = read('src/webview/src/styles/kodact-theme.css');
    expect(theme.indexOf('@import "./official/index.css"')).toBeLessThan(theme.indexOf('@import "./kodact-design.css"'));
  });

  it('the mode menu tints the bypass row the same red', () => {
    expect(read('src/webview/src/components/ModeSelect.vue')).toMatch(/\.fg-modeTint\[data-mode='bypassPermissions'\] \{\n  color: var\(--kodact-bypass\);/);
  });
});
