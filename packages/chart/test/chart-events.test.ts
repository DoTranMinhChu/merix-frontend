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

describe('corporate events', () => {
    let raf: FakeRaf;
    let recordings: RecordingContext[];
    let chart: IChart;

    /** Dấu sự kiện nằm ở lớp series. */
    const overlay = (): RecordingContext => recordings[1]!;

    function markersFor(label: string): number[] {
        return overlay()
            .callsTo('fillText')
            .filter((call) => call.args[0] === label)
            .map((call) => call.args[1] as number);
    }

    /** Đổi cỡ đánh dấu bẩn mọi lớp. */
    function repaint(): void {
        chart.resize(WIDTH, HEIGHT - 1);
        raf.tick();
    }

    beforeEach(() => {
        const container = document.createElement('div');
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
        chart.addCandlestickSeries().setData(makeBars(200));
        raf.tick();
    });

    it('draws nothing when the chart has not been told about any', () => {
        overlay().reset();
        repaint();

        expect(markersFor('D')).toEqual([]);
    });

    it('draws a marker at the bar the event happened on', () => {
        const bars = chart.bars();
        chart.setEvents([{ time: bars[180]!.time, label: 'D', color: '#22c55e' }]);
        overlay().reset();
        repaint();

        expect(markersFor('D').length).toBe(1);
    });

    it('leaves out an event from before the history it has', () => {
        // Sự kiện trước nến đầu không có nến để vẽ.
        chart.setEvents([
            { time: chart.bars()[0]!.time - 5_000_000_000, label: 'D', color: '#22c55e' },
        ]);
        overlay().reset();
        repaint();

        expect(markersFor('D')).toEqual([]);
    });

    it('moves the marker when the chart is scrolled', () => {
        chart.setEvents([{ time: chart.bars()[180]!.time, label: 'E', color: '#f59e0b' }]);
        overlay().reset();
        repaint();
        const before = markersFor('E');

        chart.timeScale().pan(60);
        overlay().reset();
        repaint();
        const after = markersFor('E');

        expect(before.length).toBe(1);
        expect(after.length).toBe(1);
        expect(after[0]).not.toBe(before[0]);
    });

    it('forgets them when it is told there are none', () => {
        chart.setEvents([{ time: chart.bars()[180]!.time, label: 'D', color: '#22c55e' }]);
        chart.setEvents([]);
        overlay().reset();
        repaint();

        expect(markersFor('D')).toEqual([]);
    });
});
