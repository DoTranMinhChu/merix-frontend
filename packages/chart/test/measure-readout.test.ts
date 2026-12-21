// @vitest-environment happy-dom
// The measure the reader is drawing, or the one selected, told to the host
// as numbers (WP-21): the status bar shows "+x% · n bars · diff" from it.
import { beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart, Measurement } from '../src/index.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
} from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

describe('the measure readout', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;
    let seen: (Measurement | null)[];

    function pointer(type: string, x: number, y: number): void {
        container.dispatchEvent(
            new window.PointerEvent(type, { clientX: x, clientY: y, bubbles: true }),
        );
    }

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => createRecordingContext().ctx,
            width: 1000,
            height: 600,
        });
        chart.addCandlestickSeries().setData(makeBars(200));
        raf.tick();
        seen = [];
        chart.subscribeMeasure((measure) => seen.push(measure));
    });

    it('says the move, the per cent and the bars while the range is being drawn', () => {
        chart.drawings().activate('dateAndPriceRange');
        pointer('pointerdown', 200, 400);
        pointer('pointermove', 400, 200);
        raf.tick();

        const live = seen.at(-1);
        expect(live).not.toBeNull();
        expect(live!.kind).toBe('dateAndPriceRange');
        expect(live!.move).toBeGreaterThan(0);
        expect(live!.percent).toBeGreaterThan(0);
        expect(live!.bars).toBeGreaterThan(0);

        // Further: a new reading, not the old one again.
        pointer('pointermove', 500, 150);
        raf.tick();
        expect(seen.at(-1)!.bars).toBeGreaterThan(live!.bars);
    });

    it('keeps saying it while the range is selected, and stops when it is not', () => {
        chart.drawings().activate('priceRange');
        pointer('pointerdown', 200, 400);
        pointer('pointermove', 400, 200);
        pointer('pointerup', 400, 200);
        raf.tick();
        const id = chart.drawings().all()[0]!.id;
        chart.drawings().select(id);
        raf.tick();
        expect(seen.at(-1)).not.toBeNull();

        chart.drawings().select(null);
        raf.tick();
        expect(seen.at(-1)).toBeNull();
    });

    // Review M-1: another chart in front and back again must not leave the strip empty.
    it('tells a new listener what is measured now, after another one let go', () => {
        chart.drawings().activate('priceRange');
        pointer('pointerdown', 200, 400);
        pointer('pointermove', 400, 200);
        pointer('pointerup', 400, 200);
        chart.drawings().select(chart.drawings().all()[0]!.id);
        raf.tick();

        const again: (Measurement | null)[] = [];
        const stop = chart.subscribeMeasure((measure) => again.push(measure));
        expect(again).toHaveLength(1);
        expect(again[0]).not.toBeNull();
        stop();

        // Nobody listening while it stays selected; a later listener still hears it.
        raf.tick();
        const later: (Measurement | null)[] = [];
        chart.subscribeMeasure((measure) => later.push(measure));
        expect(later.at(-1)).toEqual(again[0]);
    });

    it('says nothing for a drawing that does not measure', () => {
        chart.drawings().activate('trendline');
        pointer('pointerdown', 200, 400);
        pointer('pointermove', 400, 200);
        raf.tick();
        expect(seen.filter((each) => each !== null)).toEqual([]);
    });
});
