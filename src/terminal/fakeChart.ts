/**
 * Engine thật trên canvas giả cho test (happy-dom không có canvas): tuỳ chọn `createChart` với
 * kích thước cố định, khung hình tay và ngữ cảnh vẽ giả; cùng nến ngày dạng API. Chỉ test import
 * file này, từ trong `vi.mock('@merix/chart', …)` bằng `await import(...)`.
 */
import type { createChart } from '@merix/chart';
import type { ChartBarDto } from '@core/api/types';

/** Ngữ cảnh vẽ nhận mọi lệnh và không làm gì; `measureText` cho chữ rộng 7px mỗi ký tự. */
const fakeContext = () =>
    new Proxy({} as Record<string, unknown>, {
        get(target, prop) {
            if (typeof prop === 'symbol' || prop === 'then') return undefined;
            if (prop in target) return target[prop];
            if (prop === 'measureText') return (text: string) => ({ width: text.length * 7 });
            return () => {};
        },
        set(target, prop, value) {
            if (typeof prop === 'string') target[prop] = value;
            return true;
        },
    }) as unknown as CanvasRenderingContext2D;

/**
 * Tuỳ chọn ghi đè lên tuỳ chọn của ô: 800×500, không tự đổi cỡ. `requestFrame` mặc định không bao
 * giờ vẽ; ca cần vẽ (VPVR chỉ tính lúc vẽ) truyền hàm giữ khung hình lại.
 */
export const fakeEngineOptions = (
    requestFrame: (cb: FrameRequestCallback) => number = () => 0,
): Partial<NonNullable<Parameters<typeof createChart>[1]>> => ({
    autoSize: false,
    width: 800,
    height: 500,
    requestFrame,
    cancelFrame: () => {},
    contextFactory: fakeContext,
});

/**
 * Các phiên thứ Hai tới thứ Sáu từ `from` tới `to`. Giá đóng cửa `close` đồng, cộng thêm `step` đồng
 * mỗi phiên; cao, thấp cách đóng cửa 100 đồng.
 */
export function sessions(from: string, to: string, close: number, step = 0): ChartBarDto[] {
    const out: ChartBarDto[] = [];
    for (let day = new Date(`${from}T00:00:00Z`); day <= new Date(`${to}T00:00:00Z`);) {
        if (day.getUTCDay() % 6 !== 0) {
            const at = close + out.length * step;
            out.push({
                date: day.toISOString().slice(0, 10),
                open: at,
                high: at + 100,
                low: at - 100,
                close: at,
                volume: 1000 + out.length,
                value: null,
                openRaw: at,
                highRaw: at + 100,
                lowRaw: at - 100,
                closeRaw: at,
                ohlcFilled: false,
            });
        }
        day = new Date(day.getTime() + 86_400_000);
    }
    return out;
}
