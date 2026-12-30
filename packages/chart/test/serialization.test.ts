import { describe, expect, it } from 'vitest';
import { readDrawings } from '../src/serialization/schema.js';
import type { Drawing } from '../src/drawings/types.js';
import { anchorCountFor, DRAWING_KINDS } from '../src/drawings/store.js';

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

/** What comes back from storage after `value` was written to it. */
const reread = (...value: unknown[]) => readDrawings(JSON.parse(JSON.stringify(value)));

describe('readDrawings', () => {
    // WP-11: a drawing kept to its symbol must still be kept to it after a reload.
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
        expect(reread(scoped).drawings).toEqual([scoped]);
    });

    it('keeps the good ones and counts the rest', () => {
        const read = reread(DRAWING, { ...DRAWING, id: 'd2' }, { kind: 'nope' });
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
        expect(reread(...shapes).drawings).toEqual(shapes);
        expect(DRAWING_KINDS.length).toBeGreaterThan(50);
    });

    it('keeps a path of more than its minimum points', () => {
        const path: Drawing = {
            ...DRAWING,
            kind: 'path',
            anchors: [...DRAWING.anchors, { time: 1_700_172_800_000, price: 1_230 }],
        };
        expect(reread(path).drawings[0]!.anchors).toHaveLength(3);
    });

    it('fills defaults for a drawing missing its lock and visibility', () => {
        const drawing = reread({ id: 'd1', kind: 'horizontal', anchors: [{ time: 1, price: 2 }] })
            .drawings[0]!;
        expect(drawing.visible).toBe(true);
        expect(drawing.locked).toBe(false);
        expect(drawing.style.color).toBeTypeOf('string');
    });

    it.each([
        ['an unknown kind', { id: 'x', kind: 'wormhole', anchors: [] }],
        ['a wrong anchor count', { id: 'x', kind: 'trendline', anchors: [{ time: 1, price: 2 }] }],
        [
            'a non-finite anchor',
            { id: 'x', kind: 'horizontal', anchors: [{ time: 1, price: null }] },
        ],
    ])('drops a drawing with %s, keeping the rest', (_, bad) => {
        expect(reread(bad, DRAWING).drawings).toEqual([DRAWING]);
    });
});
