import type { APIRoute } from 'astro';
import { SSR_BUDGET_MS } from '@core/api/client';
import { cachedApiGet } from '@core/api/cache';

// Route nay tra MA, khong tra chu hien thi (ADR-035): no la mot API, va chu cua no do
// catalog i18n cua ben goi quyet dinh — dung mot lop voi loi tu backend.
// Fixed upstream allowlist: never proxy arbitrary URLs or admin endpoints.
export const GET: APIRoute = async ({ url, clientAddress: clientIp }) => {
    const kind = url.searchParams.get('kind');
    const routes: Record<string, { path: string; params: string[] }> = {
        snapshot: {
            path: '/api/v1/market-snapshot',
            params: ['level', 'search', 'sector', 'symbols', 'after', 'limit', 'horizon'],
        },
        series: { path: '/api/v1/market-series', params: ['symbol', 'limit'] },
        breadth: { path: '/api/v1/market-breadth', params: [] },
        forecast: { path: '/api/v1/forecasts', params: ['symbol'] },
        bars: { path: '/api/v1/chart/{symbol}/bars', params: ['adjust', 'before', 'limit'] },
        events: { path: '/api/v1/chart/{symbol}/events', params: ['from', 'to'] },
        adjustments: { path: '/api/v1/chart/{symbol}/adjustments', params: ['since'] },
    };
    const route = kind ? routes[kind] : undefined;
    if (!route) return Response.json({ code: 'BAD_REQUEST' }, { status: 400 });
    let path = route.path;
    if (path.includes('{symbol}')) {
        const symbol = url.searchParams.get('symbol') ?? '';
        // Chuỗi toàn dấu chấm ('..') lọt qua regex nhưng là một bước lùi thư mục trong đường dẫn.
        if (!/^[A-Za-z0-9._-]{1,20}$/.test(symbol) || /^\.+$/.test(symbol))
            return Response.json({ code: 'BAD_REQUEST' }, { status: 400 });
        path = path.replace('{symbol}', encodeURIComponent(symbol));
    }
    const params = new URLSearchParams();
    for (const key of route.params) {
        const value = url.searchParams.get(key);
        if (value !== null) {
            if (value.length > 2000) return Response.json({ code: 'BAD_REQUEST' }, { status: 400 });
            params.set(key, value);
        }
    }
    const result = await cachedApiGet<unknown>(`${path}?${params}`, {
        timeoutMs: SSR_BUDGET_MS.core,
        clientIp,
    });
    return result.kind === 'ok'
        ? Response.json(result.data, { headers: { 'Cache-Control': 'no-store' } })
        : Response.json(
              { code: result.code, detail: result.message },
              {
                  status: result.status >= 400 ? result.status : 503,
                  headers: { 'Cache-Control': 'no-store' },
              },
          );
};
