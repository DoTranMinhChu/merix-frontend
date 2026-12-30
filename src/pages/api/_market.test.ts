/**
 * Proxy `/api/market`. Tên file bắt đầu bằng `_` để Astro không biến nó thành một route.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));
import { clearApiCache } from '@core/api/cache';
import { GET } from './market';

let calls: string[];

beforeEach(() => {
    calls = [];
    clearApiCache();
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
            calls.push(url);
            if (url.includes('/api/v1/data-status'))
                return Response.json({
                    latestTradingDate: '2026-12-26',
                    lagDays: 2,
                    priceRows: 10,
                    refreshedAt: '2026-12-26T10:00:00Z',
                    disclaimer: 'x',
                });
            return url.includes('/chart/XXX/')
                ? Response.json({ code: 'NOT_FOUND', message: 'no symbol' }, { status: 404 })
                : Response.json({ n: calls.length });
        }),
    );
});
afterEach(() => vi.unstubAllGlobals());

const get = (query: string) =>
    GET({
        url: new URL(`http://localhost/api/market?${query}`),
        clientAddress: '127.0.0.1',
    } as Parameters<typeof GET>[0]) as Promise<Response>;

describe('GET /api/market', () => {
    it('snapshot vẫn qua cache phản hồi: hai lần gọi, một lần tới backend', async () => {
        await get('kind=snapshot');
        await get('kind=snapshot');
        expect(calls).toHaveLength(1);
    });

    it('trang mã: số liệu của mã và các mã cùng ngành, chỉ chuyển tham số đã khai', async () => {
        await get('kind=overview&symbol=FPT&limit=9');
        await get('kind=overview&symbol=FPT');
        await get('kind=board&sector=83&limit=100&token=x');
        expect(calls).toEqual([
            'http://backend.test/api/v1/symbol-overview/FPT?',
            'http://backend.test/api/v1/market-board?limit=100&sector=83',
        ]);
        expect((await get('kind=overview&symbol=..')).status).toBe(400);
        expect(calls).toHaveLength(2);
    });

    it.each(['board', 'bars', 'events', 'adjustments'])(
        '%s không vào cache phản hồi: mỗi lần gọi đều tới backend',
        async (kind) => {
            const first = await get(`kind=${kind}&symbol=FPT`);
            const second = await get(`kind=${kind}&symbol=FPT`);
            expect(calls).toHaveLength(2);
            expect(await first.json()).toEqual({ n: 1 });
            expect(await second.json()).toEqual({ n: 2 });
            expect(second.headers.get('Cache-Control')).toBe('no-store');
        },
    );

    it('board chỉ chuyển danh sách mã và số dòng', async () => {
        await get('kind=board&symbols=FPT,VCB&limit=8&sector=8300');
        expect(calls).toEqual([
            'http://backend.test/api/v1/market-board?symbols=FPT%2CVCB&limit=8',
        ]);
    });

    it('status chỉ trả hai trường, qua cache phản hồi', async () => {
        const first = await get('kind=status');
        await get('kind=status');
        expect(calls).toHaveLength(1);
        expect(await first.json()).toEqual({
            latestTradingDate: '2026-12-26',
            refreshedAt: '2026-12-26T10:00:00Z',
        });
    });

    it('status: backend trả null hay không phải đối tượng thì hai trường là null, không lỗi 500', async () => {
        vi.mocked(fetch).mockImplementationOnce(async () => Response.json(null));
        const response = await get('kind=status');
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ latestTradingDate: null, refreshedAt: null });
    });

    it('lỗi backend giữ nguyên mã và trạng thái', async () => {
        const response = await get('kind=bars&symbol=XXX');
        expect(response.status).toBe(404);
        expect(await response.json()).toEqual({ code: 'NOT_FOUND', detail: 'no symbol' });
    });
});
