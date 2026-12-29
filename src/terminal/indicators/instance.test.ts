import { describe, expect, it, vi } from 'vitest';
import {
    addInstance,
    fitList,
    MAX_INDICATORS,
    newInstance,
    patchInstance,
    readIndicators,
    restoreInstance,
    upgradeInstance,
    type IndicatorInstance,
    type IndicatorPatch,
} from './instance';
import { fakeUserHost, ready } from './fakeUserHost';
import { effectiveParams } from './resolve';
import { setUserHost } from './user';

type Ready = ReturnType<typeof ready>;

const inst = (defId: IndicatorInstance['defId'], n: number): IndicatorInstance => ({
    id: `${defId}:n${n}`,
    defId,
});

describe('readIndicators', () => {
    it('colors keeps only the allowed keys with #rrggbb colours', () => {
        const [volume, vpvr, sma] = readIndicators([
            {
                id: 'volume:a',
                defId: 'volume',
                colors: { up: '#112233', down: 'red', poc: '#445566', extra: '#000000' },
            },
            {
                id: 'vpvr:a',
                defId: 'vpvr',
                colors: { up: '#111111', down: '#222222', poc: '#333333', valueArea: '#444444' },
            },
            { id: 'sma:a', defId: 'sma', colors: { up: '#112233' } },
        ]);
        expect(volume!.colors).toEqual({ up: '#112233' });
        expect(vpvr!.colors).toEqual({
            up: '#111111',
            down: '#222222',
            poc: '#333333',
            valueArea: '#444444',
        });
        expect(sma).not.toHaveProperty('colors');
    });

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
              "params": { "__proto__": 5, "constructor": 1, "prototype": 2, "_len": 7,
                          "${'k'.repeat(41)}": 1, "obj": { "a": 1 }, "1st": 3,
                          "long": "${'s'.repeat(201)}", "text": "${'s'.repeat(200)}", "length": 50, "src": "volume", "on": true },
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
                params: {
                    constructor: 1,
                    prototype: 2,
                    _len: 7,
                    // Tên dài hơn 40 ký tự vẫn là tên hợp lệ của một `input`.
                    ['k'.repeat(41)]: 1,
                    text: 's'.repeat(200),
                    length: 50,
                    src: 'volume',
                    on: true,
                },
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

    it('a levels list with no valid entry falls back to the formula, an empty one does not', () => {
        const [broken, cleared] = readIndicators([
            { id: 'rsi:a', defId: 'rsi', levels: [{ value: null }, { value: 'x' }, 7] },
            { id: 'rsi:b', defId: 'rsi', levels: [] },
        ]);
        expect(broken).toEqual({ id: 'rsi:a', defId: 'rsi' });
        expect(cleared).toEqual({ id: 'rsi:b', defId: 'rsi', levels: [] });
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

    it('adds with a well-formed id outside a secure context', () => {
        const real = globalThis.crypto;
        // Trang http không an toàn: không có `randomUUID`.
        vi.stubGlobal('crypto', {
            getRandomValues: <T extends ArrayBufferView>(a: T) => real.getRandomValues(a),
        });
        try {
            const added = addInstance([], 'sma');
            expect(added.ok && added.added.id).toMatch(
                /^sma:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
            );
        } finally {
            vi.unstubAllGlobals();
        }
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
            height: 0.3,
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
        // Chiều cao ngoài 0,05–0,9 bị từ chối: giữ giá trị cũ, không xoá trường.
        expect(after.height).toBe(0.3);
    });

    it('a patch the reader rejects whole keeps the old value; an empty one still clears', () => {
        const before: IndicatorInstance = {
            id: 'rsi:a',
            defId: 'rsi',
            hidden: true,
            pane: 'own',
            params: { length: 10 },
            plots: { '0': { hidden: true } },
            levels: [{ value: 50 }],
        };
        const rejected = {
            pane: 'left',
            hidden: 'yes',
            params: { length: Number.POSITIVE_INFINITY },
            levels: [{ value: Number.NaN }],
        } as unknown as IndicatorPatch;
        expect(patchInstance(before, rejected)).toEqual(before);
        // Không có trường cũ thì giá trị hỏng không tạo ra gì.
        expect(patchInstance(inst('rsi', 1), { height: 3 })).toEqual(inst('rsi', 1));
        // Bỏ dấu "ẩn" của đường cuối cùng là xoá hẳn `plots`, không phải giá trị hỏng.
        const shown = patchInstance(before, { plots: { '0': { hidden: undefined } } });
        expect('plots' in shown).toBe(false);
    });

    it('restore puts it back where it was, once', () => {
        const [a, b, c] = [inst('sma', 1), inst('ema', 1), inst('rsi', 1)];
        const restored = restoreInstance([a, c], b, 1);
        expect(restored).toEqual([a, b, c]);
        expect(restoreInstance(restored, b, 1)).toEqual([a, b, c]);
        expect(restoreInstance([a], b, 99)).toEqual([a, b]);
        expect(restoreInstance([a], b, -3)).toEqual([b, a]);
    });

    const DRAFT = 'custom:3f2c1b7a-1111-4222-8333-444455556666';
    const STYLED: Omit<IndicatorInstance, 'id' | 'defId'> = {
        params: { length: 9, src: 'high', on: false },
        pane: 'own',
        height: 0.3,
        hidden: true,
        plots: { '1:Đường nhanh': { color: '#112233' }, '16:': { width: 2 } },
        levels: [{ value: 70, dash: 'dashed' }],
        fills: { '1:Mây 0': { opacity: 0.4 } },
    };

    it('styles are keyed by title for user indicators and by position for built-in ones', () => {
        const width = { width: 2 };
        const wrong = { '0': width, '0:A': width, '17:A': width, [`1:${'x'.repeat(61)}`]: width };
        const right = { '1:A': width, '2:A': width, [`1:${'Đ'.repeat(60)}`]: width };
        const plots = { ...wrong, ...right };
        // Mục sai dạng chỉ mất chính nó: chỉ báo và các tham số của nó ở lại.
        expect(
            readIndicators([
                { id: 'lib:42:a', defId: 'lib:42', params: { n: 1 }, plots },
                { id: 'sma:a', defId: 'sma', plots },
            ]),
        ).toEqual([
            { id: 'lib:42:a', defId: 'lib:42', params: { n: 1 }, plots: right },
            { id: 'sma:a', defId: 'sma', plots: { '0': width } },
        ]);
    });

    it('reads back custom and lib instances', () => {
        const stored: IndicatorInstance[] = [
            { id: `${DRAFT}:a`, defId: DRAFT, ...STYLED },
            { id: 'lib:42:b', defId: 'lib:42', ...STYLED },
        ];
        // Chưa có host nào: đọc kho không được phụ thuộc việc chỉ báo đã nạp hay còn tồn tại.
        expect(readIndicators(JSON.parse(JSON.stringify(stored)))).toEqual(stored);
        expect(patchInstance(stored[1]!, { hidden: undefined }).params).toEqual(STYLED.params);

        const outcome = addInstance([], 'lib:42');
        const added = outcome.ok ? outcome.list : [];
        expect(added).toHaveLength(1);
        expect(readIndicators(added)).toEqual(added);
    });

    it('drops a user id that is not well formed or does not match the instance id', () => {
        expect(
            readIndicators([
                { id: 'lib:0:a', defId: 'lib:0' },
                { id: 'custom:../x:a', defId: 'custom:../x' },
                { id: 'lib:43:a', defId: 'lib:42' },
                { id: 'lib:42', defId: 'lib:42' },
                { id: 'lib:42:<b>', defId: 'lib:42' },
            ]),
        ).toEqual([]);
    });

    it('upgrade keeps parameters that still fit', () => {
        const old: IndicatorInstance = { id: 'lib:42:a', defId: 'lib:42', ...STYLED };
        const next = upgradeInstance(old, 43);
        expect(next).toEqual({ ...old, id: next.id, defId: 'lib:43' });
        expect(next.id).toMatch(/^lib:43:[A-Za-z0-9-]{1,40}$/);

        // Tham số bản mới không còn thì vẫn được giữ trong kho, nhưng không tới công thức.
        const length = { name: 'length', type: { kind: 'int' }, defaultValue: 20, min: 1 };
        const inputs = [{ ...length, span: { start: 0, end: 0 } }] as Ready['inputs'];
        setUserHost(fakeUserHost({ 'lib:43': ready({ inputs }) }).host);
        expect(effectiveParams(next)).toEqual({ length: 9 });
        setUserHost(null);
    });

    it('layout from an old build still reads', () => {
        const old = [
            { id: 'volume:volume', defId: 'volume' },
            { id: 'sma:ma50', defId: 'sma', params: { length: 50 } },
        ];
        expect(readIndicators(old)).toEqual(old);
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
