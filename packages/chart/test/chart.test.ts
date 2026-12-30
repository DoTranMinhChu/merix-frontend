// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart } from '../src/core/chart.js';
import type { Bar } from '../src/types.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
    type RecordingContext,
} from './helpers/recording-context.js';
import { ONE_DAY_MS, makeBars } from './helpers/fixtures.js';

const WIDTH = 1000;
const HEIGHT = 600;

describe('createChart', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let recordings: RecordingContext[];
    let chart: IChart;

    function makeChart(width = WIDTH, height = HEIGHT): IChart {
        recordings = [];
        return createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => {
                const recording = createRecordingContext();
                recordings.push(recording);
                return recording.ctx;
            },
            width,
            height,
        });
    }

    /** The series layer is the second of grid, series, overlay. */
    function seriesLayer(): RecordingContext {
        return recordings[1]!;
    }

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        chart = makeChart();
    });

    describe('rendering', () => {
        it('renders a frame after setData', () => {
            const series = chart.addCandlestickSeries();
            series.setData(makeBars(100));
            raf.tick();

            expect(seriesLayer().callsTo('fillRect').length).toBeGreaterThan(0);
        });

        it('does not draw before a frame fires', () => {
            const series = chart.addCandlestickSeries();
            series.setData(makeBars(100));

            expect(seriesLayer().callsTo('fillRect')).toHaveLength(0);
        });

        it('coalesces several data changes into one frame', () => {
            const series = chart.addCandlestickSeries();
            series.setData(makeBars(100));
            series.setData(makeBars(120));
            raf.tick();

            expect(raf.pending()).toBe(0);
        });

        it('draws a volume pane once one is added', () => {
            const series = chart.addCandlestickSeries();
            chart.addVolumePane();
            series.setData(makeBars(100));
            raf.tick();

            // Candles plus volume bars both land on the series layer.
            expect(seriesLayer().callsTo('fillRect').length).toBeGreaterThan(100);
        });

        it('draws axes on the grid layer', () => {
            const series = chart.addCandlestickSeries();
            series.setData(makeBars(100));
            raf.tick();

            expect(recordings[0]!.callsTo('fillText').length).toBeGreaterThan(0);
        });
    });

    describe('append versus update', () => {
        let series: ReturnType<IChart['addCandlestickSeries']>;
        let bars: Bar[];
        let baseline: number;

        /** Candles drawn by the frame the caller's own change scheduled. */
        function drawnCandles(): number {
            raf.tick();
            return seriesLayer().callsTo('fillRect').length;
        }

        beforeEach(() => {
            series = chart.addCandlestickSeries();
            bars = makeBars(100);
            series.setData(bars);
            // The last price line also fills a rectangle on this layer, so it is
            // turned off to keep body counts exact.
            chart.setLastPriceLine(false);
            seriesLayer().reset();
            baseline = drawnCandles();
            seriesLayer().reset();
        });

        it('draws every bar of the series once', () => {
            expect(baseline).toBe(100);
        });

        it('update on the last bar replaces it rather than appending', () => {
            const last = bars[99]!;
            series.update({ ...last, close: last.high, isClosed: false });
            expect(drawnCandles()).toBe(baseline);
        });

        it('update with a newer timestamp appends one bar', () => {
            const last = bars[99]!;
            series.update({ ...last, time: last.time + ONE_DAY_MS });
            expect(drawnCandles()).toBe(baseline + 1);
        });

        it('update with an older timestamp is rejected', () => {
            const last = bars[99]!;
            expect(() => series.update({ ...last, time: last.time - ONE_DAY_MS })).toThrow();
        });

        it('update schedules a redraw', () => {
            raf.tick();
            const last = bars[99]!;
            series.update({ ...last, close: last.high });
            expect(raf.pending()).toBe(1);
        });

        it('barAt and barCount read the held bars without copying them', () => {
            const copy = vi.spyOn(Array.prototype, 'slice');
            try {
                expect(chart.barCount()).toBe(100);
                expect(chart.barAt(0)).toEqual(bars[0]);
                expect(chart.barAt(99)).toEqual(bars[99]);
                expect(chart.barAt(100)).toBeUndefined();
                expect(chart.barAt(-1)).toBeUndefined();
                expect(copy).not.toHaveBeenCalled();
            } finally {
                copy.mockRestore();
            }
            // Theo kịp nến nối thêm, như `bars()`.
            const next = { ...bars[99]!, time: bars[99]!.time + ONE_DAY_MS };
            series.update(next);
            expect(chart.barCount()).toBe(101);
            expect(chart.barAt(100)).toEqual(next);
            expect(chart.barAt(100)).toEqual(chart.bars()[100]);
        });
    });

    describe('resize', () => {
        it('redraws every layer', () => {
            const series = chart.addCandlestickSeries();
            series.setData(makeBars(100));
            raf.tick();
            for (const recording of recordings) recording.reset();

            chart.resize(800, 400);
            raf.tick();

            for (const recording of recordings) {
                expect(recording.calls.length).toBeGreaterThan(0);
            }
        });

        it('keeps the logical range across a resize to zero and back', () => {
            const series = chart.addCandlestickSeries();
            series.setData(makeBars(100));
            chart.timeScale().setVisibleLogicalRange({ from: 20, to: 60 });
            const before = chart.timeScale().visibleLogicalRange();

            chart.resize(0, 0);
            chart.resize(WIDTH, HEIGHT);

            expect(chart.timeScale().visibleLogicalRange()).toEqual(before);
        });

        it('does not throw when the container is 0x0', () => {
            expect(() => {
                const tiny = makeChart(0, 0);
                tiny.addCandlestickSeries().setData(makeBars(10));
                raf.tick();
                tiny.destroy();
            }).not.toThrow();
        });

        it('draws nothing into a 0x0 chart', () => {
            const tiny = makeChart(0, 0);
            tiny.addCandlestickSeries().setData(makeBars(10));
            raf.tick();
            expect(recordings[1]!.callsTo('fillRect')).toHaveLength(0);
            tiny.destroy();
        });
    });

    describe('crosshair painting', () => {
        /** grid, series, drawings, overlay — the overlay is created last. */
        function overlayLayer(): RecordingContext {
            return recordings[3]!;
        }

        function movePointer(clientX: number, clientY: number): void {
            container.dispatchEvent(
                new window.PointerEvent('pointermove', { clientX, clientY, bubbles: true }),
            );
        }

        beforeEach(() => {
            chart.addCandlestickSeries().setData(makeBars(100));
            raf.tick();
        });

        it('schedules a frame when the pointer moves', () => {
            expect(raf.pending()).toBe(0);
            movePointer(300, 150);
            expect(raf.pending()).toBe(1);
        });

        it('draws the crosshair on the overlay after a pointer move', () => {
            overlayLayer().reset();
            movePointer(300, 150);
            raf.tick();

            expect(overlayLayer().callsTo('moveTo').length).toBeGreaterThan(0);
            expect(overlayLayer().callsTo('lineTo').length).toBeGreaterThan(0);
        });

        it('erases the crosshair when the pointer leaves', () => {
            movePointer(300, 150);
            raf.tick();
            overlayLayer().reset();

            container.dispatchEvent(new window.PointerEvent('pointerleave', { bubbles: true }));
            raf.tick();

            expect(overlayLayer().callsTo('clearRect').length).toBeGreaterThan(0);
            expect(overlayLayer().callsTo('moveTo')).toHaveLength(0);
        });

        it('does not repaint the series layer while only the pointer moves', () => {
            const series = seriesLayer();
            series.reset();
            movePointer(300, 150);
            raf.tick();

            expect(series.callsTo('fillRect')).toHaveLength(0);
        });
    });

    describe('crosshair subscription', () => {
        it('notifies subscribers when the pointer moves', () => {
            chart.addCandlestickSeries().setData(makeBars(100));
            raf.tick();

            const seen = vi.fn();
            chart.subscribeCrosshairMove(seen);
            container.dispatchEvent(
                new window.PointerEvent('pointermove', {
                    clientX: 300,
                    clientY: 150,
                    bubbles: true,
                }),
            );

            expect(seen).toHaveBeenCalled();
        });

        it('stops notifying once unsubscribed', () => {
            chart.addCandlestickSeries().setData(makeBars(100));
            const seen = vi.fn();
            chart.subscribeCrosshairMove(seen)();

            container.dispatchEvent(
                new window.PointerEvent('pointermove', {
                    clientX: 300,
                    clientY: 150,
                    bubbles: true,
                }),
            );

            expect(seen).not.toHaveBeenCalled();
        });
    });

    describe('lifecycle', () => {
        it('destroy removes every canvas', () => {
            chart.destroy();
            expect(container.querySelectorAll('canvas')).toHaveLength(0);
        });

        it('destroy cancels a pending frame', () => {
            chart.addCandlestickSeries().setData(makeBars(100));
            chart.destroy();
            expect(raf.pending()).toBe(0);
        });

        it('destroy detaches pointer listeners', () => {
            const removed = vi.spyOn(container, 'removeEventListener');
            chart.destroy();
            expect(removed).toHaveBeenCalled();
        });

        it('calling destroy twice is safe', () => {
            chart.destroy();
            expect(() => chart.destroy()).not.toThrow();
        });

        it('drawing after destroy does nothing', () => {
            const series = chart.addCandlestickSeries();
            chart.destroy();
            expect(() => series.setData(makeBars(10))).not.toThrow();
        });
    });

    describe('options', () => {
        it('defaults to locale en', () => {
            expect(chart.locale()).toBe('en');
        });

        it('accepts a vi locale', () => {
            const vi = createChart(container, {
                requestFrame: raf.request,
                cancelFrame: raf.cancel,
                contextFactory: () => createRecordingContext().ctx,
                locale: 'vi',
                width: WIDTH,
                height: HEIGHT,
            });
            expect(vi.locale()).toBe('vi');
            vi.destroy();
        });

        it('defaults to the dark theme', () => {
            expect(chart.theme()).toBe('dark');
        });

        it('exposes the main price scale', () => {
            expect(chart.priceScale().visibleRange()).toBeDefined();
        });
    });
});

describe('public barrel', () => {
    it('exports exactly the documented runtime names', async () => {
        const api = await import('../src/index.js');
        // levelsFor and hasLevels let a host show the level set a drawing inherits;
        // priceDecimals lets it print a price the way the axis does.
        // LINE_OPTION_KINDS and TEXT_ALONG name the line options a properties
        // panel offers; isVariableAnchorKind says which tools need a Done (WP-11).
        // TEXT_KINDS names the notes a host lets the reader type into (WP-12).
        // PROFILE_ROWS bounds a volume profile's rows field (WP-22), PROFILE_VALUE_AREA
        // an FRVP's value area; profileColors is a profile's colours per theme (WP-25).
        // KIND_STYLES is the look a kind is made with, isStrokeKind the tools
        // drawn in one drag with no Done (WP-23).
        // DRAWING_KINDS và readDrawings cho host đọc tài liệu hình vẽ (1c).
        // INDICATOR_HEIGHT_RATIO, VOLUME_HEIGHT_RATIO: chiều cao mặc định của khung con, để host
        // trả khung về đúng mức của engine khi bỏ chiều cao đã lưu (1d).
        // DEFAULT_LINE_STYLE: bề dày đường engine vẽ khi không ai đặt, để hộp cài đặt chỉ báo
        // hiện đúng nút đang chọn (1d).
        // themeStyles: màu của từng nền, cho ô màu mặc định của các hộp cài đặt; numberFormat: một
        // cách viết số cho cả biểu đồ và phần còn lại của trang.
        expect(Object.keys(api).sort()).toEqual([
            'CROSSHAIR_MODES',
            'DEFAULT_LINE_STYLE',
            'DRAWING_KINDS',
            'INDICATOR_HEIGHT_RATIO',
            'KIND_STYLES',
            'LINE_OPTION_KINDS',
            'MARKER_SHAPES',
            'MIN_VISIBLE_BARS',
            'PLOT_SHAPES',
            'PRICE_AXIS_PLACEMENTS',
            'PRICE_SCALE_MODES',
            'PROFILE_ROWS',
            'PROFILE_VALUE_AREA',
            'SchemaError',
            'TEXT_ALONG',
            'TEXT_KINDS',
            'TIME_RANGE_PRESETS',
            'VOLUME_HEIGHT_RATIO',
            'createChart',
            'hasLevels',
            'isStrokeKind',
            'isVariableAnchorKind',
            'levelsFor',
            'numberFormat',
            'priceDecimals',
            'profileColors',
            'readDrawings',
            'themeStyles',
        ]);
    });
});
