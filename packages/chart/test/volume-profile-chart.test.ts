// @vitest-environment happy-dom
// The visible-range volume profile on the chart and the fixed-range drawing
// (WP-22): drawn from the store, kept until its key moves.
import { beforeEach, describe, expect, it } from 'vitest';
import { createChart, profileColors } from '../src/index.js';
import type { Drawing, IChart, ICandlestickSeries, VolumeProfileOptions } from '../src/index.js';
import { DEFAULT_DRAWING_STYLE } from '../src/drawings/types.js';
import { deserializeChartState } from '../src/serialization/schema.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
    type RecordedCall,
    type RecordingContext,
} from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

const VPVR: VolumeProfileOptions = {
    rows: 24,
    width: 0.3,
    placement: 'right',
    valueArea: 0.7,
    developingPoc: false,
    excludeAuction: false,
};

describe('the volume profile on a chart', () => {
    let raf: FakeRaf;
    let chart: IChart;
    let series: ICandlestickSeries;
    const bars = makeBars(300);

    /** A fixed-range profile between two bars, as pasted onto the chart. */
    function frvp(from: number, to: number): Drawing {
        chart.drawings().paste([
            {
                id: '',
                kind: 'fixedRangeVolumeProfile',
                anchors: [
                    { time: bars[from]!.time, price: 1200 },
                    { time: bars[to]!.time, price: 1100 },
                ],
                style: DEFAULT_DRAWING_STYLE,
                locked: false,
                visible: true,
            },
        ]);
        return chart.drawings().all().at(-1)!;
    }

    let recordings: RecordingContext[];
    const calls = (method: string): RecordedCall[] =>
        recordings.flatMap((recording) => recording.callsTo(method));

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
            width: 1000,
            height: 600,
        });
        series = chart.addCandlestickSeries();
        series.setData(bars);
        chart.setProfileMarket({ tickAt: () => 0.05, isAuction: null });
        raf.tick();
    });

    it('covers exactly the bars on screen', () => {
        chart.setVolumeProfile(VPVR);
        raf.tick();
        const profile = chart.volumeProfile()!;
        const range = chart.timeScale().visibleLogicalRange();
        const from = Math.max(0, Math.floor(range.from));
        const to = Math.min(bars.length - 1, Math.ceil(range.to));
        const expected = bars.slice(from, to + 1).reduce((sum, bar) => sum + bar.volume!, 0);
        expect(profile.total).toBeCloseTo(expected, 3);
        expect(profile.rows.length).toBeLessThanOrEqual(24);
    });

    it('is kept across redraws and computed again only when the range, rows or bars move', () => {
        chart.setVolumeProfile(VPVR);
        raf.tick();
        const first = chart.volumeProfile();
        chart.setRangeLabels(true); // a redraw for something else
        raf.tick();
        expect(chart.volumeProfile()).toBe(first);

        chart.setVolumeProfile({ ...VPVR, rows: 12 });
        raf.tick();
        const fewer = chart.volumeProfile()!;
        expect(fewer).not.toBe(first);
        expect(fewer.rows.length).toBeLessThanOrEqual(12);

        // The forming bar trades: the profile reads it.
        const last = bars.at(-1)!;
        series.update({ ...last, volume: last.volume! + 1_000_000 });
        raf.tick();
        expect(chart.volumeProfile()!.total).toBeCloseTo(fewer.total + 1_000_000, 3);

        chart.timeScale().shiftBy(-40);
        raf.tick();
        expect(chart.volumeProfile()).not.toBe(fewer);
    });

    it('leaves the auction bars out when asked', () => {
        const auction = bars.at(-1)!.time;
        chart.setProfileMarket({ tickAt: () => 0.05, isAuction: (time) => time === auction });
        chart.setVolumeProfile(VPVR);
        raf.tick();
        const all = chart.volumeProfile()!.total;
        chart.setVolumeProfile({ ...VPVR, excludeAuction: true });
        raf.tick();
        expect(chart.volumeProfile()!.total).toBeCloseTo(all - bars.at(-1)!.volume!, 3);
    });

    it('traces the developing POC only when asked', () => {
        chart.setVolumeProfile(VPVR);
        raf.tick();
        expect(chart.volumeProfile()!.developing).toBeUndefined();
        chart.setVolumeProfile({ ...VPVR, developingPoc: true });
        raf.tick();
        expect(chart.volumeProfile()!.developing!.length).toBeGreaterThan(10);
    });

    it('goes away when switched off', () => {
        chart.setVolumeProfile(VPVR);
        raf.tick();
        chart.setVolumeProfile(null);
        raf.tick();
        expect(chart.volumeProfile()).toBeNull();
    });

    it('draws a fixed-range profile over the bars between its anchors', () => {
        const drawing = frvp(250, 259);
        raf.tick();
        const profile = chart.volumeProfile(drawing.id)!;
        const expected = bars.slice(250, 260).reduce((sum, bar) => sum + bar.volume!, 0);
        expect(profile.total).toBeCloseTo(expected, 3);

        chart.drawings().update(drawing.id, { style: { profileRows: 10 } });
        raf.tick();
        expect(chart.volumeProfile(drawing.id)!.rows.length).toBeLessThanOrEqual(10);

        chart.drawings().remove(drawing.id);
        raf.tick();
        expect(chart.volumeProfile(drawing.id)).toBeNull();
    });

    it('frames a placed or moved fixed-range profile on the high and low of its bars', () => {
        const container = document.body.lastElementChild as HTMLElement;
        const pointer = (type: string, x: number, y: number): void => {
            container.dispatchEvent(
                new window.PointerEvent(type, { clientX: x, clientY: y, bubbles: true }),
            );
        };
        chart.drawings().activate('fixedRangeVolumeProfile');
        pointer('pointerdown', 300, 50);
        pointer('pointermove', 600, 80);
        pointer('pointerup', 600, 80);
        raf.tick();

        const drawing = chart.drawings().all()[0]!;
        const index = (time: number): number => bars.findIndex((bar) => bar.time >= time);
        const from = index(Math.min(drawing.anchors[0]!.time, drawing.anchors[1]!.time));
        const to = index(Math.max(drawing.anchors[0]!.time, drawing.anchors[1]!.time));
        const spanned = bars.slice(from, to + 1);
        // On the edges of the profile's own rows, which lie round the bars by under a row.
        const profile = chart.volumeProfile(drawing.id)!;
        expect(drawing.anchors[0]!.price).toBe(profile.rows.at(-1)!.high);
        expect(drawing.anchors[1]!.price).toBe(profile.rows[0]!.low);
        const row = profile.rows[0]!.high - profile.rows[0]!.low;
        const high = Math.max(...spanned.map((bar) => bar.high));
        const low = Math.min(...spanned.map((bar) => bar.low));
        expect(drawing.anchors[0]!.price).toBeGreaterThan(high);
        expect(drawing.anchors[0]!.price).toBeLessThanOrEqual(high + row + 1e-9);
        expect(drawing.anchors[1]!.price).toBeLessThanOrEqual(low);
        expect(drawing.anchors[1]!.price).toBeGreaterThan(low - row - 1e-9);
    });

    it('still draws the candles when a profile cannot be drawn', () => {
        const candles = (): number => {
            for (const recording of recordings) recording.reset();
            chart.setRangeLabels(false);
            chart.setRangeLabels(true);
            raf.tick();
            return calls('fillRect').length;
        };
        const without = candles();
        chart.setProfileMarket({
            tickAt: () => {
                throw new Error('no tick');
            },
            isAuction: null,
        });
        chart.setVolumeProfile(VPVR);
        expect(candles()).toBeGreaterThanOrEqual(without);
    });

    it('keeps out a row count no profile may have, from a bad save or link', () => {
        chart.setVolumeProfile({ ...VPVR, rows: Number.NaN });
        expect(() => raf.tick()).not.toThrow();
        expect(chart.volumeProfile()).toBeNull();
        chart.setVolumeProfile({ ...VPVR, rows: 1e6, width: 50, valueArea: -1 });
        raf.tick();
        expect(chart.volumeProfile()!.rows.length).toBeLessThanOrEqual(200);
    });

    it('draws its POC where the log scale puts that price', () => {
        chart.setPriceScaleMode('logarithmic');
        chart.setVolumeProfile(VPVR);
        raf.tick();
        const profile = chart.volumeProfile()!;
        const poc = profile.rows[profile.poc]!;
        const y = chart.paneRect('main').y + chart.priceScale().priceToY((poc.low + poc.high) / 2);
        const ys = calls('moveTo').map((call) => call.args[1] as number);
        expect(ys.some((each) => Math.abs(each - (Math.round(y) + 0.5)) < 1e-6)).toBe(true);
    });

    it('takes a drawn fixed-range profile back with undo and puts it back, framed, with redo', () => {
        const container = document.body.lastElementChild as HTMLElement;
        const pointer = (type: string, x: number, y: number): void => {
            container.dispatchEvent(
                new window.PointerEvent(type, { clientX: x, clientY: y, bubbles: true }),
            );
        };
        chart.drawings().activate('fixedRangeVolumeProfile');
        pointer('pointerdown', 300, 50);
        pointer('pointermove', 600, 80);
        pointer('pointerup', 600, 80);
        raf.tick();
        const drawn = chart.drawings().all()[0]!;

        chart.drawings().undo();
        raf.tick();
        expect(chart.drawings().all()).toHaveLength(0);
        expect(chart.volumeProfile(drawn.id)).toBeNull();

        chart.drawings().redo();
        raf.tick();
        expect(chart.drawings().all()[0]!.anchors).toEqual(drawn.anchors);
        expect(chart.volumeProfile(drawn.id)!.total).toBeGreaterThan(0);
    });

    /** Share of a profile's volume its value-area rows hold. */
    const held = (drawingId?: string): number => {
        const profile = chart.volumeProfile(drawingId)!;
        const inside = profile.rows
            .slice(profile.valueAreaLow, profile.valueAreaHigh + 1)
            .reduce((sum, row) => sum + row.up + row.down, 0);
        return inside / profile.total;
    };

    it('holds the value area a fixed-range profile is set to, 70% unless set (WP-25)', () => {
        const drawing = frvp(200, 259);
        raf.tick();
        const seventy = held(drawing.id);
        expect(seventy).toBeGreaterThanOrEqual(0.7);

        chart.drawings().update(drawing.id, { style: { profileValueArea: 30 } });
        raf.tick();
        expect(held(drawing.id)).toBeGreaterThanOrEqual(0.3);
        expect(held(drawing.id)).toBeLessThan(seventy);

        chart.drawings().update(drawing.id, { style: { profileValueArea: 100 } });
        raf.tick();
        expect(held(drawing.id)).toBeCloseTo(1, 6);
    });

    it('draws a fixed-range profile at 70% when its value area is not a number (WP-25)', () => {
        const drawing = frvp(200, 259);
        raf.tick();
        const seventy = held(drawing.id);
        chart.drawings().update(drawing.id, {
            style: { profileValueArea: 'x' as unknown as number },
        });
        expect(() => raf.tick()).not.toThrow();
        expect(held(drawing.id)).toBe(seventy);
    });

    it("keeps a fixed-range profile's value area through a save, held to 10..100 (WP-25)", () => {
        const drawing = frvp(10, 20);
        const read = (): number | undefined =>
            deserializeChartState(chart.saveState()).drawings[0]!.style.profileValueArea;
        chart.drawings().update(drawing.id, { style: { profileValueArea: 55 } });
        expect(read()).toBe(55);
        chart.drawings().update(drawing.id, { style: { profileValueArea: 5 } });
        expect(read()).toBe(10);
        chart.drawings().update(drawing.id, { style: { profileValueArea: 150 } });
        expect(read()).toBe(100);
        chart.drawings().update(drawing.id, {
            style: { profileValueArea: 'x' as unknown as number },
        });
        expect(read()).toBeUndefined();
    });

    it("draws the VPVR in the colours it is given, else in its theme's (WP-25)", () => {
        // The fill colours set since the last call: the layers' contexts live for the chart.
        let seen = 0;
        const fills = (): unknown[] => {
            const all = recordings.flatMap((recording) => recording.assignmentsTo('fillStyle'));
            const fresh = all.slice(seen);
            seen = all.length;
            return fresh;
        };
        chart.setVolumeProfile(VPVR);
        raf.tick();
        const dark = profileColors('dark');
        expect(fills()).toEqual(expect.arrayContaining([dark.up, dark.down]));

        chart.setTheme('light');
        raf.tick();
        const light = profileColors('light');
        expect(light).not.toEqual(dark);
        expect(fills()).toEqual(expect.arrayContaining([light.up, light.down]));
        chart.setTheme('dark');
        raf.tick();
        fills();

        chart.setVolumeProfile({ ...VPVR, colors: { up: '#99AABB', down: '#445566' } });
        raf.tick();
        const picked = fills();
        expect(picked).toEqual(expect.arrayContaining(['#99AABB', '#445566']));
        expect(picked).not.toContain(dark.up);

        // POC và vùng giá trị là đường kẻ (`strokeStyle`).
        chart.setVolumeProfile({ ...VPVR, colors: { poc: '#778899', valueArea: '#aabbcc' } });
        raf.tick();
        const strokes = recordings.flatMap((recording) => recording.assignmentsTo('strokeStyle'));
        expect(strokes).toEqual(expect.arrayContaining(['#778899', '#aabbcc']));
    });

    it("keeps a fixed-range profile's rows and auction switch through a save", () => {
        const drawing = frvp(10, 20);
        chart.drawings().update(drawing.id, { style: { profileRows: 500, excludeAuction: true } });
        const read = deserializeChartState(chart.saveState()).drawings[0]!;
        expect(read.kind).toBe('fixedRangeVolumeProfile');
        // Out of bounds on the way in is held to the most a profile may have.
        expect(read.style.profileRows).toBe(200);
        expect(read.style.excludeAuction).toBe(true);
    });
});
