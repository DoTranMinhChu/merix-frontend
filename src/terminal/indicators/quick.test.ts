// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { createChart, type Bar } from '@merix/chart';
import type { RunOutcome } from '@merix/formula';
import { computeQuick, mountQuick } from './quick';

// Bọc `run` để một test chèn được chẩn đoán vào kết quả; mặc định vẫn chạy thật.
const extra = vi.hoisted(() => ({ diagnostics: null as RunOutcome['diagnostics'] | null }));
vi.mock('@merix/formula', async (importOriginal) => {
    const real = await importOriginal<typeof import('@merix/formula')>();
    return {
        ...real,
        run: (...args: Parameters<typeof real.run>) => {
            const out = real.run(...args);
            return extra.diagnostics ? { ...out, diagnostics: extra.diagnostics } : out;
        },
    };
});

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

/** Canvas giả: ghi lại mọi lệnh vẽ, như test của engine. */
function recordingCtx(calls: string[]): CanvasRenderingContext2D {
    return new Proxy({} as Record<string, unknown>, {
        get(target, prop) {
            if (typeof prop === 'symbol' || prop === 'then') return undefined;
            if (prop in target) return target[prop];
            if (prop === 'measureText') return (text: string) => ({ width: text.length * 7 });
            return (...args: unknown[]) => calls.push(`${String(prop)}(${args.join(',')})`);
        },
        set(target, prop, value) {
            if (typeof prop === 'string') target[prop] = value;
            return true;
        },
    }) as unknown as CanvasRenderingContext2D;
}

function makeChart() {
    const frames: FrameRequestCallback[] = [];
    const calls: string[] = [];
    const container = document.createElement('div');
    document.body.append(container);
    const chart = createChart(container, {
        requestFrame: (cb) => frames.push(cb),
        cancelFrame: () => {},
        contextFactory: () => recordingCtx(calls),
        width: 1000,
        height: 600,
    });
    /**
     * Vẽ một khung và trả về các lệnh vẽ của khung đó. Bỏ `clearRect`: khung đầu xoá cả các lớp
     * mà lần vẽ lại về sau không đụng tới.
     */
    const draw = (): string[] => {
        calls.length = 0;
        for (const cb of frames.splice(0)) cb(0);
        return calls.filter((call) => !call.startsWith('clearRect('));
    };
    return { chart, draw };
}

describe('computeQuick', () => {
    it('MA20 bắt đầu ở nến thứ 20', () => {
        const ma = computeQuick('ma20', closes1to30()).plots[0]!;
        expect(ma.values[18]).toBeNull();
        expect(ma.values[19]).toBe(10.5);
    });

    it('RSI có ba mức 70, 50, 30', () => {
        const out = computeQuick('rsi14', closes1to30());
        expect(out.levels.map((l) => l.level)).toEqual([70, 50, 30]);
    });

    it('Bollinger có ba đường và một dải', () => {
        const out = computeQuick('bbands', closes1to30());
        expect(out.plots).toHaveLength(3);
        expect(out.fills).toHaveLength(1);
    });
});

describe('mountQuick', () => {
    it('remove() gỡ hết series Bollinger đã thêm', () => {
        const bars = closes1to30();
        const { chart, draw } = makeChart();
        chart.addCandlestickSeries().setData(bars);
        chart.setLastPriceLine(false);
        const before = draw();

        const mounted = mountQuick(chart, 'bbands', bars);
        expect(draw().length).toBeGreaterThan(before.length);

        mounted.remove();
        expect(draw()).toEqual(before);
    });

    it('update(bars) tính lại với nến mới', () => {
        const bars = closes1to30();
        const { chart, draw } = makeChart();
        chart.addCandlestickSeries().setData(bars);
        const mounted = mountQuick(chart, 'ma20', bars);
        const original = draw();

        // Giá giảm dần thì MA20 đổi hướng: các điểm đường phải khác.
        mounted.update(bars.map((b, i) => ({ ...b, close: 30 - i })));
        expect(draw()).not.toEqual(original);

        mounted.update(bars);
        expect(draw()).toEqual(original);
    });

    it('kết quả có chẩn đoán thì console.warn', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        extra.diagnostics = [
            {
                code: 'E_TEST',
                severity: 'error',
                message: 'boom',
                start: { line: 1, column: 1 },
                end: { line: 1, column: 2 },
            } as RunOutcome['diagnostics'][number],
        ];
        try {
            computeQuick('ma20', closes1to30());
            expect(warn).toHaveBeenCalledOnce();
            expect(String(warn.mock.calls[0]![0])).toContain('ma20');
        } finally {
            extra.diagnostics = null;
            warn.mockRestore();
        }
    });

    it('RSI nằm ở pane riêng và remove() gỡ pane đó', () => {
        const bars = closes1to30();
        const { chart } = makeChart();
        chart.addCandlestickSeries().setData(bars);

        const mounted = mountQuick(chart, 'rsi14', bars);
        expect(chart.panes()).toHaveLength(2);
        mounted.remove();
        expect(chart.panes()).toHaveLength(1);
    });
});
