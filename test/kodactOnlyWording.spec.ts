/**
 * Phase 5 (F8): KodAct's only backend is the `kodact` CLI, so nothing a user
 * reads (the manifest, the README, an error, the webview) may call the engine
 * "the Claude CLI", "the Claude Code CLI" or "the claude binary". Comments may
 * still quote the official extension, so comment lines are skipped.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..');
const WRONG = /\b(?:claude(?: code)? (?:cli|binary|executable))\b/i;

function files(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) files(full, out);
        else if (/\.(ts|vue)$/.test(name)) out.push(full);
    }
    return out;
}

/** Lines that are code or copy, not comments. */
function liveLines(text: string): Array<[number, string]> {
    const out: Array<[number, string]> = [];
    let close: string | undefined;
    text.split('\n').forEach((line, i) => {
        const t = line.trim();
        if (close) {
            if (t.includes(close)) close = undefined;
            return;
        }
        if (t.startsWith('/*') || t.startsWith('<!--')) {
            const end = t.startsWith('/*') ? '*/' : '-->';
            if (!t.includes(end)) close = end;
            return;
        }
        if (t.startsWith('//') || t.startsWith('*')) return;
        out.push([i + 1, line.replace(/\s\/\/.*$/, '')]);
    });
    return out;
}

describe('KodAct names its own engine', () => {
    it('the manifest and the README never call it the Claude CLI', () => {
        for (const file of ['package.json', 'README.md']) {
            const text = readFileSync(join(ROOT, file), 'utf8');
            expect(text, file).not.toMatch(WRONG);
        }
    });

    it('no error, log or label in the source calls it the Claude CLI', () => {
        const hits: string[] = [];
        for (const file of files(join(ROOT, 'src'))) {
            for (const [n, line] of liveLines(readFileSync(file, 'utf8'))) {
                // A regex that still recognises the old wording in an error it parses is fine.
                if (WRONG.test(line) && !/\(\?:/.test(line)) hits.push(`${relative(ROOT, file)}:${n}: ${line.trim()}`);
            }
        }
        expect(hits).toEqual([]);
    });
});
