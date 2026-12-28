import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionTime } from '@merix/market';
import type { ChartBarDto, ChartBars } from '@core/api/types';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));
import { GET } from '../../pages/api/market';
import { clearApiCache } from '@core/api/cache';
import {
    clearDailyHistory,
    createMerixDataSource,
    dailyHistory,
    fetchAdjustments,
    fetchBarsPage,
    fetchEvents,
    sessionsPerBar,
    toEngineBars,
} from './merixBars';

/** Một phiên đủ OHLC; giá gốc bằng giá điều chỉnh để test chỉ quan tâm điều nó kiểm. */
function bar(date: string, close: number, extra: Partial<ChartBarDto> = {}): ChartBarDto {
    return {
        date,
        open: close,
        high: close,
        low: close,
        close,
        volume: 100,
        value: null,
        openRaw: close,
        highRaw: close,
        lowRaw: close,
        closeRaw: close,
        ohlcFilled: false,
        ...extra,
    };
}

function page(bars: ChartBarDto[], nextBefore: string | null, unit: 'VND' | 'POINT' = 'VND') {
    return {
        symbol: 'FPT',
        level: unit === 'VND' ? 'STOCK' : 'MARKET',
        exchange: 'HOSE',
        unit,
        priceBasis: null,
        bars,
        nextBefore,
    } satisfies ChartBars;
}

let calls: string[];
let pages: ChartBars[];

beforeEach(() => {
    calls = [];
    pages = [];
    clearApiCache();
    clearDailyHistory();
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
            calls.push(url);
            const body = pages.shift();
            return body
                ? Response.json(body)
                : Response.json({ code: 'NOT_FOUND', detail: 'no asset' }, { status: 404 });
        }),
    );
});
afterEach(() => vi.unstubAllGlobals());

describe('toEngineBars', () => {
    it('cổ phiếu đổi đồng sang nghìn đồng, cả giá gốc', () => {
        const [b] = toEngineBars(page([bar('2026-12-10', 47050, { highRaw: 48000 })], null));
        expect(b!.close).toBe(47.05);
        expect(b!.raw.close).toBe(47.05);
        expect(b!.raw.high).toBe(48);
        expect(b!.time).toBe(sessionTime('2026-12-10'));
        expect(b!.isClosed).toBe(true);
        expect(b!.volume).toBe(100);
    });

    it('high dưới open (VNINDEX 23/08/2021 trong dữ liệu thật): nới high/low, giữ phiên', () => {
        const [b] = toEngineBars(
            page(
                [bar('2021-08-23', 1298.86, { open: 1329.43, high: 1326.07, low: 1298.86 })],
                null,
                'POINT',
            ),
        );
        expect(b).toMatchObject({ open: 1329.43, high: 1329.43, low: 1298.86, close: 1298.86 });
    });

    it('chỉ số giữ nguyên điểm', () => {
        const [b] = toEngineBars(page([bar('2026-12-10', 1643.33)], null, 'POINT'));
        expect(b!.close).toBe(1643.33);
        expect(b!.raw.close).toBe(1643.33);
        expect(b!.volume).toBe(100);
    });

    it('giữ ohlcFilled, giá gốc null vẫn là null, volume null thì bỏ', () => {
        const dto = bar('2004-03-01', 12000, {
            ohlcFilled: true,
            openRaw: null,
            highRaw: null,
            lowRaw: null,
            closeRaw: null,
            volume: null,
        });
        const [b] = toEngineBars(page([dto], null));
        expect(b!.ohlcFilled).toBe(true);
        expect(b!.raw).toEqual({ open: null, high: null, low: null, close: null });
        expect('volume' in b!).toBe(false);
    });
});

describe('fetchBarsPage', () => {
    it('gọi proxy với symbol, before, limit', async () => {
        pages.push(page([bar('2026-12-10', 47050)], '2026-12-10'));
        const result = await fetchBarsPage('FPT', '2026-12-11', 500);
        const url = new URL(calls[0]!, 'http://x');
        expect(url.pathname).toBe('/api/market');
        expect(Object.fromEntries(url.searchParams)).toEqual({
            kind: 'bars',
            symbol: 'FPT',
            before: '2026-12-11',
            limit: '500',
        });
        expect(result.nextBefore).toBe('2026-12-10');
        expect(result.unit).toBe('VND');
        expect(result.bars[0]!.close).toBe(47.05);
    });

    it('lỗi HTTP ném Error mang code từ body', async () => {
        await expect(fetchBarsPage('XXX', null, 500)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('200 mà thân không phải JSON thì ném lỗi có code, không phải TypeError', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response('<html>proxy</html>', { status: 200 })),
        );
        await expect(fetchBarsPage('FPT', null, 500)).rejects.toMatchObject({ code: 'UNKNOWN' });
    });
});

describe('fetchEvents', () => {
    it('gọi proxy kind=events và trả danh sách sự kiện', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) => {
                calls.push(url);
                return Response.json({
                    items: [{ exDate: '2026-06-10', code: 'DIV', valuePerShare: 1000, ratio: 0.1 }],
                });
            }),
        );
        const items = await fetchEvents('FPT');
        expect(Object.fromEntries(new URL(calls[0]!, 'http://x').searchParams)).toEqual({
            kind: 'events',
            symbol: 'FPT',
        });
        expect(items.map((e) => e.code)).toEqual(['DIV']);
    });
});

describe('fetchAdjustments', () => {
    it('gửi since khi có, không gửi khi null', async () => {
        const body = { basis: '2026-12-09T14:20:42.089724Z', items: [] };
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) => {
                calls.push(url);
                return Response.json(body);
            }),
        );
        expect(await fetchAdjustments('FPT', '2026-01-01T00:00:00Z')).toEqual(body);
        await fetchAdjustments('FPT', null);
        expect(calls.map((c) => Object.fromEntries(new URL(c, 'http://x').searchParams))).toEqual([
            { kind: 'adjustments', symbol: 'FPT', since: '2026-01-01T00:00:00Z' },
            { kind: 'adjustments', symbol: 'FPT' },
        ]);
    });
});

describe('createMerixDataSource', () => {
    const req = { instrumentId: 'FPT', count: 1500 };

    it('1D: hai trang nối không trùng phiên, trang thứ ba không gọi mạng', async () => {
        pages.push(
            page([bar('2026-12-10', 1), bar('2026-12-11', 2), bar('2026-12-14', 3)], '2026-12-10'),
            page([bar('2026-12-08', 4), bar('2026-12-09', 5)], null),
        );
        const source = createMerixDataSource(dailyHistory('FPT'), '1D');
        const first = await source.loadHistory({
            ...req,
            timeframe: '1D',
            to: Infinity,
            count: 2,
        });
        expect(source.exhausted).toBe(false);
        const second = await source.loadHistory({
            ...req,
            timeframe: '1D',
            to: first[0]!.time,
            count: 100,
        });
        expect(source.exhausted).toBe(true);

        // Lần đầu không có before; lần sau before là phiên cũ nhất đang có; limit tối thiểu 500.
        expect(new URL(calls[0]!, 'http://x').searchParams.get('before')).toBeNull();
        const secondQuery = new URL(calls[1]!, 'http://x').searchParams;
        expect(secondQuery.get('before')).toBe('2026-12-10');
        expect(secondQuery.get('limit')).toBe('500');

        const times = [...second, ...first].map((b) => b.time);
        expect(new Set(times).size).toBe(5);
        expect(times).toEqual([...times].sort((a, b) => a - b));

        const third = await source.loadHistory({ ...req, timeframe: '1D', to: second[0]!.time });
        expect(third).toEqual([]);
        expect(calls).toHaveLength(2);
    });

    it('one fetch serves 1D and 1W', async () => {
        const days: ChartBarDto[] = [];
        for (let t = Date.UTC(2024, 0, 1); days.length < 500; t += 86_400_000) {
            const d = new Date(t);
            if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6)
                days.push(bar(d.toISOString().slice(0, 10), 1000 + days.length));
        }
        pages.push(page(days, days[0]!.date));
        const history = dailyHistory('FPT');
        const daily = createMerixDataSource(history, '1D');
        const weekly = createMerixDataSource(history, '1W');
        const [d, w] = await Promise.all([
            daily.loadHistory({ ...req, timeframe: '1D', to: Infinity, count: 50 }),
            weekly.loadHistory({ ...req, timeframe: '1W', to: Infinity, count: 50 }),
        ]);
        expect(d).toHaveLength(50);
        expect(w).toHaveLength(50);
        expect(calls).toHaveLength(1);
        expect(new URL(calls[0]!, 'http://x').searchParams.get('limit')).toBe('500');
        expect(history.unit).toBe('VND');
    });

    it('1W seam', async () => {
        // 01/12, 08/12, 15/12 và 22/12/2025 là thứ Hai. Trang 1 cắt ở thứ Tư 10/12.
        pages.push(
            page(
                [
                    bar('2025-12-10', 3000, { volume: 30 }),
                    bar('2025-12-11', 4000, { volume: 40 }),
                    bar('2025-12-12', 5000, { volume: 50 }),
                    ...['15', '16', '17', '18', '19', '22', '23'].map((d) =>
                        bar(`2025-12-${d}`, 6000),
                    ),
                ],
                '2025-12-10',
            ),
            page(
                [
                    ...['01', '02', '03', '04', '05'].map((d) => bar(`2025-12-${d}`, 500)),
                    bar('2025-12-08', 1000, { volume: 10 }),
                    bar('2025-12-09', 2000, { volume: 20 }),
                ],
                null,
            ),
        );
        const source = createMerixDataSource(dailyHistory('FPT'), '1W');
        const weeks = [];
        let to = Infinity;
        for (;;) {
            const got = await source.loadHistory({ ...req, timeframe: '1W', to, count: 1 });
            if (got.length === 0) break;
            weeks.unshift(...got);
            to = got[0]!.time;
        }
        const seam = weeks.filter((b) => b.time === sessionTime('2025-12-08'));
        expect(seam).toHaveLength(1);
        expect(seam[0]).toMatchObject({ open: 1, close: 5, high: 5, low: 1, volume: 150 });
        expect(weeks.map((b) => b.time)).toEqual(
            ['01', '08', '15', '22'].map((d) => sessionTime(`2025-12-${d}`)),
        );
        expect(calls).toHaveLength(2);
    });

    it('count của engine là số nến của khung: đổi ra số phiên ngày, kẹp trong 500..5000', async () => {
        const limits: string[] = [];
        for (const [timeframe, count] of [
            ['1D', 100],
            ['1D', 1500],
            ['1W', 300],
            ['1M', 72],
            ['1M', 1500],
        ] as const) {
            clearDailyHistory();
            pages.push(page([bar('2026-12-10', 1)], null));
            await createMerixDataSource(dailyHistory('FPT'), timeframe).loadHistory({
                instrumentId: 'FPT',
                timeframe,
                to: Infinity,
                count,
            });
            limits.push(new URL(calls.at(-1)!, 'http://x').searchParams.get('limit')!);
        }
        // Xin thêm một nến của khung vì nhóm cũ nhất bị bỏ khi chưa hết lịch sử.
        expect(limits).toEqual(['500', '1501', '1505', '1533', '5000']);
    });

    it('1W: trang cuối rỗng (nextBefore null) vẫn trả nhóm cũ nhất', async () => {
        // 30/11 và 07/12/2026 là thứ Hai.
        pages.push(
            page(
                [
                    bar('2026-12-10', 4),
                    bar('2026-12-11', 5),
                    bar('2026-12-14', 6),
                    bar('2026-12-15', 7),
                ],
                '2026-12-10',
            ),
            page(
                [
                    bar('2026-12-03', 1),
                    bar('2026-12-04', 2),
                    bar('2026-12-07', 3),
                    bar('2026-12-08', 3),
                    bar('2026-12-09', 3),
                ],
                '2026-12-03',
            ),
            page([], null),
        );
        const source = createMerixDataSource(dailyHistory('FPT'), '1W');
        const first = await source.loadHistory({ ...req, timeframe: '1W', to: Infinity, count: 1 });
        const second = await source.loadHistory({
            ...req,
            timeframe: '1W',
            to: first[0]!.time,
            count: 1,
        });
        expect(second.map((b) => b.close)).toEqual([0.005]);
        const third = await source.loadHistory({
            ...req,
            timeframe: '1W',
            to: second[0]!.time,
            count: 1,
        });
        expect(new URL(calls[2]!, 'http://x').searchParams.get('before')).toBe('2026-12-03');
        expect(third).toHaveLength(1);
        expect(third[0]).toMatchObject({
            time: sessionTime('2026-12-03'),
            open: 0.001,
            close: 0.002,
        });
        expect(source.exhausted).toBe(true);
        expect(calls).toHaveLength(3);
    });

    it('a 3D source returns aggregated bars', async () => {
        const dates = ['07', '08', '09', '10', '11', '14', '15'];
        pages = [
            page(
                dates.map((d) => bar(`2026-12-${d}`, 47000)),
                null,
            ),
        ];
        const source = createMerixDataSource(dailyHistory('FPT'), '3D');
        const got = await source.loadHistory({
            instrumentId: 'FPT',
            timeframe: '3D',
            to: Infinity,
            count: 50,
        });
        expect(got.map((b) => b.time)).toEqual(
            ['07', '08', '11'].map((d) => sessionTime(`2026-12-${d}`)),
        );
        expect(got.map((b) => b.volume)).toEqual([100, 300, 300]);
        expect(sessionsPerBar('2W')).toBe(10);
    });

    it('nD paging keeps the newest groups aligned', async () => {
        const days = (dates: string[]) => dates.map((d) => bar(`2026-${d}`, 47000));
        const at = (dates: string[]) => dates.map((d) => sessionTime(`2026-${d}`));
        const newer = ['07', '08', '09', '10', '11', '14', '15', '16', '17', '18'];
        pages = [
            page(days(newer.map((d) => `12-${d}`)), '2026-12-07'),
            page(days(['11-30', '12-01', '12-02', '12-03', '12-04']), null),
        ];
        const source = createMerixDataSource(dailyHistory('FPT'), '3D');
        const req = { instrumentId: 'FPT', timeframe: '3D', count: 2 };
        const first = await source.loadHistory({ ...req, to: Infinity });
        expect(first.map((b) => b.time)).toEqual(at(['12-11', '12-16']));
        expect(calls).toHaveLength(1);

        const next = await source.loadHistory({ ...req, to: first[0]!.time });
        expect(calls).toHaveLength(2);
        expect(next.map((b) => b.time)).toEqual(at(['12-03', '12-08']));
        expect([...next, ...first].map((b) => b.volume)).toEqual([300, 300, 300, 300]);
    });

    it('exhausted', async () => {
        pages.push(page([], null));
        const source = createMerixDataSource(dailyHistory('NEW'), '1M');
        expect(await source.loadHistory({ ...req, timeframe: '1M', to: Infinity })).toEqual([]);
        expect(source.exhausted).toBe(true);
        expect(await source.loadHistory({ ...req, timeframe: '1M', to: Infinity })).toEqual([]);
        expect(calls).toHaveLength(1);
    });

    it('nguồn bị huỷ thì loadHistory từ chối AbortError và lượt tải không còn ai chờ bị huỷ', async () => {
        const fetched = stubPendingFetch();
        const ctrl = new AbortController();
        const source = createMerixDataSource(dailyHistory('FPT'), '1D', ctrl.signal);
        const loading = source.loadHistory({ ...req, timeframe: '1D', to: Infinity });
        await Promise.resolve();
        ctrl.abort();
        await expect(loading).rejects.toMatchObject({ name: 'AbortError' });
        expect(fetched[0]!.signal.aborted).toBe(true);
    });
});

/** `fetch` treo tới khi test gọi `resolve` của lượt đó, để kiểm các lượt chờ chồng nhau. */
function stubPendingFetch() {
    const fetched: { signal: AbortSignal; resolve: (body: ChartBars) => void }[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(
            (url: string, init: RequestInit) =>
                new Promise<Response>((resolve) => {
                    calls.push(url);
                    fetched.push({
                        signal: init.signal!,
                        resolve: (body) => resolve(Response.json(body)),
                    });
                }),
        ),
    );
    return fetched;
}

describe('dailyHistory', () => {
    const fullPage = () => page([bar('2026-12-10', 1)], '2026-12-10');

    it('concurrent ensure shares one request', async () => {
        const fetched = stubPendingFetch();
        const history = dailyHistory('FPT');
        const a = history.ensure(Infinity, 300);
        const b = history.ensure(Infinity, 300);
        await Promise.resolve();
        expect(fetched).toHaveLength(1);
        // Trang chỉ có một phiên: cả hai còn thiếu và cùng chờ lượt thứ hai, cũng dùng chung.
        fetched[0]!.resolve(fullPage());
        await vi.waitFor(() => expect(fetched).toHaveLength(2));
        fetched[1]!.resolve(page([], null));
        await Promise.all([a, b]);
        expect(calls).toHaveLength(2);
        expect(history.exhausted).toBe(true);
    });

    it('abort only leaves', async () => {
        const fetched = stubPendingFetch();
        const history = dailyHistory('FPT');
        const ctrlA = new AbortController();
        const a = history.ensure(Infinity, 1, ctrlA.signal);
        const b = history.ensure(Infinity, 1);
        await Promise.resolve();
        ctrlA.abort();
        await expect(a).rejects.toMatchObject({ name: 'AbortError' });
        await expect(a).rejects.toBeInstanceOf(DOMException);
        expect(fetched[0]!.signal.aborted).toBe(false);
        fetched[0]!.resolve(fullPage());
        await b;
        expect(history.bars()).toHaveLength(1);

        // Cả hai cùng huỷ thì lượt tải đang bay bị huỷ.
        const ctrlC = new AbortController();
        const ctrlD = new AbortController();
        const c = history.ensure(Infinity, 5, ctrlC.signal);
        const d = history.ensure(Infinity, 5, ctrlD.signal);
        await Promise.resolve();
        expect(fetched).toHaveLength(2);
        ctrlC.abort();
        expect(fetched[1]!.signal.aborted).toBe(false);
        ctrlD.abort();
        await expect(c).rejects.toMatchObject({ name: 'AbortError' });
        await expect(d).rejects.toMatchObject({ name: 'AbortError' });
        expect(fetched[1]!.signal.aborted).toBe(true);

        // Lượt đã huỷ không bị dùng lại: người gọi sau có lượt tải mới.
        const e = history.ensure(Infinity, 2);
        await Promise.resolve();
        expect(fetched).toHaveLength(3);
        expect(new URL(calls[2]!, 'http://x').searchParams.get('before')).toBe('2026-12-10');
        fetched[2]!.resolve(page([], null));
        await e;
    });

    it('failed page retries', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) => {
                calls.push(url);
                return calls.length === 1
                    ? Response.json({ code: 'TIMEOUT', detail: 'slow' }, { status: 504 })
                    : Response.json(page([bar('2026-12-10', 1)], null));
            }),
        );
        const history = dailyHistory('FPT');
        await expect(history.ensure(Infinity, 1)).rejects.toMatchObject({ code: 'TIMEOUT' });
        expect(history.unit).toBeNull();
        await history.ensure(Infinity, 1);
        expect(calls).toHaveLength(2);
        expect(history.bars()).toHaveLength(1);
    });

    it('một trang theo basis khác không được nối: lịch sử bị bỏ và báo BASIS_CHANGED', async () => {
        pages.push(
            { ...page([bar('2026-12-10', 1)], '2026-12-10'), priceBasis: 'T2' },
            { ...page([bar('2026-12-09', 1)], '2026-12-09'), priceBasis: 'T2' },
            // Giá đã tính lại giữa hai lần cuộn lùi: trang cũ hơn mang basis mới.
            { ...page([bar('2026-12-08', 2)], null), priceBasis: 'T3' },
        );
        const history = dailyHistory('FPT');
        expect(history.priceBasis).toBeNull();
        await history.ensure(Infinity, 1);
        expect(history.priceBasis).toBe('T2');
        await history.ensure(Infinity, 2);
        await expect(history.ensure(Infinity, 3)).rejects.toMatchObject({
            code: 'BASIS_CHANGED',
        });
        expect(calls).toHaveLength(3);
        expect(history.bars().map((b) => b.time)).toEqual([
            sessionTime('2026-12-09'),
            sessionTime('2026-12-10'),
        ]);
        expect(history.priceBasis).toBe('T2');
        expect(history.exhausted).toBe(false);
        // Lần `dailyHistory` sau tải lại từ đầu theo basis mới.
        expect(dailyHistory('FPT')).not.toBe(history);
    });

    it('cache', () => {
        const first = dailyHistory('FPT');
        expect(dailyHistory('FPT')).toBe(first);
        for (let i = 0; i < 16; i++) dailyHistory(`S${i}`);
        expect(dailyHistory('FPT')).not.toBe(first);
    });

    it('lịch sử tải từ ngày trước được thay, trừ khi còn lượt tải đang bay', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            // 23:00 giờ Việt Nam ngày 18/12.
            vi.setSystemTime(new Date('2026-12-18T16:00:00Z'));
            pages.push(page([bar('2026-12-17', 1)], null));
            const first = dailyHistory('FPT');
            await first.ensure(Infinity, 1);
            vi.setSystemTime(new Date('2026-12-18T16:59:59Z'));
            expect(dailyHistory('FPT')).toBe(first);

            // Sang 19/12 giờ Việt Nam (vẫn 18/12 theo UTC): tải lại, không giữ nến hôm qua.
            vi.setSystemTime(new Date('2026-12-18T17:00:00Z'));
            const second = dailyHistory('FPT');
            expect(second).not.toBe(first);

            // Lượt tải bắt đầu hôm trước mà còn đang bay thì giữ: người đang chờ dùng chung nó.
            pages.push(page([bar('2026-12-18', 2)], null));
            const loading = second.ensure(Infinity, 1);
            vi.setSystemTime(new Date('2026-12-19T17:00:00Z'));
            expect(dailyHistory('FPT')).toBe(second);
            await loading;
            expect(dailyHistory('FPT')).not.toBe(second);
            expect(calls).toHaveLength(2);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('proxy /api/market cho biểu đồ', () => {
    const call = (query: string) =>
        GET({ url: new URL(`http://x/api/market?${query}`), clientAddress: '127.0.0.1' } as never);

    it('symbol sai regex thì 400 và không gọi backend', async () => {
        for (const symbol of ['FPT/../admin', '', '..', 'A'.repeat(21)]) {
            const response = await call(`kind=bars&symbol=${encodeURIComponent(symbol)}`);
            expect(response.status, symbol).toBe(400);
        }
        expect((await call('kind=events')).status).toBe(400);
        expect(calls).toHaveLength(0);
    });

    it('ghép symbol vào đường dẫn, chỉ chuyển tham số được phép', async () => {
        pages.push(page([], null), page([], null), page([], null));
        await call('kind=bars&symbol=FPT&before=2026-12-10&limit=500&adjust=true&x=1');
        await call('kind=events&symbol=VNINDEX&from=2026-01-01&to=2026-12-31');
        await call('kind=adjustments&symbol=FPT&since=2026-01-01');
        expect(calls).toEqual([
            'http://backend.test/api/v1/chart/FPT/bars?adjust=true&before=2026-12-10&limit=500',
            'http://backend.test/api/v1/chart/VNINDEX/events?from=2026-01-01&to=2026-12-31',
            'http://backend.test/api/v1/chart/FPT/adjustments?since=2026-01-01',
        ]);
    });
});
