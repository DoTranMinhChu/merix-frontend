import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionTime } from '@merix/market';
import type { ChartBarDto, ChartBars } from '@core/api/types';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));
import { GET } from '../../pages/api/market';
import { clearApiCache } from '@core/api/cache';
import { createMerixDataSource, fetchBarsPage, fetchEvents, toEngineBars } from './merixBars';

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

describe('createMerixDataSource', () => {
    const req = { instrumentId: 'FPT', count: 1500 };

    it('1D: hai trang nối không trùng phiên, trang thứ ba không gọi mạng', async () => {
        pages.push(
            page([bar('2026-12-10', 1), bar('2026-12-11', 2), bar('2026-12-14', 3)], '2026-12-10'),
            page([bar('2026-12-08', 4), bar('2026-12-09', 5)], null),
        );
        const source = createMerixDataSource('FPT', '1D');
        const first = await source.loadHistory({ ...req, timeframe: '1D', to: Infinity });
        expect(source.exhausted).toBe(false);
        const second = await source.loadHistory({
            ...req,
            timeframe: '1D',
            to: first[0]!.time,
            count: 100,
        });
        expect(source.exhausted).toBe(true);

        // Lần đầu không có before; lần sau before là phiên cũ nhất đang giữ; limit tối thiểu 500.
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

    it('1W: chỗ nối giữa tuần vẫn ra đúng một nến cho tuần đó', async () => {
        // 07/12/2026 là thứ Hai. Trang 1 cắt ở thứ Tư 09/12.
        pages.push(
            page(
                [
                    bar('2026-12-09', 3, { volume: 30 }),
                    bar('2026-12-10', 4, { volume: 40 }),
                    bar('2026-12-11', 5, { volume: 50 }),
                    bar('2026-12-14', 6),
                    bar('2026-12-15', 7),
                ],
                '2026-12-09',
            ),
            page(
                [bar('2026-12-07', 1, { volume: 10 }), bar('2026-12-08', 2, { volume: 20 })],
                null,
            ),
        );
        const source = createMerixDataSource('FPT', '1W');
        const first = await source.loadHistory({ ...req, timeframe: '1W', to: Infinity });
        expect(first.map((b) => b.time)).toEqual([sessionTime('2026-12-14')]);

        const second = await source.loadHistory({ ...req, timeframe: '1W', to: first[0]!.time });
        // Trang 2 phải xin từ trước các phiên đang giữ lại, không phải từ trước nến tuần cũ nhất.
        expect(new URL(calls[1]!, 'http://x').searchParams.get('before')).toBe('2026-12-09');
        expect(second).toHaveLength(1);
        expect(second[0]).toMatchObject({
            time: sessionTime('2026-12-07'),
            open: 0.001,
            close: 0.005,
            high: 0.005,
            low: 0.001,
            volume: 150,
        });
        const times = [...second, ...first].map((b) => b.time);
        expect(new Set(times).size).toBe(times.length);
        expect(source.exhausted).toBe(true);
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
            pages.push(page([bar('2026-12-10', 1)], null));
            await createMerixDataSource('FPT', timeframe).loadHistory({
                instrumentId: 'FPT',
                timeframe,
                to: Infinity,
                count,
            });
            limits.push(new URL(calls.at(-1)!, 'http://x').searchParams.get('limit')!);
        }
        expect(limits).toEqual(['500', '1500', '1500', '1512', '5000']);
    });

    it('1W: trang thứ ba rỗng (nextBefore null) vẫn trả nhóm đang giữ', async () => {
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
        const source = createMerixDataSource('FPT', '1W');
        const first = await source.loadHistory({ ...req, timeframe: '1W', to: Infinity });
        const second = await source.loadHistory({ ...req, timeframe: '1W', to: first[0]!.time });
        expect(second.map((b) => b.close)).toEqual([0.005]);
        const third = await source.loadHistory({ ...req, timeframe: '1W', to: second[0]!.time });
        expect(new URL(calls[2]!, 'http://x').searchParams.get('before')).toBe('2026-12-03');
        expect(third).toHaveLength(1);
        expect(third[0]).toMatchObject({
            time: sessionTime('2026-12-03'),
            open: 0.001,
            close: 0.002,
        });
        expect(source.exhausted).toBe(true);
    });

    it('trang rỗng với nextBefore null là hết lịch sử', async () => {
        pages.push(page([], null));
        const source = createMerixDataSource('NEW', '1M');
        expect(await source.loadHistory({ ...req, timeframe: '1M', to: Infinity })).toEqual([]);
        expect(source.exhausted).toBe(true);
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
