import { beforeEach, describe, expect, it } from 'vitest';
import { TimeScale } from '../src/scales/time-scale.js';

const WIDTH = 800;

describe('TimeScale', () => {
    let scale: TimeScale;

    beforeEach(() => {
        scale = new TimeScale();
        scale.setWidth(WIDTH);
        scale.setVisibleLogicalRange({ from: 100, to: 150 });
    });

    it('maps the range start to x=0 and the range end to the full width', () => {
        expect(scale.indexToX(100)).toBeCloseTo(0, 9);
        expect(scale.indexToX(150)).toBeCloseTo(WIDTH, 9);
    });

    it('derives bar spacing from width and span', () => {
        expect(scale.barSpacing()).toBeCloseTo(WIDTH / 50, 9);
    });

    it('round-trips index to x and back for 200 sampled indices', () => {
        for (let i = 0; i < 200; i += 1) {
            const index = 100 + (i * 50) / 200;
            expect(scale.xToIndex(scale.indexToX(index))).toBeCloseTo(index, 9);
        }
    });

    it('round-trips x to index and back for 200 sampled pixels', () => {
        for (let i = 0; i <= 200; i += 1) {
            const x = (i * WIDTH) / 200;
            expect(scale.indexToX(scale.xToIndex(x))).toBeCloseTo(x, 9);
        }
    });

    it('positions by index, so a wider span packs bars closer', () => {
        const before = scale.barSpacing();
        scale.setVisibleLogicalRange({ from: 100, to: 200 });
        expect(scale.barSpacing()).toBeCloseTo(before / 2, 9);
    });

    describe('zoom', () => {
        it('keeps the index under the anchor pixel fixed', () => {
            for (const anchorX of [0, 123, 400, WIDTH]) {
                scale.setVisibleLogicalRange({ from: 100, to: 150 });
                const before = scale.xToIndex(anchorX);
                scale.zoom(anchorX, 0.8);
                expect(scale.xToIndex(anchorX)).toBeCloseTo(before, 9);
            }
        });

        it('a factor below 1 narrows the span and widens bar spacing', () => {
            const span = scale.visibleLogicalRange();
            scale.zoom(400, 0.5);
            const zoomed = scale.visibleLogicalRange();
            expect(zoomed.to - zoomed.from).toBeCloseTo((span.to - span.from) * 0.5, 9);
        });

        it('a factor above 1 widens the span', () => {
            scale.zoom(400, 2);
            const zoomed = scale.visibleLogicalRange();
            expect(zoomed.to - zoomed.from).toBeCloseTo(100, 9);
        });

        it('clamps bar spacing to the configured maximum', () => {
            const tight = new TimeScale({ minBarSpacing: 1, maxBarSpacing: 50 });
            tight.setWidth(WIDTH);
            tight.setVisibleLogicalRange({ from: 0, to: 100 });
            for (let i = 0; i < 40; i += 1) tight.zoom(400, 0.5);
            expect(tight.barSpacing()).toBeCloseTo(50, 9);
        });

        it('clamps bar spacing to the configured minimum', () => {
            const tight = new TimeScale({ minBarSpacing: 2, maxBarSpacing: 50 });
            tight.setWidth(WIDTH);
            tight.setVisibleLogicalRange({ from: 0, to: 100 });
            for (let i = 0; i < 40; i += 1) tight.zoom(400, 2);
            expect(tight.barSpacing()).toBeCloseTo(2, 9);
        });

        it('keeps the anchor fixed even when spacing clamps', () => {
            const tight = new TimeScale({ minBarSpacing: 1, maxBarSpacing: 20 });
            tight.setWidth(WIDTH);
            tight.setVisibleLogicalRange({ from: 0, to: 100 });
            tight.zoom(250, 0.01);
            expect(tight.barSpacing()).toBeCloseTo(20, 9);
            expect(tight.xToIndex(250)).toBeCloseTo(31.25, 6);
        });
    });

    describe('pan', () => {
        it('shifts content by exactly the pixel delta', () => {
            const before = scale.indexToX(120);
            scale.pan(60);
            expect(scale.indexToX(120)).toBeCloseTo(before - 60, 9);
        });

        it('does not change the span', () => {
            const before = scale.visibleLogicalRange();
            scale.pan(-137);
            const after = scale.visibleLogicalRange();
            expect(after.to - after.from).toBeCloseTo(before.to - before.from, 9);
        });

        it('does not change bar spacing', () => {
            const before = scale.barSpacing();
            scale.pan(250);
            expect(scale.barSpacing()).toBeCloseTo(before, 9);
        });
    });

    describe('scrollToLatest', () => {
        it('puts the last bar at the right edge', () => {
            scale.scrollToLatest(500);
            expect(scale.indexToX(499)).toBeCloseTo(WIDTH, 9);
        });

        it('keeps the current span', () => {
            const before = scale.visibleLogicalRange();
            scale.scrollToLatest(500);
            const after = scale.visibleLogicalRange();
            expect(after.to - after.from).toBeCloseTo(before.to - before.from, 9);
        });

        it('is a no-op for an empty series', () => {
            const before = scale.visibleLogicalRange();
            scale.scrollToLatest(0);
            expect(scale.visibleLogicalRange()).toEqual(before);
        });
    });

    describe('degenerate sizes', () => {
        it('returns a finite x when width is 0', () => {
            scale.setWidth(0);
            expect(Number.isFinite(scale.indexToX(120))).toBe(true);
        });

        it('returns a finite index when width is 0', () => {
            scale.setWidth(0);
            expect(Number.isFinite(scale.xToIndex(400))).toBe(true);
        });

        it('survives zoom and pan at zero width', () => {
            scale.setWidth(0);
            expect(() => {
                scale.zoom(0, 0.5);
                scale.pan(100);
            }).not.toThrow();
            const range = scale.visibleLogicalRange();
            expect(Number.isFinite(range.from) && Number.isFinite(range.to)).toBe(true);
        });

        it('rejects a non-positive span', () => {
            expect(() => scale.setVisibleLogicalRange({ from: 10, to: 10 })).toThrow(/span/i);
            expect(() => scale.setVisibleLogicalRange({ from: 10, to: 5 })).toThrow(/span/i);
        });

        it('rejects a non-finite width', () => {
            expect(() => scale.setWidth(NaN)).toThrow(/width/i);
        });
    });
});
