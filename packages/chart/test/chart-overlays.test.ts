// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { drawCrosshair, DEFAULT_CROSSHAIR_STYLE } from '../src/renderer/crosshair.js';
import {
    drawWatermark,
    drawPreviousClose,
    drawRangeLabels,
    drawSessionBands,
    drawEventMarkers,
} from '../src/renderer/overlays.js';
import { countdownTo, formatCountdown } from '../src/renderer/countdown.js';
import { createFakeRaf, createRecordingContext } from './helpers/recording-context.js';
import { createChart } from '../src/index.js';
import { makeBars } from './helpers/fixtures.js';

const PLOT = { x: 0, y: 0, width: 800, height: 400 };
const PANE = { x: 0, y: 0, width: 800, height: 400 };

const POSITION = {
    paneId: 'main',
    index: 10,
    time: 1_700_000_000_000,
    price: 100,
    x: 400,
    y: 200,
};

/** Overlays drawn on top of the bars: crosshair, watermark, previous close, range labels, session bands, event markers, and countdown. */
describe('chart overlays', () => {
    describe('crosshair modes (CVS-06)', () => {
        function strokesFor(mode: 'cross' | 'dot' | 'arrow' | 'hidden'): number {
            const recording = createRecordingContext();
            drawCrosshair(
                recording.ctx,
                POSITION,
                { plot: PLOT, pane: PANE },
                { ...DEFAULT_CROSSHAIR_STYLE, mode },
            );
            return recording.calls.filter((call) => call.method === 'stroke').length;
        }

        it('draws two lines in cross mode', () => {
            expect(strokesFor('cross')).toBe(2);
        });

        it('draws nothing at all when hidden', () => {
            expect(strokesFor('hidden')).toBe(0);
        });

        it('marks the point without the lines in dot mode', () => {
            const recording = createRecordingContext();
            drawCrosshair(
                recording.ctx,
                POSITION,
                { plot: PLOT, pane: PANE },
                { ...DEFAULT_CROSSHAIR_STYLE, mode: 'dot' },
            );
            expect(recording.calls.some((call) => call.method === 'arc')).toBe(true);
            expect(recording.calls.filter((call) => call.method === 'stroke').length).toBeLessThan(
                2,
            );
        });

        it('draws only the vertical in arrow mode', () => {
            expect(strokesFor('arrow')).toBe(1);
        });

        it('defaults to cross when nothing says otherwise', () => {
            expect(DEFAULT_CROSSHAIR_STYLE.mode).toBe('cross');
        });
    });

    describe('the watermark (CVS-18)', () => {
        it('names the symbol and the interval', () => {
            const recording = createRecordingContext();
            drawWatermark(recording.ctx, PLOT, { symbol: 'VN30', timeframe: '1D', color: '#fff' });

            const texts = recording.calls
                .filter((call) => call.method === 'fillText')
                .map((call) => String(call.args[0]));
            expect(texts.join(' ')).toContain('VN30');
            expect(texts.join(' ')).toContain('1D');
        });

        it('draws nothing in a pane with no room', () => {
            const recording = createRecordingContext();
            drawWatermark(
                recording.ctx,
                { ...PLOT, height: 0 },
                { symbol: 'VN30', timeframe: '1D', color: '#fff' },
            );
            expect(recording.calls.filter((call) => call.method === 'fillText')).toHaveLength(0);
        });
    });

    describe('the previous close (CVS-12)', () => {
        it('draws a line at the price it was given', () => {
            const recording = createRecordingContext();
            drawPreviousClose(recording.ctx, PLOT, { y: 123, color: '#888', label: '99.5' });

            const moves = recording.calls.filter((call) => call.method === 'moveTo');
            expect(moves.some((call) => Math.abs(Number(call.args[1]) - 123) < 1)).toBe(true);
        });

        it('stays out of the pane when the price is off-screen', () => {
            // Off-screen prices are not clamped into view as a fake level.
            const recording = createRecordingContext();
            drawPreviousClose(recording.ctx, PLOT, { y: -40, color: '#888', label: '99.5' });
            expect(recording.calls.filter((call) => call.method === 'stroke')).toHaveLength(0);
        });
    });

    describe('the high and low in view (CVS-13)', () => {
        it('labels both', () => {
            const recording = createRecordingContext();
            drawRangeLabels(recording.ctx, PLOT, {
                high: { x: 100, y: 20, label: '120.0' },
                low: { x: 300, y: 380, label: '90.0' },
                color: '#ccc',
            });

            const texts = recording.calls
                .filter((call) => call.method === 'fillText')
                .map((call) => String(call.args[0]));
            expect(texts).toContain('120.0');
            expect(texts).toContain('90.0');
        });

        it('draws nothing when there is no range to label', () => {
            const recording = createRecordingContext();
            drawRangeLabels(recording.ctx, PLOT, { high: null, low: null, color: '#ccc' });
            expect(recording.calls.filter((call) => call.method === 'fillText')).toHaveLength(0);
        });
    });

    describe('session shading (CVS-14)', () => {
        it('fills a band where it was told to', () => {
            const recording = createRecordingContext();
            drawSessionBands(recording.ctx, PLOT, [{ from: 100, to: 200, color: '#123' }]);

            const fills = recording.calls.filter((call) => call.method === 'fillRect');
            expect(fills).toHaveLength(1);
            expect(fills[0]!.args[2]).toBe(100);
        });

        it('skips a band with no width rather than filling nothing', () => {
            const recording = createRecordingContext();
            drawSessionBands(recording.ctx, PLOT, [{ from: 200, to: 200, color: '#123' }]);
            expect(recording.calls.filter((call) => call.method === 'fillRect')).toHaveLength(0);
        });

        it('clips a band to the pane rather than painting past it', () => {
            const recording = createRecordingContext();
            drawSessionBands(recording.ctx, PLOT, [{ from: -500, to: 5_000, color: '#123' }]);

            const fill = recording.calls.find((call) => call.method === 'fillRect')!;
            expect(fill.args[2]).toBe(PLOT.width);
        });
    });

    describe('event markers (CVS-16)', () => {
        it('marks each event on the time axis', () => {
            const recording = createRecordingContext();
            drawEventMarkers(recording.ctx, PLOT, [
                { x: 100, label: 'D', color: '#0f0' },
                { x: 300, label: 'S', color: '#f00' },
            ]);

            const texts = recording.calls
                .filter((call) => call.method === 'fillText')
                .map((call) => String(call.args[0]));
            expect(texts).toEqual(['D', 'S']);
        });

        it('leaves out an event that is not on screen', () => {
            const recording = createRecordingContext();
            drawEventMarkers(recording.ctx, PLOT, [{ x: -40, label: 'D', color: '#0f0' }]);
            expect(recording.calls.filter((call) => call.method === 'fillText')).toHaveLength(0);
        });
    });

    describe("the countdown to the bar's close (CVS-15)", () => {
        it('counts the seconds left', () => {
            expect(countdownTo(1_000, 61_000)).toBe(60_000);
        });

        it('is nothing once the bar has closed', () => {
            // Never returns a negative countdown.
            expect(countdownTo(61_000, 61_000)).toBeNull();
            expect(countdownTo(62_000, 61_000)).toBeNull();
        });

        it('reads as minutes and seconds under an hour', () => {
            expect(formatCountdown(95_000)).toBe('1:35');
        });

        it('reads as hours under a day', () => {
            expect(formatCountdown(3_725_000)).toBe('1:02:05');
        });

        it('reads as days over one', () => {
            // Switches to a day count rather than large hour totals.
            expect(formatCountdown(2 * 86_400_000 + 3_600_000)).toBe('2d 1h');
        });

        it('pads the seconds, so it does not jitter', () => {
            expect(formatCountdown(65_000)).toBe('1:05');
        });
    });

    describe('price lines (WP-09)', () => {
        function chartWithBars() {
            const container = document.createElement('div');
            document.body.append(container);
            const raf = createFakeRaf();
            const recorder = createRecordingContext();
            const chart = createChart(container, {
                requestFrame: raf.request,
                cancelFrame: raf.cancel,
                contextFactory: () => recorder.ctx,
                width: 900,
                height: 500,
            });
            chart.addCandlestickSeries().setData(makeBars(60));
            const redraw = (): void => {
                chart.resize(900, 500);
                raf.tick();
            };
            redraw();
            return { chart, redraw };
        }

        it('never moves the price axis, however far from the bars it is', () => {
            const { chart, redraw } = chartWithBars();
            const before = chart.axisTicks('main').map((tick) => tick.value);

            chart.addPriceLine({ price: 100_000, color: '#F59E0B' });
            redraw();

            expect(chart.axisTicks('main').map((tick) => tick.value)).toEqual(before);
        });

        it('labels its price on the axis while it is in view, and follows an update', () => {
            const { chart, redraw } = chartWithBars();
            const last = chart.bars().at(-1)!.close;
            const line = chart.addPriceLine({ price: last, color: '#F59E0B' });
            redraw();
            const label = () => chart.axisLabels().find((each) => each.kind === 'priceLine');
            expect(label()).toBeDefined();

            const top = label()!.top;
            line.update({ price: chart.axisTicks('main')[0]!.value });
            redraw();
            expect(label()!.top).not.toBe(top);

            line.remove();
            redraw();
            expect(label()).toBeUndefined();
        });

        it('draws no label for a line out of view', () => {
            const { chart, redraw } = chartWithBars();
            chart.addPriceLine({ price: 100_000, color: '#F59E0B' });
            redraw();
            expect(chart.axisLabels().some((each) => each.kind === 'priceLine')).toBe(false);
        });
    });
});
