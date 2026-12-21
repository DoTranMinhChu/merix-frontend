import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_GRID_STYLE, drawGrid } from '../src/renderer/grid.js';
import type { PriceTick, TimeTick } from '../src/renderer/axes.js';
import type { Rect } from '../src/types.js';
import { createRecordingContext, type RecordingContext } from './helpers/recording-context.js';

const RECT: Rect = { x: 0, y: 0, width: 936, height: 428 };

const TIME_TICKS: TimeTick[] = [
    { x: 100, label: '5 Jan', time: 1_000, index: 0 },
    { x: 300, label: '12 Jan', time: 2_000, index: 10 },
    { x: 500, label: '19 Jan', time: 3_000, index: 20 },
];

const PRICE_TICKS: PriceTick[] = [
    { y: 60, label: '1,230', value: 1230 },
    { y: 160, label: '1,220', value: 1220 },
];

describe('drawGrid', () => {
    let recording: RecordingContext;

    function draw(timeTicks = TIME_TICKS, priceTicks = PRICE_TICKS, rect = RECT): void {
        drawGrid(recording.ctx, { rect, timeTicks, priceTicks, style: DEFAULT_GRID_STYLE });
    }

    beforeEach(() => {
        recording = createRecordingContext();
    });

    it('draws one line per tick', () => {
        draw();
        expect(recording.callsTo('moveTo')).toHaveLength(TIME_TICKS.length + PRICE_TICKS.length);
    });

    it('spans verticals the full pane height', () => {
        draw();
        const vertical = recording.callsTo('moveTo')[0]!;
        const verticalEnd = recording.callsTo('lineTo')[0]!;
        expect(vertical.args[1]).toBe(RECT.y);
        expect(verticalEnd.args[1]).toBe(RECT.y + RECT.height);
    });

    it('spans horizontals the full pane width', () => {
        draw();
        const horizontal = recording.callsTo('moveTo')[TIME_TICKS.length]!;
        const horizontalEnd = recording.callsTo('lineTo')[TIME_TICKS.length]!;
        expect(horizontal.args[0]).toBe(RECT.x);
        expect(horizontalEnd.args[0]).toBe(RECT.x + RECT.width);
    });

    it('snaps every line to a half pixel so it renders one pixel wide', () => {
        draw();
        for (const call of recording.callsTo('moveTo')) {
            const [x, y] = call.args as number[];
            expect(x! % 1 === 0.5 || y! % 1 === 0.5).toBe(true);
        }
    });

    it('draws nothing for an empty tick list', () => {
        draw([], []);
        expect(recording.callsTo('moveTo')).toHaveLength(0);
    });

    it('draws nothing into a zero-height rect', () => {
        draw(TIME_TICKS, PRICE_TICKS, { ...RECT, height: 0 });
        expect(recording.callsTo('moveTo')).toHaveLength(0);
    });

    it('skips a tick that falls outside the rect', () => {
        draw([...TIME_TICKS, { x: 5_000, label: 'off', time: 4_000, index: 30 }]);
        expect(recording.callsTo('moveTo')).toHaveLength(TIME_TICKS.length + PRICE_TICKS.length);
    });

    it('clips to the pane rect', () => {
        draw();
        expect(recording.calls.map((c) => c.method)).toContain('clip');
    });

    it('restores the context state it changed', () => {
        draw();
        expect(recording.callsTo('save')).toHaveLength(1);
        expect(recording.callsTo('restore')).toHaveLength(1);
    });
});
