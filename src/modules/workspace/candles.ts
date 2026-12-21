/**
 * Ranh giới biểu đồ của trang mã (bản thiết kế 20/12 §5.3 mục 2, và 21/12 §7.1).
 *
 * Biểu đồ SVG tạm đã được thay bằng engine `@merix/chart` ở đúng ranh giới cũ: `mountPriceChart`
 * nay là `mountAssetChart` (`src/terminal/assetChart.ts`). `toChartBars` và `ChartBar` giữ lại
 * theo kế hoạch 1a; `priceStats` vẫn nuôi khung thống kê và chú thích đọc màn hình.
 */
import type { PricePoint } from '../../core/api/market';
import { mountAssetChart } from '../../terminal/assetChart';

/** `Bar` của engine (`time` là epoch ms UTC), cộng cờ `partial` cho phiên thiếu mở/cao/thấp. */
export interface ChartBar {
    readonly time: number;
    readonly open: number;
    readonly high: number;
    readonly low: number;
    readonly close: number;
    readonly volume?: number;
    readonly isClosed: true;
    readonly partial: boolean;
}

/** Số dương hữu hạn hoặc `null` (giá, khối lượng): nguồn đôi khi trả 0 hay số hỏng cho phiên thiếu dữ liệu. */
export const positiveOrNull = (v: number | null | undefined): number | null =>
    v != null && Number.isFinite(v) && v > 0 ? v : null;

const usable = (points: readonly PricePoint[]) =>
    points.filter((p) => positiveOrNull(p.close) !== null);

/** Bộ chuyển sang hình dạng `Bar` của engine. Phiên thiếu mở/cao/thấp lấy giá đóng cửa cho cả ba. */
export function toChartBars(points: readonly PricePoint[]): ChartBar[] {
    return usable(points).map((p) => {
        const partial =
            positiveOrNull(p.open) === null ||
            positiveOrNull(p.high) === null ||
            positiveOrNull(p.low) === null;
        const volume = positiveOrNull(p.volume) ?? undefined;
        return {
            time: Date.parse(p.date),
            open: partial ? p.close : p.open!,
            high: partial ? p.close : p.high!,
            low: partial ? p.close : p.low!,
            close: p.close,
            ...(volume === undefined ? {} : { volume }),
            isClosed: true,
            partial,
        };
    });
}

/** Ranh giới thay được: gắn biểu đồ vào một khung trống. */
export const mountPriceChart = mountAssetChart;

/**
 * Thống kê của 63 phiên cuối (bản thiết kế §5.3 mục 6). Cao/thấp bỏ giá trị null; phiên thiếu
 * cao/thấp vẫn góp giá đóng cửa, vì đó cũng là một mức giá đã khớp. Khối lượng trung bình tính
 * trên 20 phiên cuối, bỏ phiên không có khối lượng; không còn phiên nào thì `null`, không phải 0.
 * `first`/`last` là phiên đầu và cuối của khoảng, cho chú thích đọc màn hình của biểu đồ.
 */
export function priceStats(points: readonly PricePoint[]): {
    high: number;
    low: number;
    change: number | null;
    avgVolume: number | null;
    up: number;
    down: number;
    first: PricePoint;
    last: PricePoint;
} | null {
    const rows = usable(points).slice(-63);
    if (!rows.length) return null;
    let up = 0;
    let down = 0;
    for (let i = 1; i < rows.length; i++) {
        if (rows[i].close > rows[i - 1].close) up++;
        else if (rows[i].close < rows[i - 1].close) down++;
    }
    const vols = rows
        .slice(-20)
        .map((p) => p.volume)
        .filter((v): v is number => v !== null && Number.isFinite(v));
    return {
        high: Math.max(...rows.map((p) => Math.max(p.close, positiveOrNull(p.high) ?? p.close))),
        low: Math.min(...rows.map((p) => Math.min(p.close, positiveOrNull(p.low) ?? p.close))),
        change: rows.length > 1 ? rows.at(-1)!.close / rows[0].close - 1 : null,
        avgVolume: vols.length ? vols.reduce((a, b) => a + b, 0) / vols.length : null,
        up,
        down,
        first: rows[0],
        last: rows.at(-1)!,
    };
}
