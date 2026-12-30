// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart } from '../src/core/chart.js';
import { DARK_THEME, LIGHT_THEME } from '../src/theme.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
    type RecordingContext,
} from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

/**
 * What makes the canvas read as TradingView's: volume along the floor of the
 * price pane, a countdown under the last price, a theme-owned grid, a gutter
 * that fits its labels, and the crosshair's date in TradingView's shape.
 */
describe('the TradingView look', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let recorder: RecordingContext;

    const WIDTH = 900;
    const HEIGHT = 500;

    function make(options: { theme?: 'dark' } = {}): IChart {
        return createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => recorder.ctx,
            width: WIDTH,
            height: HEIGHT,
            ...options,
        });
    }

    function redraw(chart: IChart): void {
        recorder.reset();
        // Resizing dirties every layer, forcing a full redraw.
        chart.resize(WIDTH, HEIGHT);
        raf.tick();
    }

    function texts(): string[] {
        return recorder.callsTo('fillText').map((call) => String(call.args[0]));
    }

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        recorder = createRecordingContext();
    });

    describe('volume overlaid on the price pane', () => {
        it('takes no pane of its own', () => {
            const chart = make();
            chart.addCandlestickSeries().setData(makeBars(60));
            chart.addVolumePane(undefined, { overlay: true });

            expect(chart.panes().map((pane) => pane.id)).toEqual(['main']);
            expect(chart.paneRect('main').height).toBe(HEIGHT - 28);
        });

        it('draws its bars in the volume colours', () => {
            const chart = make();
            chart.addCandlestickSeries().setData(makeBars(60));
            chart.addVolumePane(undefined, { overlay: true });
            redraw(chart);

            const fills = recorder.assignmentsTo('fillStyle');
            expect(fills).toContain(chart.volumeStyle().upColor);
            expect(fills).toContain(chart.volumeStyle().downColor);
        });

        it('stands on the floor of the price pane, under its bottom fifth', () => {
            const chart = make();
            chart.addCandlestickSeries().setData(makeBars(60));
            chart.addVolumePane({ upColor: '#0f0', downColor: '#0f0' }, { overlay: true });
            redraw(chart);

            const main = chart.paneRect('main');
            // Every fill made right after the volume colour was set is a volume bar.
            const bars: number[][] = [];
            let volumeColour = false;
            for (const call of recorder.calls) {
                if (call.method === 'set:fillStyle') volumeColour = call.args[0] === '#0f0';
                else if (call.method === 'fillRect' && volumeColour)
                    bars.push(call.args as number[]);
            }

            expect(bars.length).toBeGreaterThan(0);
            for (const [, top, , height] of bars) {
                expect(top! + height!).toBeCloseTo(main.y + main.height, 6);
                expect(top!).toBeGreaterThanOrEqual(main.y + main.height * 0.8 - 1);
            }
        });

        it('prints nothing on the price axis', () => {
            const plain = make();
            plain.addCandlestickSeries().setData(makeBars(60));
            redraw(plain);
            const without = texts().length;
            plain.destroy();

            const overlaid = make();
            overlaid.addCandlestickSeries().setData(makeBars(60));
            overlaid.addVolumePane(undefined, { overlay: true });
            redraw(overlaid);

            expect(texts().length).toBe(without);
        });

        it('leaves the separate pane as the default', () => {
            const chart = make();
            chart.addVolumePane();
            expect(chart.panes().map((pane) => pane.id)).toEqual(['main', 'volume']);
        });
    });

    describe('the countdown under the last price', () => {
        it("is drawn as a second line in the last price's box", () => {
            const chart = make();
            chart.addCandlestickSeries().setData(makeBars(60));
            chart.setLastPriceCountdown('12:04');
            redraw(chart);

            expect(texts()).toContain('12:04');
        });

        it('costs no frame when the text has not moved', () => {
            const chart = make();
            chart.addCandlestickSeries().setData(makeBars(60));
            chart.setLastPriceCountdown('12:04');
            raf.tick();

            chart.setLastPriceCountdown('12:04');
            expect(raf.pending()).toBe(0);

            chart.setLastPriceCountdown('12:03');
            expect(raf.pending()).toBe(1);
        });

        it('stays off when the reader turned the countdown off (K-49)', () => {
            const chart = make();
            chart.addCandlestickSeries().setData(makeBars(60));
            chart.setCountdownVisible(false);
            chart.setLastPriceCountdown('12:04');
            redraw(chart);

            expect(texts()).not.toContain('12:04');
        });

        it('goes away when cleared', () => {
            const chart = make();
            chart.addCandlestickSeries().setData(makeBars(60));
            chart.setLastPriceCountdown('12:04');
            chart.setLastPriceCountdown(null);
            redraw(chart);

            expect(texts()).not.toContain('12:04');
        });
    });

    describe('the grid follows the theme', () => {
        function gridStrokes(): unknown[] {
            return recorder.assignmentsTo('strokeStyle');
        }

        it("uses each theme's own grid colour", () => {
            const chart = make();
            chart.addCandlestickSeries().setData(makeBars(60));
            redraw(chart);
            expect(gridStrokes()).toContain(DARK_THEME.grid.color);

            chart.setTheme('light');
            redraw(chart);
            expect(gridStrokes()).toContain(LIGHT_THEME.grid.color);
            expect(gridStrokes()).not.toContain(DARK_THEME.grid.color);
        });

        it('keeps a grid colour the reader chose across a theme switch', () => {
            const chart = make();
            chart.addCandlestickSeries().setData(makeBars(60));
            chart.setGridStyle({ color: '#123456' });
            chart.setTheme('light');
            redraw(chart);

            expect(gridStrokes()).toContain('#123456');
        });

        it('follows the theme again once the colour is put back', () => {
            const chart = make();
            chart.addCandlestickSeries().setData(makeBars(60));
            chart.setGridStyle({ color: '#123456' });
            chart.setGridStyle({ color: DARK_THEME.grid.color });
            chart.setTheme('light');
            redraw(chart);

            expect(gridStrokes()).toContain(LIGHT_THEME.grid.color);
            expect(gridStrokes()).not.toContain(DARK_THEME.grid.color);
        });

        it('so does a line nobody coloured; a coloured one keeps its colour', () => {
            const chart = make();
            const bars = makeBars(60);
            chart.addCandlestickSeries().setData(bars);
            const points = bars.map((bar, index) => ({ index, value: bar.close }));
            chart.addLineSeries({ style: { lineWidth: 3 } }).setPoints(points);
            // The dark default, picked by hand.
            chart.addLineSeries({ style: { color: DARK_THEME.line.color } }).setPoints(points);
            chart.setTheme('light');
            redraw(chart);

            expect(gridStrokes()).toContain(LIGHT_THEME.line.color);
            expect(gridStrokes()).toContain(DARK_THEME.line.color);
        });
    });

    describe('the price gutter fits its labels', () => {
        it('widens for prices too long for the default', () => {
            const chart = make();
            const bars = makeBars(60).map((bar) => ({
                ...bar,
                open: bar.open * 100_000,
                high: bar.high * 100_000,
                low: bar.low * 100_000,
                close: bar.close * 100_000,
            }));
            chart.addCandlestickSeries().setData(bars);
            redraw(chart);

            // The recording context measures 7px a character; "120,000,000.00" is 14.
            const axis = chart.paneRect('main');
            expect(WIDTH - (axis.x + axis.width)).toBeGreaterThanOrEqual(14 * 7);
        });

        it('never shrinks below the default', () => {
            const chart = make();
            chart
                .addCandlestickSeries()
                .setData(
                    makeBars(60).map((bar) => ({ ...bar, open: 1, high: 2, low: 1, close: 2 })),
                );
            redraw(chart);

            const main = chart.paneRect('main');
            expect(WIDTH - (main.x + main.width)).toBeGreaterThanOrEqual(64);
        });
    });

    describe("the crosshair's date", () => {
        it("is the weekday and the site's own date on a daily chart", () => {
            const chart = make();
            chart.addCandlestickSeries().setData(makeBars(60));
            raf.tick();

            recorder.reset();
            container.dispatchEvent(
                new window.PointerEvent('pointermove', {
                    clientX: 400,
                    clientY: 200,
                    bubbles: true,
                }),
            );
            raf.tick();

            expect(texts().some((text) => /^[A-Z][a-z]{2} \d{2}\/\d{2}\/\d{4}$/.test(text))).toBe(
                true,
            );
        });

        it('adds the time of day on an intraday chart', () => {
            const chart = make();
            chart.addCandlestickSeries().setData(makeBars(60, { stepMs: 60_000 }));
            raf.tick();

            recorder.reset();
            container.dispatchEvent(
                new window.PointerEvent('pointermove', {
                    clientX: 400,
                    clientY: 200,
                    bubbles: true,
                }),
            );
            raf.tick();

            expect(texts().some((text) => /\d{4} {2}\d{2}:\d{2}$/.test(text))).toBe(true);
        });

        it('reads as a Vietnamese desk writes it in Vietnamese: T6 08/05/2026', () => {
            const chart = createChart(container, {
                requestFrame: raf.request,
                cancelFrame: raf.cancel,
                contextFactory: () => recorder.ctx,
                width: WIDTH,
                height: HEIGHT,
                locale: 'vi',
            });
            chart.addCandlestickSeries().setData(makeBars(60));
            raf.tick();

            recorder.reset();
            container.dispatchEvent(
                new window.PointerEvent('pointermove', {
                    clientX: 400,
                    clientY: 200,
                    bubbles: true,
                }),
            );
            raf.tick();

            expect(texts().some((text) => /^(CN|T[2-7]) \d{2}\/\d{2}\/\d{4}$/.test(text))).toBe(
                true,
            );
        });
    });

    describe('watermark and session breaks (K-49)', () => {
        it('hides the watermark when the reader turns it off', () => {
            const chart = make();
            chart.addCandlestickSeries().setData(makeBars(60));
            chart.setWatermark({ symbol: 'VN30WM', timeframe: '1D' });
            redraw(chart);
            expect(texts().some((text) => text.includes('VN30WM'))).toBe(true);

            chart.setWatermarkVisible(false);
            redraw(chart);
            expect(texts().some((text) => text.includes('VN30WM'))).toBe(false);
        });
    });

    describe('the previous close', () => {
        it('draws no line and no box when the reader turned it off (K-49)', () => {
            const chart = make();
            const bars = makeBars(60);
            chart.addCandlestickSeries().setData(bars);
            chart.setPreviousClose(bars[30]!.close);
            chart.setPreviousCloseLine(false);
            redraw(chart);

            expect(chart.axisLabels().some((label) => label.kind === 'previousClose')).toBe(false);
        });

        it('puts its price in a box on the axis', () => {
            const chart = make();
            const bars = makeBars(60);
            chart.addCandlestickSeries().setData(bars);
            const level = bars[30]!.close;
            chart.setPreviousClose(level);
            redraw(chart);

            const formatted = new Intl.NumberFormat('en', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
            }).format(level);
            const label = recorder.callsTo('fillText').find((call) => call.args[0] === formatted);

            expect(label).toBeDefined();
            // In the gutter, not at the plot's left edge.
            const main = chart.paneRect('main');
            expect(Number(label!.args[1])).toBeGreaterThanOrEqual(main.x + main.width);
        });
    });
});
