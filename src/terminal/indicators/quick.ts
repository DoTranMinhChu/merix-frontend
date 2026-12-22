/**
 * Chỉ báo nhanh của trang mã: bảy lựa chọn cố định của thanh công cụ (`CandleChart.astro`), mỗi
 * lựa chọn là một phiên bản chỉ báo của danh mục, vẽ qua `layer.ts` như terminal. `merix.assetChart`
 * vẫn lưu `QuickId`; workspace v1 của terminal cũng lưu `QuickId` và được chuyển bằng `quickInstance`.
 */
import type { IndicatorInstance } from './instance';

export type QuickId = 'ma20' | 'ma50' | 'ma200' | 'ema20' | 'bbands' | 'rsi14' | 'volume';

export const QUICK_INDICATORS: readonly { id: QuickId; short: string }[] = [
    { id: 'ma20', short: 'MA20' },
    { id: 'ma50', short: 'MA50' },
    { id: 'ma200', short: 'MA200' },
    { id: 'ema20', short: 'EMA20' },
    { id: 'bbands', short: 'BB' },
    { id: 'rsi14', short: 'RSI14' },
    // Không có tên ngắn: chữ hiện ra là `chart.volume` của catalog, vì "khối lượng" phải dịch.
    { id: 'volume', short: '' },
];

/** Id cố định theo `QuickId`: cùng lựa chọn luôn là cùng phiên bản (giữ khung, chiều cao). */
const INSTANCES: Readonly<Record<QuickId, IndicatorInstance>> = {
    volume: { id: 'volume:volume', defId: 'volume' },
    ma20: { id: 'sma:ma20', defId: 'sma' },
    ma50: {
        id: 'sma:ma50',
        defId: 'sma',
        params: { length: 50 },
        plots: { '0': { color: '#A78BFA' } },
    },
    ma200: {
        id: 'sma:ma200',
        defId: 'sma',
        params: { length: 200 },
        plots: { '0': { color: '#F472B6' } },
    },
    ema20: { id: 'ema:ema20', defId: 'ema' },
    bbands: { id: 'bbands:bbands', defId: 'bbands' },
    rsi14: { id: 'rsi:rsi14', defId: 'rsi' },
};

/** Bản sao mới mỗi lần: store của terminal sửa đối tượng tại chỗ, không được chạm bảng dùng chung. */
export function quickInstance(id: QuickId): IndicatorInstance {
    return structuredClone(INSTANCES[id]);
}
