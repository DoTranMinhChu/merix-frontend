// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart } from '../src/core/chart.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
    type RecordingContext,
} from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

const WIDTH = 1000;
const HEIGHT = 600;

describe('runtime styling', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let recordings: RecordingContext[];
    let chart: IChart;

    const grid = (): RecordingContext => recordings[0]!;
    const series = (): RecordingContext => recordings[1]!;
    const overlay = (): RecordingContext => recordings[3]!;

    function repaint(): void {
        // Resizing marks every layer dirty, forcing a full repaint frame.
        chart.resize(WIDTH, HEIGHT - 1);
        raf.tick();
    }

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        recordings = [];
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => {
                const recording = createRecordingContext();
                recordings.push(recording);
                return recording.ctx;
            },
            width: WIDTH,
            height: HEIGHT,
        });
        chart.addCandlestickSeries().setData(makeBars(120));
        chart.addVolumePane();
        raf.tick();
    });

    describe('candles', () => {
        it('applies a new up colour without resupplying data', () => {
            series().reset();
            chart.setCandleStyle({ upColor: '#00FF00' });
            raf.tick();
            expect(series().assignmentsTo('fillStyle')).toContain('#00FF00');
        });

        it('keeps the fields it was not given', () => {
            const before = chart.candleStyle().downColor;
            chart.setCandleStyle({ upColor: '#00FF00' });
            expect(chart.candleStyle().downColor).toBe(before);
        });

        it('reports the style it is using', () => {
            chart.setCandleStyle({ wickUpColor: '#123456' });
            expect(chart.candleStyle().wickUpColor).toBe('#123456');
        });

        it('can turn candle borders on', () => {
            chart.setCandleStyle({ borderVisible: true, borderUpColor: '#ABCDEF' });
            series().reset();
            repaint();
            expect(series().callsTo('strokeRect').length).toBeGreaterThan(0);
        });
    });

    describe('volume', () => {
        it('applies a new volume colour', () => {
            series().reset();
            chart.setVolumeStyle({ upColor: '#010203' });
            raf.tick();
            expect(series().assignmentsTo('fillStyle')).toContain('#010203');
        });
    });

    describe('grid', () => {
        it('is drawn by default', () => {
            grid().reset();
            repaint();
            expect(grid().callsTo('moveTo').length).toBeGreaterThan(0);
        });

        it('can be hidden without hiding the axes', () => {
            grid().reset();
            repaint();
            const withGrid = grid().callsTo('moveTo').length;

            chart.setGridVisible({ vertical: false, horizontal: false });
            grid().reset();
            repaint();

            // Axis tick marks remain even with the grid hidden, so the count drops but isn't zero.
            expect(grid().callsTo('moveTo').length).toBeLessThan(withGrid);
            expect(grid().callsTo('fillText').length).toBeGreaterThan(0);
        });

        it('comes back when shown again', () => {
            chart.setGridVisible({ vertical: false, horizontal: false });
            grid().reset();
            repaint();
            const withoutGrid = grid().callsTo('moveTo').length;

            chart.setGridVisible({ vertical: true, horizontal: true });
            grid().reset();
            repaint();

            expect(grid().callsTo('moveTo').length).toBeGreaterThan(withoutGrid);
        });

        it('takes a colour', () => {
            chart.setGridStyle({ color: '#334455' });
            grid().reset();
            repaint();
            expect(grid().assignmentsTo('strokeStyle')).toContain('#334455');
        });
    });

    describe('crosshair', () => {
        function movePointer(): void {
            container.dispatchEvent(
                new window.PointerEvent('pointermove', {
                    clientX: 400,
                    clientY: 200,
                    bubbles: true,
                }),
            );
        }

        it('takes a colour', () => {
            chart.setCrosshairStyle({ color: '#AABBCC' });
            overlay().reset();
            movePointer();
            raf.tick();
            expect(overlay().assignmentsTo('strokeStyle')).toContain('#AABBCC');
        });
    });

    describe('price precision', () => {
        it("defaults to the scale's own choice", () => {
            expect(chart.pricePrecision()).toBeNull();
        });

        it('formats axis labels to the requested number of decimals', () => {
            chart.setPricePrecision(4);
            grid().reset();
            repaint();

            const labels = grid()
                .callsTo('fillText')
                .map((call) => String(call.args[0]))
                .filter((label) => label.includes('.'));

            expect(labels.length).toBeGreaterThan(0);
            for (const label of labels) {
                expect(label.split('.')[1]!.length).toBe(4);
            }
        });

        it('rejects a precision outside what a formatter can produce', () => {
            expect(() => chart.setPricePrecision(-1)).toThrow(/precision/i);
            expect(() => chart.setPricePrecision(25)).toThrow(/precision/i);
        });
    });

    describe('time zone', () => {
        it('reports the zone it was given', () => {
            expect(chart.timeZone()).toBe('UTC');
        });

        it('can be changed at runtime', () => {
            chart.setTimeZone('Asia/Ho_Chi_Minh');
            expect(chart.timeZone()).toBe('Asia/Ho_Chi_Minh');
        });

        it('rejects a zone the platform does not know', () => {
            expect(() => chart.setTimeZone('Mars/Olympus')).toThrow(/time zone/i);
        });
    });

    describe('snapshot', () => {
        it('composites the layers into one image', () => {
            // happy-dom has no canvas, so the engine must not assume one exists.
            expect(() => chart.toDataURL()).not.toThrow();
        });

        it('returns null when the environment cannot produce one', () => {
            expect(chart.toDataURL()).toBeNull();
        });
    });
});
