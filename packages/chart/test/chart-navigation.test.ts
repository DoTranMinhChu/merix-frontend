// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChart } from '../src/index.js';
import type { Bar, ChartDataSource, IChart } from '../src/index.js';
import { LONG_PRESS_MS } from '../src/interaction/gestures.js';
import { MIN_VISIBLE_BARS } from '../src/scales/time-scale.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
    type RecordingContext,
} from './helpers/recording-context.js';
import { ONE_DAY_MS, makeBars } from './helpers/fixtures.js';

const WIDTH = 1000;
const HEIGHT = 600;
const INITIAL = 220;
const PAGE = 300;
/** Every bar the source holds: six and a half years of daily bars. */
const ALL: readonly Bar[] = makeBars(2_400, { startTime: Date.UTC(2019, 0, 1) });

/**
 * Navigation through the chart's public surface (WP-06): going to a date or
 * a preset before the loaded history, Home and End, the reset, the clamp at
 * the data's ends, keyboard zoom and the crosshair a finger pinned.
 */
describe('chart navigation', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;
    let layers: Map<string, RecordingContext>;
    let requests: number;

    /** Answers at once with what is older than asked, as the generated feed does. */
    const source: ChartDataSource = {
        loadHistory: (request) => {
            requests += 1;
            const older = ALL.filter((bar) => bar.time < request.to);
            return Promise.resolve(older.slice(Math.max(0, older.length - request.count)));
        },
    };

    function finger(type: string, x: number, y: number): void {
        container.dispatchEvent(
            new window.PointerEvent(type, {
                clientX: x,
                clientY: y,
                pointerId: 1,
                pointerType: 'touch',
                bubbles: true,
            }),
        );
    }

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        requests = 0;
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        layers = new Map();
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: (canvas) => {
                const recorder = createRecordingContext();
                layers.set(canvas.dataset['layer'] ?? '', recorder);
                return recorder.ctx;
            },
            width: WIDTH,
            height: HEIGHT,
        });
        chart.addCandlestickSeries().setData(ALL.slice(-INITIAL));
        chart.resetTimeScale();
        raf.tick();
    });

    afterEach(() => {
        chart.destroy();
        vi.useRealTimers();
    });

    function attachSource(): void {
        chart.setDataSource(source, { instrumentId: 'VN30', timeframe: '1D' }, PAGE);
    }

    describe('detaching the history source', () => {
        it('pages nothing more once the source is set to null', async () => {
            attachSource();
            chart.setDataSource(null);
            const before = chart.bars().length;
            const result = await chart.goToTime(ALL[200]!.time);

            expect(chart.historyState()).toBeNull();
            expect(result.reached).toBe(false);
            expect(result.shortfall).toBe('detached');
            expect(chart.bars().length).toBe(before);
        });

        // Bỏ nguồn giữa chừng (phát lại, nạp lại): lệnh đang chờ trang không được đặt khung lên
        // nến mới, và không tải thêm trang nào.
        it('a preset or a jump waiting for history is dropped when the source is detached', async () => {
            attachSource();
            const preset = chart.applyRangePreset('5Y');
            const jump = chart.goToTime(ALL[100]!.time);
            chart.setDataSource(null);
            const asked = requests;
            const view = chart.timeScale().visibleLogicalRange();
            await Promise.all([preset, jump]);

            expect(chart.timeScale().visibleLogicalRange()).toEqual(view);
            expect(requests).toBe(asked);
        });
    });

    describe('going to a date (K-38)', () => {
        it('pages older history in until the date is held, then centres on it', async () => {
            attachSource();
            const target = ALL[200]!.time;
            const result = await chart.goToTime(target);

            expect(result.reached).toBe(true);
            const bars = chart.bars();
            const range = chart.timeScale().visibleLogicalRange();
            const centre = Math.round((range.from + range.to) / 2);
            expect(Math.abs(bars[centre]!.time - target)).toBeLessThanOrEqual(ONE_DAY_MS);
        });

        // Ngày không có phiên (nghỉ lễ): giữa khung là phiên liền trước, như thị trường hôm ấy, không
        // phải phiên sau đó (không nhìn trước).
        it('centres the session before a date that has none', async () => {
            attachSource();
            const target = ALL[200]!.time + ONE_DAY_MS / 2;
            const result = await chart.goToTime(target);

            expect(result.reached).toBe(true);
            const range = chart.timeScale().visibleLogicalRange();
            const centre = Math.round((range.from + range.to) / 2);
            expect(chart.bars()[centre]!.time).toBe(ALL[200]!.time);
        });

        it('centres the bar itself for a date that has one', async () => {
            attachSource();
            await chart.goToTime(ALL[200]!.time);
            const range = chart.timeScale().visibleLogicalRange();
            const centre = Math.round((range.from + range.to) / 2);
            expect(chart.bars()[centre]!.time).toBe(ALL[200]!.time);
        });

        it('goes to the first bar there is, and says so, for a date before all of it', async () => {
            attachSource();
            const result = await chart.goToTime(Date.UTC(1990, 0, 1));

            expect(result.reached).toBe(false);
            expect(result.earliest).toBe(ALL[0]!.time);
            // The first bar at the left edge, not centred over half a screen of nothing.
            const range = chart.timeScale().visibleLogicalRange();
            expect(Math.ceil(range.from) + 0).toBe(0);
            expect(range.from).toBeLessThan(0);
        });

        it('puts the newest bar at the right edge for a date at or after it', async () => {
            chart.timeScale().pan(-2_000);
            const result = await chart.goToTime(Date.UTC(2099, 0, 1));
            expect(result.reached).toBe(true);
            expect(chart.isAtRealtime()).toBe(true);
        });

        it("says why it fell short: no older data, or one jump's page limit", async () => {
            attachSource();
            expect((await chart.goToTime(Date.UTC(1990, 0, 1))).shortfall).toBe('exhausted');

            const endless: ChartDataSource = {
                loadHistory: (request) =>
                    Promise.resolve(
                        makeBars(request.count, {
                            startTime: request.to - request.count * ONE_DAY_MS,
                        }),
                    ),
            };
            chart.setDataSource(endless, { instrumentId: 'VN30', timeframe: '1D' }, PAGE);
            expect((await chart.goToTime(0)).shortfall).toBe('capped');

            const broken: ChartDataSource = {
                loadHistory: () => Promise.reject(new Error('down')),
            };
            chart.setDataSource(broken, { instrumentId: 'VN30', timeframe: '1D' }, PAGE);
            expect((await chart.goToTime(0)).shortfall).toBe('failed');
        });

        it('stops paging at the cap rather than walking an endless feed', async () => {
            const endless: ChartDataSource = {
                loadHistory: (request) => {
                    requests += 1;
                    return Promise.resolve(
                        makeBars(request.count, {
                            startTime: request.to - request.count * ONE_DAY_MS,
                        }),
                    );
                },
            };
            chart.setDataSource(endless, { instrumentId: 'VN30', timeframe: '1D' }, PAGE);
            const before = requests;
            await chart.goToTime(0);
            // Twenty pages, and at most the one the landing view asks for itself.
            expect(requests - before).toBeLessThanOrEqual(21);
        });
    });

    describe('two jumps at once', () => {
        it("lands where the later one asked, however slow the earlier one's history", async () => {
            attachSource();
            const slow = chart.goToTime(ALL[100]!.time);
            chart.scrollToRealtime();
            await slow;
            expect(chart.isAtRealtime()).toBe(true);
        });
    });

    describe('restoring a saved view', () => {
        it('says whether the saved viewport could be put back', () => {
            chart.timeScale().pan(-300);
            const saved = chart.saveState();
            expect(chart.loadState(saved)).toBe(true);
            expect(chart.loadState(saved, { viewport: false })).toBe(false);
        });
    });

    describe('range presets (K-37)', () => {
        it('pages until the span is covered and frames it to the newest bar', async () => {
            attachSource();
            const result = await chart.applyRangePreset('5Y');

            expect(result.reached).toBe(true);
            const bars = chart.bars();
            const range = chart.timeScale().visibleLogicalRange();
            const first = bars[Math.ceil(range.from)]!.time;
            const last = bars[Math.min(bars.length - 1, Math.floor(range.to))]!.time;
            expect(last).toBe(bars.at(-1)!.time);
            expect(last - first).toBeGreaterThanOrEqual(4.9 * 365 * ONE_DAY_MS);
        });

        it('anchors a span too short for the spacing limits at the right edge', async () => {
            // Five daily bars cannot fill 1000px at 120px a bar: the newest stays.
            await chart.applyRangePreset('5D');
            const range = chart.timeScale().visibleLogicalRange();
            expect(range.to).toBeGreaterThanOrEqual(INITIAL - 1);
            // The newest bar, then at most the right margin: never the left-anchored
            // frame that left a third of the chart empty.
            expect(range.to).toBeLessThanOrEqual(INITIAL - 1 + 5);
        });
    });

    describe('Home, End and the reset (K-34)', () => {
        it('Home loads the whole history and shows its first bar at the left, zoom unchanged', async () => {
            attachSource();
            const spacing = chart.timeScale().barSpacing();
            await chart.scrollToStart();

            expect(chart.bars()[0]!.time).toBe(ALL[0]!.time);
            expect(Math.ceil(chart.timeScale().visibleLogicalRange().from) + 0).toBe(0);
            expect(chart.timeScale().barSpacing()).toBeCloseTo(spacing, 6);
        });

        it('End brings the newest bar back to the right edge, with the margin', () => {
            chart.timeScale().pan(-3_000);
            expect(chart.isAtRealtime()).toBe(false);
            chart.scrollToRealtime();
            expect(chart.isAtRealtime()).toBe(true);
            expect(chart.timeScale().visibleLogicalRange().to).toBeCloseTo(INITIAL - 1 + 5, 6);
        });

        it('reset keeps the scale mode and opens at the default spacing', () => {
            chart.setPriceScaleMode('logarithmic');
            chart.timeScale().zoom(500, 3);
            chart.resetViewport();
            expect(chart.priceScaleMode()).toBe('logarithmic');
            expect(chart.timeScale().barSpacing()).toBeCloseTo(6, 6);
            expect(chart.isAtRealtime()).toBe(true);
        });
    });

    describe('the right margin (K-49)', () => {
        it('is kept after the newest bar, and can be changed', () => {
            chart.setRightMargin(12);
            chart.scrollToRealtime();
            expect(chart.timeScale().visibleLogicalRange().to).toBeCloseTo(INITIAL - 1 + 12, 6);
            expect(chart.display().rightMargin).toBe(12);
        });

        it('is saved with the chart and comes back', () => {
            chart.setRightMargin(9);
            chart.setSessionBreaks(true);
            chart.setPreviousCloseLine(false);
            const saved = chart.saveState();
            chart.setRightMargin(5);
            chart.setSessionBreaks(false);
            chart.setPreviousCloseLine(true);
            chart.loadState(saved);
            expect(chart.display()).toMatchObject({
                rightMargin: 9,
                sessionBreaks: true,
                previousCloseLine: false,
            });
        });
    });

    describe('keyboard zoom (K-46)', () => {
        it('holds the right edge at the newest bar', () => {
            const before = chart.timeScale().visibleLogicalRange();
            chart.zoomBy(0.8);
            const after = chart.timeScale().visibleLogicalRange();
            expect(after.to).toBeCloseTo(before.to, 6);
            expect(after.to - after.from).toBeLessThan(before.to - before.from);
            expect(chart.isAtRealtime()).toBe(true);
        });

        it('zooms about the centre back in history', () => {
            chart.timeScale().setVisibleLogicalRange({ from: 50, to: 150 });
            chart.zoomBy(0.8);
            const after = chart.timeScale().visibleLogicalRange();
            expect((after.from + after.to) / 2).toBeCloseTo(100, 6);
        });
    });

    describe('wheel zoom', () => {
        it('holds the right edge while the newest bar is in view, so it stays there', () => {
            const before = chart.timeScale().visibleLogicalRange();
            container.dispatchEvent(
                new window.WheelEvent('wheel', {
                    clientX: 300,
                    clientY: 300,
                    deltaY: 200,
                    bubbles: true,
                }),
            );
            const after = chart.timeScale().visibleLogicalRange();
            expect(after.to).toBeCloseTo(before.to, 6);
            expect(after.to - after.from).toBeGreaterThan(before.to - before.from);
            expect(chart.isAtRealtime()).toBe(true);
        });
    });

    describe('the ends of the data (K-35, C3)', () => {
        it('a pan into the future stops with five bars still on screen', () => {
            for (let drag = 0; drag < 6; drag += 1) chart.timeScale().pan(600);
            expect(chart.timeScale().visibleLogicalRange().from).toBeCloseTo(
                INITIAL - MIN_VISIBLE_BARS,
                6,
            );
            expect(chart.isAtRealtime()).toBe(false);
        });

        it('a glide stops where the data ends instead of spinning against it', () => {
            // A hard flick toward the future from close to it.
            chart.timeScale().pan(600);
            finger('pointerdown', 700, 300);
            for (let step = 1; step <= 8; step += 1) finger('pointermove', 700 - step * 60, 300);
            finger('pointerup', 220, 300);
            for (let frame = 0; frame < 200 && raf.pending() > 0; frame += 1) raf.tick(16);

            expect(raf.pending()).toBe(0);
            expect(chart.timeScale().visibleLogicalRange().from).toBeLessThanOrEqual(
                INITIAL - MIN_VISIBLE_BARS + 1e-6,
            );
        });
    });

    describe('a pinned crosshair (C1, C2)', () => {
        function pinAt(x: number, y: number): void {
            finger('pointerdown', x, y);
            vi.advanceTimersByTime(LONG_PRESS_MS);
            finger('pointerup', x, y);
            raf.tick();
        }

        it('left past the newest bar, moves with the chart rather than staying on screen', () => {
            // The empty margin after the newest bar.
            const x = chart.timeScale().indexToX(INITIAL + 1);
            pinAt(x, 300);
            const pins = vi.fn();
            chart.subscribeCrosshairPin(pins);

            chart.timeScale().pan(-120);
            raf.tick();
            const moved = pins.mock.lastCall?.[0] as { x: number; index: number } | undefined;
            expect(moved?.index).toBe(INITIAL + 1);
            expect(moved!.x).toBeCloseTo(chart.timeScale().indexToX(INITIAL + 1), 6);
        });

        it('goes when the host goes to the newest bar or resets the view', () => {
            const pins = vi.fn();
            chart.subscribeCrosshairPin(pins);
            pinAt(400, 300);
            expect(pins).toHaveBeenLastCalledWith(expect.objectContaining({ paneId: 'main' }));

            chart.scrollToRealtime();
            expect(pins).toHaveBeenLastCalledWith(null);

            pinAt(400, 300);
            chart.resetViewport();
            expect(pins).toHaveBeenLastCalledWith(null);
        });

        it('draws no axis labels once its bar has scrolled off the plot', () => {
            pinAt(400, 300);
            const overlay = layers.get('overlay')!;
            overlay.reset();
            chart.timeScale().pan(-2_000);
            raf.tick();
            expect(overlay.callsTo('fillText')).toEqual([]);
            expect(overlay.callsTo('fillRect').length + overlay.callsTo('roundRect').length).toBe(
                0,
            );
        });
    });

    describe('the crosshair magnet (K-49)', () => {
        it("snaps the price to the nearest of the bar's open, high, low and close", () => {
            chart.setCrosshairMagnet(true);
            const positions: { price: number; index: number }[] = [];
            chart.subscribeCrosshairMove((position) => {
                if (position !== null) positions.push(position);
            });
            container.dispatchEvent(
                new window.PointerEvent('pointermove', {
                    clientX: 400,
                    clientY: 250,
                    pointerId: 1,
                    pointerType: 'mouse',
                    bubbles: true,
                }),
            );
            const seen = positions.at(-1)!;
            const bar = chart.bars()[seen.index]!;
            expect([bar.open, bar.high, bar.low, bar.close]).toContain(seen.price);
        });
    });
});
