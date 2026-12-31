// @vitest-environment happy-dom
// Nối chỉ báo của người dùng vào terminal: host nạp chậm, thẻ soạn và kết quả, liên kết `#add`,
// `#fork`. Ô, host và trình soạn đều là bản giả; phần thật của chúng có test riêng.
import { onCleanup } from 'solid-js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library';
import type { Bar } from '@merix/chart';
import type { CellStatus } from '../chartCell';
import type { BarsRef, UserInfo } from '../formula/protocol';
import { terminalT } from '../i18n';
import { fakeUserHost, ready } from '../indicators/fakeUserHost';
import type { IndicatorInstance } from '../indicators/instance';
import type { IndicatorReading } from '../indicators/layer';
import { LAYOUT_QUERIES } from '../workspace/layout-mode';
import { DEFAULT_WORKSPACE, WORKSPACE_KEY } from '../workspace/storage';
import type { EditorPanelProps } from './editor/EditorPanel';
import { fakeMarket } from './symbol/fixture';
import { Terminal } from './Terminal';

const tt = terminalT('vi');

// Nạp sẵn: lần biên dịch đầu lúc máy bận có thể quá hạn 1 giây của `findBy…`.
beforeAll(async () => {
    await Promise.all([
        import('./panel/BottomPanel'),
        import('./panel/DataWindow'),
        import('./CommandPalette'),
        import('./indicators/IndicatorBrowser'),
        import('./drawing/ObjectTree'),
    ]);
}, 30_000);

const host = vi.hoisted(() => ({
    made: 0,
    fail: false,
    infos: {} as Record<string, unknown>,
    fake: undefined as unknown,
}));
const fake = () => host.fake as ReturnType<typeof fakeUserHost>;
vi.mock('../formula/userHost', () => ({
    createUserHost: () => {
        if (host.fail) throw new Error('chunk failed');
        host.made++;
        const next = fakeUserHost(host.infos as Record<string, UserInfo>);
        host.fake = next;
        return next.host;
    },
}));

const recordUse = vi.hoisted(() => vi.fn());
vi.mock('../../library/client', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    recordUse,
}));

/** Trình soạn giả: ghi lại prop, và đếm số lần gắn, gỡ. */
const editor = vi.hoisted(() => ({
    fail: false,
    mounts: 0,
    unmounts: 0,
    props: undefined as unknown,
}));
const editing = () => editor.props as EditorPanelProps;
vi.mock('./editor/EditorPanel', () => ({
    EditorPanel: (props: EditorPanelProps) => {
        if (editor.fail) throw new Error('chunk failed');
        editor.mounts++;
        editor.props = props;
        onCleanup(() => editor.unmounts++);
        return <p class="fake-editor">{props.view}</p>;
    },
}));

interface FakeCell {
    status(kind: 'loading' | 'ready'): void;
    async(): void;
    bars: Bar[];
    readings: Partial<IndicatorReading>[];
    ref: BarsRef | null;
    reload: Mock<() => Promise<void>>;
}
const cells: FakeCell[] = [];
vi.mock('../chartCell', async () => {
    const { fakeDrawings } = await import('../drawings/fakeDrawings');
    return {
        shapeKey: () => '',
        mountChartCell: () => {
            const statuses = new Set<(s: CellStatus) => void>();
            const asyncs = new Set<() => void>();
            const drawings = fakeDrawings();
            const off = () => () => {};
            const on =
                <T,>(set: Set<T>) =>
                (cb: T) => {
                    set.add(cb);
                    return () => set.delete(cb);
                };
            const cell: FakeCell = {
                status: (kind) =>
                    statuses.forEach((cb) =>
                        cb(
                            kind === 'loading'
                                ? { kind }
                                : {
                                      kind,
                                      first: '2026-01-02',
                                      last: '2026-12-18',
                                      unit: 'VND',
                                      symbol: 'FPT',
                                      priceBasis: null,
                                  },
                        ),
                    ),
                async: () => asyncs.forEach((cb) => cb()),
                bars: [],
                readings: [],
                ref: null,
                reload: vi.fn(async () => {}),
            };
            cells.push(cell);
            return {
                chart: {
                    paneRect: () => ({ x: 0, y: 0, width: 700, height: 400 }),
                    panes: () => [{ id: 'main', heightRatio: 1 }],
                    subscribeLayoutChange: off,
                    drawings: () => drawings,
                    setCrosshairStyle() {},
                    subscribeMeasure: off,
                    subscribeContextMenu: off,
                    priceScale: () => ({ isAutoScaled: () => true }),
                    bars: () => [...cell.bars],
                    barCount: () => cell.bars.length,
                    barAt: (i: number) => cell.bars[i],
                },
                setState: async () => {},
                destroy() {},
                readout: () => ({
                    bar: null,
                    real: null,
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
                layer: { onHeights: off, onAsync: on(asyncs) },
                onCompareStatus: off,
                onCrosshair: off,
                onCrosshairPin: off,
                onVisibleRange: off,
                onView: off,
                applySettings() {},
                settingDefaults: () => ({}),
                goTo: async () => ({ reached: true, earliest: 0 }),
                isReplaying: () => false,
                showLinkedCrosshair() {},
                setVisibleTimeRange() {},
                visibleTimeRange: () => ({ from: 100, to: 200 }),
                barIndexAt: () => -1,
                barsRef: () => cell.ref,
                reload: cell.reload,
                onStatus(cb: (s: CellStatus) => void) {
                    cb({ kind: 'loading' });
                    return on(statuses)(cb);
                },
            };
        },
    };
});

let data: Map<string, string>;
const writeText = vi.fn(async (_text: string) => {});
beforeEach(() => {
    cells.length = 0;
    Object.assign(host, { made: 0, fail: false, infos: {}, fake: undefined });
    Object.assign(editor, { fail: false, mounts: 0, unmounts: 0, props: undefined });
    recordUse.mockClear();
    writeText.mockClear();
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
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(() => {
    cleanup();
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
const inSlot = () => saved().slots[0]!.indicators.map((each) => each.defId);
const notices = () => document.querySelector<HTMLElement>('.terminal-notices')!;
/** Mở trang với `indicators` ở ô đầu, rồi báo nến đã về. */
function open(
    indicators: readonly IndicatorInstance[] = [],
    { hash = '', panel = DEFAULT_WORKSPACE.panel } = {},
) {
    const slots = DEFAULT_WORKSPACE.slots.map((slot, i) =>
        i === 0 ? { ...slot, symbol: 'FPT', indicators } : slot,
    );
    data.set(WORKSPACE_KEY, JSON.stringify({ ...DEFAULT_WORKSPACE, slots, panel }));
    history.replaceState(null, '', `/asset/FPT${hash}`);
    render(() => <Terminal symbol="FPT" locale="vi" />);
}
/** Khung hình kế tiếp: số đọc của ô tới trang ở `requestAnimationFrame`. */
const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
const settle = async (turns = 5) => {
    for (let i = 0; i < turns; i++) await new Promise((done) => setTimeout(done, 0));
};
const paste = (hash: string) => {
    history.replaceState(null, '', `/asset/FPT${hash}`);
    // Như trình duyệt khi chỉ đổi hash: `popstate` trước, rồi mới `hashchange`.
    fireEvent(window, new PopStateEvent('popstate'));
    fireEvent(window, new HashChangeEvent('hashchange'));
};
const tab = (name: string) => screen.findByRole('tab', { name });
const command = (name: string) => {
    fireEvent.click(screen.getByRole('button', { name: tt('toolbar.more') }));
    fireEvent.click(screen.getByRole('menuitem', { name }));
};

const LIB: IndicatorInstance = { id: 'lib:7:a', defId: 'lib:7' };
const DRAFT: IndicatorInstance = { id: 'custom:d1:a', defId: 'custom:d1' };
const bar = (time: number, close = time): Bar => ({
    time,
    open: close,
    high: close,
    low: close,
    close,
    volume: 1,
    isClosed: true,
});

describe('the formula host', () => {
    it('no user indicator means no host is loaded', async () => {
        open([{ id: 'sma:a', defId: 'sma' }]);
        cells[0]!.status('ready');
        await frame();
        await settle();
        expect(host.made).toBe(0);
    });

    it('a user indicator loads the host once, after the first bars', async () => {
        open([LIB]);
        await frame();
        await settle();
        expect(host.made).toBe(0);
        cells[0]!.status('ready');
        await vi.waitFor(() => expect(host.made).toBe(1));
        cells[0]!.status('loading');
        await frame();
        cells[0]!.status('ready');
        await frame();
        await settle();
        expect(host.made).toBe(1);
    });

    it('an indicator in a chart that is not shown counts too', async () => {
        const slots = DEFAULT_WORKSPACE.slots.map((slot, i) =>
            i === 5 ? { ...slot, indicators: [LIB] } : slot,
        );
        data.set(WORKSPACE_KEY, JSON.stringify({ ...DEFAULT_WORKSPACE, slots }));
        render(() => <Terminal symbol="FPT" locale="vi" />);
        cells[0]!.status('ready');
        await vi.waitFor(() => expect(host.made).toBe(1));
    });
});

describe('the legend of a user indicator', () => {
    const legendOf = async (inst: IndicatorInstance, info: UserInfo, reading = {}) => {
        host.infos = { [inst.defId]: info };
        open([inst, { id: 'sma:b', defId: 'sma' }]);
        cells[0]!.readings = [{ id: inst.id, ...reading }, { id: 'sma:b' }];
        cells[0]!.status('ready');
        await vi.waitFor(() => expect(host.made).toBe(1));
        await settle();
        return document.querySelector<HTMLElement>('.chart-overlay')!;
    };

    /** Nút "⋯" của dòng đầu. */
    const options = (legend: HTMLElement) =>
        legend.querySelector<HTMLElement>('.legend-row [aria-haspopup]')!;

    it('is read again when an answer from the worker arrives', async () => {
        const legend = await legendOf(LIB, ready({ name: 'Sóng' }), { pending: true });
        expect(legend.textContent).not.toContain('77.00');
        cells[0]!.readings = [
            { id: LIB.id, values: [{ title: 'Line', color: '#fff', value: 77 }] },
        ];
        cells[0]!.async();
        expect(legend.textContent).toContain('77.00');
    });

    it('updates to the new version in place, with an undo', async () => {
        const legend = await legendOf(
            { ...LIB, params: { length: 9 } },
            ready({ name: 'Sóng', newer: { versionId: 9, version: '1.1.0' } }),
        );
        fireEvent.click(options(legend));
        fireEvent.click(
            screen.getByRole('menuitem', { name: tt('legend.upgrade', { version: '1.1.0' }) }),
        );
        expect(inSlot()).toEqual(['lib:9', 'sma']);
        expect(saved().slots[0]!.indicators[0]!.params).toEqual({ length: 9 });
        expect(notices().textContent).toContain(
            tt('indicators.upgraded', { name: 'Sóng', version: '1.1.0' }),
        );
        fireEvent.click(within(notices()).getByRole('button', { name: tt('toast.undo') }));
        expect(inSlot()).toEqual(['lib:7', 'sma']);
        expect(saved().slots[0]!.indicators[0]!.id).toBe(LIB.id);
    });

    it('a failure offers a retry that goes to the host', async () => {
        const legend = await legendOf(
            LIB,
            { state: 'failed', reason: 'offline', rev: 1, name: 'Sóng' },
            { error: true, failure: 'offline' },
        );
        const retry = vi.spyOn(fake().host, 'retry');
        fireEvent.click(
            within(legend).getByRole('button', { name: new RegExp(tt('legend.retry')) }),
        );
        expect(retry).toHaveBeenCalledWith('lib:7');
    });

    it('a retry after prices changed reloads the bars', async () => {
        const legend = await legendOf(LIB, ready(), { error: true, failure: 'barsChanged' });
        const retry = vi.spyOn(fake().host, 'retry');
        fireEvent.click(
            within(legend).getByRole('button', { name: new RegExp(tt('legend.retry')) }),
        );
        expect(cells[0]!.reload).toHaveBeenCalledTimes(1);
        expect(retry).not.toHaveBeenCalled();
    });

    it('a draft opens in the editor', async () => {
        const legend = await legendOf(DRAFT, ready({ name: 'Nháp' }));
        fireEvent.click(options(legend));
        fireEvent.click(screen.getByRole('menuitem', { name: tt('legend.edit') }));
        await vi.waitFor(() =>
            expect(editing().request).toMatchObject({ kind: 'draft', id: 'd1' }),
        );
        expect((await tab(tt('panel.tab.editor'))).getAttribute('aria-selected')).toBe('true');
    });
});

describe('links that name an indicator', () => {
    it('#add pins the version, clears the hash and can be undone', async () => {
        host.infos = { 'lib:41': ready({ name: 'Đỉnh đáy' }) };
        open([], { hash: '#add=41' });
        expect(location.hash).toBe('');
        expect(inSlot()).toEqual(['lib:41']);
        // Chưa biết tên thì không đưa chữ "đang tải" vào chỗ của tên.
        expect(notices().textContent).toContain('Đã thêm chỉ báo');
        expect(notices().textContent).not.toContain(tt('indicator.user.loading'));
        cells[0]!.status('ready');
        // Tên tới sau: thông báo đang hiện đổi theo.
        await vi.waitFor(() =>
            expect(notices().textContent).toContain(
                tt('indicators.addedOne', { name: 'Đỉnh đáy' }),
            ),
        );
        await vi.waitFor(() => expect(recordUse).toHaveBeenCalledWith(41));
        fireEvent.click(within(notices()).getByRole('button', { name: tt('toast.undo') }));
        expect(inSlot()).toEqual([]);
    });

    it('#indicator shows the missing built-in ones for now, and saves none of them', () => {
        const mine = { id: 'sma:a', defId: 'sma' as const, params: { length: 20 } };
        open([mine], { hash: '#indicator=sma:20,sma:50,macd' });
        expect(location.hash).toBe('');
        // SMA 20 đã có trên biểu đồ.
        expect(notices().textContent).toContain('Đang xem tạm SMA 50, MACD');
        const before = saved().slots[0]!.indicators;
        paste('#indicator=rsi');
        expect(notices().textContent).toContain('Đang xem tạm RSI 14');
        expect(notices().textContent).not.toContain('MACD');
        // Một lần lưu khác không kéo chúng theo.
        fireEvent.click(screen.getByRole('button', { name: /^Khung nến/ }));
        fireEvent.click(screen.getByRole('menuitemradio', { name: 'Nến tuần' }));
        expect(saved().slots[0]).toMatchObject({ timeframe: '1W', indicators: before });

        cleanup();
        history.replaceState(null, '', '/asset/FPT');
        render(() => <Terminal symbol="FPT" locale="vi" />);
        expect(saved().slots[0]!.indicators).toEqual([mine]);
        expect(notices().textContent).toBe('');
    });

    it('an indicator of a link is saved when the user keeps it', () => {
        open([], { hash: '#indicator=ema:12' });
        expect(inSlot()).toEqual([]);
        fireEvent.click(within(notices()).getByRole('button', { name: tt('indicators.keep') }));
        expect(saved().slots[0]!.indicators).toMatchObject([
            { defId: 'ema', params: { length: 12 } },
        ]);
    });

    it('#indicator says so when the chart is full', () => {
        const full = Array.from({ length: 12 }, (_, i) => ({
            id: `sma:${i}`,
            defId: 'sma' as const,
        }));
        open(full, { hash: '#indicator=rsi' });
        expect(notices().textContent).toContain(tt('indicators.limit', { max: 12 }));
        expect(inSlot()).toHaveLength(12);
    });

    it.each(['', '__proto__', 'constructor', 'sma:x', 'rsi,khong', 'lib:4'])(
        '#indicator=%s only shows a notice',
        (list) => {
            open([], { hash: '#indicator=' + list });
            expect(location.hash).toBe('');
            expect(inSlot()).toEqual([]);
            expect(notices().textContent).toContain(tt('indicators.linkInvalid'));
        },
    );

    it('#add works in an open page too', () => {
        open();
        paste('#add=41');
        expect(location.hash).toBe('');
        expect(inSlot()).toEqual(['lib:41']);
    });

    it.each(['#add=', '#add=0', '#add=4x', '#add=-1', '#add=99999999999999999999', '#fork=x'])(
        '%s with junk only shows a notice',
        async (hash) => {
            open([], { hash });
            expect(location.hash).toBe('');
            expect(notices().textContent).toContain(
                tt(hash.startsWith('#add') ? 'indicators.linkInvalid' : 'share.invalid'),
            );
            expect(data.get(WORKSPACE_KEY)).not.toContain('lib:');
            await settle();
            expect(recordUse).not.toHaveBeenCalled();
            expect(editor.mounts).toBe(0);
        },
    );

    it('#add says so when the chart is full', async () => {
        const full = Array.from({ length: 12 }, (_, i) => ({
            id: `sma:${i}`,
            defId: 'sma' as const,
        }));
        open(full, { hash: '#add=41' });
        expect(notices().textContent).toContain(tt('indicators.limit', { max: 12 }));
        expect(saved().slots[0]!.indicators).toHaveLength(12);
        await settle();
        expect(recordUse).not.toHaveBeenCalled();
    });

    it('#fork opens the editor', async () => {
        open([], { hash: '#fork=12' });
        expect(location.hash).toBe('');
        await vi.waitFor(() => expect(editor.mounts).toBe(1));
        expect(editing().request).toMatchObject({ kind: 'fork', versionId: 12 });
        const first = editing().request!.n;
        paste('#fork=12');
        expect(editing().request!.n).toBeGreaterThan(first);
        expect(saved().panel).toEqual({ open: true, height: 360, tab: 'editor' });
    });

    it('copying a link with a draft says so', async () => {
        open([DRAFT, LIB]);
        fireEvent.click(screen.getByRole('button', { name: tt('toolbar.more') }));
        fireEvent.click(screen.getByRole('menuitem', { name: tt('toolbar.shareLink') }));
        await vi.waitFor(() =>
            expect(notices().textContent).toBe(tt('share.draftsLeftOut', { count: 1 })),
        );
        expect(writeText).toHaveBeenCalledOnce();
    });
});

describe('the panel below the chart', () => {
    it('switching tabs keeps the editor mounted', async () => {
        open([], { panel: { open: true, height: 240, tab: 'data' } });
        await vi.waitFor(() => expect(document.querySelector('.data-window')).not.toBeNull());
        await settle();
        expect(editor.mounts).toBe(0);

        fireEvent.click(await tab(tt('panel.tab.editor')));
        const view = await screen.findByText('editor');
        fireEvent.click(await tab(tt('panel.tab.results')));
        expect(view.textContent).toBe('results');
        // Bằng bàn phím: bảng không được rời trang dù chỉ một nhịp, kẻo mất tiêu điểm và chữ đang gõ.
        const results = await tab(tt('panel.tab.results'));
        results.focus();
        fireEvent.keyDown(results, { key: 'ArrowLeft' });
        expect(view.isConnected).toBe(true);
        expect(document.activeElement).toBe(await tab(tt('panel.tab.data')));
        expect(view.closest('[hidden]')).not.toBeNull();
        await vi.waitFor(() => expect(document.querySelector('.data-window')).not.toBeNull());
        fireEvent.click(await tab(tt('panel.tab.editor')));
        expect(view.closest('[hidden]')).toBeNull();
        expect(document.querySelector('.data-window')).toBeNull();
        expect(editor).toMatchObject({ mounts: 1, unmounts: 0 });

        fireEvent.click(screen.getByRole('button', { name: tt('panel.close') }));
        expect(editor.unmounts).toBe(1);
        expect(saved().panel).toMatchObject({ open: false, tab: 'editor' });
    });

    it('the editor opens taller, unless the height was chosen', async () => {
        open([], { panel: { open: true, height: 240, tab: 'data' } });
        fireEvent.click(await tab(tt('panel.tab.editor')));
        expect(saved().panel).toMatchObject({ height: 360, tab: 'editor' });
        cleanup();
        open([], { panel: { open: false, height: 200, tab: 'data' } });
        command(tt('toolbar.formulaEditor'));
        await vi.waitFor(() => expect(saved().panel.tab).toBe('editor'));
        expect(saved().panel.height).toBe(200);
    });

    it('closing the panel forgets the request, so reopening does not repeat it', async () => {
        open([], { hash: '#fork=12' });
        await vi.waitFor(() => expect(editor.mounts).toBe(1));
        fireEvent.click(screen.getByRole('button', { name: tt('panel.close') }));
        command(tt('toolbar.formulaEditor'));
        await vi.waitFor(() => expect(editor.mounts).toBe(2));
        expect(editing().request).toBeNull();
    });

    it('Alt+D goes to the data tab, and closes only from there', async () => {
        open([], { panel: { open: true, height: 240, tab: 'editor' } });
        await vi.waitFor(() => expect(editor.mounts).toBe(1));
        const alt = () =>
            fireEvent.keyDown(document.body, { key: 'd', code: 'KeyD', altKey: true });
        alt();
        expect(saved().panel).toMatchObject({ open: true, tab: 'data' });
        alt();
        expect(saved().panel.open).toBe(false);
    });

    it('the editor gets the bars of the active chart, and not again on every pointer move', async () => {
        open([], { panel: { open: true, height: 240, tab: 'editor' } });
        await vi.waitFor(() => expect(editor.mounts).toBe(1));
        expect(editing().chart).toBeNull();
        cells[0]!.bars = [bar(1), bar(2)];
        cells[0]!.status('ready');
        await frame();
        const first = editing().chart!;
        expect(first).toMatchObject({ symbol: 'FPT', timeframe: '1D' });
        expect(first.bars).toHaveLength(2);
        cells[0]!.async();
        await frame();
        expect(editing().chart).toBe(first);
        cells[0]!.bars = [bar(0), bar(1), bar(2)];
        cells[0]!.async();
        await frame();
        expect(editing().chart!.bars).toHaveLength(3);
        // Kiểu nến khác: cùng số nến, giá khác.
        cells[0]!.bars = [bar(0), bar(1), bar(2, 9)];
        cells[0]!.async();
        await frame();
        expect(editing().chart!.bars[2]!.close).toBe(9);
    });

    it('the editor receives the bar reference of the selected cell', async () => {
        open([], { panel: { open: true, height: 240, tab: 'editor' } });
        await vi.waitFor(() => expect(editor.mounts).toBe(1));
        const ref: BarsRef = {
            symbol: 'FPT',
            timeframe: '1D',
            lastSession: '2026-12-18',
            priceBasis: 'a',
            plain: true,
        };
        cells[0]!.bars = [bar(1), bar(2)];
        cells[0]!.ref = ref;
        cells[0]!.status('ready');
        await frame();
        const first = editing().chart!;
        expect(first.ref).toEqual(ref);
        cells[0]!.ref = { ...ref };
        cells[0]!.async();
        await frame();
        expect(editing().chart).toBe(first);
        // Giá tính lại mà nến cuối vẫn thế.
        cells[0]!.ref = { ...ref, priceBasis: 'b' };
        cells[0]!.async();
        await frame();
        expect(editing().chart!.ref!.priceBasis).toBe('b');
    });

    it('adds the draft being edited to the active chart once', async () => {
        open([], { panel: { open: true, height: 240, tab: 'editor' } });
        await vi.waitFor(() => expect(editor.mounts).toBe(1));
        expect(editing().addToChart('custom:d1')).toBe('added');
        expect(editing().addToChart('custom:d1')).toBe('present');
        expect(inSlot()).toEqual(['custom:d1']);
        for (let i = 0; i < 11; i++) editing().addToChart(`custom:x${i}`);
        expect(editing().addToChart('custom:last')).toBe('limit');
    });

    it('the editor can reload the bars of the active cell', async () => {
        open([], { panel: { open: true, height: 240, tab: 'editor' } });
        await vi.waitFor(() => expect(editor.mounts).toBe(1));
        await vi.waitFor(() => expect(cells).toHaveLength(1));
        await editing().reloadBars();
        expect(cells[0]!.reload).toHaveBeenCalledOnce();
    });

    it('an editor that cannot load goes back to the data tab and can be tried again', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        editor.fail = true;
        open([], { panel: { open: true, height: 240, tab: 'data' } });
        fireEvent.click(await tab(tt('panel.tab.editor')));
        await vi.waitFor(() => expect(notices().textContent).toContain(tt('panel.loadFailed')));
        expect(saved().panel).toMatchObject({ open: true, tab: 'data' });
        editor.fail = false;
        fireEvent.click(await tab(tt('panel.tab.editor')));
        await vi.waitFor(() => expect(editor.mounts).toBe(1));
    });

    it('the command palette opens the editor', async () => {
        open();
        fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK', ctrlKey: true });
        const box = await screen.findByRole('combobox', { name: tt('palette.title') });
        fireEvent.input(box, { target: { value: 'Soạn công thức' } });
        fireEvent.keyDown(box, { key: 'Enter' });
        await vi.waitFor(() => expect(editor.mounts).toBe(1));
        expect(saved().panel).toMatchObject({ open: true, tab: 'editor' });
    });

    it('the phone drawer has formula and results', async () => {
        layoutIs('phone');
        open();
        fireEvent.click(document.querySelector('.mobile-tab-bar [data-tab="more"]')!);
        fireEvent.click(screen.getByRole('button', { name: tt('toolbar.formulaEditor') }));
        const drawer = await screen.findByRole('dialog', { name: tt('toolbar.formulaEditor') });
        const tabs = await within(drawer).findAllByRole('tab');
        expect(tabs.map((each) => each.textContent)).toEqual([
            tt('panel.tab.editor'),
            tt('panel.tab.results'),
        ]);
        const view = await within(drawer).findByText('editor');
        fireEvent.keyDown(tabs[0]!, { key: 'ArrowRight' });
        expect(view.textContent).toBe('results');
        expect(document.querySelector('.bottom-panel')).toBeNull();
        // Liên kết dán lúc ngăn đang mở: `popstate` đóng ngăn, rồi ngăn mở lại với yêu cầu mới.
        paste('#fork=12');
        await vi.waitFor(() => expect(editor.mounts).toBe(2));
        expect(editing()).toMatchObject({
            view: 'editor',
            request: { kind: 'fork', versionId: 12 },
        });
        fireEvent.click(screen.getByRole('button', { name: tt('phone.back') }));
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(editor.unmounts).toBe(2);
    });
});

describe('where an indicator can be opened for editing', () => {
    it('the browser hands "new formula" to the editor', async () => {
        open();
        fireEvent.keyDown(document.body, { key: 'i', code: 'KeyI', altKey: true });
        const dialog = await screen.findByRole('dialog', { name: tt('indicators.title') });
        fireEvent.click(within(dialog).getByRole('tab', { name: 'Của tôi' }));
        fireEvent.click(within(dialog).getByRole('button', { name: /mới/i }));
        expect(screen.queryByRole('dialog', { name: tt('indicators.title') })).toBeNull();
        await vi.waitFor(() => expect(editing()?.request).toMatchObject({ kind: 'new' }));
    });

    it('on the phone the editor drawer takes the place of the browser drawer', async () => {
        layoutIs('phone');
        open();
        fireEvent.click(document.querySelector('.mobile-tab-bar [data-tab="indicators"]')!);
        const drawer = await screen.findByRole('dialog', { name: tt('phone.tab.indicators') });
        fireEvent.click(await within(drawer).findByRole('tab', { name: 'Của tôi' }));
        fireEvent.click(within(drawer).getByRole('button', { name: /mới/i }));
        await vi.waitFor(() => expect(editor.mounts).toBe(1));
        expect(
            screen.getAllByRole('dialog').map((each) => each.getAttribute('aria-label')),
        ).toEqual([tt('toolbar.formulaEditor')]);
    });

    it('the object tree shows a failure that only the chart knows', async () => {
        host.infos = { 'lib:7': ready({ name: 'Sóng' }) };
        const slots = DEFAULT_WORKSPACE.slots.map((slot, i) =>
            i === 0 ? { ...slot, indicators: [LIB] } : slot,
        );
        const sidebar = { ...DEFAULT_WORKSPACE.sidebar, page: 'objects' as const };
        data.set(WORKSPACE_KEY, JSON.stringify({ ...DEFAULT_WORKSPACE, slots, sidebar }));
        render(() => <Terminal symbol="FPT" locale="vi" />);
        cells[0]!.readings = [{ id: LIB.id, error: true, failure: 'timeout' }];
        cells[0]!.status('ready');
        const tree = document.querySelector<HTMLElement>('.sidebar')!;
        await vi.waitFor(() =>
            expect(tree.querySelector<HTMLElement>('.indicator-row')!.title).toBe(
                tt('legend.user.timeout'),
            ),
        );
    });
});
