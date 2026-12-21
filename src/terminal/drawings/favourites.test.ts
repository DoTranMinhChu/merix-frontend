import { describe, expect, it } from 'vitest';
import { FAVOURITES_KEY, loadFavourites, toggleFavourite } from './favourites';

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

describe('drawing favourites', () => {
    it('saves and reads { version: 1, kinds }', () => {
        const storage = memoryStorage();
        let kinds = toggleFavourite([], 'ray', storage);
        kinds = toggleFavourite(kinds, 'fib', storage);
        expect(kinds).toEqual(['ray', 'fib']);
        expect(JSON.parse(storage.data.get(FAVOURITES_KEY)!)).toEqual({
            version: 1,
            kinds: ['ray', 'fib'],
        });
        expect(loadFavourites(storage)).toEqual(['ray', 'fib']);
        expect(toggleFavourite(kinds, 'ray', storage)).toEqual(['fib']);
        expect(loadFavourites(storage)).toEqual(['fib']);
    });

    it('drops unknown kinds and repeats, keeps the rest', () => {
        const storage = memoryStorage({
            [FAVOURITES_KEY]: JSON.stringify({
                version: 1,
                kinds: ['ray', 'sparkle', 7, 'ray', 'fib'],
            }),
        });
        expect(loadFavourites(storage)).toEqual(['ray', 'fib']);
    });

    it('broken JSON, another version, blocked or absent storage give no favourites', () => {
        expect(loadFavourites(memoryStorage({ [FAVOURITES_KEY]: '{' }))).toEqual([]);
        expect(
            loadFavourites(
                memoryStorage({ [FAVOURITES_KEY]: JSON.stringify({ version: 2, kinds: ['ray'] }) }),
            ),
        ).toEqual([]);
        expect(loadFavourites(memoryStorage({ [FAVOURITES_KEY]: '["ray"]' }))).toEqual([]);
        const blocked = {
            ...memoryStorage(),
            getItem: () => {
                throw new Error('SecurityError');
            },
            setItem: () => {
                throw new Error('QuotaExceededError');
            },
        };
        expect(loadFavourites(blocked)).toEqual([]);
        expect(loadFavourites(null)).toEqual([]);
        // Không lưu được thì ngôi sao vẫn còn trong phiên.
        expect(toggleFavourite([], 'ray', blocked)).toEqual(['ray']);
        expect(toggleFavourite(['ray'], 'fib', null)).toEqual(['ray', 'fib']);
    });
});
