import { describe, expect, it } from 'vitest';
import {
    DEFAULT_LIST_ID,
    LEGACY_WATCHLIST_KEY,
    MAX_LISTS,
    MAX_LIST_SYMBOLS,
    SYMBOL_PATTERN,
    WATCHLISTS_KEY,
    addImportedList,
    addList,
    addSymbol,
    clearList,
    defaultSymbols,
    duplicateList,
    isFull,
    loadWatchlists,
    moveSymbol,
    readWatchlists,
    removeList,
    removeSymbol,
    renameList,
    saveWatchlists,
    selectList,
    setColumns,
    setSort,
    withDefaultSymbols,
    type WatchlistState,
} from './watchlists';

function fakeStorage(initial: Record<string, string> = {}) {
    const map = new Map(Object.entries(initial));
    const sets: string[] = [];
    const removes: string[] = [];
    const storage = {
        getItem: (k: string) => map.get(k) ?? null,
        setItem: (k: string, v: string) => {
            sets.push(k);
            map.set(k, v);
        },
        removeItem: (k: string) => {
            removes.push(k);
            map.delete(k);
        },
    } as unknown as Storage;
    return { storage, map, sets, removes };
}

const stored = (lists: unknown[], extra: object = {}) =>
    JSON.stringify({ version: 1, lists, active: 0, columns: null, ...extra });
const def = (symbols: string[] = []) => ({ id: 'default', name: '', symbols, sort: null });

describe('readWatchlists', () => {
    it('defaults when nothing is stored', () => {
        expect(readWatchlists(null, null)).toEqual({
            state: {
                version: 1,
                lists: [{ id: 'default', name: '', symbols: [], sort: null }],
                active: 0,
                columns: null,
            },
            source: 'default',
        });
    });

    it('takes the legacy list, filtered and de-duplicated', () => {
        const r = readWatchlists(null, '["FPT","VCB","FPT","<x>"]');
        expect(r.source).toBe('legacy');
        expect(defaultSymbols(r.state)).toEqual(['FPT', 'VCB']);
    });

    it('falls back to legacy when the new key is corrupt or of an unknown version', () => {
        expect(defaultSymbols(readWatchlists('{', '["HPG"]').state)).toEqual(['HPG']);
        const v2 = '{"version":2,"lists":[]}';
        expect(readWatchlists(v2, '["HPG"]').source).toBe('legacy');
        expect(readWatchlists(v2, null).source).toBe('default');
    });

    it('normalises what it reads', () => {
        const many = Array.from({ length: 150 }, (_v, i) => `S${i}`);
        const a = readWatchlists(stored([def([...many, '<x>'])]), null).state;
        expect(defaultSymbols(a)).toHaveLength(100);

        const b = readWatchlists(
            stored([
                def(),
                { id: 'default', name: 'x', symbols: [] },
                { id: 'a', name: 'n'.repeat(60) },
            ]),
            null,
        ).state;
        expect(new Set(b.lists.map((l) => l.id)).size).toBe(3);
        expect(b.lists[2]!.name).toHaveLength(40);

        const c = readWatchlists(
            stored([def(), { id: 'a', name: 'A' }], { active: 9 }),
            null,
        ).state;
        expect(c.active).toBe(0);

        const lists = Array.from({ length: 25 }, (_v, i) => ({ id: `l${i}`, name: `L${i}` }));
        const d = readWatchlists(stored([def(), ...lists]), null).state;
        expect(d.lists).toHaveLength(MAX_LISTS);

        const e = readWatchlists(stored([{ id: 'a', name: 'A' }], { active: 0 }), null).state;
        expect(e.lists[0]!.id).toBe(DEFAULT_LIST_ID);
        expect(e.lists[1]!.id).toBe('a');
        expect(e.active).toBe(1);
    });

    it('drops invalid columns and sorts', () => {
        const s = readWatchlists(
            stored([{ ...def(), sort: { column: 'last', dir: 'sideways' } }], {
                columns: ['last', 'nope', 'last', 'name'],
            }),
            null,
        ).state;
        expect(s.lists[0]!.sort).toBeNull();
        expect(s.columns).toEqual(['last', 'name']);
    });
});

describe('loadWatchlists', () => {
    it('moves the legacy key once', () => {
        const f = fakeStorage({ [LEGACY_WATCHLIST_KEY]: '["FPT"]' });
        expect(defaultSymbols(loadWatchlists(f.storage))).toEqual(['FPT']);
        expect(f.sets).toEqual([WATCHLISTS_KEY]);
        expect(f.removes).toEqual([LEGACY_WATCHLIST_KEY]);
        f.sets.length = 0;
        expect(defaultSymbols(loadWatchlists(f.storage))).toEqual(['FPT']);
        expect(f.sets).toEqual([]);
    });

    it('prefers a valid new key and removes the old one', () => {
        const f = fakeStorage({
            [WATCHLISTS_KEY]: stored([def(['VCB'])]),
            [LEGACY_WATCHLIST_KEY]: '["HPG"]',
        });
        expect(defaultSymbols(loadWatchlists(f.storage))).toEqual(['VCB']);
        expect(f.removes).toEqual([LEGACY_WATCHLIST_KEY]);
        expect(f.sets).toEqual([]);
    });

    it('uses legacy when the new key is corrupt', () => {
        const f = fakeStorage({ [WATCHLISTS_KEY]: '{', [LEGACY_WATCHLIST_KEY]: '["HPG"]' });
        expect(defaultSymbols(loadWatchlists(f.storage))).toEqual(['HPG']);
        // Khoá mới hỏng hoặc phiên bản lạ: chỉ đọc khoá cũ trong bộ nhớ, không ghi, không xoá.
        expect(f.sets).toEqual([]);
        expect(f.removes).toEqual([]);
        expect(f.map.get(WATCHLISTS_KEY)).toBe('{');
        expect(f.map.get(LEGACY_WATCHLIST_KEY)).toBe('["HPG"]');
    });

    it('never overwrites a corrupt key when there is nothing to move', () => {
        const f = fakeStorage({ [WATCHLISTS_KEY]: '{' });
        expect(defaultSymbols(loadWatchlists(f.storage))).toEqual([]);
        expect(f.sets).toEqual([]);
        expect(f.map.get(WATCHLISTS_KEY)).toBe('{');
    });

    it('swallows storage errors', () => {
        const boom = () => {
            throw new DOMException('no', 'SecurityError');
        };
        const bad = { getItem: boom, setItem: boom, removeItem: boom } as unknown as Storage;
        expect(defaultSymbols(loadWatchlists(bad))).toEqual([]);
        expect(saveWatchlists(readWatchlists(null, null).state, bad)).toBe('failed');
        expect(defaultSymbols(loadWatchlists(null))).toEqual([]);
    });

    it('keeps the legacy key when the move could not be written', () => {
        const f = fakeStorage({ [LEGACY_WATCHLIST_KEY]: '["FPT"]' });
        f.storage.setItem = () => {
            throw new Error('quota');
        };
        expect(defaultSymbols(loadWatchlists(f.storage))).toEqual(['FPT']);
        expect(f.removes).toEqual([]);
    });

    it('round-trips through saveWatchlists, sort included', () => {
        const f = fakeStorage();
        let s = readWatchlists(null, null).state;
        s = setSort(addList(s, 'B'), { column: 'last', dir: 'desc' });
        expect(saveWatchlists(s, f.storage)).toBe('saved');
        const back = loadWatchlists(f.storage);
        expect(back.lists[1]!.sort).toEqual({ column: 'last', dir: 'desc' });
        expect(back.lists[0]!.sort).toBeNull();
    });
});

describe('operations', () => {
    const base = (): WatchlistState => readWatchlists(null, null).state;

    it('adds, removes and moves symbols', () => {
        let s = addSymbol(addSymbol(addSymbol(base(), 'FPT'), 'VCB'), 'HPG');
        s = addSymbol(s, 'FPT');
        s = addSymbol(s, '<x>');
        expect(defaultSymbols(s)).toEqual(['FPT', 'VCB', 'HPG']);
        expect(defaultSymbols(moveSymbol(s, 'HPG', -1))).toEqual(['FPT', 'HPG', 'VCB']);
        expect(defaultSymbols(moveSymbol(s, 'FPT', -1))).toEqual(['FPT', 'VCB', 'HPG']);
        expect(defaultSymbols(removeSymbol(s, 'VCB'))).toEqual(['FPT', 'HPG']);
    });

    it('is full at 100 and refuses more', () => {
        const syms = Array.from({ length: MAX_LIST_SYMBOLS }, (_v, i) => `S${i}`);
        const s = withDefaultSymbols(base(), syms);
        expect(isFull(s)).toBe(true);
        expect(addSymbol(s, 'FPT')).toBe(s);
    });

    it('manages lists; the default one cannot be removed', () => {
        let s = addList(base(), 'B');
        expect(s.active).toBe(1);
        s = renameList(s, 1, 'C');
        s = addSymbol(s, 'FPT');
        s = duplicateList(s, 1, 'C (2)');
        expect(s.lists.map((l) => l.name)).toEqual(['', 'C', 'C (2)']);
        expect(s.lists[2]!.symbols).toEqual(['FPT']);
        expect(removeList(s, 0)).toBe(s);
        s = removeList(s, 2);
        expect(s.lists).toHaveLength(2);
        expect(s.active).toBe(1);
        expect(clearList(s).lists[1]!.symbols).toEqual([]);
        expect(selectList(s, 0).active).toBe(0);
        expect(selectList(s, 7)).toBe(s);
        expect(setColumns(s, ['last']).columns).toEqual(['last']);
        expect(addImportedList(s, 'I', ['A', 'A', '<x>']).lists[2]!.symbols).toEqual(['A']);
    });
});

describe('list ids', () => {
    it('new lists get unique w- ids', () => {
        const base = readWatchlists(null, null).state;
        const ids = [addList(base, 'A'), addList(base, 'A')].map((s) => s.lists[1]!.id);
        for (const id of ids) expect(id).toMatch(/^w-[0-9a-f-]{36}$/);
        expect(ids[0]).not.toBe(ids[1]);
    });

    it('repairs empty and duplicate ids the same way on every read', () => {
        const raw = stored([def(), { id: '', name: 'A' }, { id: 'x' }, { id: 'x' }]);
        const read = () => readWatchlists(raw, null).state.lists.map((l) => l.id);
        expect(new Set(read()).size).toBe(4);
        expect(read()).toEqual(read());
    });

    it('gives different lists at the same position different repaired ids', () => {
        const id = (name: string, symbols: string[]) =>
            readWatchlists(stored([def(), { id: '', name, symbols }]), null).state.lists[1]!.id;
        expect(id('A', ['FPT'])).not.toBe(id('B', ['FPT']));
        expect(id('A', ['FPT'])).not.toBe(id('A', ['VCB']));
        expect(id('A', ['FPT'])).toMatch(/^w-repair-1-[0-9a-f]+$/);
    });
});

describe('SYMBOL_PATTERN', () => {
    it('starts with a letter or digit, so dots alone are never a symbol', () => {
        for (const ok of ['FPT', 'E1VFVN30', 'BRK.B', 'A', 'X'.repeat(20)])
            expect(SYMBOL_PATTERN.test(ok)).toBe(true);
        for (const bad of ['.', '..', '-X', '_A', '.FPT', 'fpt', '', 'X'.repeat(21)])
            expect(SYMBOL_PATTERN.test(bad)).toBe(false);
    });
});
