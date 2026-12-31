// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library';
import { createRoot, createSignal } from 'solid-js';
import type { Drawing } from '@merix/chart';
import { SYNC_EVENT } from '../../account/announce';
import { pageConsumed, waitForAccount } from '../../account/boot';
import type { SyncEvent } from '../../account/sync';
import type { CellStatus } from '../chartCell';
import type { FakeDrawings } from '../drawings/fakeDrawings';
import { LAYOUT_QUERIES } from '../workspace/layout-mode';
import { terminalT } from '../i18n';
import { DEFAULT_WORKSPACE, WORKSPACE_KEY } from '../workspace/storage';
import { ChartLink } from '../workspace/link';
import { encodeView } from '../workspace/share';
import { createWorkspaceStore } from '../state/workspace';
import { ChartGrid } from './ChartGrid';
import { fakeMarket } from './symbol/fixture';
import { loadShare } from './pageLinks';
import { Terminal } from './Terminal';

interface FakeCell {
    symbol: string;
    setState: ReturnType<typeof vi.fn>;
    setVisibleTimeRange: ReturnType<typeof vi.fn>;
    goTo: ReturnType<typeof vi.fn>;
    resetView: ReturnType<typeof vi.fn>;
    toLatest: ReturnType<typeof vi.fn>;
    toStart: ReturnType<typeof vi.fn>;
    startReplay: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    status(s: CellStatus): void;
    drawings: FakeDrawings;
    /** Người nghe chuột phải của `ContextMenu`. */
    menu?(e: { x: number; y: number; drawingId: null; region: 'plot' | 'priceAxis' }): void;
    host: HTMLElement;
    chart: object;
    readout?(index: number | null): object;
}
const cells: FakeCell[] = [];
// Bảng nạp chậm với chunk thật (đếm lần nạp, chunk hỏng rồi thử lại) ở `Terminal.lazy.test`: các
// ca đó đọc cache module, ở chung file này thì phụ thuộc thứ tự chạy. Ở đây nạp sẵn các chunk một
// lần: lần biên dịch đầu lúc máy bận có thể quá hạn 1 giây của `findByRole`.
beforeAll(async () => {
    await Promise.all([
        import('./drawing/DrawingProperties'),
        import('./drawing/ObjectTree'),
        import('./indicators/IndicatorSettings'),
        import('./indicators/IndicatorBrowser'),
        import('./GoToDate'),
        import('./CommandPalette'),
        import('./replay/ReplayController'),
        import('./panel/BottomPanel'),
        import('./panel/DataWindow'),
        import('./settings/ChartSettings'),
        import('./ShortcutHelp'),
        import('./CompareRows'),
    ]);
}, 30_000);

const legendRows = vi.hoisted(() => ({ on: false }));
/** `goTo` của ô giả chờ lời hứa này khi có. */
const goToGate = vi.hoisted(() => ({ wait: null as Promise<void> | null }));
/** Khung của biểu đồ giả, khung giá đầu tiên; rỗng là chỉ một khung giá 700×400. */
const paneLayout = vi.hoisted(() => ({
    rects: [] as [string, { x: number; y: number; width: number; height: number }][],
}));

vi.mock('../chartCell', async () => {
    const { fakeDrawings } = await import('../drawings/fakeDrawings');
    return {
        shapeKey: () => '',
        mountChartCell: (
            el: HTMLElement,
            opts: { state: { symbol: string; indicators: { id: string }[] } },
        ) => {
            const listeners = new Set<(s: CellStatus) => void>();
            const drawings = fakeDrawings();
            const cell: FakeCell = {
                symbol: opts.state.symbol,
                setState: vi.fn(async () => {}),
                setVisibleTimeRange: vi.fn(),
                goTo: vi.fn(async () => {
                    await goToGate.wait;
                    return { reached: true, earliest: 0 };
                }),
                resetView: vi.fn(),
                toLatest: vi.fn(),
                toStart: vi.fn(async () => {}),
                startReplay: vi.fn(),
                destroy: vi.fn(),
                status: (s) => listeners.forEach((cb) => cb(s)),
                drawings,
                host: el,
                chart: {},
            };
            cells.push(cell);
            const off = () => () => {};
            const drawn = () =>
                cell.chart as {
                    barCount?(): number;
                    barAt?(i: number): { time: number } | undefined;
                };
            const made = {
                chart: {
                    paneRect: (id: string) =>
                        paneLayout.rects.find(([at]) => at === id)?.[1] ?? {
                            x: 0,
                            y: 0,
                            width: 700,
                            height: 400,
                        },
                    panes: () =>
                        paneLayout.rects.length === 0
                            ? [{ id: 'main', heightRatio: 1 }]
                            : paneLayout.rects.map(([id]) => ({ id, heightRatio: 0.3 })),
                    subscribeLayoutChange: () => () => {},
                    drawings: () => drawings,
                    setCrosshairStyle() {},
                    subscribeMeasure: () => () => {},
                    subscribeContextMenu: (fn: NonNullable<FakeCell['menu']>) => {
                        cell.menu = fn;
                        return () => {};
                    },
                    priceScale: () => ({ isAutoScaled: () => true }),
                },
                setState: cell.setState,
                destroy: cell.destroy,
                // Dòng chú giải (và bánh răng) cho chỉ báo lúc gắn, chỉ khi ca cần.
                readout: (index: number | null) =>
                    cell.readout?.(index) ?? {
                        bar: null,
                        real: null,
                        prevClose: null,
                        indicators: legendRows.on
                            ? opts.state.indicators.map(({ id }) => ({
                                  id,
                                  paneId: 'main',
                                  values: [{ color: '#fff', value: 1 }],
                                  hidden: false,
                                  error: false,
                              }))
                            : [],
                        compare: [],
                    },
                layer: { onHeights: off, onAsync: off },
                onCompareStatus: off,
                onCrosshair: off,
                onCrosshairPin: off,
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
                goTo: cell.goTo,
                resetView: cell.resetView,
                toLatest: cell.toLatest,
                toStart: cell.toStart,
                startReplay: cell.startReplay,
                replayTo() {},
                stopReplay() {},
                isReplaying: () => false,
                barsRef: () => null,
                // Bước phát lại là nến vẽ (như ô thật với nến thường): ca đặt nến lên `chart`.
                replayTotal: () => drawn().barCount?.() ?? 0,
                replayTimeAt: (i: number) => drawn().barAt?.(i)?.time ?? null,
                replayIndexAt: (time: number) => {
                    for (let i = (drawn().barCount?.() ?? 0) - 1; i >= 0; i--)
                        if (drawn().barAt!(i)!.time <= time) return i;
                    return -1;
                },
                indexAtX: () => -1,
                showLinkedCrosshair() {},
                setVisibleTimeRange: cell.setVisibleTimeRange,
                visibleTimeRange: () => ({ from: 100, to: 200 }),
                barIndexAt: () => -1,
                onStatus(cb: (s: CellStatus) => void) {
                    listeners.add(cb);
                    cb({ kind: 'loading' });
                    return () => listeners.delete(cb);
                },
            };
            cell.chart = made.chart;
            return made;
        },
    };
});

const slots = () => [...document.querySelectorAll<HTMLElement>('[data-slot]')];

let data: Map<string, string>;

beforeEach(() => {
    cells.length = 0;
    goToGate.wait = null;
    // Node 22+ có `localStorage` toàn cục riêng che mất bản của happy-dom: thay bằng kho trong bộ nhớ.
    data = new Map();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
    });
    // Máy tính để bàn: không câu media nào khớp.
    vi.stubGlobal('matchMedia', (query: string) => ({
        matches: false,
        media: query,
        addEventListener() {},
        removeEventListener() {},
    }));
    // Khỏi gọi mạng thật.
    vi.stubGlobal('fetch', vi.fn(fakeMarket));
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    legendRows.on = false;
    paneLayout.rects = [];
});

describe('Terminal', () => {
    it('opens the stored quad layout with four cells', () => {
        data.set(WORKSPACE_KEY, JSON.stringify({ ...DEFAULT_WORKSPACE, layout: 'quad' }));
        render(() => <Terminal symbol="FPT" locale="vi" />);
        expect(slots()).toHaveLength(4);
        expect(document.querySelector('.terminal')?.getAttribute('data-layout')).toBe('desktop');
    });

    it('inside another page: one chart, and neither the workspace nor the address changes', () => {
        const saved = JSON.stringify({ ...DEFAULT_WORKSPACE, layout: 'quad' });
        data.set(WORKSPACE_KEY, saved);
        const before = location.href;
        const [symbol, setSymbol] = createSignal('FPT');
        const heard: string[] = [];
        render(() => (
            <Terminal
                symbol={symbol()}
                locale="vi"
                persist={false}
                onSymbol={(s) => heard.push(s)}
            />
        ));
        expect(slots()).toHaveLength(1);
        expect(document.querySelector('.sidebar')).toBeNull();
        setSymbol('HPG');
        expect(slots()[0]!.dataset.symbol).toBe('HPG');
        expect(heard).toEqual(['HPG']);
        expect(data.get(WORKSPACE_KEY)).toBe(saved);
        expect(location.href).toBe(before);
    });

    it('a workspace of a newer version stays as it is, and one notice says why', async () => {
        const saved = JSON.stringify({ ...DEFAULT_WORKSPACE, version: 99 });
        data.set(WORKSPACE_KEY, saved);
        render(() => <Terminal symbol="HPG" locale="vi" />);
        const shown = () =>
            document.body.textContent!.split(terminalT('vi')('notice.newerData')).length - 1;
        const press = (n: number) =>
            fireEvent.keyDown(document.body, { key: `${n}`, code: `Digit${n}`, altKey: true });
        press(2);
        await vi.waitFor(() => expect(shown()).toBe(1));
        press(1);
        await new Promise((r) => setTimeout(r, 50));
        expect(shown()).toBe(1);
        expect(data.get(WORKSPACE_KEY)).toBe(saved);
    });

    it('puts the URL symbol in the active slot, upper-cased', () => {
        render(() => <Terminal symbol="hpg" locale="vi" />);
        expect(document.querySelector('[data-slot="0"]')?.getAttribute('data-symbol')).toBe('HPG');
        expect(cells[0]?.symbol).toBe('HPG');
    });

    it('still builds one cell when storage throws', () => {
        const blocked = () => {
            throw new DOMException('blocked', 'SecurityError');
        };
        vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
        render(() => <Terminal symbol="FPT" locale="vi" />);
        expect(slots()).toHaveLength(1);
    });

    it('shows the status line until the cell is ready', () => {
        render(() => <Terminal symbol="NOPE" locale="vi" />);
        // Thanh bên cũng có dòng trạng thái (thông báo của danh mục), ô còn có vùng kết quả đo: chỉ
        // lấy dòng trạng thái của ô.
        const status = document.querySelector<HTMLElement>('.chart-grid .cell-status')!;
        expect(status.getAttribute('role')).toBe('status');
        cells[0]!.status({ kind: 'empty' });
        expect(status.textContent).toBe('Chưa có dữ liệu giá');
        // Kiểu biến đổi không vẽ được: nói lý do, không phải "chưa có dữ liệu giá".
        cells[0]!.status({ kind: 'empty', reason: 'tooFine' });
        expect(status.textContent).toBe('Hộp quá nhỏ so với biên độ giá, hãy tăng kích thước hộp');
        cells[0]!.status({ kind: 'empty', reason: 'nothing' });
        expect(status.textContent).toBe('Với tham số này không vẽ được nến nào');
        cells[0]!.status({
            kind: 'ready',
            first: '2026-01-02',
            last: '2026-12-18',
            unit: 'VND',
            symbol: 'NOPE',
            priceBasis: null,
        });
        expect(slots()[0]!.getAttribute('data-ready')).toBe('true');
        expect(status.textContent).toBe('');
    });

    it('a drawing notice shows in the terminal status region', async () => {
        data.set(
            'merix.drawings.FPT',
            JSON.stringify({
                version: 1,
                symbol: 'FPT',
                priceBasis: '2026-01-01T00:00:00.000000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
                drawings: [],
            }),
        );
        // API điều chỉnh giá hết giờ: tài liệu không tính lại được.
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) =>
                String(url).includes('adjustments')
                    ? Response.json({ code: 'TIMEOUT' }, { status: 504 })
                    : fakeMarket(url),
            ),
        );
        render(() => <Terminal symbol="FPT" locale="vi" />);
        const region = document.querySelector<HTMLElement>('.terminal-notices')!;
        expect(region.getAttribute('role')).toBe('status');
        expect(region.textContent).toBe('');
        cells[0]!.status({
            kind: 'ready',
            first: '2026-01-02',
            last: '2026-12-18',
            unit: 'VND',
            symbol: 'FPT',
            priceBasis: '2026-12-09T14:20:31.123456Z',
        });
        await vi.waitFor(() =>
            expect(region.textContent).toBe(
                'Chưa tính lại được hình vẽ theo giá điều chỉnh mới; tải lại trang để thử lại',
            ),
        );
    });

    const syncEvent = (detail: SyncEvent) =>
        window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail }));

    it('a late sync event shows a reload notice with an action', async () => {
        const replace = vi.spyOn(location, 'replace').mockImplementation(() => {});
        const { unmount } = render(() => <Terminal symbol="FPT" locale="vi" />);
        const region = document.querySelector<HTMLElement>('.terminal-notices')!;
        syncEvent({ type: 'synced' });
        syncEvent({ type: 'late', keys: [WORKSPACE_KEY] });
        const button = await within(region).findByRole('button', { name: 'Tải lại' });
        expect(region.querySelector('p span')!.textContent).toBe(
            'Có bản mới từ tài khoản: Bố cục biểu đồ. Tải lại trang để áp dụng.',
        );
        fireEvent.click(button);
        expect(replace).toHaveBeenCalledOnce();
        unmount();
    });

    it('shows what the first pull said before the terminal was there', async () => {
        await waitForAccount(0);
        syncEvent({ type: 'conflict', keys: ['merix.drawings.FPT'] });
        expect(pageConsumed()).toBe(false);
        render(() => <Terminal symbol="FPT" locale="en" />);
        expect(pageConsumed()).toBe(true);
        const region = document.querySelector<HTMLElement>('.terminal-notices')!;
        await vi.waitFor(() =>
            expect(region.querySelector('p span')?.textContent).toBe(
                'A newer copy from another device replaced your change on this device: Drawings on FPT.',
            ),
        );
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

/** Nến của ô `i` về `ready`, rồi chờ tài liệu hình vẽ gắn xong (store mở tương tác của engine). */
async function readyCell(i: number) {
    const cell = cells[i]!;
    cell.status({
        kind: 'ready',
        first: '2026-01-02',
        last: '2026-12-18',
        unit: 'VND',
        symbol: cell.symbol,
        priceBasis: null,
    });
    await vi.waitFor(() => expect(cell.drawings.interactive()).toBe(true));
}

/** `pointerdown` lên biểu đồ của ô `i`; trả về việc engine (lắng nghe trên khung) có nhận không. */
function press(i: number, button = 0): boolean {
    const host = cells[i]!.host;
    let reached = false;
    const seen = () => (reached = true);
    host.addEventListener('pointerdown', seen);
    fireEvent.pointerDown(host, { pointerType: 'mouse', button, clientX: 50, clientY: 50 });
    host.removeEventListener('pointerdown', seen);
    return reached;
}

describe('Terminal drawing', () => {
    it('Ctrl+Z undoes, but not inside the symbol search', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const d = cells[0]!.drawings;
        d.edit(line('d-1'));
        const undo = vi.spyOn(d, 'undo');

        fireEvent.click(screen.getByRole('button', { name: /^Tìm mã: / }));
        const input = document.querySelector<HTMLInputElement>('.symbol-popover input')!;
        expect(fireEvent.keyDown(input, { key: 'z', code: 'KeyZ', ctrlKey: true })).toBe(true);
        expect(undo).not.toHaveBeenCalled();

        expect(fireEvent.keyDown(document.body, { key: 'z', code: 'KeyZ', ctrlKey: true })).toBe(
            false,
        );
        expect(undo).toHaveBeenCalledOnce();
        expect(d.all()).toHaveLength(0);
    });

    it('Alt+T picks the trend line', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        expect(fireEvent.keyDown(document.body, { key: 't', code: 'KeyT', altKey: true })).toBe(
            false,
        );
        expect(cells[0]!.drawings.active()).toBe('trendline');
        const rail = document.querySelector<HTMLElement>('.drawing-rail')!;
        expect(
            within(rail)
                .getByRole('button', { name: 'Đường xu hướng' })
                .getAttribute('aria-pressed'),
        ).toBe('true');
    });

    it('pointerdown on another cell moves the tool there first', async () => {
        data.set(WORKSPACE_KEY, JSON.stringify({ ...DEFAULT_WORKSPACE, layout: 'two' }));
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        await readyCell(1);
        fireEvent.keyDown(document.body, { key: 't', code: 'KeyT', altKey: true });
        expect(cells[0]!.drawings.active()).toBe('trendline');

        // Engine của ô 1 lắng nghe trên khung của nó: lúc nó nhận lần bấm, công cụ đã ở đó.
        let tool: string | null = null;
        cells[1]!.host.addEventListener('pointerdown', () => (tool = cells[1]!.drawings.active()));
        press(1);
        expect(tool).toBe('trendline');
        expect(cells[0]!.drawings.active()).toBeNull();
        expect(slots()[1]!.getAttribute('data-active')).toBe('true');
    });

    it('eraser removes the drawing under the pointer', async () => {
        data.set(
            WORKSPACE_KEY,
            JSON.stringify({
                ...DEFAULT_WORKSPACE,
                tools: { cursor: 'eraser', magnet: false, stay: false },
            }),
        );
        render(() => <Terminal symbol="FPT" locale="vi" />);
        const d = cells[0]!.drawings;
        d.drawingAt = () => 'd-1';
        // Tài liệu chưa `ready`: tẩy không làm gì, lần bấm tới engine như thường.
        d.edit(line('d-1'));
        expect(press(0)).toBe(true);
        expect(d.all()).toHaveLength(1);

        await readyCell(0);
        // Hình khoá: tẩy bỏ qua, engine nhận lần bấm (chọn chứ không kéo).
        d.edit({ ...line('d-1'), locked: true });
        expect(press(0)).toBe(true);
        expect(d.all()).toHaveLength(1);
        // Chuột phải (menu ngữ cảnh) hay nút giữa không tẩy.
        d.edit(line('d-1'));
        expect(press(0, 2)).toBe(true);
        expect(press(0, 1)).toBe(true);
        expect(d.all()).toHaveLength(1);

        expect(press(0)).toBe(false);
        expect(d.all()).toHaveLength(0);
        expect(d.canUndo()).toBe(true);
    });

    it('an eraser saved on the desktop does nothing in the phone layout', async () => {
        // Điện thoại không có nút tắt tẩy: chạm lên hình là chọn, không xoá.
        vi.stubGlobal('matchMedia', (query: string) => ({
            matches: query === LAYOUT_QUERIES.phone,
            media: query,
            addEventListener() {},
            removeEventListener() {},
        }));
        data.set(
            WORKSPACE_KEY,
            JSON.stringify({
                ...DEFAULT_WORKSPACE,
                tools: { cursor: 'eraser', magnet: false, stay: false },
            }),
        );
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const d = cells[0]!.drawings;
        d.drawingAt = () => 'd-1';
        d.edit(line('d-1'));
        expect(press(0)).toBe(true);
        expect(d.all()).toHaveLength(1);
        // Lựa chọn của máy tính vẫn được giữ.
        expect(JSON.parse(data.get(WORKSPACE_KEY)!).tools.cursor).toBe('eraser');
    });

    it('indicator settings and the properties panel never stack', async () => {
        legendRows.on = true;
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const d = cells[0]!.drawings;
        d.edit(line('d-1'));
        d.drawingAt = () => 'd-1';
        const settingsName = 'Trung bình trượt giản đơn SMA 20';
        fireEvent.dblClick(cells[0]!.host);
        await screen.findByRole('dialog');

        // Mở hộp cài đặt: bảng thuộc tính đóng.
        fireEvent.click(screen.getByRole('button', { name: 'Cài đặt SMA 20' }));
        const settings = await screen.findByRole('dialog', { name: settingsName });
        expect(screen.getAllByRole('dialog')).toEqual([settings]);

        // Mở bảng thuộc tính: hộp cài đặt đóng.
        fireEvent.dblClick(cells[0]!.host);
        await vi.waitFor(() => {
            expect(screen.queryByRole('dialog', { name: settingsName })).toBeNull();
            expect(screen.getAllByRole('dialog')).toHaveLength(1);
        });
    });

    it('on the phone the two sheets swap without the old one closing the new one', async () => {
        vi.stubGlobal('matchMedia', (query: string) => ({
            matches: query === LAYOUT_QUERIES.phone,
            media: query,
            addEventListener() {},
            removeEventListener() {},
        }));
        // Như trình duyệt thật: `back()` bỏ mục lịch sử và phát `popstate` ở lượt sau.
        const stack: unknown[] = [null];
        vi.spyOn(history, 'state', 'get').mockImplementation(() => stack.at(-1));
        vi.spyOn(history, 'pushState').mockImplementation((state) => void stack.push(state));
        vi.spyOn(history, 'back').mockImplementation(
            () =>
                void setTimeout(() => {
                    stack.pop();
                    window.dispatchEvent(new PopStateEvent('popstate'));
                }),
        );
        const settle = () => new Promise((done) => setTimeout(done, 5));
        legendRows.on = true;
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const d = cells[0]!.drawings;
        d.edit(line('d-1'));
        d.drawingAt = () => 'd-1';
        const settingsName = 'Trung bình trượt giản đơn SMA 20';
        fireEvent.dblClick(cells[0]!.host);
        const props = await screen.findByRole('dialog');
        expect(stack).toHaveLength(2);

        // Bảng thuộc tính → hộp cài đặt (chú giải điện thoại thu gọn: mở ra trước).
        fireEvent.click(
            document.querySelector<HTMLElement>('.legend-toggle[aria-expanded="false"]')!,
        );
        fireEvent.click(screen.getByRole('button', { name: 'Cài đặt SMA 20' }));
        const settings = await screen.findByRole('dialog', { name: settingsName });
        await settle();
        expect(props.isConnected).toBe(false);
        expect(screen.getAllByRole('dialog')).toEqual([settings]);
        expect(stack).toHaveLength(2);

        // Hộp cài đặt → bảng thuộc tính.
        fireEvent.dblClick(cells[0]!.host);
        await vi.waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1));
        await settle();
        expect(screen.queryByRole('dialog', { name: settingsName })).toBeNull();
        expect(screen.getAllByRole('dialog')).toHaveLength(1);
        expect(stack).toHaveLength(2);

        // Back đóng tấm còn lại và không lùi khỏi trang.
        stack.pop();
        window.dispatchEvent(new PopStateEvent('popstate'));
        await settle();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(stack).toEqual([null]);
    });

    /** Ô cao `cell` px, khối chú giải khung giá cao `legend` px (lớp phủ đo bằng `offsetHeight`). */
    const sized = (cell: number, legend: number) => {
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(legend);
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(cell);
        vi.stubGlobal(
            'ResizeObserver',
            class {
                constructor(private readonly cb: () => void) {}
                observe() {
                    this.cb();
                }
                disconnect() {}
            },
        );
    };
    /** Mở bảng thuộc tính của một đường; `right`: hình ở nửa phải nên bảng sang trái. */
    const openProperties = async (right = false) => {
        const d = cells[0]!.drawings;
        d.edit(line('d-1'));
        d.drawingAt = () => 'd-1';
        if (right) d.bounds = () => ({ x: 600, y: 50, width: 40, height: 20 });
        fireEvent.dblClick(cells[0]!.host);
        return screen.findByRole('dialog');
    };
    const box = (el: HTMLElement) => ({
        top: parseFloat(el.style.top),
        maxHeight: parseFloat(el.style.maxHeight),
    });

    it('the properties panel sits below the legend and still ends inside the cell', async () => {
        // Khối chú giải khung giá cao 72px (dòng đầu, một dòng chỉ báo, nút thu gọn).
        sized(600, 72);
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const dialog = await openProperties();
        // Dưới chú giải 8px; đáy vẫn chừa 40px của trục thời gian và thanh mốc.
        expect(box(dialog)).toEqual({ top: 80, maxHeight: 600 - 40 - 80 });
    });

    it('in a short cell with a long legend the panels cover the legend and stay usable', async () => {
        // Ô của lưới bốn trên màn 768px, tám chỉ báo trên khung giá: dưới chú giải còn 52px.
        sized(330, 230);
        legendRows.on = true;
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const props = await openProperties();
        expect(box(props)).toEqual({ top: 330 - 40 - 220, maxHeight: 220 });
        fireEvent.click(screen.getByRole('button', { name: 'Cài đặt SMA 20' }));
        const settings = await screen.findByRole('dialog', { name: /SMA 20/ });
        expect(box(settings)).toEqual({ top: 70, maxHeight: 220 });
    });

    it('in a cell too short for the panel it runs from the top to the bottom edge', async () => {
        sized(150, 120);
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const { top, maxHeight } = box(await openProperties());
        expect(top).toBe(8);
        expect(maxHeight).toBeGreaterThan(100);
        expect(top + maxHeight).toBeLessThanOrEqual(150 - 8);
    });

    it('on the left the properties panel stops above the sub-pane legends', async () => {
        // Khung giá 0–300, RSI 300–420, MACD 420–540 (toạ độ khung biểu đồ, ở đỉnh ô).
        paneLayout.rects = [
            ['main', { x: 0, y: 0, width: 700, height: 300 }],
            ['rsi', { x: 0, y: 300, width: 700, height: 120 }],
            ['macd', { x: 0, y: 420, width: 700, height: 120 }],
        ];
        sized(600, 40);
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const dialog = await openProperties(true);
        expect(dialog.style.left).toBe('8px');
        expect(box(dialog)).toEqual({ top: 48, maxHeight: 300 - 8 - 48 });
    });

    it('with no room above the sub-panes the properties panel goes right', async () => {
        paneLayout.rects = [
            ['main', { x: 0, y: 0, width: 700, height: 200 }],
            ['rsi', { x: 0, y: 200, width: 700, height: 340 }],
        ];
        sized(600, 40);
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const dialog = await openProperties(true);
        expect(dialog.style.left).toBe('');
        expect(dialog.style.right).not.toBe('');
        expect(box(dialog)).toEqual({ top: 48, maxHeight: 600 - 40 - 48 });
    });

    it('the properties panel moves to a drawing picked while it is open', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const d = cells[0]!.drawings;
        d.edit({ ...line('d-1'), name: 'A' });
        d.edit({ ...line('d-2'), name: 'B' });
        d.drawingAt = () => 'd-1';
        fireEvent.dblClick(cells[0]!.host);
        expect(await screen.findByRole('dialog', { name: 'A' })).toBeDefined();
        d.select('d-2');
        expect(await screen.findByRole('dialog', { name: 'B' })).toBeDefined();
        // Thêm vào lựa chọn (A vẫn được chọn) hay bỏ chọn hết: bảng ở yên.
        d.addToSelection('d-1');
        d.select(null);
        await new Promise((r) => setTimeout(r, 20));
        expect(screen.getByRole('dialog', { name: 'B' })).toBeDefined();
    });

    it('the note editor opens only on the active cell', async () => {
        data.set(WORKSPACE_KEY, JSON.stringify({ ...DEFAULT_WORKSPACE, layout: 'two' }));
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        await readyCell(1);
        const note = { ...line('n-1'), kind: 'text' as const, text: 'cũ' };
        for (const cell of cells) {
            cell.drawings.edit(note);
            cell.drawings.drawingAt = () => 'n-1';
            cell.drawings.points = () => [{ x: 10, y: 10 }];
        }
        const field = () => screen.queryByRole('textbox', { name: 'Nội dung ghi chú' });
        // Ô không đang chọn: không mở.
        fireEvent.dblClick(cells[1]!.host);
        expect(field()).toBeNull();
        fireEvent.dblClick(cells[0]!.host);
        expect(field()).not.toBeNull();
    });

    it('the Done pill of a path steps the legend down on the desktop too', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const overlay = document.querySelector<HTMLElement>('.chart-overlay')!;
        expect(overlay.classList.contains('chip-clear')).toBe(false);
        const rail = document.querySelector<HTMLElement>('.drawing-rail')!;
        fireEvent.click(within(rail).getByRole('button', { name: 'Hình & cọ vẽ' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Đường gấp khúc' }));
        await vi.waitFor(() =>
            expect(screen.getByRole('group', { name: 'Kết thúc đường gấp khúc' })).toBeDefined(),
        );
        expect(overlay.classList.contains('chip-clear')).toBe(true);
    });

    it('a double-click that finishes a path does not open the properties panel', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const d = cells[0]!.drawings;
        d.edit(line('d-1'));
        d.drawingAt = () => 'd-1';
        // Engine đang đặt điểm ở cả hai lần bấm (hình vừa xong nằm dưới con trỏ).
        fireEvent.keyDown(document.body, { key: 't', code: 'KeyT', altKey: true });
        expect(d.active()).toBe('trendline');
        press(0);
        press(0);
        fireEvent.dblClick(cells[0]!.host);
        // Chỉ lần bấm đầu còn đang đặt điểm (lần sau engine đã bỏ công cụ): vẫn là để vẽ.
        press(0);
        d.cancel();
        press(0);
        fireEvent.dblClick(cells[0]!.host);
        await new Promise((r) => setTimeout(r, 50));
        expect(screen.queryByRole('dialog')).toBeNull();

        // Nhấn đúp thường lên hình có sẵn vẫn mở bảng.
        press(0);
        press(0);
        fireEvent.dblClick(cells[0]!.host);
        expect(await screen.findByRole('dialog')).toBeDefined();
    });
});

describe('Terminal indicators', () => {
    const topBarButton = () =>
        document.querySelector<HTMLButtonElement>('.tb-button.with-text[aria-haspopup="dialog"]')!;

    it('Alt+I opens the browser, not inside the symbol search', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        fireEvent.click(screen.getByRole('button', { name: /^Tìm mã: / }));
        const input = document.querySelector<HTMLInputElement>('.symbol-popover input')!;
        expect(fireEvent.keyDown(input, { key: 'i', code: 'KeyI', altKey: true })).toBe(true);
        await Promise.resolve();
        expect(screen.queryByRole('dialog', { name: 'Chỉ báo' })).toBeNull();
        fireEvent.keyDown(input, { key: 'Escape' });

        // Đã có ai nhận phím thì thôi.
        const taken = new KeyboardEvent('keydown', {
            key: 'i',
            code: 'KeyI',
            altKey: true,
            bubbles: true,
            cancelable: true,
        });
        taken.preventDefault();
        document.body.dispatchEvent(taken);
        await Promise.resolve();
        expect(screen.queryByRole('dialog', { name: 'Chỉ báo' })).toBeNull();

        expect(fireEvent.keyDown(document.body, { key: 'ˆ', code: 'KeyI', altKey: true })).toBe(
            false,
        );
        expect(await screen.findByRole('dialog', { name: 'Chỉ báo' })).toBeTruthy();
    });

    it('while the browser is open, page shortcuts do not reach the chart behind it', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const d = cells[0]!.drawings;
        d.edit(line('d-1'));
        const undo = vi.spyOn(d, 'undo');
        const opener = topBarButton();
        opener.focus();
        fireEvent.click(opener);
        const dialog = await screen.findByRole('dialog', { name: 'Chỉ báo' });
        const allTab = within(dialog).getByRole('tab', { name: 'Tất cả' });
        allTab.focus();

        fireEvent.keyDown(allTab, { key: 'z', code: 'KeyZ', ctrlKey: true });
        fireEvent.keyDown(allTab, { key: 't', code: 'KeyT', altKey: true });
        // Alt+I lần nữa không đổi chỗ để trả tiêu điểm.
        fireEvent.keyDown(allTab, { key: 'i', code: 'KeyI', altKey: true });
        expect(undo).not.toHaveBeenCalled();
        expect(d.all()).toHaveLength(1);
        expect(d.active()).not.toBe('trendline');

        fireEvent.keyDown(allTab, { key: 'Escape' });
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(document.activeElement).toBe(opener);
    });

    it('drawing shortcuts from a button in the settings dialog leave the drawings alone', async () => {
        legendRows.on = true;
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const d = cells[0]!.drawings;
        d.edit(line('d-1'));
        const undo = vi.spyOn(d, 'undo');
        fireEvent.click(screen.getByRole('button', { name: 'Cài đặt SMA 20' }));
        const settings = await screen.findByRole('dialog', { name: /SMA 20/ });
        const done = within(settings).getByRole('button', { name: 'Xong' });
        done.focus();
        fireEvent.keyDown(done, { key: 'z', code: 'KeyZ', ctrlKey: true });
        fireEvent.keyDown(done, { key: 't', code: 'KeyT', altKey: true });
        expect(undo).not.toHaveBeenCalled();
        expect(d.active()).not.toBe('trendline');
        // Ngoài hộp thì phím tắt vẫn tới hình vẽ.
        fireEvent.keyDown(document.body, { key: 't', code: 'KeyT', altKey: true });
        expect(d.active()).toBe('trendline');
    });

    it('undo from the tree restores the chart it was removed from, after a switch', async () => {
        const rsi = { id: 'rsi:x', defId: 'rsi' };
        data.set(
            WORKSPACE_KEY,
            JSON.stringify({
                ...DEFAULT_WORKSPACE,
                layout: 'quad',
                activeSlot: 0,
                slots: DEFAULT_WORKSPACE.slots.map((slot, i) =>
                    i === 1 ? { ...slot, indicators: [rsi] } : slot,
                ),
            }),
        );
        render(() => <Terminal symbol={DEFAULT_WORKSPACE.slots[0]!.symbol} locale="vi" />);
        await readyCell(0);
        const saved = () => JSON.parse(data.get(WORKSPACE_KEY)!);
        const ids = (slot: number) =>
            saved().slots[slot].indicators.map((i: { id: string }) => i.id);
        const before = ids(0);
        fireEvent.click(screen.getByRole('button', { name: 'Cây đối tượng' }));
        const list = await screen.findByRole('list', { name: 'Chỉ báo' });
        fireEvent.click(within(list).getByRole('button', { name: 'Gỡ bỏ SMA 20' }));
        expect(ids(0)).not.toContain('sma:ma20');
        // Sang ô 2 rồi mới bấm hoàn tác.
        fireEvent.focusIn(slots()[1]!);
        expect(saved().activeSlot).toBe(1);
        const notices = document.querySelector<HTMLElement>('.terminal-notices')!;
        fireEvent.click(within(notices).getByRole('button', { name: 'Hoàn tác' }));
        expect(ids(0)).toEqual(before);
        expect(ids(1)).toEqual([rsi.id]);
    });

    it('on a tablet the tree gear closes the sidebar drawer so the settings show', async () => {
        vi.stubGlobal('matchMedia', (query: string) => ({
            matches: query === LAYOUT_QUERIES.tablet,
            media: query,
            addEventListener() {},
            removeEventListener() {},
        }));
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        fireEvent.click(screen.getByRole('button', { name: 'Cây đối tượng' }));
        const list = await screen.findByRole('list', { name: 'Chỉ báo' });
        expect(document.querySelector('.sidebar.drawer')).toBeTruthy();
        fireEvent.click(within(list).getByRole('button', { name: 'Cài đặt SMA 20' }));
        expect(document.querySelector('.sidebar')).toBeNull();
        expect(
            await screen.findByRole('dialog', { name: 'Trung bình trượt giản đơn SMA 20' }),
        ).toBeTruthy();
    });

    it('the object tree hides, opens settings and removes with undo', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        fireEvent.click(screen.getByRole('button', { name: 'Cây đối tượng' }));
        const list = await screen.findByRole('list', { name: 'Chỉ báo' });
        const smaIds = () => {
            const saved = JSON.parse(data.get(WORKSPACE_KEY) ?? 'null');
            return saved?.slots[saved.activeSlot].indicators.map((i: { id: string }) => i.id);
        };

        fireEvent.click(within(list).getByRole('button', { name: 'Ẩn SMA 20' }));
        expect(within(list).getByRole('button', { name: 'Hiện SMA 20' })).toBeTruthy();

        // Bánh răng đi qua kênh cài đặt của trang (PF6): ô đang chọn dựng hộp.
        fireEvent.click(within(list).getByRole('button', { name: 'Cài đặt SMA 20' }));
        expect(
            await screen.findByRole('dialog', { name: 'Trung bình trượt giản đơn SMA 20' }),
        ).toBeTruthy();

        // Gỡ có hoàn tác như chú giải: hộp của phiên bản đã gỡ đóng theo.
        const before = smaIds();
        fireEvent.click(within(list).getByRole('button', { name: 'Gỡ bỏ SMA 20' }));
        expect(smaIds()).not.toContain('sma:ma20');
        expect(screen.queryByRole('dialog')).toBeNull();
        const notices = document.querySelector<HTMLElement>('.terminal-notices')!;
        expect(notices.textContent).toContain('Đã gỡ SMA 20');
        fireEvent.click(within(notices).getByRole('button', { name: 'Hoàn tác' }));
        expect(smaIds()).toEqual(before);
    });
});

describe('Terminal chart menus', () => {
    /** Chuột phải vùng trống của ô `i` rồi chọn mục. */
    const pick = (i: number, name: string) => {
        cells[i]!.menu!({ x: 10, y: 10, drawingId: null, region: 'plot' });
        fireEvent.click(screen.getByRole('menuitem', { name }));
    };
    const tt = terminalT('vi');

    it('keys typed while go to date or the chart settings load stay off the chart behind', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const interval = () => screen.queryByRole('textbox', { name: tt('nav.intervalEntry') });
        fireEvent.keyDown(document.body, { key: 'g', code: 'KeyG', altKey: true });
        // Chunk chưa tới: chữ số không mở ô nhập khung sau nền tối.
        fireEvent.keyDown(document.body, { key: '3', code: 'Digit3' });
        await screen.findByRole('dialog', { name: tt('nav.goToDate') });
        expect(interval()).toBeNull();
        fireEvent.keyDown(document.body, { key: 'Escape' });
        await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

        pick(0, tt('menu.chartSettings'));
        fireEvent.keyDown(document.body, { key: '3', code: 'Digit3' });
        await screen.findByRole('dialog', { name: tt('settings.chartTitle') });
        expect(interval()).toBeNull();
    });

    it('the right-click compare entry opens the compare search', () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        pick(0, tt('menu.compare'));
        expect(screen.getByRole('dialog', { name: tt('compare.pick') })).toBeTruthy();
    });

    it('a right-click on the price axis opens the scale menu of that cell', async () => {
        data.set(WORKSPACE_KEY, JSON.stringify({ ...DEFAULT_WORKSPACE, layout: 'two' }));
        render(() => <Terminal symbol="FPT" locale="vi" />);
        cells[1]!.menu!({ x: 10, y: 10, drawingId: null, region: 'priceAxis' });
        const menu = await screen.findByRole('menu', { name: tt('scaleMenu.label') });
        expect(screen.getAllByRole('menu')).toEqual([menu]);
        fireEvent.click(screen.getByRole('menuitemradio', { name: tt('scaleMenu.logarithmic') }));
        expect(screen.queryByRole('menu')).toBeNull();
        const saved = JSON.parse(data.get(WORKSPACE_KEY)!);
        expect(saved.activeSlot).toBe(1);
        expect(saved.slots[1].scale.mode).toBe('logarithmic');
    });

    it('chart settings asked before the cell is registered do not pop up later', async () => {
        data.set(WORKSPACE_KEY, JSON.stringify({ ...DEFAULT_WORKSPACE, layout: 'two' }));
        // Chunk nạp sẵn: hộp (nếu sống lại) hiện ngay, test không phụ thuộc tốc độ nạp.
        await import('./settings/ChartSettings');
        render(() => <Terminal symbol="FPT" locale="vi" />);
        const get = Map.prototype.get;
        const spy = vi.spyOn(Map.prototype, 'get').mockImplementation(function (
            this: Map<unknown, unknown>,
            key: unknown,
        ) {
            const value = get.call(this, key);
            const isCell =
                typeof value === 'object' && value !== null && 'settingDefaults' in value;
            return isCell ? undefined : value;
        });
        pick(0, tt('menu.chartSettings'));
        spy.mockRestore();
        // Đổi ô đang chọn: yêu cầu cũ không được sống lại.
        fireEvent.focusIn(slots()[1]!);
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(screen.queryByRole('dialog', { name: tt('settings.chartTitle') })).toBeNull();
    });
});

describe('Terminal shortcuts', () => {
    const saved = () => JSON.parse(data.get(WORKSPACE_KEY)!);
    const searchInput = () =>
        document.querySelector<HTMLInputElement>('.symbol-popover input[role="combobox"]');

    it('letters in the symbol search do not run tool shortcuts', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        fireEvent.click(screen.getByRole('button', { name: /^Tìm mã: / }));
        const input = searchInput()!;
        for (const init of [
            { key: 't', code: 'KeyT' },
            { key: 't', code: 'KeyT', altKey: true },
            { key: '2', code: 'Digit2', altKey: true },
        ])
            expect(fireEvent.keyDown(input, init)).toBe(true);
        expect(cells[0]!.drawings.active()).toBeNull();
        expect(searchInput()!.value).toBe('');
        expect(data.get(WORKSPACE_KEY)).toBeUndefined();
    });

    it('Alt+2 sets the active slot to weekly', () => {
        data.set(
            WORKSPACE_KEY,
            JSON.stringify({ ...DEFAULT_WORKSPACE, layout: 'two', activeSlot: 1 }),
        );
        render(() => <Terminal symbol="FPT" locale="vi" />);
        expect(fireEvent.keyDown(document.body, { key: '2', code: 'Digit2', altKey: true })).toBe(
            false,
        );
        expect(saved().slots[1].timeframe).toBe('1W');
        expect(saved().slots[0].timeframe).toBe('1D');
    });

    it('a rebound shortcut runs and the old keys do not', async () => {
        data.set(
            'merix.shortcuts',
            JSON.stringify({
                version: 1,
                overrides: {
                    'tool.trendline': {
                        key: 'y',
                        ctrl: false,
                        meta: false,
                        alt: true,
                        shift: false,
                    },
                },
            }),
        );
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        fireEvent.keyDown(document.body, { key: 't', code: 'KeyT', altKey: true });
        expect(cells[0]!.drawings.active()).toBeNull();
        fireEvent.keyDown(document.body, { key: 'y', code: 'KeyY', altKey: true });
        expect(cells[0]!.drawings.active()).toBe('trendline');
    });

    it('? opens the shortcuts dialog, rebinding there saves, and ? closes it', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const question = { key: '?', code: 'Slash', shiftKey: true };
        fireEvent.keyDown(document.body, question);
        const dialog = await screen.findByRole('dialog', { name: 'Phím tắt' });
        // Phím tắt khác không tới biểu đồ khuất sau hộp.
        fireEvent.keyDown(dialog, { key: 't', code: 'KeyT', altKey: true });
        expect(cells[0]!.drawings.active()).toBeNull();

        fireEvent.click(within(dialog).getByRole('button', { name: 'Đổi Đường xu hướng' }));
        fireEvent.keyDown(dialog, { key: 'y', code: 'KeyY', altKey: true });
        expect(JSON.parse(data.get('merix.shortcuts')!).overrides['tool.trendline'].key).toBe('y');
        // Phím đã có việc thì được liệt kê: phát lại (task 6), tìm lệnh (task 8).
        expect(within(dialog).getByText('Phát lại')).toBeTruthy();
        expect(within(dialog).getByText('Tìm lệnh')).toBeTruthy();
        expect(cells[0]!.drawings.active()).toBeNull();

        fireEvent.keyDown(dialog, question);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('typing a letter on the chart opens symbol search with it', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const host = cells[0]!.host;
        host.tabIndex = 0;
        host.focus();
        expect(fireEvent.keyDown(host, { key: 'h', code: 'KeyH' })).toBe(false);
        expect(searchInput()!.value).toBe('h');
        expect(document.activeElement).toBe(searchInput());
        // Đóng thì tiêu điểm về biểu đồ.
        fireEvent.keyDown(searchInput()!, { key: 'Escape' });
        expect(searchInput()).toBeNull();
        expect(document.activeElement).toBe(host);
    });

    it('typing a digit opens the interval box with it', () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        expect(fireEvent.keyDown(document.body, { key: '3', code: 'Digit3' })).toBe(false);
        expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('3');
    });

    it('typing does not open anything from a button outside the chart', () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        const button = screen.getByRole('button', { name: /^Tìm mã: / });
        button.focus();
        expect(fireEvent.keyDown(button, { key: 'h', code: 'KeyH' })).toBe(true);
        expect(fireEvent.keyDown(document.body, { key: 'h', code: 'KeyH', ctrlKey: true })).toBe(
            true,
        );
        expect(searchInput()).toBeNull();
    });

    it('Alt+B, Alt+L, Alt+P and the pan and zoom keys act on the page and the active cell', () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        const collapsed = DEFAULT_WORKSPACE.sidebar.collapsed;
        fireEvent.keyDown(document.body, { key: 'b', code: 'KeyB', altKey: true });
        expect(saved().sidebar.collapsed).toBe(!collapsed);
        const alt = (letter: string) =>
            fireEvent.keyDown(document.body, {
                key: letter,
                code: `Key${letter.toUpperCase()}`,
                altKey: true,
            });
        alt('l');
        expect(saved().slots[0].scale.mode).toBe('logarithmic');
        alt('p');
        expect(saved().slots[0].scale.mode).toBe('percentage');
        alt('p');
        expect(saved().slots[0].scale.mode).toBe('linear');

        // Thang của ô tới biểu đồ: Alt+L đổi `slot.scale`, ô nhận nó qua `setState`.
        expect(cells[0]!.setState).toHaveBeenCalledWith(
            expect.objectContaining({ scale: expect.objectContaining({ mode: 'logarithmic' }) }),
        );

        const calls: unknown[] = [];
        Object.assign(cells[0]!.chart, {
            timeScale: () => ({ shiftBy: (n: number) => calls.push(['shift', n]) }),
            zoomBy: (n: number) => calls.push(['zoom', n]),
        });
        for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])
            fireEvent.keyDown(document.body, { key, code: key, shiftKey: true });
        fireEvent.keyDown(document.body, { key: '0', code: 'Digit0', altKey: true });
        expect(calls).toEqual([
            ['shift', -10],
            ['shift', 10],
            ['zoom', 1.25],
            ['zoom', 0.8],
        ]);
        // Đặt lại khung qua ô: ô bỏ việc trả lại lần kéo khi đang nạp.
        expect(cells[0]!.resetView).toHaveBeenCalledTimes(1);
    });

    it('End and Home go to the newest and the first bar of the active cell, not from a menu or list', () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        expect(fireEvent.keyDown(document.body, { key: 'End', code: 'End' })).toBe(false);
        expect(cells[0]!.toLatest).toHaveBeenCalledTimes(1);
        expect(fireEvent.keyDown(document.body, { key: 'Home', code: 'Home' })).toBe(false);
        expect(cells[0]!.toStart).toHaveBeenCalledTimes(1);
        // Menu trong ô và nút của danh sách ngoài ô giữ Home/End của chúng.
        const menu = document.createElement('div');
        menu.setAttribute('role', 'menu');
        const item = document.createElement('button');
        menu.append(item);
        document.querySelector('.chart-cell')!.append(menu);
        item.focus();
        expect(fireEvent.keyDown(item, { key: 'Home', code: 'Home' })).toBe(true);
        const button = screen.getByRole('button', { name: /^Tìm mã: / });
        button.focus();
        expect(fireEvent.keyDown(button, { key: 'End', code: 'End' })).toBe(true);
        expect(cells[0]!.toStart).toHaveBeenCalledTimes(1);
        expect(cells[0]!.toLatest).toHaveBeenCalledTimes(1);
    });

    it('Alt+G opens go to date for the active cell', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        fireEvent.keyDown(document.body, { key: 'g', code: 'KeyG', altKey: true });
        expect(await screen.findByRole('dialog', { name: 'Tới ngày' })).toBeTruthy();
    });

    const ctrlK = { key: 'k', code: 'KeyK', ctrlKey: true };
    const paletteBox = () => screen.queryByRole('dialog', { name: 'Bảng lệnh' });
    const paletteInput = () => screen.findByRole('combobox', { name: 'Bảng lệnh' });
    const tick = () => new Promise((done) => setTimeout(done, 0));

    it('Ctrl+K opens the command palette, and a command from it reaches the active cell', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        expect(fireEvent.keyDown(document.body, ctrlK)).toBe(false);
        const input = await paletteInput();
        // Đang mở: phím của trang không tới biểu đồ, Ctrl+K không mở thêm.
        fireEvent.keyDown(document.body, { key: 't', code: 'KeyT', altKey: true });
        expect(cells[0]!.drawings.active()).toBeNull();
        expect(fireEvent.keyDown(input, ctrlK)).toBe(false);
        expect(screen.getAllByRole('dialog')).toHaveLength(1);

        fireEvent.input(input, { target: { value: 'duong xu huong' } });
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(paletteBox()).toBeNull();
        expect(cells[0]!.drawings.active()).toBe('trendline');
        expect(JSON.parse(data.get('merix.commandRecents')!).ids).toEqual(['tool:trendline']);
    });

    it('Ctrl+K does not stack on a modal dialog or act inside the indicator settings', async () => {
        legendRows.on = true;
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        fireEvent.keyDown(document.body, { key: 'g', code: 'KeyG', altKey: true });
        await screen.findByRole('dialog', { name: 'Tới ngày' });
        expect(fireEvent.keyDown(document.body, ctrlK)).toBe(false);
        // Chunk đã nạp sẵn: hộp mà mở thì đã hiện sau một lượt.
        await tick();
        expect(paletteBox()).toBeNull();
        fireEvent.keyDown(document.body, { key: 'Escape' });

        fireEvent.click(screen.getByRole('button', { name: 'Cài đặt SMA 20' }));
        const settings = await screen.findByRole('dialog', { name: /SMA 20$/ });
        // Trình duyệt cũng không được nhận Ctrl+K.
        expect(fireEvent.keyDown(settings, ctrlK)).toBe(false);
        await tick();
        expect(paletteBox()).toBeNull();
    });

    it('Ctrl+K in the help dialog or the indicator browser does not reach the browser', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        fireEvent.keyDown(document.body, { key: '?', code: 'Slash', shiftKey: true });
        const help = await screen.findByRole('dialog', { name: 'Phím tắt' });
        expect(fireEvent.keyDown(help, ctrlK)).toBe(false);
        fireEvent.keyDown(help, { key: '?', code: 'Slash', shiftKey: true });

        fireEvent.keyDown(document.body, { key: 'i', code: 'KeyI', altKey: true });
        const browser = await screen.findByRole('dialog');
        expect(fireEvent.keyDown(browser.querySelector('input')!, ctrlK)).toBe(false);
        await tick();
        expect(paletteBox()).toBeNull();
    });

    it('Ctrl+K closes an open menu, so the first Escape closes the palette', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        const button = screen.getByRole('button', { name: 'Lưới biểu đồ' });
        fireEvent.click(button);
        expect(screen.getByRole('menu')).toBeTruthy();
        fireEvent.keyDown(document.activeElement!, ctrlK);
        await paletteInput();
        expect(screen.queryByRole('menu')).toBeNull();
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
        expect(paletteBox()).toBeNull();
        expect(document.activeElement).toBe(button);
    });

    /** Mở bảng lệnh, gõ, Enter. */
    const runCommand = async (text: string) => {
        fireEvent.keyDown(document.body, ctrlK);
        const input = await paletteInput();
        fireEvent.input(input, { target: { value: text } });
        fireEvent.keyDown(input, { key: 'Enter' });
    };

    it('choosing a symbol from the palette sets the active slot', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        await runCommand('hpg');
        expect(saved().slots[0].symbol).toBe('HPG');
    });

    it('a data type from the palette sets the active slot', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        await runCommand('renko');
        expect(saved().slots[0].chartType).toBe('renko');
    });

    it('newest and first bar run from the palette', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        await runCommand('toi nen moi nhat');
        expect(cells[0]!.toLatest).toHaveBeenCalledTimes(1);
        await runCommand('toi nen dau tien');
        expect(cells[0]!.toStart).toHaveBeenCalledTimes(1);
    });

    it.each([
        [
            'the limit',
            Array.from({ length: 12 }, (_, i) => ({ id: `sma:a${i}`, defId: 'sma' })),
            // Gõ "rsi" rồi Enter ngay là mở mã 3 chữ, không phải thêm chỉ báo.
            'suc manh tuong doi',
            'Mỗi biểu đồ tối đa 12 chỉ báo',
        ],
        ['a one-per-chart indicator', [{ id: 'vpvr:a', defId: 'vpvr' }], 'vpvr', /^Biểu đồ đã có /],
    ])('the palette says why an indicator is refused: %s', async (_, indicators, text, said) => {
        const slot = { ...DEFAULT_WORKSPACE.slots[0]!, indicators };
        data.set(
            WORKSPACE_KEY,
            JSON.stringify({ ...DEFAULT_WORKSPACE, slots: [slot, DEFAULT_WORKSPACE.slots[1]] }),
        );
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        await runCommand(text);
        expect(await screen.findByText(said)).toBeTruthy();
    });

    it('the replay button and Alt+Shift+R open the bar picker; Enter starts, Esc gives focus back', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Phát lại' });
        // Ô chưa có nến: chưa có gì để phát lại, và nút nói rõ điều đó.
        expect(button.disabled).toBe(true);

        await readyCell(0);
        await vi.waitFor(() => expect(button.disabled).toBe(false));
        Object.assign(cells[0]!.chart, {
            barCount: () => 50,
            barAt: (i: number) => ({ time: Date.UTC(2026, 0, 1 + i) }),
            timeScale: () => ({
                visibleLogicalRange: () => ({ from: 10, to: 30 }),
                indexToX: (i: number) => i * 10,
            }),
        });
        button.focus();
        fireEvent.click(button);
        const picker = await screen.findByRole('slider', { name: 'Chọn nến để bắt đầu phát lại' });
        expect(document.activeElement).toBe(picker);
        fireEvent.keyDown(picker, { key: 'Escape' });
        expect(screen.queryByRole('slider', { name: 'Chọn nến để bắt đầu phát lại' })).toBeNull();
        expect(document.activeElement).toBe(button);

        fireEvent.keyDown(document.body, { key: 'R', code: 'KeyR', altKey: true, shiftKey: true });
        const again = await screen.findByRole('slider', { name: 'Chọn nến để bắt đầu phát lại' });
        // Bàn phím bắt đầu từ nến giữa khung; Shift đi mười nến.
        fireEvent.keyDown(again, { key: 'ArrowRight', shiftKey: true });
        expect(again.getAttribute('aria-valuenow')).toBe('30');
        fireEvent.keyDown(again, { key: 'Enter' });
        await vi.waitFor(() => expect(cells[0]!.startReplay).toHaveBeenCalledWith(30));
    });

    it('replay from the palette opens the bar picker on the active cell', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell(0);
        Object.assign(cells[0]!.chart, {
            barCount: () => 50,
            barAt: (i: number) => ({ time: Date.UTC(2026, 0, 1 + i) }),
            timeScale: () => ({
                visibleLogicalRange: () => ({ from: 10, to: 30 }),
                indexToX: (i: number) => i * 10,
            }),
        });
        await runCommand('phat lai');
        expect(paletteBox()).toBeNull();
        const picker = await screen.findByRole('slider', { name: 'Chọn nến để bắt đầu phát lại' });
        fireEvent.keyDown(picker, { key: 'Enter' });
        await vi.waitFor(() => expect(cells[0]!.startReplay).toHaveBeenCalledWith(20));
    });

    it('Alt+L and Alt+P while comparing change nothing and say the scale stays in percent', async () => {
        data.set(
            WORKSPACE_KEY,
            JSON.stringify({
                ...DEFAULT_WORKSPACE,
                slots: DEFAULT_WORKSPACE.slots.map((s, i) =>
                    i === 0
                        ? {
                              ...s,
                              compare: [{ symbol: 'VNM' }],
                              scale: { ...s.scale, mode: 'percentage' },
                              scaleBeforeCompare: 'logarithmic',
                          }
                        : s,
                ),
            }),
        );
        render(() => <Terminal symbol="FPT" locale="vi" />);
        const altKey = (letter: string) =>
            fireEvent.keyDown(document.body, {
                key: letter,
                code: `Key${letter.toUpperCase()}`,
                altKey: true,
            });
        const before = data.get(WORKSPACE_KEY);
        altKey('l');
        altKey('p');
        expect(data.get(WORKSPACE_KEY)).toBe(before);
        const notices = document.querySelector<HTMLElement>('.terminal-notices')!;
        expect(
            await within(notices).findAllByText('Đang so sánh nên thang giá giữ phần trăm'),
        ).not.toHaveLength(0);
    });
});

describe('Terminal data window and chart actions', () => {
    const alt = (letter: string) =>
        fireEvent.keyDown(document.body, {
            key: letter,
            code: `Key${letter.toUpperCase()}`,
            altKey: true,
        });
    const panel = () => document.querySelector('.bottom-panel');
    const saved = () => JSON.parse(data.get(WORKSPACE_KEY)!);

    it('Alt+D opens the panel, saves it, and closing gives focus back', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        const host = cells[0]!.host;
        host.tabIndex = 0;
        host.focus();
        expect(alt('d')).toBe(false);
        expect(saved().panel.open).toBe(true);
        const close = await screen.findByRole('button', { name: 'Đóng bảng dưới' });
        await vi.waitFor(() =>
            expect(panel()!.textContent).toContain('Trỏ vào một nến để xem số liệu.'),
        );
        close.focus();
        fireEvent.click(close);
        expect(saved().panel.open).toBe(false);
        expect(panel()).toBeNull();
        expect(document.activeElement).toBe(host);
    });

    it('the phone "Thêm" drawer opens the data window', async () => {
        vi.stubGlobal('matchMedia', (query: string) => ({
            matches: query === LAYOUT_QUERIES.phone,
            media: query,
            addEventListener() {},
            removeEventListener() {},
        }));
        render(() => <Terminal symbol="FPT" locale="vi" />);
        fireEvent.click(document.querySelector('.mobile-tab-bar [data-tab="more"]')!);
        fireEvent.click(screen.getByRole('button', { name: 'Cửa sổ dữ liệu' }));
        const drawer = await screen.findByRole('dialog', { name: 'Cửa sổ dữ liệu' });
        await vi.waitFor(() => expect(drawer.querySelector('.data-window')).not.toBeNull());
        expect(panel()).toBeNull();
    });

    it('Alt+X with no visible bars says so', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        Object.assign(cells[0]!.chart, { barCount: () => 0 });
        expect(alt('x')).toBe(false);
        expect(await screen.findByText('Không có nến nào đang hiện để xuất')).toBeTruthy();
    });

    it('Alt+X downloads the visible bars', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        const bar = (i: number) => ({ time: i * 86_400_000, open: i, high: i, low: i, close: i });
        Object.assign(cells[0]!.chart, {
            barCount: () => 5,
            timeScale: () => ({ visibleLogicalRange: () => ({ from: 0.6, to: 2.4 }) }),
        });
        const blobs: Blob[] = [];
        vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
            blobs.push(blob as Blob);
            return 'blob:x';
        });
        const names: string[] = [];
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
            this: HTMLAnchorElement,
        ) {
            names.push(this.download);
        });
        cells[0]!.readout = (index) => ({
            bar: bar(index!),
            real: bar(index!),
            prevClose: null,
            indicators: [
                {
                    id: 'sma:ma20',
                    paneId: 'main',
                    values: [{ title: 'SMA', color: '#fff', value: null }],
                    hidden: false,
                    error: false,
                    pending: false,
                    failure: null,
                },
            ],
            compare: [],
        });
        alt('x');
        await vi.waitFor(() => expect(names).toHaveLength(1));
        expect(names[0]).toMatch(/^FPT_1D_\d{8}\.csv$/);
        expect((await blobs[0]!.text()).split('\n')).toEqual([
            '\uFEFFdate,open,high,low,close,volume,SMA 20',
            '1970-01-02,1,1,1,1,,',
            '1970-01-03,2,2,2,2,,',
        ]);
    });

    const bar = (i: number) => ({ time: i * 86_400_000, open: i, high: i, low: i, close: i });
    /** Tên các tệp được tải. */
    const downloads = () => {
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
        const names: string[] = [];
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
            this: HTMLAnchorElement,
        ) {
            names.push(this.download);
        });
        return names;
    };
    /** happy-dom không giải ảnh và không có canvas 2D. */
    const fakeCanvas = (decode: () => Promise<void> = async () => {}) => {
        vi.stubGlobal(
            'Image',
            class {
                src = '';
                width = 10;
                height = 10;
                decode = decode;
            },
        );
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
            fillRect() {},
            drawImage() {},
            fillText() {},
        } as unknown as CanvasRenderingContext2D);
        vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
            done(new Blob()),
        );
        vi.spyOn(console, 'error').mockImplementation(() => {});
    };
    const readyChart = (url: string | null = 'data:image/png;base64,') => {
        Object.assign(cells[0]!.chart, { toDataURL: () => url });
        cells[0]!.readout = () => ({
            bar: bar(1),
            real: bar(1),
            prevClose: null,
            indicators: [],
            compare: [],
        });
    };
    const clipboard = (write: () => Promise<void>) => {
        vi.stubGlobal('navigator', { clipboard: { write }, userAgent: 'test', platform: 'test' });
        vi.stubGlobal('ClipboardItem', class {});
    };

    it('Alt+C copies the image and says so', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        fakeCanvas();
        readyChart();
        const write = vi.fn(async () => {});
        clipboard(write);
        const names = downloads();
        alt('c');
        expect(await screen.findByText('Đã chép ảnh biểu đồ')).toBeTruthy();
        expect(write).toHaveBeenCalledTimes(1);
        expect(names).toEqual([]);
    });

    it('Alt+C downloads the image when the browser refuses the copy', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        fakeCanvas();
        readyChart();
        clipboard(async () => {
            throw new Error('NotAllowedError');
        });
        const names = downloads();
        alt('c');
        expect(
            await screen.findByText('Trình duyệt không cho chép ảnh, đã tải ảnh xuống'),
        ).toBeTruthy();
        expect(names).toHaveLength(1);
        expect(names[0]).toMatch(/^FPT_1D_\d{8}\.png$/);
    });

    it.each([
        ['the image does not decode', 'data:,', () => Promise.reject(new Error('decode'))],
        ['the engine has no image', null, async () => {}],
    ])('says the image failed when %s', async (_, url, decode) => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        fakeCanvas(decode);
        readyChart(url);
        alt('c');
        expect(await screen.findByText('Không tạo được ảnh biểu đồ')).toBeTruthy();
        expect(screen.queryByText('Không tải được bảng này, thử lại sau')).toBeNull();
    });

    it('says the CSV failed', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        vi.spyOn(console, 'error').mockImplementation(() => {});
        Object.assign(cells[0]!.chart, {
            barCount: () => {
                throw new Error('boom');
            },
        });
        alt('x');
        expect(await screen.findByText('Không xuất được CSV')).toBeTruthy();
        expect(screen.queryByText('Không tải được bảng này, thử lại sau')).toBeNull();
    });

    it('names the file after the cell that was active when the key was pressed', async () => {
        data.set(WORKSPACE_KEY, JSON.stringify({ ...DEFAULT_WORKSPACE, layout: 'two' }));
        render(() => <Terminal symbol="HPG" locale="vi" />);
        const active = Number(saved().activeSlot);
        const other = 1 - active;
        Object.assign(cells[active]!.chart, {
            barCount: () => 1,
            timeScale: () => ({ visibleLogicalRange: () => ({ from: 0, to: 0 }) }),
        });
        cells[active]!.readout = () => ({
            bar: bar(1),
            real: bar(1),
            prevClose: null,
            indicators: [],
            compare: [],
        });
        const names = downloads();
        alt('x');
        // Đổi ô trong lúc mã xuất còn đang nạp.
        fireEvent.focusIn(slots()[other]!);
        expect(slots()[other]!.getAttribute('data-active')).toBe('true');
        await vi.waitFor(() => expect(names).toHaveLength(1));
        expect(slots()[other]!.getAttribute('data-symbol')).not.toBe('HPG');
        expect(names[0]).toMatch(/^HPG_/);
    });
});

describe('ChartGrid', () => {
    it('unmounts hidden cells and brings them back with their symbols', () => {
        const store = createRoot(() =>
            createWorkspaceStore({
                initial: { ...DEFAULT_WORKSPACE, layout: 'quad' },
                storage: null,
                locale: 'vi',
            }),
        );
        render(() => (
            <ChartGrid
                page={{
                    ws: store.ws,
                    actions: store.actions,
                    link: new ChartLink(),
                    mode: () => 'desktop',
                    locale: 'vi',
                }}
            />
        ));
        expect(slots()).toHaveLength(4);
        store.actions.setSymbol(2, 'SSI');
        expect(cells[2]!.setState).toHaveBeenCalledWith({ symbol: 'SSI' });

        store.actions.setLayout('single');
        expect(slots()).toHaveLength(1);
        expect(cells.slice(1, 4).every((c) => c.destroy.mock.calls.length === 1)).toBe(true);
        expect(cells[0]!.destroy).not.toHaveBeenCalled();

        store.actions.setLayout('quad');
        expect(slots().map((s) => s.dataset.symbol)).toEqual(['VNINDEX', 'FPT', 'SSI', 'VCB']);
        expect(cells.slice(4).map((c) => c.symbol)).toEqual(['FPT', 'SSI', 'VCB']);
    });
});

describe('Terminal view link', () => {
    const open = (hash: string) => {
        history.replaceState(null, '', `/asset/HPG${hash}`);
        render(() => <Terminal symbol="HPG" locale="vi" />);
    };
    const stored = () => JSON.parse(data.get(WORKSPACE_KEY) ?? 'null');
    /** "Sao chép liên kết" nằm trong menu "Thêm". */
    const copyLink = () => {
        fireEvent.click(screen.getByRole('button', { name: 'Thao tác khác' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Sao chép liên kết' }));
    };
    afterEach(() => history.replaceState(null, '', '/'));

    it('a #view link replaces the layout, clears the hash and can be undone', async () => {
        await loadShare();
        data.set(WORKSPACE_KEY, JSON.stringify(DEFAULT_WORKSPACE));
        const shared = {
            ...DEFAULT_WORKSPACE,
            layout: 'two' as const,
            slots: DEFAULT_WORKSPACE.slots.map((s, i) => (i === 0 ? { ...s, symbol: 'HPG' } : s)),
        };
        open(encodeView(shared, null).link);
        await vi.dynamicImportSettled();
        expect(slots()).toHaveLength(2);
        expect(location.hash).toBe('');
        expect(stored().layout).toBe('two');
        const notices = document.querySelector<HTMLElement>('.terminal-notices')!;
        fireEvent.click(within(notices).getByRole('button', { name: 'Hoàn tác' }));
        expect(stored()).toMatchObject({ layout: 'single' });
        expect(stored().slots[0].symbol).toBe('VNINDEX');
        expect(slots()).toHaveLength(1);
    });

    it('a broken link leaves the workspace alone', async () => {
        const before = JSON.stringify(DEFAULT_WORKSPACE);
        data.set(WORKSPACE_KEY, before);
        open('#view=1.@@@');
        expect(await screen.findByText('Liên kết không hợp lệ')).toBeTruthy();
        expect(data.get(WORKSPACE_KEY)).toBe(before);
        expect(location.hash).toBe('');
    });

    it('applies the shared time range to the active chart once it has loaded', async () => {
        open(encodeView(DEFAULT_WORKSPACE, { from: 5, to: 9 }).link);
        // Đi tới `from` (tải lùi khi cũ hơn nến đã có) rồi đặt đúng khoảng trong cùng một lệnh, để
        // ô liên kết chỉ nhận khung cuối.
        await vi.waitFor(() =>
            expect(cells[0]!.goTo).toHaveBeenCalledExactlyOnceWith(5, { from: 5, to: 9 }),
        );
        expect(cells[0]!.setVisibleTimeRange).not.toHaveBeenCalled();
    });

    it('a range clicked while the shared link still goes stays highlighted', async () => {
        let arrive!: () => void;
        goToGate.wait = new Promise((resolve) => (arrive = resolve));
        open(encodeView(DEFAULT_WORKSPACE, { from: 5, to: 9 }).link);
        await vi.waitFor(() => expect(cells[0]!.goTo).toHaveBeenCalledTimes(1));
        const slot = slots()[0]!;
        fireEvent.click(within(slot).getByText('1N'));
        arrive();
        await cells[0]!.goTo.mock.results[0]!.value;
        await Promise.resolve();
        const pressed = slot.querySelector('.range-preset[aria-pressed="true"]');
        expect(pressed?.textContent).toBe('1N');
    });

    it('copies a link to the active chart', async () => {
        const writeText = vi.fn<(url: string) => Promise<void>>(async () => {});
        vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
        open('');
        copyLink();
        expect(await screen.findByText('Đã sao chép liên kết')).toBeTruthy();
        const url = writeText.mock.calls[0]![0];
        expect(url.startsWith(`${location.origin}/asset/HPG#view=1.`)).toBe(true);
    });

    it('says so when the copied link holds only the selected chart', async () => {
        const params = Object.fromEntries(
            [0, 1, 2, 3, 4, 5].map((n) => [`a_rather_long_input_name_${n}`, 123456]),
        );
        const indicators = Array.from({ length: 12 }, (_, n) => ({
            id: `rsi:${n}`,
            defId: 'rsi',
            params,
        }));
        data.set(
            WORKSPACE_KEY,
            JSON.stringify({
                ...DEFAULT_WORKSPACE,
                layout: 'eight',
                slots: DEFAULT_WORKSPACE.slots.map((s) => ({ ...s, indicators })),
            }),
        );
        const writeText = vi.fn(async () => {});
        vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
        open('');
        copyLink();
        expect(
            await screen.findByText(
                'Đã sao chép liên kết chỉ gồm biểu đồ đang chọn, vì cả lưới biểu đồ quá dài',
            ),
        ).toBeTruthy();
    });

    it('shows the link to copy by hand when the clipboard refuses', async () => {
        const writeText = vi.fn(async () => Promise.reject(new Error('denied')));
        vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
        open('');
        copyLink();
        const input = await screen.findByRole<HTMLInputElement>(
            'textbox',
            { name: 'Sao chép liên kết này' },
            { timeout: 5000 },
        );
        expect(input.value).toContain('/asset/HPG#view=1.');
        fireEvent.keyDown(input, { key: 'Escape' });
        expect(screen.queryByRole('textbox', { name: 'Sao chép liên kết này' })).toBeNull();
    });
});

describe('Terminal view link in an open tab', () => {
    const stored = () => JSON.parse(data.get(WORKSPACE_KEY) ?? 'null');
    const two = {
        ...DEFAULT_WORKSPACE,
        layout: 'two' as const,
        slots: DEFAULT_WORKSPACE.slots.map((s, i) => (i === 0 ? { ...s, symbol: 'HPG' } : s)),
    };
    const paste = (hash: string) => {
        history.replaceState(null, '', `/asset/HPG${hash}`);
        // Như trình duyệt khi chỉ đổi hash: `popstate` trước, rồi mới `hashchange`.
        fireEvent(window, new PopStateEvent('popstate'));
        fireEvent(window, new HashChangeEvent('hashchange'));
    };
    const undo = () =>
        fireEvent.click(
            within(document.querySelector<HTMLElement>('.terminal-notices')!).getByRole('button', {
                name: 'Hoàn tác',
            }),
        );
    const mount = () => {
        history.replaceState(null, '', '/asset/HPG');
        data.set(WORKSPACE_KEY, JSON.stringify(DEFAULT_WORKSPACE));
        render(() => <Terminal symbol="HPG" locale="vi" />);
    };
    afterEach(() => history.replaceState(null, '', '/'));

    it('applies a pasted link and its time range, and clears the hash', async () => {
        mount();
        paste(encodeView(two, { from: 5, to: 9 }).link);
        await vi.dynamicImportSettled();
        expect(slots()).toHaveLength(2);
        expect(location.hash).toBe('');
        await vi.waitFor(() =>
            expect(cells[0]!.goTo).toHaveBeenCalledExactlyOnceWith(5, { from: 5, to: 9 }),
        );
    });

    it('undo restores the charts only, keeping what changed meanwhile', async () => {
        mount();
        paste(encodeView(two, null).link);
        await vi.dynamicImportSettled();
        fireEvent.click(screen.getByTitle('Ẩn bảng bên'));
        undo();
        expect(slots()).toHaveLength(1);
        expect(stored()).toMatchObject({ layout: 'single', sidebar: { collapsed: true } });
    });

    it('undo puts back a sync flag the link turned off', async () => {
        history.replaceState(null, '', '/asset/HPG');
        data.set(
            WORKSPACE_KEY,
            JSON.stringify({
                ...DEFAULT_WORKSPACE,
                sync: { ...DEFAULT_WORKSPACE.sync, symbol: true },
            }),
        );
        render(() => <Terminal symbol="HPG" locale="vi" />);
        paste(encodeView(two, null).link);
        await vi.dynamicImportSettled();
        expect(stored().sync.symbol).toBe(false);
        undo();
        expect(stored().sync.symbol).toBe(true);
    });
});
