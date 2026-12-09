/**
 * KodAct's branding for "Open KodAct in Terminal".
 *
 * The terminal runs Anthropic's Claude Code CLI unmodified. Its welcome box is
 * hard-coded in the CLI (no setting or variable turns it off), and the binary
 * is Anthropic's, so KodAct neither patches it nor rewrites its output. What
 * KodAct brands is everything it owns or the CLI documents as customisable:
 *
 *   - a banner VS Code writes into the terminal before the shell starts
 *     (`TerminalOptions.message`), drawing the kodact TUI's mark from marks.ts;
 *   - a `--settings` file (the CLI's flag-settings layer) with KodAct's spinner
 *     verbs, spinner tips, startup announcement and status line.
 *
 * Kept free of `vscode` so the specs can import it.
 */
import { MARK_W, WORDMARK_W, markRuns, wordmarkRuns, type Run } from '../../webview/src/components/kodact/marks';
import { shellQuote } from './terminalLaunch';

/**
 * The mark's colours on a dark terminal, as the kodact TUI paints them: paper,
 * the dark gloss (one stop per pixel row) and the wordmark's shadow.
 * test/terminalBrand.spec.ts checks them against kodact-burgundy.css, so a
 * recolour cannot leave the terminal behind.
 */
export const MARK_COLOURS = {
  paper: '#f2f0e9',
  shadow: '#45091b',
  /** The TUI's dark BRAND, for the "KodAct" title. */
  brand: '#e8678a',
  gloss: ['#f2a3b6', '#e4708d', '#cf4469', '#b82652', '#a3173f', '#931439', '#821233', '#73102d', '#640d27', '#560b22'],
} as const;

const colourOf = (r: Run) => (r.ink === 'gloss' ? MARK_COLOURS.gloss[r.stop] : r.ink === 'shadow' ? MARK_COLOURS.shadow : MARK_COLOURS.paper);

/** Runs as a grid of hex colours, null where empty. */
export function pixelsOf(runs: Run[], width: number): (string | null)[][] {
  const height = Math.max(0, ...runs.map((r) => r.y + 1));
  const grid: (string | null)[][] = Array.from({ length: height }, () => Array(width).fill(null));
  for (const r of runs) for (let x = r.x; x < r.x + r.w; x++) grid[r.y][x] = colourOf(r);
  return grid;
}

/** The mark, "./<", as pixels: 20 wide, 12 tall. */
export const markPixels = () => pixelsOf(markRuns(), MARK_W);
/** The 8-bit wordmark as pixels: 53 wide, 11 tall. */
export const wordmarkPixels = () => pixelsOf(wordmarkRuns(), WORDMARK_W);

const ansiTriplet = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(';');
const hexFg = (hex: string) => `\x1b[38;2;${ansiTriplet(hex)}m`;
const hexBg = (hex: string) => `\x1b[48;2;${ansiTriplet(hex)}m`;
const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';

/**
 * Pixels in half blocks: each cell is two pixels stacked, `▀` painted with the
 * upper pixel as foreground and the lower as background. A terminal cell is
 * about twice as tall as it is wide, so the pixels come out square. This is how
 * the kodact TUI draws its own logo.
 */
export function halfBlocks(px: (string | null)[][]): string[] {
  const lines: string[] = [];
  for (let y = 0; y < px.length; y += 2) {
    let line = '';
    for (let x = 0; x < px[y].length; x++) {
      const upper = px[y][x];
      const lower = px[y + 1]?.[x] ?? null;
      if (!upper && !lower) line += ' ';
      else if (upper && !lower) line += `${hexFg(upper)}▀${RESET}`;
      else if (!upper && lower) line += `${hexFg(lower)}▄${RESET}`;
      else if (upper === lower) line += `${hexFg(upper!)}█${RESET}`;
      else line += `${hexFg(upper!)}${hexBg(lower!)}▀${RESET}`;
    }
    lines.push(line);
  }
  return lines;
}

/** The mark in half blocks: 6 rows of 20 columns. */
export const markLines = () => halfBlocks(markPixels());
/** The wordmark in half blocks: 6 rows of 53 columns. */
export const wordmarkLines = () => halfBlocks(wordmarkPixels());

export interface BannerInfo {
  version: string;
  endpoint?: string;
  model?: string;
  agent?: string;
  /** The workspace folder, shown shortened in the compact banner. */
  cwd?: string;
  /**
   * `compact` (the default): the TUI's mark beside three lines, the way
   * Claude Code's own box is laid out. `full`: the TUI's 8-bit wordmark.
   */
  layout?: 'compact' | 'full';
  /** False writes plain text, for NO_COLOR. */
  color?: boolean;
}

/** "/home/ada/work/kodact" -> "/…/work/kodact"; short paths are left whole. */
export function shortPath(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 2) return p;
  const sep = p.includes('\\') && !p.includes('/') ? '\\' : '/';
  return `${sep}…${sep}${parts.slice(-2).join(sep)}`;
}

/** Widest a banner line gets, so it fits an 80-column terminal unwrapped. */
export const BANNER_WIDTH = 72;

/** The keys worth knowing on the first screen, key first. */
export const BANNER_KEYS: readonly [string, string][] = [
  ['/', 'commands'],
  ['@', 'files'],
  ['Esc', 'stop'],
  ['Ctrl+C ×2', 'quit'],
];

/**
 * The banner VS Code writes into the terminal before the CLI starts.
 *
 * Compact (the default) is laid out like Claude Code's own box: the kodact
 * TUI's mark ("./<", 20 columns by 6 rows) beside KodAct and its version, what
 * it runs on, the workspace and the keys to know. Full puts the TUI's 8-bit
 * wordmark (53 columns by 6 rows) above the same facts. Either ends in a rule,
 * so the CLI's box below reads as separate. Every line fits in BANNER_WIDTH
 * columns. Lines end in CRLF, as a terminal expects of text written to it
 * directly.
 */
export function kodactBanner(info: BannerInfo): string {
  const color = info.color !== false;
  const paint = (s: string, style: string) => (color ? `${style}${s}${RESET}` : s);
  const dot = paint(' · ', DIM);

  // "qwen3-coder on company-llama · agent release": the model leads, bold.
  const runsOn = [
    info.model ? `${paint(info.model, BOLD)}${paint(' on ', DIM)}` : '',
    info.endpoint ?? 'Anthropic API',
    info.agent ? `${dot}${paint('agent ', DIM)}${info.agent}` : '',
  ].join('');
  const keys = BANNER_KEYS.map(([key, what]) => `${paint(key, BOLD)} ${paint(what, DIM)}`).join('   ');

  const title = `${paint('KodAct', BOLD + hexFg(MARK_COLOURS.brand))}${info.version ? `  ${paint(`v${info.version}`, DIM)}` : ''}`;
  const lines: string[] = [];

  if ((info.layout ?? 'compact') === 'compact') {
    // Claude Code's box, KodAct's: the TUI's mark (20 columns by 6 rows)
    // beside who, on what, where, and the keys to know.
    const beside = [title, runsOn, info.cwd ? paint(shortPath(info.cwd), DIM) : paint('From code to impact, with any model.', DIM), '', keys, ''];
    if (color) {
      const mark = markLines();
      for (let i = 0; i < mark.length; i++) lines.push(`  ${mark[i]}  ${beside[i] ?? ''}`);
    } else {
      lines.push(...beside.filter((l, i) => l || (i > 0 && i < 4)).map((l) => `  ${l}`));
    }
    lines.push('');
  } else {
    // The TUI's welcome: the 8-bit wordmark, then the tagline and the facts.
    const text = [title, paint('From code to impact, with any model.', DIM), '', runsOn, '', keys, ''];
    if (color) {
      for (const l of wordmarkLines()) lines.push(`  ${l}`);
      lines.push('');
      lines.push(...text.slice(1).map((l) => `  ${l}`));
    } else {
      lines.push(...text.slice(0, -1).map((l) => `  ${l}`));
    }
  }
  lines.push(`  ${paint('─'.repeat(BANNER_WIDTH - 2), DIM)}`);
  return '\r\n' + lines.map((l) => l.trimEnd()).join('\r\n') + '\r\n\r\n';
}

/** Spinner verbs: the CLI's `spinnerVerbs` with `mode: "replace"`. */
export const SPINNER_VERBS = [
  'Forging',
  'Hammering',
  'Tempering',
  'Quenching',
  'Annealing',
  'Smelting',
  'Shaping',
  'Riveting',
  'Stoking the fire',
  'Heating the anvil',
  'Striking',
  'Polishing',
];

/** KodAct's tips: the CLI's `spinnerTipsOverride`, replacing Claude Code's. */
export const KODACT_TIPS = [
  'KodAct: Select Agent runs a Hermes agent scoped to the tools it needs.',
  'KodAct: Select Endpoint Profile switches to your gateway, vLLM or Ollama.',
  'The KodAct chat panel shows every edit beside your code as it happens.',
  'KodAct: Run Endpoint Diagnostics checks what an endpoint can really do.',
  'KodAct: Create Agent makes a Claude Code subagent or a Hermes agent.',
  'KodAct: Create Skill or Create Slash Command from the Command Palette.',
  'Destructive commands always ask first in KodAct, even in Edit automatically.',
];

/**
 * The startup announcement. Where the terminal runs is already in the banner
 * and, for the whole session, in the status line; a third copy was noise. So
 * this is the one line of welcome, with the two keys that open everything.
 */
export function announcement(_info?: Pick<BannerInfo, 'endpoint' | 'model' | 'agent'>): string {
  return 'KodAct is ready · type / for commands, @ to mention a file';
}

/**
 * The status-line command. Claude Code runs it through bash (Git Bash on
 * Windows, which the CLI requires there), so it is POSIX-quoted. It runs the
 * script on VS Code's own runtime: `runtime` is the extension host's
 * `process.execPath`, which acts as Node under ELECTRON_RUN_AS_NODE, so the user
 * needs no Node install.
 */
export function statusLineCommand(runtime: string, script: string): string {
  return `ELECTRON_RUN_AS_NODE=1 ${shellQuote([runtime, script])}`;
}

/**
 * The terminal's `--settings` file: the chat's own flag settings (kodact.json),
 * with KodAct's branding on top. Only keys the CLI documents.
 */
export function terminalSettings(
  base: Record<string, unknown>,
  info: Pick<BannerInfo, 'endpoint' | 'model' | 'agent'>,
  statusLine: string,
  userTui?: unknown,
): Record<string, unknown> {
  // The CLI's fullscreen renderer draws on the alternate screen, which hides
  // the banner VS Code wrote before it for the whole session. The inline
  // renderer keeps it above the conversation. A renderer the user chose,
  // here or in their own settings, is left alone.
  const tui = base.tui !== undefined || userTui !== undefined ? {} : { tui: 'default' };
  return {
    ...base,
    ...tui,
    spinnerVerbs: { mode: 'replace', verbs: SPINNER_VERBS },
    spinnerTipsOverride: { excludeDefault: true, label: 'KodAct tip', tips: KODACT_TIPS },
    companyAnnouncements: [announcement(info)],
    statusLine: { type: 'command', command: statusLine, padding: 0 },
  };
}

/** The environment the status line reads its endpoint and agent from. */
export function brandEnvironment(info: Pick<BannerInfo, 'endpoint' | 'agent'>): Record<string, string> {
  return {
    KODACT_ENDPOINT: info.endpoint ?? '',
    KODACT_AGENT: info.agent ?? '',
  };
}

/**
 * Fold another settings layer's `hooks` into `settings`, event by event, so one
 * `--settings` file can carry kodact.json's hooks, KodAct's guard hooks and the
 * branding. Nothing else is taken from `layer`.
 */
export function withHooks(settings: Record<string, unknown>, layer: Record<string, unknown>): Record<string, unknown> {
  const extra = layer.hooks as Record<string, unknown[]> | undefined;
  if (!extra || typeof extra !== 'object') return settings;
  const hooks: Record<string, unknown[]> = { ...((settings.hooks as Record<string, unknown[]>) ?? {}) };
  for (const [event, matchers] of Object.entries(extra)) {
    hooks[event] = [...(Array.isArray(hooks[event]) ? hooks[event] : []), ...(Array.isArray(matchers) ? matchers : [])];
  }
  return { ...settings, hooks };
}
