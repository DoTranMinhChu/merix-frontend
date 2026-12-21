import { describe, expect, it } from 'vitest';
import { drawMarkers, type MarkerPoint } from '../src/renderer/markers.js';
import { createRecordingContext } from './helpers/recording-context.js';

const RECT = { x: 0, y: 0, width: 800, height: 400 };

function marker(overrides: Partial<MarkerPoint> = {}): MarkerPoint {
    return {
        x: 400,
        y: 200,
        shape: 'triangleUp',
        location: 'belowBar',
        size: 'normal',
        color: '#22C55E',
        text: '',
        ...overrides,
    };
}

/** Draws signal markers at specific bars. */
describe('markers', () => {
    function drawn(points: readonly MarkerPoint[]) {
        const recording = createRecordingContext();
        drawMarkers(recording.ctx, RECT, points);
        return recording.calls;
    }

    it('draws nothing when nothing fired', () => {
        expect(drawn([])).toHaveLength(0);
    });

    it('draws one shape per point', () => {
        const calls = drawn([marker({ x: 100 }), marker({ x: 200 })]);
        expect(calls.filter((call) => call.method === 'fill').length).toBe(2);
    });

    it('leaves out a marker that is off-screen', () => {
        expect(drawn([marker({ x: -50 })]).filter((call) => call.method === 'fill')).toHaveLength(
            0,
        );
    });

    it('puts a below-bar marker under its price and an above-bar one over it', () => {
        const below = drawn([marker({ location: 'belowBar', y: 200 })]);
        const above = drawn([marker({ location: 'aboveBar', y: 200 })]);

        const firstY = (calls: typeof below) =>
            Number(calls.find((call) => call.method === 'moveTo')?.args[1] ?? 0);

        expect(firstY(below)).toBeGreaterThan(firstY(above));
    });

    it('draws a label when the marker has one', () => {
        const calls = drawn([marker({ text: 'Buy' })]);
        expect(
            calls.filter((call) => call.method === 'fillText').map((call) => call.args[0]),
        ).toContain('Buy');
    });

    it('draws a bigger shape for a bigger size', () => {
        const area = (size: MarkerPoint['size']) => {
            const calls = drawn([marker({ size })]);
            const xs = calls
                .filter((call) => call.method === 'lineTo' || call.method === 'moveTo')
                .map((call) => Number(call.args[0]));
            return Math.max(...xs) - Math.min(...xs);
        };

        expect(area('large')).toBeGreaterThan(area('tiny'));
    });

    it('draws every shape the contract names', () => {
        for (const shape of [
            'arrowUp',
            'arrowDown',
            'triangleUp',
            'triangleDown',
            'circle',
            'square',
            'diamond',
            'flag',
            'cross',
            'xCross',
            'labelUp',
            'labelDown',
        ] as const) {
            const calls = drawn([marker({ shape })]);
            expect(
                calls.some((call) => call.method === 'fill' || call.method === 'stroke'),
                shape,
            ).toBe(true);
        }
    });
});
