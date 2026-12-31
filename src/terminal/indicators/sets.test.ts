// Dựa trên broker_intelligence `frontend/test/indicator-sets.test.ts` (`750b1eb`); đã sửa: chỉ giữ
// phần "saved sets" (lưu, đọc, thay cùng tên, xoá, kho hỏng, tên rỗng), bỏ composition, khung và ưa
// thích; thêm giới hạn 50 bộ, kho ghi lỗi, id mới khi áp và `fitList`.
import { describe, expect, it, vi } from 'vitest';
import type { IndicatorInstance } from './instance';
import {
    deleteIndicatorSet,
    instancesOf,
    loadIndicatorSets,
    MAX_SETS,
    restoreIndicatorSet,
    saveIndicatorSet,
    SETS_KEY,
} from './sets';

function memoryStorage() {
    const data = new Map<string, string>();
    return {
        data,
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        removeItem: (k: string) => void data.delete(k),
        clear: () => data.clear(),
        key: () => null,
        length: 0,
    } satisfies Storage & { data: Map<string, string> };
}

const TREND: IndicatorInstance[] = [
    { id: 'sma:a', defId: 'sma', params: { length: 50 } },
    { id: 'rsi:a', defId: 'rsi', pane: 'main', plots: { '0': { color: '#ff0000', width: 2 } } },
];

describe('indicator sets', () => {
    it('keeps user indicators and gives them new ids when applied', () => {
        const storage = memoryStorage();
        const mine: IndicatorInstance[] = [
            { id: 'custom:gone:a', defId: 'custom:gone', params: { length: 7 } },
            { id: 'lib:42:a', defId: 'lib:42', pane: 'own' },
        ];
        const { sets } = saveIndicatorSet('Mine', mine, storage);
        expect(sets[0]!.indicators).toEqual(mine);
        const applied = instancesOf(sets[0]!);
        expect(applied).toEqual(mine.map((each, i) => ({ ...each, id: applied[i]!.id })));
        expect(applied[1]!.id).toMatch(/^lib:42:(?!a$)/);
    });

    it('saves and reads back', () => {
        const storage = memoryStorage();
        const { sets, result } = saveIndicatorSet('  Xu hướng  ', TREND, storage);
        expect(result).toBe('saved');
        expect(sets.map((s) => s.name)).toEqual(['Xu hướng']);
        expect(loadIndicatorSets(storage)).toEqual(sets);
        expect(sets[0]!.indicators).toEqual(TREND);
        expect(sets[0]!.id).toMatch(/^set-[0-9a-f-]{36}$/);
        const stored = JSON.parse(storage.data.get(SETS_KEY)!);
        expect(stored.version).toBe(1);
        expect(stored.sets).toEqual(sets);
    });

    it('sorts by name the Vietnamese way', () => {
        const storage = memoryStorage();
        for (const name of ['Đỉnh', 'b', 'A', 'Dao động']) saveIndicatorSet(name, TREND, storage);
        expect(loadIndicatorSets(storage).map((s) => s.name)).toEqual([
            'A',
            'b',
            'Dao động',
            'Đỉnh',
        ]);
    });

    it('cuts the name to 60 characters', () => {
        const storage = memoryStorage();
        const { sets } = saveIndicatorSet('x'.repeat(80), TREND, storage);
        expect(sets[0]!.name).toBe('x'.repeat(60));
        // 60 ký tự là 60 điểm mã: emoji (hai đơn vị UTF-16) không bị tách đôi ở mép cắt.
        const emoji = saveIndicatorSet('y' + '😀'.repeat(70), TREND, storage).sets;
        expect(emoji.find((s) => s.name.startsWith('y'))!.name).toBe('y' + '😀'.repeat(59));
    });

    it('saves with a well-formed id outside a secure context', () => {
        const real = globalThis.crypto;
        // Trang http không an toàn: không có `randomUUID`.
        vi.stubGlobal('crypto', {
            getRandomValues: <T extends ArrayBufferView>(a: T) => real.getRandomValues(a),
        });
        try {
            const { sets, result } = saveIndicatorSet('Trend', TREND, memoryStorage());
            expect(result).toBe('saved');
            expect(sets[0]!.id).toMatch(/^set-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-/);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('replaces a set saved under the same name, whatever the case', () => {
        const storage = memoryStorage();
        const first = saveIndicatorSet('Trend', TREND, storage).sets[0]!;
        const { sets, result } = saveIndicatorSet('TREND', [TREND[0]!], storage);
        expect(result).toBe('replaced');
        expect(sets).toHaveLength(1);
        expect(sets[0]!.id).toBe(first.id);
        expect(sets[0]!.name).toBe('TREND');
        expect(sets[0]!.indicators).toEqual([TREND[0]]);
    });

    it('an empty name or an empty list saves nothing', () => {
        const storage = memoryStorage();
        expect(saveIndicatorSet('   ', TREND, storage).result).toBe('empty');
        expect(saveIndicatorSet('Trend', [], storage).result).toBe('empty');
        expect(storage.data.has(SETS_KEY)).toBe(false);
    });

    it('the 51st set is refused, but a replace still works', () => {
        const storage = memoryStorage();
        for (let i = 0; i < MAX_SETS; i++) saveIndicatorSet(`Bộ ${i}`, TREND, storage);
        expect(loadIndicatorSets(storage)).toHaveLength(50);
        const { sets, result } = saveIndicatorSet('Thêm', TREND, storage);
        expect(result).toBe('full');
        expect(sets).toHaveLength(50);
        expect(saveIndicatorSet('bộ 7', TREND, storage).result).toBe('replaced');
    });

    it('a storage that throws gives failed and keeps the list', () => {
        const storage = memoryStorage();
        saveIndicatorSet('Trend', TREND, storage);
        const before = storage.data.get(SETS_KEY);
        const throwing = {
            ...storage,
            setItem: () => {
                throw new Error('QuotaExceededError');
            },
        };
        const { sets, result } = saveIndicatorSet('Khác', TREND, throwing);
        expect(result).toBe('failed');
        expect(sets.map((s) => s.name)).toEqual(['Trend']);
        expect(storage.data.get(SETS_KEY)).toBe(before);
        expect(saveIndicatorSet('Khác', TREND, null).result).toBe('failed');
        expect(loadIndicatorSets(null)).toEqual([]);
    });

    it('deletes one', () => {
        const storage = memoryStorage();
        saveIndicatorSet('A', TREND, storage);
        const { sets } = saveIndicatorSet('B', TREND, storage);
        const next = deleteIndicatorSet(sets[0]!.id, storage);
        expect(next.map((s) => s.name)).toEqual(['B']);
        expect(loadIndicatorSets(storage)).toEqual(next);
    });

    it('restores the exact deleted set, but never over a set saved meanwhile', () => {
        const storage = memoryStorage();
        saveIndicatorSet('A', TREND, storage);
        const before = saveIndicatorSet('B', TREND, storage).sets;
        const gone = before[0]!;
        deleteIndicatorSet(gone.id, storage);
        const { sets, result } = restoreIndicatorSet(gone, storage);
        expect(result).toBe('restored');
        expect(sets).toEqual(before);

        deleteIndicatorSet(gone.id, storage);
        const meanwhile = saveIndicatorSet('a', [TREND[0]!], storage).sets;
        const again = restoreIndicatorSet(gone, storage);
        expect(again.result).toBe('taken');
        expect(again.sets).toEqual(meanwhile);
        expect(loadIndicatorSets(storage)).toEqual(meanwhile);
        // Kho ghi lỗi: `failed`, danh sách giữ nguyên.
        deleteIndicatorSet(meanwhile[0]!.id, storage);
        const throwing = {
            ...storage,
            setItem: () => {
                throw new Error('QuotaExceededError');
            },
        };
        expect(restoreIndicatorSet(gone, throwing).result).toBe('failed');
        expect(loadIndicatorSets(storage).map((s) => s.name)).toEqual(['B']);
    });

    it('broken JSON reads as no sets and the key stays byte for byte', () => {
        const storage = memoryStorage();
        storage.data.set(SETS_KEY, '{not json');
        expect(loadIndicatorSets(storage)).toEqual([]);
        expect(deleteIndicatorSet('set-x', storage)).toEqual([]);
        expect(storage.data.get(SETS_KEY)).toBe('{not json');
        for (const raw of ['[]', '{"version":2,"sets":[]}', '{"version":1,"sets":{}}', 'null']) {
            storage.data.set(SETS_KEY, raw);
            expect(loadIndicatorSets(storage)).toEqual([]);
            expect(storage.data.get(SETS_KEY)).toBe(raw);
        }
    });

    it('drops broken sets one by one and reads indicators with readIndicators', () => {
        const storage = memoryStorage();
        const good = { id: 'set-a', name: 'Tốt', indicators: TREND };
        storage.data.set(
            SETS_KEY,
            JSON.stringify({
                version: 1,
                sets: [
                    good,
                    null,
                    { id: 'set-b', name: '   ', indicators: TREND },
                    { id: 42, name: 'Số', indicators: TREND },
                    { id: 'set-c', name: 'Rỗng', indicators: [] },
                    { id: 'set-a', name: 'Trùng id', indicators: TREND },
                    { id: 'set-d', name: 'TỐT', indicators: TREND },
                    {
                        id: 'set-e',
                        name: 'VWAP',
                        indicators: [
                            { id: 'vwap:a', defId: 'vwap' },
                            { id: 'ema:a', defId: 'ema' },
                        ],
                    },
                ],
            }),
        );
        const raw = storage.data.get(SETS_KEY);
        const sets = loadIndicatorSets(storage);
        expect(sets.map((s) => s.name)).toEqual(['Tốt', 'VWAP']);
        // VWAP đã bỏ khỏi MERIX: phiên bản đó bị bỏ, phần còn lại giữ.
        expect(sets[1]!.indicators).toEqual([{ id: 'ema:a', defId: 'ema' }]);
        // Đọc không bao giờ ghi, kể cả khi kho hợp lệ nhưng hỏng một phần.
        expect(storage.data.get(SETS_KEY)).toBe(raw);
    });

    it('a getItem that throws reads as no sets', () => {
        const throwing = {
            ...memoryStorage(),
            getItem: () => {
                throw new Error('SecurityError');
            },
        };
        expect(loadIndicatorSets(throwing)).toEqual([]);
        expect(deleteIndicatorSet('set-a', throwing)).toEqual([]);
    });

    it('__proto__ reaches nothing', () => {
        const storage = memoryStorage();
        storage.data.set(
            SETS_KEY,
            '{"version":1,"__proto__":{"polluted":true},"sets":[' +
                '{"id":"__proto__","name":"Xấu","indicators":[{"id":"ema:a","defId":"ema"}]},' +
                '{"id":"set-a","name":"Tốt","__proto__":{"polluted":true},"indicators":[' +
                '{"id":"ema:a","defId":"ema","params":{"__proto__":{"polluted":true},"length":9}},' +
                '{"id":"__proto__:a","defId":"__proto__"}]}]}',
        );
        const sets = loadIndicatorSets(storage);
        expect(sets).toEqual([
            {
                id: 'set-a',
                name: 'Tốt',
                indicators: [{ id: 'ema:a', defId: 'ema', params: { length: 9 } }],
            },
        ]);
        expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
        expect(Object.getPrototypeOf(sets[0]!.indicators[0]!.params)).toBe(Object.prototype);
    });

    it('a name in decomposed form is the same set as the composed one', () => {
        const storage = memoryStorage();
        saveIndicatorSet('Xu hướng', TREND, storage);
        const { sets, result } = saveIndicatorSet('Xu hu\u031Bo\u031B\u0301ng', TREND, storage);
        expect(result).toBe('replaced');
        expect(sets.map((s) => s.name)).toEqual(['Xu hướng']);
    });

    it('instancesOf gives fresh ids, keeps every other field, and fits the list', () => {
        const once = instancesOf({ id: 'set-a', name: 'A', indicators: TREND });
        const twice = instancesOf({ id: 'set-a', name: 'A', indicators: TREND });
        const noId = (list: readonly IndicatorInstance[]) =>
            list.map((each) => ({ ...each, id: '' }));
        expect(noId(once)).toEqual(noId(TREND));
        const ids = [...once, ...twice].map((each) => each.id);
        expect(new Set(ids).size).toBe(4);
        for (const id of ids) {
            expect(id).toMatch(/^(sma|rsi):[0-9a-f-]{36}$/);
            expect(TREND.map((each) => each.id)).not.toContain(id);
        }

        const crowded: IndicatorInstance[] = [
            { id: 'volume:a', defId: 'volume' },
            { id: 'volume:b', defId: 'volume' },
            ...Array.from({ length: 12 }, (_, i): IndicatorInstance => ({
                id: `ema:${i}`,
                defId: 'ema',
            })),
        ];
        const fitted = instancesOf({ id: 'set-b', name: 'B', indicators: crowded });
        expect(fitted.filter((each) => each.defId === 'volume')).toHaveLength(1);
        expect(fitted).toHaveLength(12);
    });
});

describe('indicator sets this version cannot fully read', () => {
    const memory = (initial: string) => {
        const storage = memoryStorage();
        storage.data.set(SETS_KEY, initial);
        return storage;
    };
    const rsi: IndicatorInstance = { id: 'rsi:a', defId: 'rsi' };

    it('a newer version is never overwritten', () => {
        const newer = '{"version":2,"sets":[]}';
        const storage = memory(newer);
        expect(saveIndicatorSet('a', [rsi], storage).result).toBe('newer');
        expect(storage.getItem(SETS_KEY)).toBe(newer);
    });

    it('indicators this version does not know survive saving another set', () => {
        const indicators = [{ id: 'next:a', defId: 'next' }, rsi];
        const storage = memory(
            JSON.stringify({ version: 1, sets: [{ id: 'set-1', name: 'a', indicators }] }),
        );
        saveIndicatorSet('b', [rsi], storage);
        expect(JSON.parse(storage.getItem(SETS_KEY)!).sets[0].indicators).toEqual(indicators);
    });
});
