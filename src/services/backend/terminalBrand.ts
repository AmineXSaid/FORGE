/**
 * KodAct's branding for "Open KodAct in Terminal".
 *
 * The terminal runs Anthropic's Claude Code CLI unmodified. Its welcome box is
 * hard-coded in the CLI (no setting or variable turns it off), and the binary
 * is Anthropic's, so KodAct neither patches it nor rewrites its output. What
 * KodAct brands is everything it owns or the CLI documents as customisable:
 *
 *   - a banner VS Code writes into the terminal before the shell starts
 *     (`TerminalOptions.message`), drawing the smooth mark from marks.ts;
 *   - a `--settings` file (the CLI's flag-settings layer) with KodAct's spinner
 *     verbs, spinner tips, startup announcement and status line.
 *
 * Kept free of `vscode` so the specs can import it.
 */
import { MARK_VECTOR } from '../../webview/src/components/kodact/marks';
import { shellQuote } from './terminalLaunch';

/**
 * The mark's colours on a dark terminal, the smooth mark's: a paper slash, and
 * the dot and chevron in the rose-to-burgundy gradient (top, middle, foot).
 * test/terminalBrand.spec.ts checks them against kodact-burgundy.css, so a
 * recolour cannot leave the terminal behind.
 */
export const MARK_COLOURS = {
  paper: '#f2f0e9',
  /** The TUI's dark BRAND, for the "KodAct" title. */
  brand: '#e8678a',
  gloss: ['#f7c1cf', '#e4708d', '#a3173f'],
} as const;

const ansiTriplet = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(';');
const hexFg = (hex: string) => `\x1b[38;2;${ansiTriplet(hex)}m`;
const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';

type Ink = 'paper' | 'gloss';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const segDist = (px: number, py: number, [ax, ay]: readonly number[], [bx, by]: readonly number[]) => {
  const vx = bx - ax;
  const vy = by - ay;
  const t = clamp01(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy));
  return Math.hypot(px - ax - t * vx, py - ay - t * vy);
};

/** The ink at a point of the vector mark, in its 20 by 12 units; null where empty. */
export function inkAt(x: number, y: number): Ink | null {
  const half = MARK_VECTOR.stroke / 2;
  const [s0, s1] = MARK_VECTOR.slash;
  if (segDist(x, y, s0, s1) <= half) return 'paper';
  const [c0, c1, c2] = MARK_VECTOR.chevron;
  if (Math.min(segDist(x, y, c0, c1), segDist(x, y, c1, c2)) <= half) return 'gloss';
  const { cx, cy, r } = MARK_VECTOR.dot;
  if (Math.hypot(x - cx, y - cy) <= r) return 'gloss';
  return null;
}

const mixHex = (a: string, b: string, t: number) => {
  const ca = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const cb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return '#' + ca.map((v, i) => Math.round(v + (cb[i] - v) * t).toString(16).padStart(2, '0')).join('');
};

/** The gradient's colour at a height of the mark, 0 (top) to 12 (foot). */
export function glossAt(y: number): string {
  const t = clamp01(y / MARK_VECTOR.height);
  const [top, mid, foot] = MARK_COLOURS.gloss;
  return t < 0.5 ? mixHex(top, mid, t / 0.5) : mixHex(mid, foot, (t - 0.5) / 0.5);
}

/** Quadrant blocks by bit: 1 upper left, 2 upper right, 4 lower left, 8 lower right. */
const QUADRANTS = ' ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█';

/**
 * The smooth mark in quadrant blocks, `cols` columns wide. Each cell holds 2 by 2
 * quadrants, and a quadrant is inked where most of it lies inside the vector
 * shapes (sampled 4 by 4), so the strokes keep their round caps and clean
 * diagonals at four times the half-block pixel count. A cell takes the colour
 * of the ink covering most of it: paper for the slash, the gradient at its
 * height for the dot and the chevron. A terminal cell is about twice as tall
 * as it is wide, so the mark keeps its 20:12 shape in cols x cols*0.3 rows.
 */
export function markLines(cols = 20): string[] {
  const rows = Math.round((cols * MARK_VECTOR.height) / MARK_VECTOR.width / 2);
  const qw = MARK_VECTOR.width / (cols * 2);
  const qh = MARK_VECTOR.height / (rows * 2);
  const S = 4;
  const lines: string[] = [];
  for (let row = 0; row < rows; row++) {
    let line = '';
    for (let col = 0; col < cols; col++) {
      let bits = 0;
      let paper = 0;
      let gloss = 0;
      for (let q = 0; q < 4; q++) {
        const qx = (col * 2 + (q & 1)) * qw;
        const qy = (row * 2 + (q >> 1)) * qh;
        let inked = 0;
        for (let sy = 0; sy < S; sy++) {
          for (let sx = 0; sx < S; sx++) {
            const ink = inkAt(qx + ((sx + 0.5) / S) * qw, qy + ((sy + 0.5) / S) * qh);
            if (ink) inked++;
            if (ink === 'paper') paper++;
            if (ink === 'gloss') gloss++;
          }
        }
        if (inked * 2 >= S * S) bits |= 1 << q;
      }
      if (!bits) {
        line += ' ';
        continue;
      }
      const colour = paper >= gloss ? MARK_COLOURS.paper : glossAt((row + 0.5) * 2 * qh);
      line += `${hexFg(colour)}${QUADRANTS[bits]}${RESET}`;
    }
    lines.push(line);
  }
  return lines;
}

/** The full banner's mark: 36 columns by 11 rows. */
export const FULL_MARK_COLS = 36;

export interface BannerInfo {
  version: string;
  endpoint?: string;
  model?: string;
  agent?: string;
  /** The workspace folder, shown shortened in the compact banner. */
  cwd?: string;
  /**
   * `compact` (the default): the mark beside three lines, the way Claude
   * Code's own box is laid out. `full`: a large mark above the same facts.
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
 * Compact (the default) is laid out like Claude Code's own box: the smooth
 * mark ("./<", 20 columns by 6 rows of quadrant blocks) beside KodAct and its
 * version, what it runs on, the workspace and the keys to know. Full puts a
 * large mark (36 columns by 11 rows) above the same facts. Either ends in a rule,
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
    // Claude Code's box, KodAct's: the mark (20 columns by 6 rows)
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
    // The large mark, then KodAct, the tagline and the facts.
    const text = [title, paint('From code to impact, with any model.', DIM), '', runsOn, '', keys, ''];
    if (color) {
      for (const l of markLines(FULL_MARK_COLS)) lines.push(`  ${l}`);
      lines.push('');
      lines.push(...text.map((l) => `  ${l}`));
    } else {
      lines.push(...text.slice(0, -1).map((l) => `  ${l}`));
    }
  }
  lines.push(`  ${paint('─'.repeat(BANNER_WIDTH - 2), DIM)}`);
  return '\r\n' + lines.map((l) => l.trimEnd()).join('\r\n') + '\r\n\r\n';
}

/** Spinner verbs: the CLI's `spinnerVerbs` with `mode: "replace"`. */
export const SPINNER_VERBS = [
  'Thinking',
  'Reading',
  'Composing',
  'Refining',
  'Weaving',
  'Tracing',
  'Shaping',
  'Distilling',
  'Considering',
  'Connecting the dots',
  'Polishing',
  'Pulling it together',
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
