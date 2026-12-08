/**
 * The "/" menu Model section: the official rows only.
 *
 * The official Model section is model, effort-level, toggle-thinking and the
 * fast-mode row, in that order (the official Model-section sort). KodAct adds
 * no row of its own there: Alpha mode was removed.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const BUTTON_AREA = join(__dirname, '..', 'src', 'webview', 'src', 'components', 'ButtonArea.vue');

/** Model rows in source order: each `section: 'Model'` literal, and the fast-mode spread as its id `fast`. */
function modelRowIds(): string[] {
    const source = readFileSync(BUTTON_AREA, 'utf8').replace(/\r\n/g, '\n');
    const ids: string[] = [];
    for (const line of source.split('\n')) {
        const t = line.trim();
        if (t.startsWith('...fastModeRows(')) ids.push('fast');
        else if (t.includes("section: 'Model'")) {
            const id = /\bid: '([^']*)'/.exec(t)?.[1];
            if (id) ids.push(id);
        }
    }
    return ids;
}

describe('the "/" menu Model section', () => {
    const ids = modelRowIds();
    const OFFICIAL = ['model', 'effort-level', 'toggle-thinking', 'fast'];

    it('keeps the official ids in their order, with nothing KodAct-only between them', () => {
        const firstOfficial = ids.indexOf(OFFICIAL[0]);
        expect(ids.slice(firstOfficial, firstOfficial + OFFICIAL.length)).toEqual(OFFICIAL);
    });

    it('has no KodAct-only row, and no Alpha mode', () => {
        expect(ids.filter((id) => !OFFICIAL.includes(id))).toEqual([]);
        const source = readFileSync(BUTTON_AREA, 'utf8');
        expect(source).not.toMatch(/toggle-alpha|alphaToggle|Alpha mode/);
    });
});
