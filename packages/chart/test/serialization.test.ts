import { describe, expect, it } from 'vitest';
import {
    CHART_SCHEMA_VERSION,
    SchemaError,
    deserializeChartState,
    readDrawings,
    serializeChartState,
    type ChartState,
} from '../src/serialization/schema.js';
import type { Drawing } from '../src/drawings/types.js';
import { anchorCountFor, DRAWING_KINDS } from '../src/drawings/store.js';
import { FIRST_BAR_TIME } from './helpers/fixtures.js';

const DRAWING: Drawing = {
    id: 'd1',
    kind: 'trendline',
    anchors: [
        { time: 1_700_000_000_000, price: 1_200 },
        { time: 1_700_086_400_000, price: 1_250 },
    ],
    style: {
        color: '#60A5FA',
        lineWidth: 1.5,
        lineStyle: 'solid',
        opacity: 1,
        fill: true,
        fontSize: 12,
    },
    locked: false,
    visible: true,
};

const STATE: ChartState = {
    version: CHART_SCHEMA_VERSION,
    seriesType: 'candlestick',
    viewport: { anchorTime: FIRST_BAR_TIME, anchorOffset: 0.5, span: 100 },
    priceScaleMode: 'logarithmic',
    lastPriceLine: false,
    priceScaleInverted: null,
    priceScaleLocked: null,
    priceAxisPlacement: null,
    gridVisible: { vertical: true, horizontal: false },
    display: { rightMargin: 8, previousCloseLine: false, sessionBreaks: true },
    // Version 2 writes the viewport instead. This field is read-only history:
    // what a payload from the previous build still carries.
    visibleRange: null,
    drawings: [DRAWING],
};

describe('display switches (K-49)', () => {
    it('reads what a payload says and leaves out what it does not', () => {
        const payload = JSON.stringify({
            version: CHART_SCHEMA_VERSION,
            display: { rightMargin: 12, countdown: false, watermark: 'yes', rightMarginX: 3 },
        });
        expect(deserializeChartState(payload).display).toEqual({
            rightMargin: 12,
            countdown: false,
        });
    });

    it('is no opinion at all in a payload written before it', () => {
        const payload = JSON.stringify({ version: CHART_SCHEMA_VERSION, drawings: [] });
        expect(deserializeChartState(payload).display).toBeNull();
    });
});

describe('serializeChartState', () => {
    it('writes the current schema version', () => {
        expect(JSON.parse(serializeChartState(STATE)).version).toBe(CHART_SCHEMA_VERSION);
    });

    it('round-trips drawings, series type and the viewport', () => {
        expect(deserializeChartState(serializeChartState(STATE))).toEqual(STATE);
    });

    it('round-trips anchors exactly, so a drawing returns to the same bars', () => {
        const restored = deserializeChartState(serializeChartState(STATE));
        expect(restored.drawings[0]!.anchors).toEqual(DRAWING.anchors);
    });

    it('produces valid JSON', () => {
        expect(() => JSON.parse(serializeChartState(STATE))).not.toThrow();
    });

    // WP-11: a drawing kept to its symbol must still be kept to it after a
    // symbol switch rebuilds the chart from saved state, or after a reload.
    it('round-trips where a drawing applies, its group, and its line options', () => {
        const scoped: Drawing = {
            ...DRAWING,
            style: {
                ...DRAWING.style,
                extendLeft: false,
                extendRight: true,
                showPriceLabels: true,
                showStats: true,
                textAlign: 'end',
                allAngles: true,
            },
            text: 'Breakout',
            symbols: ['VN30'],
            timeframes: ['1D'],
            groupId: 'g1',
        };
        const restored = deserializeChartState(
            serializeChartState({ ...STATE, drawings: [scoped] }),
        );
        expect(restored.drawings[0]).toEqual(scoped);
    });

    it('readDrawings keeps the good ones', () => {
        const read = readDrawings([DRAWING, { ...DRAWING, id: 'd2' }, { kind: 'nope' }]);
        expect(read.drawings).toHaveLength(2);
        expect(read.dropped).toBe(1);
        expect(read.notArray).toBe(false);
        expect(readDrawings({})).toEqual({ drawings: [], dropped: 0, notArray: true });
    });

    it('keeps every kind the engine draws, not only the first few', () => {
        const shapes: Drawing[] = DRAWING_KINDS.map((kind, i) => ({
            ...DRAWING,
            id: `d${i + 1}`,
            kind,
            anchors: Array.from({ length: anchorCountFor(kind) }, (_, n) => ({
                time: 1_700_000_000_000 + n * 86_400_000,
                price: 1_200 + n,
            })),
        }));
        const restored = deserializeChartState(serializeChartState({ ...STATE, drawings: shapes }));
        expect(restored.drawings).toEqual(shapes);
        expect(DRAWING_KINDS.length).toBeGreaterThan(50);
    });

    it('keeps a path of more than its minimum points', () => {
        const path: Drawing = {
            ...DRAWING,
            kind: 'path',
            anchors: [...DRAWING.anchors, { time: 1_700_172_800_000, price: 1_230 }],
        };
        const restored = deserializeChartState(serializeChartState({ ...STATE, drawings: [path] }));
        expect(restored.drawings[0]!.anchors).toHaveLength(3);
    });
});

describe('deserializeChartState', () => {
    describe('tolerance', () => {
        it('fills a default series type when the payload omits it', () => {
            const payload = JSON.stringify({ version: CHART_SCHEMA_VERSION, drawings: [DRAWING] });
            expect(deserializeChartState(payload).seriesType).toBe('candlestick');
        });

        it('accepts a null viewport, meaning the chart chooses its own', () => {
            const payload = JSON.stringify({ version: CHART_SCHEMA_VERSION, drawings: [] });
            expect(deserializeChartState(payload).viewport).toBeNull();
        });

        it('drops a viewport whose span is not a positive number of bars', () => {
            const payload = JSON.stringify({
                version: CHART_SCHEMA_VERSION,
                viewport: { anchorTime: FIRST_BAR_TIME, anchorOffset: 0, span: 0 },
                drawings: [],
            });
            // A zero span would divide by nothing downstream. Falling back to the
            // chart's own framing beats restoring a window with no width.
            expect(deserializeChartState(payload).viewport).toBeNull();
        });

        it('still reads the raw range a version 1 payload carries', () => {
            const payload = JSON.stringify({
                version: 1,
                seriesType: 'candlestick',
                visibleRange: { from: 10, to: 110 },
                drawings: [],
            });
            expect(deserializeChartState(payload).visibleRange).toEqual({ from: 10, to: 110 });
            expect(deserializeChartState(payload).viewport).toBeNull();
        });

        it('accepts an empty drawing list', () => {
            const payload = JSON.stringify({ version: CHART_SCHEMA_VERSION });
            expect(deserializeChartState(payload).drawings).toEqual([]);
        });

        it('ignores unknown fields rather than throwing', () => {
            const payload = JSON.stringify({ ...STATE, somethingFromTheFuture: 42 });
            expect(() => deserializeChartState(payload)).not.toThrow();
        });

        it('fills defaults for a drawing missing its lock and visibility', () => {
            const payload = JSON.stringify({
                version: CHART_SCHEMA_VERSION,
                drawings: [{ id: 'd1', kind: 'horizontal', anchors: [{ time: 1, price: 2 }] }],
            });
            const drawing = deserializeChartState(payload).drawings[0]!;
            expect(drawing.visible).toBe(true);
            expect(drawing.locked).toBe(false);
            expect(drawing.style.color).toBeTypeOf('string');
        });
    });

    describe('rejection', () => {
        it('reports a readable error for malformed JSON', () => {
            expect(() => deserializeChartState('{not json')).toThrow(SchemaError);
            expect(() => deserializeChartState('{not json')).toThrow(/could not be read/i);
        });

        it('reports a readable error for a version from the future', () => {
            const payload = JSON.stringify({ ...STATE, version: CHART_SCHEMA_VERSION + 1 });
            expect(() => deserializeChartState(payload)).toThrow(/newer/i);
        });

        it('reports a readable error for a missing version', () => {
            expect(() => deserializeChartState(JSON.stringify({ drawings: [] }))).toThrow(
                /version/i,
            );
        });

        it('reports a readable error for a payload that is not an object', () => {
            expect(() => deserializeChartState('[]')).toThrow(SchemaError);
            expect(() => deserializeChartState('42')).toThrow(SchemaError);
        });

        it('names the version it could not handle', () => {
            const payload = JSON.stringify({ ...STATE, version: 99 });
            expect(() => deserializeChartState(payload)).toThrow(/99/);
        });

        it('drops a drawing whose kind it does not recognise, keeping the rest', () => {
            const payload = JSON.stringify({
                version: CHART_SCHEMA_VERSION,
                drawings: [{ id: 'x', kind: 'wormhole', anchors: [] }, DRAWING],
            });
            const restored = deserializeChartState(payload);
            expect(restored.drawings).toHaveLength(1);
            expect(restored.drawings[0]!.id).toBe('d1');
        });

        it('drops a drawing with the wrong anchor count rather than failing the load', () => {
            const payload = JSON.stringify({
                version: CHART_SCHEMA_VERSION,
                drawings: [
                    { id: 'x', kind: 'trendline', anchors: [{ time: 1, price: 2 }] },
                    DRAWING,
                ],
            });
            // One bad drawing must not cost the user their whole workspace.
            expect(deserializeChartState(payload).drawings).toHaveLength(1);
        });

        it('drops a drawing with a non-finite anchor', () => {
            const payload = JSON.stringify({
                version: CHART_SCHEMA_VERSION,
                drawings: [{ id: 'x', kind: 'horizontal', anchors: [{ time: 1, price: null }] }],
            });
            expect(deserializeChartState(payload).drawings).toEqual([]);
        });
    });
});
