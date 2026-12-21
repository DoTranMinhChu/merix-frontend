// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/index.js';
import type { ChartDataSource, IChart } from '../src/index.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
} from './helpers/recording-context.js';
import { ONE_DAY_MS, makeBars } from './helpers/fixtures.js';

const WIDTH = 1000;
const HEIGHT = 600;
const INITIAL = 220;
const PAGE = 300;

describe('history loading versus indicator alignment', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;

    /** Bars strictly older than the request, as a real provider would return. */
    const source: ChartDataSource = {
        loadHistory: (request) =>
            Promise.resolve(
                makeBars(request.count, {
                    startTime: request.to - request.count * ONE_DAY_MS,
                    seed: 99,
                }),
            ),
    };

    async function settle(): Promise<void> {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        raf.tick();
    }

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => createRecordingContext().ctx,
            width: WIDTH,
            height: HEIGHT,
        });
        chart.addCandlestickSeries().setData(makeBars(INITIAL));
        raf.tick();
    });

    it('exposes the bars it currently holds', () => {
        expect(chart.bars()).toHaveLength(INITIAL);
    });

    it('notifies the application when history is prepended', async () => {
        let notifications = 0;
        chart.subscribeDataChange(() => {
            notifications += 1;
        });

        chart.setDataSource(source, { instrumentId: 'VN30', timeframe: '1D' }, PAGE);
        await settle();

        expect(notifications).toBeGreaterThan(0);
    });

    it('bars() grows to include the prepended page', async () => {
        chart.setDataSource(source, { instrumentId: 'VN30', timeframe: '1D' }, PAGE);
        await settle();

        expect(chart.bars()).toHaveLength(INITIAL + PAGE);
    });

    it('notifies on setData, so the application can compute against new data', () => {
        let notifications = 0;
        chart.subscribeDataChange(() => {
            notifications += 1;
        });

        chart.addCandlestickSeries().setData(makeBars(50));
        expect(notifications).toBeGreaterThan(0);
    });

    it('notifies on update, so a forming bar reaches the application', () => {
        let notifications = 0;
        const series = chart.addCandlestickSeries();
        chart.subscribeDataChange(() => {
            notifications += 1;
        });

        const last = chart.bars().at(-1)!;
        series.update({ ...last, close: last.high });
        expect(notifications).toBe(1);
    });

    it('stops notifying once unsubscribed', () => {
        let notifications = 0;
        const dispose = chart.subscribeDataChange(() => {
            notifications += 1;
        });
        dispose();

        chart.addCandlestickSeries().setData(makeBars(50));
        expect(notifications).toBe(0);
    });

    it('the visible window moves to keep the same bars on screen', async () => {
        const before = chart.timeScale().visibleLogicalRange();
        chart.setDataSource(source, { instrumentId: 'VN30', timeframe: '1D' }, PAGE);
        await settle();

        const after = chart.timeScale().visibleLogicalRange();
        expect(after.from).toBeCloseTo(before.from + PAGE, 6);
    });

    it('an indicator recomputed from bars() stays aligned after history loads', async () => {
        const line = chart.addLineSeries();
        const pane = chart.addPane('osc', 0.25);
        void pane;
        const paneLine = chart.addLineSeries({ paneId: 'osc' });

        const recompute = (): void => {
            const bars = chart.bars();
            line.setPoints(bars.map((bar, index) => ({ index, value: bar.close })));
            paneLine.setPoints(bars.map((_bar, index) => ({ index, value: index % 100 })));
        };

        chart.subscribeDataChange(recompute);
        recompute();

        chart.setDataSource(source, { instrumentId: 'VN30', timeframe: '1D' }, PAGE);
        await settle();

        // The pane autoscales from the values inside the visible window.
        const range = chart.paneScale('osc')!.visibleRange();
        expect(range.max - range.min).toBeGreaterThan(1);
        expect(range.max).toBeGreaterThan(1);
    });
});
