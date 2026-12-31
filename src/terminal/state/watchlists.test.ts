// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot, createSignal } from 'solid-js';
import type { MarketAsset } from '@core/api/market';
import { WATCHLISTS_KEY } from '../workspace/watchlists';
import { createQuoteStore, createWatchlistStore, defaultWatchColumns } from './watchlists';

const fetchQuotes = vi.hoisted(() => vi.fn());
vi.mock('../data/symbols', () => ({ BATCH: 90, fetchQuotes }));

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

    it('a page woken from bfcache reads what other pages stored meanwhile', () => {
        const storage = memoryStorage();
        const { state, actions } = make(storage);
        actions.add('FPT');
        const other = JSON.parse(storage.data.get(WATCHLISTS_KEY)!);
        other.lists[0].symbols.push('VCB');
        storage.data.set(WATCHLISTS_KEY, JSON.stringify(other));
        window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
        actions.add('HPG');
        expect(state.lists[0]!.symbols).toEqual(['FPT', 'VCB', 'HPG']);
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
        expect(result).toEqual({ added: ['VCB', 'BID'], skipped: ['XYZ'], truncated: 0 });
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

    it('import caps at 2000 symbols', async () => {
        // Toàn mã lạ: không có trần thì tệp lớn thành hàng nghìn lượt gọi nối tiếp.
        fetchQuotes.mockImplementation(async () => new Map());
        const { state, actions } = make(memoryStorage());
        const symbols = Array.from({ length: 2050 }, (_v, i) => `S${i}`);
        const result = await actions.importFile('big.txt', symbols.join('\n'));
        expect(result.truncated).toBe(50);
        const asked = fetchQuotes.mock.calls.flatMap(([chunk]) => chunk as string[]);
        expect(asked).toEqual(symbols.slice(0, 2000));
        // Lô nhập bằng lô giá (`BATCH` 90): mỗi lô đúng một lượt `fetchQuotes` không bị chia nhỏ.
        expect(fetchQuotes).toHaveBeenCalledTimes(Math.ceil(2000 / 90));
        expect(result.skipped).toEqual(symbols.slice(0, 2000));
        expect(state.lists).toHaveLength(1);

        // Mã có thật trong 2.000 mã đầu vẫn vào danh mục (tối đa `MAX_LIST_SYMBOLS`).
        fetchQuotes.mockImplementation(
            async (chunk: string[]) => new Map(chunk.map((s) => [s, asset(s)])),
        );
        const full = await actions.importFile('big.txt', symbols.join('\n'));
        expect(full.truncated).toBe(50);
        expect(state.lists[1]!.symbols).toEqual(symbols.slice(0, 100));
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
        expect(await actions.importFile('x.txt', 'XYZ\n')).toEqual({
            added: [],
            skipped: ['XYZ'],
            truncated: 0,
        });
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

const list = (id: string, name: string, symbols: string[] = []) => ({
    id,
    name,
    symbols,
    sort: null,
});
const stateOf = (lists: ReturnType<typeof list>[], active: number, columns: string[] | null) =>
    JSON.stringify({ version: 1, lists, active, columns });

describe('createWatchlistStore: tabs, undo, saving', () => {
    it('a change from another tab keeps this tab on its own open list and columns', () => {
        const storage = memoryStorage();
        storage.data.set(
            WATCHLISTS_KEY,
            stateOf(
                [list('default', ''), list('l2', 'Banks', ['VCB']), list('l3', 'Tech', ['FPT'])],
                2,
                ['last'],
            ),
        );
        const { state, actions } = make(storage);
        // Tab kia xoá "Banks", thêm HPG vào "Tech" và đang mở danh mục mặc định.
        const newValue = stateOf(
            [list('default', '', ['SSI']), list('l3', 'Tech', ['FPT', 'HPG'])],
            0,
            null,
        );
        window.dispatchEvent(new StorageEvent('storage', { key: WATCHLISTS_KEY, newValue }));
        expect(state.active).toBe(1);
        expect(state.lists[1]).toMatchObject({ id: 'l3', symbols: ['FPT', 'HPG'] });
        expect(state.columns).toEqual(['last']);
        actions.add('VCB');
        expect(state.lists[1]!.symbols).toEqual(['FPT', 'HPG', 'VCB']);
        expect(state.lists[0]!.symbols).toEqual(['SSI']);
        // Danh mục đang mở bị tab kia xoá: về danh mục mặc định.
        const gone = stateOf([list('default', '', ['SSI'])], 0, null);
        window.dispatchEvent(new StorageEvent('storage', { key: WATCHLISTS_KEY, newValue: gone }));
        expect(state.active).toBe(0);
    });

    it('clear can be undone, and the undo is saved', () => {
        const storage = memoryStorage();
        const store = make(storage);
        store.actions.add('FPT');
        store.actions.add('VCB');
        store.actions.clear();
        expect(store.state.lists[0]!.symbols).toEqual([]);
        expect(store.undoNotice()).toBe('Đã xoá hết mã');
        store.actions.undo();
        expect(store.state.lists[0]!.symbols).toEqual(['FPT', 'VCB']);
        expect(JSON.parse(storage.data.get(WATCHLISTS_KEY)!).lists[0].symbols).toEqual([
            'FPT',
            'VCB',
        ]);
        expect(store.undoNotice()).toBeNull();
    });

    it('a deleted list comes back in its place and opens', () => {
        const store = make(memoryStorage());
        store.actions.newList('Banks');
        store.actions.add('VCB');
        store.actions.newList('Tech');
        store.actions.removeList(1);
        expect(store.state.lists.map((l) => l.name)).toEqual(['', 'Tech']);
        expect(store.undoNotice()).toBe('Đã xoá danh mục “Banks”');
        store.actions.undo();
        expect(store.state.lists.map((l) => l.name)).toEqual(['', 'Banks', 'Tech']);
        expect(store.state.lists[1]!.symbols).toEqual(['VCB']);
        expect(store.state.active).toBe(1);
    });

    it('the undo goes after a few seconds or on the next change', () => {
        vi.useFakeTimers();
        try {
            const store = make(memoryStorage());
            store.actions.add('FPT');
            store.actions.clear();
            vi.advanceTimersByTime(8000);
            expect(store.undoNotice()).toBeNull();
            store.actions.add('FPT');
            store.actions.clear();
            store.actions.add('HPG');
            expect(store.undoNotice()).toBeNull();
            store.actions.undo();
            expect(store.state.lists[0]!.symbols).toEqual(['HPG']);
        } finally {
            vi.useRealTimers();
        }
    });

    it("a change from another tab drops the undo, so it cannot overwrite that tab's edit", () => {
        const storage = memoryStorage();
        const store = make(storage);
        store.actions.add('FPT');
        store.actions.clear();
        // Tab kia thêm HPG vào danh mục vừa bị xoá hết mã, trong lúc lượt hoàn tác còn sống.
        const newValue = stateOf([list('default', '', ['HPG'])], 0, null);
        window.dispatchEvent(new StorageEvent('storage', { key: WATCHLISTS_KEY, newValue }));
        expect(store.undoNotice()).toBeNull();
        store.actions.undo();
        expect(store.state.lists[0]!.symbols).toEqual(['HPG']);
    });

    it('says so when the browser will not save', () => {
        const storage = memoryStorage();
        storage.setItem.mockImplementation(() => {
            throw new DOMException('full', 'QuotaExceededError');
        });
        const store = make(storage);
        expect(store.notSaved()).toBe(false);
        store.actions.add('FPT');
        expect(store.notSaved()).toBe('failed');
        storage.setItem.mockImplementation((k: string, v: string) => void storage.data.set(k, v));
        store.actions.add('VCB');
        expect(store.notSaved()).toBe(false);
        storage.data.set(WATCHLISTS_KEY, '{"version":2}');
        store.actions.add('HPG');
        expect(store.notSaved()).toBe('newer');
        expect(storage.data.get(WATCHLISTS_KEY)).toBe('{"version":2}');
    });
});

describe('createQuoteStore', () => {
    it('quotes refresh when stale and visible', async () => {
        vi.useFakeTimers();
        const visibility = (state: DocumentVisibilityState) => {
            Object.defineProperty(document, 'visibilityState', {
                value: state,
                configurable: true,
            });
            document.dispatchEvent(new Event('visibilitychange'));
        };
        try {
            const [open, setOpen] = createSignal(false);
            createRoot((d) => {
                dispose = d;
                createQuoteStore().watch(() => ['FPT', 'VCB'], open);
            });
            const minutes = (n: number) => vi.advanceTimersByTimeAsync(n * 60_000);
            // Giá nạp lúc t0, lệch pha với bộ đếm (gắn từ 30 giây trước).
            await vi.advanceTimersByTimeAsync(30_000);
            setOpen(true);
            expect(fetchQuotes).toHaveBeenCalledTimes(1);
            await minutes(4);
            visibility('visible');
            expect(fetchQuotes).toHaveBeenCalledTimes(1);
            // Tới t0 + 6 phút, chỉ nhờ bộ đếm: đã làm mới đúng một lần.
            await minutes(2);
            expect(fetchQuotes).toHaveBeenCalledTimes(2);
            expect(fetchQuotes).toHaveBeenLastCalledWith(['FPT', 'VCB'], expect.any(AbortSignal));
            // Trang ẩn: bộ đếm 5 phút không gọi; hiện lại khi giá đã cũ thì gọi ngay.
            visibility('hidden');
            await minutes(20);
            expect(fetchQuotes).toHaveBeenCalledTimes(2);
            visibility('visible');
            expect(fetchQuotes).toHaveBeenCalledTimes(3);
        } finally {
            Object.defineProperty(document, 'visibilityState', {
                value: 'visible',
                configurable: true,
            });
            vi.useRealTimers();
        }
    });

    it('loads only missing symbols, ignores reorders, and waits until the panel is open', async () => {
        const [symbols, setSymbols] = createSignal<readonly string[]>(['FPT', 'VCB']);
        const [open, setOpen] = createSignal(false);
        const store = createRoot((d) => {
            dispose = d;
            const s = createQuoteStore();
            s.watch(symbols, open);
            return s;
        });
        await Promise.resolve();
        expect(fetchQuotes).not.toHaveBeenCalled();
        setOpen(true);
        expect(fetchQuotes).toHaveBeenLastCalledWith(['FPT', 'VCB'], expect.any(AbortSignal));
        await vi.waitFor(() => expect(store.quote('VCB')).toBeTruthy());
        setSymbols(['VCB', 'FPT']);
        setOpen(false);
        setOpen(true);
        expect(fetchQuotes).toHaveBeenCalledTimes(1);
        setSymbols(['VCB', 'FPT', 'HPG']);
        expect(fetchQuotes).toHaveBeenLastCalledWith(['HPG'], expect.any(AbortSignal));
        expect(fetchQuotes).toHaveBeenCalledTimes(2);
    });
});
