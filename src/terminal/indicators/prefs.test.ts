import { beforeEach, describe, expect, it } from 'vitest';
import {
    FAVOURITE_INDICATORS_KEY,
    loadFavouriteIndicators,
    loadRecentIndicators,
    pushRecentIndicator,
    RECENT_INDICATORS_KEY,
    toggleFavouriteIndicator,
} from './prefs';

function memoryStorage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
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

const blocked = (): Storage => ({
    ...memoryStorage(),
    getItem: () => {
        throw new Error('SecurityError');
    },
    setItem: () => {
        throw new Error('QuotaExceededError');
    },
});

// Danh sách nhớ trong phiên khi không có kho là của cả module: mỗi ca bắt đầu từ rỗng.
beforeEach(() => {
    for (const id of loadFavouriteIndicators(null)) toggleFavouriteIndicator(id, null);
});

describe('indicator favourites', () => {
    it('saves and reads { version: 1, ids }', () => {
        const storage = memoryStorage();
        expect(toggleFavouriteIndicator('rsi', storage)).toEqual(['rsi']);
        expect(toggleFavouriteIndicator('macd', storage)).toEqual(['rsi', 'macd']);
        expect(JSON.parse(storage.data.get(FAVOURITE_INDICATORS_KEY)!)).toEqual({
            version: 1,
            ids: ['rsi', 'macd'],
        });
        expect(loadFavouriteIndicators(storage)).toEqual(['rsi', 'macd']);
        expect(toggleFavouriteIndicator('rsi', storage)).toEqual(['macd']);
        expect(loadFavouriteIndicators(storage)).toEqual(['macd']);
    });

    it('drops unknown ids, repeats, broken JSON and other versions', () => {
        const stored = (value: unknown) =>
            memoryStorage({ [FAVOURITE_INDICATORS_KEY]: JSON.stringify(value) });
        expect(
            loadFavouriteIndicators(
                stored({
                    version: 1,
                    ids: ['rsi', 'vwap', 7, '__proto__', 'rsi', 'custom:a', 'lib:42', 'sma'],
                }),
            ),
        ).toEqual(['rsi', 'sma']);
        expect(loadFavouriteIndicators(stored({ version: 2, ids: ['rsi'] }))).toEqual([]);
        expect(loadFavouriteIndicators(stored(['rsi']))).toEqual([]);
        expect(loadFavouriteIndicators(memoryStorage({ [FAVOURITE_INDICATORS_KEY]: '{' }))).toEqual(
            [],
        );
        expect(loadFavouriteIndicators(null)).toEqual([]);
    });

    it('blocked storage keeps the list in memory and never throws', () => {
        const storage = blocked();
        expect(loadFavouriteIndicators(storage)).toEqual([]);
        expect(toggleFavouriteIndicator('rsi', storage)).toEqual(['rsi']);
        expect(toggleFavouriteIndicator('sma', storage)).toEqual(['rsi', 'sma']);
        expect(loadFavouriteIndicators(storage)).toEqual(['rsi', 'sma']);
        // Không có kho: vẫn nhớ trong phiên.
        expect(toggleFavouriteIndicator('ema', null)).toEqual(['ema']);
        expect(loadFavouriteIndicators(null)).toEqual(['ema']);
    });
});

describe('indicator recents', () => {
    it('newest first, no repeats, at most 8, saved as { version: 1, ids }', () => {
        const storage = memoryStorage();
        const ids = ['sma', 'ema', 'wma', 'rsi', 'macd', 'atr', 'cci', 'roc', 'obv'] as const;
        for (const id of ids) pushRecentIndicator(id, storage);
        expect(loadRecentIndicators(storage)).toEqual([
            'obv',
            'roc',
            'cci',
            'atr',
            'macd',
            'rsi',
            'wma',
            'ema',
        ]);
        expect(pushRecentIndicator('rsi', storage)).toEqual([
            'rsi',
            'obv',
            'roc',
            'cci',
            'atr',
            'macd',
            'wma',
            'ema',
        ]);
        expect(JSON.parse(storage.data.get(RECENT_INDICATORS_KEY)!)).toMatchObject({
            version: 1,
            ids: ['rsi', 'obv', 'roc', 'cci', 'atr', 'macd', 'wma', 'ema'],
        });
    });

    it('drops unknown ids and cuts a long stored list to 8', () => {
        const storage = memoryStorage({
            [RECENT_INDICATORS_KEY]: JSON.stringify({
                version: 1,
                ids: ['vwap', 'sma', 'ema', 'wma', 'rsi', 'macd', 'atr', 'cci', 'roc', 'obv'],
            }),
        });
        expect(loadRecentIndicators(storage)).toEqual([
            'sma',
            'ema',
            'wma',
            'rsi',
            'macd',
            'atr',
            'cci',
            'roc',
        ]);
        expect(loadRecentIndicators(memoryStorage({ [RECENT_INDICATORS_KEY]: 'nope' }))).toEqual(
            [],
        );
    });

    it('a throwing setItem does not throw out', () => {
        const storage = blocked();
        expect(pushRecentIndicator('rsi', storage)).toEqual(['rsi']);
        expect(pushRecentIndicator('sma', storage)).toEqual(['sma', 'rsi']);
        expect(loadRecentIndicators(storage)).toEqual(['sma', 'rsi']);
    });
});
