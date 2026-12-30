import type { Bar } from '@merix/chart';
import type { BarColumns } from './engine';

/**
 * Nến thành cột cho công thức. Trình duyệt và runner cùng gọi, để một nến thiếu khối lượng là khoảng
 * trống ở cả hai nơi. File riêng vì trang không được kéo bộ biên dịch trong `engine.ts` vào.
 */
export function toColumns(bars: readonly Bar[]): BarColumns {
    // Vòng lặp thường: một lượt lọc đổi hàng triệu nến, mà `Float64Array.from` chậm hơn nhiều lần.
    const column = (read: (bar: Bar) => number) => {
        const values = new Float64Array(bars.length);
        for (let i = 0; i < bars.length; i += 1) values[i] = read(bars[i]!);
        return values;
    };
    return {
        time: column((bar) => bar.time),
        open: column((bar) => bar.open),
        high: column((bar) => bar.high),
        low: column((bar) => bar.low),
        close: column((bar) => bar.close),
        volume: column((bar) => bar.volume ?? Number.NaN),
    };
}
