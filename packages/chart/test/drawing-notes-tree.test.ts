// @vitest-environment happy-dom
//
// WP-12: what the drawing toolbar, properties panel and object tree need of
// the engine — readable text notes (14px, the theme's foreground, bold,
// italic, a background and a border), a drawing's own name, a highlight that
// is not a selection, and a whole selection deleted as one step.
import { beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart } from '../src/core/chart.js';
import { DrawingStore } from '../src/drawings/store.js';
import { KIND_STYLES, type Drawing } from '../src/drawings/types.js';
import { inkOn } from '../src/ink.js';
import { drawDrawings } from '../src/drawings/render.js';
import type { DrawingProjection } from '../src/drawings/projection.js';
import { DARK_THEME, LIGHT_THEME } from '../src/theme.js';
import { readDrawings } from '../src/serialization/schema.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
    type RecordingContext,
} from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

const RECT = { x: 0, y: 0, width: 800, height: 400 };
const projection: DrawingProjection = {
    timeToX: (time) => time,
    priceToY: (price) => price,
    xToTime: (x) => x,
    yToPrice: (y) => y,
    timeToIndex: (time: number) => time / 1_000,
};

describe("a text note's style (K-90)", () => {
    let recording: RecordingContext;
    let store: DrawingStore;

    const draw = (extra: Partial<Parameters<typeof drawDrawings>[1]> = {}): void =>
        drawDrawings(recording.ctx, {
            drawings: store.all(),
            selectedId: store.selectedId(),
            projection,
            rect: RECT,
            locale: 'en',
            ...extra,
        });

    beforeEach(() => {
        recording = createRecordingContext();
        store = new DrawingStore();
    });

    it('writes bold and italic into the font', () => {
        store.add({
            kind: 'text',
            anchors: [{ time: 100, price: 200 }],
            text: 'Breakout',
            style: { bold: true, italic: true, fontSize: 14 },
        });
        draw();
        expect(recording.assignmentsTo('font')).toContain(
            'italic bold 14px system-ui, -apple-system, sans-serif',
        );
    });

    it('fills a background behind the text, at its own opacity, and strokes a border', () => {
        store.add({
            kind: 'text',
            anchors: [{ time: 100, price: 200 }],
            text: 'Breakout',
            style: { background: '#FBBF24', backgroundOpacity: 0.5, border: true },
        });
        draw();
        const fills = recording.callsTo('fillRect');
        expect(fills).toHaveLength(1);
        expect(recording.assignmentsTo('fillStyle')).toContain('#FBBF24');
        expect(recording.assignmentsTo('globalAlpha')).toContain(0.5);
        expect(recording.callsTo('strokeRect')).toHaveLength(1);
        // The box is behind the words, not over them.
        const order = recording.calls.map((call) => call.method);
        expect(order.indexOf('fillRect')).toBeLessThan(order.indexOf('fillText'));
    });

    it('does the same for a note, a signpost and a price note', () => {
        for (const kind of ['note', 'signpost', 'priceNote'] as const) {
            store.add({
                kind,
                anchors: [{ time: 100, price: 200 }],
                text: 'x',
                style: { background: '#22C55E', border: true },
            });
        }
        draw();
        expect(recording.callsTo('fillRect')).toHaveLength(3);
        expect(recording.callsTo('strokeRect')).toHaveLength(3);
    });

    it('draws no box at all by default', () => {
        store.add({ kind: 'text', anchors: [{ time: 100, price: 200 }], text: 'Breakout' });
        draw();
        expect(recording.callsTo('fillRect')).toHaveLength(0);
        expect(recording.callsTo('strokeRect')).toHaveLength(0);
    });

    it('puts handles on a highlighted drawing, as on a selected one', () => {
        const line = store.add({
            kind: 'trendline',
            anchors: [
                { time: 100, price: 100 },
                { time: 300, price: 200 },
            ],
        });
        draw();
        expect(recording.callsTo('arc')).toHaveLength(0);
        recording.reset();
        draw({ highlightedId: line.id });
        expect(recording.callsTo('arc')).toHaveLength(2);
    });
});

describe("a drawing's name (K-87, K-88)", () => {
    it('is kept by an update, and an empty one takes it off', () => {
        const store = new DrawingStore();
        const line = store.add({
            kind: 'trendline',
            anchors: [
                { time: 1, price: 1 },
                { time: 2, price: 2 },
            ],
        });
        expect(store.update(line.id, { name: 'Support' }).name).toBe('Support');
        expect('name' in store.update(line.id, { name: '  ' })).toBe(false);
    });

    it('survives a save and a load, with the text style', () => {
        const drawing = {
            id: 'd1',
            kind: 'text' as const,
            anchors: [{ time: 1_700_000_000_000, price: 1_200 }],
            style: {
                color: '#B2B5BE',
                lineWidth: 1.5,
                lineStyle: 'solid' as const,
                opacity: 1,
                fill: true,
                fontSize: 14,
                bold: true,
                italic: true,
                background: '#FBBF24',
                backgroundOpacity: 0.25,
                border: true,
            },
            locked: false,
            visible: true,
            text: 'Breakout',
            name: 'Support',
        };
        expect(readDrawings(JSON.parse(JSON.stringify([drawing]))).drawings).toEqual([drawing]);
    });
});

describe('on a chart', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;

    function click(x: number, y: number): void {
        for (const type of ['pointerdown', 'pointerup']) {
            container.dispatchEvent(
                new window.PointerEvent(type, { clientX: x, clientY: y, bubbles: true }),
            );
        }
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
    });

    it("makes a text note 14px in the theme's foreground, not blue (K-90)", () => {
        chart.drawings().activate('text');
        click(300, 200);
        const note = chart.drawings().all()[0]!;
        expect(note.style.fontSize).toBe(14);
        expect(note.style.color).toBe(DARK_THEME.axis.textColor);

        chart.setTheme('light');
        chart.drawings().activate('note');
        click(400, 250);
        expect(chart.drawings().all()[1]!.style.color).toBe(LIGHT_THEME.axis.textColor);
    });

    it('leaves a line its usual colour and size', () => {
        chart.drawings().activate('horizontal');
        click(300, 200);
        const line = chart.drawings().all()[0]!;
        expect(line.style.fontSize).toBe(12);
        expect(line.style.color).toBe('#60A5FA');
    });

    it('highlights one drawing without selecting it', () => {
        chart.drawings().activate('horizontal');
        click(300, 200);
        const id = chart.drawings().all()[0]!.id;
        chart.drawings().select(null);
        chart.drawings().highlight(id);
        expect(chart.drawings().highlightedId()).toBe(id);
        expect(chart.drawings().selectedId()).toBeNull();
        chart.drawings().highlight(null);
        expect(chart.drawings().highlightedId()).toBeNull();
    });

    it('deletes the whole selection as one step, and one undo brings it all back (K-88)', () => {
        for (const y of [150, 250, 350]) {
            chart.drawings().activate('horizontal');
            click(300, y);
        }
        const [a, b, c] = chart
            .drawings()
            .all()
            .map((drawing) => drawing.id);
        chart.drawings().select(a!);
        chart.drawings().addToSelection(c!);
        chart.drawings().deleteSelected();
        expect(
            chart
                .drawings()
                .all()
                .map((drawing) => drawing.id),
        ).toEqual([b]);
        chart.drawings().undo();
        expect(chart.drawings().all()).toHaveLength(3);
    });

    it('takes back a note placed a moment ago, leaving no step to undo or redo', () => {
        chart.drawings().activate('horizontal');
        click(300, 150);
        const line = chart.drawings().all()[0]!.id;
        chart.drawings().activate('text');
        click(300, 250);
        const note = chart.drawings().all()[1]!.id;
        // Chỉ lấy lại được lần đặt mới nhất.
        expect(chart.drawings().takeBack(line)).toBe(false);
        expect(chart.drawings().takeBack(note)).toBe(true);
        expect(
            chart
                .drawings()
                .all()
                .map((drawing) => drawing.id),
        ).toEqual([line]);
        expect(chart.drawings().canRedo()).toBe(false);
        chart.drawings().undo();
        expect(chart.drawings().all()).toHaveLength(0);
        expect(chart.drawings().canUndo()).toBe(false);
    });

    it('does not take back a note while a later step waits to be redone', () => {
        chart.drawings().activate('text');
        click(300, 250);
        const note = chart.drawings().all()[0]!.id;
        chart.drawings().update(note, { text: 'Hỗ trợ' });
        // Hoàn tác chữ: ghi chú trống trở lại, bước "đặt chữ" chờ làm lại.
        chart.drawings().undo();
        expect(chart.drawings().takeBack(note)).toBe(false);
        // Người gọi xoá như thường: hoàn tác đem ghi chú lại, làm lại không dựng ghi chú lên lần nữa.
        chart.drawings().remove(note);
        expect(chart.drawings().canRedo()).toBe(false);
        chart.drawings().undo();
        expect(chart.drawings().get(note)).toBeDefined();
    });
});

// WP-12 review round 1.
describe('review round 1', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;
    let recordings: RecordingContext[];
    const drawingsLayer = (): RecordingContext => recordings[2]!;

    function click(x: number, y: number): void {
        for (const type of ['pointerdown', 'pointerup']) {
            container.dispatchEvent(
                new window.PointerEvent(type, { clientX: x, clientY: y, bubbles: true }),
            );
        }
    }

    function make(theme: 'dark' | 'light' = 'dark'): void {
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
            width: 1000,
            height: 600,
            theme,
        });
        chart.addCandlestickSeries().setData(makeBars(200));
        raf.tick();
    }

    /** The colours the drawings layer filled with on its last paint. */
    function painted(): unknown[] {
        drawingsLayer().reset();
        chart.drawings().update(chart.drawings().all()[0]!.id, {});
        raf.tick();
        return drawingsLayer().assignmentsTo('fillStyle');
    }

    it("draws a note in the theme's foreground in whichever theme it is read (I-1)", () => {
        make();
        chart.drawings().activate('text');
        click(300, 200);
        chart.drawings().update(chart.drawings().all()[0]!.id, { text: 'Dark' });
        expect(painted()).toContain(DARK_THEME.axis.textColor);
        chart.setTheme('light');
        expect(painted()).toContain(LIGHT_THEME.axis.textColor);
        expect(painted()).not.toContain(DARK_THEME.axis.textColor);
        chart.setTheme('dark');
        expect(painted()).toContain(DARK_THEME.axis.textColor);
    });

    it('does so for a note saved in the other theme and loaded again (I-1)', () => {
        make('light');
        chart.drawings().activate('text');
        click(300, 200);
        chart.drawings().update(chart.drawings().all()[0]!.id, { text: 'Light' });
        const saved = chart.drawings().all();
        container.remove();

        make();
        chart.drawings().replaceAll(saved);
        raf.tick();
        expect(chart.drawings().all()[0]!.style.color).toBe(LIGHT_THEME.axis.textColor);
        expect(painted()).toContain(DARK_THEME.axis.textColor);
        expect(painted()).not.toContain(LIGHT_THEME.axis.textColor);
    });

    it('draws a colour that would vanish in a readable one, and never rewrites it', () => {
        make();
        chart.drawings().activate('text');
        click(300, 200);
        const id = chart.drawings().all()[0]!.id;
        chart.drawings().update(id, { text: 'White', style: { color: '#FFFFFF' } });
        const range = chart.timeScale().visibleLogicalRange();
        const saved = JSON.stringify(chart.drawings().all());
        expect(painted()).toContain('#FFFFFF');
        chart.setTheme('light');
        expect(painted()).not.toContain('#FFFFFF');
        expect(painted()).toContain(inkOn('#FFFFFF', LIGHT_THEME.background, 1.8, 4.5));
        expect(JSON.stringify(chart.drawings().all())).toBe(saved);
        expect(chart.timeScale().visibleLogicalRange()).toEqual(range);
        // On a box of its own it is read against the box, not the chart.
        chart.drawings().update(id, { style: { background: '#000000' } });
        expect(painted()).toContain('#FFFFFF');
    });

    it('writes words in a readable shade of the drawing colour, in the light theme only', () => {
        make();
        chart.drawings().activate('infoLine');
        click(300, 200);
        click(500, 260);
        const { color } = chart.drawings().all()[0]!.style;
        const words = inkOn(color, LIGHT_THEME.background, 5.3);
        expect(words).not.toBe(color);
        expect(painted()).toContain(color);
        expect(painted()).not.toContain(words);
        chart.setTheme('light');
        expect(painted()).toContain(words);
    });

    it('a default highlighter stays yellow in the light theme', () => {
        make('light');
        const add = (color: string) =>
            chart.drawings().replaceAll([
                {
                    id: 'h',
                    kind: 'highlighter',
                    anchors: chart
                        .bars()
                        .slice(150, 153)
                        .map((bar) => ({ time: bar.time, price: bar.close })),
                    style: { ...KIND_STYLES.highlighter!, color },
                    locked: false,
                    visible: true,
                } as Drawing,
            ]);
        const strokes = () => {
            painted();
            return drawingsLayer().assignmentsTo('strokeStyle');
        };
        add(KIND_STYLES.highlighter!.color!);
        expect(strokes()).toContain('#FBBF24');
        add('#FFFFFF');
        expect(strokes()).not.toContain('#FFFFFF');
    });

    it('styles nobody set follow the theme, chosen ones stay', () => {
        make();
        chart.setCandleStyle({ upColor: '#112233' });
        chart.addVolumePane();
        chart.setTheme('light');
        expect(chart.candleStyle()).toMatchObject({
            upColor: '#112233',
            downColor: LIGHT_THEME.candle.downColor,
        });
        expect(chart.volumeStyle()).toEqual(LIGHT_THEME.volume);
        chart.setTheme('dark');
        expect(chart.candleStyle()).toEqual({ ...DARK_THEME.candle, upColor: '#112233' });
        expect(chart.volumeStyle()).toEqual(DARK_THEME.volume);
    });

    it('keeps a colour the analyst chose (I-1)', () => {
        make();
        chart.drawings().activate('text');
        click(300, 200);
        const id = chart.drawings().all()[0]!.id;
        chart.drawings().update(id, { text: 'Red', style: { color: '#EF4444' } });
        expect(painted()).toContain('#EF4444');
        expect(painted()).not.toContain(DARK_THEME.axis.textColor);
    });

    it("measures a note's words with the canvas, not a guess (M-3)", () => {
        make();
        chart.drawings().activate('text');
        click(300, 200);
        const id = chart.drawings().all()[0]!.id;
        chart.drawings().update(id, { text: 'WWWWWWWW' });
        // The recording context measures 7px a character.
        expect(chart.drawings().bounds(id)!.width).toBe(56);
    });

    it('points a drawing out without telling every listener (M-4)', () => {
        make();
        chart.drawings().activate('horizontal');
        click(300, 200);
        let changes = 0;
        chart.drawings().onChange(() => (changes += 1));
        chart.drawings().highlight(chart.drawings().all()[0]!.id);
        chart.drawings().highlight(null);
        expect(changes).toBe(0);
    });
});
