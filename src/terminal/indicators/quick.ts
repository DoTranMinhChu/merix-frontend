/**
 * Bảy chỉ báo có id cố định: bộ mặc định của một ô mới, và những gì workspace v1 đã lưu dưới dạng
 * `QuickId` (chuyển bằng `quickInstance`).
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
