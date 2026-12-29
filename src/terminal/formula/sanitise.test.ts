import type { FormulaOutput, PlotOutput, ShapeOutput } from '@merix/formula';
import { describe, expect, it, vi } from 'vitest';
import { cleanText, MAX_POINTS, safeDiagnostic, sanitise } from './sanitise';

const EMPTY: FormulaOutput = {
    plots: [],
    levels: [],
    fills: [],
    shapes: [],
    filter: null,
    buy: null,
    sell: null,
    columns: [],
};
const STYLE: PlotOutput['style'] = {
    color: null,
    width: null,
    opacity: null,
    lineStyle: null,
    baseline: null,
    offset: null,
    trackPrice: false,
};
const plot = (over: Partial<PlotOutput> = {}): PlotOutput => ({
    plotId: 'line',
    title: 'Line',
    kind: 'line',
    pane: 'main',
    values: [1, 2],
    style: STYLE,
    colors: null,
    ...over,
});
const level = (value: number, title = 'L') => ({ level: value, title, pane: 'main', style: STYLE });
const fill = (over: object = {}) => ({
    title: 'Band',
    pane: 'main',
    lower: [1, 2],
    upper: [3, 4],
    color: null,
    opacity: null,
    ...over,
});
const shape = (over: Partial<ShapeOutput> = {}): ShapeOutput => ({
    title: 'Buy',
    shape: 'circle',
    location: 'aboveBar',
    size: 'normal',
    color: null,
    pane: 'main',
    points: [],
    ...over,
});
const column = (over: object = {}) => ({
    columnId: 'c',
    name: 'C',
    format: 'number' as const,
    decimals: null,
    colorScale: 'none' as const,
    align: 'right' as const,
    values: [1],
    ...over,
});
const times = <T>(count: number, make: (i: number) => T) =>
    Array.from({ length: count }, (_, i) => make(i));
const colorOf = (color: string) =>
    sanitise({ ...EMPTY, plots: [plot({ style: { ...STYLE, color } })] }).plots[0]!.style.color;

describe('sanitise', () => {
    it('leaves an ordinary output alone', () => {
        const out: FormulaOutput = {
            ...EMPTY,
            plots: [
                plot({ colors: ['red', null], style: { ...STYLE, color: '#1a2b3c', width: 2 } }),
            ],
            levels: [level(70, 'Quá mua')],
            fills: [fill({ offset: 26, opacity: 0.2 })],
            shapes: [shape({ points: [{ index: 1, price: 2, text: 'Mua' }] })],
            filter: [true, false],
            buy: [false, true],
            columns: [column({ decimals: 2 })],
        };
        expect(sanitise(out)).toEqual({ ...out, truncated: false });
    });

    it('cuts 17 plots to 16 and says so', () => {
        const at = (count: number) => sanitise({ ...EMPTY, plots: times(count, () => plot()) });
        expect(at(16)).toMatchObject({ truncated: false });
        expect(at(17).plots).toHaveLength(16);
        expect(at(17).truncated).toBe(true);
    });

    it.each([
        ['levels', 20, times(5_000, () => level(1))],
        ['fills', 16, times(5_000, () => fill())],
        ['shapes', 8, times(5_000, () => shape())],
        ['columns', 16, times(5_000, () => column())],
    ] as const)('cuts thousands of %s to %i', (key, max, items) => {
        const out = sanitise({ ...EMPTY, [key]: items });
        expect(out[key]).toHaveLength(max);
        expect(out.truncated).toBe(true);
    });

    it('keeps the last 2,000 points of a shape group', () => {
        const points = times(2_500, (index) => ({ index, price: null, text: null }));
        const out = sanitise({ ...EMPTY, shapes: [shape({ points })] });
        expect(out.shapes[0]!.points).toHaveLength(2_000);
        expect(out.shapes[0]!.points[0]!.index).toBe(500);
        expect(out.truncated).toBe(true);
    });

    it('cuts titles to 60 characters and shape text to 40, in every place text appears', () => {
        const long = 'x'.repeat(10_000);
        const out = sanitise({
            ...EMPTY,
            plots: [plot({ title: long, pane: long, plotId: long }), plot({ plotId: long })],
            levels: [level(1, long)],
            fills: [fill({ title: long, pane: long })],
            shapes: [
                shape({ title: long, pane: long, points: [{ index: 0, price: 1, text: long }] }),
            ],
            columns: [column({ name: long, columnId: long })],
        });
        const strings: string[] = [];
        JSON.stringify(out, (_key, value: unknown) => {
            if (typeof value === 'string') strings.push(value);
            return value;
        });
        expect(Math.max(...strings.map((s) => s.length))).toBeLessThanOrEqual(63);
        expect(out.plots[0]!.title).toHaveLength(60);
        expect(out.shapes[0]!.points[0]!.text).toHaveLength(40);
        // Cắt ngắn không được làm hai đường trùng id.
        expect(out.plots[0]!.plotId).not.toBe(out.plots[1]!.plotId);
    });

    it('drops characters that reverse or hide text', () => {
        for (const code of [
            0x202e, 0x2066, 0x200f, 0x061c, 0x200b, 0xfeff, 0x3164, 0x00ad, 0x1b, 0xe0041,
        ])
            expect(cleanText(`a${String.fromCodePoint(code)}b`, 60)).toBe('ab');
        expect(cleanText('a\u2028b\n\tc', 60)).toBe('a b c');
        expect(cleanText('\u202e'.repeat(5_000), 60)).toBe('');
        expect(cleanText('Đường trung bình 20', 60)).toBe('Đường trung bình 20');
        // Không chẻ đôi một emoji.
        expect(cleanText('😀'.repeat(200), 40)).toBe('😀'.repeat(40));
        expect(cleanText('\ud800x', 60)).toBe('x');
    });

    it('keeps Vietnamese whole and cuts a pile of accents', () => {
        const vietnamese = 'Chỉ báo xu hướng: đỡ, đệm, Ngưỡng QUÁ MUA';
        for (const form of ['NFC', 'NFD'] as const) {
            const text = vietnamese.normalize(form);
            expect(cleanText(text, 100)).toBe(text);
        }
        const pile = `a${'\u0301'.repeat(59)}`;
        expect(cleanText(pile, 60)).toBe('a\u0301\u0301');
        // Ký tự ẩn chen giữa không chia được chồng dấu ra làm nhiều chồng nhỏ.
        expect(cleanText('a\u0301\u0301\u200b\u0301\u0301b', 60)).toBe('a\u0301\u0301b');
        const at = { offset: 0, line: 1, column: 1 };
        const message = safeDiagnostic({
            code: 'FL2002',
            severity: 'error',
            message: `Unexpected ${pile}`,
            start: at,
            end: at,
        }).message;
        expect(message).toBe('Unexpected a\u0301\u0301');
    });

    it('replaces choices the chart does not know', () => {
        const evil = 'url(x)' as never;
        const style = { ...STYLE, lineStyle: evil, trackPrice: 'yes' as never };
        const out = sanitise({
            ...EMPTY,
            plots: [plot({ kind: evil, style })],
            levels: [{ ...level(1), style }],
            shapes: [shape({ shape: evil, location: evil, size: evil })],
            columns: [column({ format: evil, colorScale: evil, align: evil })],
        });
        expect(JSON.stringify(out)).not.toContain('url');
        expect(out.plots[0]).toMatchObject({
            kind: 'line',
            style: { lineStyle: null, trackPrice: false },
        });
        expect(out.levels[0]!.style).toMatchObject({ lineStyle: null, trackPrice: false });
        expect(out.shapes[0]).toMatchObject({
            shape: 'circle',
            location: 'aboveBar',
            size: 'normal',
        });
        expect(out.columns[0]).toMatchObject({
            format: 'number',
            colorScale: 'none',
            align: 'right',
        });

        const known = sanitise({
            ...EMPTY,
            plots: [
                plot({ kind: 'area', style: { ...STYLE, lineStyle: 'dashed', trackPrice: true } }),
            ],
            shapes: [shape({ shape: 'arrowUp', location: 'atPrice', size: 'tiny' })],
            columns: [column({ format: 'percent', colorScale: 'diverging', align: 'left' })],
        });
        expect(known).toMatchObject({
            plots: [{ kind: 'area', style: { lineStyle: 'dashed', trackPrice: true } }],
            shapes: [{ shape: 'arrowUp', location: 'atPrice', size: 'tiny' }],
            columns: [{ format: 'percent', colorScale: 'diverging', align: 'left' }],
        });
    });

    it('refuses a long colour without reading it', () => {
        const lower = vi.spyOn(String.prototype, 'toLowerCase');
        const seen = colorOf(`#${'A'.repeat(30_000)}`);
        const calls = lower.mock.calls.length;
        lower.mockRestore();
        expect(seen).toBeNull();
        expect(calls).toBe(0);
    });

    it('keeps plain colours and refuses anything that could load or refer to something', () => {
        for (const ok of ['#fff', '#12ab', '#1A2b3C', '#1a2b3c80', 'red', 'rebeccapurple'])
            expect(colorOf(ok)).toBe(ok);
        for (const bad of [
            'url(https://x)',
            'var(--x)',
            '#12',
            '#12345',
            '#1234567',
            '#12ab\n',
            'red;background:url(//x)',
            'rgb(1,2,3)',
            'image-set("x")',
            'Red\u202e',
            '',
            'a'.repeat(21),
        ])
            expect(colorOf(bad)).toBeNull();
    });

    it('cleans colours everywhere, per bar too', () => {
        const color = 'url(https://x)';
        const out = sanitise({
            ...EMPTY,
            plots: [plot({ values: [1, 2, 3], colors: ['red', color] })],
            levels: [{ ...level(1), style: { ...STYLE, color } }],
            fills: [fill({ color })],
            shapes: [shape({ color })],
        });
        expect(JSON.stringify(out)).not.toContain('url');
        expect(out.plots[0]!.colors).toEqual(['red', null, null]);
    });

    it('turns numbers nobody can draw into gaps', () => {
        const values = [1e300, NaN, -1e16, Infinity, 1e15, -3.5];
        const gaps = [null, null, null, null, 1e15, -3.5];
        const out = sanitise({
            ...EMPTY,
            plots: [plot({ values })],
            levels: [level(1e300), level(NaN), level(30)],
            fills: [fill({ lower: values, upper: values })],
            shapes: [
                shape({
                    points: [
                        { index: 0, price: 1e300, text: null },
                        { index: NaN, price: 1, text: null },
                        { index: -1, price: 1, text: null },
                    ],
                }),
            ],
            columns: [column({ values, decimals: 1e9 })],
        });
        expect(out.plots[0]!.values).toEqual(gaps);
        expect(out.levels.map((each) => each.level)).toEqual([30]);
        expect(out.fills[0]!.lower).toEqual(gaps);
        expect(out.columns[0]!.values).toEqual(gaps);
        expect(out.shapes[0]!.points).toEqual([{ index: 0, price: null, text: null }]);
        // `toFixed(1e9)` ném lỗi ở trang.
        expect(() => (1).toFixed(out.columns[0]!.decimals!)).not.toThrow();
    });

    it('keeps a line from covering the chart', () => {
        const wide = { ...STYLE, width: 1e9, opacity: 50, offset: 1e300, baseline: NaN };
        const { style } = sanitise({ ...EMPTY, plots: [plot({ style: wide })] }).plots[0]!;
        expect(style).toMatchObject({ width: 10, opacity: 1, offset: null, baseline: null });
    });

    it('fills holes and lines up arrays of different lengths', () => {
        const sparse: number[] = [];
        sparse[3] = 4;
        const out = sanitise({
            ...EMPTY,
            plots: [plot({ values: sparse, colors: ['red'] })],
            fills: [fill({ lower: [1], upper: [1, 2, 3] })],
        });
        expect(out.plots[0]!.values).toStrictEqual([null, null, null, 4]);
        expect(out.plots[0]!.colors).toStrictEqual(['red', null, null, null]);
        expect(out.fills[0]!.lower).toStrictEqual([1, null, null]);
    });

    it('cuts a series that is too long, even an empty one', () => {
        const endless: never[] = [];
        endless.length = 2 ** 32 - 1;
        const out = sanitise({ ...EMPTY, plots: [plot({ values: endless })], filter: endless });
        expect(out.plots[0]!.values).toHaveLength(MAX_POINTS);
        expect(out.filter).toHaveLength(MAX_POINTS);
        expect(out.truncated).toBe(true);
    });
});

describe('safeDiagnostic', () => {
    const at = { line: 1, column: 1, offset: 0 };
    const base = { code: 'FL1001', severity: 'error' as const, start: at, end: at };

    it('cuts a huge message and name', () => {
        const long = 'x'.repeat(60_000);
        const out = safeDiagnostic({ ...base, message: long, name: long });
        expect(out.message.length).toBeLessThanOrEqual(200);
        expect(out.name!.length).toBeLessThanOrEqual(200);
    });

    it('spells hidden characters out: the reader needs to know which one is wrong', () => {
        const out = safeDiagnostic({ ...base, message: 'Unexpected "\u202e".', name: '"\u202e"' });
        expect(out.message).toBe('Unexpected "U+202E".');
        expect(out.name).toBe('"U+202E"');
    });
});
