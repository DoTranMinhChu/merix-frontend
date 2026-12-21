/**
 * Phần còn lại của `candles.ts` sau khi biểu đồ chuyển sang engine: bộ chuyển sang `ChartBar` và
 * thống kê.
 *
 * Fixture lấy hình dạng từ FPT trên `merix_dev`: năm phiên 23–30/11 thiếu giá mở cửa, cao nhất,
 * thấp nhất. Những phiên đó không được kéo thống kê về 0.
 */
import { describe, expect, it } from 'vitest';
import { priceStats, toChartBars } from './candles';
import type { PricePoint } from '../../core/api/market';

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
        // Cho chú thích đọc màn hình của biểu đồ: phiên đầu và phiên cuối của khoảng.
        expect(s.first).toEqual(FPT[0]);
        expect(s.last.date).toBe('2026-12-18');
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
