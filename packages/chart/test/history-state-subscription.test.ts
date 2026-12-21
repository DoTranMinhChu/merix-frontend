// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/index.js';
import type { ChartDataSource, HistoryState, IChart } from '../src/index.js';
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

describe('history state subscription', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;
    let seen: HistoryState[];
    let release: (bars: readonly { time: number }[]) => void;
    let fail: (error: Error) => void;

    /** A source nothing answers until the test says so. */
    const source: ChartDataSource = {
        loadHistory: (request) =>
            new Promise((resolve, reject) => {
                release = () =>
                    resolve(
                        makeBars(request.count, {
                            startTime: request.to - request.count * ONE_DAY_MS,
                            seed: 7,
                        }),
                    );
                fail = reject;
            }),
    };

    async function settle(): Promise<void> {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        raf.tick();
    }

    beforeEach(async () => {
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

        seen = [];
        chart.subscribeHistoryState((state) => seen.push(state));
        chart.setDataSource(source, { instrumentId: 'VN30', timeframe: '1D' }, PAGE);
        await settle();
    });

    it('reports that a page is loading while it is still in flight', () => {
        expect(seen.some((state) => state.loading)).toBe(true);
        expect(chart.historyState()?.loading).toBe(true);
    });

    it('reports the end of the load', async () => {
        release([]);
        await settle();
        expect(seen.at(-1)?.loading).toBe(false);
        expect(chart.historyState()?.loading).toBe(false);
    });

    it('reports a failure without waiting for a poll', async () => {
        fail(new Error('provider down'));
        await settle();
        expect(seen.at(-1)?.error).not.toBeNull();
    });

    it('stops reporting once the listener unsubscribes', async () => {
        const late: HistoryState[] = [];
        const stop = chart.subscribeHistoryState((state) => late.push(state));
        stop();

        const before = seen.length;
        release([]);
        await settle();

        expect(seen.length).toBeGreaterThan(before);
        expect(late).toEqual([]);
    });
});
