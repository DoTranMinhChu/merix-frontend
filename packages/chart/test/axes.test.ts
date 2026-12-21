import { beforeEach, describe, expect, it } from 'vitest';
import { BarSeriesStore } from '../src/data/series-store.js';
import { TimeScale } from '../src/scales/time-scale.js';
import { PriceScale } from '../src/scales/price-scale.js';
import {
    DEFAULT_AXIS_STYLE,
    MIN_PRICE_LABEL_SPACING,
    MIN_TIME_LABEL_SPACING,
    TIME_WEIGHTS,
    drawPriceAxis,
    drawTimeAxis,
    priceTicks,
    timeTicks,
} from '../src/renderer/axes.js';
import type { Bar, Rect } from '../src/types.js';
import { createRecordingContext, type RecordingContext } from './helpers/recording-context.js';
import { ONE_DAY_MS, makeBars, makeBarsWithWeekendGap } from './helpers/fixtures.js';

const TIME_RECT: Rect = { x: 0, y: 572, width: 936, height: 28 };
const PRICE_RECT: Rect = { x: 936, y: 0, width: 64, height: 300 };

describe('timeTicks', () => {
    let store: BarSeriesStore;
    let timeScale: TimeScale;

    beforeEach(() => {
        store = new BarSeriesStore();
        timeScale = new TimeScale();
        timeScale.setWidth(TIME_RECT.width);
    });

    describe('gaps in the trading calendar', () => {
        it('labels only timestamps that exist in the store', () => {
            store.setData(makeBarsWithWeekendGap());
            timeScale.setVisibleLogicalRange({ from: 0, to: 5 });

            const ticks = timeTicks(store, timeScale, TIME_RECT, 'en');

            expect(ticks.length).toBeGreaterThan(0);
            for (const tick of ticks) {
                const index = store.indexOfTime(tick.time);
                expect(store.at(index)?.time).toBe(tick.time);
            }
        });

        it('places no label on a weekend', () => {
            store.setData(makeBarsWithWeekendGap());
            timeScale.setVisibleLogicalRange({ from: 0, to: 5 });

            for (const tick of timeTicks(store, timeScale, TIME_RECT, 'en')) {
                const day = new Date(tick.time).getUTCDay();
                expect(day).not.toBe(0); // Sunday
                expect(day).not.toBe(6); // Saturday
            }
        });

        it('places no tick inside a trading halt', () => {
            // Three bars, then a two-week halt, then three more.
            const base = makeBars(6);
            const halted: Bar[] = base.map((b, i) => ({
                ...b,
                time: b.time + (i >= 3 ? 14 * ONE_DAY_MS : 0),
            }));
            store.setData(halted);
            timeScale.setVisibleLogicalRange({ from: 0, to: 5 });

            const haltStart = halted[2]!.time;
            const haltEnd = halted[3]!.time;

            for (const tick of timeTicks(store, timeScale, TIME_RECT, 'en')) {
                expect(tick.time > haltStart && tick.time < haltEnd).toBe(false);
            }
        });

        it('spaces ticks evenly by index even across a gap', () => {
            store.setData(makeBarsWithWeekendGap());
            timeScale.setVisibleLogicalRange({ from: 0, to: 5 });

            const ticks = timeTicks(store, timeScale, TIME_RECT, 'en');
            const gaps = ticks.slice(1).map((tick, i) => tick.x - ticks[i]!.x);
            for (const gap of gaps) expect(gap).toBeCloseTo(gaps[0]!, 6);
        });
    });

    describe('thinning', () => {
        it('never places labels closer than the minimum spacing', () => {
            store.setData(makeBars(5_000));
            timeScale.setVisibleLogicalRange({ from: 0, to: 4_000 });

            const ticks = timeTicks(store, timeScale, TIME_RECT, 'en');

            for (let i = 1; i < ticks.length; i += 1) {
                expect(ticks[i]!.x - ticks[i - 1]!.x).toBeGreaterThanOrEqual(
                    MIN_TIME_LABEL_SPACING,
                );
            }
        });

        it('thins further in a narrow rect', () => {
            store.setData(makeBars(500));
            timeScale.setVisibleLogicalRange({ from: 0, to: 400 });
            const wide = timeTicks(store, timeScale, TIME_RECT, 'en');

            const narrowRect: Rect = { ...TIME_RECT, width: 200 };
            timeScale.setWidth(200);
            const narrow = timeTicks(store, timeScale, narrowRect, 'en');

            expect(narrow.length).toBeLessThan(wide.length);
        });

        it('places every tick inside the rect', () => {
            store.setData(makeBars(200));
            timeScale.setVisibleLogicalRange({ from: 10, to: 90 });

            for (const tick of timeTicks(store, timeScale, TIME_RECT, 'en')) {
                expect(tick.x).toBeGreaterThanOrEqual(TIME_RECT.x);
                expect(tick.x).toBeLessThanOrEqual(TIME_RECT.x + TIME_RECT.width);
            }
        });
    });

    describe('locale', () => {
        it('formats the same timestamp differently for en and vi', () => {
            // A month's name is where the two languages part ways; a day number is
            // "14" in both.
            store.setData(makeBars(60));
            timeScale.setVisibleLogicalRange({ from: 0, to: 59 });

            const en = timeTicks(store, timeScale, TIME_RECT, 'en');
            const vi = timeTicks(store, timeScale, TIME_RECT, 'vi');
            const month = en.findIndex((tick) => tick.weight === TIME_WEIGHTS.month);

            expect(month).toBeGreaterThanOrEqual(0);
            expect(vi[month]!.time).toBe(en[month]!.time);
            expect(vi[month]!.label).not.toBe(en[month]!.label);
        });

        it('shows a time of day when the window is intraday', () => {
            store.setData(makeBars(60, { stepMs: 60_000 }));
            timeScale.setVisibleLogicalRange({ from: 0, to: 59 });

            const ticks = timeTicks(store, timeScale, TIME_RECT, 'en');

            expect(ticks[0]!.label).toMatch(/\d{1,2}:\d{2}/);
        });

        it('shows a date when the window spans many days', () => {
            store.setData(makeBars(60));
            timeScale.setVisibleLogicalRange({ from: 0, to: 59 });

            const ticks = timeTicks(store, timeScale, TIME_RECT, 'en');

            expect(ticks[0]!.label).not.toMatch(/\d{1,2}:\d{2}/);
        });
    });

    describe('hierarchy', () => {
        it('names a month at its first session, and a day number elsewhere', () => {
            // 2026-01-05 onward, daily: crosses into February.
            store.setData(makeBars(60, { startTime: Date.UTC(2026, 0, 5) }));
            timeScale.setVisibleLogicalRange({ from: 0, to: 59 });

            const ticks = timeTicks(store, timeScale, TIME_RECT, 'en', 'UTC');
            const february = ticks.find((tick) => tick.label === 'Feb');

            expect(february).toBeDefined();
            expect(new Date(february!.time).getUTCDate()).toBe(1);
            for (const tick of ticks.filter((t) => t.weight === TIME_WEIGHTS.day)) {
                expect(tick.label).toMatch(/^\d{1,2}$/);
            }
        });

        it('names a year at its first session, in bold', () => {
            store.setData(makeBars(120, { startTime: Date.UTC(2025, 10, 1) }));
            timeScale.setVisibleLogicalRange({ from: 0, to: 119 });

            const year = timeTicks(store, timeScale, TIME_RECT, 'en', 'UTC').find(
                (tick) => tick.label === '2026',
            );

            expect(year).toBeDefined();
            expect(year!.bold).toBe(true);
            expect(new Date(year!.time).getUTCMonth()).toBe(0);
            expect(new Date(year!.time).getUTCDate()).toBe(1);
        });

        it('keeps a month over a crowding neighbour', () => {
            // Zoomed out far enough that a month's first session and the slot
            // before it contend for the same stretch of axis.
            store.setData(makeBars(400, { startTime: Date.UTC(2025, 0, 1) }));
            timeScale.setVisibleLogicalRange({ from: 0, to: 399 });

            // The first bar in the store crosses no boundary anyone saw, so it is
            // left out; past it, a day never wins a patch of axis a month wanted.
            const ticks = timeTicks(store, timeScale, TIME_RECT, 'en', 'UTC').filter(
                (tick) => tick.index > 0,
            );

            expect(ticks.length).toBeGreaterThan(5);
            for (const tick of ticks) {
                expect(tick.weight).toBeGreaterThanOrEqual(TIME_WEIGHTS.month);
                expect(tick.label).not.toMatch(/^\d{1,2}$/);
            }
        });

        it('shows a time of day between days on an intraday chart, and the day at its boundary', () => {
            // Five-minute bars across a UTC midnight.
            store.setData(
                makeBars(200, { startTime: Date.UTC(2026, 0, 5, 20, 0), stepMs: 300_000 }),
            );
            timeScale.setVisibleLogicalRange({ from: 0, to: 199 });

            const ticks = timeTicks(store, timeScale, TIME_RECT, 'en', 'UTC');

            expect(ticks.some((tick) => tick.label === '6')).toBe(true);
            expect(ticks.some((tick) => /^\d{2}:\d{2}$/.test(tick.label))).toBe(true);
        });
    });

    describe('empty input', () => {
        it('returns no ticks for an empty store', () => {
            timeScale.setVisibleLogicalRange({ from: 0, to: 50 });
            expect(timeTicks(store, timeScale, TIME_RECT, 'en')).toEqual([]);
        });

        it('returns no ticks for a zero-width rect', () => {
            store.setData(makeBars(50));
            timeScale.setVisibleLogicalRange({ from: 0, to: 49 });
            expect(timeTicks(store, timeScale, { ...TIME_RECT, width: 0 }, 'en')).toEqual([]);
        });
    });
});

describe('priceTicks', () => {
    let priceScale: PriceScale;

    beforeEach(() => {
        priceScale = new PriceScale();
        priceScale.setHeight(PRICE_RECT.height);
    });

    it('produces nice steps from the 1-2-5 progression', () => {
        priceScale.autoScaleTo({ min: 1195, max: 1235 });
        const values = priceTicks(priceScale, PRICE_RECT, 'en').map((t) => t.value);
        expect(values).toEqual([1200, 1210, 1220, 1230]);
    });

    it('uses a 1-2-5 step for a decimal range too', () => {
        priceScale.autoScaleTo({ min: 0.95, max: 1.35 });
        const values = priceTicks(priceScale, PRICE_RECT, 'en').map((t) => t.value);
        for (let i = 1; i < values.length; i += 1) {
            expect(values[i]! - values[i - 1]!).toBeCloseTo(values[1]! - values[0]!, 9);
        }
        expect(values.length).toBeGreaterThan(1);
    });

    it('places each tick at the y its price maps to', () => {
        priceScale.autoScaleTo({ min: 1195, max: 1235 });
        for (const tick of priceTicks(priceScale, PRICE_RECT, 'en')) {
            expect(tick.y).toBeCloseTo(PRICE_RECT.y + priceScale.priceToY(tick.value), 9);
        }
    });

    it('never places labels closer than the minimum spacing', () => {
        priceScale.autoScaleTo({ min: 0, max: 1_000_000 });
        const ticks = priceTicks(priceScale, PRICE_RECT, 'en');
        for (let i = 1; i < ticks.length; i += 1) {
            expect(Math.abs(ticks[i]!.y - ticks[i - 1]!.y)).toBeGreaterThanOrEqual(
                MIN_PRICE_LABEL_SPACING - 1e-6,
            );
        }
    });

    it('formats large numbers differently for en and vi', () => {
        priceScale.autoScaleTo({ min: 1_000_000, max: 2_000_000 });
        const en = priceTicks(priceScale, PRICE_RECT, 'en');
        const vi = priceTicks(priceScale, PRICE_RECT, 'vi');
        expect(vi[0]!.value).toBe(en[0]!.value);
        expect(vi[0]!.label).not.toBe(en[0]!.label);
    });

    it('prints a volume axis in compact form', () => {
        priceScale.autoScaleTo({ min: 0, max: 200_000_000 });
        const labels = priceTicks(priceScale, PRICE_RECT, 'en', null, true).map((t) => t.label);
        expect(labels).toContain('100M');
        expect(labels.some((label) => label.includes('000,000'))).toBe(false);
    });

    it('returns no ticks for a zero-height rect', () => {
        priceScale.autoScaleTo({ min: 1195, max: 1235 });
        expect(priceTicks(priceScale, { ...PRICE_RECT, height: 0 }, 'en')).toEqual([]);
    });

    it('survives a degenerate price range', () => {
        priceScale.autoScaleTo({ min: 100, max: 100 });
        expect(() => priceTicks(priceScale, PRICE_RECT, 'en')).not.toThrow();
    });

    describe('a short pane (K-41)', () => {
        const SHORT: Rect = { x: 0, y: 0, width: 60, height: 150 };

        beforeEach(() => {
            priceScale.setHeight(SHORT.height);
        });

        it('still gets three labels at 150px, where it used to get one', () => {
            priceScale.autoScaleTo({ min: 22, max: 78 });
            expect(priceTicks(priceScale, SHORT, 'en').length).toBeGreaterThanOrEqual(3);
            expect(
                priceTicks(priceScale, SHORT, 'en', null, false, { minSpacing: 28 }).length,
            ).toBeGreaterThanOrEqual(3);
        });

        it('reads an oscillator in quarters rather than a lone 50', () => {
            priceScale.autoScaleTo({ min: 0, max: 100 });
            const values = priceTicks(priceScale, SHORT, 'en', null, false, { minSpacing: 28 }).map(
                (tick) => tick.value,
            );
            expect(values).toEqual(expect.arrayContaining([25, 50, 75]));
        });

        it('keeps three labels on a 190px main pane', () => {
            const main: Rect = { x: 0, y: 0, width: 60, height: 190 };
            priceScale.setHeight(main.height);
            priceScale.autoScaleTo({ min: 1281.4, max: 1312.9 });
            expect(priceTicks(priceScale, main, 'en').length).toBeGreaterThanOrEqual(3);
        });
    });

    describe('a relabelled axis (K-39)', () => {
        it('ticks a percentage axis in round per cents, mapped back to prices', () => {
            priceScale.autoScaleTo({ min: 1190, max: 1340 });
            priceScale.setBaseline(1213.37);
            priceScale.setMode('percentage');
            const ticks = priceTicks(priceScale, PRICE_RECT, 'en');
            expect(ticks.length).toBeGreaterThanOrEqual(3);
            for (const tick of ticks) {
                expect(tick.label.endsWith('%')).toBe(true);
                const shown = Number(tick.label.replace('%', '').replace(/,/g, ''));
                expect(Math.abs(shown * 2 - Math.round(shown * 2))).toBeLessThan(1e-9);
                // Each label sits on the price it names.
                expect(priceScale.labelFor(tick.value)).toBeCloseTo(shown, 6);
            }
        });

        it('ticks an indexed axis in round index points', () => {
            priceScale.autoScaleTo({ min: 1190, max: 1340 });
            priceScale.setBaseline(1213.37);
            priceScale.setMode('indexed');
            for (const tick of priceTicks(priceScale, PRICE_RECT, 'en')) {
                const shown = Number(tick.label.replace(/,/g, ''));
                // On the 1-2-2.5-5 ladder: 102.5 is as round as 105.
                expect(shown * 2).toBeCloseTo(Math.round(shown * 2), 9);
            }
        });
    });
});

describe('axis drawing', () => {
    let recording: RecordingContext;

    beforeEach(() => {
        recording = createRecordingContext();
    });

    it('draws one label per time tick', () => {
        const store = new BarSeriesStore();
        store.setData(makeBars(40));
        const timeScale = new TimeScale();
        timeScale.setWidth(TIME_RECT.width);
        // A few bars of room at either end, so no label sits on the edge.
        timeScale.setVisibleLogicalRange({ from: -3, to: 42 });

        const ticks = timeTicks(store, timeScale, TIME_RECT, 'en');
        drawTimeAxis(recording.ctx, ticks, TIME_RECT, DEFAULT_AXIS_STYLE);

        expect(recording.callsTo('fillText')).toHaveLength(ticks.length);
    });

    it('names the month, or the year in January, where a daily history starts', () => {
        const store = new BarSeriesStore();
        // From 4 January 2021: the first label is the year, not a lone "4".
        store.setData(makeBars(40, { startTime: Date.UTC(2021, 0, 4, 2) }));
        const timeScale = new TimeScale();
        timeScale.setWidth(TIME_RECT.width);
        timeScale.setVisibleLogicalRange({ from: -3, to: 42 });
        expect(timeTicks(store, timeScale, TIME_RECT, 'en')[0]!.label).toBe('2021');

        store.setData(makeBars(40, { startTime: Date.UTC(2021, 2, 4, 2) }));
        expect(timeTicks(store, timeScale, TIME_RECT, 'en')[0]!.label).toBe('Mar');
    });

    it("leaves out a time label the axis's edge would cut in half", () => {
        const ticks = [
            { x: TIME_RECT.x + 2, label: 'Tháng 5', time: 0, index: 0 },
            { x: TIME_RECT.x + TIME_RECT.width / 2, label: '21', time: 1, index: 1 },
        ];
        drawTimeAxis(recording.ctx, ticks, TIME_RECT, DEFAULT_AXIS_STYLE);

        expect(recording.callsTo('fillText').map((call) => call.args[0])).toEqual(['21']);
    });

    it('draws one label per price tick', () => {
        const priceScale = new PriceScale();
        priceScale.setHeight(PRICE_RECT.height);
        priceScale.autoScaleTo({ min: 1195, max: 1235 });

        const ticks = priceTicks(priceScale, PRICE_RECT, 'en');
        drawPriceAxis(recording.ctx, ticks, PRICE_RECT, DEFAULT_AXIS_STYLE);

        expect(recording.callsTo('fillText')).toHaveLength(ticks.length);
    });

    it('restores the context state it changed', () => {
        drawTimeAxis(recording.ctx, [], TIME_RECT, DEFAULT_AXIS_STYLE);
        expect(recording.callsTo('save')).toHaveLength(1);
        expect(recording.callsTo('restore')).toHaveLength(1);
    });
});
