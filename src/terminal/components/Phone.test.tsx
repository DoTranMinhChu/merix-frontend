// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library';
import type { ContextMenuEvent, Drawing } from '@merix/chart';
import type { CellStatus } from '../chartCell';
import type { FakeDrawings } from '../drawings/fakeDrawings';
import { terminalT } from '../i18n';
import type { IndicatorInstance } from '../indicators/instance';
import type { IndicatorReading } from '../indicators/layer';
import { LAYOUT_QUERIES } from '../workspace/layout-mode';
import { DEFAULT_WORKSPACE, WORKSPACE_KEY } from '../workspace/storage';
import { WATCHLISTS_KEY } from '../workspace/watchlists';
import { fakeMarket } from './symbol/fixture';
import { Terminal } from './Terminal';

const mount = vi.fn();
const destroyed: string[] = [];

// Chờ chunk của các bảng nạp chậm tải xong trước khi chạy: lần nạp đầu (biên dịch module) lúc máy
// bận có thể quá hạn 1 giây của `findByRole`. Các ca vẫn đi qua `lazy()` thật của từng bảng.
beforeAll(async () => {
    await Promise.all([
        import('./drawing/DrawingPalette'),
        import('./drawing/DrawingProperties'),
        import('./indicators/IndicatorSettings'),
        import('./indicators/IndicatorBrowser'),
        import('./drawing/ContextMenu'),
        import('./symbol/SymbolPanels'),
        import('./panel/DataWindow'),
        import('./settings/ChartSettings'),
    ]);
}, 30_000);

// Bảng công cụ nạp chậm: bật `fail` thì bảng hỏng khi dựng, đi cùng đường lỗi của `LazyPanel` như
// chunk không tải được. Hỏng lúc dựng chứ không lúc import: module đã nằm trong cache sau ca đầu,
// nên ca hỏng không phải chạy trước mọi ca khác (chunk hỏng thật có test riêng ở `LazyPanel.test`).
const paletteLoad = vi.hoisted(() => ({ fail: false }));
vi.mock('./drawing/DrawingPalette', async (importOriginal) => {
    const real = await importOriginal<typeof import('./drawing/DrawingPalette')>();
    return {
        ...real,
        DrawingPalette: (props: Parameters<typeof real.DrawingPalette>[0]) => {
            if (paletteLoad.fail) throw new Error('chunk failed');
            return real.DrawingPalette(props);
        },
    };
});

/** Ô đã gắn: báo trạng thái, hình vẽ giả và menu ngữ cảnh (engine mở nó khi nhấn giữ). */
interface FakeCell {
    symbol: string;
    status(s: CellStatus): void;
    drawings: FakeDrawings;
    menu: ((e: ContextMenuEvent) => void) | null;
    pin: ((at: { x: number; y: number; paneId: string } | null) => void) | null;
}
const cells: FakeCell[] = [];
/** Dòng chú giải mà ô giả báo (mặc định không có). */
let readings: IndicatorReading[] = [];
const EMPTY_READING: IndicatorReading = {
    id: 'sma:ma20',
    paneId: 'main',
    values: [],
    hidden: false,
    error: false,
    pending: false,
    failure: null,
};

vi.mock('../chartCell', async () => {
    const { fakeDrawings } = await import('../drawings/fakeDrawings');
    return {
        shapeKey: () => '',
        mountChartCell: (_el: HTMLElement, opts: { state: { symbol: string } }) => {
            mount(opts.state.symbol);
            const off = () => () => {};
            const drawings = fakeDrawings();
            const listeners = new Set<(s: CellStatus) => void>();
            const cell: FakeCell = {
                symbol: opts.state.symbol,
                status: (s) => listeners.forEach((cb) => cb(s)),
                drawings,
                menu: null,
                pin: null,
            };
            cells.push(cell);
            return {
                chart: {
                    paneRect: () => ({ x: 0, y: 0, width: 700, height: 400 }),
                    panes: () => [{ id: 'main', heightRatio: 1 }],
                    subscribeLayoutChange: () => () => {},
                    drawings: () => drawings,
                    setCrosshairStyle() {},
                    subscribeMeasure: () => () => {},
                    subscribeContextMenu: (fn: (e: ContextMenuEvent) => void) => {
                        cell.menu = fn;
                        return () => (cell.menu = null);
                    },
                },
                setState: async () => {},
                destroy: () => destroyed.push(opts.state.symbol),
                readout: () => ({
                    bar: null,
                    real: null,
                    prevClose: null,
                    indicators: readings,
                    compare: [],
                }),
                layer: { onHeights: off, onAsync: off },
                onCompareStatus: off,
                onCrosshair: off,
                onCrosshairPin(cb: NonNullable<FakeCell['pin']>) {
                    cell.pin = cb;
                    return () => (cell.pin = null);
                },
                onVisibleRange: off,
                onView: off,
                applySettings() {},
                settingDefaults: () => ({
                    upColor: '#089981',
                    downColor: '#F23645',
                    wickUpColor: '#089981',
                    wickDownColor: '#F23645',
                    rightMargin: 5,
                }),
                goTo: async () => ({ reached: true, earliest: 0 }),
                resetView() {},
                startReplay() {},
                replayTo() {},
                stopReplay() {},
                isReplaying: () => false,
                barsRef: () => null,
                replayTotal: () => 0,
                replayTimeAt: () => null,
                replayIndexAt: () => -1,
                indexAtX: () => -1,
                showLinkedCrosshair() {},
                setVisibleTimeRange() {},
                barIndexAt: () => -1,
                onStatus(cb: (s: CellStatus) => void) {
                    listeners.add(cb);
                    return () => listeners.delete(cb);
                },
            };
        },
    };
});

const tt = terminalT('vi');
let data: Map<string, string>;
/** Lịch sử giả: một chồng mục (trạng thái, URL); `back` bỏ đỉnh rồi phát `popstate` như trình duyệt. */
let stack: { state: unknown; url: string }[];
const top = () => stack.at(-1)!;
const states = () => stack.map((e) => e.state);
/** Tấm đóng trả mục lịch sử ở vi tác vụ sau lượt cập nhật (`closeOnBack`): chờ nó rồi mới xem. */
const flushBack = () => Promise.resolve();

beforeEach(() => {
    mount.mockClear();
    destroyed.length = 0;
    cells.length = 0;
    readings = [];
    data = new Map([
        [
            WATCHLISTS_KEY,
            JSON.stringify({
                version: 1,
                lists: [{ id: 'default', name: '', symbols: ['FPT', 'VCB'], sort: null }],
                active: 0,
                columns: null,
            }),
        ],
    ]);
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        removeItem: (k: string) => void data.delete(k),
    });
    // Điện thoại: chỉ câu media của `phone` khớp.
    vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query === LAYOUT_QUERIES.phone,
        media: query,
        addEventListener() {},
        removeEventListener() {},
    }));
    vi.stubGlobal(
        'fetch',
        // Dự báo (của thông tin mã) có dạng riêng; mọi yêu cầu khác là danh sách rỗng.
        vi.fn(async (url: string) =>
            url.includes('kind=forecast')
                ? new Response(JSON.stringify({ horizons: [], disclaimer: 'Research only.' }))
                : fakeMarket(url),
        ),
    );
    stack = [{ state: null, url: '/asset/' + DEFAULT_WORKSPACE.slots[0]!.symbol }];
    vi.spyOn(history, 'state', 'get').mockImplementation(() => top().state);
    vi.spyOn(history, 'pushState').mockImplementation(
        (state, _t, url) => void stack.push({ state, url: String(url ?? top().url) }),
    );
    vi.spyOn(history, 'replaceState').mockImplementation((state, _t, url) => {
        stack[stack.length - 1] = { state, url: String(url ?? top().url) };
    });
    vi.spyOn(history, 'back').mockImplementation(() => {
        stack.pop();
        window.dispatchEvent(new PopStateEvent('popstate', { state: top().state }));
    });
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    paletteLoad.fail = false;
});

const slots = () => [...document.querySelectorAll<HTMLElement>('[data-slot]')];
const tabBar = () => document.querySelector<HTMLElement>('nav.mobile-tab-bar')!;
const tab = (name: string) => within(tabBar()).getByRole('button', { name });
const drawer = () => document.querySelector<HTMLElement>('.more-drawer');

function open(layout: Partial<typeof DEFAULT_WORKSPACE> = {}) {
    data.set(WORKSPACE_KEY, JSON.stringify({ ...DEFAULT_WORKSPACE, ...layout }));
    const symbol = DEFAULT_WORKSPACE.slots[layout.activeSlot ?? 0]!.symbol;
    top().url = '/asset/' + symbol;
    render(() => <Terminal symbol={symbol} locale="vi" />);
}

describe('phone layout', () => {
    it('"More" opens the chart settings; reset has an undo', async () => {
        open({ chartSettings: { precision: 3 } });
        fireEvent.click(tab(tt('phone.tab.more')));
        fireEvent.click(screen.getByRole('button', { name: tt('settings.chartTitle') }));
        const dialog = await screen.findByRole('dialog', { name: tt('settings.chartTitle') });
        expect(drawer()?.contains(dialog)).not.toBe(true);
        const precision = () =>
            within(dialog).getByRole<HTMLSelectElement>('combobox', {
                name: tt('settings.precision'),
            }).value;
        expect(precision()).toBe('3');
        fireEvent.click(within(dialog).getByRole('button', { name: tt('settings.resetChart') }));
        expect(precision()).toBe('auto');
        fireEvent.click(screen.getByRole('button', { name: tt('toast.undo') }));
        expect(precision()).toBe('3');
    });

    it('mounts one engine for the eight-chart grid, with a "Chart 1/8" switcher', () => {
        open({ layout: 'eight', activeSlot: 0 });
        expect(document.querySelector('.terminal')?.getAttribute('data-layout')).toBe('phone');
        expect(slots()).toHaveLength(1);
        expect(mount).toHaveBeenCalledTimes(1);
        const switcher = screen.getByRole('button', { name: new RegExp(tt('phone.slots')) });
        expect(switcher.textContent).toBe(tt('phone.slot', { n: 1, count: 8 }));
        // Trên điện thoại thanh trên chỉ còn nút mã, nhóm khung và nút chuyển biểu đồ.
        expect(screen.queryByRole('button', { name: tt('toolbar.layout') })).toBeNull();
    });

    it('the switcher shows slot 3 and destroys the old cell', () => {
        open({ layout: 'eight', activeSlot: 0 });
        const first = slots()[0]!.dataset.symbol!;
        fireEvent.click(screen.getByRole('button', { name: new RegExp(tt('phone.slots')) }));
        const item = screen.getByRole('menuitemradio', {
            name: new RegExp(tt('phone.slot', { n: 4, count: 8 })),
        });
        fireEvent.click(item);
        expect(slots()).toHaveLength(1);
        expect(document.querySelector('[data-slot="3"]')).toBeTruthy();
        expect(destroyed).toEqual([first]);
        expect(mount).toHaveBeenCalledTimes(2);
    });

    it('a single chart needs no switcher', () => {
        open({ layout: 'single' });
        expect(screen.queryByRole('button', { name: new RegExp(tt('phone.slots')) })).toBeNull();
    });

    it('four tabs in order', () => {
        open();
        expect(tabBar().getAttribute('aria-label')).toBe(tt('phone.tabs'));
        expect(
            within(tabBar())
                .getAllByRole('button')
                .map((b) => b.textContent),
        ).toEqual([
            tt('phone.tab.watchlist'),
            tt('phone.tab.chart'),
            tt('phone.tab.indicators'),
            tt('phone.tab.more'),
        ]);
        expect(tab(tt('phone.tab.chart')).getAttribute('aria-current')).toBe('page');
        expect(tab(tt('phone.tab.more')).hasAttribute('aria-current')).toBe(false);
    });

    it('picking VCB on the watchlist page goes back to the chart with VCB', async () => {
        open();
        fireEvent.click(tab(tt('phone.tab.watchlist')));
        expect(tab(tt('phone.tab.watchlist')).getAttribute('aria-current')).toBe('page');
        await vi.waitFor(() => expect(document.querySelector('.watchlist-row')).toBeTruthy());
        const row = [...document.querySelectorAll<HTMLElement>('.watchlist-row')].find(
            (r) => r.querySelector('.ticker')?.textContent === 'VCB',
        )!;
        fireEvent.click(row);
        expect(tab(tt('phone.tab.chart')).getAttribute('aria-current')).toBe('page');
        expect(document.querySelector('.watchlist')).toBeNull();
        expect(slots()[0]!.dataset.symbol).toBe('VCB');
    });

    it.each(['button', 'escape', 'pick'] as const)(
        'the watchlist page takes focus and gives it back to its tab (%s)',
        async (how) => {
            open();
            const watch = tab(tt('phone.tab.watchlist'));
            // Chạm trên điện thoại thường không đặt tiêu điểm lên nút: không focus trước.
            fireEvent.click(watch);
            const page = document.querySelector<HTMLElement>('.sidebar.drawer')!;
            expect(page.contains(document.activeElement)).toBe(true);
            if (how === 'button')
                fireEvent.click(within(page).getByRole('button', { name: tt('phone.back') }));
            else if (how === 'escape') fireEvent.keyDown(page, { key: 'Escape' });
            else {
                await vi.waitFor(() =>
                    expect(document.querySelector('.watchlist-row')).toBeTruthy(),
                );
                const vcb = [...page.querySelectorAll<HTMLElement>('.watchlist-row')].find(
                    (r) => r.querySelector('.ticker')?.textContent === 'VCB',
                )!;
                vcb.focus();
                fireEvent.click(vcb);
            }
            expect(document.querySelector('.sidebar')).toBeNull();
            expect(document.activeElement).toBe(watch);
        },
    );

    it('More pushes a history entry; Back closes it', async () => {
        open();
        fireEvent.click(tab(tt('phone.tab.more')));
        expect(history.pushState).toHaveBeenCalledWith({ merixSheet: expect.any(String) }, '');
        expect(drawer()).toBeTruthy();
        expect(drawer()!.contains(document.activeElement)).toBe(true);
        // Nút Back của điện thoại: trình duyệt đã bỏ mục lịch sử rồi mới báo.
        stack.pop();
        window.dispatchEvent(new PopStateEvent('popstate'));
        expect(drawer()).toBeNull();
        await flushBack();
        expect(history.back).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(tab(tt('phone.tab.more')));
    });

    it.each([
        ['chart settings', 'settings.chartTitle', 'settings.chartTitle'],
        ['command palette', 'shortcuts.commandPalette', 'palette.title'],
    ] as const)(
        'Back closes the %s opened from More, stays on the page, focus on the More tab',
        async (_, item, title) => {
            open();
            fireEvent.click(tab(tt('phone.tab.more')));
            fireEvent.click(within(drawer()!).getByRole('button', { name: tt(item) }));
            await screen.findByRole('dialog', { name: tt(title) });
            // Nút Back của điện thoại: trình duyệt đã bỏ mục lịch sử rồi mới báo.
            stack.pop();
            window.dispatchEvent(new PopStateEvent('popstate'));
            await vi.waitFor(() =>
                expect(screen.queryByRole('dialog', { name: tt(title) })).toBeNull(),
            );
            await flushBack();
            expect(history.back).not.toHaveBeenCalled();
            expect(states()).toEqual([null]);
            expect(document.activeElement).toBe(tab(tt('phone.tab.more')));
        },
    );

    it('Back closes go to date and stays on the page', async () => {
        open();
        fireEvent.click(screen.getByRole('button', { name: tt('nav.goToDate') }));
        await screen.findByRole('dialog', { name: tt('nav.goToDate') });
        expect(history.pushState).toHaveBeenCalledWith({ merixSheet: expect.any(String) }, '');
        stack.pop();
        window.dispatchEvent(new PopStateEvent('popstate'));
        await vi.waitFor(() =>
            expect(screen.queryByRole('dialog', { name: tt('nav.goToDate') })).toBeNull(),
        );
        await flushBack();
        expect(history.back).not.toHaveBeenCalled();
        expect(states()).toEqual([null]);
    });

    it('closing the chart settings opened from More gives focus back to the More tab', async () => {
        open();
        fireEvent.click(tab(tt('phone.tab.more')));
        fireEvent.click(within(drawer()!).getByRole('button', { name: tt('settings.chartTitle') }));
        const dialog = await screen.findByRole('dialog', { name: tt('settings.chartTitle') });
        fireEvent.click(
            within(dialog)
                .getAllByRole('button', { name: tt('settings.close') })
                .at(-1)!,
        );
        await flushBack();
        await flushBack();
        expect(document.activeElement).toBe(tab(tt('phone.tab.more')));
    });

    it.each(['button', 'escape'] as const)(
        'closing the command palette opened from More (%s) gives focus back to the More tab, as Back does',
        async (how) => {
            open();
            fireEvent.click(tab(tt('phone.tab.more')));
            fireEvent.click(
                within(drawer()!).getByRole('button', { name: tt('shortcuts.commandPalette') }),
            );
            const dialog = await screen.findByRole('dialog', { name: tt('palette.title') });
            if (how === 'button')
                fireEvent.click(within(dialog).getByRole('button', { name: tt('settings.close') }));
            else fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
            expect(screen.queryByRole('dialog', { name: tt('palette.title') })).toBeNull();
            await flushBack();
            await flushBack();
            expect(document.activeElement).toBe(tab(tt('phone.tab.more')));
        },
    );

    it('Escape closes More and gives focus back to the More tab', async () => {
        open();
        fireEvent.click(tab(tt('phone.tab.more')));
        fireEvent.keyDown(drawer()!, { key: 'Escape' });
        expect(drawer()).toBeNull();
        expect(document.activeElement).toBe(tab(tt('phone.tab.more')));
        await flushBack();
        expect(states()).toEqual([null]);
    });

    it('closing with the button many times leaves no history behind', async () => {
        open();
        for (let i = 0; i < 3; i++) {
            fireEvent.click(tab(tt('phone.tab.more')));
            fireEvent.click(within(drawer()!).getByRole('button', { name: tt('phone.back') }));
            expect(drawer()).toBeNull();
            await flushBack();
        }
        expect(states()).toEqual([null]);
        expect(document.activeElement).toBe(tab(tt('phone.tab.more')));
        // Sang thẻ khác khi ngăn đang mở cũng trả mục lịch sử.
        fireEvent.click(tab(tt('phone.tab.more')));
        fireEvent.click(tab(tt('phone.tab.watchlist')));
        expect(drawer()).toBeNull();
        await flushBack();
        expect(states()).toEqual([null]);
    });

    it.each(['button', 'escape', 'back'] as const)(
        'the URL keeps the new symbol after More closes (%s)',
        async (how) => {
            open({ layout: 'eight', activeSlot: 3 });
            const before = slots()[0]!.dataset.symbol!;
            fireEvent.click(tab(tt('phone.tab.more')));
            // Lưới nhỏ hơn: ô 4 không còn, ô đang chọn về ô 1, mã đổi ngay trong ngăn.
            fireEvent.click(
                within(drawer()!).getByRole('button', { name: new RegExp(tt('toolbar.layout')) }),
            );
            fireEvent.click(
                await screen.findByRole('menuitemradio', { name: tt('layout.single') }),
            );
            const now = slots()[0]!.dataset.symbol!;
            expect(now).not.toBe(before);
            if (how === 'button')
                fireEvent.click(within(drawer()!).getByRole('button', { name: tt('phone.back') }));
            else if (how === 'escape') fireEvent.keyDown(drawer()!, { key: 'Escape' });
            else history.back();
            expect(drawer()).toBeNull();
            await flushBack();
            expect(states()).toEqual([null]);
            expect(top().url).toBe('/asset/' + now);
        },
    );

    it.each([true, 'old'])(
        "a sheet marker from an earlier page load (%s) is not this drawer's",
        async (old) => {
            open();
            top().state = { merixSheet: old };
            fireEvent.click(tab(tt('phone.tab.more')));
            expect(history.pushState).toHaveBeenCalledTimes(1);
            fireEvent.click(within(drawer()!).getByRole('button', { name: tt('phone.back') }));
            await flushBack();
            // Chỉ bỏ mục của chính ngăn, không lùi khỏi trang.
            expect(states()).toEqual([{ merixSheet: old }]);
            expect(drawer()).toBeNull();
        },
    );

    it('Escape inside a menu in More closes only the menu', () => {
        open();
        fireEvent.click(tab(tt('phone.tab.more')));
        fireEvent.click(within(drawer()!).getByRole('button', { name: /Kiểu biểu đồ/ }));
        const menu = screen.getByRole('menu');
        fireEvent.keyDown(within(menu).getAllByRole('menuitemradio')[0]!, { key: 'Escape' });
        expect(screen.queryByRole('menu')).toBeNull();
        expect(drawer()).toBeTruthy();
        // Esc đã có người nhận (`defaultPrevented`) cũng không đóng ngăn.
        const taken = new KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
        });
        taken.preventDefault();
        drawer()!.dispatchEvent(taken);
        expect(drawer()).toBeTruthy();
    });

    it('More holds the chart type, the grid and the interface size', () => {
        open();
        fireEvent.click(tab(tt('phone.tab.more')));
        const d = within(drawer()!);
        expect(d.getByRole('button', { name: new RegExp(tt('toolbar.layout')) })).toBeTruthy();
        expect(d.getByRole('button', { name: new RegExp(tt('toolbar.uiScale')) })).toBeTruthy();
    });

    it('the phone keyboard (a height-only resize) keeps the symbol search open', () => {
        open();
        fireEvent.click(screen.getByRole('button', { name: new RegExp(tt('search.symbol')) }));
        const input = screen.getByRole('combobox');
        input.focus();
        window.dispatchEvent(new Event('resize'));
        expect(screen.queryByRole('combobox')).toBeTruthy();
        // Đổi chiều ngang (xoay máy) thì vẫn đóng.
        const width = window.innerWidth;
        Object.defineProperty(window, 'innerWidth', { value: width + 100, configurable: true });
        window.dispatchEvent(new Event('resize'));
        expect(screen.queryByRole('combobox')).toBeNull();
        Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
    });
});

const line = (id: string): Drawing => ({
    id,
    kind: 'trendline',
    anchors: [
        { time: 1, price: 10 },
        { time: 2, price: 11 },
    ],
    style: {
        color: '#fff',
        lineWidth: 1,
        lineStyle: 'solid',
        opacity: 1,
        fill: false,
        fontSize: 12,
    },
    locked: false,
    visible: true,
});

/** Nến đã tải xong: tài liệu hình vẽ của ô sẵn sàng, công cụ vẽ mở khoá. */
async function readyCell() {
    const cell = cells.at(-1)!;
    cell.status({
        kind: 'ready',
        first: '2026-01-02',
        last: '2026-12-18',
        unit: 'VND',
        symbol: cell.symbol,
        priceBasis: null,
    });
    await vi.waitFor(() => expect(cell.drawings.interactive()).toBe(true));
    // Ô nạp sẵn chunk menu ngữ cảnh khi gắn: chờ nó xong để menu dựng đồng bộ như trên máy thật.
    await import('./drawing/ContextMenu');
}

const pencil = () => screen.getByRole('button', { name: tt('toolbar.drawing') });
const palette = () => screen.queryByRole('dialog', { name: tt('toolbar.drawing') });
const chip = () => document.querySelector<HTMLElement>('.drawing-chip');

const chipStatus = () => document.querySelector<HTMLElement>('.drawing-chip-status');
const findTool = async () =>
    (await within(palette()!).findByRole('button', {
        name: tt('tool.trendline'),
    })) as HTMLButtonElement;

/** Chuyển sang biểu đồ 4 ở thanh trên (lưới tám ô): mã của ô đang chọn đổi. */
function switchToSlot4(): string {
    fireEvent.click(screen.getByRole('button', { name: new RegExp(tt('phone.slots')) }));
    fireEvent.click(
        screen.getByRole('menuitemradio', {
            name: new RegExp(tt('phone.slot', { n: 4, count: 8 })),
        }),
    );
    return slots()[0]!.dataset.symbol!;
}

/** Nhấn giữ lên hình (engine mở menu ngữ cảnh) rồi chọn "Thuộc tính…". */
function openSheet(id: string) {
    const cell = cells.at(-1)!;
    cell.drawings.select(id);
    cell.menu!({ x: 40, y: 60, drawingId: id, region: 'plot' });
    fireEvent.click(screen.getByRole('menuitem', { name: tt('menu.properties') }));
}

/** Như trình duyệt thật: `back()` đổi mục lịch sử và phát `popstate` ở lượt sau. */
const asyncBack = () =>
    vi.mocked(history.back).mockImplementation(
        () =>
            void setTimeout(() => {
                stack.pop();
                window.dispatchEvent(new PopStateEvent('popstate', { state: top().state }));
            }),
    );

describe('phone drawing', () => {
    it('a palette that fails to load closes the drawer and says so', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        open();
        // Bảng đã tải được một lần trước đó: ca này không phụ thuộc thứ tự cache module.
        fireEvent.click(pencil());
        await findTool();
        fireEvent.keyDown(palette()!, { key: 'Escape' });
        await flushBack();
        expect(palette()).toBeNull();
        paletteLoad.fail = true;
        fireEvent.click(pencil());
        const notices = document.querySelector<HTMLElement>('.terminal-notices')!;
        await vi.waitFor(() => expect(notices.textContent).toContain(tt('panel.loadFailed')));
        expect(palette()).toBeNull();
        expect(states()).toEqual([null]);
        expect(document.activeElement).toBe(pencil());
        expect(logged).toHaveBeenCalled();
    });

    it('pencil opens the drawing palette', async () => {
        open();
        await readyCell();
        expect(pencil().getAttribute('aria-expanded')).toBe('false');
        fireEvent.click(pencil());
        expect(pencil().getAttribute('aria-expanded')).toBe('true');
        const d = within(palette()!);
        // Bảng nạp chậm: các nút có sau khi chunk tải xong.
        expect(await findTool()).toBeTruthy();
        for (const key of [
            'tool.magnet',
            'tool.stayMode',
            'tool.undo',
            'tool.redo',
            'tool.clear',
        ] as const)
            expect(d.getByRole('button', { name: tt(key) })).toBeTruthy();
        expect(palette()!.contains(document.activeElement)).toBe(true);
        expect(history.pushState).toHaveBeenCalledWith({ merixSheet: expect.any(String) }, '');
    });

    it('lock all and hide all in the palette act like the desktop rail', async () => {
        open();
        await readyCell();
        const d = cells[0]!.drawings;
        d.edit(line('d-1'));
        fireEvent.click(pencil());
        await findTool();
        const lockAll = within(palette()!).getByRole('button', { name: tt('tool.lockAll') });
        const hideAll = within(palette()!).getByRole('button', { name: tt('tool.hideAll') });
        expect(lockAll.getAttribute('aria-pressed')).toBe('false');
        fireEvent.click(lockAll);
        fireEvent.click(hideAll);
        await vi.waitFor(() => expect(lockAll.getAttribute('aria-pressed')).toBe('true'));
        expect(hideAll.getAttribute('aria-pressed')).toBe('true');
        expect(d.get('d-1')).toMatchObject({ locked: true, visible: false });
    });

    it('the phone eraser deletes a tapped drawing until the chip turns it off', async () => {
        open();
        await readyCell();
        const d = cells[0]!.drawings;
        d.edit(line('d-1'));
        d.edit(line('d-2'));
        d.drawingAt = () => d.all().at(-1)?.id ?? null;
        const host = document.querySelector<HTMLElement>('.chart-host')!;
        const tap = () =>
            fireEvent.pointerDown(host, { pointerType: 'touch', button: 0, clientX: 5 });
        // Chưa bật tẩy: chạm là chọn, không xoá.
        tap();
        expect(d.all()).toHaveLength(2);

        fireEvent.click(pencil());
        fireEvent.click(await findTool());
        fireEvent.click(pencil());
        await findTool();
        const eraser = within(palette()!).getByRole('button', { name: tt('cursor.eraser') });
        expect(eraser.getAttribute('aria-pressed')).toBe('false');
        // Bật tẩy: công cụ vẽ đặt xuống, ngăn đóng, dải "Đang tẩy" hiện và chú giải lùi xuống.
        fireEvent.click(eraser);
        expect(palette()).toBeNull();
        expect(d.active()).toBeNull();
        expect(chip()!.textContent).toContain(tt('phone.erasing'));
        expect(document.querySelector('.chart-overlay')!.classList.contains('chip-clear')).toBe(
            true,
        );
        expect(tap()).toBe(false);
        expect(d.all().map((x) => x.id)).toEqual(['d-1']);
        // Kiểu con trỏ đã lưu không đổi: tẩy của điện thoại không theo sang máy tính.
        expect(JSON.parse(data.get(WORKSPACE_KEY)!).tools.cursor).not.toBe('eraser');

        fireEvent.click(within(chip()!).getByRole('button', { name: tt('phone.stopErasing') }));
        expect(chip()).toBeNull();
        tap();
        expect(d.all()).toHaveLength(1);
    });

    it('picking a tool turns the phone eraser off', async () => {
        open();
        await readyCell();
        const eraser = async () => {
            fireEvent.click(pencil());
            await findTool();
            return within(palette()!).getByRole('button', { name: tt('cursor.eraser') });
        };
        fireEvent.click(await eraser());
        expect((await eraser()).getAttribute('aria-pressed')).toBe('true');
        fireEvent.click(await findTool());
        expect(chip()!.textContent).toContain(
            tt('phone.drawingWith', { tool: tt('tool.trendline') }),
        );
        expect((await eraser()).getAttribute('aria-pressed')).toBe('false');
    });

    it('the palette is disabled until the chart is ready', async () => {
        open();
        fireEvent.click(pencil());
        const tool = await findTool();
        const d = within(palette()!);
        expect(tool.disabled).toBe(true);
        for (const key of [
            'tool.magnet',
            'tool.stayMode',
            'tool.undo',
            'tool.redo',
            'tool.clear',
        ] as const)
            expect(d.getByRole<HTMLButtonElement>('button', { name: tt(key) }).disabled).toBe(true);
        // Ưa thích là sở thích, không sửa tài liệu: vẫn bấm được.
        const star = d.getByRole<HTMLButtonElement>('button', {
            name: `${tt('tool.favourite')}: ${tt('tool.trendline')}`,
        });
        expect(star.disabled).toBe(false);
        await readyCell();
        expect(tool.disabled).toBe(false);
    });

    it('drawer label is the drawing toolbar', async () => {
        open();
        fireEvent.click(pencil());
        const dialog = palette()!;
        expect(dialog.getAttribute('aria-label')).toBe(tt('toolbar.drawing'));
        expect(dialog.querySelector('.drawer-title')?.textContent).toBe(tt('toolbar.drawing'));
        // Ngăn "Thêm" vẫn mang tên của nó.
        fireEvent.keyDown(dialog, { key: 'Escape' });
        fireEvent.click(tab(tt('phone.tab.more')));
        expect(drawer()!.getAttribute('aria-label')).toBe(tt('phone.tab.more'));
    });

    it('picking a tool closes the drawer and shows the chip', async () => {
        open();
        await readyCell();
        // Vùng thông báo có sẵn từ trước, chỉ chữ trong nó đổi (trình đọc màn hình mới đọc).
        const status = chipStatus()!;
        expect(status.getAttribute('role')).toBe('status');
        expect(status.textContent).toBe('');
        fireEvent.click(pencil());
        fireEvent.click(await findTool());
        expect(palette()).toBeNull();
        await flushBack();
        expect(states()).toEqual([null]);
        expect(cells[0]!.drawings.active()).toBe('trendline');
        expect(chipStatus()).toBe(status);
        expect(status.textContent).toContain(
            tt('phone.drawingWith', { tool: tt('tool.trendline') }),
        );
        expect(document.activeElement).toBe(pencil());
    });

    it('stop drawing drops the tool', async () => {
        open();
        await readyCell();
        const overlay = document.querySelector<HTMLElement>('.chart-overlay')!;
        fireEvent.click(pencil());
        fireEvent.click(await findTool());
        // Chú giải lùi xuống nhường chỗ cho dải.
        expect(overlay.classList.contains('chip-clear')).toBe(true);
        fireEvent.click(within(chip()!).getByRole('button', { name: tt('phone.stopDrawing') }));
        expect(chip()).toBeNull();
        expect(overlay.classList.contains('chip-clear')).toBe(false);
        expect(cells[0]!.drawings.active()).toBeNull();
    });

    it('Back closes the drawing drawer and keeps a symbol changed while it was open', async () => {
        open({ layout: 'eight', activeSlot: 0 });
        const before = slots()[0]!.dataset.symbol!;
        fireEvent.click(pencil());
        const now = switchToSlot4();
        expect(now).not.toBe(before);
        expect(palette()).toBeTruthy();
        history.back();
        // Tấm vừa đóng không được lùi thêm lần nữa (lùi thì rời trang).
        await flushBack();
        expect(history.back).toHaveBeenCalledTimes(1);
        expect(palette()).toBeNull();
        expect(states()).toEqual([null]);
        // Mục gốc còn URL của mã cũ: `popstate` sửa lại về mã đang xem.
        expect(top().url).toBe('/asset/' + now);
        expect(document.activeElement).toBe(pencil());
    });

    it('switching from the drawing drawer to More keeps More open', async () => {
        asyncBack();
        // Thông tin mã trong "Thêm" không cần dữ liệu ở ca này: giữ yêu cầu treo, khỏi đọc rỗng.
        vi.mocked(fetch).mockImplementation(() => new Promise(() => {}));
        open();
        fireEvent.click(pencil());
        expect(palette()).toBeTruthy();
        fireEvent.click(tab(tt('phone.tab.more')));
        // Ngăn cũ không trả mục lịch sử (`popstate` muộn của nó sẽ đóng ngăn mới).
        await flushBack();
        expect(palette()).toBeNull();
        expect(drawer()).toBeTruthy();
        expect(history.back).not.toHaveBeenCalled();
        expect(states()).toEqual([null, { merixSheet: expect.any(String) }]);
    });

    it('properties open as a sheet on the phone', async () => {
        open();
        await readyCell();
        cells[0]!.drawings.edit(line('d-1'));
        openSheet('d-1');
        const sheet = await screen.findByRole('dialog', { name: /Đường xu hướng/ });
        expect(sheet.classList.contains('sheet')).toBe(true);
        expect(sheet.contains(document.activeElement)).toBe(true);
        expect(history.pushState).toHaveBeenCalledWith({ merixSheet: expect.any(String) }, '');
        // Back đóng tấm, không rời trang; tiêu điểm về chỗ mở (mục menu đã mất: về biểu đồ).
        history.back();
        await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(states()).toEqual([null]);
        await vi.waitFor(() =>
            expect(document.activeElement).toBe(document.querySelector('.chart-host')),
        );
    });

    it('the sheet stays open when it moves to another drawing', async () => {
        asyncBack();
        open();
        await readyCell();
        const d = cells[0]!.drawings;
        d.edit({ ...line('d-1'), name: 'A' });
        d.edit({ ...line('d-2'), name: 'B' });
        openSheet('d-1');
        expect(await screen.findByRole('dialog', { name: 'A' })).toBeTruthy();
        openSheet('d-2');
        await new Promise((r) => setTimeout(r, 20));
        expect(screen.getByRole('dialog', { name: 'B' }).classList.contains('sheet')).toBe(true);
        expect(states()).toEqual([null, { merixSheet: expect.any(String) }]);
        // Một lần Back đóng tấm.
        history.back();
        await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(states()).toEqual([null]);
    });

    it('a symbol change while the sheet is open closes it and keeps the new URL', async () => {
        open({ layout: 'eight', activeSlot: 0 });
        await readyCell();
        cells[0]!.drawings.edit(line('d-1'));
        openSheet('d-1');
        await screen.findByRole('dialog', { name: /Đường xu hướng/ });
        const now = switchToSlot4();
        await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(states()).toEqual([null]);
        expect(top().url).toBe('/asset/' + now);
    });
});

describe('phone indicators', () => {
    const indicatorsTab = () => tab(tt('phone.tab.indicators'));
    const browserDrawer = () => screen.queryByRole('dialog', { name: tt('phone.tab.indicators') });
    /** Chỉ báo của ô 0 trong kho (ghi ngay khi đổi). */
    const stored = () =>
        (
            JSON.parse(data.get(WORKSPACE_KEY)!) as {
                slots: { indicators: { defId: string }[] }[];
            }
        ).slots[0]!.indicators.map((each) => each.defId);

    it('indicators tab opens the browser in a drawer and a pick closes it', async () => {
        open();
        fireEvent.click(indicatorsTab());
        expect(indicatorsTab().getAttribute('aria-current')).toBe('page');
        const drawer = browserDrawer()!;
        expect(drawer.querySelector('.drawer-title')?.textContent).toBe(tt('phone.tab.indicators'));
        expect(history.pushState).toHaveBeenCalledWith({ merixSheet: expect.any(String) }, '');
        const rsi = await within(drawer).findByRole('option', { name: /^RSI/ });
        // Ô tìm không tự lấy tiêu điểm: bàn phím ảo không bật lên che danh sách.
        expect(document.activeElement).not.toBe(within(drawer).getByRole('combobox'));
        fireEvent.click(rsi);
        expect(browserDrawer()).toBeNull();
        expect(stored()).toContain('rsi');
        const notices = document.querySelector<HTMLElement>('.terminal-notices')!;
        expect(notices.textContent).toContain(tt('indicators.addedOne', { name: 'RSI 14' }));
        expect(document.activeElement).toBe(indicatorsTab());
        await flushBack();
        expect(states()).toEqual([null]);
        expect(tab(tt('phone.tab.chart')).getAttribute('aria-current')).toBe('page');
    });

    it('back closes the indicators drawer', async () => {
        open();
        fireEvent.click(indicatorsTab());
        expect(browserDrawer()).toBeTruthy();
        history.back();
        expect(browserDrawer()).toBeNull();
        await flushBack();
        expect(history.back).toHaveBeenCalledTimes(1);
        expect(states()).toEqual([null]);
        expect(document.activeElement).toBe(indicatorsTab());
    });

    it('opening it closes More and the drawing palette', async () => {
        asyncBack();
        vi.mocked(fetch).mockImplementation(() => new Promise(() => {}));
        open();
        fireEvent.click(tab(tt('phone.tab.more')));
        fireEvent.click(indicatorsTab());
        expect(drawer()?.getAttribute('aria-label')).toBe(tt('phone.tab.indicators'));
        expect(document.querySelectorAll('.more-drawer')).toHaveLength(1);
        // Và ngược lại: bút đóng ngăn chỉ báo, thẻ chỉ báo đóng bảng công cụ.
        fireEvent.click(pencil());
        expect(browserDrawer()).toBeNull();
        expect(palette()).toBeTruthy();
        fireEvent.click(indicatorsTab());
        expect(palette()).toBeNull();
        expect(browserDrawer()).toBeTruthy();
        // Các ngăn thay chỗ nhau dùng chung một mục lịch sử.
        await flushBack();
        expect(history.back).not.toHaveBeenCalled();
        expect(states()).toEqual([null, { merixSheet: expect.any(String) }]);
    });

    it('the chart menu toggles Volume on the cell, with undo after a removal', async () => {
        open();
        await readyCell();
        const menu = () => cells.at(-1)!.menu!({ x: 40, y: 60, drawingId: null, region: 'plot' });
        const volume = () => screen.getByRole('menuitemcheckbox', { name: tt('menu.volume') });
        menu();
        expect(volume().getAttribute('aria-checked')).toBe('true');
        fireEvent.click(volume());
        expect(stored()).not.toContain('volume');
        // Gỡ như chú giải: kiểu đã sửa của Khối lượng lấy lại được bằng hoàn tác.
        expect(document.querySelector('.terminal-notices')!.textContent).toContain(
            tt('legend.removed', { name: tt('indicator.volume') }),
        );
        menu();
        expect(volume().getAttribute('aria-checked')).toBe('false');
        fireEvent.click(volume());
        expect(stored().filter((id) => id === 'volume')).toHaveLength(1);
    });

    it('a hidden Volume is unchecked and the toggle shows it again', async () => {
        const vol: IndicatorInstance = { id: 'volume:volume', defId: 'volume', hidden: true };
        open({
            slots: DEFAULT_WORKSPACE.slots.map((slot, i) =>
                i === 0 ? { ...slot, indicators: [vol] } : slot,
            ),
        });
        await readyCell();
        cells.at(-1)!.menu!({ x: 40, y: 60, drawingId: null, region: 'plot' });
        const volume = screen.getByRole('menuitemcheckbox', { name: tt('menu.volume') });
        expect(volume.getAttribute('aria-checked')).toBe('false');
        fireEvent.click(volume);
        // Cùng phiên bản (giữ kiểu đã sửa), chỉ bỏ ẩn; không gỡ, không thông báo.
        const saved = JSON.parse(data.get(WORKSPACE_KEY)!).slots[0].indicators;
        expect(saved).toEqual([{ id: vol.id, defId: 'volume' }]);
        expect(document.querySelector('.terminal-notices')!.textContent).not.toContain(
            tt('legend.removed', { name: tt('indicator.volume') }),
        );
    });

    it('the volume toggle at the limit changes nothing and says so', async () => {
        const full = Array.from({ length: 12 }, (_, i): IndicatorInstance => ({
            id: `sma:s${i}`,
            defId: 'sma',
        }));
        open({
            slots: DEFAULT_WORKSPACE.slots.map((slot, i) =>
                i === 0 ? { ...slot, indicators: full } : slot,
            ),
        });
        await readyCell();
        const before = data.get(WORKSPACE_KEY);
        cells.at(-1)!.menu!({ x: 40, y: 60, drawingId: null, region: 'plot' });
        fireEvent.click(screen.getByRole('menuitemcheckbox', { name: tt('menu.volume') }));
        expect(data.get(WORKSPACE_KEY)).toBe(before);
        expect(document.querySelector('.terminal-notices')!.textContent).toContain(
            tt('indicators.limit', { max: 12 }),
        );
    });

    it('Alt+I opens the indicators drawer, not a dialog over it', async () => {
        open();
        fireEvent.keyDown(document.body, { key: 'i', code: 'KeyI', altKey: true });
        expect(browserDrawer()).toBeTruthy();
        expect(indicatorsTab().getAttribute('aria-current')).toBe('page');
        await within(browserDrawer()!).findAllByRole('option');
        expect(document.querySelector('.indicator-browser.dialog')).toBeNull();
        // Lần nữa khi ngăn đang mở: vẫn một ngăn, một mục lịch sử.
        fireEvent.keyDown(document.body, { key: 'i', code: 'KeyI', altKey: true });
        await flushBack();
        expect(document.querySelectorAll('.indicator-browser')).toHaveLength(1);
        expect(states()).toEqual([null, { merixSheet: expect.any(String) }]);
    });

    it('a tab or the pencil closes an open settings or properties sheet', async () => {
        asyncBack();
        vi.mocked(fetch).mockImplementation(() => new Promise(() => {}));
        readings = [EMPTY_READING];
        open();
        await readyCell();
        fireEvent.click(document.querySelector<HTMLElement>('.legend-toggle')!);
        fireEvent.click(screen.getByRole('button', { name: `${tt('legend.settings')} SMA 20` }));
        const settingsSheet = await screen.findByRole('dialog', { name: /SMA/ });
        // Tiêu điểm trong tấm; chạm thẻ (iOS) không lấy tiêu điểm khỏi tấm.
        expect(settingsSheet.contains(document.activeElement)).toBe(true);
        // Nằm ngang thanh thẻ vẫn chạm được khi tấm mở: thẻ mới đóng tấm, ngăn không nằm dưới nó.
        fireEvent.click(indicatorsTab());
        expect(screen.queryByRole('dialog', { name: /SMA/ })).toBeNull();
        expect(browserDrawer()).toBeTruthy();
        await new Promise((r) => setTimeout(r, 5));
        expect(states()).toEqual([null, { merixSheet: expect.any(String) }]);
        expect(browserDrawer()).toBeTruthy();
        // Tiêu điểm ở ngăn mới, không bị kéo về bánh răng khuất sau nó.
        expect(document.activeElement).toBe(browserDrawer());

        fireEvent.click(tab(tt('phone.tab.chart')));
        await new Promise((r) => setTimeout(r, 5));
        cells[0]!.drawings.edit(line('d-1'));
        openSheet('d-1');
        await screen.findByRole('dialog', { name: /Đường xu hướng/ });
        fireEvent.click(pencil());
        expect(screen.queryByRole('dialog', { name: /Đường xu hướng/ })).toBeNull();
        expect(palette()).toBeTruthy();
        await new Promise((r) => setTimeout(r, 5));
        expect(states()).toEqual([null, { merixSheet: expect.any(String) }]);
        expect(palette()).toBeTruthy();
        expect(document.activeElement).toBe(palette());
    });

    it('settings open as a sheet on the phone', async () => {
        readings = [EMPTY_READING];
        open();
        await readyCell();
        // Chú giải điện thoại mở đầu thu gọn: mở ra trước.
        fireEvent.click(document.querySelector<HTMLElement>('.legend-toggle')!);
        fireEvent.click(screen.getByRole('button', { name: `${tt('legend.settings')} SMA 20` }));
        const sheet = await screen.findByRole('dialog', { name: /SMA/ });
        expect(sheet.classList.contains('sheet')).toBe(true);
        expect(history.pushState).toHaveBeenCalledWith({ merixSheet: expect.any(String) }, '');
        history.back();
        await vi.waitFor(() => expect(screen.queryByRole('dialog', { name: /SMA/ })).toBeNull());
        expect(states()).toEqual([null]);
    });
});

describe('phone command palette', () => {
    /** Ctrl+K (bàn phím ngoài), gõ, Enter. */
    const runCommand = async (text: string) => {
        fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK', ctrlKey: true });
        const input = await screen.findByRole('combobox', { name: tt('palette.title') });
        fireEvent.input(input, { target: { value: text } });
        fireEvent.keyDown(input, { key: 'Enter' });
        await flushBack();
    };

    it.each(['widget.news', 'widget.objects'] as const)(
        'opening %s closes the "More" drawer first',
        async (page) => {
            open();
            fireEvent.click(tab(tt('phone.tab.more')));
            expect(drawer()).toBeTruthy();
            await runCommand(tt(page));
            expect(drawer()).toBeNull();
            const sidebar = document.querySelector<HTMLElement>('.sidebar.drawer')!;
            expect(sidebar.getAttribute('aria-label')).toBe(tt(page));
        },
    );

    it.each([
        ['widget.watchlist', 'phone.tab.watchlist'],
        ['widget.indicators', 'phone.tab.indicators'],
    ] as const)('%s goes to its own tab', async (page, at) => {
        open();
        await runCommand(tt(page));
        expect(tab(tt(at)).getAttribute('aria-current')).toBe('page');
    });
});

describe('phone "More" actions and the crosshair chip', () => {
    const more = () => fireEvent.click(tab(tt('phone.tab.more')));
    const names = () =>
        [...drawer()!.querySelectorAll('.phone-more-item .phone-more-label')].map(
            (el) => el.textContent,
        );

    it('More lists the viewing actions in order; "Data window" shows the panel', async () => {
        open();
        await readyCell();
        more();
        const at = names().indexOf(tt('compare.add'));
        // Sau mẫu biểu đồ: các việc luôn có, cùng thứ tự với menu "Thêm" của máy tính.
        expect(names().slice(at)).toEqual([
            tt('compare.add'),
            tt('replay.button'),
            tt('template.menu'),
            tt('shortcuts.commandPalette'),
            tt('toolbar.screenshot'),
            tt('toolbar.copyImage'),
            tt('toolbar.shareLink'),
            tt('toolbar.exportCsv'),
            tt('panel.dataWindow'),
            tt('toolbar.formulaEditor'),
            tt('panel.tab.scan'),
            tt('panel.tab.tester'),
            tt('widget.alerts'),
            tt('settings.chartTitle'),
        ]);
        fireEvent.click(screen.getByRole('button', { name: tt('panel.dataWindow') }));
        expect(await screen.findByRole('dialog', { name: tt('panel.dataWindow') })).toBeTruthy();
        expect(await screen.findByText(tt('panel.noBar'), {}, { timeout: 5000 })).toBeTruthy();
    });

    it('"Compare" closes More and opens the symbol search', async () => {
        open();
        await readyCell();
        more();
        fireEvent.click(screen.getByRole('button', { name: tt('compare.add') }));
        await flushBack();
        expect(drawer()).toBeNull();
        expect(screen.getByRole('dialog', { name: tt('compare.pick') })).toBeTruthy();
    });

    it('a pinned crosshair shows the chip, which opens the chart menu', async () => {
        open();
        await readyCell();
        const chip = () => screen.queryByRole('button', { name: tt('chart.crosshairActions') });
        expect(chip()).toBeNull();
        cells.at(-1)!.pin!({ x: 100, y: 120, paneId: 'main' });
        fireEvent.click(chip()!);
        expect(await screen.findByRole('menu', { name: tt('menu.label') })).toBeTruthy();
        cells.at(-1)!.pin!(null);
        expect(chip()).toBeNull();
    });
});
