// @vitest-environment happy-dom
//
// Volume is a layer like any other: the first thing in a pane it fills the
// pane with its own axis; joined onto another pane it stands on that pane's
// floor on a hidden scale.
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

const STYLE = { upColor: '#00aa00', downColor: '#aa0000' };

describe('volume layers', () => {
    let chart: IChart;
    let raf: FakeRaf;
    let rec: RecordingContext;
    const bars = makeBars(60).map((bar) => ({ ...bar, volume: 100_000_000 }));

    beforeEach(() => {
        const container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        rec = createRecordingContext();
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => rec.ctx,
            width: 1000,
            height: 600,
        });
        chart.addCandlestickSeries().setData(bars);
        raf.tick();
    });

    /** Every filled rectangle drawn in one of the volume colours, as [y, bottom]. */
    function volumeBars(): [number, number][] {
        const found: [number, number][] = [];
        let fill: unknown = null;
        for (const call of rec.calls) {
            if (call.method === 'set:fillStyle') fill = call.args[0];
            if (call.method !== 'fillRect') continue;
            if (fill !== STYLE.upColor && fill !== STYLE.downColor) continue;
            const [, y, , height] = call.args as number[];
            found.push([y!, y! + height!]);
        }
        return found;
    }

    function axisTexts(paneId: string): string[] {
        const rect = chart.paneRect(paneId);
        return rec
            .callsTo('fillText')
            .filter((call) => {
                const y = call.args[2] as number;
                const x = call.args[1] as number;
                return y >= rect.y && y <= rect.y + rect.height && x >= rect.x + rect.width;
            })
            .map((call) => String(call.args[0]));
    }

    it('a base volume layer fills its pane with its own axis', () => {
        chart.addPane('v', 0.3);
        chart.addVolumeLayer({ paneId: 'v', mode: 'base', style: STYLE });
        rec.reset();
        raf.tick();

        expect(axisTexts('v').some((text) => text.includes('M'))).toBe(true);
        expect(chart.paneScale('v')!.visibleRange().min).toBe(0);
        expect(chart.paneScale('v')!.visibleRange().max).toBe(100_000_000);
        const rect = chart.paneRect('v');
        const floor = Math.max(...volumeBars().map(([, bottom]) => bottom));
        expect(floor).toBeCloseTo(rect.y + rect.height, 6);
    });

    it('an overlay volume layer stands on the floor of an indicator pane', () => {
        chart.addPane('rsi', 0.3);
        rec.reset();
        raf.tick();
        const before = axisTexts('rsi');
        const rangeBefore = chart.paneScale('rsi')!.visibleRange();

        chart.addVolumeLayer({ paneId: 'rsi', mode: 'overlay', style: STYLE });
        rec.reset();
        raf.tick();

        const rect = chart.paneRect('rsi');
        const drawn = volumeBars();
        expect(drawn.length).toBeGreaterThan(0);
        for (const [top, bottom] of drawn) {
            expect(top).toBeGreaterThanOrEqual(rect.y + rect.height * 0.8 - 1e-6);
            expect(bottom).toBeLessThanOrEqual(rect.y + rect.height + 1e-6);
        }
        expect(axisTexts('rsi')).toEqual(before);
        expect(chart.paneScale('rsi')!.visibleRange()).toEqual(rangeBefore);
    });

    it('addVolumePane still adds a separate pane', () => {
        chart.addVolumePane(STYLE);
        raf.tick();
        expect(chart.panes().map((pane) => pane.id)).toEqual(['main', 'volume']);
        expect(chart.paneScale('volume')!.visibleRange().min).toBe(0);
    });

    it('removing the pane removes the layer', () => {
        chart.addPane('v', 0.3);
        chart.addVolumeLayer({ paneId: 'v', mode: 'base', style: STYLE });
        raf.tick();
        chart.removePane('v');
        rec.reset();
        raf.tick();
        expect(volumeBars()).toHaveLength(0);
    });

    it('remove() stops drawing it and gives the pane its margins back', () => {
        chart.addPane('v', 0.3);
        const layer = chart.addVolumeLayer({ paneId: 'v', mode: 'base', style: STYLE });
        raf.tick();
        layer.remove();
        rec.reset();
        raf.tick();
        expect(volumeBars()).toHaveLength(0);
        const scale = chart.paneScale('v')!;
        expect(scale.priceToY(scale.visibleRange().min)).toBeLessThan(chart.paneRect('v').height);
    });

    it('a price layer joined onto a base volume pane shares the axis (union of ranges)', () => {
        chart.addPane('v', 0.3);
        chart.addVolumeLayer({ paneId: 'v', mode: 'base', style: STYLE });
        chart.addPriceLayer({ paneId: 'v' });
        raf.tick();
        const range = chart.paneScale('v')!.visibleRange();
        expect(range.min).toBe(0);
        expect(range.max).toBe(100_000_000);
    });

    it('rejects a layer for a pane that does not exist', () => {
        expect(() => chart.addVolumeLayer({ paneId: 'nope', mode: 'base' })).toThrow(RangeError);
    });

    it('an overlay layer in main stands on its floor without moving the main axis', () => {
        const before = chart.paneScale('main')!.visibleRange();
        chart.addVolumeLayer({ paneId: 'main', mode: 'overlay', style: STYLE });
        rec.reset();
        raf.tick();
        const rect = chart.paneRect('main');
        const drawn = volumeBars();
        expect(drawn.length).toBeGreaterThan(0);
        for (const [top] of drawn) {
            expect(top).toBeGreaterThanOrEqual(rect.y + rect.height * 0.8 - 1e-6);
        }
        expect(chart.paneScale('main')!.visibleRange()).toEqual(before);
    });

    it('removing an overlay layer stops drawing it', () => {
        chart.addPane('rsi', 0.3);
        const layer = chart.addVolumeLayer({ paneId: 'rsi', mode: 'overlay', style: STYLE });
        raf.tick();
        layer.remove();
        rec.reset();
        raf.tick();
        expect(volumeBars()).toHaveLength(0);
    });

    describe('addVolumePane excludes the other mode', () => {
        it('pane first, then overlay: no volume in the main pane', () => {
            chart.addVolumePane(STYLE);
            chart.addVolumePane(STYLE, { overlay: true });
            rec.reset();
            raf.tick();
            const main = chart.paneRect('main');
            expect(volumeBars().length).toBeGreaterThan(0);
            for (const [top] of volumeBars())
                expect(top).toBeGreaterThanOrEqual(main.y + main.height);
        });

        it('overlay first, then pane: no volume pane is added', () => {
            chart.addVolumePane(STYLE, { overlay: true });
            chart.addVolumePane(STYLE);
            raf.tick();
            expect(chart.panes().map((pane) => pane.id)).toEqual(['main']);
        });
    });
});
