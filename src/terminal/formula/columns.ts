import type { Bar } from '@merix/chart';
import type { BarColumns } from './engine';

/**
 * Nến thành cột cho công thức. Trình duyệt và runner cùng gọi, để một nến thiếu khối lượng là khoảng
 * trống ở cả hai nơi. File riêng vì trang không được kéo bộ biên dịch trong `engine.ts` vào.
 */
export function toColumns(bars: readonly Bar[]): BarColumns {
    const column = (read: (bar: Bar) => number) => Float64Array.from(bars, read);
    return {
        time: column((bar) => bar.time),
        open: column((bar) => bar.open),
        high: column((bar) => bar.high),
        low: column((bar) => bar.low),
        close: column((bar) => bar.close),
        volume: column((bar) => bar.volume ?? Number.NaN),
    };
}
