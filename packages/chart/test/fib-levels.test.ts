import { beforeEach, describe, expect, it } from 'vitest';
import { DrawingStore } from '../src/drawings/store.js';
import { drawDrawings } from '../src/drawings/render.js';
import { levelsFor } from '../src/drawings/levels.js';
import { FIB_LEVELS, type FibLevel } from '../src/drawings/types.js';
import {
    deserializeChartState,
    serializeChartState,
    CHART_SCHEMA_VERSION,
} from '../src/serialization/schema.js';
import type { DrawingProjection } from '../src/drawings/projection.js';
import type { Rect } from '../src/types.js';
import { createRecordingContext, type RecordingContext } from './helpers/recording-context.js';

const RECT: Rect = { x: 0, y: 0, width: 800, height: 400 };

/** time -> x and price -> y one to one, so assertions read as coordinates. */
const projection: DrawingProjection = {
    timeToX: (time) => RECT.x + time,
    priceToY: (price) => RECT.y + price,
    xToTime: (x) => x - RECT.x,
    yToPrice: (y) => y - RECT.y,
    timeToIndex: (time: number) => time / 1_000,
};

const FIB_ANCHORS = [
    { time: 100, price: 100 },
    { time: 400, price: 200 },
];

/** A fib retracement whose level set the analyst can override. */
describe('fib levels', () => {
    let store: DrawingStore;
    let recording: RecordingContext;
    let id: string;

    function draw(): void {
        recording.reset();
        drawDrawings(recording.ctx, {
            drawings: store.all(),
            selectedId: null,
            projection,
            rect: RECT,
            locale: 'en',
        });
    }

    /** How many level lines were stroked. */
    function levelLines(): number {
        return recording.calls.filter((call) => call.method === 'moveTo').length;
    }

    function labels(): readonly string[] {
        return recording.calls
            .filter((call) => call.method === 'fillText')
            .map((call) => String(call.args[0]));
    }

    beforeEach(() => {
        store = new DrawingStore();
        recording = createRecordingContext();
        store.add({ kind: 'fib', anchors: FIB_ANCHORS });
        id = store.all().at(-1)!.id;
    });

    describe('the default set', () => {
        it('is what a fib draws when nothing has been changed', () => {
            expect(levelsFor(store.get(id)!).map((level) => level.ratio)).toEqual([...FIB_LEVELS]);
        });

        it('is inherited rather than copied in', () => {
            // The same reasoning as an indicator override: a fib that was never
            // edited has no levels of its own, so changing the default set reaches
            // every one of them.
            expect(store.get(id)!.levels).toBeUndefined();
        });
    });

    describe('editing', () => {
        it('takes a level set the analyst chose', () => {
            store.setLevels(id, [
                { ratio: 0, visible: true },
                { ratio: 0.705, visible: true },
                { ratio: 1, visible: true },
            ]);

            expect(levelsFor(store.get(id)!).map((level) => level.ratio)).toEqual([0, 0.705, 1]);
        });

        it('keeps them in order however they were handed over', () => {
            // Levels are read off the chart top to bottom. A list in entry order
            // would label the lines in a sequence nobody can follow.
            store.setLevels(id, [
                { ratio: 1, visible: true },
                { ratio: 0, visible: true },
                { ratio: 0.5, visible: true },
            ]);

            expect(levelsFor(store.get(id)!).map((level) => level.ratio)).toEqual([0, 0.5, 1]);
        });

        it('drops a duplicate ratio rather than drawing one line twice', () => {
            store.setLevels(id, [
                { ratio: 0.5, visible: true },
                { ratio: 0.5, visible: true, color: '#FF0000' },
            ]);

            expect(levelsFor(store.get(id)!)).toHaveLength(1);
        });

        it('refuses a ratio that is not a finite number', () => {
            store.setLevels(id, [
                { ratio: 0, visible: true },
                { ratio: Number.NaN, visible: true },
                { ratio: 1, visible: true },
            ]);

            expect(levelsFor(store.get(id)!).map((level) => level.ratio)).toEqual([0, 1]);
        });

        it('goes back to inheriting when the set is cleared', () => {
            store.setLevels(id, [{ ratio: 0.5, visible: true }]);
            store.setLevels(id, null);

            expect(store.get(id)!.levels).toBeUndefined();
            expect(levelsFor(store.get(id)!)).toHaveLength(FIB_LEVELS.length);
        });

        it('leaves a drawing that has no levels alone', () => {
            store.add({
                kind: 'trendline',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 200, price: 150 },
                ],
            });
            const line = store.all().at(-1)!.id;

            store.setLevels(line, [{ ratio: 0.5, visible: true }]);

            // A trendline has no levels. Storing some would be state nothing reads,
            // and the properties panel would offer an editor for a shape without one.
            expect(store.get(line)!.levels).toBeUndefined();
        });
    });

    describe('drawing', () => {
        it('draws one line per visible level', () => {
            store.setLevels(id, [
                { ratio: 0, visible: true },
                { ratio: 0.5, visible: true },
                { ratio: 1, visible: true },
            ]);
            draw();

            expect(levelLines()).toBe(3);
        });

        it('draws nothing for a level that was switched off', () => {
            store.setLevels(id, [
                { ratio: 0, visible: true },
                { ratio: 0.5, visible: false },
                { ratio: 1, visible: true },
            ]);
            draw();

            // Hidden rather than deleted: switching 0.236 off for a week and back on
            // should not mean typing it in again.
            expect(levelLines()).toBe(2);
        });

        it("uses a level's own colour where it has one", () => {
            store.setLevels(id, [
                { ratio: 0, visible: true },
                { ratio: 0.618, visible: true, color: '#FF00FF' },
            ]);
            draw();

            expect(recording.assignmentsTo('strokeStyle')).toContain('#FF00FF');
        });

        it('writes the label the analyst gave it', () => {
            store.setLevels(id, [{ ratio: 0.618, visible: true, label: 'The one that matters' }]);
            draw();

            expect(labels().some((text) => text.includes('The one that matters'))).toBe(true);
        });

        it('falls back to the ratio and the price when there is no label', () => {
            store.setLevels(id, [{ ratio: 0.618, visible: true }]);
            draw();

            // The generated label is the ratio as a percentage plus the price it falls at.
            expect(labels().some((text) => text.includes('61.8%'))).toBe(true);
        });
    });

    describe('persistence', () => {
        const levels: readonly FibLevel[] = [
            { ratio: 0, visible: true },
            { ratio: 0.705, visible: false, color: '#FF00FF', label: 'Mine' },
        ];

        it('round-trips an edited set', () => {
            store.setLevels(id, levels);

            const payload = serializeChartState({
                version: CHART_SCHEMA_VERSION,
                seriesType: 'candlestick',
                viewport: null,
                priceScaleMode: null,
                lastPriceLine: null,
                priceScaleInverted: null,
                priceScaleLocked: null,
                priceAxisPlacement: null,
                gridVisible: null,
                visibleRange: null,
                drawings: store.all(),
            });

            expect(deserializeChartState(payload).drawings[0]!.levels).toEqual(levels);
        });

        it('reads a fib saved before levels were editable', () => {
            const payload = serializeChartState({
                version: CHART_SCHEMA_VERSION,
                seriesType: 'candlestick',
                viewport: null,
                priceScaleMode: null,
                lastPriceLine: null,
                priceScaleInverted: null,
                priceScaleLocked: null,
                priceAxisPlacement: null,
                gridVisible: null,
                visibleRange: null,
                drawings: store.all(),
            });

            const restored = deserializeChartState(payload).drawings[0]!;
            expect(restored.levels).toBeUndefined();
            expect(levelsFor(restored)).toHaveLength(FIB_LEVELS.length);
        });

        it('drops a level the payload wrote badly and keeps the rest', () => {
            // This comes back from a browser any extension could have written to.
            const payload = JSON.stringify({
                version: CHART_SCHEMA_VERSION,
                seriesType: 'candlestick',
                drawings: [
                    {
                        ...store.get(id)!,
                        levels: [
                            { ratio: 0.5, visible: true },
                            { ratio: 'nonsense' },
                            { visible: true },
                        ],
                    },
                ],
            });

            expect(deserializeChartState(payload).drawings[0]!.levels).toEqual([
                { ratio: 0.5, visible: true },
            ]);
        });
    });
});
