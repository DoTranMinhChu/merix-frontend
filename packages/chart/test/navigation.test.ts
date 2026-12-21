import { beforeEach, describe, expect, it } from 'vitest';
import { MIN_VISIBLE_BARS, TimeScale } from '../src/scales/time-scale.js';
import { BarSeriesStore } from '../src/data/series-store.js';
import { rangeForPreset, indexAtOrAfter, TIME_RANGE_PRESETS } from '../src/scales/presets.js';
import { makeBars, ONE_DAY_MS } from './helpers/fixtures.js';

const WIDTH = 900;

describe('navigation', () => {
    let scale: TimeScale;
    let store: BarSeriesStore;

    beforeEach(() => {
        scale = new TimeScale();
        scale.setWidth(WIDTH);
        store = new BarSeriesStore();
        store.setData(makeBars(500, { startTime: Date.UTC(2024, 0, 1) }));
        scale.fitContent(store.length);
    });

    describe('going to a date (NAV-08)', () => {
        it('finds the bar at a timestamp', () => {
            const target = store.at(100)!.time;
            expect(indexAtOrAfter(store, target)).toBe(100);
        });

        it('finds the next bar when the date itself did not trade', () => {
            // A weekend, a holiday, a halt. Landing on the next session is what a
            // reader means by "go to that day".
            const target = store.at(100)!.time + ONE_DAY_MS / 2;
            expect(indexAtOrAfter(store, target)).toBe(101);
        });

        it('gives the first bar for a date before the series', () => {
            expect(indexAtOrAfter(store, 0)).toBe(0);
        });

        it('gives the last bar for a date after the series', () => {
            expect(indexAtOrAfter(store, Number.MAX_SAFE_INTEGER)).toBe(store.length - 1);
        });

        it('has nothing to find in an empty series', () => {
            expect(indexAtOrAfter(new BarSeriesStore(), 1_000)).toBeNull();
        });

        it('centres the viewport on the bar it was given', () => {
            scale.setVisibleLogicalRange({ from: 0, to: 100 });
            scale.centerOn(300);

            const range = scale.visibleLogicalRange();
            expect((range.from + range.to) / 2).toBeCloseTo(300, 6);
            // The span is what the reader had; going to a date is not a zoom.
            expect(range.to - range.from).toBeCloseTo(100, 6);
        });
    });

    describe('time range presets (NAV-09)', () => {
        it('offers the spans a desk actually asks for', () => {
            expect(TIME_RANGE_PRESETS.map((preset) => preset.id)).toEqual([
                '1D',
                '5D',
                '1M',
                '3M',
                '6M',
                'YTD',
                '1Y',
                '5Y',
                'ALL',
            ]);
        });

        it('shows the last month, ending at the newest bar', () => {
            const range = rangeForPreset(store, '1M')!;
            expect(range.to).toBe(store.length - 1);
            // Around 22 trading days in a month of daily bars; the fixture has no
            // calendar, so this is a span rather than an exact count.
            expect(range.to - range.from).toBeGreaterThan(5);
            expect(range.to - range.from).toBeLessThan(60);
        });

        it('shows everything for ALL', () => {
            expect(rangeForPreset(store, 'ALL')).toEqual({ from: 0, to: store.length - 1 });
        });

        it('counts the year to date from the first of January', () => {
            const range = rangeForPreset(store, 'YTD')!;
            const first = store.at(Math.ceil(range.from))!;
            expect(new Date(first.time).getUTCFullYear()).toBe(
                new Date(store.at(store.length - 1)!.time).getUTCFullYear(),
            );
        });

        it('gives the whole series when the preset reaches past its start', () => {
            // Five years of a two-year series is two years, not an empty chart.
            expect(rangeForPreset(store, '5Y')).toEqual({ from: 0, to: store.length - 1 });
        });

        it('has nothing to show for an empty series', () => {
            expect(rangeForPreset(new BarSeriesStore(), '1M')).toBeNull();
        });
    });

    describe('the right margin (NAV-11)', () => {
        it('leaves no gap by default', () => {
            scale.scrollToLatest(store.length);
            expect(scale.visibleLogicalRange().to).toBeCloseTo(store.length - 1, 6);
        });

        it('keeps the newest bar clear of the axis when a margin is set', () => {
            // Room on the right is where a reader puts a trend line's projection
            // and where the next bars will appear.
            scale.setRightMargin(20);
            scale.scrollToLatest(store.length);
            expect(scale.visibleLogicalRange().to).toBeCloseTo(store.length - 1 + 20, 6);
        });

        it('refuses a margin that would be most of the screen', () => {
            // A margin wider than the viewport is a chart with no bars on it.
            scale.setVisibleLogicalRange({ from: 0, to: 99 });
            scale.setRightMargin(1_000);
            scale.scrollToLatest(store.length);

            const range = scale.visibleLogicalRange();
            expect(range.to - (store.length - 1)).toBeLessThan(range.to - range.from);
        });

        it('says what the margin is', () => {
            expect(scale.rightMargin()).toBe(0);
            scale.setRightMargin(12);
            expect(scale.rightMargin()).toBe(12);
        });
    });

    describe('bar spacing from the time axis (NAV-04)', () => {
        it('widens the bars when the axis is dragged inward', () => {
            const before = scale.barSpacing();
            scale.stretchBy(0.5);
            expect(scale.barSpacing()).toBeGreaterThan(before);
        });

        it('narrows them when it is dragged outward', () => {
            const before = scale.barSpacing();
            scale.stretchBy(2);
            expect(scale.barSpacing()).toBeLessThan(before);
        });

        it('keeps the newest bar in place while stretching', () => {
            // The right edge is the anchor, which is what makes dragging the axis
            // feel like pulling the history toward you.
            scale.setVisibleLogicalRange({ from: 100, to: 200 });
            scale.stretchBy(0.5);
            expect(scale.visibleLogicalRange().to).toBeCloseTo(200, 6);
        });

        it('refuses a factor that is not a positive number', () => {
            expect(() => scale.stretchBy(0)).toThrow(RangeError);
            expect(() => scale.stretchBy(Number.NaN)).toThrow(RangeError);
        });
    });

    describe('the ends of the data (K-35)', () => {
        let bounded: TimeScale;

        beforeEach(() => {
            bounded = new TimeScale({ barCount: () => store.length });
            bounded.setWidth(WIDTH);
            bounded.setVisibleLogicalRange({ from: 400, to: 500 });
        });

        it('keeps five bars on screen however far a pan runs into the future', () => {
            for (let drag = 0; drag < 6; drag += 1) bounded.pan(600);
            const range = bounded.visibleLogicalRange();
            // The newest MIN_VISIBLE_BARS bars, store.length - 5 … store.length - 1, still in view.
            expect(range.from).toBeCloseTo(store.length - MIN_VISIBLE_BARS, 6);
            expect(range.to - range.from).toBeCloseTo(100, 6);
        });

        it('keeps five bars on screen however far a pan runs into the past', () => {
            for (let drag = 0; drag < 30; drag += 1) bounded.pan(-600);
            expect(bounded.visibleLogicalRange().to).toBeCloseTo(MIN_VISIBLE_BARS - 1, 6);
        });

        it('lets a window already past the edge come back, and no further out', () => {
            bounded.setVisibleLogicalRange({ from: 0, to: 100 });
            bounded.shiftBy(2_000);
            const stranded = bounded.visibleLogicalRange().from;
            bounded.pan(600);
            expect(bounded.visibleLogicalRange().from).toBe(stranded);
            bounded.pan(-600);
            expect(bounded.visibleLogicalRange().from).toBeLessThan(stranded);
        });

        it('stops a zoom out from swinging the window past the newest bar', () => {
            bounded.setVisibleLogicalRange({ from: 480, to: 520 });
            // Zooming out about the right edge with all the room in the future.
            bounded.zoom(WIDTH, 50);
            expect(bounded.visibleLogicalRange().from).toBeLessThanOrEqual(
                store.length - MIN_VISIBLE_BARS + 1e-9,
            );
        });

        it('pans freely with no bar count to bound it', () => {
            for (let drag = 0; drag < 6; drag += 1) scale.pan(600);
            expect(scale.visibleLogicalRange().from).toBeGreaterThan(store.length);
        });
    });

    describe('at the newest bar', () => {
        it('knows when the newest bar sits at the right edge, margin and all', () => {
            scale.setRightMargin(5);
            scale.scrollToLatest(store.length);
            expect(scale.isAtLatest(store.length)).toBe(true);
            scale.pan(-60);
            expect(scale.isAtLatest(store.length)).toBe(false);
            scale.scrollToLatest(store.length);
            // Into the future counts as away too: the button has to bring it back.
            scale.pan(120);
            expect(scale.isAtLatest(store.length)).toBe(false);
        });
    });
});
