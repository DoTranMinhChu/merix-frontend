import type { APIRoute } from 'astro';
import { apiGet } from '@core/api/client';

// Route nay tra MA, khong tra chu hien thi (ADR-035): no la mot API, va chu cua no do
// catalog i18n cua ben goi quyet dinh — dung mot lop voi loi tu backend.
// Fixed upstream allowlist: never proxy arbitrary URLs or admin endpoints.
export const GET: APIRoute = async ({ url }) => {
    const kind = url.searchParams.get('kind');
    const routes: Record<string, { path: string; params: string[] }> = {
        snapshot: {
            path: '/api/v1/market-snapshot',
            params: ['level', 'search', 'sector', 'symbols', 'after', 'limit', 'horizon'],
        },
        series: { path: '/api/v1/market-series', params: ['symbol', 'limit'] },
        forecast: { path: '/api/v1/forecasts', params: ['symbol'] },
    };
    const route = kind ? routes[kind] : undefined;
    if (!route) return Response.json({ code: 'BAD_REQUEST' }, { status: 400 });
    const params = new URLSearchParams();
    for (const key of route.params) {
        const value = url.searchParams.get(key);
        if (value !== null) {
            if (value.length > 2000) return Response.json({ code: 'BAD_REQUEST' }, { status: 400 });
            params.set(key, value);
        }
    }
    const result = await apiGet<unknown>(`${route.path}?${params}`);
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
