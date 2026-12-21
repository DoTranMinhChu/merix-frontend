// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot } from 'solid-js';
import type { MarketAsset } from '@core/api/market';
import { WATCHLISTS_KEY } from '../workspace/watchlists';
import { createWatchlistStore, defaultWatchColumns } from './watchlists';

const fetchQuotes = vi.hoisted(() => vi.fn());
vi.mock('../data/symbols', () => ({ fetchQuotes }));

function memoryStorage() {
    const data = new Map<string, string>();
    return {
        data,
        getItem: (k: string) => data.get(k) ?? null,
        setItem: vi.fn((k: string, v: string) => void data.set(k, v)),
        removeItem: (k: string) => void data.delete(k),
        clear: () => data.clear(),
        key: () => null,
        length: 0,
    } satisfies Storage & { data: Map<string, string> };
}

const asset = (symbol: string) => ({ symbol }) as MarketAsset;

let dispose: () => void;
const make = (storage: Storage | null) =>
    createRoot((d) => {
        dispose = d;
        return createWatchlistStore(storage, 'vi');
    });

beforeEach(() => {
    fetchQuotes.mockReset();
    fetchQuotes.mockImplementation(
        async (symbols: string[]) =>
            new Map(symbols.filter((s) => s !== 'XYZ').map((s) => [s, asset(s)])),
    );
});
afterEach(() => dispose?.());

describe('createWatchlistStore', () => {
    it('add writes merix.watchlists and tells the page; a second add is present', () => {
        const storage = memoryStorage();
        const heard = vi.fn();
        window.addEventListener('merix-watchlist', heard);
        const { state, actions } = make(storage);
        expect(actions.add('FPT')).toBe('added');
        expect(storage.setItem).toHaveBeenCalledWith(
            WATCHLISTS_KEY,
            expect.stringContaining('"FPT"'),
        );
        expect(heard).toHaveBeenCalledTimes(1);
        expect(state.lists[0]!.symbols).toEqual(['FPT']);
        expect(actions.add('FPT')).toBe('present');
        window.removeEventListener('merix-watchlist', heard);
    });

    it('add says full at 100 symbols', () => {
        const storage = memoryStorage();
        const symbols = Array.from({ length: 100 }, (_v, i) => `S${i}`);
        storage.data.set(
            WATCHLISTS_KEY,
            JSON.stringify({
                version: 1,
                lists: [{ id: 'default', name: '', symbols, sort: null }],
                active: 0,
                columns: null,
            }),
        );
        const { actions } = make(storage);
        expect(actions.add('FPT')).toBe('full');
    });

    it('follows another tab through the storage event', () => {
        const storage = memoryStorage();
        const { state } = make(storage);
        const newValue = JSON.stringify({
            version: 1,
            lists: [{ id: 'default', name: '', symbols: ['VCB'], sort: null }],
            active: 0,
            columns: null,
        });
        window.dispatchEvent(new StorageEvent('storage', { key: WATCHLISTS_KEY, newValue }));
        expect(state.lists[0]!.symbols).toContain('VCB');
        // Chỉ đọc theo: không ghi lại.
        expect(storage.setItem).not.toHaveBeenCalled();
        // Giá trị hỏng từ tab khác thì bỏ qua.
        window.dispatchEvent(new StorageEvent('storage', { key: WATCHLISTS_KEY, newValue: '{' }));
        expect(state.lists[0]!.symbols).toEqual(['VCB']);
    });

    it('importFile keeps real symbols in a new list named after the file', async () => {
        const { state, actions } = make(memoryStorage());
        const result = await actions.importFile('Banks.csv', 'Symbol\nVCB\nXYZ\nBID\n');
        expect(result).toEqual({ added: ['VCB', 'BID'], skipped: ['XYZ'] });
        expect(state.lists).toHaveLength(2);
        expect(state.lists[1]).toMatchObject({ name: 'Banks', symbols: ['VCB', 'BID'] });
        expect(state.active).toBe(1);
        // Tên trùng thì thêm số.
        await actions.importFile('Banks.txt', 'VCB\n');
        expect(state.lists[2]!.name).toBe('Banks (2)');
    });

    it('importFile keeps at most 100 symbols and skips the rest', async () => {
        const { state, actions } = make(memoryStorage());
        const symbols = Array.from({ length: 130 }, (_v, i) => `S${i}`);
        const result = await actions.importFile('big.txt', symbols.join('\n'));
        expect(result.added).toHaveLength(100);
        expect(result.skipped).toEqual(symbols.slice(100));
        expect(state.lists[1]!.symbols).toHaveLength(100);
    });

    it('importFile refuses a text over MAX_IMPORT_BYTES and makes no list', async () => {
        const storage = memoryStorage();
        const { state, actions } = make(storage);
        await expect(actions.importFile('a.txt', 'A'.repeat(1_000_001))).rejects.toMatchObject({
            code: 'TOO_LARGE',
        });
        expect(state.lists).toHaveLength(1);
        expect(fetchQuotes).not.toHaveBeenCalled();
        expect(storage.setItem).not.toHaveBeenCalled();
    });

    it('importFile with no real symbol makes no list', async () => {
        const { state, actions } = make(memoryStorage());
        expect(await actions.importFile('x.txt', 'XYZ\n')).toEqual({ added: [], skipped: ['XYZ'] });
        expect(state.lists).toHaveLength(1);
    });

    it('removeList(0) does nothing; names are checked', () => {
        const storage = memoryStorage();
        const { state, actions } = make(storage);
        actions.removeList(0);
        expect(state.lists).toHaveLength(1);
        expect(storage.setItem).not.toHaveBeenCalled();
        expect(actions.newList('  ')).toBe('empty');
        // Tên hiển thị của danh mục mặc định cũng là tên đã dùng.
        expect(actions.newList('danh mục của tôi')).toBe('taken');
        expect(actions.newList('Banks')).toBeNull();
        expect(state.lists[1]!.name).toBe('Banks');
        expect(actions.rename(1, 'Banks')).toBeNull();
        expect(actions.duplicate(1, 'banks')).toBe('taken');
    });

    it('defaultWatchColumns by layout mode', () => {
        expect(defaultWatchColumns('phone')).toEqual(['last', 'changePercent']);
        expect(defaultWatchColumns('desktop')).toEqual(['last', 'change', 'changePercent']);
        expect(defaultWatchColumns('tablet')).toEqual(['last', 'change', 'changePercent']);
    });
});
