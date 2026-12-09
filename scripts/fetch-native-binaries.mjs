#!/usr/bin/env node
/**
 * Stage the `kodact` CLI of every release target, so one VSIX can carry them
 * all: each goes to `.kodact-cache/native-binaries/<target>/kodact[.exe]`,
 * where `esbuild.ts --universal` looks for it.
 *
 * A target's build comes from `KODACT_BIN_<TARGET>` (e.g.
 * `KODACT_BIN_WIN32_X64=/path/to/kodact.exe`), else, for the build machine's
 * own target, from a KodAct checkout next to this one
 * (`../KodAct/target/release/kodact`). Cross-builds are made in the KodAct
 * repository (`cargo build --release --target …`).
 *
 * Nothing is copied for a target whose cached binary has the same bytes.
 * Usage: node scripts/fetch-native-binaries.mjs
 */
import * as fs from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Must match `RELEASE_TARGETS` in src/services/backend/cliLaunch.ts (a spec checks it). */
export const RELEASE_TARGETS = ['win32-x64', 'linux-x64'];
export const CACHE = path.join(ROOT, '.kodact-cache', 'native-binaries');
const binaryName = (target) => (target.startsWith('win32-') ? 'kodact.exe' : 'kodact');

function sourceFor(target) {
  const fromEnv = process.env[`KODACT_BIN_${target.replace('-', '_').toUpperCase()}`];
  if (fromEnv) return fromEnv;
  if (target === `${process.platform}-${process.arch}`) {
    return path.join(ROOT, '..', 'KodAct', 'target', 'release', binaryName(target));
  }
  return undefined;
}

function main() {
  let failed = false;
  for (const target of RELEASE_TARGETS) {
    const destination = path.join(CACHE, target, binaryName(target));
    const source = sourceFor(target);
    if (!source || !fs.existsSync(source)) {
      if (fs.existsSync(destination)) {
        console.log(`${target}: cached (${path.relative(ROOT, destination)})`);
        continue;
      }
      console.error(`${target}: no kodact build. Set KODACT_BIN_${target.replace('-', '_').toUpperCase()} to it.`);
      failed = true;
      continue;
    }
    const sum = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    if (fs.existsSync(destination) && sum(destination) === sum(source)) {
      console.log(`${target}: cached (${path.relative(ROOT, destination)})`);
      continue;
    }
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(source, destination);
    fs.chmodSync(destination, 0o755);
    console.log(`${target}: ${source} -> ${path.relative(ROOT, destination)}`);
  }
  if (failed) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
