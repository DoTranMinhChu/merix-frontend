/**
 * Biểu đồ nến tạm của trang mã: hình học, chuỗi SVG, bộ chuyển sang `ChartBar` và thống kê.
 *
 * Fixture lấy hình dạng từ FPT trên `merix_dev`: năm phiên 23–30/11 thiếu giá mở cửa, cao nhất,
 * thấp nhất. Những phiên đó không được làm biểu đồ in `NaN` hay kéo trục giá về 0.
 */
import { describe, expect, it } from 'vitest';
import { candleChartSvg, candleGeometry, priceStats, toChartBars } from './candles';
import type { PricePoint } from '../../core/api/market';
import { priceLimits } from '../../core/api/board';
import { useTranslations } from '@core/i18n';

const t = useTranslations('vi');

const full = (date: string, o: number, h: number, l: number, c: number, v: number | null) =>
    ({ date, open: o, high: h, low: l, close: c, volume: v }) satisfies PricePoint;
const partial = (date: string, c: number, v: number | null) =>
    ({ date, open: null, high: null, low: null, close: c, volume: v }) satisfies PricePoint;

const FPT: PricePoint[] = [
    full('2026-11-19', 45894, 46871, 44574, 44672, 18437700),
    full('2026-11-20', 44574, 44965, 43645, 43988, 16560800),
    partial('2026-11-23', 45800, 16985400),
    partial('2026-11-25', 45010, 9304700),
    partial('2026-11-26', 43500, 14050100),
    partial('2026-11-27', 44600, 14991700),
    partial('2026-11-30', 46300, 21989809),
    full('2026-12-01', 46700, 46700, 45100, 45600, 12809100),
    full('2026-12-16', 48700, 49000, 47750, 47750, 7788700),
    full('2026-12-17', 47800, 48400, 47650, 47750, 7018800),
    full('2026-12-18', 48000, 48350, 47050, 47050, 8097600),
];

describe('candleGeometry', () => {
    it('đếm phiên thiếu mở/cao/thấp; khoảng giá lấy từ cao/thấp, phiên thiếu thì từ đóng cửa', () => {
        const g = candleGeometry(FPT, 800, 300)!;
        expect(g.partialCount).toBe(5);
        expect(g.candles).toHaveLength(11);
        expect(g.min).toBeLessThan(43500);
        expect(g.max).toBeGreaterThan(49000);
        expect(g.min).toBeGreaterThan(40000);
        const p = g.candles[2];
        expect(p.partial).toBe(true);
        expect(p.yOpen).toBeNull();
        expect(p.yHigh).toBeNull();
        expect(Number.isFinite(p.yClose)).toBe(true);
    });
    it('một phiên thì không vẽ được', () => {
        expect(candleGeometry([FPT[0]], 800, 300)).toBeNull();
    });
    it('phiên có giá đóng cửa không hợp lệ bị bỏ, còn dưới hai phiên thì null', () => {
        expect(candleGeometry([FPT[0], { ...FPT[1], close: 0 }], 800, 300)).toBeNull();
        expect(candleGeometry([FPT[0], { ...FPT[1], close: Number.NaN }], 800, 300)).toBeNull();
    });
});

describe('candleChartSvg', () => {
    const svg = candleChartSvg(t, FPT, 47750, 'STOCK', null);

    it('FPT: không có NaN, có nhãn giá cuối, đường tham chiếu và dòng ghi chú phiên thiếu', () => {
        expect(svg).not.toContain('NaN');
        expect(svg).not.toContain('Infinity');
        expect(svg).toContain('47.05');
        expect(svg).toContain('stroke-dasharray');
        expect(svg).toMatch(/5 phiên thiếu giá mở cửa/);
        expect(svg.match(/class="tick-partial"/g)).toHaveLength(5);
    });
    it('aria-label nói khoảng ngày và giá đầu/cuối', () => {
        const label = /aria-label="([^"]+)"/.exec(svg)?.[1] ?? '';
        expect(label).toContain('19/11');
        expect(label).toContain('18/12');
        expect(label).toContain('44.67');
        expect(label).toContain('47.05');
    });
    it('khối lượng null cho cột cao 0, không NaN', () => {
        const rows = [...FPT.slice(0, -1), { ...FPT.at(-1)!, volume: null }];
        const out = candleChartSvg(t, rows, 47750, 'STOCK', null);
        expect(out).not.toContain('NaN');
        const heights = [...out.matchAll(/<rect class="vol"[^>]*height="([^"]+)"/g)].map(
            (m) => m[1],
        );
        expect(heights).toHaveLength(rows.length);
        expect(heights.at(-1)).toBe('0.00');
    });
    it('chỉ số không chia 1.000', () => {
        const idx = candleChartSvg(
            t,
            [
                full('2026-12-17', 1650, 1660, 1640, 1648.63, null),
                full('2026-12-18', 1648, 1650, 1640, 1643.33, null),
            ],
            1648.63,
            'MARKET',
            null,
        );
        expect(idx).toContain('1,643.33');
        expect(idx).not.toContain('NaN');
    });
    it('giá cuối chạm trần: nhãn trục cùng màu trần với thanh giá', () => {
        const rows = [
            full('2026-12-17', 47800, 48400, 47650, 47750, 1),
            full('2026-12-18', 48000, 51000, 48000, 51000, 1),
        ];
        const out = candleChartSvg(t, rows, 47750, 'STOCK', priceLimits(47750, 'HSX'));
        expect(out).toMatch(/class="last" data-tone="ceil"/);
    });
    it('dưới hai phiên thì nói rõ, không vẽ', () => {
        const one = candleChartSvg(t, [FPT[0]], null, 'STOCK', null);
        expect(one).not.toContain('<svg');
        expect(one).toContain('Cần ít nhất hai phiên');
    });
});

describe('toChartBars', () => {
    it('giữ hình dạng Bar của engine: phiên thiếu lấy giá đóng cửa cho mở/cao/thấp', () => {
        const bars = toChartBars([FPT[2], { ...FPT[0], volume: null }]);
        expect(bars[0]).toEqual({
            time: Date.UTC(2026, 10, 23),
            open: 45800,
            high: 45800,
            low: 45800,
            close: 45800,
            volume: 16985400,
            isClosed: true,
            partial: true,
        });
        expect(bars[1].partial).toBe(false);
        expect(bars[1].open).toBe(45894);
        expect(bars[1].volume).toBeUndefined();
    });
});

describe('priceStats', () => {
    it('cao/thấp bỏ qua giá trị null, đếm phiên tăng/giảm, khối lượng trung bình bỏ null', () => {
        const rows = [...FPT.slice(0, -1), { ...FPT.at(-1)!, volume: null }];
        const s = priceStats(rows)!;
        expect(s.high).toBe(49000);
        expect(s.low).toBe(43500);
        expect(s.change).toBeCloseTo(47050 / 44672 - 1, 10);
        expect(s.up).toBe(4);
        expect(s.down).toBe(5);
        const vols = rows.map((r) => r.volume).filter((v): v is number => v !== null);
        expect(s.avgVolume).toBeCloseTo(vols.reduce((a, b) => a + b, 0) / vols.length, 6);
    });
    it('không có khối lượng nào thì trung bình là null, không phải 0', () => {
        const s = priceStats(FPT.map((r) => ({ ...r, volume: null })))!;
        expect(s.avgVolume).toBeNull();
    });
    it('một phiên: không có thay đổi; không phiên nào thì null', () => {
        expect(priceStats([FPT[0]])!.change).toBeNull();
        expect(priceStats([])).toBeNull();
    });
});
