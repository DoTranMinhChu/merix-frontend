import { describe, expect, it } from 'vitest';
import type { IndicatorInstance } from '../indicators/instance';
import { quickInstance } from '../indicators/quick';
import {
    addComparison,
    applySync,
    DEFAULT_CHART_TYPE_PARAMS,
    DEFAULT_WORKSPACE,
    fromAssetChart,
    keepChosenPage,
    MAX_COMPARE,
    openSymbol,
    readChartSettings,
    readWorkspace,
    rememberSymbol,
    removeComparison,
    resetChartSettings,
    setChartSettings,
    setLayout,
    setPanel,
    setSlot,
    toggleComparisonHidden,
    visibleSlots,
    writeWorkspace,
    type ChartSlot,
    type TerminalWorkspace,
} from './storage';

const ws = (patch: Partial<TerminalWorkspace>): TerminalWorkspace => ({
    ...DEFAULT_WORKSPACE,
    ...patch,
});

describe('readWorkspace', () => {
    it('mặc định khi thiếu, hỏng hoặc phiên bản lạ', () => {
        for (const raw of [null, 'not json', '[]', '{"version":5}', '{']) {
            expect(readWorkspace(raw)).toEqual(DEFAULT_WORKSPACE);
        }
    });

    it('từng trường hỏng về mặc định của chính nó', () => {
        const raw =
            '{"version":1,"layout":"nine","activeSlot":7,"uiScale":2,"slots":[{"symbol":"fpt","timeframe":"5m","seriesType":"heikin","range":"2Y","quick":["ma20","x","ma20"]}]}';
        const r = readWorkspace(raw);
        expect(r.layout).toBe('single');
        expect(r.activeSlot).toBe(0);
        expect(r.uiScale).toBe(1);
        expect(r.slots[0]).toEqual({
            ...DEFAULT_WORKSPACE.slots[0],
            symbol: 'FPT',
            timeframe: '1D',
            seriesType: 'candlestick',
            range: '6M',
            indicators: [quickInstance('ma20')],
        });
        expect(r.slots).toHaveLength(8);
        expect(r.slots[1]!.symbol).toBe('FPT');
    });

    it('mã "<x>" ở ô 2 về mặc định của ô', () => {
        const raw = JSON.stringify({ version: 1, slots: [{}, {}, { symbol: '<x>' }] });
        expect(readWorkspace(raw).slots[2]!.symbol).toBe('HPG');
    });

    it('kẹp bề rộng thanh bên', () => {
        const width = (w: number) =>
            readWorkspace(JSON.stringify({ version: 1, sidebar: { width: w } })).sidebar.width;
        expect(width(9999)).toBe(560);
        expect(width(10)).toBe(260);
    });

    it('công cụ vẽ: thiếu thì mặc định, từng trường hỏng về mặc định riêng', () => {
        expect(readWorkspace('{"version":1}').tools).toEqual({
            cursor: 'cross',
            magnet: false,
            stay: false,
        });
        const raw = JSON.stringify({
            version: 1,
            tools: { cursor: 'laser', magnet: true, stay: 'yes' },
        });
        expect(readWorkspace(raw).tools).toEqual({ cursor: 'cross', magnet: true, stay: false });
        const eraser = JSON.stringify({ version: 1, tools: { cursor: 'eraser', stay: true } });
        expect(readWorkspace(eraser).tools).toEqual({
            cursor: 'eraser',
            magnet: false,
            stay: true,
        });
    });

    it('trang "details" cũ thành ngăn dự báo; người mới mở ở đó; trang đã chọn thì giữ', () => {
        const page = (page?: string) =>
            readWorkspace(JSON.stringify({ version: 1, sidebar: { page } })).sidebar.page;
        expect([page('details'), page(), page('news')]).toEqual(['forecast', 'forecast', 'news']);
        // Trang chỉ báo đã bỏ: ai đang mở nó thì về ngăn dự báo.
        expect(page('indicators')).toBe('forecast');
    });

    it('a watch list saved as the old default becomes the forecast once; chosen later, it stays', () => {
        const page = (version: number) =>
            readWorkspace(JSON.stringify({ version, sidebar: { page: 'watchlist' } })).sidebar.page;
        expect([1, 2, 3, 4].map(page)).toEqual(['forecast', 'forecast', 'forecast', 'watchlist']);
    });

    it('an older document from another device does not undo a watch list chosen since', () => {
        const doc = (version: number, page: string, layout = 'single') =>
            JSON.stringify({ version, layout, sidebar: { page, width: 400 } });
        const kept = readWorkspace(
            keepChosenPage(doc(3, 'watchlist', 'quad'), doc(4, 'watchlist')),
        );
        expect(kept).toMatchObject({ layout: 'quad', sidebar: { page: 'watchlist', width: 400 } });
        // Không có lựa chọn nào phải giữ, hay hai bản cùng đời: đúng nguyên bản máy chủ.
        for (const [theirs, mine] of [
            [doc(3, 'watchlist'), doc(3, 'watchlist')],
            [doc(3, 'watchlist'), doc(4, 'news')],
            [doc(3, 'watchlist'), null],
            [doc(4, 'news'), doc(4, 'watchlist')],
            ['{"a":1}', doc(4, 'watchlist')],
        ] as const)
            expect(keepChosenPage(theirs, mine)).toBe(theirs);
    });

    it('the settings of the old symbol page become the first cell', () => {
        const old = { timeframe: '1W', seriesType: 'line', range: '1Y', quick: ['rsi14'] };
        const r = readWorkspace(fromAssetChart(JSON.stringify(old)));
        expect(r.slots[0]).toMatchObject({ timeframe: '1W', seriesType: 'line', range: '1Y' });
        expect(r.slots[0]!.indicators).toEqual([quickInstance('rsi14')]);
        expect(r.slots[1]).toEqual(DEFAULT_WORKSPACE.slots[1]);
        expect(r.sidebar.page).toBe('forecast');
        for (const raw of [null, 'x{', '[]', '3']) expect(fromAssetChart(raw)).toBeNull();
    });

    it('trang "objects" của thanh bên đọc lại được', () => {
        const sidebar = { collapsed: false, width: 320, page: 'objects' };
        let raw: string | null = null;
        const storage = {
            getItem: () => null,
            setItem: (_k: string, v: string) => void (raw = v),
        } as unknown as Storage;
        writeWorkspace(ws({ sidebar: sidebar as TerminalWorkspace['sidebar'] }), storage);
        expect(readWorkspace(raw).sidebar).toEqual(sidebar);
    });

    it('giữ ô đang chọn khi bố cục đủ chỗ', () => {
        const raw = JSON.stringify({ version: 1, layout: 'eight', activeSlot: 7 });
        expect(readWorkspace(raw).activeSlot).toBe(7);
    });

    it('v1 quick migrates to instances', () => {
        const sidebar = { collapsed: true, width: 400, page: 'objects' };
        const tools = { cursor: 'dot', magnet: true, stay: true };
        const raw = JSON.stringify({
            version: 1,
            layout: 'two',
            sidebar,
            tools,
            slots: [{ symbol: 'FPT', quick: ['volume', 'ma50', 'nope'] }, { symbol: 'HPG' }],
        });
        const r = readWorkspace(raw);
        expect(r.version).toBe(4);
        expect(r.layout).toBe('two');
        expect(r.sidebar).toEqual(sidebar);
        expect(r.tools).toEqual(tools);
        expect(r.slots[0]!.indicators).toEqual([quickInstance('volume'), quickInstance('ma50')]);
        // Ô không có `quick` nhận bộ mặc định.
        expect(r.slots[1]!.indicators).toEqual([quickInstance('volume'), quickInstance('ma20')]);
        expect(r.slots[1]!.symbol).toBe('HPG');
    });

    it('v4 round trip', () => {
        const indicators: IndicatorInstance[] = [
            { id: 'rsi:a', defId: 'rsi', params: { length: 9 }, pane: 'main', height: 0.3 },
            { id: 'sma:b', defId: 'sma', hidden: true, plots: { '0': { color: '#123456' } } },
        ];
        const saved = setSlot(ws({ layout: 'quad', activeSlot: 2 }), 2, { indicators });
        let raw: string | null = null;
        const storage = {
            getItem: () => null,
            setItem: (_k: string, v: string) => void (raw = v),
        } as unknown as Storage;
        writeWorkspace(saved, storage);
        expect(JSON.parse(raw!).version).toBe(4);
        expect(readWorkspace(raw)).toEqual(saved);
        // Danh sách rỗng là lựa chọn của người dùng, không phải hỏng.
        const empty = setSlot(saved, 0, { indicators: [] });
        writeWorkspace(empty, storage);
        expect(readWorkspace(raw).slots[0]!.indicators).toEqual([]);
    });

    it('unknown version gives defaults', () => {
        for (const version of [0, 5, '2', '3', null]) {
            const raw = JSON.stringify({ version, layout: 'quad', slots: [{ symbol: 'FPT' }] });
            expect(readWorkspace(raw)).toEqual(DEFAULT_WORKSPACE);
        }
    });

    it('broken indicators drop one by one', () => {
        const many = Array.from({ length: 50 }, (_, n) => ({ id: `ema:n${n}`, defId: 'ema' }));
        // JSON.parse cho `__proto__` thành khoá riêng, đúng như dữ liệu đọc từ kho.
        const slot: unknown = JSON.parse(`{
            "symbol": "FPT",
            "indicators": [
                { "id": "vwap:a", "defId": "vwap" },
                { "id": "sma:a", "defId": "sma", "height": 7,
                  "params": { "length": -5, "__proto__": { "polluted": true } },
                  "plots": { "0": { "color": "red", "width": 9 } } },
                { "id": "sma:a", "defId": "sma", "hidden": true },
                ${JSON.stringify(many).slice(1, -1)}
            ]
        }`);
        const r = readWorkspace(JSON.stringify({ version: 2, slots: [slot, 'broken'] }));
        const list = r.slots[0]!.indicators;
        // Giá trị âm vẫn giữ: có hợp khai báo `input` hay không là việc của `effectiveParams`.
        expect(list[0]).toEqual({ id: 'sma:a', defId: 'sma', params: { length: -5 } });
        expect(list).toHaveLength(12);
        expect(list.slice(1).map((each) => each.id)).toEqual(
            many.slice(0, 11).map((each) => each.id),
        );
        expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
        // Ô hỏng cả khối về mặc định của ô đó; ô còn lại cũng vậy.
        expect(r.slots[1]).toEqual(DEFAULT_WORKSPACE.slots[1]);
        expect(r.slots[0]!.symbol).toBe('FPT');
    });

    // Phần "không ghi lại" kiểm ở mức store (`state/workspace.test.ts`): hàm đọc không có kho.
    it('version 2 opens as 4 with defaults', () => {
        const indicators = [{ id: 'rsi:a', defId: 'rsi' }];
        const r = readWorkspace(
            JSON.stringify({
                version: 2,
                layout: 'two',
                slots: [{ symbol: 'FPT', timeframe: '1W', indicators }],
            }),
        );
        expect(r.version).toBe(4);
        expect(r.layout).toBe('two');
        expect(r.slots[0]).toEqual({
            ...DEFAULT_WORKSPACE.slots[0],
            symbol: 'FPT',
            timeframe: '1W',
            indicators,
        });
        expect(r.slots[0]).toMatchObject({
            chartType: 'regular',
            chartTypeParams: DEFAULT_CHART_TYPE_PARAMS,
            realPrices: true,
            scale: { mode: 'linear', inverted: false, side: 'right' },
            compare: [],
            scaleBeforeCompare: null,
        });
        expect(r.chartSettings).toEqual({});
        expect(r.panel).toEqual({ open: false, height: 240, tab: 'data' });
    });

    it('a panel without a tab opens on data', () => {
        const panel = (saved: object) =>
            readWorkspace(JSON.stringify({ version: 3, panel: saved })).panel;
        expect(panel({ open: true, height: 300 })).toEqual({
            open: true,
            height: 300,
            tab: 'data',
        });
        expect(panel({ open: true, height: 300, tab: 'results' }).tab).toBe('results');
        // Lọc mã đã là một trang riêng.
        expect(panel({ open: true, height: 300, tab: 'scan' }).tab).toBe('tester');
    });

    it('an unknown tab falls back', () => {
        const raw = JSON.stringify({ version: 3, panel: { open: true, height: 300, tab: 'code' } });
        expect(readWorkspace(raw).panel).toEqual({ open: true, height: 300, tab: 'data' });
    });

    it('every new field falls back on its own', () => {
        const nine = ['FPT', 'HPG', 'fpt', '<x>', 'VCB', 'SSI', 'MWG', 'VIC', 'TCB'];
        // JSON.parse cho `__proto__` thành khoá riêng, đúng như dữ liệu đọc từ kho.
        const settings: unknown = JSON.parse(
            '{"upColor":"red","downColor":"#112233","precision":7,"rightMargin":12,"watermark":"yes","events":false,"__proto__":{"polluted":true}}',
        );
        const slot = (patch: Record<string, unknown>) => ({ symbol: 'FPT', ...patch });
        const raw = JSON.stringify({
            version: 3,
            panel: { open: true, height: 9999 },
            chartSettings: settings,
            slots: [
                slot({ timeframe: '0D', chartType: 'hollow', realPrices: 'no' }),
                slot({
                    timeframe: '61D',
                    chartTypeParams: {
                        renkoBox: { kind: 'percent', value: 1 },
                        kagiReversal: { kind: 'percent', value: 2.5 },
                        pnfBox: { kind: 'fixed', value: 0 },
                        pnfReversal: 11,
                        lineBreakLines: 2,
                    },
                }),
                slot({
                    timeframe: '5H',
                    compare: nine.map((symbol) => ({ symbol, hidden: symbol === 'HPG' })),
                    scale: { mode: 'magic', inverted: true, side: 'left' },
                    scaleBeforeCompare: 'logarithmic',
                }),
                slot({ timeframe: '3d', compare: 'FPT', scaleBeforeCompare: 'magic' }),
                slot({ compare: [], scaleBeforeCompare: 'logarithmic', realPrices: false }),
            ],
        });
        const r = readWorkspace(raw);
        const d = DEFAULT_WORKSPACE.slots[0]!;
        expect(r.panel).toEqual({ open: true, height: 240, tab: 'data' });
        expect(r.chartSettings).toEqual({ downColor: '#112233', rightMargin: 12, events: false });
        expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
        expect(r.slots[0]).toMatchObject({
            timeframe: '1D',
            chartType: 'regular',
            realPrices: true,
        });
        expect(r.slots[1]!.timeframe).toBe('1D');
        expect(r.slots[1]!.chartTypeParams).toEqual({
            ...d.chartTypeParams,
            kagiReversal: { kind: 'percent', value: 2.5 },
            lineBreakLines: 2,
        });
        expect(r.slots[2]!.timeframe).toBe('1D');
        expect(r.slots[2]!.compare).toEqual([
            { symbol: 'FPT' },
            { symbol: 'HPG', hidden: true },
            { symbol: 'VCB' },
            { symbol: 'SSI' },
            { symbol: 'MWG' },
        ]);
        // Đang so sánh: thang luôn là phần trăm, thang đã nhớ giữ nguyên.
        expect(r.slots[2]!.scale).toEqual({ mode: 'percentage', inverted: true, side: 'left' });
        expect(r.slots[2]!.scaleBeforeCompare).toBe('logarithmic');
        // Chỉ nhận dạng chuẩn: `3d` không phải cách kho tự ghi.
        expect(r.slots[3]).toMatchObject({
            timeframe: '1D',
            compare: [],
            scaleBeforeCompare: null,
        });
        // Không còn mục so sánh nào thì không còn thang để trả.
        expect(r.slots[4]).toMatchObject({ scaleBeforeCompare: null, realPrices: false });
    });

    it('a saved comparing slot on another scale loads on percent and remembers that scale', () => {
        const compare = [{ symbol: 'HPG' }];
        const log = { mode: 'logarithmic', inverted: false, side: 'right' };
        const raw = JSON.stringify({
            ...DEFAULT_WORKSPACE,
            slots: [
                { ...DEFAULT_WORKSPACE.slots[0], compare, scale: log, scaleBeforeCompare: null },
                {
                    ...DEFAULT_WORKSPACE.slots[1],
                    compare,
                    scale: log,
                    scaleBeforeCompare: 'linear',
                },
            ],
        });
        const r = readWorkspace(raw);
        expect(r.slots[0]!.scale.mode).toBe('percentage');
        expect(r.slots[0]!.scaleBeforeCompare).toBe('logarithmic');
        // Thang đã nhớ có sẵn thì giữ nó.
        expect(r.slots[1]!.scale.mode).toBe('percentage');
        expect(r.slots[1]!.scaleBeforeCompare).toBe('linear');
    });

    it('custom timeframes survive a round trip', () => {
        let saved = DEFAULT_WORKSPACE;
        ['3D', '2W', '6M'].forEach((timeframe, i) => {
            saved = applySync(saved, i, { timeframe });
        });
        const r = readWorkspace(JSON.stringify(saved));
        expect(r.slots.slice(0, 3).map((s) => s.timeframe)).toEqual(['3D', '2W', '6M']);
        expect(r).toEqual(saved);
    });
});

describe('comparisons', () => {
    it('first comparison turns percent on and remembers the old mode', () => {
        const log = setSlot(DEFAULT_WORKSPACE, 0, {
            scale: { mode: 'logarithmic', inverted: false, side: 'right' },
        });
        const one = addComparison(log, 0, 'hpg');
        expect(one.slots[0]!.compare).toEqual([{ symbol: 'HPG' }]);
        expect(one.slots[0]!.scale.mode).toBe('percentage');
        expect(one.slots[0]!.scaleBeforeCompare).toBe('logarithmic');
        // Mục thứ hai không ghi đè thang đã nhớ.
        const two = addComparison(one, 0, 'VCB');
        expect(two.slots[0]!.scaleBeforeCompare).toBe('logarithmic');
        expect(two.slots[1]).toBe(log.slots[1]);
        const back = removeComparison(removeComparison(two, 0, 'HPG'), 0, 'VCB');
        expect(back.slots[0]!.scale.mode).toBe('logarithmic');
        expect(back.slots[0]!.scaleBeforeCompare).toBeNull();
        expect(back.slots[0]!.compare).toEqual([]);
    });

    it('last comparison always gives the remembered mode back: the scale is locked meanwhile', () => {
        const on = addComparison(DEFAULT_WORKSPACE, 0, 'HPG');
        const changed = setSlot(on, 0, { scale: { ...on.slots[0]!.scale, mode: 'logarithmic' } });
        const off = removeComparison(changed, 0, 'HPG');
        expect(off.slots[0]!.scale.mode).toBe('linear');
        expect(off.slots[0]!.scaleBeforeCompare).toBeNull();
        // Không có thang đã nhớ thì về tuyến tính.
        const lost = setSlot(on, 0, { scaleBeforeCompare: null });
        expect(removeComparison(lost, 0, 'HPG').slots[0]!.scale.mode).toBe('linear');
    });

    it('comparison rules', () => {
        let full = DEFAULT_WORKSPACE;
        for (const symbol of ['A1', 'A2', 'A3', 'A4', 'A5']) full = addComparison(full, 0, symbol);
        expect(full.slots[0]!.compare).toHaveLength(MAX_COMPARE);
        expect(addComparison(full, 0, 'A6')).toBe(full);
        expect(addComparison(full, 0, 'A3')).toBe(full);
        for (const bad of ['<script>', '', 'X'.repeat(21)])
            expect(addComparison(DEFAULT_WORKSPACE, 0, bad)).toBe(DEFAULT_WORKSPACE);
        expect(addComparison(DEFAULT_WORKSPACE, 9, 'HPG')).toBe(DEFAULT_WORKSPACE);
        expect(removeComparison(full, 0, 'ZZZ')).toBe(full);
        const hidden = toggleComparisonHidden(full, 0, 'A2');
        expect(hidden.slots[0]!.compare[1]).toEqual({ symbol: 'A2', hidden: true });
        expect(toggleComparisonHidden(hidden, 0, 'A2').slots[0]!.compare[1]).toEqual({
            symbol: 'A2',
        });
        expect(toggleComparisonHidden(full, 0, 'ZZZ')).toBe(full);
    });

    it('a duplicate is refused below the limit, in any case', () => {
        const one = addComparison(DEFAULT_WORKSPACE, 0, 'HPG');
        expect(addComparison(one, 0, 'HPG')).toBe(one);
        expect(addComparison(one, 0, ' hpg ')).toBe(one);
    });

    it('remove and hide read the symbol the way add does', () => {
        const one = addComparison(DEFAULT_WORKSPACE, 0, 'HPG');
        expect(toggleComparisonHidden(one, 0, 'hpg').slots[0]!.compare).toEqual([
            { symbol: 'HPG', hidden: true },
        ]);
        expect(removeComparison(one, 0, ' hpg ').slots[0]!.compare).toEqual([]);
        expect(removeComparison(one, 0, '<x>')).toBe(one);
    });
});

describe('chart settings and panel', () => {
    it('chart settings store only changes and reset clears them', () => {
        const one = setChartSettings(DEFAULT_WORKSPACE, { upColor: '#00ff00', precision: 2 });
        expect(one.chartSettings).toEqual({ upColor: '#00ff00', precision: 2 });
        const two = setChartSettings(one, { upColor: undefined, gridVertical: false });
        expect(two.chartSettings).toEqual({ precision: 2, gridVertical: false });
        expect('upColor' in two.chartSettings).toBe(false);
        expect(JSON.parse(JSON.stringify(two)).chartSettings).toEqual(two.chartSettings);
        expect(resetChartSettings(two).chartSettings).toEqual({});
        expect(readChartSettings(null)).toEqual({});
    });

    it('panel height is clamped', () => {
        expect(setPanel(DEFAULT_WORKSPACE, { height: 9999 }).panel).toEqual({
            open: false,
            height: 720,
            tab: 'data',
        });
        expect(setPanel(DEFAULT_WORKSPACE, { open: true, height: 10 }).panel).toEqual({
            open: true,
            height: 140,
            tab: 'data',
        });
        expect(setPanel(DEFAULT_WORKSPACE, { tab: 'editor' }).panel.tab).toBe('editor');
        expect(setPanel(DEFAULT_WORKSPACE, { height: Number.NaN }).panel.height).toBe(240);
    });

    it('a bad value is ignored, not a reason to drop the saved one', () => {
        const one = setChartSettings(DEFAULT_WORKSPACE, { upColor: '#00ff00', rightMargin: 5 });
        const two = setChartSettings(one, { upColor: 'red', rightMargin: 99, gridVertical: false });
        expect(two.chartSettings).toEqual({
            upColor: '#00ff00',
            rightMargin: 5,
            gridVertical: false,
        });
    });

    it('a change that changes nothing returns the same workspace', () => {
        const one = setChartSettings(DEFAULT_WORKSPACE, { upColor: '#00ff00' });
        expect(setChartSettings(one, { upColor: '#00ff00' })).toBe(one);
        expect(setChartSettings(one, { upColor: 'red', downColor: undefined })).toBe(one);
        expect(setChartSettings(DEFAULT_WORKSPACE, {})).toBe(DEFAULT_WORKSPACE);
        expect(setPanel(DEFAULT_WORKSPACE, { open: false, height: 240 })).toBe(DEFAULT_WORKSPACE);
        expect(setPanel(DEFAULT_WORKSPACE, { height: Number.NaN })).toBe(DEFAULT_WORKSPACE);
    });

    it('every default slot owns its nested objects', () => {
        const [a, b] = DEFAULT_WORKSPACE.slots as [ChartSlot, ChartSlot];
        expect(a.chartTypeParams).not.toBe(b.chartTypeParams);
        expect(a.chartTypeParams.renkoBox).not.toBe(b.chartTypeParams.renkoBox);
        expect(a.chartTypeParams.renkoBox).not.toBe(DEFAULT_CHART_TYPE_PARAMS.renkoBox);
        expect(a.scale).not.toBe(b.scale);
        expect(a.compare).not.toBe(b.compare);
        const [c, d] = readWorkspace('{"version":2}').slots as [ChartSlot, ChartSlot];
        expect(c.chartTypeParams.renkoBox).not.toBe(d.chartTypeParams.renkoBox);
        expect(c.chartTypeParams.renkoBox).not.toBe(a.chartTypeParams.renkoBox);
    });
});

describe('applySync', () => {
    it('đồng bộ mã khi bật, chỉ ô đó khi tắt', () => {
        const on = applySync(ws({ sync: { ...DEFAULT_WORKSPACE.sync, symbol: true } }), 0, {
            symbol: 'SSI',
        });
        expect(on.slots.every((s) => s.symbol === 'SSI')).toBe(true);
        const off = applySync(DEFAULT_WORKSPACE, 0, { symbol: 'SSI' });
        expect(off.slots.map((s) => s.symbol)).toEqual([
            'SSI',
            ...DEFAULT_WORKSPACE.slots.slice(1).map((s) => s.symbol),
        ]);
    });

    it('trục khung giờ độc lập với trục mã', () => {
        const on = applySync(ws({ sync: { ...DEFAULT_WORKSPACE.sync, timeframe: true } }), 0, {
            timeframe: '1W',
        });
        expect(on.slots.every((s) => s.timeframe === '1W')).toBe(true);
        expect(on.slots.map((s) => s.symbol)).toEqual(DEFAULT_WORKSPACE.slots.map((s) => s.symbol));
    });

    it('a timeframe not in canonical form is ignored', () => {
        for (const timeframe of ['3d', '61D', '5H', ''])
            expect(applySync(DEFAULT_WORKSPACE, 0, { timeframe })).toBe(DEFAULT_WORKSPACE);
        // Mã đi cùng vẫn được đổi.
        const r = applySync(DEFAULT_WORKSPACE, 0, { symbol: 'SSI', timeframe: '3d' });
        expect(r.slots[0]).toMatchObject({ symbol: 'SSI', timeframe: '1D' });
    });
});

describe('setLayout', () => {
    it('đưa ô chọn và ô phóng to về trong phạm vi, không đổi slots', () => {
        const from = ws({ layout: 'eight', activeSlot: 6, maximizedSlot: 5 });
        const to = setLayout(from, 'quad');
        expect(to.activeSlot).toBe(0);
        expect(to.maximizedSlot).toBeNull();
        expect(to.slots).toBe(from.slots);
    });
});

describe('visibleSlots', () => {
    it('theo chế độ, bố cục và ô phóng to', () => {
        expect(visibleSlots(ws({ layout: 'eight', activeSlot: 3 }), 'phone')).toEqual([3]);
        expect(visibleSlots(ws({ layout: 'quad' }), 'desktop')).toEqual([0, 1, 2, 3]);
        expect(visibleSlots(ws({ layout: 'quad', maximizedSlot: 2 }), 'desktop')).toEqual([2]);
    });
});

describe('rememberSymbol, openSymbol, writeWorkspace', () => {
    it('giữ 8 mã, mới nhất trước, không trùng', () => {
        let w = DEFAULT_WORKSPACE;
        for (let i = 0; i < 9; i++) w = rememberSymbol(w, `S${i}`);
        expect(w.recentSymbols).toHaveLength(8);
        expect(w.recentSymbols[0]).toBe('S8');
        w = rememberSymbol(w, 'S3');
        expect(w.recentSymbols[0]).toBe('S3');
        expect(w.recentSymbols.filter((s) => s === 'S3')).toHaveLength(1);
    });

    it('openSymbol đặt mã vào ô đang chọn và danh sách gần đây', () => {
        const r = openSymbol(DEFAULT_WORKSPACE, 'HPG');
        expect(r.slots[0]!.symbol).toBe('HPG');
        expect(r.recentSymbols[0]).toBe('HPG');
    });

    it('writeWorkspace trả failed khi setItem ném lỗi hoặc không có kho', () => {
        const bad = {
            setItem: () => {
                throw new Error('SecurityError');
            },
        } as unknown as Storage;
        expect(writeWorkspace(DEFAULT_WORKSPACE, bad)).toBe('failed');
        expect(writeWorkspace(DEFAULT_WORKSPACE, null)).toBe('failed');
    });

    it('indicators this version does not know survive a read and a write, in place', () => {
        const indicators = [
            { id: 'next:a', defId: 'next', params: { length: 5 } },
            { id: 'sma:a', defId: 'sma' },
            { id: 'later:a', defId: 'later' },
        ];
        const read = readWorkspace(JSON.stringify({ version: 4, slots: [{ indicators }] }));
        expect(read.slots[0]!.indicators).toEqual([{ id: 'sma:a', defId: 'sma' }]);
        let written = '';
        const storage = {
            getItem: () => null,
            setItem: (_k: string, v: string) => void (written = v),
        } as unknown as Storage;
        expect(writeWorkspace(read, storage)).toBe('saved');
        const [slot] = JSON.parse(written).slots;
        expect(slot.indicators).toEqual(indicators);
        expect(slot).not.toHaveProperty('unknownIndicators');
        // Bản của máy khác cũng qua một lần đọc rồi ghi.
        const older = JSON.stringify({ version: 3, slots: [{ indicators }] });
        const device = JSON.stringify({ version: 4, sidebar: { page: 'watchlist' } });
        expect(JSON.parse(keepChosenPage(older, device)).slots[0].indicators).toEqual(indicators);
    });
});
