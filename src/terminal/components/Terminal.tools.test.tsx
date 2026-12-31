// @vitest-environment happy-dom
// Lối vào của lọc mã, kiểm thử và cảnh báo. Ô, host, trình soạn và hai bảng đều là bản giả; nút của
// trình soạn thật có ca riêng ở `editor/EditorPanel.test.tsx`.
import { createSignal, onCleanup, onMount } from 'solid-js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library';
import type { ContextMenuEvent, Drawing } from '@merix/chart';
import { PriceScale } from '../../../packages/chart/src/scales/price-scale';
import type { CellStatus } from '../chartCell';
import type { BarsRef, UserInfo } from '../formula/protocol';
import { terminalT } from '../i18n';
import { fakeUserHost, ready } from '../indicators/fakeUserHost';
import type { IndicatorInstance, WantedIndicator } from '../indicators/instance';
import type { IndicatorReading } from '../indicators/layer';
import { LAYOUT_QUERIES } from '../workspace/layout-mode';
import { DEFAULT_WORKSPACE, WORKSPACE_KEY } from '../workspace/storage';
import type { EditorPanelProps } from './editor/EditorPanel';
import { fakeMarket } from './symbol/fixture';
import { Terminal, type TerminalProps } from './Terminal';
import type { AlertsPanelProps } from './tools/AlertsPanel';
import type { TesterPanelProps } from './tools/TesterPanel';

const tt = terminalT('vi');

// Nạp sẵn: lần biên dịch đầu lúc máy bận có thể quá hạn 1 giây của `findBy…`.
beforeAll(async () => {
    await Promise.all([
        import('./panel/BottomPanel'),
        import('./panel/DataWindow'),
        import('./CommandPalette'),
        import('./drawing/ContextMenu'),
        import('./Watchlist'),
    ]);
}, 30_000);

/** Hai bảng giả: đếm lần nạp chunk, lần gắn, lần gỡ, và giữ prop của lần gắn gần nhất. */
const tools = vi.hoisted(() => {
    const one = () => ({
        loads: 0,
        mounts: 0,
        unmounts: 0,
        fail: false,
        props: undefined as unknown,
    });
    return { tester: one(), alerts: one() };
});
const fakeTool = vi.hoisted(() => (kind: 'tester' | 'alerts') => (props: unknown) => {
    if (tools[kind].fail) throw new Error('panel failed');
    tools[kind].props = props;
    onMount(() => tools[kind].mounts++);
    onCleanup(() => tools[kind].unmounts++);
    return document.createTextNode(`fake ${kind}`);
});
vi.mock('./tools/TesterPanel', () => {
    tools.tester.loads++;
    return { TesterPanel: fakeTool('tester') };
});
vi.mock('./tools/AlertsPanel', () => {
    tools.alerts.loads++;
    return { AlertsPanel: fakeTool('alerts') };
});
const tester = () => tools.tester.props as TesterPanelProps;
const alerts = () => tools.alerts.props as AlertsPanelProps;
const mounted = (kind: keyof typeof tools, times = 1) =>
    vi.waitFor(() => expect(tools[kind].mounts).toBe(times));

const host = vi.hoisted(() => ({ made: 0, infos: {} as Record<string, unknown> }));
vi.mock('../formula/userHost', () => ({
    createUserHost: () => {
        host.made++;
        return fakeUserHost(host.infos as Record<string, UserInfo>).host;
    },
}));

const editor = vi.hoisted(() => ({ props: undefined as unknown }));
vi.mock('./editor/EditorPanel', () => ({
    EditorPanel: (props: EditorPanelProps) => {
        editor.props = props;
        return (
            <>
                <p>fake editor</p>
                <button>fake send</button>
            </>
        );
    },
}));

interface FakeCell {
    ready(): void;
    menu(event: Partial<ContextMenuEvent>): void;
    draw(drawing: Drawing): void;
    ref: BarsRef;
    close: number;
    /** Trục giá thật của engine, khung cao 400: 50,0049 ở đỉnh, mỗi điểm ảnh 0,059 nghìn đồng. */
    scale: PriceScale;
    replaying: boolean;
    readings: Partial<IndicatorReading>[];
}
const cells: FakeCell[] = [];
vi.mock('../chartCell', async () => {
    const { fakeDrawings } = await import('../drawings/fakeDrawings');
    return {
        shapeKey: () => '',
        mountChartCell: (_el: HTMLElement, opts: { state: { symbol: string } }) => {
            const statuses = new Set<(s: CellStatus) => void>();
            const menus = new Set<(e: ContextMenuEvent) => void>();
            const drawings = fakeDrawings();
            const off = () => () => {};
            const on =
                <T,>(set: Set<T>) =>
                (cb: T) => {
                    set.add(cb);
                    return () => set.delete(cb);
                };
            const { symbol } = opts.state;
            const cell: FakeCell = {
                ready: () =>
                    statuses.forEach((cb) =>
                        cb({
                            kind: 'ready',
                            first: '2026-01-02',
                            last: '2026-12-29',
                            unit: 'VND',
                            symbol,
                            priceBasis: null,
                        }),
                    ),
                menu: (event) =>
                    menus.forEach((cb) =>
                        cb({ x: 40, y: 60, drawingId: null, region: 'plot', ...event }),
                    ),
                draw: (drawing) => void drawings.edit(drawing),
                ref: {
                    symbol,
                    timeframe: '1D',
                    lastSession: '2026-12-29',
                    priceBasis: 'basis-1',
                    plain: true,
                },
                close: 47.1,
                scale: new PriceScale({ topMarginRatio: 0, bottomMarginRatio: 0 }),
                replaying: false,
                readings: [],
            };
            cell.scale.setHeight(400);
            cell.scale.setManualRange(50.0049 - 400 * 0.059, 50.0049);
            cells.push(cell);
            return {
                chart: {
                    paneRect: () => ({ x: 0, y: 10, width: 700, height: 400 }),
                    panes: () => [{ id: 'main', heightRatio: 1 }],
                    subscribeLayoutChange: off,
                    drawings: () => drawings,
                    setCrosshairStyle() {},
                    subscribeMeasure: off,
                    subscribeContextMenu: on(menus),
                    priceScale: () => cell.scale,
                    bars: () => [],
                    barCount: () => 0,
                    barAt: () => undefined,
                },
                setState: async () => {},
                destroy() {},
                readout: () => ({
                    bar: null,
                    real: { close: cell.close },
                    prevClose: null,
                    compare: [],
                    indicators: cell.readings.map((each) => ({
                        paneId: 'main',
                        values: [],
                        hidden: false,
                        error: false,
                        pending: false,
                        failure: null,
                        ...each,
                    })),
                }),
                layer: { onHeights: off, onAsync: off },
                onCompareStatus: off,
                onCrosshair: off,
                onCrosshairPin: off,
                onVisibleRange: off,
                onView: off,
                applySettings() {},
                settingDefaults: () => ({}),
                goTo: async () => ({ reached: true, earliest: 0 }),
                isReplaying: () => cell.replaying,
                showLinkedCrosshair() {},
                setVisibleTimeRange() {},
                visibleTimeRange: () => null,
                barIndexAt: () => -1,
                barsRef: () => cell.ref,
                reload: async () => {},
                onStatus(cb: (s: CellStatus) => void) {
                    cb({ kind: 'loading' });
                    return on(statuses)(cb);
                },
            };
        },
    };
});

let data: Map<string, string>;
beforeEach(() => {
    cells.length = 0;
    for (const each of Object.values(tools))
        Object.assign(each, { mounts: 0, unmounts: 0, fail: false, props: undefined });
    Object.assign(host, { made: 0, infos: {} });
    data = new Map();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        removeItem: (k: string) => void data.delete(k),
        key: (i: number) => [...data.keys()][i] ?? null,
        get length() {
            return data.size;
        },
    });
    layoutIs('desktop');
    vi.stubGlobal('fetch', vi.fn(fakeMarket));
});
afterEach(() => {
    cleanup();
    delete document.documentElement.dataset.account;
    history.replaceState(null, '', '/');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

function layoutIs(mode: 'desktop' | 'phone') {
    vi.stubGlobal('matchMedia', (query: string) => ({
        matches: mode === 'phone' && query === LAYOUT_QUERIES.phone,
        media: query,
        addEventListener() {},
        removeEventListener() {},
    }));
}

const saved = () => JSON.parse(data.get(WORKSPACE_KEY)!) as typeof DEFAULT_WORKSPACE;
const notices = () => document.querySelector<HTMLElement>('.terminal-notices')!;
const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((done) => setTimeout(done, 0));
};
const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
const tab = (name: string) => screen.findByRole('tab', { name });
const dataTab = { open: true, height: 240, tab: 'data' as const };

function open(
    indicators: readonly IndicatorInstance[] = [],
    {
        hash = '',
        panel = DEFAULT_WORKSPACE.panel,
        /** Có thì hai biểu đồ cạnh nhau; ô đầu đang chọn. */
        second = undefined as
            { symbol: string; indicators: readonly IndicatorInstance[] } | undefined,
        props = {} as Partial<TerminalProps>,
    } = {},
) {
    const shown = [{ symbol: 'FPT', indicators }, second];
    const slots = DEFAULT_WORKSPACE.slots.map((slot, i) => ({ ...slot, ...shown[i] }));
    const layout = second ? 'two' : 'single';
    data.set(WORKSPACE_KEY, JSON.stringify({ ...DEFAULT_WORKSPACE, layout, slots, panel }));
    history.replaceState(null, '', `/asset/FPT${hash}`);
    render(() => <Terminal symbol="FPT" locale="vi" {...props} />);
}
/** Các lần sang trang khác. */
const leaving = () => ({
    assign: vi.spyOn(location, 'assign').mockImplementation(() => {}),
    replace: vi.spyOn(location, 'replace').mockImplementation(() => {}),
});

const shape = (extra: Partial<Drawing> = {}): Drawing => ({
    id: 'd-1',
    kind: 'trendline',
    anchors: [
        { time: 1000, price: 40 },
        { time: 2000, price: 44 },
    ],
    style: {
        color: '#60A5FA',
        lineWidth: 1,
        lineStyle: 'solid',
        opacity: 1,
        fill: false,
        fontSize: 12,
    },
    locked: false,
    visible: true,
    ...extra,
});

describe('the panels', () => {
    it('nothing new is loaded until a panel opens', async () => {
        open([], { panel: dataTab });
        await vi.waitFor(() => expect(document.querySelector('.data-window')).not.toBeNull());
        await settle();
        expect([tools.tester.loads, tools.alerts.loads]).toEqual([0, 0]);
        fireEvent.click(await tab('Kiểm thử'));
        await mounted('tester');
        expect([tools.tester.loads, tools.alerts.loads]).toEqual([1, 0]);
        expect(host.made).toBe(0);
    });

    it('switching tabs keeps a panel, closing the bottom panel drops it', async () => {
        open([], { panel: dataTab });
        fireEvent.click(await tab('Kiểm thử'));
        await mounted('tester');
        const view = screen.getByText('fake tester');
        fireEvent.click(await tab('Dữ liệu'));
        expect(view.closest('[hidden]')).not.toBeNull();
        fireEvent.click(await tab('Kiểm thử'));
        expect(view.closest('[hidden]')).toBeNull();
        expect(tools.tester).toMatchObject({ mounts: 1, unmounts: 0 });
        expect(saved().panel).toEqual({ open: true, height: 360, tab: 'tester' });
        fireEvent.click(screen.getByRole('button', { name: tt('panel.close') }));
        expect(tools.tester.unmounts).toBe(1);
    });

    it('the bell opens the alerts page beside the chart', async () => {
        document.documentElement.dataset.account = '7';
        open();
        fireEvent.click(screen.getByRole('button', { name: 'Cảnh báo' }));
        await mounted('alerts');
        expect(screen.getByRole('complementary').textContent).toContain('fake alerts');
        expect(alerts()).toMatchObject({ draft: null, signedIn: true });
        expect(saved().sidebar.page).toBe('alerts');
    });

    it('a panel that cannot be drawn closes and says so', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        open([], { panel: dataTab });
        tools.tester.fail = true;
        fireEvent.click(await tab('Kiểm thử'));
        await vi.waitFor(() => expect(notices().textContent).toContain(tt('panel.loadFailed')));
        expect(saved().panel.tab).toBe('data');
        tools.tester.fail = false;
        fireEvent.click(await tab('Kiểm thử'));
        await mounted('tester');
    });

    it('alerts read the last close of the chart', async () => {
        open();
        cells[0]!.ready();
        fireEvent.click(screen.getByRole('button', { name: 'Cảnh báo' }));
        await mounted('alerts');
        expect(alerts().lastClose('FPT')).toBe(47.1);
        expect(alerts().lastClose('HPG')).toBeNull();
        // Đang phát lại thì nến cuối là nến cũ.
        cells[0]!.replaying = true;
        expect(alerts().lastClose('FPT')).toBeNull();
    });
});

describe('the chart menu', () => {
    it('the chart menu proposes the price under the pointer', async () => {
        open();
        cells[0]!.ready();
        cells[0]!.menu({ y: 60 });
        // 50.0049 − 50 × 0.059: làm tròn hai chữ số lẻ, và mức gửi đi đúng là số đã hiện.
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Cảnh báo tại 47.05' }));
        await mounted('alerts');
        expect(alerts().draft).toEqual({
            kind: 'PRICE',
            symbol: 'FPT',
            priceBasis: 'basis-1',
            level: 47.05,
            n: 1,
        });
        cells[0]!.menu({ y: 60 });
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Cảnh báo tại 47.05' }));
        expect(alerts().draft!.n).toBe(2);
        // Đóng trang rồi mở lại: yêu cầu cũ không quay về.
        fireEvent.click(screen.getByRole('button', { name: 'Cảnh báo' }));
        fireEvent.click(screen.getByRole('button', { name: 'Cảnh báo' }));
        await mounted('alerts', 2);
        expect(alerts().draft).toBeNull();
    });

    it('an inverted scale still proposes the price under the pointer', async () => {
        open();
        cells[0]!.ready();
        cells[0]!.scale.setInverted(true);
        cells[0]!.menu({ y: 60 });
        // Đáy khung thường lên đỉnh: 26.4049 + 50 × 0.059.
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Cảnh báo tại 29.35' }));
        await mounted('alerts');
        expect(alerts().draft).toMatchObject({ level: 29.35 });
    });

    it('with two charts, each menu speaks of its own symbol', async () => {
        host.infos = { 'lib:7': ready({ name: 'Sóng', signals: ['BUY'] }) };
        const inst: IndicatorInstance = { id: 'lib:7:a', defId: 'lib:7' };
        open([], { second: { symbol: 'HPG', indicators: [inst] } });
        const [first, second] = [cells[0]!, cells[1]!];
        second.readings = [{ id: inst.id }];
        first.ready();
        second.ready();
        await vi.waitFor(() => expect(host.made).toBe(1));
        await settle();
        // Ô đầu đang chọn; bấm vào ô kia thì trình duyệt đưa tiêu điểm vào nó.
        const button = document.querySelector<HTMLElement>('.legend-row [aria-haspopup]')!;
        button.focus();
        fireEvent.click(button);
        fireEvent.click(screen.getByRole('menuitem', { name: 'Kiểm thử' }));
        await mounted('tester');
        expect(tester().target!.defId).toBe('lib:7');
        await vi.waitFor(() => expect(tester().chart!.symbol).toBe('HPG'));

        second.menu({ y: 60 });
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Cảnh báo tại 47.05' }));
        await mounted('alerts');
        expect(alerts().draft).toMatchObject({ kind: 'PRICE', symbol: 'HPG' });
        first.menu({ y: 60 });
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Cảnh báo tại 47.05' }));
        expect(alerts().draft).toMatchObject({ kind: 'PRICE', symbol: 'FPT' });
    });

    it('one symbol in two charts: the request carries the price basis of the chart that was clicked', async () => {
        open([], { second: { symbol: 'FPT', indicators: [] } });
        const [first, second] = [cells[0]!, cells[1]!];
        first.ready();
        second.ready();
        // Ô đầu vừa tải lại giá đã điều chỉnh, ô kia còn vẽ giá cũ.
        first.ref = { ...first.ref, priceBasis: 'basis-2' };
        second.menu({ y: 60 });
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Cảnh báo tại 47.05' }));
        await mounted('alerts');
        expect(alerts().draft).toMatchObject({ symbol: 'FPT', priceBasis: 'basis-1' });
    });

    it('a click below the price pane proposes nothing', async () => {
        open();
        cells[0]!.ready();
        cells[0]!.menu({ y: 450 });
        await screen.findByRole('menuitem', { name: tt('menu.resetView') });
        expect(screen.queryByRole('menuitem', { name: /Cảnh báo/ })).toBeNull();
    });

    it('a rectangle offers no alert', async () => {
        open();
        cells[0]!.ready();
        await settle();
        cells[0]!.draw(shape({ kind: 'rectangle' }));
        cells[0]!.menu({ drawingId: 'd-1' });
        await screen.findByRole('menuitem', { name: tt('drawing.duplicate') });
        expect(screen.queryByRole('menuitem', { name: /Cảnh báo/ })).toBeNull();
    });

    it('a line carries its shape, the scale it was drawn on, and whether the candles were daily', async () => {
        open();
        cells[0]!.ready();
        cells[0]!.scale.setMode('logarithmic');
        // Tài liệu hình vẽ nạp xong mới vẽ, kẻo nó thay mất hình.
        await settle();
        cells[0]!.draw(shape());
        const place = async () => {
            cells[0]!.menu({ drawingId: 'd-1' });
            fireEvent.click(
                await screen.findByRole('menuitem', { name: 'Cảnh báo trên hình này' }),
            );
        };
        await place();
        await mounted('alerts');
        expect(alerts().draft).toEqual({
            kind: 'DRAWING',
            symbol: 'FPT',
            priceBasis: 'basis-1',
            geometry: { anchors: shape().anchors, flat: false, log: true },
            name: expect.stringContaining('40.00 → 44.00'),
            daily: true,
            n: 1,
        });
        cells[0]!.ref = { ...cells[0]!.ref, timeframe: '1W' };
        await place();
        expect(alerts().draft).toMatchObject({ daily: false, n: 2 });
        cells[0]!.ref = { ...cells[0]!.ref, timeframe: '1D', plain: false };
        await place();
        expect(alerts().draft).toMatchObject({ daily: false, n: 3 });
    });
});

describe('the menu of an indicator', () => {
    const value = (title: string, alertable = true) => ({
        plotId: alertable ? title.toLowerCase() : undefined,
        title,
        color: '#fff',
        value: 1,
    });
    const menuOf = async (inst: IndicatorInstance, reading: Partial<IndicatorReading>) => {
        open([inst]);
        cells[0]!.readings = [{ id: inst.id, ...reading }];
        cells[0]!.ready();
        await frame();
        await settle();
        fireEvent.click(document.querySelector('.legend-row [aria-haspopup]')!);
        return screen.getAllByRole('menuitem').map((each) => each.textContent);
    };

    it('one line: an alert on it, with the settings in use', async () => {
        const inst: IndicatorInstance = { id: 'sma:a', defId: 'sma', params: { length: 50 } };
        const names = await menuOf(inst, { values: [value('SMA')] });
        expect(names).toContain('Đặt cảnh báo trên đường này');
        expect(names).not.toContain('Kiểm thử');
        fireEvent.click(screen.getByRole('menuitem', { name: 'Đặt cảnh báo trên đường này' }));
        await mounted('alerts');
        expect(alerts().draft).toEqual({
            kind: 'INDICATOR',
            symbol: 'FPT',
            priceBasis: 'basis-1',
            target: { defId: 'sma', params: { length: 50, src: 'close' }, name: 'SMA 50' },
            rev: 0,
            plotId: 'sma',
            name: 'SMA 50',
            daily: true,
            n: 1,
        });
    });

    it('an alert on a user formula keeps the name and revision of the click', async () => {
        const info = (name: string, rev: number) => ({ ...ready({ name }), rev });
        host.infos = { 'custom:a': info('Sóng', 4) };
        await menuOf({ id: 'custom:a:1', defId: 'custom:a' }, { values: [value('Đường')] });
        await vi.waitFor(() => expect(host.made).toBe(1));
        await settle();
        fireEvent.click(screen.getByRole('menuitem', { name: 'Đặt cảnh báo trên đường này' }));
        await mounted('alerts');
        host.infos['custom:a'] = info('Tên mới', 5);
        expect(alerts().draft).toMatchObject({ rev: 4, target: { name: 'Sóng' } });
    });

    it('several lines: one entry each, none for a line without a value today', async () => {
        const inst: IndicatorInstance = { id: 'bbands:a', defId: 'bbands' };
        const names = await menuOf(inst, {
            values: [value('Upper'), value('Lagging', false), value('Lower')],
        });
        const alertNames = names.filter((name) => name?.includes('ảnh báo'));
        expect(alertNames).toHaveLength(2);
        fireEvent.click(screen.getByRole('menuitem', { name: alertNames[1]! }));
        await mounted('alerts');
        expect(alerts().draft).toMatchObject({ plotId: 'lower' });
    });

    it('a formula that buys can be tested, and is among the choices', async () => {
        host.infos = {
            'lib:7': ready({ name: 'Sóng', signals: ['BUY', 'SELL'] }),
            'lib:8': ready({ name: 'Khác', signals: ['FILTER'] }),
        };
        const inst: IndicatorInstance = { id: 'lib:7:a', defId: 'lib:7' };
        open([inst, { id: 'lib:8:a', defId: 'lib:8' }]);
        cells[0]!.readings = [{ id: inst.id }, { id: 'lib:8:a' }];
        cells[0]!.ready();
        await vi.waitFor(() => expect(host.made).toBe(1));
        await settle();
        const buttons = document.querySelectorAll('.legend-row [aria-haspopup]');
        fireEvent.click(buttons[1]!);
        expect(screen.queryByRole('menuitem', { name: 'Kiểm thử' })).toBeNull();
        fireEvent.click(buttons[1]!);
        fireEvent.click(buttons[0]!);
        fireEvent.click(screen.getByRole('menuitem', { name: 'Kiểm thử' }));
        await mounted('tester');
        expect(tester().target).toMatchObject({ defId: 'lib:7', name: 'Sóng' });
        expect(
            tester()
                .choices()
                .map((each) => each.defId),
        ).toEqual(['lib:7']);
        expect(tester().chart).toEqual({ symbol: 'FPT', timeframe: '1D' });
        expect(saved().panel).toMatchObject({ open: true, tab: 'tester' });
    });
});

describe('the formula editor and the command list', () => {
    it('a formula from the editor reaches the panel it was sent to', async () => {
        open([], { panel: { ...dataTab, tab: 'editor' } });
        await screen.findByText('fake editor');
        const target = {
            defId: 'custom:preview',
            params: { n: 5 },
            name: 'Nháp',
            source: 'filter(true)',
        } as const;
        const { onTool, onScan } = editor.props as EditorPanelProps;
        // Trang Lọc mã đọc lại công thức đang soạn từ kho của thẻ.
        const { assign } = leaving();
        onScan!(target);
        expect(assign).toHaveBeenLastCalledWith('/scan#scan=formula');
        onTool!('tester', { ...target });
        await mounted('tester');
        expect(tester().target).toEqual(target);
        onTool!('alerts', { kind: 'FORMULA', symbol: 'FPT', target });
        await mounted('alerts');
        const draft = { kind: 'FORMULA', symbol: 'FPT', target, n: 1 };
        expect(alerts().draft).toEqual(draft);
        // Trình soạn đóng theo bảng dưới, trang cảnh báo thì còn: yêu cầu phải nguyên vẹn.
        fireEvent.click(screen.getByRole('button', { name: tt('panel.close') }));
        expect(screen.queryByText('fake editor')).toBeNull();
        expect(alerts().draft).toEqual(draft);
    });

    it('sending it to the tester moves the focus to that tab', async () => {
        const name = 'Kiểm thử';
        open([], { panel: { ...dataTab, tab: 'editor' } });
        const send = await screen.findByRole('button', { name: 'fake send' });
        const target = { defId: 'custom:preview', params: {}, name: 'Nháp' } as const;
        send.focus();
        // Cảnh báo mở bên cạnh, nút không bị giấu: tiêu điểm ở nguyên chỗ.
        (editor.props as EditorPanelProps).onTool!('alerts');
        expect(document.activeElement).toBe(send);
        (editor.props as EditorPanelProps).onTool!('tester', target);
        expect(document.activeElement).toBe(screen.getByRole('tab', { name }));
        await mounted('tester');
        expect(document.activeElement).toBe(screen.getByRole('tab', { name }));
    });

    const command = async (name: string) => {
        fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK', ctrlKey: true });
        const box = await screen.findByRole('combobox', { name: tt('palette.title') });
        fireEvent.input(box, { target: { value: name } });
        fireEvent.keyDown(box, { key: 'Enter' });
    };

    it('the command "Lọc mã" opens that page', async () => {
        const { assign } = leaving();
        open();
        await command('Lọc mã');
        await vi.waitFor(() => expect(assign).toHaveBeenCalledExactlyOnceWith('/scan'));
    });

    it('inside another page a lost change is said once, with the way to the page that saves', async () => {
        const { assign } = leaving();
        const [wanted, setWanted] = createSignal<readonly WantedIndicator[]>([{ defId: 'rsi' }]);
        const full = Array.from({ length: 12 }, (_, i) => ({
            id: `sma:${i}`,
            defId: 'sma' as const,
        }));
        open(full, {
            props: {
                persist: false,
                get transientIndicators() {
                    return wanted();
                },
            },
        });
        // Biểu đồ đã đủ chỉ báo: nói vậy, không lặng lẽ thiếu RSI.
        expect(notices().textContent).toContain(tt('indicators.limit', { max: 12 }));
        setWanted([]);
        expect(notices().textContent).not.toContain(tt('notice.unsaved'));
        for (const name of ['Nến tuần', 'Nến tháng']) {
            fireEvent.click(screen.getByRole('button', { name: /^Khung nến/ }));
            fireEvent.click(screen.getByRole('menuitemradio', { name }));
        }
        expect(within(notices()).getAllByText(tt('notice.unsaved'))).toHaveLength(1);
        fireEvent.click(within(notices()).getByRole('button', { name: tt('notice.openSymbol') }));
        expect(assign).toHaveBeenCalledExactlyOnceWith('/asset/FPT');
    });

    it("inside another page scanning is that page's own business", async () => {
        const { assign } = leaving();
        const onScan = vi.fn();
        open([], { hash: '#scan=41', props: { persist: false, onScan } });
        await command('Lọc mã');
        await vi.waitFor(() => expect(onScan).toHaveBeenCalledExactlyOnceWith(undefined));
        expect(assign).not.toHaveBeenCalled();
        expect(location.hash).toBe('#scan=41');
    });

    it.each([
        ['Kiểm thử', 'tester'],
        ['Cảnh báo', 'alerts'],
    ] as const)('the command "%s" opens its panel', async (name, kind) => {
        open();
        await command(name);
        await mounted(kind);
        // Cảnh báo: mở luôn biểu mẫu cho mã đang xem, mức giá để trống.
        if (kind === 'alerts')
            expect(alerts().draft).toEqual({ kind: 'PRICE', symbol: 'FPT', level: null, n: 1 });
    });
});

describe('links and saved layouts', () => {
    it.each([
        ['vi', '/scan#scan=41'],
        ['en', '/en/scan#scan=41'],
    ] as const)('an old #scan link leads to the scan page: %s', async (locale, url) => {
        const { replace } = leaving();
        open([], { hash: '#scan=41', props: { locale } });
        // Thay chứ không thêm mục lịch sử: Quay lại về trang có liên kết.
        expect(replace).toHaveBeenCalledExactlyOnceWith(url);
        expect(saved().slots[0]!.indicators).toEqual([]);
    });

    it('a saved layout with the old scan tab open shows the tester', async () => {
        open([], { panel: { ...dataTab, tab: 'scan' as never } });
        await mounted('tester');
        expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Kiểm thử');
        expect(screen.queryByRole('tab', { name: 'Lọc mã' })).toBeNull();
    });

    it.each(['#scan=', '#scan=0', '#scan=4x', '#scan=-1'])(
        'a broken %s only shows a notice',
        async (hash) => {
            const { assign, replace } = leaving();
            open([], { hash });
            expect(location.hash).toBe('');
            expect(notices().textContent).toContain(tt('share.invalid'));
            await settle();
            expect([assign, replace].flatMap(({ mock }) => mock.calls)).toEqual([]);
        },
    );

    it('#scan pasted into an open tab works too', () => {
        const { replace } = leaving();
        open();
        const paste = (hash: string) => {
            history.replaceState(null, '', `/asset/FPT${hash}`);
            // Như trình duyệt khi chỉ đổi hash: `popstate` trước, rồi mới `hashchange`.
            fireEvent(window, new PopStateEvent('popstate'));
            fireEvent(window, new HashChangeEvent('hashchange'));
        };
        paste('#scan=x');
        expect(notices().textContent).toContain(tt('share.invalid'));
        paste('#scan=41');
        expect(replace).toHaveBeenCalledExactlyOnceWith('/scan#scan=41');
        expect(location.hash).toBe('');
    });

    it('an old saved layout still opens', async () => {
        const { version: _, ...rest } = DEFAULT_WORKSPACE;
        const old = {
            ...rest,
            version: 2,
            sidebar: { collapsed: false, width: 300, page: 'objects' },
            panel: undefined,
        };
        data.set(WORKSPACE_KEY, JSON.stringify(old));
        render(() => <Terminal symbol="FPT" locale="vi" />);
        expect(document.querySelector('.chart-cell')).not.toBeNull();
        expect(document.querySelector('.bottom-panel')).toBeNull();
        expect(screen.getByRole('complementary', { name: tt('widget.objects') })).toBeTruthy();
    });
});

describe('on a phone', () => {
    const more = () => document.querySelector<HTMLElement>('.mobile-tab-bar [data-tab="more"]')!;

    it('Lọc mã in the drawer leaves for the page without a history entry of the drawer', () => {
        const { assign, replace } = leaving();
        layoutIs('phone');
        open();
        vi.spyOn(history, 'state', 'get').mockReturnValue({ merixSheet: 'x' });
        fireEvent.click(more());
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Lọc mã' }));
        expect(replace).toHaveBeenCalledExactlyOnceWith('/scan');
        expect(assign).not.toHaveBeenCalled();
    });

    it.each([
        ['Kiểm thử', 'tester'],
        ['Cảnh báo', 'alerts'],
    ] as const)('%s opens from the phone drawer and Back closes it', async (name, kind) => {
        layoutIs('phone');
        open();
        fireEvent.click(more());
        // Trong ngăn: cột icon (CSS giấu trên điện thoại) cũng có nút "Cảnh báo".
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
        const drawer = await screen.findByRole('dialog', { name });
        await mounted(kind);
        expect(drawer.textContent).toContain(`fake ${kind}`);
        expect(screen.getAllByRole('dialog')).toHaveLength(1);
        expect(more().getAttribute('aria-current')).toBe('page');
        fireEvent(window, new PopStateEvent('popstate'));
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(tools[kind].unmounts).toBe(1);
        expect(document.activeElement).toBe(more());
    });

    const drawers = () =>
        screen.queryAllByRole('dialog').map((each) => each.getAttribute('aria-label'));
    /** Lịch sử của trang như trình duyệt: Back bỏ mục trên đỉnh rồi mới phát `popstate`. */
    let entries: unknown[];
    const goBack = () => {
        // Chỉ còn mục của trang: Back rời trang.
        expect(entries.length).toBeGreaterThan(1);
        entries.pop();
        fireEvent(window, new PopStateEvent('popstate'));
    };
    const fromEditor = async () => {
        layoutIs('phone');
        open();
        entries = [null];
        vi.spyOn(history, 'state', 'get').mockImplementation(() => entries.at(-1));
        vi.spyOn(history, 'pushState').mockImplementation((state) => void entries.push(state));
        vi.spyOn(history, 'back').mockImplementation(goBack);
        fireEvent.click(more());
        fireEvent.click(screen.getByRole('button', { name: tt('toolbar.formulaEditor') }));
        await screen.findByText('fake editor');
        (editor.props as EditorPanelProps).onTool!('tester', {
            defId: 'custom:preview',
            params: {},
            name: 'Nháp',
        });
        await mounted('tester');
        expect(drawers()).toEqual(['Kiểm thử']);
    };

    it('Back from a panel opened in the editor returns to the editor', async () => {
        await fromEditor();
        goBack();
        expect(drawers()).toEqual([tt('toolbar.formulaEditor')]);
        expect(await screen.findByText('fake editor')).toBeTruthy();
        await settle();
        goBack();
        expect(drawers()).toEqual([]);
        await settle();
        expect(entries).toEqual([null]);
        // Mở lại từ "Thêm" thì Back về biểu đồ, không về trình soạn.
        fireEvent.click(more());
        fireEvent.click(screen.getByRole('button', { name: 'Kiểm thử' }));
        await mounted('tester', 2);
        goBack();
        expect(drawers()).toEqual([]);
        await settle();
        expect(entries).toEqual([null]);
    });

    it('closing that panel with its button leaves one Back to the chart', async () => {
        await fromEditor();
        fireEvent.click(screen.getByRole('button', { name: tt('phone.back') }));
        await settle();
        expect(drawers()).toEqual([tt('toolbar.formulaEditor')]);
        goBack();
        await settle();
        expect(drawers()).toEqual([]);
        expect(entries).toEqual([null]);
    });

    it('an alert from the command list opens the drawer, not the sidebar', async () => {
        layoutIs('phone');
        open();
        fireEvent.click(more());
        fireEvent.click(screen.getByRole('button', { name: tt('shortcuts.commandPalette') }));
        const box = await screen.findByRole('combobox', { name: tt('palette.title') });
        fireEvent.input(box, { target: { value: 'Cảnh báo' } });
        fireEvent.keyDown(box, { key: 'Enter' });
        await mounted('alerts');
        expect(within(screen.getByRole('dialog')).getByText('fake alerts')).toBeTruthy();
        expect(document.querySelector('.sidebar')).toBeNull();
    });
});
