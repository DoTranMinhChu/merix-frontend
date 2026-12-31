/** Dùng trong test: dự báo phát lúc 08:41 ngày 30/12/2026, trước phiên 30/12, theo hợp đồng. */
import type { M0Forecast, M0Forecasts } from '@core/api/m0';

const END = { 1: '2026-12-30', 5: '2027-01-06', 21: '2027-01-28' };

/** Một ô: mặc định là mức nền chưa kiểm chứng. */
export const cell = (
    target: M0Forecast['target'],
    horizonSessions: 1 | 5 | 21,
    over: Partial<M0Forecast> = {},
): M0Forecast => ({
    target,
    horizonSessions,
    targetDate: END[horizonSessions],
    targetDateProjected: true,
    shown: 'B2',
    up: 0.47,
    flat: 0.08,
    down: 0.45,
    low: null,
    high: null,
    state: 'NOT_VALIDATED',
    abstainReason: null,
    evidence: null,
    ...over,
});

const VALID = { shown: 'M0', evidence: null } as const;
export const SIGNAL = {
    ...VALID,
    state: 'SIGNAL',
    up: 0.72,
    flat: 0.05,
    down: 0.23,
    low: 0.61,
    high: 0.8,
} as const;
export const NO_SIGNAL = {
    ...VALID,
    state: 'NO_SIGNAL',
    up: 0.49,
    flat: 0.08,
    down: 0.43,
    low: 0.42,
    high: 0.55,
} as const;
export const ABSTAIN = {
    ...VALID,
    state: 'ABSTAIN',
    up: null,
    flat: null,
    down: null,
    abstainReason: 'INSUFFICIENT_HISTORY',
} as const;

/** Đủ sáu ô như máy chủ trả; `over` là phần khác mặc định của mọi ô, hay của riêng từng ô. */
export function forecasts(
    over: Partial<M0Forecast> | ((item: M0Forecast) => Partial<M0Forecast>) = {},
    rest: Partial<M0Forecasts> = {},
): M0Forecasts {
    return {
        asset: { level: 'STOCK', symbol: 'FPT', name: 'Công ty Cổ phần FPT', exchange: 'HSX' },
        originSession: '2026-12-29',
        forecastSession: '2026-12-30',
        staleFrom: '2026-12-31T02:00:00Z',
        issuedAt: '2026-12-30T01:41:00Z',
        items: (['T1', 'T2'] as const).flatMap((target) =>
            ([1, 5, 21] as const).map((h) => {
                const item = cell(target, h);
                return { ...item, ...(typeof over === 'function' ? over(item) : over) };
            }),
        ),
        ...rest,
    };
}
