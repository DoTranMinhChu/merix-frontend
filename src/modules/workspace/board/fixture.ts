/** Chỉ dùng trong test: VIC và cả bảng của phiên 30/12/2026, rút gọn. */
import type { BoardItem, MarketBoard } from '@core/api/marketBoard';

export const boardItem = (over: Partial<BoardItem> = {}): BoardItem => ({
    symbol: 'VIC',
    name: 'Tập đoàn Vingroup - Công ty CP',
    exchange: 'HSX',
    sector: '8600',
    tradingDate: '2026-12-30',
    close: 245000,
    reference: 244000,
    ceiling: 261000,
    floor: 227000,
    tone: 'UP',
    changePct: 0.4098360655737654,
    weekPct: 1.9983347210657865,
    monthPct: 3.3755274261603407,
    volume: 1843800,
    volumeRatio: 1.0961754546589537,
    valueVnd: 450390000000,
    foreignNetVnd: -56827970000,
    spark: [224000, 232000, 245000],
    rsi14: 56.07944254971649,
    sma20GapPct: 1.2961776197465635,
    sma20Cross: null,
    atYearHigh: false,
    atYearLow: false,
    probabilityUp: 0.5169030152180967,
    ...over,
});

export const marketBoard = (over: Partial<MarketBoard> = {}): MarketBoard => ({
    tradingDate: '2026-12-30',
    foreignDate: '2026-12-30',
    refreshedAt: '2026-12-30T21:22:31.104518+07:00',
    totalAssets: 831,
    market: {
        valueVnd: 7325498203600,
        foreignNetVnd: 68063330000,
        advancers: 308,
        decliners: 345,
        unchanged: 178,
    },
    sectors: [
        {
            code: '8300',
            name: 'Ngân hàng',
            changePct: 0.586,
            monthPct: 0.399,
            valueVnd: 1949964550000,
        },
        {
            code: '8600',
            name: 'Bất động sản',
            changePct: -0.3,
            monthPct: null,
            valueVnd: 1409000000000,
        },
    ],
    items: [boardItem()],
    disclaimer: '',
    ...over,
});
