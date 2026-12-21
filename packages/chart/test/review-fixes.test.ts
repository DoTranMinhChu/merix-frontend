// @vitest-environment happy-dom
//
// Regression tests, each reproducing a specific defect that was found and fixed.
import { beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart } from '../src/core/chart.js';
import { PriceScale } from '../src/scales/price-scale.js';
import { TimeScale } from '../src/scales/time-scale.js';
import { BarSeriesStore } from '../src/data/series-store.js';
import {
    MIN_TIME_LABEL_SPACING,
    TIME_WEIGHTS,
    priceTicks,
    timeTicks,
} from '../src/renderer/axes.js';
import type { ChartDataSource, Rect } from '../src/index.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
    type RecordingContext,
} from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

const WIDTH = 1000;
const HEIGHT = 600;

describe('I1 — keyboard reachability', () => {
    it('makes the container focusable, so it can receive key events at all', () => {
        const container = document.createElement('div');
        document.body.append(container);

        const chart = createChart(container, {
            contextFactory: () => createRecordingContext().ctx,
            width: WIDTH,
            height: HEIGHT,
        });

        // A div with no tabindex never receives keydown from a real user, so the
        // Escape handler was unreachable outside tests that called it directly.
        expect(container.tabIndex).toBeGreaterThanOrEqual(0);
        chart.destroy();
    });

    it('leaves a tabindex the host already chose', () => {
        const container = document.createElement('div');
        container.tabIndex = 5;
        document.body.append(container);

        const chart = createChart(container, {
            contextFactory: () => createRecordingContext().ctx,
            width: WIDTH,
            height: HEIGHT,
        });

        expect(container.tabIndex).toBe(5);
        chart.destroy();
    });
});

describe('I2 — theme actually applies', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let recordings: RecordingContext[];

    function mount(theme: 'dark'): IChart {
        recordings = [];
        const chart = createChart(container, {
            theme,
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => {
                const recording = createRecordingContext();
                recordings.push(recording);
                return recording.ctx;
            },
            width: WIDTH,
            height: HEIGHT,
        });
        chart.addCandlestickSeries().setData(makeBars(60));
        raf.tick();
        return chart;
    }

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
    });

    // MERIX: chỉ còn theme tối, nên bỏ test "light và dark vẽ khác nhau" của BI.
    it('still reports the theme it was given', () => {
        const chart = mount('dark');
        expect(chart.theme()).toBe('dark');
        chart.destroy();
    });
});

describe('I3 — history failure is recoverable through the public API', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;

    const failing: ChartDataSource = {
        loadHistory: () => Promise.reject(new Error('network down')),
    };

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => createRecordingContext().ctx,
            width: WIDTH,
            height: HEIGHT,
        });
    });

    it('reports no history state before a source is set', () => {
        expect(chart.historyState()).toBeNull();
    });

    it('surfaces the failure rather than going quietly inert', async () => {
        chart.addCandlestickSeries().setData(makeBars(50));
        chart.timeScale().setVisibleLogicalRange({ from: 0, to: 40 });
        chart.setDataSource(failing, { instrumentId: 'VN30', timeframe: '1D' });
        await Promise.resolve();
        await Promise.resolve();

        const state = chart.historyState();
        expect(state?.error).toBeInstanceOf(Error);
        expect(state?.loading).toBe(false);
    });

    it('retryHistory clears the recorded failure', async () => {
        chart.addCandlestickSeries().setData(makeBars(50));
        chart.timeScale().setVisibleLogicalRange({ from: 0, to: 40 });
        chart.setDataSource(failing, { instrumentId: 'VN30', timeframe: '1D' });
        await Promise.resolve();
        await Promise.resolve();

        chart.retryHistory();
        expect(chart.historyState()?.error).toBeNull();
    });

    it('retryHistory without a source does not throw', () => {
        expect(() => chart.retryHistory()).not.toThrow();
    });
});

describe('M1 — exchange time zone', () => {
    const RECT: Rect = { x: 0, y: 572, width: 936, height: 28 };

    function intradayTicks(timeZone: string): string[] {
        const store = new BarSeriesStore();
        // 09:00 .. 09:59 Ho Chi Minh time on a Monday = 02:00 UTC
        store.setData(makeBars(60, { startTime: Date.UTC(2026, 0, 5, 2, 0), stepMs: 60_000 }));
        const timeScale = new TimeScale();
        timeScale.setWidth(RECT.width);
        timeScale.setVisibleLogicalRange({ from: 0, to: 59 });
        return timeTicks(store, timeScale, RECT, 'en', timeZone).map((t) => t.label);
    }

    it('labels the Ho Chi Minh session open as 09:00, not 02:00', () => {
        expect(intradayTicks('Asia/Ho_Chi_Minh')[0]).toBe('09:00');
    });

    it('still labels in UTC when asked for UTC', () => {
        expect(intradayTicks('UTC')[0]).toBe('02:00');
    });

    it('defaults to UTC when no zone is given', () => {
        const store = new BarSeriesStore();
        store.setData(makeBars(60, { startTime: Date.UTC(2026, 0, 5, 2, 0), stepMs: 60_000 }));
        const timeScale = new TimeScale();
        timeScale.setWidth(RECT.width);
        timeScale.setVisibleLogicalRange({ from: 0, to: 59 });
        expect(timeTicks(store, timeScale, RECT, 'en')[0]!.label).toBe('02:00');
    });
});

describe('M4 — a collapsed price range never throws', () => {
    const RECT: Rect = { x: 936, y: 0, width: 64, height: 300 };

    it('formats ticks for a span needing more fraction digits than Intl allows', () => {
        const scale = new PriceScale();
        scale.setHeight(RECT.height);
        // Around 1000 a span this narrow is not representable at all — float64's
        // ULP there is ~1e-13 — but around a very small unit price it is, and the
        // tick step then needs more than Intl's 20-digit maximum.
        scale.setManualRange(1e-9, 1e-9 + 1e-22);
        expect(() => priceTicks(scale, RECT, 'en')).not.toThrow();
    });

    it('survives repeated zoom-in on the price axis', () => {
        const scale = new PriceScale();
        scale.setHeight(RECT.height);
        scale.autoScaleTo({ min: 1000, max: 1200 });
        for (let i = 0; i < 400; i += 1) scale.scaleBy(0.5, 150);
        expect(() => priceTicks(scale, RECT, 'en')).not.toThrow();
    });

    it('keeps the price span above a floor so the scale stays usable', () => {
        const scale = new PriceScale();
        scale.setHeight(RECT.height);
        scale.autoScaleTo({ min: 1000, max: 1200 });
        for (let i = 0; i < 400; i += 1) scale.scaleBy(0.5, 150);
        const range = scale.visibleRange();
        expect(range.max - range.min).toBeGreaterThan(0);
        expect(Number.isFinite(range.min)).toBe(true);
    });
});

describe('M3 — time labels stay pinned to their bars while panning', () => {
    const RECT: Rect = { x: 0, y: 572, width: 936, height: 28 };

    function setup(): { store: BarSeriesStore; timeScale: TimeScale; stride: number } {
        const store = new BarSeriesStore();
        store.setData(makeBars(2_000));
        const timeScale = new TimeScale();
        timeScale.setWidth(RECT.width);
        timeScale.setVisibleLogicalRange({ from: 300, to: 400 });
        const stride = Math.max(1, Math.ceil(MIN_TIME_LABEL_SPACING / timeScale.barSpacing()));
        return { store, timeScale, stride };
    }

    it('places labels on fixed slots of the data, not of the viewport', () => {
        const { store, timeScale, stride } = setup();
        const ticks = timeTicks(store, timeScale, RECT, 'en');
        // At most one label per slot of `stride` bars counted from the first bar…
        const slots = ticks.map((tick) => Math.floor(tick.index / stride));
        expect(new Set(slots).size).toBe(slots.length);
        // …and an unremarkable slot — nothing in it but days — labels its first
        // bar, so a plain stretch falls back to an even stride.
        for (const tick of ticks) {
            if (tick.weight === TIME_WEIGHTS.day) expect(tick.index % stride).toBe(0);
        }
    });

    it('keeps labelling the same bars across a sub-bar pan', () => {
        const { store, timeScale } = setup();
        const before = new Set(timeTicks(store, timeScale, RECT, 'en').map((t) => t.time));

        timeScale.pan(timeScale.barSpacing() * 0.4);
        const after = timeTicks(store, timeScale, RECT, 'en').map((t) => t.time);

        // Edges may gain or lose one label; the rest must be the same bars.
        const kept = after.filter((time) => before.has(time)).length;
        expect(kept).toBeGreaterThanOrEqual(after.length - 1);
    });
});
