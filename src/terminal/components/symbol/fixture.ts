/** Dùng trong test: tổng quan của một cổ phiếu và một chỉ số, theo hợp đồng của `/symbol-overview`. */
import type { SymbolOverview } from '@core/api/symbolOverview';

/** `/api/market` giả: mã nào cũng là `STOCK`, chưa có dự báo; mọi yêu cầu khác là danh sách rỗng. */
export async function fakeMarket(url: string | URL | Request): Promise<Response> {
    const kind = new URL(String(url), 'http://x').searchParams.get('kind');
    if (kind === 'overview') return Response.json(STOCK);
    if (kind === 'forecast') return Response.json({ code: 'FORECAST_NOT_READY' }, { status: 404 });
    return Response.json({ items: [] });
}

export const STOCK: SymbolOverview = {
    symbol: 'FPT',
    name: 'Công ty Cổ phần FPT',
    level: 'STOCK',
    exchange: 'HSX',
    sector: '9500',
    quote: {
        tradingDate: '2026-12-30',
        close: 44600,
        reference: 45400,
        ceiling: 48550,
        floor: 42250,
        tone: 'DOWN',
        changePct: -1.762,
        volume: 3_800_000,
        valueVnd: 171_900_000_000,
        foreignNetVnd: -7_000_000_000,
        foreignDate: '2026-12-30',
        yearLow: 43060,
        yearHigh: 95280,
    },
    sessions: [
        ['2026-12-30', 44600, -1.762, 'DOWN'],
        ['2026-12-29', 45400, 1.339, 'UP'],
        ['2026-12-28', 44800, 0, 'FLAT'],
    ].map(([date, close, changePct, tone]) => ({
        date,
        close,
        changePct,
        tone,
        volume: 3_800_000,
        valueVnd: 164_200_000_000,
        foreignNetVnd: 11_900_000_000,
        propNetVnd: null,
    })) as SymbolOverview['sessions'],
    news: [
        {
            title: 'FPT <ký> hợp đồng',
            url: 'https://cafef.vn/a.chn',
            publishedAt: '2026-12-30T07:20:00Z',
            timeKnown: true,
            source: 'cafef.vn',
        },
        {
            title: 'Tin có địa chỉ xấu',
            url: 'javascript:alert(1)',
            publishedAt: null,
            timeKnown: false,
            source: 'x',
        },
    ],
};

export const INDEX: SymbolOverview = {
    ...STOCK,
    symbol: 'VNINDEX',
    name: 'VN-Index',
    level: 'MARKET',
    exchange: null,
    sector: null,
    quote: {
        ...STOCK.quote!,
        close: 1574.46,
        reference: 1570,
        ceiling: null,
        floor: null,
        tone: 'UP',
        changePct: 0.284,
        valueVnd: null,
        foreignNetVnd: null,
        foreignDate: null,
        yearLow: 1100.5,
        yearHigh: 1700,
    },
    news: [],
};
