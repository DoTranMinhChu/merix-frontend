import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { Drawing } from '@merix/chart';
import { sessionTime } from '@merix/market';
import type { CellStatus, ChartCell } from '../chartCell';
import { bindCellDrawings, RETRY_MS } from './bind';
import { createDrawingDocs, type DocNotice, type DrawingDocs } from './docs';
import { fakeDrawings, type FakeDrawings } from './fakeDrawings';

const style = {
    color: '#60A5FA',
    lineWidth: 1.5,
    lineStyle: 'solid',
    opacity: 1,
    fill: true,
    fontSize: 12,
} as const;

function line(id: string, price = 100): Drawing {
    return {
        id,
        kind: 'trendline',
        anchors: [
            { time: sessionTime('2026-01-05'), price },
            { time: sessionTime('2026-01-06'), price },
        ],
        style,
        locked: false,
        visible: true,
        // Hình vẽ trên ô mang mã của ô; tài liệu bỏ trường này khi ghi.
        symbols: ['FPT'],
    };
}

function memoryStorage(init: Record<string, string> = {}): Storage {
    const map = new Map(Object.entries(init));
    return {
        get length() {
            return map.size;
        },
        key: (i) => [...map.keys()][i] ?? null,
        getItem: (k) => map.get(k) ?? null,
        setItem: (k, v) => void map.set(k, String(v)),
        removeItem: (k) => void map.delete(k),
        clear: () => map.clear(),
    };
}

/** Ô giả: engine vẽ giả và trạng thái tải do test phát. */
function fakeCell(): {
    cell: ChartCell;
    drawings: FakeDrawings;
    reload: Mock;
    status(s: CellStatus): void;
} {
    const drawings = fakeDrawings();
    const listeners = new Set<(s: CellStatus) => void>();
    let current: CellStatus = { kind: 'loading' };
    const reload = vi.fn(async () => {});
    const cell = {
        chart: { drawings: () => drawings },
        reload,
        onStatus(cb: (s: CellStatus) => void) {
            listeners.add(cb);
            cb(current);
            return () => void listeners.delete(cb);
        },
    } as unknown as ChartCell;
    return {
        cell,
        drawings,
        reload,
        status(s) {
            current = s;
            for (const cb of listeners) cb(s);
        },
    };
}

const ready = (symbol: string, priceBasis: string | null = null): CellStatus => ({
    kind: 'ready',
    first: '2026-01-02',
    last: '2026-12-18',
    unit: 'VND',
    symbol,
    priceBasis,
});

const ids = (d: FakeDrawings) => d.all().map((x) => x.id);
const OLD = '2026-01-01T00:00:00.000000Z';
const NEW = '2026-12-09T14:20:31.123456Z';

let storage: Storage;
let setItem: Mock;
let notify: Mock<(n: DocNotice) => void>;
let fetchAdjustments: Mock;
let target: Window;
let docs: DrawingDocs;

function setup(init: Record<string, string> = {}) {
    storage = memoryStorage(init);
    setItem = vi.spyOn(storage, 'setItem') as unknown as Mock;
    docs = createDrawingDocs({ storage, fetchAdjustments, notify, target });
}

/** Hai khung hình (`requestAnimationFrame` giả 16 ms): đủ để lần gắn hoãn sau khung đầu chạy. */
const frames = () => vi.advanceTimersByTime(32);

/** Một ô đã gắn vào `symbol` và đã báo `ready`. */
function boundCell(symbol = 'FPT', basis: string | null = null, on = { docs, target }) {
    const c = fakeCell();
    const bound = bindCellDrawings(c.cell, on.docs, { target: on.target });
    bound.setSymbol(symbol);
    c.status(ready(symbol, basis));
    frames();
    return { ...c, bound };
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 16));
    vi.stubGlobal(
        'cancelAnimationFrame',
        vi.fn((id: ReturnType<typeof setTimeout>) => clearTimeout(id)),
    );
    notify = vi.fn();
    fetchAdjustments = vi.fn(async () => ({ basis: null, items: [] }));
    target = new EventTarget() as unknown as Window;
    setup();
});
afterEach(() => {
    docs.dispose();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    // Spy trên `JSON.stringify` (và mọi `vi.spyOn` khác) không được sống sang test sau.
    vi.restoreAllMocks();
});

describe('bindCellDrawings', () => {
    it('two cells on one symbol see each other', () => {
        const a = boundCell();
        const b = boundCell();
        expect(a.bound.state()).toBe('ready');
        expect(b.bound.state()).toBe('ready');

        a.drawings.edit(line('d-1'));
        expect(ids(b.drawings)).toEqual([]);
        vi.advanceTimersByTime(150);
        expect(ids(b.drawings)).toEqual(['d-1']);
        expect(setItem).toHaveBeenCalledTimes(1);
        expect(JSON.parse(storage.getItem('merix.drawings.FPT')!).drawings[0].symbols).toBe(
            undefined,
        );
        // Ô B không ghi lại bản vừa nhận.
        vi.advanceTimersByTime(1000);
        expect(setItem).toHaveBeenCalledTimes(1);
    });

    it('no echo', () => {
        const a = boundCell();
        const b = boundCell();
        const publish = vi.spyOn(docs, 'publish');
        a.drawings.edit(line('d-1'));
        a.drawings.edit(line('d-1', 120));
        vi.advanceTimersByTime(150);
        // Hai lần sửa dồn thành một lần ghi; bản B nhận không quay lại.
        expect(publish).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(1000);
        expect(publish).toHaveBeenCalledTimes(1);
        expect(b.drawings.all()[0]!.anchors[0]!.price).toBe(120);
        expect(setItem).toHaveBeenCalledTimes(1);
    });

    it('hover and selection do not write', () => {
        const a = boundCell();
        a.drawings.edit(line('d-1'));
        vi.advanceTimersByTime(150);
        setItem.mockClear();
        // Bắt ngay ở ô: `docs.publish` cũng tự bỏ bản trùng, nên chỉ đếm `setItem` thì không đủ.
        const publish = vi.spyOn(docs, 'publish');
        a.drawings.select('d-1');
        a.drawings.highlight('d-1');
        a.drawings.select(null);
        vi.advanceTimersByTime(1000);
        expect(publish).not.toHaveBeenCalled();
        expect(setItem).not.toHaveBeenCalled();
    });

    it('an edit pending in the debounce window loses to a publish from another cell', () => {
        // Ghim hành vi "ghi sau thắng" (shortcut trong `bind.ts`): ghi vội trong `apply` là sai.
        const a = boundCell();
        const b = boundCell();
        b.drawings.edit(line('d-b'));
        vi.advanceTimersByTime(100);
        a.drawings.edit(line('d-a'));
        vi.advanceTimersByTime(50);
        expect(ids(a.drawings)).toEqual(['d-b']);
        vi.advanceTimersByTime(1000);
        expect(ids(a.drawings)).toEqual(['d-b']);
        expect(ids(b.drawings)).toEqual(['d-b']);
        expect(
            JSON.parse(storage.getItem('merix.drawings.FPT')!).drawings.map((d: Drawing) => d.id),
        ).toEqual(['d-b']);
        expect(setItem).toHaveBeenCalledTimes(1);
    });

    it('switching symbol flushes and clears', () => {
        const a = boundCell();
        a.drawings.edit(line('d-1'));
        vi.advanceTimersByTime(50);
        a.bound.setSymbol('HPG');
        expect(JSON.parse(storage.getItem('merix.drawings.FPT')!).drawings).toHaveLength(1);
        expect(a.drawings.all()).toEqual([]);
        expect(a.bound.state()).toBe('idle');
        // `ready` muộn của mã cũ không gắn ô vào mã cũ.
        a.status(ready('FPT'));
        expect(a.bound.state()).toBe('idle');
        frames();
        expect(a.bound.state()).toBe('idle');
        a.status({ kind: 'loading' });
        a.status(ready('HPG'));
        frames();
        expect(a.bound.state()).toBe('ready');
        vi.advanceTimersByTime(1000);
        expect(storage.getItem('merix.drawings.HPG')).toBeNull();
        expect(setItem).toHaveBeenCalledTimes(1);
    });

    it('pagehide flushes', () => {
        const a = boundCell();
        a.drawings.edit(line('d-1'));
        target.dispatchEvent(new Event('pagehide'));
        expect(setItem).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(1000);
        expect(setItem).toHaveBeenCalledTimes(1);
    });

    it('destroy flushes and detaches', () => {
        const a = boundCell();
        const b = boundCell();
        a.drawings.edit(line('d-1'));
        a.bound.destroy();
        expect(setItem).toHaveBeenCalledTimes(1);
        expect(ids(b.drawings)).toEqual(['d-1']);
        // Ô đã gỡ không nhận bản mới, không ghi nữa.
        b.drawings.edit(line('d-2'));
        vi.advanceTimersByTime(150);
        expect(ids(a.drawings)).toEqual(['d-1']);
        a.drawings.edit(line('d-3'));
        target.dispatchEvent(new Event('pagehide'));
        vi.advanceTimersByTime(1000);
        expect(setItem).toHaveBeenCalledTimes(2);
    });

    it('failed rebase locks the cell', async () => {
        fetchAdjustments.mockRejectedValue(new Error('TIMEOUT'));
        setup({
            'merix.drawings.FPT': JSON.stringify({
                version: 1,
                symbol: 'FPT',
                priceBasis: '2026-01-01T00:00:00.000000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
                drawings: [line('d-1')],
            }),
        });
        const a = boundCell('FPT', '2026-12-09T14:20:31.123456Z');
        const seen: string[] = [];
        a.bound.onState((s) => seen.push(s));
        expect(a.bound.state()).toBe('loading');
        await vi.waitFor(() => expect(a.bound.state()).toBe('failed'));
        expect(seen).toEqual(['failed']);
        expect(notify).toHaveBeenCalledWith('drawing.rebaseFailed');
        expect(a.drawings.all()).toEqual([]);
        expect(a.drawings.calls.cancel).toBeGreaterThan(0);
        a.drawings.edit(line('d-2'));
        vi.advanceTimersByTime(1000);
        target.dispatchEvent(new Event('pagehide'));
        expect(setItem).not.toHaveBeenCalled();
    });

    it('timeframe change does not reattach', () => {
        const attach = vi.spyOn(docs, 'attach');
        const a = boundCell();
        a.status({ kind: 'loading' });
        a.status(ready('FPT'));
        frames();
        expect(attach).toHaveBeenCalledTimes(1);
        expect(a.bound.state()).toBe('ready');
    });

    it('a new price basis reattaches and keeps the pending edit', async () => {
        const attach = vi.spyOn(docs, 'attach');
        const a = boundCell();
        fetchAdjustments.mockResolvedValue({ basis: NEW, items: [] });
        a.drawings.edit(line('d-1'));
        a.status(ready('FPT', NEW));
        frames();
        expect(attach).toHaveBeenCalledTimes(2);
        expect(attach.mock.calls[1]!.slice(0, 2)).toEqual(['FPT', NEW]);
        await vi.waitFor(() => expect(a.bound.state()).toBe('ready'));
        expect(ids(a.drawings)).toEqual(['d-1']);
        const saved = JSON.parse(storage.getItem('merix.drawings.FPT')!);
        expect(saved.priceBasis).toBe(NEW);
        expect(saved.drawings.map((d: Drawing) => d.id)).toEqual(['d-1']);
    });

    it('attaches only after the first frame has been painted', () => {
        const attach = vi.spyOn(docs, 'attach');
        const c = fakeCell();
        const bound = bindCellDrawings(c.cell, docs, { target });
        bound.setSymbol('FPT');
        c.status(ready('FPT'));
        expect(attach).not.toHaveBeenCalled();
        // Lượt `requestAnimationFrame` đầu chạy trước khi khung được vẽ: chưa gắn.
        vi.advanceTimersByTime(16);
        expect(attach).not.toHaveBeenCalled();
        vi.advanceTimersByTime(16);
        expect(attach).toHaveBeenCalledTimes(1);
        expect(bound.state()).toBe('ready');
    });

    it('a symbol switch or destroy cancels the deferred attach', () => {
        const attach = vi.spyOn(docs, 'attach');
        const a = fakeCell();
        const boundA = bindCellDrawings(a.cell, docs, { target });
        boundA.setSymbol('FPT');
        a.status(ready('FPT'));
        boundA.setSymbol('HPG');
        const b = fakeCell();
        const boundB = bindCellDrawings(b.cell, docs, { target });
        boundB.setSymbol('FPT');
        b.status(ready('FPT'));
        boundB.destroy();
        // Chính lần hẹn khung bị huỷ, không chỉ được `wants` chặn lúc chạy.
        expect(cancelAnimationFrame).toHaveBeenCalledTimes(2);
        frames();
        frames();
        expect(attach).not.toHaveBeenCalled();
        expect(boundA.state()).toBe('idle');
        expect(boundB.state()).toBe('idle');
    });

    it('a basis change on a shown cell locks it at once', () => {
        const a = boundCell();
        const attach = vi.spyOn(docs, 'attach');
        // Lượt tính lại chưa xong: ô còn `loading`.
        fetchAdjustments.mockReturnValue(new Promise(() => {}));
        a.drawings.edit(line('d-1'));
        const cancels = a.drawings.calls.cancel;
        a.status(ready('FPT', NEW));
        // Không chờ khung hình nào: thay đổi cũ đã ghi theo basis cũ, ô khoá ngay.
        expect(attach).toHaveBeenCalledTimes(1);
        expect(a.bound.state()).toBe('loading');
        expect(a.drawings.calls.cancel).toBeGreaterThan(cancels);
        const saved = JSON.parse(storage.getItem('merix.drawings.FPT')!);
        expect(saved.priceBasis).toBe(null);
        expect(saved.drawings.map((d: Drawing) => d.id)).toEqual(['d-1']);
        const publish = vi.spyOn(docs, 'publish');
        a.drawings.edit(line('d-2'));
        vi.advanceTimersByTime(1000);
        target.dispatchEvent(new Event('pagehide'));
        expect(publish).not.toHaveBeenCalled();
    });

    it('a reload that comes back on the old basis fails visibly', async () => {
        setup({
            'merix.drawings.FPT': JSON.stringify({
                version: 1,
                symbol: 'FPT',
                priceBasis: NEW,
                updatedAt: '2026-01-01T00:00:00.000Z',
                drawings: [line('d-1')],
            }),
        });
        // Tài liệu đã theo NEW mà nến của ô và API vẫn ở OLD.
        fetchAdjustments.mockResolvedValue({ basis: NEW, items: [] });
        const a = boundCell('FPT', OLD);
        await vi.waitFor(() => expect(a.reload).toHaveBeenCalledTimes(1));
        expect(a.bound.state()).toBe('loading');
        expect(ids(a.drawings)).toEqual([]);
        a.status({ kind: 'loading' });
        a.status(ready('FPT', OLD));
        expect(a.bound.state()).toBe('failed');
        expect(notify).toHaveBeenCalledWith('drawing.rebaseFailed');
        expect(a.reload).toHaveBeenCalledTimes(1);
        expect(a.drawings.all()).toEqual([]);
        // Ô hỏng không ghi gì, và nến về sau cũng không làm nó tải lại mãi.
        a.drawings.edit(line('d-2'));
        a.status(ready('FPT', OLD));
        frames();
        vi.advanceTimersByTime(1000);
        expect(a.reload).toHaveBeenCalledTimes(1);
        expect(JSON.parse(storage.getItem('merix.drawings.FPT')!).drawings).toHaveLength(1);
    });

    it('a reload that errors fails visibly', async () => {
        setup({
            'merix.drawings.FPT': JSON.stringify({
                version: 1,
                symbol: 'FPT',
                priceBasis: NEW,
                updatedAt: '2026-01-01T00:00:00.000Z',
                drawings: [],
            }),
        });
        fetchAdjustments.mockResolvedValue({ basis: NEW, items: [] });
        const a = boundCell('FPT', OLD);
        await vi.waitFor(() => expect(a.reload).toHaveBeenCalledTimes(1));
        a.status({ kind: 'loading' });
        a.status({ kind: 'error', message: 'x' });
        expect(a.bound.state()).toBe('failed');
        expect(notify).toHaveBeenCalledWith('drawing.rebaseFailed');
    });

    it('visibilitychange flushes', () => {
        const a = boundCell();
        a.drawings.edit(line('d-1'));
        target.dispatchEvent(new Event('visibilitychange'));
        expect(setItem).toHaveBeenCalledTimes(1);
    });

    it('a newer basis from another tab locks the cell and reloads its bars', async () => {
        // Tab A: nến và tài liệu theo OLD.
        setup({
            'merix.drawings.FPT': JSON.stringify({
                version: 1,
                symbol: 'FPT',
                priceBasis: OLD,
                updatedAt: '2026-01-01T00:00:00.000Z',
                drawings: [line('d-1')],
            }),
        });
        const a = boundCell('FPT', OLD);
        expect(a.bound.state()).toBe('ready');
        expect(ids(a.drawings)).toEqual(['d-1']);

        // Tab B (bộ tài liệu riêng, cùng kho): nến đã theo NEW, tính lại rồi vẽ thêm.
        fetchAdjustments.mockResolvedValue({ basis: NEW, items: [] });
        const targetB = new EventTarget() as unknown as Window;
        const docsB = createDrawingDocs({ storage, fetchAdjustments, notify, target: targetB });
        const b = boundCell('FPT', NEW, { docs: docsB, target: targetB });
        await vi.waitFor(() => expect(b.bound.state()).toBe('ready'));
        b.drawings.edit(line('d-2'));
        vi.advanceTimersByTime(150);
        const raw = storage.getItem('merix.drawings.FPT')!;
        expect(JSON.parse(raw).priceBasis).toBe(NEW);

        // Trình duyệt báo tab A về lần ghi của tab B.
        target.dispatchEvent(
            Object.assign(new Event('storage'), {
                key: 'merix.drawings.FPT',
                newValue: raw,
                storageArea: storage,
            }),
        );
        await vi.waitFor(() => expect(a.reload).toHaveBeenCalledTimes(1));
        expect(a.bound.state()).toBe('loading');
        // Tab A không nhận hình theo NEW lên nến OLD, cũng không ghi gì.
        expect(ids(a.drawings)).toEqual(['d-1']);
        const writes = setItem.mock.calls.length;
        a.drawings.edit(line('d-3'));
        vi.advanceTimersByTime(1000);
        target.dispatchEvent(new Event('pagehide'));
        expect(setItem).toHaveBeenCalledTimes(writes);

        // Nến tải lại mang NEW: ô gắn lại và thấy hình của tab B.
        a.status({ kind: 'loading' });
        a.status(ready('FPT', NEW));
        frames();
        expect(a.bound.state()).toBe('ready');
        expect(ids(a.drawings)).toEqual(['d-1', 'd-2']);
        expect(a.reload).toHaveBeenCalledTimes(1);
        docsB.dispose();
    });

    it('a rewrite between /bars and /adjustments: the attach answer locks the cell and reloads its bars', async () => {
        // Tài liệu theo null; nến của ô theo OLD; lúc ô xin các lần tính lại thì backend đã ở NEW.
        setup({
            'merix.drawings.FPT': JSON.stringify({
                version: 1,
                symbol: 'FPT',
                priceBasis: null,
                updatedAt: '2026-01-01T00:00:00.000Z',
                drawings: [line('d-1')],
            }),
        });
        fetchAdjustments.mockResolvedValue({ basis: NEW, items: [] });
        const a = boundCell('FPT', OLD);
        await vi.waitFor(() => expect(a.reload).toHaveBeenCalledTimes(1));
        expect(a.bound.state()).toBe('loading');
        // Hình theo NEW không lên nến OLD, và ô không ghi gì.
        expect(ids(a.drawings)).toEqual([]);
        const publish = vi.spyOn(docs, 'publish');
        a.drawings.edit(line('d-2'));
        vi.advanceTimersByTime(1000);
        expect(publish).not.toHaveBeenCalled();

        a.status({ kind: 'loading' });
        a.status(ready('FPT', NEW));
        frames();
        expect(a.bound.state()).toBe('ready');
        expect(ids(a.drawings)).toEqual(['d-1']);
        expect(JSON.parse(storage.getItem('merix.drawings.FPT')!).priceBasis).toBe(NEW);
    });

    it('an edit whose save a loading pass cancelled is saved once the cell is ready again', async () => {
        const a = boundCell();
        a.drawings.edit(line('d-1'));
        vi.advanceTimersByTime(50);
        // Ô khác cùng mã gắn với basis khác: mục tài liệu `loading`, hẹn ghi của A bị huỷ.
        const c = boundCell('FPT', OLD);
        expect(a.bound.state()).toBe('loading');
        // Tính lại không đổi gì (basis vẫn null): A không nhận bản mới, hình của A vẫn hiện.
        await vi.waitFor(() => expect(a.bound.state()).toBe('ready'));
        expect(ids(a.drawings)).toEqual(['d-1']);
        vi.advanceTimersByTime(150);
        expect(
            JSON.parse(storage.getItem('merix.drawings.FPT')!).drawings.map((d: Drawing) => d.id),
        ).toEqual(['d-1']);
        c.bound.destroy();
    });

    it('a failed rebase is retried when the network comes back or the tab is shown again', async () => {
        fetchAdjustments.mockRejectedValue(new Error('TIMEOUT'));
        setup({
            'merix.drawings.FPT': JSON.stringify({
                version: 1,
                symbol: 'FPT',
                priceBasis: OLD,
                updatedAt: '2026-01-01T00:00:00.000Z',
                drawings: [line('d-1')],
            }),
        });
        const a = boundCell('FPT', NEW);
        await vi.waitFor(() => expect(a.bound.state()).toBe('failed'));
        expect(fetchAdjustments).toHaveBeenCalledTimes(1);

        // Tab hiện lại mà API vẫn lỗi: thử đúng một lần, rồi hỏng lại.
        target.dispatchEvent(new Event('visibilitychange'));
        expect(fetchAdjustments).toHaveBeenCalledTimes(2);
        await vi.waitFor(() => expect(a.bound.state()).toBe('failed'));

        // Mạng có lại: lần thử sau thành công, hình hiện.
        fetchAdjustments.mockResolvedValue({ basis: NEW, items: [] });
        target.dispatchEvent(new Event('online'));
        await vi.waitFor(() => expect(a.bound.state()).toBe('ready'));
        expect(ids(a.drawings)).toEqual(['d-1']);
        expect(fetchAdjustments).toHaveBeenCalledTimes(3);
        // Ô đã `ready`: các lần sau không gọi lại.
        target.dispatchEvent(new Event('online'));
        expect(fetchAdjustments).toHaveBeenCalledTimes(3);
    });

    it('a failed rebase retries on a growing delay while the tab stays shown and online', async () => {
        fetchAdjustments.mockRejectedValue(new Error('BACKEND_UNREACHABLE'));
        setup({
            'merix.drawings.FPT': JSON.stringify({
                version: 1,
                symbol: 'FPT',
                priceBasis: OLD,
                updatedAt: '2026-01-01T00:00:00.000Z',
                drawings: [line('d-1')],
            }),
        });
        const a = boundCell('FPT', NEW);
        // Không dùng `vi.waitFor`: với đồng hồ giả nó tự đẩy giờ và làm lệch các mốc dưới đây.
        await vi.advanceTimersByTimeAsync(0);
        expect(a.bound.state()).toBe('failed');
        expect(fetchAdjustments).toHaveBeenCalledTimes(1);

        // Không có `online` hay `visibilitychange`: ô tự thử lại sau 5 s, rồi 30 s, rồi 2 phút.
        for (const [i, ms] of RETRY_MS.entries()) {
            await vi.advanceTimersByTimeAsync(ms - 1);
            expect(fetchAdjustments).toHaveBeenCalledTimes(i + 1);
            await vi.advanceTimersByTimeAsync(1);
            expect(fetchAdjustments).toHaveBeenCalledTimes(i + 2);
            expect(a.bound.state()).toBe('failed');
        }
        // Hết các mốc: thôi tự thử, chờ mạng hay tab báo.
        await vi.advanceTimersByTimeAsync(3_600_000);
        expect(fetchAdjustments).toHaveBeenCalledTimes(RETRY_MS.length + 1);

        // Lần thử do sự kiện thành công: các mốc về đầu cho lần hỏng sau.
        fetchAdjustments.mockResolvedValue({ basis: NEW, items: [] });
        target.dispatchEvent(new Event('online'));
        await vi.waitFor(() => expect(a.bound.state()).toBe('ready'));
        expect(ids(a.drawings)).toEqual(['d-1']);
        a.bound.destroy();
    });

    it('a bfcache restore with a newer basis from another tab locks the cell and reloads its bars', async () => {
        const stored = (basis: string, ...drawings: Drawing[]) =>
            JSON.stringify({
                version: 1,
                symbol: 'FPT',
                priceBasis: basis,
                updatedAt: '2026-01-01T00:00:00.000Z',
                drawings,
            });
        setup({ 'merix.drawings.FPT': stored(OLD, line('d-1')) });
        const a = boundCell('FPT', OLD);
        expect(a.bound.state()).toBe('ready');

        // Tab khác ghi theo NEW trong lúc trang nằm ở bfcache: không có sự kiện `storage`.
        storage.setItem('merix.drawings.FPT', stored(NEW, line('d-1'), line('d-2')));
        fetchAdjustments.mockResolvedValue({ basis: NEW, items: [] });
        target.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
        await vi.waitFor(() => expect(a.reload).toHaveBeenCalledTimes(1));
        expect(a.bound.state()).toBe('loading');
        // Hình theo NEW không lên nến OLD.
        expect(ids(a.drawings)).toEqual(['d-1']);

        a.status({ kind: 'loading' });
        a.status(ready('FPT', NEW));
        frames();
        expect(a.bound.state()).toBe('ready');
        expect(ids(a.drawings)).toEqual(['d-1', 'd-2']);
    });

    it('hover and selection do not serialize the document', () => {
        const a = boundCell();
        a.drawings.edit(line('d-1'));
        vi.advanceTimersByTime(150);
        const stringify = vi.spyOn(JSON, 'stringify');
        a.drawings.select('d-1');
        a.drawings.highlight('d-1');
        a.drawings.select(null);
        vi.advanceTimersByTime(1000);
        expect(stringify).not.toHaveBeenCalled();
    });
});
