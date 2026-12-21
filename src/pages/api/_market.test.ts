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
        await get('kind=breadth');
        await get('kind=breadth');
        expect(calls).toHaveLength(1);
    });

    it.each(['bars', 'events', 'adjustments'])(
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

    it('lỗi backend giữ nguyên mã và trạng thái', async () => {
        const response = await get('kind=bars&symbol=XXX');
        expect(response.status).toBe(404);
        expect(await response.json()).toEqual({ code: 'NOT_FOUND', detail: 'no symbol' });
    });
});
