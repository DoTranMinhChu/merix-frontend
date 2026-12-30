import { beforeEach, describe, expect, it } from 'vitest';
import { DrawingStore, anchorCountFor, isVariableAnchorKind } from '../src/drawings/store.js';
import { drawDrawings } from '../src/drawings/render.js';
import { hitTest } from '../src/drawings/hit-test.js';
import { positionReadout, infoLineReadout, angleDegrees } from '../src/drawings/measure.js';
import { createRecordingContext } from './helpers/recording-context.js';
import type { DrawingAnchor, DrawingKind } from '../src/drawings/types.js';

const RECT = { x: 0, y: 0, width: 800, height: 400 };

/** A projection with simple, checkable arithmetic. */
const projection = {
    timeToX: (time: number) => time / 10,
    priceToY: (price: number) => 400 - price,
    xToTime: (x: number) => x * 10,
    yToPrice: (y: number) => 400 - y,
    timeToIndex: (time: number) => time / 1_000,
};

function at(time: number, price: number): DrawingAnchor {
    return { time, price };
}

// Each drawing tool is its own kind rather than a flag on an existing one.
describe('the second set of drawing tools', () => {
    let store: DrawingStore;

    beforeEach(() => {
        store = new DrawingStore();
    });

    function draw(kind: DrawingKind, anchors: readonly DrawingAnchor[], text?: string): void {
        const drawing = store.add({ kind, anchors, ...(text === undefined ? {} : { text }) });
        const recording = createRecordingContext();
        drawDrawings(recording.ctx, {
            drawings: [drawing],
            selectedId: null,
            projection,
            rect: RECT,
            locale: 'en',
        });
        lastRecording = recording;
    }

    let lastRecording: ReturnType<typeof createRecordingContext>;

    function drew(method: string): boolean {
        return lastRecording.calls.some((call) => call.method === method);
    }

    function textsDrawn(): string[] {
        return lastRecording.calls
            .filter((call) => call.method === 'fillText')
            .map((call) => String(call.args[0]));
    }

    describe('how many anchors each kind takes', () => {
        it('knows a cross line by one point', () => {
            expect(anchorCountFor('crossLine')).toBe(1);
        });

        it('knows an info line by two', () => {
            expect(anchorCountFor('infoLine')).toBe(2);
        });

        it('knows a position by three: entry, stop and target', () => {
            expect(anchorCountFor('longPosition')).toBe(3);
            expect(anchorCountFor('shortPosition')).toBe(3);
        });

        it('knows a horizontal channel by three', () => {
            expect(anchorCountFor('horizontalChannel')).toBe(3);
        });

        it('knows the three ranges by two each', () => {
            expect(anchorCountFor('priceRange')).toBe(2);
            expect(anchorCountFor('dateRange')).toBe(2);
            expect(anchorCountFor('dateAndPriceRange')).toBe(2);
        });

        it('knows the annotations by one', () => {
            for (const kind of ['note', 'priceNote', 'signpost', 'flag'] as const) {
                expect(anchorCountFor(kind), kind).toBe(1);
            }
        });

        it('lets a path have as many as it is given', () => {
            // A polyline is however long the analyst drew it. A fixed count would
            // make the tool a four-point tool with a different name.
            expect(isVariableAnchorKind('path')).toBe(true);
            expect(isVariableAnchorKind('trendline')).toBe(false);
        });

        it('still refuses a path with nothing to join', () => {
            expect(() => store.add({ kind: 'path', anchors: [at(100, 200)] })).toThrow();
        });

        it('accepts a path of any length past two', () => {
            const anchors = [at(100, 200), at(200, 210), at(300, 190), at(400, 230)];
            expect(store.add({ kind: 'path', anchors }).anchors).toHaveLength(4);
        });
    });

    describe('the cross line (DRW-09)', () => {
        it('draws both a horizontal and a vertical through one point', () => {
            // One tool rather than two drawings: an analyst marking a moment and a
            // level means one thing, and moving it should move both.
            draw('crossLine', [at(2_000, 250)]);

            const moves = lastRecording.calls.filter((call) => call.method === 'moveTo');
            expect(moves).toHaveLength(2);
        });
    });

    describe('the info line (DRW-10)', () => {
        it('reports the price move, the bar count and the percentage', () => {
            const readout = infoLineReadout(at(1_000, 100), at(3_000, 125), projection, 'en');

            expect(readout).toContain('25');
            expect(readout).toContain('%');
            // Two bars apart on this projection.
            expect(readout).toContain('2');
        });

        it('says nothing about a percentage it cannot compute', () => {
            // A move from zero has no percentage, and reporting one would be a
            // number made up on the spot.
            expect(infoLineReadout(at(1_000, 0), at(3_000, 125), projection, 'en')).not.toContain(
                '%',
            );
        });

        it('draws the line and its readout', () => {
            draw('infoLine', [at(1_000, 100), at(3_000, 125)]);
            expect(drew('stroke')).toBe(true);
            expect(textsDrawn().length).toBeGreaterThan(0);
        });
    });

    describe('the position tools (DRW-28)', () => {
        it('reports the risk, the reward and the ratio', () => {
            const readout = positionReadout(at(0, 100), at(0, 90), at(0, 130));

            expect(readout.risk).toBeCloseTo(10, 9);
            expect(readout.reward).toBeCloseTo(30, 9);
            expect(readout.ratio).toBeCloseTo(3, 9);
        });

        it('measures a short the other way round', () => {
            // Entry 100, stop 110, target 70: the risk is above and the reward
            // below, and reporting them as negatives would be a tool that only
            // works for one direction.
            const readout = positionReadout(at(0, 100), at(0, 110), at(0, 70));

            expect(readout.risk).toBeCloseTo(10, 9);
            expect(readout.reward).toBeCloseTo(30, 9);
            expect(readout.ratio).toBeCloseTo(3, 9);
        });

        it('has no ratio when there is no risk', () => {
            // A stop at the entry is not a trade with infinite reward; it is a
            // drawing that is not finished.
            expect(positionReadout(at(0, 100), at(0, 100), at(0, 130)).ratio).toBeNull();
        });

        it('fills the risk and the reward in different colours', () => {
            draw('longPosition', [at(1_000, 100), at(1_000, 90), at(1_000, 130)]);
            expect(
                lastRecording.calls.filter((call) => call.method === 'fillRect').length,
            ).toBeGreaterThanOrEqual(2);
        });
    });

    describe('the range tools (DRW-29)', () => {
        it('a price range says how far, and how far in per cent', () => {
            draw('priceRange', [at(1_000, 100), at(3_000, 125)]);
            expect(textsDrawn().join(' ')).toContain('%');
        });

        it('a date range says how many bars', () => {
            draw('dateRange', [at(1_000, 100), at(3_000, 125)]);
            expect(textsDrawn().length).toBeGreaterThan(0);
        });

        it('a date-and-price range says both', () => {
            draw('dateAndPriceRange', [at(1_000, 100), at(3_000, 125)]);
            expect(textsDrawn().join(' ')).toContain('%');
        });
    });

    describe('the annotations (DRW-40)', () => {
        it('draws a flag at its anchor', () => {
            draw('flag', [at(2_000, 250)]);
            expect(drew('fill')).toBe(true);
        });

        it("draws a note's text", () => {
            const drawing = store.add({
                kind: 'note',
                anchors: [at(2_000, 250)],
                text: 'Watch this',
            });
            const recording = createRecordingContext();
            drawDrawings(recording.ctx, {
                drawings: [drawing],
                selectedId: null,
                projection,
                rect: RECT,
                locale: 'en',
            });

            expect(
                recording.calls
                    .filter((call) => call.method === 'fillText')
                    .map((call) => String(call.args[0])),
            ).toContain('Watch this');
        });

        it('a price note says the price it is pinned to', () => {
            draw('priceNote', [at(2_000, 250)]);
            expect(textsDrawn().join(' ')).toContain('250');
        });
    });

    describe('hit testing the new kinds', () => {
        it('finds a path by any of its segments', () => {
            const drawing = store.add({
                kind: 'path',
                anchors: [at(1_000, 200), at(2_000, 200), at(3_000, 300)],
            });

            // On the second segment, which a tool that only tested the first and
            // last anchors would miss entirely.
            const hit = hitTest({ x: 250, y: 150 }, [drawing], projection, RECT);
            expect(hit?.drawingId).toBe(drawing.id);
        });

        it('finds a cross line on either arm', () => {
            const drawing = store.add({ kind: 'crossLine', anchors: [at(2_000, 250)] });

            expect(hitTest({ x: 200, y: 300 }, [drawing], projection, RECT)?.drawingId).toBe(
                drawing.id,
            );
            expect(hitTest({ x: 500, y: 150 }, [drawing], projection, RECT)?.drawingId).toBe(
                drawing.id,
            );
        });

        it('finds a freehand stroke by any of its segments, the same as a path', () => {
            const drawing = store.add({
                kind: 'freehand',
                anchors: [at(1_000, 200), at(2_000, 200), at(3_000, 300)],
            });

            const hit = hitTest({ x: 250, y: 150 }, [drawing], projection, RECT);
            expect(hit?.drawingId).toBe(drawing.id);
        });

        it('finds a trend angle on its line', () => {
            const drawing = store.add({
                kind: 'trendAngle',
                anchors: [at(1_000, 100), at(3_000, 100)],
            });
            expect(hitTest({ x: 200, y: 300 }, [drawing], projection, RECT)?.drawingId).toBe(
                drawing.id,
            );
        });

        it('finds a stamp within a radius of its anchor, not only exactly on it', () => {
            const drawing = store.add({ kind: 'stamp', anchors: [at(2_000, 250)], text: '🚩' });
            expect(hitTest({ x: 205, y: 155 }, [drawing], projection, RECT)?.drawingId).toBe(
                drawing.id,
            );
            expect(hitTest({ x: 400, y: 155 }, [drawing], projection, RECT)).toBeNull();
        });
    });

    // The angle is read from pixels, since a chart's two axes share no unit.
    describe('the trend angle (DRW-11)', () => {
        it('draws the line and labels it with a degree reading', () => {
            draw('trendAngle', [at(1_000, 100), at(3_000, 100)]);
            expect(drew('stroke')).toBe(true);
            expect(textsDrawn().some((text) => text.endsWith('°'))).toBe(true);
            draw('trendAngle', [at(1_000, 300), at(3_000, 100)]);
            expect(textsDrawn()).toContain('−45°');
        });

        it('reads a rising line as a positive angle', () => {
            // This projection is y = 400 - price, so a higher price is a smaller
            // y: a line from (100,100) to (300,250) rises on screen.
            expect(angleDegrees({ x: 10, y: 300 }, { x: 30, y: 150 })).toBeGreaterThan(0);
        });

        it('reads a falling line as a negative angle', () => {
            expect(angleDegrees({ x: 10, y: 150 }, { x: 30, y: 300 })).toBeLessThan(0);
        });

        it('reads a flat line as zero', () => {
            expect(angleDegrees({ x: 10, y: 100 }, { x: 30, y: 100 })).toBe(0);
        });
    });

    // A single glyph pinned to a bar; an icon and an emoji are both just a
    // character for the renderer to draw.
    describe('stamps (DRW-41)', () => {
        it('draws the glyph the analyst chose', () => {
            draw('stamp', [at(2_000, 250)], '🚀');
            expect(textsDrawn()).toContain('🚀');
        });

        it('falls back to a star when nothing was chosen', () => {
            draw('stamp', [at(2_000, 250)]);
            expect(textsDrawn()).toContain('★');
        });
    });
});
