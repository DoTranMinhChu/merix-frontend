import type { APIRoute } from 'astro';
import { apiGet, SSR_BUDGET_MS } from '@core/api/client';
import { cachedApiGet } from '@core/api/cache';

// Route nay tra MA, khong tra chu hien thi (ADR-035): no la mot API, va chu cua no do
// catalog i18n cua ben goi quyet dinh — dung mot lop voi loi tu backend.
// Fixed upstream allowlist: never proxy arbitrary URLs or admin endpoints.
export const GET: APIRoute = async ({ url, clientAddress: clientIp }) => {
    const kind = url.searchParams.get('kind');
    // `uncached`: phản hồi của biểu đồ lớn (một trang nến tới ~1 MB), mà cache phản hồi chỉ giới
    // hạn số mục chứ không giới hạn cỡ, nên khách ẩn danh có thể làm đầy bộ nhớ tiến trình SSR.
    // `pick`: chỉ trả các trường này, kẻo trang công khai lộ số đếm nội bộ của trạng thái dữ liệu.
    const routes: Record<
        string,
        { path: string; params: string[]; uncached?: true; pick?: readonly string[] }
    > = {
        snapshot: {
            path: '/api/v1/market-snapshot',
            params: ['level', 'search', 'sector', 'symbols', 'after', 'limit'],
        },
        // Mã đang theo dõi nằm ngoài 250 mã dựng sẵn, mã gợi ý của ô tìm, và các mã cùng ngành.
        board: {
            path: '/api/v1/market-board',
            params: ['symbols', 'limit', 'sector'],
            uncached: true,
        },
        forecast: { path: '/api/v1/m0-forecasts', params: ['symbol'] },
        // Trang mã: số liệu, phiên, tin của mã đang xem.
        overview: { path: '/api/v1/symbol-overview/{symbol}', params: [] },
        bars: {
            path: '/api/v1/chart/{symbol}/bars',
            params: ['adjust', 'before', 'limit'],
            uncached: true,
        },
        events: { path: '/api/v1/chart/{symbol}/events', params: ['from', 'to'], uncached: true },
        adjustments: {
            path: '/api/v1/chart/{symbol}/adjustments',
            params: ['since'],
            uncached: true,
        },
        // Terminal tự làm mới sau lần nạp dữ liệu ngày (`terminal/data/freshness.ts`).
        status: {
            path: '/api/v1/data-status',
            params: [],
            pick: ['latestTradingDate', 'refreshedAt'],
        },
    };
    const route = kind ? routes[kind] : undefined;
    if (!route) return Response.json({ code: 'BAD_REQUEST' }, { status: 400 });
    let path = route.path;
    if (path.includes('{symbol}')) {
        const symbol = url.searchParams.get('symbol') ?? '';
        // Cùng mẫu với `SYMBOL_PATTERN` (không phân biệt hoa thường): ký tự đầu là chữ hay số, nên
        // chuỗi dấu chấm ('..', một bước lùi thư mục trong đường dẫn) không lọt.
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$/.test(symbol))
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
    const target = `${path}?${params}`;
    const result = route.uncached
        ? await apiGet<unknown>(target, SSR_BUDGET_MS.core, clientIp)
        : await cachedApiGet<unknown>(target, {
              timeoutMs: SSR_BUDGET_MS.core,
              clientIp,
              fromVisitor: true,
          });
    const pick = route.pick;
    // Backend trả thứ không phải đối tượng thì các trường là null, không ném thành lỗi 500.
    const source =
        result.kind === 'ok' && typeof result.data === 'object' && result.data !== null
            ? (result.data as Record<string, unknown>)
            : {};
    const data =
        pick && result.kind === 'ok'
            ? Object.fromEntries(pick.map((key) => [key, source[key] ?? null]))
            : null;
    return result.kind === 'ok'
        ? Response.json(data ?? result.data, { headers: { 'Cache-Control': 'no-store' } })
        : Response.json(
              { code: result.code, detail: result.message },
              {
                  status: result.status >= 400 ? result.status : 503,
                  headers: { 'Cache-Control': 'no-store' },
              },
          );
};
