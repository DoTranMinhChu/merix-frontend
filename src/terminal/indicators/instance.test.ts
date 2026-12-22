import { describe, expect, it } from 'vitest';
import {
    addInstance,
    fitList,
    MAX_INDICATORS,
    newInstance,
    patchInstance,
    readIndicators,
    restoreInstance,
    type IndicatorInstance,
} from './instance';

const inst = (defId: IndicatorInstance['defId'], n: number): IndicatorInstance => ({
    id: `${defId}:n${n}`,
    defId,
});

describe('readIndicators', () => {
    it('reads only what it can trust', () => {
        expect(readIndicators(null)).toEqual([]);
        expect(readIndicators({ id: 'sma:a', defId: 'sma' })).toEqual([]);

        // JSON.parse cho `__proto__` thành khoá riêng, đúng như dữ liệu đọc từ kho.
        const raw: unknown = JSON.parse(`[
            { "id": "vwap:a", "defId": "vwap" },
            { "id": "sma:bad id", "defId": "sma" },
            { "id": "ema:a", "defId": "sma" },
            { "id": "sma:${'x'.repeat(41)}", "defId": "sma" },
            { "id": "sma:a", "defId": "sma", "hidden": "yes", "pane": "left",
              "params": { "__proto__": 5, "${'k'.repeat(41)}": 1, "obj": { "a": 1 },
                          "long": "${'s'.repeat(21)}", "length": 50, "src": "volume", "on": true },
              "plots": { "0": { "color": "red", "width": 9 }, "1": { "color": "#ff0000", "width": 2.5 },
                         "2": { "width": 3, "hidden": true }, "16": { "width": 2 }, "x": { "width": 2 } },
              "fills": { "0": { "opacity": 2, "color": "#00ff00" }, "1": { "opacity": 0.3 } },
              "height": 7 },
            { "id": "sma:a", "defId": "sma", "hidden": true },
            { "id": "rsi:b", "defId": "rsi", "hidden": true, "pane": "main", "height": 0.3,
              "levels": [{ "value": 1e400 }, { "value": 80, "dash": "dashed", "color": "#123456" },
                         { "value": 20, "hidden": true, "dash": "wavy" }] }
        ]`);
        expect(readIndicators(raw)).toEqual([
            {
                id: 'sma:a',
                defId: 'sma',
                params: { length: 50, src: 'volume', on: true },
                plots: { '1': { color: '#ff0000' }, '2': { width: 3, hidden: true } },
                fills: { '0': { color: '#00ff00' }, '1': { opacity: 0.3 } },
            },
            {
                id: 'rsi:b',
                defId: 'rsi',
                hidden: true,
                pane: 'main',
                height: 0.3,
                levels: [
                    { value: 80, dash: 'dashed', color: '#123456' },
                    { value: 20, hidden: true },
                ],
            },
        ]);
    });

    it('keeps the first 20 levels and the first 12 instances', () => {
        const levels = Array.from({ length: 25 }, (_, value) => ({ value }));
        const [read] = readIndicators([{ id: 'rsi:a', defId: 'rsi', levels }]);
        expect(read!.levels!.map((l) => l.value)).toEqual(levels.slice(0, 20).map((l) => l.value));

        const many = Array.from({ length: 15 }, (_, n) => inst('sma', n));
        expect(readIndicators(many)).toEqual(many.slice(0, MAX_INDICATORS));
    });

    it('a stored list holds at most one volume and one vpvr', () => {
        const stored = [
            inst('volume', 1),
            inst('vpvr', 1),
            inst('sma', 1),
            inst('volume', 2),
            inst('vpvr', 2),
        ];
        expect(readIndicators(stored)).toEqual([
            inst('volume', 1),
            inst('vpvr', 1),
            inst('sma', 1),
        ]);
    });
});

describe('instance list', () => {
    it('newInstance ids carry the definition', () => {
        const made = newInstance('rsi');
        expect(made.defId).toBe('rsi');
        expect(made.id).toMatch(/^rsi:[A-Za-z0-9-]{1,40}$/);
        expect(newInstance('rsi').id).not.toBe(made.id);
    });

    it('addInstance refuses the 13th and a second volume or vpvr', () => {
        const eleven = Array.from({ length: 11 }, (_, n) => inst('sma', n));
        const twelve = addInstance(eleven, 'ema');
        expect(twelve.ok && twelve.list.length).toBe(12);
        expect(twelve.ok && twelve.list.at(-1)).toEqual(twelve.ok && twelve.added);
        if (!twelve.ok) throw new Error('unreachable');
        expect(addInstance(twelve.list, 'rsi')).toEqual({ ok: false, reason: 'limit' });

        expect(addInstance([inst('volume', 1)], 'volume')).toEqual({ ok: false, reason: 'once' });
        expect(addInstance([inst('vpvr', 1)], 'vpvr')).toEqual({ ok: false, reason: 'once' });
        expect(addInstance([inst('volume', 1)], 'vpvr').ok).toBe(true);
    });

    it('patch with undefined removes the field', () => {
        const before: IndicatorInstance = {
            id: 'rsi:a',
            defId: 'rsi',
            hidden: true,
            params: { length: 10 },
        };
        const after = patchInstance(before, { hidden: undefined, pane: 'main' });
        expect(after).toEqual({ id: 'rsi:a', defId: 'rsi', params: { length: 10 }, pane: 'main' });
        expect('hidden' in after).toBe(false);
        expect(before.hidden).toBe(true);
    });

    it('patch keeps only what storage would read back', () => {
        const before: IndicatorInstance = {
            id: 'rsi:a',
            defId: 'rsi',
            plots: { '0': { color: '#112233' } },
        };
        const after = patchInstance(before, {
            plots: {
                '0': { color: 'red', width: 5 },
                '1': { width: 2.5 },
                '2': { width: 3, hidden: true },
            },
            fills: { '0': { opacity: 2, color: '#ABCDEF' } },
            levels: [
                { value: Number.NaN },
                { value: 2e12 },
                { value: 70, color: '#123', dash: 'dashed' },
                ...Array.from({ length: 25 }, (_, i) => ({ value: i })),
            ],
            height: 3,
        });
        expect(after.plots).toEqual({ '2': { width: 3, hidden: true } });
        expect(after.fills).toEqual({ '0': { color: '#ABCDEF' } });
        // Tối đa 20 mức như lúc đọc kho: mục hỏng trong 20 mục đầu chỉ mất chính nó.
        expect(after.levels).toEqual([
            { value: 70, dash: 'dashed' },
            ...Array.from({ length: 17 }, (_, i) => ({ value: i })),
        ]);
        expect('height' in after).toBe(false);
    });

    it('restore puts it back where it was, once', () => {
        const [a, b, c] = [inst('sma', 1), inst('ema', 1), inst('rsi', 1)];
        const restored = restoreInstance([a, c], b, 1);
        expect(restored).toEqual([a, b, c]);
        expect(restoreInstance(restored, b, 1)).toEqual([a, b, c]);
        expect(restoreInstance([a], b, 99)).toEqual([a, b]);
        expect(restoreInstance([a], b, -3)).toEqual([b, a]);
    });

    it('restore after the user re-added volume changes nothing', () => {
        const old = inst('volume', 1);
        const readded = inst('volume', 2);
        expect(restoreInstance([readded], old, 0)).toEqual([readded]);
        const full = Array.from({ length: MAX_INDICATORS }, (_, n) => inst('sma', n));
        expect(restoreInstance(full, inst('ema', 1), 0)).toEqual(full);
    });

    it('fitList drops extras by the same rules', () => {
        const list = [
            inst('volume', 1),
            inst('volume', 2),
            ...Array.from({ length: 13 }, (_, n) => inst('sma', n)),
        ];
        const fitted = fitList(list);
        expect(fitted).toHaveLength(MAX_INDICATORS);
        expect(fitted[0]).toEqual(inst('volume', 1));
        expect(fitted.filter((each) => each.defId === 'volume')).toHaveLength(1);
        expect(fitted.slice(1)).toEqual(list.slice(2, 2 + MAX_INDICATORS - 1));
    });
});
