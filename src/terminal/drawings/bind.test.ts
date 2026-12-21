import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { Drawing } from '@merix/chart';
import { sessionTime } from '@merix/market';
import type { CellStatus, ChartCell } from '../chartCell';
import { bindCellDrawings } from './bind';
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
function fakeCell(): { cell: ChartCell; drawings: FakeDrawings; status(s: CellStatus): void } {
    const drawings = fakeDrawings();
    const listeners = new Set<(s: CellStatus) => void>();
    let current: CellStatus = { kind: 'loading' };
    const cell = {
        chart: { drawings: () => drawings },
        onStatus(cb: (s: CellStatus) => void) {
            listeners.add(cb);
            cb(current);
            return () => void listeners.delete(cb);
        },
    } as unknown as ChartCell;
    return {
        cell,
        drawings,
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

/** Một ô đã gắn vào `symbol` và đã báo `ready`. */
function boundCell(symbol = 'FPT', basis: string | null = null) {
    const c = fakeCell();
    const bound = bindCellDrawings(c.cell, docs, { target });
    bound.setSymbol(symbol);
    c.status(ready(symbol, basis));
    return { ...c, bound };
}

beforeEach(() => {
    vi.useFakeTimers();
    notify = vi.fn();
    fetchAdjustments = vi.fn(async () => ({ basis: null, items: [] }));
    target = new EventTarget() as unknown as Window;
    setup();
});
afterEach(() => {
    docs.dispose();
    vi.useRealTimers();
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
        a.drawings.select('d-1');
        a.drawings.highlight('d-1');
        a.drawings.select(null);
        vi.advanceTimersByTime(1000);
        expect(setItem).not.toHaveBeenCalled();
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
        a.status({ kind: 'loading' });
        a.status(ready('HPG'));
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
        expect(attach).toHaveBeenCalledTimes(1);
        expect(a.bound.state()).toBe('ready');
    });

    it('a new price basis reattaches', () => {
        const attach = vi.spyOn(docs, 'attach');
        const a = boundCell();
        a.status(ready('FPT', '2026-12-09T14:20:31.123456Z'));
        expect(attach).toHaveBeenCalledTimes(2);
        expect(attach.mock.calls[1]!.slice(0, 2)).toEqual(['FPT', '2026-12-09T14:20:31.123456Z']);
    });
});
