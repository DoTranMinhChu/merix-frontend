// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RenderScheduler } from '../src/renderer/render-scheduler.js';
import { LayerStack, type LayerId } from '../src/renderer/layer-stack.js';
import { createFakeRaf, createRecordingContext } from './helpers/recording-context.js';

describe('RenderScheduler', () => {
    it('coalesces several requests in one frame into a single draw', () => {
        const raf = createFakeRaf();
        const scheduler = new RenderScheduler(raf.request, raf.cancel);
        let draws = 0;

        scheduler.request(() => (draws += 1));
        scheduler.request(() => (draws += 1));
        scheduler.request(() => (draws += 1));
        raf.tick();

        expect(draws).toBe(1);
    });

    it('runs the most recently requested draw, not the first', () => {
        const raf = createFakeRaf();
        const scheduler = new RenderScheduler(raf.request, raf.cancel);
        const order: string[] = [];

        scheduler.request(() => order.push('stale'));
        scheduler.request(() => order.push('fresh'));
        raf.tick();

        expect(order).toEqual(['fresh']);
    });

    it('does not draw until a frame fires', () => {
        const raf = createFakeRaf();
        const scheduler = new RenderScheduler(raf.request, raf.cancel);
        const draw = vi.fn();

        scheduler.request(draw);
        expect(draw).not.toHaveBeenCalled();

        raf.tick();
        expect(draw).toHaveBeenCalledTimes(1);
    });

    it('schedules a new frame after the previous one has run', () => {
        const raf = createFakeRaf();
        const scheduler = new RenderScheduler(raf.request, raf.cancel);
        const draw = vi.fn();

        scheduler.request(draw);
        raf.tick();
        scheduler.request(draw);
        raf.tick();

        expect(draw).toHaveBeenCalledTimes(2);
    });

    it('flush draws immediately and cancels the pending frame', () => {
        const raf = createFakeRaf();
        const scheduler = new RenderScheduler(raf.request, raf.cancel);
        const draw = vi.fn();

        scheduler.request(draw);
        scheduler.flush();
        expect(draw).toHaveBeenCalledTimes(1);

        raf.tick();
        expect(draw).toHaveBeenCalledTimes(1);
    });

    it('flush with nothing pending does nothing', () => {
        const raf = createFakeRaf();
        const scheduler = new RenderScheduler(raf.request, raf.cancel);
        expect(() => scheduler.flush()).not.toThrow();
    });

    it('destroy cancels a pending frame', () => {
        const raf = createFakeRaf();
        const scheduler = new RenderScheduler(raf.request, raf.cancel);
        const draw = vi.fn();

        scheduler.request(draw);
        scheduler.destroy();
        raf.tick();

        expect(draw).not.toHaveBeenCalled();
        expect(raf.pending()).toBe(0);
    });

    it('ignores requests after destroy', () => {
        const raf = createFakeRaf();
        const scheduler = new RenderScheduler(raf.request, raf.cancel);
        const draw = vi.fn();

        scheduler.destroy();
        scheduler.request(draw);
        raf.tick();

        expect(draw).not.toHaveBeenCalled();
    });
});

describe('LayerStack', () => {
    let container: HTMLElement;
    let stack: LayerStack;

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        stack = new LayerStack(container, () => createRecordingContext().ctx);
    });

    describe('layers', () => {
        it('creates one canvas per layer, in paint order', () => {
            const canvases = [...container.querySelectorAll('canvas')];
            expect(canvases).toHaveLength(4);
            expect(canvases.map((c) => c.dataset['layer'])).toEqual([
                'grid',
                'series',
                'drawings',
                'overlay',
            ]);
        });

        it('stacks the canvases on top of each other', () => {
            for (const canvas of container.querySelectorAll('canvas')) {
                expect(canvas.style.position).toBe('absolute');
            }
        });

        it('lets pointer events through to the container', () => {
            for (const canvas of container.querySelectorAll('canvas')) {
                expect(canvas.style.pointerEvents).toBe('none');
            }
        });

        it('exposes a context per layer', () => {
            const ids: LayerId[] = ['grid', 'series', 'drawings', 'overlay'];
            for (const id of ids) expect(stack.context(id)).toBeDefined();
        });

        it('returns the same context object for repeated lookups', () => {
            expect(stack.context('series')).toBe(stack.context('series'));
        });
    });

    describe('dirty tracking', () => {
        it('starts with every layer dirty, because nothing has been drawn yet', () => {
            expect(stack.dirtyLayers()).toEqual(new Set(['grid', 'series', 'drawings', 'overlay']));
        });

        it('marking the overlay dirty leaves the series layer clean', () => {
            stack.clearDirty();
            stack.markDirty('overlay');
            expect(stack.dirtyLayers()).toEqual(new Set(['overlay']));
        });

        it('clearDirty empties the set', () => {
            stack.clearDirty();
            expect(stack.dirtyLayers()).toEqual(new Set());
        });

        it('marking the same layer twice records it once', () => {
            stack.clearDirty();
            stack.markDirty('series');
            stack.markDirty('series');
            expect(stack.dirtyLayers().size).toBe(1);
        });

        it('resize dirties every layer', () => {
            stack.clearDirty();
            stack.resize(800, 600, 1);
            expect(stack.dirtyLayers()).toEqual(new Set(['grid', 'series', 'drawings', 'overlay']));
        });
    });

    describe('resize', () => {
        it('sets each backing store to the CSS size times dpr', () => {
            stack.resize(800, 600, 2);
            for (const canvas of container.querySelectorAll('canvas')) {
                expect(canvas.width).toBe(1600);
                expect(canvas.height).toBe(1200);
            }
        });

        it('keeps the CSS size in CSS pixels', () => {
            stack.resize(800, 600, 2);
            for (const canvas of container.querySelectorAll('canvas')) {
                expect(canvas.style.width).toBe('800px');
                expect(canvas.style.height).toBe('600px');
            }
        });

        it('applies the dpr transform exactly once per layer', () => {
            const recordings = ['grid', 'series', 'drawings', 'overlay'].map(() =>
                createRecordingContext(),
            );
            let index = 0;
            const own = new LayerStack(
                document.createElement('div'),
                () => recordings[index++]!.ctx,
            );

            own.resize(800, 600, 2);

            for (const recording of recordings) {
                const transforms = recording.callsTo('setTransform');
                expect(transforms).toHaveLength(1);
                expect(transforms[0]!.args).toEqual([2, 0, 0, 2, 0, 0]);
            }
        });

        it('tolerates a zero size without throwing', () => {
            expect(() => stack.resize(0, 0, 1)).not.toThrow();
        });
    });

    describe('destroy', () => {
        it('removes every canvas from the container', () => {
            stack.destroy();
            expect(container.querySelectorAll('canvas')).toHaveLength(0);
        });

        it('is safe to call twice', () => {
            stack.destroy();
            expect(() => stack.destroy()).not.toThrow();
        });
    });
});

describe('recording context helper', () => {
    it('captures method calls and style assignments in order', () => {
        const recording = createRecordingContext();
        const ctx = recording.ctx;

        ctx.fillStyle = '#16A34A';
        ctx.fillRect(1, 2, 3, 4);
        ctx.strokeStyle = '#DC2626';
        ctx.stroke();

        expect(recording.calls.map((c) => c.method)).toEqual([
            'set:fillStyle',
            'fillRect',
            'set:strokeStyle',
            'stroke',
        ]);
        expect(recording.callsTo('fillRect')[0]!.args).toEqual([1, 2, 3, 4]);
        expect(recording.assignmentsTo('fillStyle')).toEqual(['#16A34A']);
    });

    it('reads back a property that was assigned', () => {
        const { ctx } = createRecordingContext();
        ctx.lineWidth = 3;
        expect(ctx.lineWidth).toBe(3);
    });

    it('returns deterministic text metrics', () => {
        const { ctx } = createRecordingContext();
        expect(ctx.measureText('abcd').width).toBe(28);
    });

    it('reset clears the recorded calls', () => {
        const recording = createRecordingContext();
        recording.ctx.stroke();
        recording.reset();
        expect(recording.calls).toHaveLength(0);
    });
});
