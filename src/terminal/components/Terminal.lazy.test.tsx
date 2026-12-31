// @vitest-environment happy-dom
/**
 * Bảng nạp chậm của `Terminal` với chunk thật (đếm lần nạp module, chunk hỏng rồi thử lại).
 *
 * Tách khỏi `Terminal.test` vì các ca này đọc trạng thái cấp module: sổ module của Vitest và
 * `lazy()` của `ChartCell` nhớ chunk đã tải. Mỗi file test có sổ module riêng; trong file này mỗi ca
 * chạm một chunk khác nhau (bảng thuộc tính, trình duyệt chỉ báo, menu chuột phải, ô sửa chữ, ô lưới), nên
 * chạy theo thứ tự nào cũng được (`--sequence.shuffle`).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library';
import type { ContextMenuEvent, Drawing } from '@merix/chart';
import { SYNC_EVENT } from '../../account/announce';
import { takeEarlyEvents } from '../../account/boot';
import type { SyncEvent } from '../../account/sync';
import type { CellStatus } from '../chartCell';
import type { FakeDrawings } from '../drawings/fakeDrawings';
import { DEFAULT_WORKSPACE, WORKSPACE_KEY } from '../workspace/storage';
import { fakeMarket } from './symbol/fixture';
import { Terminal } from './Terminal';

interface FakeCell {
    symbol: string;
    status(s: CellStatus): void;
    drawings: FakeDrawings;
    host: HTMLElement;
    /** Người nghe menu ngữ cảnh của engine (bấm phải, nhấn giữ). */
    menu: ((e: ContextMenuEvent) => void) | null;
}
const cells: FakeCell[] = [];

/** Một cổng chặn lần nạp chunk tới khi ca test mở. */
function gate() {
    let open!: () => void;
    const shut = new Promise<void>((resolve) => (open = resolve));
    return { shut, open };
}

// Menu chuột phải và ô sửa chữ: chunk hỏng (mặc định, để ca khác không để module trong cache) hay bị
// chặn ở cổng. Ô nạp trước cả hai khi gắn; lần nạp trước hỏng thì không báo gì.
const menuLoads = vi.hoisted(() => ({
    count: 0,
    fail: true,
    wait: null as Promise<void> | null,
}));
vi.mock('./drawing/ContextMenu', async (importOriginal) => {
    menuLoads.count++;
    if (menuLoads.wait) await menuLoads.wait;
    if (menuLoads.fail) throw new Error('chunk failed');
    return importOriginal();
});
// Menu trục giá: cùng cách.
const priceLoads = vi.hoisted(() => ({
    count: 0,
    fail: true,
    wait: null as Promise<void> | null,
}));
vi.mock('./settings/PriceScaleMenu', async (importOriginal) => {
    priceLoads.count++;
    if (priceLoads.wait) await priceLoads.wait;
    if (priceLoads.fail) throw new Error('chunk failed');
    return importOriginal();
});
const noteLoads = vi.hoisted(() => ({
    count: 0,
    fail: true,
    wait: null as Promise<void> | null,
}));
vi.mock('./drawing/NoteEditor', async (importOriginal) => {
    noteLoads.count++;
    if (noteLoads.wait) await noteLoads.wait;
    if (noteLoads.fail) throw new Error('chunk failed');
    return importOriginal();
});

// Các ô lưới của menu "Lưới biểu đồ": hỏng ở mọi ca, để module không vào cache của ca khác.
const pickerLoads = vi.hoisted(() => ({ count: 0 }));
vi.mock('./LayoutPicker', () => {
    pickerLoads.count++;
    throw new Error('chunk failed');
});

// Đếm số lần module bảng thuộc tính được nạp: nó phải nằm ngoài lần tải đầu của trang. `fail` giả
// chunk không tải được; module hỏng không vào cache, nên lần mở sau nạp lại thật.
const panelLoads = vi.hoisted(() => ({ count: 0, fail: false }));
vi.mock('./drawing/DrawingProperties', async (importOriginal) => {
    panelLoads.count++;
    if (panelLoads.fail) throw new Error('chunk failed');
    return importOriginal();
});

// Câu báo của đồng bộ tài khoản: hỏng, rồi treo tới khi ca test mở cổng.
const syncLoads = vi.hoisted(() => ({
    fail: true,
    wait: null as Promise<void> | null,
    showSyncEvent: vi.fn(),
}));
vi.mock('../state/accountSync', async () => {
    if (syncLoads.fail) throw new Error('chunk failed');
    if (syncLoads.wait) await syncLoads.wait;
    return { showSyncEvent: syncLoads.showSyncEvent };
});

// Phần đọc liên kết chia sẻ: chặn ở cổng, rồi hỏng.
const shareLoads = vi.hoisted(() => ({ fail: false, wait: null as Promise<void> | null }));
vi.mock('../workspace/share', async (importOriginal) => {
    if (shareLoads.wait) await shareLoads.wait;
    if (shareLoads.fail) throw new Error('chunk failed');
    return importOriginal();
});

// Trình duyệt chỉ báo cũng phải nằm ngoài lần tải đầu.
const browserLoads = vi.hoisted(() => ({ count: 0 }));
vi.mock('./indicators/IndicatorBrowser', async (importOriginal) => {
    browserLoads.count++;
    return importOriginal();
});

// Bảng lệnh: chunk bị chặn ở cổng.
const paletteLoads = vi.hoisted(() => ({ count: 0, wait: null as Promise<void> | null }));
vi.mock('./CommandPalette', async (importOriginal) => {
    paletteLoads.count++;
    if (paletteLoads.wait) await paletteLoads.wait;
    return importOriginal();
});

// Hộp "Tới ngày": cũng vậy, và hỏng được.
const goToLoads = vi.hoisted(() => ({
    count: 0,
    fail: false,
    wait: null as Promise<void> | null,
}));
vi.mock('./GoToDate', async (importOriginal) => {
    goToLoads.count++;
    if (goToLoads.wait) await goToLoads.wait;
    if (goToLoads.fail) throw new Error('chunk failed');
    return importOriginal();
});
const goneTo = vi.hoisted(() => vi.fn());

vi.mock('../chartCell', async () => {
    const { fakeDrawings } = await import('../drawings/fakeDrawings');
    return {
        shapeKey: () => '',
        mountChartCell: (el: HTMLElement, opts: { state: { symbol: string } }) => {
            const listeners = new Set<(s: CellStatus) => void>();
            const drawings = fakeDrawings();
            const cell: FakeCell = {
                symbol: opts.state.symbol,
                status: (s) => listeners.forEach((cb) => cb(s)),
                drawings,
                host: el,
                menu: null,
            };
            cells.push(cell);
            const off = () => () => {};
            return {
                chart: {
                    paneRect: () => ({ x: 0, y: 0, width: 700, height: 400 }),
                    panes: () => [{ id: 'main', heightRatio: 1 }],
                    subscribeLayoutChange: () => () => {},
                    drawings: () => drawings,
                    setCrosshairStyle() {},
                    subscribeMeasure: () => () => {},
                    priceScale: () => ({ isAutoScaled: () => true }),
                    subscribeContextMenu: (fn: (e: ContextMenuEvent) => void) => {
                        cell.menu = fn;
                        return () => (cell.menu = null);
                    },
                    // Cho lớp chọn nến phát lại.
                    barCount: () => 50,
                    barAt: (i: number) => ({ time: Date.UTC(2026, 0, 1 + i) }),
                    timeScale: () => ({
                        visibleLogicalRange: () => ({ from: 10, to: 30 }),
                        indexToX: (i: number) => i * 10,
                    }),
                },
                setState: async () => {},
                destroy() {},
                readout: () => ({
                    bar: null,
                    real: null,
                    prevClose: null,
                    indicators: [],
                    compare: [],
                }),
                layer: { onHeights: off, onAsync: off },
                onCompareStatus: off,
                onCrosshair: off,
                onCrosshairPin: off,
                onVisibleRange: off,
                onView: off,
                applySettings() {},
                settingDefaults: () => ({}),
                goTo: async (time: number) => {
                    goneTo(time);
                    return { reached: true, earliest: 0 };
                },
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
                    cb({ kind: 'loading' });
                    return () => listeners.delete(cb);
                },
            };
        },
    };
});

// Biên dịch sẵn, như ở `Sidebar.test`: `importActual` không qua mock nên không tính lần nạp.
beforeAll(async () => {
    await Promise.all([
        vi.importActual('./drawing/DrawingProperties'),
        vi.importActual('./drawing/ContextMenu'),
        vi.importActual('./drawing/NoteEditor'),
        vi.importActual('./settings/PriceScaleMenu'),
        vi.importActual('./indicators/IndicatorBrowser'),
        vi.importActual('./CommandPalette'),
        vi.importActual('./GoToDate'),
    ]);
}, 30_000);

let data: Map<string, string>;

beforeEach(() => {
    cells.length = 0;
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
    // Thanh trên hỏi tên mã: trả rỗng, khỏi gọi mạng thật.
    vi.stubGlobal('fetch', vi.fn(fakeMarket));
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    panelLoads.fail = false;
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

/** Nến của ô đầu về `ready`, rồi chờ tài liệu hình vẽ gắn xong (store mở tương tác của engine). */
async function readyCell() {
    const cell = cells[0]!;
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

describe('Terminal lazy panels', () => {
    // Một ca cho cả chuỗi: ca tách đôi sẽ phụ thuộc thứ tự (ca nạp được để module trong cache).
    it('the properties panel loads only when opened, and a failed chunk retries', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell();
        const d = cells[0]!.drawings;
        d.edit(line('d-1'));
        await Promise.resolve();
        expect(panelLoads.count).toBe(0);

        // Chunk hỏng: bảng đóng và báo lỗi.
        panelLoads.fail = true;
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        // Nhấn đúp lên một hình không phải chữ mở bảng thuộc tính của nó.
        d.drawingAt = () => 'd-1';
        fireEvent.dblClick(cells[0]!.host);
        const notices = document.querySelector<HTMLElement>('.terminal-notices')!;
        await vi.waitFor(() =>
            expect(notices.textContent).toContain('Không tải được bảng này, thử lại sau'),
        );
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(panelLoads.count).toBe(1);
        expect(logged).toHaveBeenCalled();

        // `propertiesId` đã về null: mở lại thì thử tải lại chunk (vẫn hỏng).
        fireEvent.dblClick(cells[0]!.host);
        await vi.waitFor(() => expect(panelLoads.count).toBe(2));
        await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

        // Mạng trở lại: lần mở sau tải được bảng.
        panelLoads.fail = false;
        fireEvent.dblClick(cells[0]!.host);
        // Lần đầu nạp module thật (biên dịch, chạy): máy bận có thể quá hạn 1 giây mặc định.
        const dialog = await screen.findByRole('dialog', {}, { timeout: 5000 });
        expect(dialog.closest('[data-slot="0"]')).not.toBeNull();
        fireEvent.click(within(dialog).getByRole('button', { name: 'Đỏ' }));
        expect(d.get('d-1')!.style.color).toBe('#EF4444');

        fireEvent.keyDown(dialog, { key: 'Escape' });
        expect(screen.queryByRole('dialog')).toBeNull();
        // Không có chỗ mở nào có tiêu điểm: tiêu điểm về biểu đồ của ô.
        await Promise.resolve();
        expect(document.activeElement).toBe(cells[0]!.host);
        expect(panelLoads.count).toBe(3);
    });

    it('the browser module is not imported until opened', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell();
        expect(browserLoads.count).toBe(0);
        const opener = document.querySelector<HTMLButtonElement>(
            '.tb-button.with-text[aria-haspopup="dialog"]',
        )!;
        opener.focus();
        fireEvent.click(opener);
        // Lần đầu nạp module thật: máy bận có thể quá hạn 1 giây mặc định.
        const dialog = await screen.findByRole('dialog', { name: 'Chỉ báo' }, { timeout: 5000 });
        expect(browserLoads.count).toBe(1);

        // Chọn thì thêm vào ô đang chọn, hộp vẫn mở.
        const rsi = [...dialog.querySelectorAll<HTMLElement>('[role=option]')].find(
            (row) => row.querySelector('.search-label')?.textContent === 'RSI',
        )!;
        fireEvent.click(rsi);
        const saved = JSON.parse(data.get(WORKSPACE_KEY)!);
        expect(
            saved.slots[saved.activeSlot].indicators.map((i: { defId: string }) => i.defId),
        ).toContain('rsi');
        expect(screen.getByRole('dialog', { name: 'Chỉ báo' })).toBe(dialog);

        fireEvent.keyDown(within(dialog).getByRole('combobox'), { key: 'Escape' });
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(document.activeElement).toBe(opener);
    });

    it('a failed grid picker chunk closes the menu with a notice; the next open retries', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        render(() => <Terminal symbol="FPT" locale="vi" />);
        const notices = document.querySelector<HTMLElement>('.terminal-notices')!;
        const failed = () =>
            notices.textContent!.split('Không tải được bảng này, thử lại sau').length - 1;
        // Lần nạp trước lúc nút dựng hỏng thì im lặng.
        await vi.waitFor(() => expect(pickerLoads.count).toBeGreaterThan(0));
        expect(failed()).toBe(0);

        const opener = screen.getByRole('button', { name: 'Lưới biểu đồ' });
        const before = pickerLoads.count;
        fireEvent.click(opener);
        await vi.waitFor(() => expect(failed()).toBe(1));
        expect(pickerLoads.count).toBe(before + 1);
        expect(screen.queryByRole('menu')).toBeNull();
        expect(logged).toHaveBeenCalled();

        // Lần mở sau tải lại (thông báo trùng gộp vào thông báo cũ).
        fireEvent.click(opener);
        await vi.waitFor(() => expect(pickerLoads.count).toBe(before + 2));
        await vi.waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
        expect(failed()).toBe(1);
    });

    it('a right-click while the menu chunk loads opens the menu when it arrives; a failed chunk retries; later input cancels a pending one', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell();
        const cell = cells[0]!;
        const notices = document.querySelector<HTMLElement>('.terminal-notices')!;
        const failed = () =>
            notices.textContent!.split('Không tải được bảng này, thử lại sau').length - 1;
        // Lần nạp trước lúc gắn hỏng thì im lặng.
        await vi.waitFor(() => expect(menuLoads.count).toBeGreaterThan(0));
        expect(failed()).toBe(0);

        // Chunk hỏng: một thông báo, không có menu.
        const before = menuLoads.count;
        cell.menu!({ x: 40, y: 60, drawingId: null, region: 'plot' });
        await vi.waitFor(() => expect(failed()).toBe(1));
        expect(menuLoads.count).toBe(before + 1);
        expect(screen.queryByRole('menu')).toBeNull();
        expect(logged).toHaveBeenCalled();

        // Chunk còn đang tới mà người dùng chỉ lăn, hay chỉ bấm tiếp trong ô: yêu cầu bị huỷ, nên
        // chunk tới (ở đây vẫn hỏng) không còn khung nào chờ để báo lỗi. Mỗi lần một lượt nạp mới.
        const cancelledBy = async (input: () => void, loads: number) => {
            const errors = logged.mock.calls.length;
            const late = gate();
            menuLoads.wait = late.shut;
            cell.menu!({ x: 40, y: 60, drawingId: null, region: 'plot' });
            await vi.waitFor(() => expect(menuLoads.count).toBe(loads));
            input();
            late.open();
            await new Promise((r) => setTimeout(r, 20));
            expect(logged.mock.calls.length).toBe(errors);
            expect(screen.queryByRole('menu')).toBeNull();
        };
        await cancelledBy(() => fireEvent.wheel(cell.host), before + 2);
        await cancelledBy(() => fireEvent.pointerDown(cell.host), before + 3);

        // Lần bấm sau tải lại; chunk còn đang tới thì lần bấm được giữ, menu mở khi chunk tới.
        menuLoads.fail = false;
        const arrive = gate();
        menuLoads.wait = arrive.shut;
        const loads = menuLoads.count;
        cell.menu!({ x: 40, y: 60, drawingId: null, region: 'plot' });
        await vi.waitFor(() => expect(menuLoads.count).toBe(loads + 1));
        expect(screen.queryByRole('menu')).toBeNull();
        arrive.open();
        const menu = await screen.findByRole('menu', {}, { timeout: 5000 });
        // Bấm trong menu đã dựng không huỷ nó.
        fireEvent.pointerDown(menu);
        expect(screen.getByRole('menu')).toBe(menu);
        expect(document.activeElement).toBe(within(menu).getAllByRole('menuitem')[0]);
        expect(failed()).toBe(1);

        menuLoads.wait = null;
    });

    it('the first right-click on the price axis is kept while the scale menu chunk loads', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell();
        const cell = cells[0]!;
        priceLoads.fail = false;
        const arrive = gate();
        priceLoads.wait = arrive.shut;
        const loads = priceLoads.count;
        cell.menu!({ x: 40, y: 60, drawingId: null, region: 'priceAxis' });
        await vi.waitFor(() => expect(priceLoads.count).toBe(loads + 1));
        expect(screen.queryByRole('menu')).toBeNull();
        arrive.open();
        const menu = await screen.findByRole('menu', {}, { timeout: 5000 });
        expect(menu.classList).toContain('price-scale-menu');
        expect(document.activeElement).toBe(within(menu).getAllByRole('menuitemradio')[0]);
    });

    it('keys typed while the palette chunk loads end up in its input, not in page shortcuts', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell();
        const host = cells[0]!.host;
        const arrive = gate();
        paletteLoads.wait = arrive.shut;
        const reached = vi.fn();
        document.addEventListener('keydown', reached);
        const ctrlK = () => fireEvent.keyDown(host, { key: 'k', code: 'KeyK', ctrlKey: true });
        const press = (...keys: string[]) =>
            keys.forEach((key) => fireEvent.keyDown(host, { key }));
        host.focus();

        // Esc trước khi chunk tới: huỷ lần mở, chữ đã gõ bỏ.
        ctrlK();
        press('x', 'Escape');
        ctrlK();
        await vi.waitFor(() => expect(paletteLoads.count).toBe(1));
        reached.mockClear();
        // "3" không mở ô nhập khung, "f" không mở ô tìm mã.
        press('3', 'Backspace', 'f', 'Backspace', ...'replau', 'Backspace', 'y');
        expect(reached).not.toHaveBeenCalled();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.queryByRole('combobox', { name: 'Bảng lệnh' })).toBeNull();

        arrive.open();
        const input = await screen.findByRole<HTMLInputElement>(
            'combobox',
            { name: 'Bảng lệnh' },
            { timeout: 5000 },
        );
        expect(input.value).toBe('replay');
        expect(document.activeElement).toBe(input);
        expect((await screen.findAllByRole('option', { name: /Phát lại/ })).length).toBeGreaterThan(
            0,
        );
        // Ô nhập đã có: phím đi như thường; lần mở sau trống.
        expect(fireEvent.keyDown(input, { key: 'a' })).toBe(true);
        fireEvent.keyDown(input, { key: 'Escape' });
        ctrlK();
        const again = await screen.findByRole<HTMLInputElement>('combobox', { name: 'Bảng lệnh' });
        expect(again.value).toBe('');
        fireEvent.keyDown(again, { key: 'Escape' });

        // Enter gõ trước khi ô nhập có mặt chạy dòng đầu, như ở bảng đã nạp. Mở lại sau khi đóng
        // thì `lazy()` dựng trễ một microtask: các phím dưới đây vẫn tới trước ô nhập.
        ctrlK();
        press(...'replay', 'Enter', 'z');
        expect(screen.queryByRole('combobox', { name: 'Bảng lệnh' })).toBeNull();
        await screen.findByRole(
            'slider',
            { name: 'Chọn nến để bắt đầu phát lại' },
            { timeout: 2000 },
        );
        expect(screen.queryByRole('dialog', { name: 'Bảng lệnh' })).toBeNull();
        document.removeEventListener('keydown', reached);
        paletteLoads.wait = null;
    });

    it('keys typed while the go to date chunk loads end up in its field; Enter submits', async () => {
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell();
        const host = cells[0]!.host;
        const arrive = gate();
        goToLoads.wait = arrive.shut;
        const reached = vi.fn();
        document.addEventListener('keydown', reached);
        const altG = () => fireEvent.keyDown(host, { key: 'g', code: 'KeyG', altKey: true });
        const press = (...keys: string[]) =>
            keys.forEach((key) => fireEvent.keyDown(host, { key }));
        const field = () =>
            screen.findByRole<HTMLInputElement>(
                'textbox',
                { name: 'Ngày (dd/mm/yyyy)' },
                { timeout: 5000 },
            );
        host.focus();

        // Chunk hỏng: hộp đóng, lớp giữ được gỡ, phím lại đi như thường.
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        goToLoads.fail = true;
        altG();
        reached.mockClear();
        press('Delete');
        expect(reached).not.toHaveBeenCalled();
        arrive.open();
        await vi.waitFor(() => expect(logged).toHaveBeenCalled());
        await vi.waitFor(() => {
            press('Delete');
            expect(reached).toHaveBeenCalled();
        });
        goToLoads.fail = false;
        const again = gate();
        goToLoads.wait = again.shut;

        // Esc trước khi chunk tới: huỷ lần mở.
        altG();
        press('9', 'Escape');
        altG();
        await vi.waitFor(() => expect(goToLoads.count).toBe(2));
        reached.mockClear();
        press(...'02/01/2016', 'Backspace', '5');
        expect(reached).not.toHaveBeenCalled();
        expect(screen.queryByRole('dialog')).toBeNull();

        again.open();
        const input = await field();
        expect(input.value).toBe('02/01/2015');
        expect(document.activeElement).toBe(input);
        expect(goneTo).not.toHaveBeenCalled();
        fireEvent.keyDown(input, { key: 'Escape' });

        // Enter gõ trước khi ô có mặt thì gửi ngay khi ô tới.
        altG();
        press(...'02/01/2015', 'Enter');
        await vi.waitFor(() => expect(goneTo).toHaveBeenCalledWith(Date.UTC(2015, 0, 1, 17)));
        await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        document.removeEventListener('keydown', reached);
        goToLoads.wait = null;
    });

    it('a failed note editor chunk notices once and the next double-click retries; keys wait while it loads; an empty text is taken back on Esc or failure', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await readyCell();
        const cell = cells[0]!;
        const d = cell.drawings;
        d.edit({ ...line('n-1'), kind: 'note', text: 'cũ' } as Drawing);
        d.drawingAt = () => 'n-1';
        d.points = () => [{ x: 10, y: 10 }];
        const notices = document.querySelector<HTMLElement>('.terminal-notices')!;
        const failed = () =>
            notices.textContent!.split('Không tải được bảng này, thử lại sau').length - 1;
        await vi.waitFor(() => expect(noteLoads.count).toBeGreaterThan(0));
        expect(failed()).toBe(0);

        // Chunk hỏng: một thông báo, không có ô sửa.
        const before = noteLoads.count;
        fireEvent.dblClick(cell.host);
        await vi.waitFor(() => expect(failed()).toBe(1));
        expect(noteLoads.count).toBe(before + 1);
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(logged).toHaveBeenCalled();

        // Hình chữ chưa có chữ mà chunk hỏng: gỡ nó, như ô sửa bỏ một lần đặt không gõ gì.
        d.edit({ ...line('t-1'), kind: 'text', text: '' } as Drawing);
        d.drawingAt = () => 't-1';
        fireEvent.dblClick(cell.host);
        await vi.waitFor(() => expect(noteLoads.count).toBe(before + 2));
        await vi.waitFor(() => expect(d.get('t-1')).toBeUndefined());
        expect(d.get('n-1')).toBeDefined();

        // Nhấn đúp lần sau tải lại. Trong lúc chunk đang tới, phím gõ không tới biểu đồ (Delete
        // không xoá hình, `?` không mở hộp phím tắt).
        noteLoads.fail = false;
        const arrive = gate();
        noteLoads.wait = arrive.shut;
        d.edit({ ...line('t-2'), kind: 'text', text: '' } as Drawing);
        d.drawingAt = () => 't-2';
        fireEvent.dblClick(cell.host);
        await vi.waitFor(() => expect(noteLoads.count).toBe(before + 3));
        const reached = vi.fn();
        cell.host.addEventListener('keydown', reached);
        cell.host.focus();
        fireEvent.keyDown(cell.host, { key: 'Delete' });
        fireEvent.keyDown(cell.host, { key: '?', code: 'Slash', shiftKey: true });
        expect(reached).not.toHaveBeenCalled();
        await Promise.resolve();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(d.get('t-2')).toBeDefined();

        // Esc huỷ lần sửa đang chờ và gỡ hình chữ trống; hình ghi chú có chữ thì chờ ô sửa tới.
        fireEvent.keyDown(cell.host, { key: 'Escape' });
        expect(d.get('t-2')).toBeUndefined();
        d.drawingAt = () => 'n-1';
        fireEvent.dblClick(cell.host);
        arrive.open();
        const box = await screen.findByRole('textbox', {}, { timeout: 5000 });
        expect(document.activeElement).toBe(box);
        expect(failed()).toBe(1);
        // Ô sửa đã tới: phím trong ô đi như thường.
        fireEvent.keyDown(box, { key: 'Escape' });
        expect(screen.queryByRole('textbox')).toBeNull();
        noteLoads.wait = null;
    });

    it('a shared link that does not load stays in the address; one that comes late is undone to the chart of that moment', async () => {
        const { encodeView } =
            await vi.importActual<typeof import('../workspace/share')>('../workspace/share');
        const { link } = encodeView({ ...DEFAULT_WORKSPACE, layout: 'two' }, null);
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const stored = () => JSON.parse(localStorage.getItem(WORKSPACE_KEY)!);
        const paste = () => {
            history.replaceState(null, '', `/asset/HPG${link}`);
            window.dispatchEvent(new HashChangeEvent('hashchange'));
        };
        history.replaceState(null, '', `/asset/HPG${link}`);
        shareLoads.fail = true;
        render(() => <Terminal symbol="HPG" locale="vi" />);
        expect(await screen.findByText(/Chưa mở được liên kết này/)).toBeTruthy();
        expect(location.hash).toBe(link);

        const { shut, open } = gate();
        Object.assign(shareLoads, { fail: false, wait: shut });
        paste();
        // Trong lúc chờ, biểu đồ đang có vẫn dùng được.
        fireEvent.click(screen.getByRole('button', { name: /^Khung nến/ }));
        fireEvent.click(screen.getByRole('menuitemradio', { name: 'Nến tuần' }));
        paste();
        open();
        await vi.waitFor(() => expect(stored().layout).toBe('two'));
        expect(location.hash).toBe('');
        fireEvent.click(screen.getAllByRole('button', { name: 'Hoàn tác' }).at(-1)!);
        expect(stored().layout).toBe('single');
        expect(stored().slots[0]).toMatchObject({ symbol: 'HPG', timeframe: '1W' });
        history.replaceState(null, '', '/');
    });

    it('sync messages that cannot load still say so, once, and come back after the reload', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        const replace = vi.spyOn(location, 'replace').mockImplementation(() => {});
        // Như trang biểu đồ: thiếu gốc của terminal thì `accountChanged` làm `account/boot` nạp `./prompts`.
        document.body.id = 'terminal-root';
        render(() => <Terminal symbol="FPT" locale="vi" />);
        const notices = document.querySelector<HTMLElement>('.terminal-notices')!;
        const labels = () =>
            within(notices)
                .queryAllByRole('button')
                .map((b) => b.textContent);
        const say = async (detail: SyncEvent) => {
            const before = logged.mock.calls.length;
            window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail }));
            await vi.waitFor(() => expect(logged.mock.calls.length).toBe(before + 1));
        };
        await say({ type: 'synced' });
        await say({ type: 'offline' });
        expect(notices.textContent).toBe('');

        const conflict: SyncEvent = { type: 'conflict', keys: [WORKSPACE_KEY] };
        await say(conflict);
        expect(notices.querySelector('p span')!.textContent).toBe(
            'Không tải được thông báo về tài khoản. Thay đổi ở trang này có thể không được lưu. Hãy tải lại trang.',
        );
        expect(labels()).toEqual(['Tải lại', 'Đóng']);
        // Đổi tài khoản thì trang này không ghi được nữa: chỉ còn tải lại.
        await say({ type: 'accountChanged' });
        await say({ type: 'late', keys: [WORKSPACE_KEY] });
        expect(labels()).toEqual(['Tải lại']);
        fireEvent.click(within(notices).getByRole('button'));
        expect(replace).toHaveBeenCalledOnce();
        expect(takeEarlyEvents()).toEqual([conflict]);

        // Chunk treo: như hỏng, sau 5 giây. Một việc thôi: Vitest không giữ lần `import()` thứ hai ở cổng.
        const arrive = gate();
        Object.assign(syncLoads, { fail: false, wait: arrive.shut });
        vi.useFakeTimers();
        const fire = (detail: SyncEvent) =>
            window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail }));
        fire(conflict);
        await vi.advanceTimersByTimeAsync(4900);
        expect(notices.textContent).toBe('');
        await vi.advanceTimersByTimeAsync(100);
        expect(notices.textContent).toContain('Không tải được thông báo về tài khoản.');
        vi.useRealTimers();
        // Tới muộn: việc đã vào câu chung không hiện lần nữa, việc sau thì có câu của nó.
        arrive.open();
        await import('../state/accountSync');
        fire({ type: 'signedOut' });
        await vi.waitFor(() => expect(syncLoads.showSyncEvent).toHaveBeenCalled());
        expect(syncLoads.showSyncEvent.mock.calls.map(([event]) => event)).toEqual([
            { type: 'signedOut' },
        ]);
        expect(notices.querySelectorAll('p')).toHaveLength(1);
        expect(takeEarlyEvents()).toEqual([conflict]);
    });
});
