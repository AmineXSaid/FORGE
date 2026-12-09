/**
 * KodAct's branding for "Open KodAct in Terminal" (terminalBrand.ts).
 *
 * The CLI runs unmodified; KodAct brands only what it owns (the banner VS Code
 * writes before the shell starts) and what the CLI documents (its --settings
 * keys). These specs pin both: the banner draws the real mark, and the settings
 * file carries only documented keys.
 */
import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BANNER_KEYS,
  BANNER_WIDTH,
  KODACT_TIPS,
  MARK_COLOURS,
  MARK_INKS,
  MARK_SPRITE,
  MARK_SPRITE_SMALL,
  shortPath,
  spriteLines,
  withoutOutline,
  SPINNER_VERBS,
  announcement,
  brandEnvironment,
  kodactBanner,
  inkAt,
  markLines,
  markPixels,
  statusLineCommand,
  terminalSettings,
  withHooks,
} from '../src/services/backend/terminalBrand';

const ROOT = join(__dirname, '..');
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { line: statusLine, branchOf } = require('../resources/terminal/statusline.js');

describe('the mark in the terminal', () => {
  it('uses the colours of the --kodact-mark-* tokens', () => {
    const palette = read('src/webview/src/styles/kodact-pajamas.css');
    const tokens = read('src/webview/src/styles/kodact-tokens.css');
    const hex = (token: string) => {
      const stop = tokens.match(new RegExp(`${token}:\\s*var\\(--pajamas-([a-z0-9-]+)\\)`))?.[1];
      return palette.match(new RegExp(`--pajamas-${stop}:\\s*(#[0-9a-fA-F]{6})`))?.[1]?.toLowerCase();
    };
    expect(MARK_COLOURS.k).toBe(hex('--kodact-mark-k'));
    expect(MARK_COLOURS.top).toBe(hex('--kodact-mark-cube-top'));
    expect(MARK_COLOURS.lit).toBe(hex('--kodact-mark-cube-lit'));
    expect(MARK_COLOURS.shade).toBe(hex('--kodact-mark-cube-shade'));
  });

  it('samples the K and the three cube faces where marks.ts puts them', () => {
    expect(inkAt(1, 3)).toBe('k'); // stem
    expect(inkAt(3.5, 0.5)).toBe('k'); // arm
    expect(inkAt(4, 3.1)).toBe('top');
    expect(inkAt(3, 4.5)).toBe('lit');
    expect(inkAt(5, 4.5)).toBe('shade');
    expect(inkAt(2.3, 0.3)).toBeNull(); // above the arm
    expect(inkAt(5.6, 1.5)).toBeNull(); // between the arm and the cube
    expect(inkAt(0.5, 6.5)).toBeNull();
  });

  it('is 18 pixels square, 9 terminal rows of half blocks, each row 18 cells wide', () => {
    const px = markPixels();
    expect(px).toHaveLength(18);
    expect(px.every((row) => row.length === 18)).toBe(true);
    const lines = markLines();
    expect(lines).toHaveLength(9);
    for (const l of lines) expect([...strip(l)]).toHaveLength(18);
    // Every ink shows up somewhere.
    const inks = new Set(px.flat());
    for (const ink of ['k', 'top', 'lit', 'shade']) expect(inks).toContain(ink);
  });
});

describe('the crafted sprite', () => {
  const palette = read('src/webview/src/styles/kodact-pajamas.css');
  const purples = new Set([...palette.matchAll(/--pajamas-purple-\d+:\s*(#[0-9a-fA-F]{6})/g)].map((m) => m[1].toLowerCase()));

  it('is 16 x 16 (8 terminal rows of 16 columns), with a 12 x 12 cut', () => {
    expect(MARK_SPRITE).toHaveLength(16);
    expect(MARK_SPRITE.every((r) => r.length === 16)).toBe(true);
    expect(MARK_SPRITE_SMALL).toHaveLength(12);
    expect(MARK_SPRITE_SMALL.every((r) => r.length === 12)).toBe(true);
    const lines = spriteLines(MARK_SPRITE);
    expect(lines).toHaveLength(8);
    for (const l of lines) expect(strip(l)).toHaveLength(16);
    expect(spriteLines(MARK_SPRITE_SMALL)).toHaveLength(6);
  });

  it('inks only in Pajamas purple stops, every one of them used', () => {
    for (const hex of Object.values(MARK_INKS)) expect(purples.has(hex.toLowerCase())).toBe(true);
    for (const sprite of [MARK_SPRITE, MARK_SPRITE_SMALL]) {
      const used = new Set(sprite.join('').replace(/\./g, ''));
      for (const c of used) expect(MARK_INKS).toHaveProperty(c);
    }
    for (const c of Object.keys(MARK_INKS)) expect(MARK_SPRITE.join('')).toContain(c);
  });

  it('has a closed outline: no inked pixel touches empty space', () => {
    for (const sprite of [MARK_SPRITE, MARK_SPRITE_SMALL]) {
      const at = (x: number, y: number) => sprite[y]?.[x] ?? '.';
      sprite.forEach((row, y) => [...row].forEach((c, x) => {
        if (c === '.' || c === 'O') return;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) expect(at(x + dx, y + dy), `${c} at ${x},${y}`).not.toBe('.');
      }));
    }
  });

  it('draws without the outline when asked', () => {
    expect(withoutOutline(MARK_SPRITE).join('')).not.toContain('O');
  });
});

describe('the banner', () => {
  const info = { version: '0.1.1', endpoint: 'company-llama', model: 'qwen3-coder', agent: 'release' };

  it('names KodAct, the version, the endpoint, the model and the agent', () => {
    const text = strip(kodactBanner(info));
    for (const s of ['KodAct', 'v0.1.1', 'company-llama', 'qwen3-coder', 'release']) expect(text).toContain(s);
  });

  it('says Anthropic API when no endpoint profile is active', () => {
    expect(strip(kodactBanner({ version: '0.1.1' }))).toContain('Anthropic API');
  });

  it('writes CRLF lines, as text written straight to a terminal needs', () => {
    const banner = kodactBanner(info);
    expect(banner.replace(/\r\n/g, '')).not.toMatch(/\n/);
  });

  it('says what it runs on in one line: the model, the endpoint, the agent', () => {
    const lines = strip(kodactBanner(info)).split('\r\n');
    expect(lines.some((l) => l.includes('qwen3-coder on company-llama · agent release'))).toBe(true);
    expect(strip(kodactBanner({ version: '0.1.1', endpoint: 'e' }))).toContain(' e');
  });

  it('shows the keys worth knowing, and ends in a rule', () => {
    const lines = strip(kodactBanner(info)).split('\r\n').filter(Boolean);
    const keys = lines.find((l) => l.includes('commands'))!;
    for (const [key, what] of BANNER_KEYS) expect(keys).toContain(`${key} ${what}`);
    expect(lines.at(-1)!.trim()).toMatch(/^─+$/);
  });

  it('fits an 80-column terminal: no line is wider than BANNER_WIDTH', () => {
    for (const color of [true, false]) {
      for (const l of strip(kodactBanner({ ...info, color })).split('\r\n')) expect(l.length).toBeLessThanOrEqual(BANNER_WIDTH);
    }
    expect(BANNER_WIDTH).toBeLessThanOrEqual(80);
  });

  it('is compact by default: the crafted mark beside KodAct, what it runs on, the folder and the keys', () => {
    const lines = kodactBanner({ ...info, cwd: '/home/ada/work/kodact' }).split('\r\n');
    const mark = spriteLines(MARK_SPRITE);
    expect(lines[1]).toContain(mark[0].trimEnd()); // banner lines are trimmed; the K's first row ends in space
    expect(strip(lines[2])).toContain('KodAct  v0.1.1');
    expect(strip(lines[3])).toContain('qwen3-coder on company-llama · agent release');
    expect(strip(lines[4])).toContain('/…/work/kodact');
    expect(strip(lines[6])).toContain('/ commands');
    // The large sampled mark is the full layout's.
    expect(kodactBanner(info)).not.toContain(markLines()[0].trimEnd());
    expect(kodactBanner({ ...info, layout: 'full' })).toContain(markLines()[0].trimEnd());
  });

  it('shortens the folder to its last two names', () => {
    expect(shortPath('/home/ada/work/kodact')).toBe('/…/work/kodact');
    expect(shortPath('C:\\Users\\ada\\kodact')).toBe('\\…\\ada\\kodact');
    expect(shortPath('/srv/app')).toBe('/srv/app');
  });

  it('draws the mark in colour, and plain text for NO_COLOR', () => {
    expect(kodactBanner(info)).toMatch(/\x1b\[38;2;119;89;194m/);
    const plain = kodactBanner({ ...info, color: false });
    expect(plain).not.toMatch(/\x1b\[/);
    expect(plain).toContain('KodAct');
  });
});

describe('the settings file', () => {
  const info = { endpoint: 'company-llama', model: 'qwen3-coder', agent: 'release' };
  const settings = terminalSettings({ env: { A: '1' }, model: 'x' }, info, 'CMD');

  it('keeps the chat’s kodact.json settings', () => {
    expect(settings.env).toEqual({ A: '1' });
    expect(settings.model).toBe('x');
  });

  it('adds only keys the CLI documents', () => {
    const added = Object.keys(settings).filter((k) => !['env', 'model'].includes(k)).sort();
    expect(added).toEqual(['companyAnnouncements', 'spinnerTipsOverride', 'spinnerVerbs', 'statusLine', 'tui']);
  });

  it('uses the inline renderer, so the banner stays above the session', () => {
    expect(settings.tui).toBe('default');
  });

  it('leaves a renderer the user chose alone', () => {
    expect(terminalSettings({ tui: 'fullscreen' }, info, 'CMD').tui).toBe('fullscreen');
    expect(terminalSettings({}, info, 'CMD', 'fullscreen')).not.toHaveProperty('tui');
  });

  it('replaces the spinner verbs and tips with KodAct’s', () => {
    expect(settings.spinnerVerbs).toEqual({ mode: 'replace', verbs: SPINNER_VERBS });
    expect(settings.spinnerTipsOverride).toMatchObject({ excludeDefault: true, tips: KODACT_TIPS });
    // The CLI drops tips with double quotes, angle brackets or newlines.
    for (const tip of KODACT_TIPS) expect(tip).not.toMatch(/["<>\n\r]/);
  });

  it('welcomes, without repeating what the banner and the status line show', () => {
    const [line] = settings.companyAnnouncements as string[];
    expect(line).toBe(announcement(info));
    for (const s of ['company-llama', 'qwen3-coder', 'release']) expect(line).not.toContain(s);
  });

  it('points the status line at the command', () => {
    expect(settings.statusLine).toEqual({ type: 'command', command: 'CMD', padding: 0 });
  });
});

describe('the status line', () => {
  it('runs the script on VS Code’s runtime, quoted for bash', () => {
    expect(statusLineCommand('/usr/share/code/code', '/ext/resources/terminal/statusline.js')).toBe(
      'ELECTRON_RUN_AS_NODE=1 /usr/share/code/code /ext/resources/terminal/statusline.js',
    );
    expect(statusLineCommand("C:\\Program Files\\Microsoft VS Code\\Code.exe", "C:\\O'Brien\\statusline.js")).toBe(
      `ELECTRON_RUN_AS_NODE=1 'C:\\Program Files\\Microsoft VS Code\\Code.exe' 'C:\\O'"'"'Brien\\statusline.js'`,
    );
  });

  const status = (used?: number) => ({
    model: { id: 'qwen3-coder', display_name: 'Qwen3 Coder' },
    ...(used !== undefined && { context_window: { used_percentage: used, context_window_size: 131072 } }),
  });
  const env = { KODACT_ENDPOINT: 'company-llama', KODACT_AGENT: 'release' };

  it('prints the mark, the model on its endpoint, the agent, the context meter and the branch', () => {
    expect(strip(statusLine(status(34), env, { branch: 'main' }))).toBe(
      '▛◆ KodAct │ Qwen3 Coder @ company-llama │ agent release │ ▰▰▰▱▱▱▱▱ 34% of 131k │ ⎇ main',
    );
  });

  it('fills the meter in the brand colour, warning from 70%, danger from 90%', () => {
    const tone = (used: number) => /\x1b\[38;2;([0-9;]+)m▰/.exec(statusLine(status(used), env, { branch: undefined, color: true }))?.[1];
    expect(tone(34)).toBe('119;89;194');
    expect(tone(75)).toBe('193;125;16');
    expect(tone(95)).toBe('221;43;14');
    expect(strip(statusLine(status(0), env, { branch: undefined }))).toContain('▱▱▱▱▱▱▱▱ 0% of 131k');
    expect(strip(statusLine(status(100), env, { branch: undefined }))).toContain('▰▰▰▰▰▰▰▰ 100%');
  });

  it('never fails on missing input, and leaves out what it does not know', () => {
    expect(strip(statusLine(null, {}, { branch: undefined }))).toBe('▛◆ KodAct │ Anthropic API');
    expect(strip(statusLine({ context_window: { used_percentage: 'x' } }, {}, { branch: undefined }))).toBe('▛◆ KodAct │ Anthropic API');
  });

  it('is plain text under NO_COLOR', () => {
    expect(statusLine(status(34), { ...env, NO_COLOR: '1' }, { branch: 'main' })).not.toMatch(/\x1b\[/);
  });

  it('drops the branch, then the agent, then the meter when the terminal is narrow', () => {
    const at = (columns: number) => strip(statusLine(status(34), env, { branch: 'main', columns }));
    expect(at(200)).toContain('⎇ main');
    expect(at(80)).not.toContain('⎇');
    expect(at(80)).toContain('agent release');
    expect(at(65)).not.toContain('agent');
    expect(at(65)).toContain('34%');
    expect(at(40)).toBe('▛◆ KodAct │ Qwen3 Coder @ company-llama');
  });

  it('reads the branch from .git/HEAD, a worktree pointer, or a detached commit', () => {
    const root = mkdtempSync(join(tmpdir(), 'kodact-status-'));
    try {
      mkdirSync(join(root, 'repo', '.git'), { recursive: true });
      mkdirSync(join(root, 'repo', 'src', 'deep'), { recursive: true });
      writeFileSync(join(root, 'repo', '.git', 'HEAD'), 'ref: refs/heads/feature/x\n');
      expect(branchOf(join(root, 'repo', 'src', 'deep'))).toBe('feature/x');

      mkdirSync(join(root, 'wt'));
      mkdirSync(join(root, 'gitdirs', 'wt'), { recursive: true });
      writeFileSync(join(root, 'wt', '.git'), `gitdir: ${join(root, 'gitdirs', 'wt')}\n`);
      writeFileSync(join(root, 'gitdirs', 'wt', 'HEAD'), '0123456789abcdef0123456789abcdef01234567\n');
      expect(branchOf(join(root, 'wt'))).toBe('0123456');

      mkdirSync(join(root, 'none'));
      expect(branchOf(join(root, 'none', 'missing'))).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('gets its endpoint and agent from the terminal environment', () => {
    expect(brandEnvironment({ endpoint: 'e', agent: 'a' })).toEqual({ KODACT_ENDPOINT: 'e', KODACT_AGENT: 'a' });
    expect(brandEnvironment({})).toEqual({ KODACT_ENDPOINT: '', KODACT_AGENT: '' });
  });
});

describe('withHooks: one --settings file for kodact.json, the guards and the branding', () => {
  it('appends the layer\'s hooks event by event, keeping existing ones', () => {
    const mine = { hooks: { PostToolUse: [{ hooks: [{ type: 'command', command: 'lint' }] }] }, spinnerVerbs: 1 };
    const guards = { hooks: { PostToolUse: [{ hooks: [{ type: 'http', url: 'u' }] }], Stop: [{ hooks: [] }] } };
    const out = withHooks(mine, guards) as any;
    expect(out.hooks.PostToolUse).toHaveLength(2);
    expect(out.hooks.PostToolUse[0].hooks[0].command).toBe('lint');
    expect(out.hooks.PostToolUse[1].hooks[0].type).toBe('http');
    expect(out.hooks.Stop).toHaveLength(1);
    expect(out.spinnerVerbs).toBe(1);
  });

  it('takes nothing but hooks from the layer, and leaves settings alone without any', () => {
    const settings = { a: 1 };
    expect(withHooks(settings, {})).toBe(settings);
    expect(withHooks(settings, { hooks: { Stop: [] }, model: 'evil' } as any)).not.toHaveProperty('model');
  });
});
