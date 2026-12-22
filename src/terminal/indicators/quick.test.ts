import { describe, expect, it } from 'vitest';
import type { Bar } from '@merix/chart';
import { QUICK_INDICATORS, quickInstance } from './quick';
import { resolveInstance } from './resolve';

const DAY_MS = 86_400_000;

/** 30 nến có close = 1..30, đủ cho MA20 và Bollinger 20. */
function closes1to30(): Bar[] {
    return Array.from({ length: 30 }, (_, i) => {
        const close = i + 1;
        return {
            time: Date.UTC(2026, 0, 5) - 7 * 3600 * 1000 + i * DAY_MS,
            open: close,
            high: close + 0.5,
            low: close - 0.5,
            close,
            volume: 1000 + i,
            isClosed: true,
        };
    });
}

describe('quickInstance', () => {
    it('maps every quick id to its instance', () => {
        expect(
            Object.fromEntries(QUICK_INDICATORS.map((q) => [q.id, quickInstance(q.id)])),
        ).toEqual({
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
        });
    });

    it('gives a fresh copy each time', () => {
        expect(quickInstance('ma50')).not.toBe(quickInstance('ma50'));
        expect(quickInstance('ma50').plots).not.toBe(quickInstance('ma50').plots);
    });

    it('MA20 bắt đầu ở nến thứ 20', () => {
        const ma = resolveInstance(quickInstance('ma20'), closes1to30()).plots[0]!;
        expect(ma.values[18]).toBeNull();
        expect(ma.values[19]).toBe(10.5);
    });

    it('RSI có ba mức 70, 50, 30', () => {
        const out = resolveInstance(quickInstance('rsi14'), closes1to30());
        expect(out.levels.map((l) => l.value)).toEqual([70, 50, 30]);
    });

    it('Bollinger có ba đường và một dải', () => {
        const out = resolveInstance(quickInstance('bbands'), closes1to30());
        expect(out.plots).toHaveLength(3);
        expect(out.fills).toHaveLength(1);
    });
});
