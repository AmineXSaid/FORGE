/**
 * Where the `kodact` CLI keeps its settings, resolved the way it resolves them
 * (`kodact-config`'s `config_dir` and `project_dir`), so every file the
 * extension reads or writes is one the CLI reads.
 *
 * - User folder: `$KODACT_HOME` when absolute; else `$XDG_CONFIG_HOME/kodact`
 *   when absolute; else the platform's config folder + `kodact`
 *   (`~/.config` on Linux, `~/Library/Application Support` on macOS,
 *   `%APPDATA%` on Windows); else `~/.kodact`. At each step the old
 *   `forge` folder is used when only it exists (the CLI's rename rule).
 * - Project folder: `<root>/.kodact`, or `<root>/.forge` when only that exists.
 * - Managed policy: `/etc/kodact/managed-settings.json`, on every platform.
 *
 * Kept free of `vscode` so the specs can import it.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export interface PathEnv {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
  exists?: (p: string) => boolean;
}

/** `renamed(base, new, old)`: the old name only when it exists and the new one doesn't. */
function renamed(base: string, name: string, old: string, exists: (p: string) => boolean): string {
  const n = path.join(base, name);
  const o = path.join(base, old);
  return !exists(n) && exists(o) ? o : n;
}

function absolute(value: string | undefined): string | undefined {
  return value && path.isAbsolute(value) ? value : undefined;
}

/** The platform's config folder, as the `dirs` crate gives it. */
function platformConfigDir(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string): string | undefined {
  if (platform === 'win32') return absolute(env.APPDATA);
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support');
  return absolute(env.XDG_CONFIG_HOME) ?? path.join(home, '.config');
}

/** The CLI's user configuration folder: settings.json, KODACT.md, agents, skills. */
export function kodactConfigDir(o: PathEnv = {}): string {
  const env = o.env ?? process.env;
  const platform = o.platform ?? process.platform;
  const home = o.home ?? os.homedir();
  const exists = o.exists ?? fs.existsSync;
  const own = absolute(env.KODACT_HOME);
  if (own) return own;
  const xdg = absolute(env.XDG_CONFIG_HOME);
  if (xdg) return renamed(xdg, 'kodact', 'forge', exists);
  const base = platformConfigDir(env, platform, home);
  if (base) return renamed(base, 'kodact', 'forge', exists);
  return renamed(home, '.kodact', '.forge', exists);
}

/** A project's settings folder. */
export function kodactProjectDir(root: string, o: PathEnv = {}): string {
  return renamed(root, '.kodact', '.forge', o.exists ?? fs.existsSync);
}

/** `userSettings`. */
export function userSettingsPath(o: PathEnv = {}): string {
  return path.join(kodactConfigDir(o), 'settings.json');
}

/** A profile's settings file, beside the user's: `settings.<name>.json`. */
export function profileSettingsPath(name: string | null, o: PathEnv = {}): string {
  return path.join(kodactConfigDir(o), name ? `settings.${name}.json` : 'settings.json');
}

/** `projectSettings`. */
export function projectSettingsPath(root: string, o: PathEnv = {}): string {
  return path.join(kodactProjectDir(root, o), 'settings.json');
}

/** `localSettings`. */
export function localSettingsPath(root: string, o: PathEnv = {}): string {
  return path.join(kodactProjectDir(root, o), 'settings.local.json');
}

/** The flag-settings file every launch passes with `--settings`: the active profile's overrides. */
export function flagSettingsPath(o: PathEnv = {}): string {
  return path.join(kodactConfigDir(o), 'kodact.json');
}

/** Managed policy, above every other layer. */
export const MANAGED_SETTINGS_PATH = '/etc/kodact/managed-settings.json';

/** The platform's state folder, as `dirs::state_dir().or_else(dirs::data_local_dir)` gives it. */
function platformStateDir(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string): string | undefined {
  if (platform === 'win32') return absolute(env.LOCALAPPDATA);
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support');
  return path.join(home, '.local', 'state');
}

/**
 * The CLI's state folder (`kodact-config`'s `state_dir`): transcripts, file
 * history, logs. `$KODACT_HOME/state`; else `$XDG_STATE_HOME/kodact`; else the
 * platform's state folder + `kodact`; else `~/.kodact/state`. The old `forge`
 * name is used where only it exists.
 */
export function kodactStateDir(o: PathEnv = {}): string {
  const env = o.env ?? process.env;
  const platform = o.platform ?? process.platform;
  const home = o.home ?? os.homedir();
  const exists = o.exists ?? fs.existsSync;
  const own = absolute(env.KODACT_HOME);
  if (own) return path.join(own, 'state');
  const xdg = absolute(env.XDG_STATE_HOME);
  if (xdg) return renamed(xdg, 'kodact', 'forge', exists);
  const base = platformStateDir(env, platform, home);
  if (base) return renamed(base, 'kodact', 'forge', exists);
  return path.join(renamed(home, '.kodact', '.forge', exists), 'state');
}

/** Where every project's transcripts are: `<state>/projects`. */
export function kodactProjectsDir(o: PathEnv = {}): string {
  return path.join(kodactStateDir(o), 'projects');
}

/**
 * The folder name a project's transcripts are kept under (`kodact-session`'s
 * `project_key`): every character but an ASCII letter or digit becomes `-`;
 * past 200 characters, the first 180 and 12 hex digits of the path's SHA-256.
 */
export function kodactProjectKey(cwd: string): string {
  const key = Array.from(cwd, (c) => (/^[A-Za-z0-9]$/.test(c) ? c : '-')).join('');
  if (key.length <= 200) return key;
  return `${key.slice(0, 180)}-${createHash('sha256').update(cwd, 'utf8').digest('hex').slice(0, 12)}`;
}

/** One project's transcripts folder: `<state>/projects/<key>`. */
export function kodactSessionDir(cwd: string, o: PathEnv = {}): string {
  return path.join(kodactProjectsDir(o), kodactProjectKey(cwd));
}
