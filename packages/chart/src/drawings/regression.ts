import type { Bar } from '../types.js';

export interface RegressionLine {
    /** Tính được cả ngoài cửa sổ đã khớp. */
    valueAt(index: number): number;
    /** Độ lệch chuẩn của giá đóng so với đường khớp, trong cửa sổ. */
    readonly stdev: number;
}

/**
 * Bình phương tối thiểu trên giá đóng từ `from` tới `to`, gồm cả hai, kẹp theo dữ liệu. Null khi có
 * ít hơn hai nến.
 */
export function regressionLine(
    bars: readonly Bar[],
    from: number,
    to: number,
): RegressionLine | null {
    const start = Math.max(0, Math.min(from, to));
    const end = Math.min(bars.length - 1, Math.max(from, to));
    if (start >= end) return null;

    const closes = bars.slice(start, end + 1).map((bar) => bar.close);
    const n = closes.length;

    // Tính x từ đầu cửa sổ, để số nhỏ và không mất độ chính xác.
    const meanX = (n - 1) / 2;
    const meanY = closes.reduce((sum, value) => sum + value, 0) / n;

    let numerator = 0;
    let denominator = 0;
    for (let i = 0; i < n; i += 1) {
        numerator += (i - meanX) * (closes[i]! - meanY);
        denominator += (i - meanX) ** 2;
    }

    // Mẫu số chỉ bằng 0 khi có một nến, đã loại ở trên.
    const slope = denominator === 0 ? 0 : numerator / denominator;
    const intercept = meanY - slope * meanX;

    const variance =
        closes.reduce((sum, value, i) => {
            const fitted = intercept + slope * i;
            return sum + (value - fitted) ** 2;
        }, 0) / n;

    return {
        valueAt: (index: number) => intercept + slope * (index - start),
        stdev: Math.sqrt(variance),
    };
}
