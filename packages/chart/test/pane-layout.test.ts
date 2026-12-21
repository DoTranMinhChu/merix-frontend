import { beforeEach, describe, expect, it } from 'vitest';
import {
    PRICE_AXIS_WIDTH,
    PaneLayout,
    PANE_SEPARATOR,
    TIME_AXIS_HEIGHT,
} from '../src/layout/pane-layout.js';

const WIDTH = 1000;
const HEIGHT = 600;

const TWO_PANES = [
    { id: 'main', heightRatio: 0.75 },
    { id: 'volume', heightRatio: 0.25 },
];

describe('PaneLayout', () => {
    let layout: PaneLayout;

    beforeEach(() => {
        layout = new PaneLayout();
        layout.setPanes(TWO_PANES);
        layout.setSize(WIDTH, HEIGHT, 1);
    });

    describe('device pixel ratio', () => {
        it.each([1, 2, 3])('backing store is the CSS size times dpr=%s', (dpr) => {
            layout.setSize(WIDTH, HEIGHT, dpr);
            expect(layout.backingSize()).toEqual({ width: WIDTH * dpr, height: HEIGHT * dpr });
        });

        it.each([2, 3])('pane rects stay in CSS pixels at dpr=%s', (dpr) => {
            const atOne = layout.paneRect('main');
            layout.setSize(WIDTH, HEIGHT, dpr);
            expect(layout.paneRect('main')).toEqual(atOne);
        });

        it('reports the dpr it was given', () => {
            layout.setSize(WIDTH, HEIGHT, 2);
            expect(layout.devicePixelRatio()).toBe(2);
        });

        it('rejects a non-positive or non-finite dpr', () => {
            expect(() => layout.setSize(WIDTH, HEIGHT, 0)).toThrow(/ratio/i);
            expect(() => layout.setSize(WIDTH, HEIGHT, NaN)).toThrow(/ratio/i);
        });

        it('rounds the backing store to whole pixels', () => {
            layout.setSize(801, 601, 1.5);
            const backing = layout.backingSize();
            expect(Number.isInteger(backing.width)).toBe(true);
            expect(Number.isInteger(backing.height)).toBe(true);
        });
    });

    describe('pane geometry', () => {
        it('splits the plot height by ratio, after the time axis and separators', () => {
            const available = HEIGHT - TIME_AXIS_HEIGHT - PANE_SEPARATOR;
            expect(layout.paneRect('main').height).toBeCloseTo(available * 0.75, 9);
            expect(layout.paneRect('volume').height).toBeCloseTo(available * 0.25, 9);
        });

        it('stacks panes without overlap, separated by the separator', () => {
            const main = layout.paneRect('main');
            const volume = layout.paneRect('volume');
            expect(volume.y).toBeCloseTo(main.y + main.height + PANE_SEPARATOR, 9);
        });

        it('leaves the panes exactly filling the area above the time axis', () => {
            const volume = layout.paneRect('volume');
            expect(volume.y + volume.height).toBeCloseTo(HEIGHT - TIME_AXIS_HEIGHT, 9);
        });

        it('reserves the price axis gutter on the right of every pane', () => {
            for (const id of ['main', 'volume']) {
                expect(layout.paneRect(id).width).toBeCloseTo(WIDTH - PRICE_AXIS_WIDTH, 9);
                expect(layout.paneRect(id).x).toBe(0);
            }
        });

        it('puts the price axis beside its own pane, at the same height', () => {
            const pane = layout.paneRect('volume');
            const axis = layout.priceAxisRect('volume');
            expect(axis).toEqual({
                x: WIDTH - PRICE_AXIS_WIDTH,
                y: pane.y,
                width: PRICE_AXIS_WIDTH,
                height: pane.height,
            });
        });

        it('puts the time axis along the bottom, stopping at the price gutter', () => {
            expect(layout.timeAxisRect()).toEqual({
                x: 0,
                y: HEIGHT - TIME_AXIS_HEIGHT,
                width: WIDTH - PRICE_AXIS_WIDTH,
                height: TIME_AXIS_HEIGHT,
            });
        });

        it('normalises ratios that do not sum to one', () => {
            layout.setPanes([
                { id: 'a', heightRatio: 3 },
                { id: 'b', heightRatio: 1 },
            ]);
            const available = HEIGHT - TIME_AXIS_HEIGHT - PANE_SEPARATOR;
            expect(layout.paneRect('a').height).toBeCloseTo(available * 0.75, 9);
        });

        it('gives a single pane the whole plot height with no separator', () => {
            layout.setPanes([{ id: 'main', heightRatio: 1 }]);
            expect(layout.paneRect('main').height).toBeCloseTo(HEIGHT - TIME_AXIS_HEIGHT, 9);
        });

        it('throws for an unknown pane id', () => {
            expect(() => layout.paneRect('nope')).toThrow(/nope/);
        });

        it('rejects duplicate pane ids', () => {
            expect(() =>
                layout.setPanes([
                    { id: 'main', heightRatio: 1 },
                    { id: 'main', heightRatio: 1 },
                ]),
            ).toThrow(/duplicate/i);
        });

        it('rejects a non-positive height ratio', () => {
            expect(() => layout.setPanes([{ id: 'main', heightRatio: 0 }])).toThrow(/ratio/i);
        });
    });

    describe('degenerate sizes', () => {
        it('is not renderable at 0x0 and produces no negative rect', () => {
            layout.setSize(0, 0, 1);
            expect(layout.isRenderable()).toBe(false);
            for (const id of ['main', 'volume']) {
                const rect = layout.paneRect(id);
                expect(rect.width).toBeGreaterThanOrEqual(0);
                expect(rect.height).toBeGreaterThanOrEqual(0);
            }
        });

        it('is not renderable when height is smaller than the time axis', () => {
            layout.setSize(WIDTH, TIME_AXIS_HEIGHT - 1, 1);
            expect(layout.isRenderable()).toBe(false);
        });

        it('is not renderable when width is smaller than the price gutter', () => {
            layout.setSize(PRICE_AXIS_WIDTH - 1, HEIGHT, 1);
            expect(layout.isRenderable()).toBe(false);
        });

        it('is renderable at a normal size', () => {
            expect(layout.isRenderable()).toBe(true);
        });

        it('produces no negative rect when height leaves no room for separators', () => {
            layout.setSize(WIDTH, TIME_AXIS_HEIGHT + 1, 1);
            for (const id of ['main', 'volume']) {
                expect(layout.paneRect(id).height).toBeGreaterThanOrEqual(0);
            }
        });

        it('rejects a negative or non-finite size', () => {
            expect(() => layout.setSize(-1, HEIGHT, 1)).toThrow(/size/i);
            expect(() => layout.setSize(WIDTH, NaN, 1)).toThrow(/size/i);
        });

        it('survives a resize to zero and back, restoring the same rects', () => {
            const before = layout.paneRect('main');
            layout.setSize(0, 0, 1);
            layout.setSize(WIDTH, HEIGHT, 1);
            expect(layout.paneRect('main')).toEqual(before);
        });
    });
});

describe('a short chart keeps its price pane readable (WP-17)', () => {
    /** A phone on its side: about 265px of plot under the bar. */
    const SHORT = 265 + TIME_AXIS_HEIGHT + 3 * PANE_SEPARATOR;
    const CROWDED = [
        { id: 'main', heightRatio: 0.46 },
        { id: 'volume', heightRatio: 0.18 },
        { id: 'rsi', heightRatio: 0.18 },
        { id: 'ema', heightRatio: 0.18 },
    ];

    it('gives the price pane most of a short chart, the others sharing the rest', () => {
        const layout = new PaneLayout();
        layout.setPanes(CROWDED);
        layout.setSize(750, SHORT, 1);
        expect(layout.paneRect('main').height).toBeCloseTo(265 * 0.6, 6);
        // The lower panes keep their proportions and fill the rest exactly.
        const rsi = layout.paneRect('rsi');
        expect(rsi.height).toBeCloseTo((265 * 0.4) / 3, 6);
        const ema = layout.paneRect('ema');
        expect(ema.y + ema.height).toBeCloseTo(265 + 3 * PANE_SEPARATOR, 6);
    });

    it("leaves a tall chart's split to the ratios", () => {
        const layout = new PaneLayout();
        layout.setPanes(CROWDED);
        layout.setSize(1000, 800 + TIME_AXIS_HEIGHT + 3 * PANE_SEPARATOR, 1);
        expect(layout.paneRect('main').height).toBeCloseTo(800 * 0.46, 6);
    });
});
