import { describe, expect, it } from 'vitest';
import { decodeView, encodeView, MAX_VIEW_LINK } from './share';
import { DEFAULT_WORKSPACE, type ChartSlot, type TerminalWorkspace } from './storage';

const b64 = (text: string) => btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hash = (value: unknown) => `#view=1.${b64(JSON.stringify(value))}`;
const withSlots = (patch: (slot: ChartSlot, i: number) => ChartSlot): TerminalWorkspace => ({
    ...DEFAULT_WORKSPACE,
    layout: 'eight',
    activeSlot: 2,
    slots: DEFAULT_WORKSPACE.slots.map(patch),
});
/** Id chỉ báo được cấp mới khi mở liên kết: so phần còn lại. */
const noIds = (slot: ChartSlot) => ({
    ...slot,
    indicators: slot.indicators.map((each) => ({ ...each, id: '' })),
});

describe('view links', () => {
    it('round trip keeps every visible slot', () => {
        const ws = withSlots((slot, i) => ({
            ...slot,
            timeframe: i % 2 ? '2W' : '1M',
            seriesType: 'area',
            chartType: 'renko',
            chartTypeParams: { ...slot.chartTypeParams, pnfReversal: 5 },
            realPrices: false,
            scale: { mode: 'percentage', inverted: true, side: 'left' },
            compare: [{ symbol: 'VNINDEX' }],
            indicators:
                i === 0
                    ? []
                    : [
                          { id: 'rsi:a', defId: 'rsi', params: { length: i + 2 } },
                          { id: 'rsi:b', defId: 'rsi', plots: { '0': { color: '#112233' } } },
                      ],
        }));
        const { link, trimmed } = encodeView(ws, { from: 100, to: 200 });
        expect(trimmed).toBe(false);
        expect(link).toMatch(/^#view=1\.[A-Za-z0-9_-]+$/);
        const base = { ...DEFAULT_WORKSPACE, maximizedSlot: 0, uiScale: 1.15 as const };
        const out = decodeView(link, base)!;
        expect(out.range).toEqual({ from: 100, to: 200 });
        expect(out.ws).toMatchObject({
            layout: 'eight',
            activeSlot: 2,
            maximizedSlot: null,
            uiScale: 1.15,
        });
        expect(out.ws.slots.map(noIds)).toEqual(ws.slots.map(noIds));
        const ids = out.ws.slots.flatMap((s) => s.indicators.map((i) => i.id));
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('defaults are left out', () => {
        const { link } = encodeView(DEFAULT_WORKSPACE, null);
        expect(link.length).toBeLessThan(200);
        const out = decodeView(link, DEFAULT_WORKSPACE)!;
        expect(out.range).toBeNull();
        expect(noIds(out.ws.slots[0]!)).toEqual(noIds(DEFAULT_WORKSPACE.slots[0]!));
    });

    it('long links drop styles then other slots', () => {
        const levels = Array.from({ length: 20 }, (_, value) => ({ value, color: '#112233' }));
        const styled = withSlots((slot) => ({
            ...slot,
            indicators: [0, 1, 2, 3].map((n) => ({
                id: `rsi:${n}`,
                defId: 'rsi' as const,
                levels,
                plots: { '0': { width: 2 } },
                fills: { '0': { opacity: 0.5 } },
            })),
        }));
        const a = encodeView(styled, null);
        expect(a.trimmed).toBe('styles');
        expect(a.link.length).toBeLessThanOrEqual(MAX_VIEW_LINK);
        const lean = decodeView(a.link, DEFAULT_WORKSPACE)!.ws;
        expect(lean.layout).toBe('eight');
        expect(lean.slots[7]!.indicators).toHaveLength(4);
        expect(lean.slots[7]!.indicators[0]).not.toHaveProperty('levels');
        expect(lean.slots[7]!.indicators[0]).not.toHaveProperty('plots');
        expect(lean.slots[7]!.indicators[0]).not.toHaveProperty('fills');

        const params = Object.fromEntries(
            [0, 1, 2, 3, 4, 5].map((n) => [`a_rather_long_input_name_${n}`, 123456]),
        );
        const heavy = withSlots((slot) => ({
            ...slot,
            indicators: Array.from({ length: 12 }, (_, n) => ({
                id: `rsi:${n}`,
                defId: 'rsi' as const,
                params,
            })),
        }));
        const b = encodeView(heavy, null);
        expect(b.trimmed).toBe('charts');
        const one = decodeView(b.link, DEFAULT_WORKSPACE)!.ws;
        expect(one).toMatchObject({ layout: 'single', activeSlot: 0 });
        expect(one.slots[0]!.symbol).toBe(heavy.slots[2]!.symbol);
        expect(one.slots[1]).toBe(DEFAULT_WORKSPACE.slots[1]);
    });

    it('drafts are left out both ways, library indicators stay', () => {
        const mine: ChartSlot['indicators'] = [
            { id: 'custom:a:1', defId: 'custom:a' },
            { id: 'lib:42:1', defId: 'lib:42', params: { length: 7 } },
            { id: 'rsi:1', defId: 'rsi' },
            { id: 'custom:b:1', defId: 'custom:b' },
        ];
        const ws: TerminalWorkspace = {
            ...withSlots((slot) => ({ ...slot, indicators: mine })),
            layout: 'two',
            activeSlot: 1,
        };
        const { link, dropped } = encodeView(ws, null);
        // Chỉ đếm các ô mà liên kết mang theo, không đếm ô đang ẩn.
        expect(dropped).toBe(4);
        const out = decodeView(link, DEFAULT_WORKSPACE)!.ws;
        for (const slot of out.slots.slice(0, 2)) {
            expect(slot.indicators).toEqual([
                { id: expect.stringMatching(/^lib:42:/), defId: 'lib:42', params: { length: 7 } },
                { id: expect.stringMatching(/^rsi:/), defId: 'rsi' },
            ]);
        }
        // Liên kết dựng tay: nháp của máy khác không bao giờ có ở máy này.
        const crafted = { y: 'FPT', i: [mine[0], { id: 'lib:9:1', defId: 'lib:9' }] };
        const opened = decodeView(hash({ l: 'single', a: 0, s: [crafted] }), DEFAULT_WORKSPACE)!;
        expect(opened.ws.slots[0]!.indicators.map((each) => each.defId)).toEqual(['lib:9']);

        expect(encodeView(DEFAULT_WORKSPACE, null).dropped).toBe(0);
        const only = withSlots((slot) => ({ ...slot, indicators: [mine[0]!] }));
        const none = decodeView(encodeView(only, null).link, DEFAULT_WORKSPACE)!.ws;
        expect(none.slots[0]!.indicators).toEqual([]);
    });

    const slot = { y: 'FPT' };
    const good = { l: 'single', a: 0, s: [slot] };
    it.each([
        ['empty', ''],
        ['another fragment', '#top'],
        ['unknown version', `#view=2.${b64(JSON.stringify(good))}`],
        ['bad base64', '#view=1.@@@'],
        ['bad json', `#view=1.${b64('{"l":')}`],
        ['not an object', hash([1])],
        ['unknown layout', hash({ ...good, l: 'nine' })],
        ['slots not an array', hash({ ...good, s: {} })],
        ['no slot', hash({ ...good, s: [] })],
        ['40 slots', hash({ ...good, s: Array(40).fill(slot) })],
        ['active out of range', hash({ ...good, a: 3 })],
        ['script symbol', hash({ ...good, s: [{ y: '<script>' }] })],
        ['slot not an object', hash({ ...good, s: [7] })],
        ['bad range', hash({ ...good, r: [5, 'x'] })],
        // `JSON.parse` đọc `1e999` thành Infinity: không được tới `goToTime` hay engine.
        [
            'an infinite range',
            `#view=1.${b64('{"l":"single","a":0,"s":[{"y":"FPT"}],"r":[-1e999,1e999]}')}`,
        ],
        [
            'an infinite number inside a slot',
            `#view=1.${b64('{"l":"single","a":0,"s":[{"y":"FPT","p":{"pnfReversal":1e999}}]}')}`,
        ],
        ['more slots than the layout shows', hash({ ...good, s: [slot, slot] })],
        // Liên kết dựng tay rất dài (hàng trăm nghìn mã so sánh) bị bỏ trước khi giải mã.
        [
            'a hash past the cap',
            hash({ ...good, s: [{ y: 'FPT', cm: Array(20_000).fill('HPG') }] }),
        ],
    ])('rejects %s', (_, input) => {
        expect(decodeView(input, DEFAULT_WORKSPACE)).toBeNull();
    });

    it('a bad field inside a slot falls back like storage does', () => {
        const out = decodeView(
            hash({
                ...good,
                s: [{ y: 'HPG', t: '0D', c: 'hollow', sc: { mode: 'magic' }, i: [{ defId: 'x' }] }],
            }),
            DEFAULT_WORKSPACE,
        )!;
        expect(out.ws.slots[0]).toMatchObject({
            symbol: 'HPG',
            timeframe: '1D',
            chartType: 'regular',
            scale: { mode: 'linear', inverted: false, side: 'right' },
            indicators: [],
        });
    });

    it('carries the scale to go back to after the last comparison', () => {
        const ws = withSlots((slot) => ({
            ...slot,
            compare: [{ symbol: 'VNINDEX' }],
            scale: { ...slot.scale, mode: 'percentage' },
            scaleBeforeCompare: 'logarithmic',
        }));
        const out = decodeView(encodeView(ws, null).link, DEFAULT_WORKSPACE)!;
        expect(out.ws.slots[2]).toMatchObject({
            scale: { mode: 'percentage' },
            scaleBeforeCompare: 'logarithmic',
        });
        // Liên kết cũ không có trường này vẫn mở được: gỡ mã cuối thì về tuyến tính như trước.
        const old = decodeView(
            hash({ ...good, s: [{ y: 'HPG', sc: { mode: 'percentage' }, cm: ['FPT'] }] }),
            DEFAULT_WORKSPACE,
        )!;
        expect(old.ws.slots[0]).toMatchObject({
            scale: { mode: 'percentage' },
            scaleBeforeCompare: null,
        });
        // Giá trị lạ, hay không còn mã so sánh nào, thì không có thang để trả lại.
        const odd = (sb: unknown, cm: string[]) =>
            decodeView(
                hash({ ...good, s: [{ y: 'HPG', sc: { mode: 'percentage' }, cm, sb }] }),
                DEFAULT_WORKSPACE,
            )!.ws.slots[0]!.scaleBeforeCompare;
        expect(odd('magic', ['FPT'])).toBeNull();
        expect(odd('logarithmic', [])).toBeNull();
    });

    it('carries which comparisons are hidden', () => {
        const ws = withSlots((slot) => ({
            ...slot,
            compare: [{ symbol: 'VNINDEX', hidden: true }, { symbol: 'HPG' }],
            scale: { ...slot.scale, mode: 'percentage' },
        }));
        const out = decodeView(encodeView(ws, null).link, DEFAULT_WORKSPACE)!;
        expect(out.ws.slots[2]!.compare).toEqual([
            { symbol: 'VNINDEX', hidden: true },
            { symbol: 'HPG' },
        ]);
        const read = (s: object) =>
            decodeView(hash({ ...good, s: [{ y: 'FPT', ...s }] }), DEFAULT_WORKSPACE)!.ws.slots[0]!
                .compare;
        // Liên kết cũ chỉ có mã: mọi mã so sánh đều hiện.
        expect(read({ cm: ['HPG', 'VCB'] })).toEqual([{ symbol: 'HPG' }, { symbol: 'VCB' }]);
        // Danh sách ẩn hỏng hay chỉ tới mã không so sánh thì bỏ qua, như kho.
        expect(read({ cm: ['HPG'], ch: 'HPG' })).toEqual([{ symbol: 'HPG' }]);
        expect(read({ cm: ['HPG'], ch: ['VCB', 7] })).toEqual([{ symbol: 'HPG' }]);
        expect(read({ cm: ['hpg'], ch: ['hpg'] })).toEqual([{ symbol: 'HPG', hidden: true }]);
    });
});

describe('view links and the recipient sync flags', () => {
    const synced = {
        ...DEFAULT_WORKSPACE,
        sync: { ...DEFAULT_WORKSPACE.sync, symbol: true, timeframe: true },
    };
    const open = (s: object[]) => decodeView(hash({ l: 'two', a: 0, s }), synced)!.ws.sync;

    it('turns off a flag the linked charts contradict', () => {
        expect(open([{ y: 'FPT' }, { y: 'HPG' }])).toMatchObject({
            symbol: false,
            timeframe: true,
        });
        expect(open([{ y: 'FPT', t: '1W' }, { y: 'FPT' }])).toMatchObject({
            symbol: true,
            timeframe: false,
        });
    });
});
