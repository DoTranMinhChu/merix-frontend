// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { Drawing } from '@merix/chart';
import { sessionTime } from '@merix/market';
import type { ChartAdjustments } from '@core/api/types';
import { createDrawingDocs, type DocNotice, type DocSink, type DrawingDocs } from './docs';

const KEY = 'merix.drawings.FPT';
const BACKUP = 'merix.drawingsBackup.FPT';

const style = {
    color: '#60A5FA',
    lineWidth: 1.5,
    lineStyle: 'solid',
    opacity: 1,
    fill: true,
    fontSize: 12,
} as const;

function line(id: string, price = 100, extra: Partial<Drawing> = {}): Drawing {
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
        ...extra,
    };
}

function doc(priceBasis: string | null, drawings: unknown[], extra: object = {}): string {
    return JSON.stringify({
        version: 1,
        symbol: 'FPT',
        priceBasis,
        updatedAt: '2026-01-01T00:00:00.000Z',
        drawings,
        ...extra,
    });
}

/** Storage trong bộ nhớ, đủ cho `docs.ts`. */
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

type SinkMock = DocSink & { apply: Mock; state: Mock };
const sink = (): SinkMock => ({ apply: vi.fn(), state: vi.fn() });
const states = (s: SinkMock) => s.state.mock.calls.map((c) => c[0] as string);
const lastApplied = (s: SinkMock) => s.apply.mock.calls.at(-1)?.[0] as Drawing[] | undefined;
const flush = () => new Promise((r) => setTimeout(r, 0));

const SEGMENT = { from: '2026-01-01', to: '2026-01-31', factor: 0.95 };

let storage: Storage;
let setItem: Mock;
let fetchAdjustments: Mock<
    (symbol: string, since: string | null, signal?: AbortSignal) => Promise<ChartAdjustments>
>;
let notify: Mock<(n: DocNotice) => void>;
let docs: DrawingDocs;

function setup(init: Record<string, string> = {}) {
    storage = memoryStorage(init);
    setItem = vi.spyOn(storage, 'setItem') as unknown as Mock;
    docs = createDrawingDocs({
        storage,
        fetchAdjustments,
        notify,
        now: () => new Date('2026-12-21T00:00:00.000Z'),
    });
}

function stored(): { priceBasis: string | null; drawings: Drawing[]; version: number } {
    return JSON.parse(storage.getItem(KEY)!);
}

beforeEach(() => {
    fetchAdjustments = vi.fn(async () => ({ basis: 'T2', items: [SEGMENT] }));
    notify = vi.fn();
});
afterEach(() => docs.dispose());

describe('createDrawingDocs', () => {
    it('empty symbol is ready at once', () => {
        setup();
        const a = sink();
        docs.attach('FPT', 'T1', a);
        expect(states(a)).toEqual(['loading', 'ready']);
        expect(lastApplied(a)).toEqual([]);
        expect(fetchAdjustments).not.toHaveBeenCalled();
        expect(setItem).not.toHaveBeenCalled();
    });

    it('same basis needs no fetch', () => {
        setup({ [KEY]: doc('T1', [line('d-1')]) });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        expect(states(a)).toEqual(['loading', 'ready']);
        expect(lastApplied(a)).toEqual([line('d-1')]);
        expect(fetchAdjustments).not.toHaveBeenCalled();
    });

    it('old basis is rebased and saved once', async () => {
        setup({ [KEY]: doc('T0', [line('d-1')]) });
        const a = sink();
        docs.attach('FPT', 'T2', a);
        expect(states(a)).toEqual(['loading']);
        expect(a.apply).not.toHaveBeenCalled();
        await flush();
        expect(fetchAdjustments).toHaveBeenCalledWith('FPT', 'T0', expect.any(AbortSignal));
        expect(lastApplied(a)![0]!.anchors.map((x) => x.price)).toEqual([95, 95]);
        expect(states(a)).toEqual(['loading', 'ready']);
        expect(setItem).toHaveBeenCalledTimes(1);
        expect(stored().priceBasis).toBe('T2');
        expect(stored().drawings[0]!.anchors[0]!.price).toBe(95);

        const b = sink();
        docs.attach('FPT', 'T2', b);
        expect(fetchAdjustments).toHaveBeenCalledTimes(1);
        expect(lastApplied(b)![0]!.anchors[0]!.price).toBe(95);
        expect(states(b)).toEqual(['loading', 'ready']);
    });

    it('a second sink joins the running pass', async () => {
        setup({ [KEY]: doc('T0', [line('d-1')]) });
        const a = sink();
        const b = sink();
        docs.attach('FPT', 'T2', a);
        docs.attach('FPT', 'T2', b);
        await flush();
        expect(fetchAdjustments).toHaveBeenCalledTimes(1);
        expect(lastApplied(a)![0]!.anchors[0]!.price).toBe(95);
        expect(lastApplied(b)![0]!.anchors[0]!.price).toBe(95);
    });

    it('a sink on another basis rebases the whole entry', async () => {
        setup({ [KEY]: doc('T1', [line('d-1')]) });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        const b = sink();
        docs.attach('FPT', 'T2', b);
        expect(states(a)).toEqual(['loading', 'ready', 'loading']);
        await flush();
        expect(fetchAdjustments).toHaveBeenCalledWith('FPT', 'T1', expect.any(AbortSignal));
        expect(lastApplied(a)![0]!.anchors[0]!.price).toBe(95);
        expect(lastApplied(b)![0]!.anchors[0]!.price).toBe(95);
        expect(stored().priceBasis).toBe('T2');
    });

    it('fetch failure shows nothing and writes nothing', async () => {
        const raw = doc('T0', [line('d-1')]);
        setup({ [KEY]: raw });
        fetchAdjustments.mockRejectedValueOnce(new Error('offline'));
        const a = sink();
        docs.attach('FPT', 'T2', a);
        await flush();
        expect(states(a)).toEqual(['loading', 'failed']);
        expect(a.apply).not.toHaveBeenCalled();
        expect(notify).toHaveBeenCalledWith('drawing.rebaseFailed');
        expect(storage.getItem(KEY)).toBe(raw);
        docs.publish('FPT', [line('d-2')], a);
        expect(setItem).not.toHaveBeenCalled();

        // Lần gắn sau thử lại.
        const b = sink();
        docs.attach('FPT', 'T2', b);
        await flush();
        expect(fetchAdjustments).toHaveBeenCalledTimes(2);
        expect(states(b)).toEqual(['loading', 'ready']);
    });

    it('late rebase after detach is dropped', async () => {
        setup({ [KEY]: doc('T0', [line('d-1')]) });
        let resolve!: (v: ChartAdjustments) => void;
        let signal: AbortSignal | undefined;
        fetchAdjustments.mockImplementationOnce((_s, _since, sig) => {
            signal = sig;
            return new Promise((r) => (resolve = r));
        });
        const a = sink();
        const detach = docs.attach('FPT', 'T2', a);
        detach();
        expect(signal!.aborted).toBe(true);
        resolve({ basis: 'T2', items: [SEGMENT] });
        await flush();
        expect(a.apply).not.toHaveBeenCalled();
        expect(setItem).not.toHaveBeenCalled();
    });

    it('publish reaches the other sink, not the sender', () => {
        setup();
        const a = sink();
        const b = sink();
        docs.attach('FPT', 'T1', a);
        docs.attach('FPT', 'T1', b);
        docs.publish('FPT', [line('d-1')], a);
        expect(a.apply).toHaveBeenCalledTimes(1);
        expect(lastApplied(b)).toEqual([line('d-1')]);
        expect(setItem).toHaveBeenCalledTimes(1);
        expect(stored()).toEqual({
            version: 1,
            symbol: 'FPT',
            priceBasis: 'T1',
            updatedAt: '2026-12-21T00:00:00.000Z',
            drawings: [line('d-1')],
        });
        // Một sink không gắn vào mã này không ghi được vào tài liệu của nó.
        docs.publish('FPT', [line('d-9')], sink());
        expect(setItem).toHaveBeenCalledTimes(1);
    });

    it('publish with the same content writes nothing', () => {
        setup({ [KEY]: doc('T1', [line('d-1')]) });
        const a = sink();
        const b = sink();
        docs.attach('FPT', 'T1', a);
        docs.attach('FPT', 'T1', b);
        docs.publish('FPT', [line('d-1')], a);
        expect(setItem).not.toHaveBeenCalled();
        expect(b.apply).toHaveBeenCalledTimes(1);
    });

    it('symbols are stripped on write', () => {
        setup();
        const a = sink();
        const b = sink();
        docs.attach('FPT', 'T1', a);
        docs.attach('FPT', 'T1', b);
        docs.publish('FPT', [line('d-1', 100, { symbols: ['FPT'] })], a);
        expect(stored().drawings[0]).not.toHaveProperty('symbols');
        expect(lastApplied(b)![0]).not.toHaveProperty('symbols');
    });

    it.each([
        ['corrupt doc is backed up once', '{'],
        ['unknown version is backed up, not overwritten silently', '{"version":0,"drawings":[]}'],
        ['symbol differs from key', doc('T1', [line('d-1')], { symbol: 'VIC' })],
    ])('%s', (_name, raw) => {
        setup({ [KEY]: raw });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        expect(states(a)).toEqual(['loading', 'ready']);
        expect(lastApplied(a)).toEqual([]);
        expect(setItem).not.toHaveBeenCalled();
        docs.publish('FPT', [line('d-1')], a);
        expect(storage.getItem(BACKUP)).toBe(raw);
        expect(stored().version).toBe(1);
        expect(stored().drawings).toEqual([line('d-1')]);

        // Lần hỏng sau không ghi đè bản sao.
        docs.dispose();
        storage.setItem(KEY, '[');
        docs = createDrawingDocs({ storage, fetchAdjustments, notify });
        const b = sink();
        docs.attach('FPT', 'T1', b);
        docs.publish('FPT', [line('d-2')], b);
        expect(storage.getItem(BACKUP)).toBe(raw);
        expect(stored().drawings).toEqual([line('d-2')]);
    });

    it('never writes over a document of a newer version, even one saved after it was opened', () => {
        const newer = (n: number) => JSON.stringify({ version: 2, future: n });
        setup({ [KEY]: newer(1) });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        expect(states(a)).toEqual(['loading', 'ready']);
        docs.publish('FPT', [line('d-1')], a);
        expect(notify).toHaveBeenCalledWith('drawing.notSaved');
        storage.setItem(KEY, newer(2));
        const b = sink();
        docs.attach('FPT', 'T1', b);
        docs.publish('FPT', [line('d-1'), line('d-2')], a);
        expect(storage.getItem(KEY)).toBe(newer(2));
        expect(storage.getItem(BACKUP)).toBeNull();
    });

    it('one bad drawing is dropped, the rest kept', () => {
        const raw = doc('T1', [line('d-1'), { id: 'd-2', kind: 'nope' }]);
        setup({ [KEY]: raw });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        expect(lastApplied(a)).toEqual([line('d-1')]);
        docs.publish('FPT', [line('d-1'), line('d-3')], a);
        expect(storage.getItem(BACKUP)).toBe(raw);
        expect(stored().drawings).toEqual([line('d-1'), line('d-3')]);
    });

    it('oversize is refused', () => {
        setup();
        const a = sink();
        const b = sink();
        docs.attach('FPT', 'T1', a);
        docs.attach('FPT', 'T1', b);
        const big = line('d-1', 100, { text: 'x'.repeat(1_000_001) });
        docs.publish('FPT', [big], a);
        expect(setItem).not.toHaveBeenCalled();
        // Quá cỡ không phải lỗi của bộ nhớ trình duyệt: thông báo riêng.
        expect(notify).toHaveBeenCalledWith('drawing.tooLarge');
        expect(notify).not.toHaveBeenCalledWith('drawing.notSaved');
        expect(lastApplied(b)).toEqual([big]);
        // Bộ nhớ giữ hình: ô gắn sau vẫn thấy.
        const c = sink();
        docs.attach('FPT', 'T1', c);
        expect(lastApplied(c)).toEqual([big]);
    });

    it('quota error is reported', () => {
        setup();
        setItem.mockImplementation(() => {
            throw new DOMException('full', 'QuotaExceededError');
        });
        const a = sink();
        const b = sink();
        docs.attach('FPT', 'T1', a);
        docs.attach('FPT', 'T1', b);
        docs.publish('FPT', [line('d-1')], a);
        expect(notify).toHaveBeenCalledWith('drawing.notSaved');
        expect(lastApplied(b)).toEqual([line('d-1')]);
    });

    it('getItem throws', () => {
        setup();
        vi.spyOn(storage, 'getItem').mockImplementation(() => {
            throw new DOMException('denied', 'SecurityError');
        });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        expect(states(a)).toEqual(['loading', 'ready']);
        expect(lastApplied(a)).toEqual([]);
        expect(setItem).not.toHaveBeenCalled();

        // Không ghi đè một tài liệu chưa đọc được; bộ nhớ vẫn giữ hình.
        const b = sink();
        docs.attach('FPT', 'T1', b);
        docs.publish('FPT', [line('d-1')], a);
        expect(setItem).not.toHaveBeenCalled();
        expect(notify).toHaveBeenCalledWith('drawing.notSaved');
        expect(lastApplied(b)).toEqual([line('d-1')]);
    });

    it('bfcache restore rereads the key', async () => {
        setup({ [KEY]: doc('T1', [line('d-1')]) });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        // Tab khác ghi trong lúc trang nằm ở bfcache: không có sự kiện `storage`.
        storage.setItem(KEY, doc('T1', [line('d-1'), line('d-2')]));
        setItem.mockClear();
        window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }));
        expect(lastApplied(a)).toEqual([line('d-1')]);
        window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
        expect(lastApplied(a)).toEqual([line('d-1'), line('d-2')]);
        docs.publish('FPT', [line('d-1', 90), line('d-2')], a);
        expect(stored().drawings).toEqual([line('d-1', 90), line('d-2')]);
    });

    it('a bfcache restore never writes over a document that a newer version saved meanwhile', () => {
        setup({ [KEY]: doc('T1', [line('d-1')]) });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        const newer = JSON.stringify({ version: 2, future: 1 });
        storage.setItem(KEY, newer);
        window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
        docs.publish('FPT', [line('d-1', 90)], a);
        expect(storage.getItem(KEY)).toBe(newer);
        expect(notify).toHaveBeenCalledWith('drawing.notSaved');
    });

    it('drawings too large to save survive a bfcache restore and a retried rebase', async () => {
        setup({ [KEY]: doc('T1', [line('d-1')]) });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        const big = line('d-2', 100, { text: 'x'.repeat(1_000_001) });
        docs.publish('FPT', [line('d-1'), big], a);
        expect(notify).toHaveBeenCalledWith('drawing.tooLarge');
        const applied = a.apply.mock.calls.length;

        // Khoá vẫn là bản cũ (chỉ d-1): đọc lại khoá thì mất hình quá cỡ.
        window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
        expect(a.apply).toHaveBeenCalledTimes(applied);

        // Tính lại sang T2 hỏng, rồi thử lại: tính từ bộ nhớ, không từ khoá.
        fetchAdjustments.mockRejectedValueOnce(new Error('TIMEOUT'));
        const b = sink();
        docs.attach('FPT', 'T2', b);
        await flush();
        expect(states(b).at(-1)).toBe('failed');
        const c = sink();
        docs.attach('FPT', 'T2', c);
        await flush();
        expect(lastApplied(c)?.map((d) => d.id)).toEqual(['d-1', 'd-2']);
    });

    it("unsaved drawings yield to another tab's newer save on a bfcache restore, with a notice", () => {
        setup({ [KEY]: doc('T1', [line('d-1')]) });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        docs.publish('FPT', [line('d-1'), line('d-2', 100, { text: 'x'.repeat(1_000_001) })], a);
        // Tab khác ghi trong lúc trang nằm ở bfcache.
        storage.setItem(KEY, doc('T1', [line('d-1'), line('d-3')]));
        window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
        expect(lastApplied(a)).toEqual([line('d-1'), line('d-3')]);
        expect(notify).toHaveBeenCalledWith('drawing.replaced', { symbol: 'FPT' });
        // Lần ghi kế tiếp đi từ bản của tab kia, không đè nó bằng bản cũ trong bộ nhớ.
        docs.publish('FPT', [line('d-1'), line('d-3'), line('d-4')], a);
        expect(stored().drawings.map((d) => d.id)).toEqual(['d-1', 'd-3', 'd-4']);
    });

    it('a key that could not be read is read again when a failed entry is attached again', async () => {
        setup();
        const getItem = vi.spyOn(storage, 'getItem').mockImplementation(() => {
            throw new DOMException('denied', 'SecurityError');
        });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        docs.publish('FPT', [line('d-1')], a);
        fetchAdjustments.mockRejectedValueOnce(new Error('TIMEOUT'));
        const b = sink();
        docs.attach('FPT', 'T2', b);
        await flush();
        expect(states(b).at(-1)).toBe('failed');

        // Bộ nhớ đọc được trở lại, và khoá có bản có sẵn từ trước (cùng basis): gộp theo id, bản của
        // tab này thắng khi trùng id, ghi lại, không báo "bị thay thế".
        getItem.mockRestore();
        storage.setItem(KEY, doc('T1', [line('d-9'), line('d-1', 50)]));
        const c = sink();
        docs.attach('FPT', 'T2', c);
        await flush();
        expect(lastApplied(c)).toEqual([line('d-9', 95), line('d-1', 95)]);
        expect(stored().drawings).toEqual([line('d-9', 95), line('d-1', 95)]);
        expect(notify).not.toHaveBeenCalledWith('drawing.replaced', expect.anything());
    });

    it('a key that could not be read and now holds a copy on another basis yields to it, without blaming another tab', async () => {
        setup();
        const getItem = vi.spyOn(storage, 'getItem').mockImplementation(() => {
            throw new DOMException('denied', 'SecurityError');
        });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        docs.publish('FPT', [line('d-1')], a);
        getItem.mockRestore();
        storage.setItem(KEY, doc('T0', [line('d-9')]));
        window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
        await flush();
        expect(lastApplied(a)?.map((d) => d.id)).toEqual(['d-9']);
        expect(notify).toHaveBeenCalledWith('drawing.storedWins', { symbol: 'FPT' });
        expect(notify).not.toHaveBeenCalledWith('drawing.replaced', expect.anything());
    });

    it('a storage event over a key this tab could not read merges instead of replacing', () => {
        setup();
        const getItem = vi.spyOn(storage, 'getItem').mockImplementation(() => {
            throw new DOMException('denied', 'SecurityError');
        });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        docs.publish('FPT', [line('d-1')], a);
        getItem.mockRestore();
        window.dispatchEvent(
            new StorageEvent('storage', { key: KEY, newValue: doc('T1', [line('d-9')]) }),
        );
        expect(lastApplied(a)).toEqual([line('d-9'), line('d-1')]);
        expect(stored().drawings).toEqual([line('d-9'), line('d-1')]);
        expect(notify).not.toHaveBeenCalledWith('drawing.replaced', expect.anything());
    });

    it('a merge on a bfcache restore is not overwritten by the rebase already running', async () => {
        setup();
        const getItem = vi.spyOn(storage, 'getItem').mockImplementation(() => {
            throw new DOMException('denied', 'SecurityError');
        });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        docs.publish('FPT', [line('d-1')], a);
        // Ô khác gắn theo T2: mục tính lại từ bộ nhớ (chỉ d-1), lượt tính lại còn đang chờ API.
        let answer: (value: ChartAdjustments) => void = () => {};
        fetchAdjustments.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
        const b = sink();
        docs.attach('FPT', 'T2', b);
        expect(states(b).at(-1)).toBe('loading');

        getItem.mockRestore();
        storage.setItem(KEY, doc('T1', [line('d-9')]));
        window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
        // Lượt cũ (chụp bản trước khi gộp) trả lời sau cùng: không được ghi đè bản gộp.
        answer({ basis: 'T2', items: [SEGMENT] });
        await flush();
        expect(stored().drawings.map((d) => d.id)).toEqual(['d-9', 'd-1']);
        expect(lastApplied(b)?.map((d) => d.id)).toEqual(['d-9', 'd-1']);
    });

    it("another tab's write over unsaved drawings says so, naming the symbol", () => {
        setup({ [KEY]: doc('T1', [line('d-1')]) });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        const fire = (id: string) =>
            window.dispatchEvent(
                new StorageEvent('storage', { key: KEY, newValue: doc('T1', [line(id)]) }),
            );
        // Đã lưu được: bản tab kia thắng như thường, không cần báo.
        fire('d-5');
        expect(notify).not.toHaveBeenCalledWith('drawing.replaced', expect.anything());
        docs.publish('FPT', [line('d-2', 100, { text: 'x'.repeat(1_000_001) })], a);
        fire('d-6');
        expect(lastApplied(a)).toEqual([line('d-6')]);
        expect(notify).toHaveBeenCalledWith('drawing.replaced', { symbol: 'FPT' });
    });

    it('a key that could not be read and is empty once readable takes what this tab drew', () => {
        setup();
        const getItem = vi.spyOn(storage, 'getItem').mockImplementation(() => {
            throw new DOMException('denied', 'SecurityError');
        });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        docs.publish('FPT', [line('d-1')], a);
        getItem.mockRestore();
        window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
        expect(stored().drawings.map((d) => d.id)).toEqual(['d-1']);
        expect(notify).not.toHaveBeenCalledWith('drawing.replaced', expect.anything());
    });

    it('a key that could not be read and holds content once readable is merged on a bfcache restore', () => {
        setup();
        const getItem = vi.spyOn(storage, 'getItem').mockImplementation(() => {
            throw new DOMException('denied', 'SecurityError');
        });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        docs.publish('FPT', [line('d-1')], a);
        getItem.mockRestore();
        storage.setItem(KEY, doc('T1', [line('d-9')]));
        window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
        expect(lastApplied(a)).toEqual([line('d-9'), line('d-1')]);
        expect(stored().drawings).toEqual([line('d-9'), line('d-1')]);
        expect(notify).not.toHaveBeenCalledWith('drawing.replaced', expect.anything());
    });

    it('a bfcache restore whose read throws keeps what is shown', () => {
        setup({ [KEY]: doc('T1', [line('d-1')]) });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        vi.spyOn(storage, 'getItem').mockImplementation(() => {
            throw new DOMException('denied', 'SecurityError');
        });
        window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
        expect(lastApplied(a)).toEqual([line('d-1')]);
        expect(a.apply).toHaveBeenCalledTimes(1);
    });

    it('an unreadable key reports not saved once, not on every edit', () => {
        setup();
        vi.spyOn(storage, 'getItem').mockImplementation(() => {
            throw new DOMException('denied', 'SecurityError');
        });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        docs.publish('FPT', [line('d-1')], a);
        docs.publish('FPT', [line('d-1'), line('d-2')], a);
        docs.publish('FPT', [line('d-2')], a);
        expect(notify.mock.calls.filter(([n]) => n === 'drawing.notSaved')).toHaveLength(1);
    });

    it('a flush inside state(loading) is ignored, not overwritten later', async () => {
        setup({ [KEY]: doc('T1', [line('d-1')]) });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        a.state.mockImplementation((s: string) => {
            if (s === 'loading') docs.publish('FPT', [line('d-x')], a);
        });
        docs.attach('FPT', 'T2', sink());
        await flush();
        expect(setItem).toHaveBeenCalledTimes(1);
        expect(stored().drawings).toEqual([line('d-1', 95)]);
    });

    it('a rebase with nothing to change writes and applies nothing', async () => {
        setup({ [KEY]: doc('T2', [line('d-1')]) });
        fetchAdjustments.mockResolvedValue({ basis: 'T2', items: [] });
        const a = sink();
        docs.attach('FPT', 'T2', a);
        // Ô có nến cũ hơn tài liệu: một lần hỏi, không có đoạn nào.
        const b = sink();
        docs.attach('FPT', 'T1', b);
        await flush();
        expect(fetchAdjustments).toHaveBeenCalledWith('FPT', 'T2', expect.any(AbortSignal));
        expect(setItem).not.toHaveBeenCalled();
        expect(a.apply).toHaveBeenCalledTimes(1);
        expect(b.apply).toHaveBeenCalledTimes(1);
        expect(states(a).at(-1)).toBe('ready');
    });

    it('a basis-only rebase writes the basis but applies nothing new', async () => {
        setup({ [KEY]: doc('T1', [line('d-1')]) });
        fetchAdjustments.mockResolvedValue({ basis: 'T2', items: [] });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        docs.attach('FPT', 'T2', sink());
        await flush();
        expect(stored().priceBasis).toBe('T2');
        expect(a.apply).toHaveBeenCalledTimes(1);
    });

    it('a bad segment fails the pass without a write', async () => {
        const raw = doc('T0', [line('d-1')]);
        setup({ [KEY]: raw });
        fetchAdjustments.mockResolvedValue({ basis: 'T2', items: [{ ...SEGMENT, factor: 0 }] });
        const a = sink();
        docs.attach('FPT', 'T2', a);
        await flush();
        expect(states(a)).toEqual(['loading', 'failed']);
        expect(a.apply).not.toHaveBeenCalled();
        expect(notify).toHaveBeenCalledWith('drawing.rebaseFailed');
        expect(setItem).not.toHaveBeenCalled();
        expect(storage.getItem(KEY)).toBe(raw);
    });

    it('a storage event mid-rebase wins over the running pass', async () => {
        setup({ [KEY]: doc('T0', [line('d-1')]) });
        let resolve!: (v: ChartAdjustments) => void;
        let signal: AbortSignal | undefined;
        fetchAdjustments.mockImplementationOnce((_s, _since, sig) => {
            signal = sig;
            return new Promise((r) => (resolve = r));
        });
        const a = sink();
        docs.attach('FPT', 'T2', a);
        window.dispatchEvent(
            new StorageEvent('storage', { key: KEY, newValue: doc('T2', [line('d-5')]) }),
        );
        expect(signal!.aborted).toBe(true);
        expect(lastApplied(a)).toEqual([line('d-5')]);
        resolve({ basis: 'T2', items: [SEGMENT] });
        await flush();
        expect(a.apply).toHaveBeenCalledTimes(1);
        expect(setItem).not.toHaveBeenCalled();
    });

    it('a failed backup leaves the main key untouched', () => {
        setup({ [KEY]: '{' });
        const a = sink();
        docs.attach('FPT', 'T1', a);
        // Lần `setItem` đầu là của khoá sao lưu.
        setItem.mockImplementationOnce(() => {
            throw new DOMException('full', 'QuotaExceededError');
        });
        docs.publish('FPT', [line('d-1')], a);
        expect(setItem.mock.calls[0]![0]).toBe(BACKUP);
        expect(notify).toHaveBeenCalledWith('drawing.notSaved');
        expect(storage.getItem(KEY)).toBe('{');
        // Sao lưu vẫn chờ: lần ghi sau làm đủ cả hai.
        docs.publish('FPT', [line('d-2')], a);
        expect(storage.getItem(BACKUP)).toBe('{');
        expect(stored().drawings).toEqual([line('d-2')]);
    });

    it("another tab's write reaches the sinks", async () => {
        setup();
        const a = sink();
        docs.attach('FPT', 'T1', a);
        const fire = (newValue: string | null) =>
            window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue }));

        fire(doc('T1', [line('d-1')]));
        expect(lastApplied(a)).toEqual([line('d-1')]);
        expect(fetchAdjustments).not.toHaveBeenCalled();

        fire(doc('T0', [line('d-2')]));
        await flush();
        expect(fetchAdjustments).toHaveBeenCalledWith('FPT', 'T0', expect.any(AbortSignal));
        expect(lastApplied(a)).toEqual([line('d-2', 95)]);

        // Bản y hệt thì không `apply` lại: ô giữ lịch sử hoàn tác.
        fire(storage.getItem(KEY));
        // `sessionStorage` không phải tài liệu dùng chung.
        window.dispatchEvent(
            new StorageEvent('storage', {
                key: KEY,
                newValue: doc('T2', [line('d-7')]),
                storageArea: window.sessionStorage,
            }),
        );
        // Khoá khác không liên quan.
        window.dispatchEvent(
            new StorageEvent('storage', { key: 'merix.drawingsBackup.FPT', newValue: '{' }),
        );
        expect(a.apply).toHaveBeenCalledTimes(3);
        expect(setItem).toHaveBeenCalledTimes(1);
    });
});
