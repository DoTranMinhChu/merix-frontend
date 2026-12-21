// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BarSeriesStore } from '../src/data/series-store.js';
import { TimeScale } from '../src/scales/time-scale.js';
import { PriceScale } from '../src/scales/price-scale.js';
import { PaneLayout } from '../src/layout/pane-layout.js';
import { LayerStack } from '../src/renderer/layer-stack.js';
import {
    PointerController,
    type PointerControllerDeps,
    type PointerIntercept,
    type PointerInfo,
} from '../src/interaction/pointer.js';
import { LONG_PRESS_MS, SYNTHETIC_MOUSE_MS } from '../src/interaction/gestures.js';
import { DEFAULT_BAR_SPACING } from '../src/scales/time-scale.js';
import { DEFAULT_CROSSHAIR_STYLE, drawCrosshair } from '../src/renderer/crosshair.js';
import type { Rect } from '../src/types.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
    type RecordingContext,
} from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

const WIDTH = 1000;
const HEIGHT = 600;

describe('PointerController', () => {
    let target: HTMLElement;
    let store: BarSeriesStore;
    let timeScale: TimeScale;
    let priceScale: PriceScale;
    let volumeScale: PriceScale;
    let layout: PaneLayout;
    let layers: LayerStack;
    let deps: PointerControllerDeps;
    let controller: PointerController;

    beforeEach(() => {
        target = document.createElement('div');
        document.body.append(target);

        store = new BarSeriesStore();
        store.setData(makeBars(500));

        layout = new PaneLayout();
        layout.setPanes([
            { id: 'main', heightRatio: 0.75 },
            { id: 'volume', heightRatio: 0.25 },
        ]);
        layout.setSize(WIDTH, HEIGHT, 1);

        const mainRect = layout.paneRect('main');
        timeScale = new TimeScale();
        timeScale.setWidth(mainRect.width);
        timeScale.setVisibleLogicalRange({ from: 100, to: 200 });

        priceScale = new PriceScale();
        priceScale.setHeight(mainRect.height);
        priceScale.autoScaleTo(store.priceRange(100, 201));

        volumeScale = new PriceScale({ topMarginRatio: 0.1, bottomMarginRatio: 0 });
        volumeScale.setHeight(layout.paneRect('volume').height);
        volumeScale.autoScaleTo({ min: 0, max: store.maxVolume(100, 201) ?? 1 });

        layers = new LayerStack(target, () => createRecordingContext().ctx);
        deps = {
            store,
            timeScale,
            priceScale,
            layout,
            layers,
            mainPaneId: 'main',
            panes: () => [
                { id: 'main', priceScale },
                { id: 'volume', priceScale: volumeScale },
            ],
        };
        controller = new PointerController(target, deps);
        layers.clearDirty();
    });

    describe('crosshair', () => {
        it('maps a pointer x to a bar index through the time scale, not a series scan', () => {
            const slice = vi.spyOn(store, 'slice');
            const priceRange = vi.spyOn(store, 'priceRange');

            controller.handlePointerMove({ x: 300, y: 120 });

            expect(slice).not.toHaveBeenCalled();
            expect(priceRange).not.toHaveBeenCalled();
        });

        it('reports the index under the pointer', () => {
            const mainRect = layout.paneRect('main');
            const expected = Math.round(timeScale.xToIndex(300 - mainRect.x));

            controller.handlePointerMove({ x: 300, y: 120 });

            expect(controller.crosshair()?.index).toBe(expected);
        });

        it('reports the time of the bar under the pointer', () => {
            controller.handlePointerMove({ x: 300, y: 120 });
            const position = controller.crosshair()!;
            expect(position.time).toBe(store.at(position.index)?.time);
        });

        it('reports the price under the pointer', () => {
            const mainRect = layout.paneRect('main');
            controller.handlePointerMove({ x: 300, y: 120 });
            expect(controller.crosshair()?.price).toBeCloseTo(
                priceScale.yToPrice(120 - mainRect.y),
                9,
            );
        });

        it('returns a null time beyond the end of the series', () => {
            timeScale.setVisibleLogicalRange({ from: 480, to: 580 });
            controller.handlePointerMove({ x: 900, y: 120 });
            expect(controller.crosshair()?.time).toBeNull();
        });

        it('returns null over an empty store', () => {
            store.setData([]);
            controller.handlePointerMove({ x: 300, y: 120 });
            expect(controller.crosshair()).toBeNull();
        });

        it('notifies subscribers of a move', () => {
            const seen = vi.fn();
            controller.onCrosshairMove(seen);
            controller.handlePointerMove({ x: 300, y: 120 });
            expect(seen).toHaveBeenCalledTimes(1);
        });

        it('stops notifying after the subscription is disposed', () => {
            const seen = vi.fn();
            const dispose = controller.onCrosshairMove(seen);
            dispose();
            controller.handlePointerMove({ x: 300, y: 120 });
            expect(seen).not.toHaveBeenCalled();
        });
    });

    describe('panes', () => {
        // main: y 0..428.25, volume: y 429.25..572 (time axis takes the last 28px)
        const IN_MAIN = 120;
        const IN_VOLUME = 500;

        it('reports which pane the pointer is in', () => {
            controller.handlePointerMove({ x: 300, y: IN_MAIN });
            expect(controller.crosshair()?.paneId).toBe('main');

            controller.handlePointerMove({ x: 300, y: IN_VOLUME });
            expect(controller.crosshair()?.paneId).toBe('volume');
        });

        it('reads the price from the pane under the pointer, not always the main one', () => {
            const volumeRect = layout.paneRect('volume');
            controller.handlePointerMove({ x: 300, y: IN_VOLUME });
            expect(controller.crosshair()?.price).toBeCloseTo(
                volumeScale.yToPrice(IN_VOLUME - volumeRect.y),
                9,
            );
        });

        it('does not extrapolate the main price scale past its own pane', () => {
            const mainRange = priceScale.visibleRange();
            controller.handlePointerMove({ x: 300, y: IN_VOLUME });
            const price = controller.crosshair()!.price;
            // Price must stay within the main pane's own range even over a lower pane.
            expect(price).not.toBeLessThan(mainRange.min - (mainRange.max - mainRange.min));
        });

        it('still reports the index while over a lower pane', () => {
            controller.handlePointerMove({ x: 300, y: IN_VOLUME });
            expect(controller.crosshair()?.index).toBe(
                Math.round(timeScale.xToIndex(300 - layout.paneRect('main').x)),
            );
        });

        it('a price-axis drag beside the volume pane scales that pane', () => {
            const axisX = WIDTH - 32;
            const before = volumeScale.visibleRange();
            controller.handlePointerDown({ x: axisX, y: IN_VOLUME });
            controller.handlePointerMove({ x: axisX, y: IN_VOLUME + 60 });
            expect(volumeScale.visibleRange()).not.toEqual(before);
            expect(priceScale.isAutoScaled()).toBe(true);
        });
    });

    describe('layer invalidation', () => {
        it('marks only the overlay layer dirty on pointer move', () => {
            controller.handlePointerMove({ x: 300, y: 120 });
            expect(layers.dirtyLayers()).toEqual(new Set(['overlay']));
        });

        it('marks the series layer dirty when panning, because bars move', () => {
            controller.handlePointerDown({ x: 300, y: 120 });
            layers.clearDirty();
            controller.handlePointerMove({ x: 340, y: 120 });
            expect(layers.dirtyLayers().has('series')).toBe(true);
        });

        it('marks the overlay dirty when the pointer leaves', () => {
            controller.handlePointerMove({ x: 300, y: 120 });
            layers.clearDirty();
            controller.handlePointerLeave();
            expect(layers.dirtyLayers()).toEqual(new Set(['overlay']));
        });

        it('does not dirty any layer when the pointer has not moved to a new bar', () => {
            controller.handlePointerMove({ x: 300, y: 120 });
            layers.clearDirty();
            controller.handlePointerMove({ x: 300, y: 120 });
            expect(layers.dirtyLayers()).toEqual(new Set());
        });
    });

    describe('leaving', () => {
        it('clears the crosshair', () => {
            controller.handlePointerMove({ x: 300, y: 120 });
            controller.handlePointerLeave();
            expect(controller.crosshair()).toBeNull();
        });

        it('notifies subscribers with null', () => {
            const seen = vi.fn();
            controller.onCrosshairMove(seen);
            controller.handlePointerMove({ x: 300, y: 120 });
            controller.handlePointerLeave();
            expect(seen).toHaveBeenLastCalledWith(null);
        });

        it('Escape clears the crosshair', () => {
            controller.handlePointerMove({ x: 300, y: 120 });
            controller.handleKeyDown('Escape');
            expect(controller.crosshair()).toBeNull();
        });
    });

    describe('wheel zoom', () => {
        it('keeps the bar under the cursor fixed', () => {
            const mainRect = layout.paneRect('main');
            const before = timeScale.xToIndex(400 - mainRect.x);
            controller.handleWheel({ x: 400, y: 200 }, { deltaX: 0, deltaY: -100 });
            expect(timeScale.xToIndex(400 - mainRect.x)).toBeCloseTo(before, 6);
        });

        it('a negative delta zooms in, narrowing the span', () => {
            const before = timeScale.visibleLogicalRange();
            controller.handleWheel({ x: 400, y: 200 }, { deltaX: 0, deltaY: -100 });
            const after = timeScale.visibleLogicalRange();
            expect(after.to - after.from).toBeLessThan(before.to - before.from);
        });

        it('a positive delta zooms out, widening the span', () => {
            const before = timeScale.visibleLogicalRange();
            controller.handleWheel({ x: 400, y: 200 }, { deltaX: 0, deltaY: 100 });
            const after = timeScale.visibleLogicalRange();
            expect(after.to - after.from).toBeGreaterThan(before.to - before.from);
        });

        it('emits one range change per wheel event', () => {
            const seen = vi.fn();
            controller.onRangeChange(seen);
            controller.handleWheel({ x: 400, y: 200 }, { deltaX: 0, deltaY: -100 });
            expect(seen).toHaveBeenCalledTimes(1);
        });

        it('redraws the series layer, because bars move', () => {
            controller.handleWheel({ x: 400, y: 200 }, { deltaX: 0, deltaY: -100 });
            expect(layers.dirtyLayers().has('series')).toBe(true);
        });
    });

    describe('drag to pan', () => {
        it('shifts content by the horizontal delta', () => {
            const mainRect = layout.paneRect('main');
            const before = timeScale.indexToX(150);

            controller.handlePointerDown({ x: 300, y: 120 });
            controller.handlePointerMove({ x: 360, y: 120 });

            expect(timeScale.indexToX(150)).toBeCloseTo(before + 60, 6);
            expect(mainRect.x).toBe(0);
        });

        it('emits one range change per drag step', () => {
            const seen = vi.fn();
            controller.onRangeChange(seen);
            controller.handlePointerDown({ x: 300, y: 120 });
            controller.handlePointerMove({ x: 360, y: 120 });
            expect(seen).toHaveBeenCalledTimes(1);
        });

        it('stops panning after pointer up', () => {
            controller.handlePointerDown({ x: 300, y: 120 });
            controller.handlePointerMove({ x: 360, y: 120 });
            controller.handlePointerUp();

            const after = timeScale.visibleLogicalRange();
            controller.handlePointerMove({ x: 500, y: 120 });
            expect(timeScale.visibleLogicalRange()).toEqual(after);
        });

        it('does not change the price range', () => {
            const before = priceScale.visibleRange();
            controller.handlePointerDown({ x: 300, y: 120 });
            controller.handlePointerMove({ x: 360, y: 200 });
            expect(priceScale.visibleRange()).toEqual(before);
        });
    });

    describe('price axis drag', () => {
        const axisX = WIDTH - 32; // inside the price gutter

        it('changes the price range', () => {
            const before = priceScale.visibleRange();
            controller.handlePointerDown({ x: axisX, y: 200 });
            controller.handlePointerMove({ x: axisX, y: 260 });
            expect(priceScale.visibleRange()).not.toEqual(before);
        });

        it('does not change the logical range', () => {
            const before = timeScale.visibleLogicalRange();
            controller.handlePointerDown({ x: axisX, y: 200 });
            controller.handlePointerMove({ x: axisX, y: 260 });
            expect(timeScale.visibleLogicalRange()).toEqual(before);
        });

        it('takes the price scale out of autoscale', () => {
            controller.handlePointerDown({ x: axisX, y: 200 });
            controller.handlePointerMove({ x: axisX, y: 260 });
            expect(priceScale.isAutoScaled()).toBe(false);
        });
    });

    describe('vertical pan', () => {
        it('moves the prices with the drag once the scale is manual', () => {
            priceScale.setManualRange(1000, 1200);
            const before = priceScale.priceToY(1100);
            controller.handlePointerDown({ x: 300, y: 120 });
            controller.handlePointerMove({ x: 300, y: 160 });
            expect(priceScale.priceToY(1100)).toBeCloseTo(before + 40, 6);
        });

        it('moves only the pane the drag started in', () => {
            priceScale.setManualRange(1000, 1200);
            const volume = volumeScale.visibleRange();
            controller.handlePointerDown({ x: 300, y: 120 });
            controller.handlePointerMove({ x: 300, y: 160 });
            expect(volumeScale.visibleRange()).toEqual(volume);
        });
    });

    describe('double-click', () => {
        const axisX = WIDTH - 32;
        const timeAxisY = HEIGHT - 10;

        it('on the price axis puts the scale back on autoscale', () => {
            controller.handlePointerDown({ x: axisX, y: 200 });
            controller.handlePointerMove({ x: axisX, y: 260 });
            controller.handlePointerUp({ x: axisX, y: 260 });
            expect(priceScale.isAutoScaled()).toBe(false);

            controller.handleDoubleClick({ x: axisX, y: 200 });
            expect(priceScale.isAutoScaled()).toBe(true);
        });

        it('on the price axis beside the volume pane resets that pane', () => {
            volumeScale.setManualRange(0, 10);
            priceScale.setManualRange(1000, 1200);
            controller.handleDoubleClick({ x: axisX, y: 500 });
            expect(volumeScale.isAutoScaled()).toBe(true);
            expect(priceScale.isAutoScaled()).toBe(false);
        });

        it('on the time axis goes back to the default spacing at the newest bar', () => {
            controller.handleDoubleClick({ x: 300, y: timeAxisY });
            expect(timeScale.barSpacing()).toBeCloseTo(DEFAULT_BAR_SPACING, 6);
            expect(timeScale.visibleLogicalRange().to).toBeGreaterThanOrEqual(store.length - 1);
        });

        it('on the plot does nothing', () => {
            const range = timeScale.visibleLogicalRange();
            priceScale.setManualRange(1000, 1200);
            controller.handleDoubleClick({ x: 300, y: 200 });
            expect(timeScale.visibleLogicalRange()).toEqual(range);
            expect(priceScale.isAutoScaled()).toBe(false);
        });
    });

    describe('wheel and trackpad', () => {
        const span = (): number => {
            const range = timeScale.visibleLogicalRange();
            return range.to - range.from;
        };

        it('pans on a sideways swipe instead of zooming', () => {
            const before = timeScale.visibleLogicalRange();
            controller.handleWheel({ x: 400, y: 200 }, { deltaX: 300, deltaY: 0 });
            const after = timeScale.visibleLogicalRange();
            expect(after.to - after.from).toBeCloseTo(before.to - before.from, 9);
            // A swipe to the left (positive deltaX) brings newer bars in.
            expect(after.from).toBeCloseTo(before.from + 300 / timeScale.barSpacing(), 6);
        });

        it('pans on Shift with a vertical wheel', () => {
            const before = timeScale.visibleLogicalRange();
            controller.handleWheel({ x: 400, y: 200 }, { deltaX: 0, deltaY: 120, shiftKey: true });
            expect(timeScale.visibleLogicalRange().from).toBeGreaterThan(before.from);
            expect(span()).toBeCloseTo(before.to - before.from, 9);
        });

        it('still zooms when the wheel is mostly vertical', () => {
            const before = span();
            controller.handleWheel({ x: 400, y: 200 }, { deltaX: 10, deltaY: -100 });
            expect(span()).toBeLessThan(before);
        });

        it("reads a wheel that counts lines as about a pixel wheel's notch", () => {
            // Firefox: three lines a notch. Chrome: 100px a notch.
            const before = span();
            controller.handleWheel({ x: 400, y: 200 }, { deltaX: 0, deltaY: -3, deltaMode: 1 });
            const lines = span() / before;

            timeScale.setVisibleLogicalRange({ from: 100, to: 200 });
            controller.handleWheel({ x: 400, y: 200 }, { deltaX: 0, deltaY: -100 });
            const pixels = span() / before;

            expect(lines).toBeGreaterThan(pixels * 0.95);
            expect(lines).toBeLessThan(pixels * 1.05);
        });

        it("reads a page as the pane's height", () => {
            const before = span();
            controller.handleWheel({ x: 400, y: 200 }, { deltaX: 0, deltaY: -1, deltaMode: 2 });
            const pages = span() / before;

            timeScale.setVisibleLogicalRange({ from: 100, to: 200 });
            const height = layout.paneRect('main').height;
            controller.handleWheel({ x: 400, y: 200 }, { deltaX: 0, deltaY: -height });
            expect(span() / before).toBeCloseTo(pages, 9);
        });

        it('zooms with a trackpad pinch: spreading to twice the distance halves the bars', () => {
            const before = span();
            // Chrome reports a pinch as a stream of ctrl+wheel events whose deltas
            // add up to -100·ln(scale).
            for (let step = 0; step < 10; step += 1) {
                controller.handleWheel(
                    { x: 400, y: 200 },
                    { deltaX: 0, deltaY: (-100 * Math.log(2)) / 10, ctrlKey: true },
                );
            }
            expect(span() / before).toBeCloseTo(0.5, 6);
        });

        it('zooms about as a plain notch for ctrl with a mouse wheel, not 2.7x', () => {
            const before = span();
            controller.handleWheel({ x: 400, y: 200 }, { deltaX: 0, deltaY: -100 });
            const plain = before / span();

            timeScale.setVisibleLogicalRange({ from: 100, to: 200 });
            controller.handleWheel({ x: 400, y: 200 }, { deltaX: 0, deltaY: -100, ctrlKey: true });
            const ctrl = before / span();

            expect(ctrl).toBeLessThan(1.25);
            expect(ctrl).toBeGreaterThan(plain * 0.9);
        });
    });

    describe('a mouse drag that leaves the chart', () => {
        it('keeps panning until the button is released', () => {
            controller.handlePointerDown({ x: 300, y: 120 });
            controller.handlePointerLeave();
            const before = timeScale.visibleLogicalRange();
            controller.handlePointerMove({ x: 360, y: 120 });
            expect(timeScale.visibleLogicalRange()).not.toEqual(before);

            controller.handlePointerUp({ x: 360, y: 120 });
            const after = timeScale.visibleLogicalRange();
            controller.handlePointerMove({ x: 500, y: 120 });
            expect(timeScale.visibleLogicalRange()).toEqual(after);
        });

        it('does not glide after release', () => {
            const raf = createFakeRaf();
            let clock = 0;
            const mouse = new PointerController(target, {
                ...deps,
                requestFrame: raf.request,
                cancelFrame: raf.cancel,
                now: () => clock,
            });
            mouse.handlePointerDown({ x: 300, y: 120 });
            for (let step = 1; step <= 10; step += 1) {
                clock += 10;
                mouse.handlePointerMove({ x: 300 + step * 20, y: 120 });
            }
            mouse.handlePointerUp({ x: 500, y: 120 });
            expect(raf.pending()).toBe(0);
        });
    });

    describe('dividers', () => {
        const DIVIDER_Y = 429;
        let asked: string[];

        function withDivider(): PointerController {
            asked = [];
            return new PointerController(target, {
                ...deps,
                paneResizer: {
                    dividerAt: (y, pointer = 'mouse') => {
                        asked.push(pointer);
                        const reach = pointer === 'touch' ? 12 : 4;
                        return Math.abs(y - DIVIDER_Y) <= reach ? 'volume' : null;
                    },
                    moveDivider: () => {},
                    resetPanes: () => {},
                },
            });
        }

        it('asks for a divider with the pointer that is reaching for it', () => {
            const resizing = withDivider();
            resizing.handlePointerDown({ x: 300, y: DIVIDER_Y + 10 }, { id: 3, type: 'touch' });
            expect(asked).toContain('touch');
        });

        it("shows a row-resize cursor over a divider, and gives the host's back after", () => {
            target.style.cursor = 'crosshair';
            const resizing = withDivider();
            resizing.handlePointerMove({ x: 300, y: DIVIDER_Y });
            expect(target.style.cursor).toBe('row-resize');
            resizing.handlePointerMove({ x: 300, y: 200 });
            expect(target.style.cursor).toBe('crosshair');
        });
    });

    describe('attaching', () => {
        it('takes touch gestures from the browser, and gives them back on detach', () => {
            target.style.touchAction = 'pan-y';
            controller.attach();
            expect(target.style.touchAction).toBe('none');
            controller.detach();
            expect(target.style.touchAction).toBe('pan-y');
        });

        it('captures the pointer on every press', () => {
            const capture = vi.fn();
            target.setPointerCapture = capture;
            controller.attach();
            target.dispatchEvent(
                new window.PointerEvent('pointerdown', {
                    clientX: 300,
                    clientY: 120,
                    pointerId: 7,
                    pointerType: 'touch',
                    bubbles: true,
                }),
            );
            expect(capture).toHaveBeenCalledWith(7);
            controller.detach();
        });

        it("cancels a finger's touch moves, so the browser recognises no fling", () => {
            controller.attach();
            const move = new window.Event('touchmove', { cancelable: true, bubbles: true });
            target.dispatchEvent(move);
            expect(move.defaultPrevented).toBe(true);
            controller.detach();
        });

        it('ends a pan when the pointer capture is lost without a release', () => {
            controller.attach();
            const fire = (type: string, x: number): void => {
                target.dispatchEvent(
                    new window.PointerEvent(type, {
                        clientX: x,
                        clientY: 120,
                        pointerId: 9,
                        pointerType: 'mouse',
                        bubbles: true,
                    }),
                );
            };
            fire('pointerdown', 300);
            fire('pointermove', 340);
            fire('lostpointercapture', 340);
            const after = timeScale.visibleLogicalRange();
            fire('pointermove', 500);
            expect(timeScale.visibleLogicalRange()).toEqual(after);
            controller.detach();
        });

        it('ends a pan on pointercancel', () => {
            controller.attach();
            const fire = (type: string, x: number): void => {
                target.dispatchEvent(
                    new window.PointerEvent(type, {
                        clientX: x,
                        clientY: 120,
                        pointerId: 4,
                        pointerType: 'touch',
                        bubbles: true,
                    }),
                );
            };
            fire('pointerdown', 300);
            fire('pointermove', 340);
            fire('pointercancel', 340);
            const after = timeScale.visibleLogicalRange();
            fire('pointermove', 500);
            expect(timeScale.visibleLogicalRange()).toEqual(after);
            controller.detach();
        });
    });

    describe('touch', () => {
        const FINGER: PointerInfo = { id: 21, type: 'touch' };
        const SECOND: PointerInfo = { id: 22, type: 'touch' };
        let raf: FakeRaf;
        let clock: number;
        let touch: PointerController;
        let intercept: PointerIntercept & Record<string, ReturnType<typeof vi.fn>>;
        let claims: boolean;

        function make(extra: Partial<PointerControllerDeps> = {}): PointerController {
            return new PointerController(target, {
                ...deps,
                requestFrame: raf.request,
                cancelFrame: raf.cancel,
                now: () => clock,
                ...extra,
            });
        }

        /** One finger from `from` to `to`, in steps 10ms apart, left down. */
        function slide(
            from: { x: number; y: number },
            to: { x: number; y: number },
            steps = 10,
            finger = FINGER,
        ): void {
            touch.handlePointerDown(from, finger);
            for (let step = 1; step <= steps; step += 1) {
                clock += 10;
                touch.handlePointerMove(
                    {
                        x: from.x + ((to.x - from.x) * step) / steps,
                        y: from.y + ((to.y - from.y) * step) / steps,
                    },
                    finger,
                );
            }
        }

        function hold(point: { x: number; y: number }, finger = FINGER): void {
            touch.handlePointerDown(point, finger);
            clock += LONG_PRESS_MS;
            vi.advanceTimersByTime(LONG_PRESS_MS);
        }

        function tap(point: { x: number; y: number }, finger = FINGER): void {
            touch.handlePointerDown(point, finger);
            clock += 40;
            touch.handlePointerUp(point, finger);
        }

        beforeEach(() => {
            vi.useFakeTimers();
            raf = createFakeRaf();
            clock = 10_000;
            claims = false;
            intercept = {
                shouldHandle: vi.fn(() => claims),
                down: vi.fn(),
                move: vi.fn(),
                up: vi.fn(),
                cancel: vi.fn(),
                abort: vi.fn(),
                longPress: vi.fn(() => true),
                backgroundClick: vi.fn(),
                contextMenu: vi.fn(),
            };
            touch = make({ intercept });
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        describe('one finger', () => {
            it('pans by the distance it moved', () => {
                const before = timeScale.visibleLogicalRange();
                const spacing = timeScale.barSpacing();
                slide({ x: 300, y: 200 }, { x: 450, y: 200 });
                expect(timeScale.visibleLogicalRange().from).toBeCloseTo(
                    before.from - 150 / spacing,
                    6,
                );
            });

            it('shows no crosshair while panning', () => {
                slide({ x: 300, y: 200 }, { x: 450, y: 200 });
                expect(touch.crosshair()).toBeNull();
            });

            it('glides on after a flick, slowing to a stop', () => {
                slide({ x: 300, y: 200 }, { x: 500, y: 200 });
                touch.handlePointerUp({ x: 500, y: 200 }, FINGER);
                const released = timeScale.visibleLogicalRange().from;

                expect(raf.pending()).toBe(1);
                let time = 0;
                for (let frame = 0; frame < 400 && raf.pending() > 0; frame += 1) {
                    time += 16;
                    raf.tick(time);
                }
                // Moving right shows older bars, and the glide keeps going that way.
                expect(timeScale.visibleLogicalRange().from).toBeLessThan(released - 10);
                expect(raf.pending()).toBe(0);
            });

            it('does not glide when the finger stopped before lifting', () => {
                slide({ x: 300, y: 200 }, { x: 500, y: 200 });
                clock += 300;
                touch.handlePointerUp({ x: 500, y: 200 }, FINGER);
                expect(raf.pending()).toBe(0);
            });

            it('a new touch stops the glide', () => {
                slide({ x: 300, y: 200 }, { x: 500, y: 200 });
                touch.handlePointerUp({ x: 500, y: 200 }, FINGER);
                raf.tick(16);
                touch.handlePointerDown({ x: 400, y: 200 }, SECOND);
                const stopped = timeScale.visibleLogicalRange();
                raf.tick(32);
                expect(timeScale.visibleLogicalRange()).toEqual(stopped);
            });

            it('a tap on empty chart is a background click', () => {
                tap({ x: 300, y: 200 });
                expect(intercept.backgroundClick).toHaveBeenCalledTimes(1);
            });

            it("tolerates a fingertip's wobble in a tap", () => {
                touch.handlePointerDown({ x: 300, y: 200 }, FINGER);
                touch.handlePointerMove({ x: 303, y: 203 }, FINGER);
                touch.handlePointerUp({ x: 303, y: 203 }, FINGER);
                expect(intercept.backgroundClick).toHaveBeenCalledTimes(1);
            });

            it('reports that a finger is what is pressing', () => {
                const seen = vi.fn();
                touch.onPointerTypeChange(seen);
                tap({ x: 300, y: 200 });
                expect(touch.pointerType()).toBe('touch');
                expect(seen).toHaveBeenCalledWith('touch');
            });

            it('is a mouse again once a real mouse hovers', () => {
                tap({ x: 300, y: 200 });
                clock += SYNTHETIC_MOUSE_MS;
                touch.handlePointerMove({ x: 320, y: 210 });
                expect(touch.pointerType()).toBe('mouse');
            });

            it('ends on pointercancel without a glide or a click', () => {
                slide({ x: 300, y: 200 }, { x: 500, y: 200 });
                touch.handlePointerCancel(FINGER);
                expect(raf.pending()).toBe(0);
                expect(intercept.backgroundClick).not.toHaveBeenCalled();
                const after = timeScale.visibleLogicalRange();
                touch.handlePointerMove({ x: 700, y: 200 }, FINGER);
                expect(timeScale.visibleLogicalRange()).toEqual(after);
            });
        });

        describe('long-press', () => {
            it('brings up the crosshair at the finger', () => {
                hold({ x: 300, y: 200 });
                const expected = Math.round(timeScale.xToIndex(300 - layout.paneRect('main').x));
                expect(touch.crosshair()?.index).toBe(expected);
            });

            it('then moves the crosshair instead of the chart', () => {
                hold({ x: 300, y: 200 });
                const range = timeScale.visibleLogicalRange();
                touch.handlePointerMove({ x: 420, y: 150 }, FINGER);
                expect(timeScale.visibleLogicalRange()).toEqual(range);
                expect(touch.crosshair()?.x).toBe(420);
            });

            it('leaves the crosshair pinned where the finger lifts', () => {
                const pins = vi.fn();
                touch.onCrosshairPin(pins);
                hold({ x: 300, y: 200 });
                touch.handlePointerMove({ x: 420, y: 150 }, FINGER);
                touch.handlePointerUp({ x: 420, y: 150 }, FINGER);
                touch.handlePointerLeave(FINGER);

                expect(touch.crosshair()?.x).toBe(420);
                expect(touch.pinnedCrosshair()?.x).toBe(420);
                expect(pins).toHaveBeenLastCalledWith(expect.objectContaining({ x: 420, y: 150 }));
            });

            it('a tap on empty chart puts the pinned crosshair away', () => {
                const pins = vi.fn();
                touch.onCrosshairPin(pins);
                hold({ x: 300, y: 200 });
                touch.handlePointerUp({ x: 300, y: 200 }, FINGER);
                clock += 1_000;
                tap({ x: 500, y: 250 });

                expect(touch.crosshair()).toBeNull();
                expect(touch.pinnedCrosshair()).toBeNull();
                expect(pins).toHaveBeenLastCalledWith(null);
            });

            it('a pan puts the pinned crosshair away', () => {
                hold({ x: 300, y: 200 });
                touch.handlePointerUp({ x: 300, y: 200 }, FINGER);
                clock += 1_000;
                slide({ x: 300, y: 200 }, { x: 400, y: 200 });
                expect(touch.crosshair()).toBeNull();
            });

            it('is a pan, not a crosshair, once the finger has travelled', () => {
                slide({ x: 300, y: 200 }, { x: 340, y: 200 }, 4);
                vi.advanceTimersByTime(LONG_PRESS_MS * 2);
                expect(touch.crosshair()).toBeNull();
            });

            it('on an axis does nothing', () => {
                hold({ x: WIDTH - 32, y: 200 });
                touch.handlePointerUp({ x: WIDTH - 32, y: 200 }, FINGER);
                expect(touch.crosshair()).toBeNull();
                hold({ x: 300, y: HEIGHT - 10 });
                expect(touch.crosshair()).toBeNull();
            });

            it("on a drawing is the drawing's to answer, and the rest of the press is ignored", () => {
                claims = true;
                hold({ x: 300, y: 200 });
                expect(intercept.longPress).toHaveBeenCalledWith({ x: 300, y: 200 });
                touch.handlePointerMove({ x: 360, y: 220 }, FINGER);
                touch.handlePointerUp({ x: 360, y: 220 }, FINGER);
                expect(intercept.move).not.toHaveBeenCalled();
                expect(intercept.up).not.toHaveBeenCalled();
            });
        });

        describe('two fingers', () => {
            const span = (): number => {
                const range = timeScale.visibleLogicalRange();
                return range.to - range.from;
            };

            it("spreading zooms in about the fingers' midpoint", () => {
                const main = layout.paneRect('main');
                const under = timeScale.xToIndex(400 - main.x);
                const before = span();

                touch.handlePointerDown({ x: 300, y: 200 }, FINGER);
                touch.handlePointerDown({ x: 500, y: 200 }, SECOND);
                touch.handlePointerMove({ x: 600, y: 200 }, SECOND);
                touch.handlePointerMove({ x: 200, y: 200 }, FINGER);

                // From 200px apart to 400px: half the bars.
                expect(span() / before).toBeCloseTo(0.5, 6);
                expect(timeScale.xToIndex(400 - main.x)).toBeCloseTo(under, 6);
            });

            it('moving both together pans', () => {
                touch.handlePointerDown({ x: 300, y: 200 }, FINGER);
                touch.handlePointerDown({ x: 500, y: 200 }, SECOND);
                const before = timeScale.visibleLogicalRange();
                const spacing = timeScale.barSpacing();
                touch.handlePointerMove({ x: 350, y: 200 }, FINGER);
                touch.handlePointerMove({ x: 550, y: 200 }, SECOND);
                expect(timeScale.visibleLogicalRange().from).toBeCloseTo(
                    before.from - 50 / spacing,
                    1,
                );
            });

            it('on the price axis is ignored', () => {
                const before = timeScale.visibleLogicalRange();
                touch.handlePointerDown({ x: WIDTH - 40, y: 100 }, FINGER);
                touch.handlePointerDown({ x: WIDTH - 20, y: 300 }, SECOND);
                touch.handlePointerMove({ x: WIDTH - 20, y: 400 }, SECOND);
                expect(timeScale.visibleLogicalRange()).toEqual(before);
            });

            it('carries on panning with the finger that stays', () => {
                touch.handlePointerDown({ x: 300, y: 200 }, FINGER);
                touch.handlePointerDown({ x: 500, y: 200 }, SECOND);
                touch.handlePointerUp({ x: 300, y: 200 }, FINGER);
                const before = timeScale.visibleLogicalRange();
                const spacing = timeScale.barSpacing();
                touch.handlePointerMove({ x: 560, y: 200 }, SECOND);
                expect(timeScale.visibleLogicalRange().from).toBeCloseTo(
                    before.from - 60 / spacing,
                    6,
                );
                // And the leftover finger lifting is not a tap.
                touch.handlePointerUp({ x: 560, y: 200 }, SECOND);
                expect(intercept.backgroundClick).not.toHaveBeenCalled();
            });

            it('abandons a drawing in progress, keeping the tool', () => {
                claims = true;
                touch.handlePointerDown({ x: 300, y: 200 }, FINGER);
                touch.handlePointerDown({ x: 500, y: 200 }, SECOND);
                expect(intercept.abort).toHaveBeenCalledTimes(1);
                expect(intercept.cancel).not.toHaveBeenCalled();
                touch.handlePointerUp({ x: 300, y: 200 }, FINGER);
                expect(intercept.up).not.toHaveBeenCalled();
            });
        });

        describe('a drawing gesture', () => {
            it('is aborted, not committed, by pointercancel', () => {
                claims = true;
                touch.handlePointerDown({ x: 300, y: 200 }, FINGER);
                touch.handlePointerMove({ x: 340, y: 220 }, FINGER);
                touch.handlePointerCancel(FINGER);
                expect(intercept.abort).toHaveBeenCalledTimes(1);
                expect(intercept.up).not.toHaveBeenCalled();
            });

            it('falls back to cancel when the intercept cannot abort', () => {
                claims = true;
                const { shouldHandle, down, move, up, cancel } = intercept;
                const plain = make({ intercept: { shouldHandle, down, move, up, cancel } });
                plain.handlePointerDown({ x: 300, y: 200 }, FINGER);
                plain.handlePointerMove({ x: 340, y: 220 }, FINGER);
                plain.handlePointerCancel(FINGER);
                expect(intercept.cancel).toHaveBeenCalledTimes(1);
            });

            it("hears of a finger's press only once it travels, from where it went down", () => {
                claims = true;
                touch.handlePointerDown({ x: 300, y: 200 }, FINGER);
                touch.handlePointerMove({ x: 302, y: 202 }, FINGER);
                expect(intercept.down).not.toHaveBeenCalled();
                touch.handlePointerMove({ x: 320, y: 210 }, FINGER);
                expect(intercept.down).toHaveBeenCalledWith({ x: 300, y: 200 });
                expect(intercept.move).toHaveBeenCalledWith({ x: 320, y: 210 });
            });

            it("hears a finger's tap whole when it lifts", () => {
                claims = true;
                touch.handlePointerDown({ x: 300, y: 200 }, FINGER);
                touch.handlePointerMove({ x: 303, y: 202 }, FINGER);
                touch.handlePointerUp({ x: 303, y: 202 }, FINGER);
                expect(intercept.down).toHaveBeenCalledWith({ x: 300, y: 200 });
                expect(intercept.up).toHaveBeenCalledWith({ x: 303, y: 202 });
                expect(intercept.move).not.toHaveBeenCalled();
            });

            it("never hears of a pinch's first finger", () => {
                // Tap A, then pinch: the pinch must not be read as tap B.
                claims = true;
                touch.handlePointerDown({ x: 300, y: 200 }, FINGER);
                touch.handlePointerDown({ x: 500, y: 200 }, SECOND);
                touch.handlePointerMove({ x: 600, y: 200 }, SECOND);
                touch.handlePointerUp({ x: 300, y: 200 }, FINGER);
                touch.handlePointerUp({ x: 600, y: 200 }, SECOND);
                expect(intercept.down).not.toHaveBeenCalled();
                expect(intercept.up).not.toHaveBeenCalled();
            });

            it("hears a mouse's press at once", () => {
                claims = true;
                touch.handlePointerDown({ x: 300, y: 200 });
                expect(intercept.down).toHaveBeenCalledWith({ x: 300, y: 200 });
            });
        });

        describe('a pinned crosshair', () => {
            function pinAt(point: { x: number; y: number }): void {
                hold(point);
                touch.handlePointerUp(point, FINGER);
            }

            it('stays on its bar when older history renumbers the bars', () => {
                pinAt({ x: 300, y: 200 });
                const pinned = touch.pinnedCrosshair()!;
                const older = makeBars(550)
                    .slice(0, 50)
                    .map((bar, i) => ({
                        ...bar,
                        time: store.at(0)!.time - (50 - i) * 86_400_000,
                    }));
                store.prepend(older);
                timeScale.shiftBy(50, 'renumber');

                touch.reprojectPin();
                const now = touch.pinnedCrosshair()!;
                expect(now.index).toBe(pinned.index + 50);
                expect(now.time).toBe(pinned.time);
                expect(store.at(now.index)?.time).toBe(pinned.time);
                // On the same bar on screen: held on its centre rather than the
                // finger's exact pixel, which was somewhere inside it.
                expect(Math.abs(now.x - pinned.x)).toBeLessThanOrEqual(timeScale.barSpacing() / 2);
            });

            it('follows its bar when the view scrolls, and says where it went', () => {
                const pins = vi.fn();
                touch.onCrosshairPin(pins);
                pinAt({ x: 300, y: 200 });
                const pinned = touch.pinnedCrosshair()!;
                timeScale.pan(timeScale.barSpacing() * 10);

                touch.reprojectPin();
                const now = touch.pinnedCrosshair()!;
                expect(now.index).toBe(pinned.index);
                expect(now.x).toBeCloseTo(timeScale.indexToX(pinned.index), 6);
                expect(
                    Math.abs(now.x - (pinned.x - timeScale.barSpacing() * 10)),
                ).toBeLessThanOrEqual(timeScale.barSpacing() / 2);
                expect(pins).toHaveBeenLastCalledWith(expect.objectContaining({ x: now.x }));
            });

            it('keeps its price when the price scale moves', () => {
                pinAt({ x: 300, y: 200 });
                const pinned = touch.pinnedCrosshair()!;
                priceScale.panBy(40);

                touch.reprojectPin();
                expect(touch.pinnedCrosshair()!.price).toBe(pinned.price);
                expect(touch.pinnedCrosshair()!.y).toBeCloseTo(pinned.y + 40, 6);
            });

            it('goes when its bar is no longer there', () => {
                pinAt({ x: 300, y: 200 });
                store.setData(makeBars(10));
                touch.reprojectPin();
                expect(touch.crosshair()).toBeNull();
            });
        });

        describe('a glide', () => {
            function flick(): void {
                slide({ x: 300, y: 200 }, { x: 500, y: 200 });
                touch.handlePointerUp({ x: 500, y: 200 }, FINGER);
                raf.tick(16);
            }

            it('stops when something else moves the view', () => {
                flick();
                timeScale.scrollToLatest(store.length);
                const landed = timeScale.visibleLogicalRange();
                raf.tick(32);
                expect(raf.pending()).toBe(0);
                expect(timeScale.visibleLogicalRange()).toEqual(landed);
            });

            it('carries on through bars renumbered under it, and a plot that changed width', () => {
                flick();
                timeScale.shiftBy(30, 'renumber');
                timeScale.setWidth(timeScale.width() - 20);
                expect(raf.pending()).toBe(1);
            });

            it('stops when the host asks', () => {
                flick();
                touch.stopMomentum();
                expect(raf.pending()).toBe(0);
            });

            it('is measured from when the events happened, not when they were handled', () => {
                // The handler clock stands still, as on a main thread that fell
                // behind; the events still say how fast the finger went.
                touch.handlePointerDown({ x: 300, y: 200 }, { ...FINGER, time: 1_000 });
                for (let step = 1; step <= 10; step += 1) {
                    touch.handlePointerMove(
                        { x: 300 + step * 20, y: 200 },
                        { ...FINGER, time: 1_000 + step * 10 },
                    );
                }
                touch.handlePointerUp({ x: 500, y: 200 }, { ...FINGER, time: 1_100 });
                expect(raf.pending()).toBe(1);
            });
        });

        describe('lost pointers', () => {
            it('a first finger forgets fingers whose release never came', () => {
                touch.handlePointerDown({ x: 300, y: 200 }, FINGER);
                // The release is lost. The next touch is the only finger down.
                const before = timeScale.visibleLogicalRange();
                const spacing = timeScale.barSpacing();
                touch.handlePointerDown({ x: 400, y: 200 }, { ...SECOND, primary: true });
                touch.handlePointerMove({ x: 460, y: 200 }, { ...SECOND, primary: true });
                expect(timeScale.visibleLogicalRange().from).toBeCloseTo(
                    before.from - 60 / spacing,
                    6,
                );
            });

            it('a mouse press is not locked out by a mouse gesture whose release was lost', () => {
                clock += SYNTHETIC_MOUSE_MS;
                touch.handlePointerDown({ x: 300, y: 200 });
                // No release. A new press starts afresh where it is.
                const before = timeScale.visibleLogicalRange();
                const spacing = timeScale.barSpacing();
                touch.handlePointerDown({ x: 500, y: 200 });
                touch.handlePointerMove({ x: 560, y: 200 });
                expect(timeScale.visibleLogicalRange().from).toBeCloseTo(
                    before.from - 60 / spacing,
                    6,
                );
            });

            it("a pen is not taken for the browser's imitation mouse", () => {
                tap({ x: 300, y: 200 });
                const before = timeScale.visibleLogicalRange();
                const pen: PointerInfo = { id: 5, type: 'pen' };
                touch.handlePointerDown({ x: 300, y: 200 }, pen);
                touch.handlePointerMove({ x: 360, y: 200 }, pen);
                expect(timeScale.visibleLogicalRange()).not.toEqual(before);
            });
        });

        describe('double-tap', () => {
            it('on the price axis puts the scale back on autoscale', () => {
                priceScale.setManualRange(1000, 1200);
                tap({ x: WIDTH - 30, y: 200 });
                clock += 100;
                tap({ x: WIDTH - 28, y: 204 });
                expect(priceScale.isAutoScaled()).toBe(true);
            });

            it('on the time axis goes back to the default spacing', () => {
                tap({ x: 300, y: HEIGHT - 10 });
                clock += 100;
                tap({ x: 302, y: HEIGHT - 10 });
                expect(timeScale.barSpacing()).toBeCloseTo(DEFAULT_BAR_SPACING, 6);
            });

            it('on the chart itself does nothing', () => {
                const range = timeScale.visibleLogicalRange();
                tap({ x: 300, y: 200 });
                clock += 100;
                tap({ x: 300, y: 200 });
                expect(timeScale.visibleLogicalRange()).toEqual(range);
            });

            it('needs the first press to have been a tap, not a drag', () => {
                // Squash the prices with a drag on the axis, then press there again.
                slide({ x: WIDTH - 30, y: 200 }, { x: WIDTH - 30, y: 260 }, 4);
                touch.handlePointerUp({ x: WIDTH - 30, y: 260 }, FINGER);
                expect(priceScale.isAutoScaled()).toBe(false);
                clock += 50;
                tap({ x: WIDTH - 30, y: 258 });
                expect(priceScale.isAutoScaled()).toBe(false);
            });
        });

        describe("the browser's imitation mouse", () => {
            it('is ignored for a moment after a tap', () => {
                priceScale.setManualRange(1000, 1200);
                tap({ x: 300, y: 200 });
                touch.handleDoubleClick({ x: WIDTH - 30, y: 200 });
                touch.handleContextMenu({ x: 300, y: 200 });
                touch.handlePointerDown({ x: 300, y: 200 });
                touch.handlePointerMove({ x: 400, y: 200 });

                expect(priceScale.isAutoScaled()).toBe(false);
                expect(intercept.contextMenu).not.toHaveBeenCalled();
                expect(touch.crosshair()).toBeNull();
            });

            it('is a real mouse again once the moment has passed', () => {
                priceScale.setManualRange(1000, 1200);
                tap({ x: 300, y: 200 });
                clock += SYNTHETIC_MOUSE_MS;
                touch.handleDoubleClick({ x: WIDTH - 30, y: 200 });
                expect(priceScale.isAutoScaled()).toBe(true);
            });

            it("never covers a hold: the browser's menu for it is dropped", () => {
                touch.handlePointerDown({ x: 300, y: 200 }, FINGER);
                touch.handleContextMenu({ x: 300, y: 200 });
                expect(intercept.contextMenu).not.toHaveBeenCalled();
            });
        });
    });

    describe('listeners', () => {
        it('detach removes every listener it added', () => {
            const added = vi.spyOn(target, 'addEventListener');
            const removed = vi.spyOn(target, 'removeEventListener');

            controller.attach();
            controller.detach();

            expect(removed.mock.calls.map((c) => c[0]).sort()).toEqual(
                added.mock.calls.map((c) => c[0]).sort(),
            );
            expect(added.mock.calls.length).toBeGreaterThan(0);
        });

        it('attaching twice does not double-register', () => {
            controller.attach();
            const added = vi.spyOn(target, 'addEventListener');
            controller.attach();
            expect(added).not.toHaveBeenCalled();
        });

        it('detach without attach is safe', () => {
            expect(() => controller.detach()).not.toThrow();
        });
    });
});

describe('drawCrosshair', () => {
    const PLOT: Rect = { x: 0, y: 0, width: 936, height: 572 };
    const MAIN: Rect = { x: 0, y: 0, width: 936, height: 428 };
    const VOLUME: Rect = { x: 0, y: 429, width: 936, height: 143 };
    let recording: RecordingContext;

    function at(y: number, paneId: string) {
        return { paneId, index: 10, time: 1_000, price: 1_100, x: 400, y };
    }

    beforeEach(() => {
        recording = createRecordingContext();
    });

    it('draws a vertical and a horizontal line', () => {
        drawCrosshair(
            recording.ctx,
            at(200, 'main'),
            { plot: PLOT, pane: MAIN },
            DEFAULT_CROSSHAIR_STYLE,
        );
        expect(recording.callsTo('moveTo')).toHaveLength(2);
        expect(recording.callsTo('lineTo')).toHaveLength(2);
    });

    it('spans the vertical line across every pane, not just the active one', () => {
        drawCrosshair(
            recording.ctx,
            at(500, 'volume'),
            { plot: PLOT, pane: VOLUME },
            DEFAULT_CROSSHAIR_STYLE,
        );
        const [moveY] = recording.callsTo('moveTo').map((c) => c.args[1] as number);
        const [lineY] = recording.callsTo('lineTo').map((c) => c.args[1] as number);
        expect(moveY).toBe(PLOT.y);
        expect(lineY).toBe(PLOT.y + PLOT.height);
    });

    it('keeps the horizontal line inside the pane under the pointer', () => {
        drawCrosshair(
            recording.ctx,
            at(500, 'volume'),
            { plot: PLOT, pane: VOLUME },
            DEFAULT_CROSSHAIR_STYLE,
        );
        const horizontalY = recording.callsTo('moveTo')[1]!.args[1] as number;
        expect(horizontalY).toBeGreaterThanOrEqual(VOLUME.y);
        expect(horizontalY).toBeLessThanOrEqual(VOLUME.y + VOLUME.height);
    });

    it('omits the horizontal line when the pointer is outside the given pane', () => {
        drawCrosshair(
            recording.ctx,
            at(500, 'volume'),
            { plot: PLOT, pane: MAIN },
            DEFAULT_CROSSHAIR_STYLE,
        );
        expect(recording.callsTo('moveTo')).toHaveLength(1);
    });

    it('uses a dashed stroke', () => {
        drawCrosshair(
            recording.ctx,
            at(200, 'main'),
            { plot: PLOT, pane: MAIN },
            DEFAULT_CROSSHAIR_STYLE,
        );
        expect(recording.callsTo('setLineDash').length).toBeGreaterThan(0);
    });

    it('restores the context state it changed', () => {
        drawCrosshair(
            recording.ctx,
            at(200, 'main'),
            { plot: PLOT, pane: MAIN },
            DEFAULT_CROSSHAIR_STYLE,
        );
        expect(recording.callsTo('save')).toHaveLength(1);
        expect(recording.callsTo('restore')).toHaveLength(1);
    });

    it('draws nothing outside the plot area', () => {
        drawCrosshair(
            recording.ctx,
            { ...at(200, 'main'), x: 2_000 },
            { plot: PLOT, pane: MAIN },
            DEFAULT_CROSSHAIR_STYLE,
        );
        expect(recording.callsTo('moveTo')).toHaveLength(0);
    });
});
