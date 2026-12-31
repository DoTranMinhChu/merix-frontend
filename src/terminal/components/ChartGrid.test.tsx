// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library';
import { createRoot } from 'solid-js';
import { createSettingsChannel } from '../state/indicators';
import { createWorkspaceStore } from '../state/workspace';
import { ChartLink } from '../workspace/link';
import { DEFAULT_WORKSPACE, type SyncAxis } from '../workspace/storage';
import { ChartGrid } from './ChartGrid';

// Hộp cài đặt chỉ báo phải nằm ngoài lần tải đầu: đếm số lần module được nạp.
const settingsLoads = vi.hoisted(() => ({ count: 0 }));
vi.mock('./indicators/IndicatorSettings', async (importOriginal) => {
    settingsLoads.count++;
    return importOriginal();
});

// Biên dịch sẵn, như ở `Sidebar.test`: `importActual` không qua mock nên không tính lần nạp.
beforeAll(() => vi.importActual('./indicators/IndicatorSettings'), 30_000);

type Range = { from: number; to: number };
interface FakeCell {
    setState: ReturnType<typeof vi.fn>;
    showLinkedCrosshair: ReturnType<typeof vi.fn>;
    setVisibleTimeRange: ReturnType<typeof vi.fn>;
    readout: ReturnType<typeof vi.fn>;
    /** Nến của ô; test nối thêm nến cũ vào đầu như lần tải lùi. */
    bars: { time: number }[];
    /** Giả engine báo trạng thái (mỗi lần dữ liệu đổi cũng báo lại `ready`). */
    status(): void;
    /** Giả người dùng rê chuột hay kéo trên ô này. */
    crosshair(time: number | null, index: number | null): void;
    range(r: Range): void;
    /** Giả lớp chỉ báo báo tỉ lệ chiều cao sau một lần kéo thanh chia. */
    heights(h: Record<string, number>): void;
    /** Giả engine báo nến đã về (trạng thái `ready`). */
    ready(): void;
    /** Giả engine báo khung rời hay về nến mới nhất. */
    view(v: { atRealtime: boolean; autoScaled: boolean }): void;
    goTo: ReturnType<typeof vi.fn>;
    toLatest: ReturnType<typeof vi.fn>;
}
const cells: FakeCell[] = [];

vi.mock('../chartCell', () => ({
    shapeKey: () => '',
    mountChartCell: () => {
        const crosshair = new Set<(t: number | null, i: number | null) => void>();
        const ranges = new Set<(r: Range) => void>();
        const statuses = new Set<(s: object) => void>();
        const heights = new Set<(h: Record<string, number>) => void>();
        const views = new Set<(v: { atRealtime: boolean; autoScaled: boolean }) => void>();
        const cell: FakeCell = {
            ready: () =>
                statuses.forEach((cb) =>
                    cb({
                        kind: 'ready',
                        first: '2026-01-02',
                        last: '2026-12-18',
                        unit: 'VND',
                        symbol: 'FPT',
                        priceBasis: null,
                    }),
                ),
            view: (v) => views.forEach((cb) => cb(v)),
            goTo: vi.fn(async () => ({ reached: true, earliest: 0 })),
            toLatest: vi.fn(),
            readout: vi.fn(() => ({
                bar: null,
                real: null,
                prevClose: null,
                indicators: [],
                compare: [],
            })),
            bars: [],
            status: () => statuses.forEach((cb) => cb({ kind: 'loading' })),
            setState: vi.fn(async () => {}),
            showLinkedCrosshair: vi.fn(),
            // Engine thật phát `onChange` ngay khi đặt khung: ô nhận phát lại trong lúc áp dụng.
            setVisibleTimeRange: vi.fn((r: Range) => ranges.forEach((cb) => cb(r))),
            crosshair: (t, i) => crosshair.forEach((cb) => cb(t, i)),
            range: (r) => ranges.forEach((cb) => cb(r)),
            heights: (h) => heights.forEach((cb) => cb(h)),
        };
        cells.push(cell);
        const on =
            <T,>(set: Set<T>) =>
            (cb: T) => {
                set.add(cb);
                return () => set.delete(cb);
            };
        return {
            chart: {
                paneRect: () => ({ x: 0, y: 0, width: 700, height: 400 }),
                panes: () => [{ id: 'main', heightRatio: 1 }],
                subscribeLayoutChange: () => () => {},
            },
            setState: cell.setState,
            showLinkedCrosshair: cell.showLinkedCrosshair,
            setVisibleTimeRange: cell.setVisibleTimeRange,
            readout: cell.readout,
            barIndexAt: (time: number) => cell.bars.findLastIndex((b) => b.time <= time),
            layer: { onHeights: on(heights), onAsync: () => () => {} },
            onStatus: on(statuses),
            onCompareStatus: () => () => {},
            onCrosshair: on(crosshair),
            onCrosshairPin: () => () => {},
            onVisibleRange: on(ranges),
            onView: on(views),
            applySettings() {},
            settingDefaults: () => ({}),
            goTo: cell.goTo,
            toLatest: cell.toLatest,
            resetView() {},
            startReplay() {},
            replayTo() {},
            stopReplay() {},
            isReplaying: () => false,
            replayTotal: () => 0,
            replayTimeAt: () => null,
            replayIndexAt: () => -1,
            indexAtX: () => -1,
            destroy: vi.fn(),
        };
    },
}));

beforeEach(() => {
    cells.length = 0;
});
afterEach(cleanup);

function grid(
    sync: Partial<Record<SyncAxis, boolean>> = {},
    storage: Storage | null = null,
    phone = false,
) {
    const store = createRoot(() =>
        createWorkspaceStore({
            initial: {
                ...DEFAULT_WORKSPACE,
                layout: 'quad',
                sync: { ...DEFAULT_WORKSPACE.sync, ...sync },
            },
            storage,
            locale: 'vi',
        }),
    );
    // Hộp cài đặt đang mở của trang, như `Terminal` giữ.
    const channel = createSettingsChannel();
    render(() => (
        <ChartGrid
            page={{
                ws: store.ws,
                actions: store.actions,
                link: new ChartLink(),
                mode: () => (phone ? 'phone' : 'desktop'),
                locale: 'vi',
                settings: channel,
                phone: phone
                    ? {
                          paletteOpen: () => false,
                          openPalette() {},
                          erasing: () => false,
                          stopErasing() {},
                      }
                    : undefined,
            }}
        />
    ));
    return { ...store, settings: channel.target };
}

/** Chú giải của ô `slot` (engine giả thứ `cell`) có dòng cho mọi chỉ báo, rồi bấm bánh răng SMA. */
async function openSettings(store: ReturnType<typeof grid>, slot: number, cell = slot) {
    cells[cell]!.readout.mockImplementation(() => ({
        bar: null,
        real: null,
        prevClose: null,
        compare: [],
        indicators: store.ws.slots[slot]!.indicators.map((each) => ({
            id: each.id,
            paneId: 'main',
            values: [{ color: '#fff', value: 1 }],
            hidden: each.hidden === true,
            error: false,
        })),
    }));
    cells[cell]!.status();
    const host = document.querySelector<HTMLElement>(`[data-slot="${slot}"]`)!;
    // Điện thoại mở chú giải ở dạng thu gọn.
    const expand = host.querySelector<HTMLElement>('.legend-toggle[aria-expanded="false"]');
    if (expand) fireEvent.click(expand);
    const gear = within(host).getByRole('button', { name: 'Cài đặt SMA 20' });
    gear.focus();
    fireEvent.click(gear);
    const dialog = await within(host).findByRole('dialog', {
        name: 'Trung bình trượt giản đơn SMA 20',
    });
    return { host, gear, dialog };
}

const T = Date.UTC(2026, 11, 17, 17);

describe('ChartGrid sync', () => {
    it('crosshair sync', () => {
        const store = grid({ crosshair: true });
        cells[0]!.crosshair(T, 10);
        expect(cells[1]!.showLinkedCrosshair).toHaveBeenCalledWith(T);
        expect(cells[0]!.showLinkedCrosshair).not.toHaveBeenCalledWith(T);

        store.actions.setSync('crosshair', false);
        cells[1]!.showLinkedCrosshair.mockClear();
        cells[0]!.crosshair(T + 1, 11);
        expect(cells[1]!.showLinkedCrosshair).not.toHaveBeenCalledWith(T + 1);
    });

    it('range sync without echo', () => {
        grid({ timeRange: true });
        const A = T - 30 * 86_400_000;
        cells[0]!.range({ from: A, to: T });
        expect(cells[1]!.setVisibleTimeRange).toHaveBeenCalledWith({ from: A, to: T });
        expect(cells[3]!.setVisibleTimeRange).toHaveBeenCalledWith({ from: A, to: T });
        expect(cells[0]!.setVisibleTimeRange).not.toHaveBeenCalled();
    });

    it('does not link ranges when the switch is off', () => {
        grid();
        cells[0]!.range({ from: T - 1, to: T });
        expect(cells[1]!.setVisibleTimeRange).not.toHaveBeenCalled();
    });

    it('symbol sync', () => {
        const store = grid({ symbol: true });
        store.actions.setSymbol(0, 'SSI');
        for (const cell of cells) expect(cell.setState).toHaveBeenCalledWith({ symbol: 'SSI' });
    });

    it('maximize', () => {
        grid();
        const slots = () => [...document.querySelectorAll<HTMLElement>('[data-slot]')];
        expect(slots()).toHaveLength(4);
        fireEvent.click(
            slots()[2]!.querySelector('button[aria-label="Phóng biểu đồ này toàn khung"]')!,
        );
        expect(slots().map((s) => s.dataset.slot)).toEqual(['2']);
        fireEvent.click(screen.getByRole('button', { name: 'Hiện lại mọi biểu đồ' }));
        expect(slots()).toHaveLength(4);
    });

    it('maximizes on a double click on the cell title', () => {
        grid();
        const title = document.querySelector('[data-slot="1"] .chart-overlay')!;
        fireEvent.dblClick(title);
        expect(document.querySelectorAll('[data-slot]')).toHaveLength(1);
    });

    it('linked crosshair keeps its bar when older bars are prepended', () => {
        grid({ crosshair: true });
        const DAY = 86_400_000;
        cells[1]!.bars = [{ time: T - DAY }, { time: T }];
        cells[0]!.crosshair(T, 5);
        expect(cells[1]!.readout).toHaveBeenLastCalledWith(1);
        // Tải lùi nối hai nến cũ vào đầu: chỉ số đổi, ngày dưới con trỏ thì không.
        cells[1]!.bars = [{ time: T - 3 * DAY }, { time: T - 2 * DAY }, ...cells[1]!.bars];
        cells[1]!.status();
        expect(cells[1]!.readout).toHaveBeenLastCalledWith(3);
    });

    it('a linked range clears the preset until the cell picks its own', () => {
        grid({ timeRange: true });
        const pressed = (slot: number) =>
            [
                ...document.querySelectorAll(
                    `[data-slot="${slot}"] .range-preset[aria-pressed="true"]`,
                ),
            ].map((b) => b.textContent);
        expect(pressed(1)).toEqual(['6T']);
        cells[0]!.range({ from: T - 1, to: T });
        expect(pressed(0)).toEqual(['6T']);
        expect(pressed(1)).toEqual([]);
        fireEvent.click(
            [...document.querySelectorAll('[data-slot="1"] .range-preset')].find(
                (b) => b.textContent === '1N',
            )!,
        );
        expect(pressed(1)).toEqual(['1N']);
    });

    it('go to date clears the preset, unless a range is clicked while it goes', async () => {
        grid();
        const pressed = () =>
            [
                ...document.querySelectorAll('[data-slot="1"] .range-preset[aria-pressed="true"]'),
            ].map((b) => b.textContent);
        const slot = document.querySelector<HTMLElement>('[data-slot="1"]')!;
        const go = async (date: string) => {
            fireEvent.click(within(slot).getByRole('button', { name: 'Tới ngày' }));
            const dialog = await within(slot).findByRole('dialog', { name: 'Tới ngày' });
            fireEvent.input(within(dialog).getByRole('textbox'), { target: { value: date } });
            fireEvent.submit(dialog);
        };
        await go('01/06/2026');
        await vi.waitFor(() => expect(within(slot).queryByRole('dialog')).toBeNull());
        expect(pressed()).toEqual([]);
        expect(cells[1]!.goTo).toHaveBeenCalledTimes(1);

        // Bấm mốc trong lúc đang đi: mốc thắng.
        let arrive!: (r: { reached: boolean; earliest: number }) => void;
        cells[1]!.goTo.mockImplementationOnce(() => new Promise((resolve) => (arrive = resolve)));
        await go('01/03/2026');
        await vi.waitFor(() => expect(cells[1]!.goTo).toHaveBeenCalledTimes(2));
        fireEvent.click(within(slot).getByText('1N'));
        arrive({ reached: true, earliest: 0 });
        await vi.waitFor(() => expect(within(slot).queryByRole('dialog')).toBeNull());
        expect(pressed()).toEqual(['1N']);
    });

    it('while comparing the scale switches are locked to percent, and the earlier scale comes back after', () => {
        const { ws, actions } = grid();
        const host = document.querySelector<HTMLElement>('[data-slot="0"]')!;
        const log = () =>
            within(host).getByRole<HTMLButtonElement>('button', { name: 'Thang logarit' });
        const percent = () =>
            within(host).getByRole<HTMLButtonElement>('button', { name: 'Thang phần trăm' });
        fireEvent.click(log());
        expect(ws.slots[0]!.scale.mode).toBe('logarithmic');
        actions.addComparison(0, 'VNM');
        expect(ws.slots[0]!.scale.mode).toBe('percentage');
        const locked = 'Đang so sánh nên thang giá giữ phần trăm';
        for (const button of [log(), percent()]) {
            expect(button.disabled).toBe(true);
            expect(button.title).toBe(locked);
            expect(button.getAttribute('aria-description')).toBe(locked);
        }
        actions.removeComparison(0, 'VNM');
        expect(ws.slots[0]!.scale.mode).toBe('logarithmic');
        expect(log().disabled).toBe(false);
        expect(log().title).toBe('Thang logarit');
    });

    it('the latest-bar button shows away from the newest bar and hands focus back to the chart', () => {
        const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(700);
        grid();
        const slot = document.querySelector<HTMLElement>('[data-slot="1"]')!;
        const button = () => within(slot).queryByRole('button', { name: 'Về nến mới nhất' });
        // Engine thật đặt `tabindex` cho khung của nó.
        slot.querySelector<HTMLElement>('.chart-host')!.tabIndex = 0;
        cells[1]!.ready();
        expect(button()).toBeNull();
        cells[1]!.view({ atRealtime: false, autoScaled: true });
        button()!.focus();
        fireEvent.click(button()!);
        expect(cells[1]!.toLatest).toHaveBeenCalledTimes(1);
        cells[1]!.view({ atRealtime: true, autoScaled: true });
        expect(button()).toBeNull();
        expect(document.activeElement).toBe(slot.querySelector('.chart-host'));
        width.mockRestore();
    });

    it('legend hide, show and pane moves write the instance', () => {
        const store = grid();
        const inst = () => store.ws.slots[0]!.indicators.find((each) => each.defId === 'sma')!;
        // Bản đọc theo đúng danh sách của ô, như lớp chỉ báo thật.
        cells[0]!.readout.mockImplementation(() => ({
            bar: null,
            real: null,
            prevClose: null,
            compare: [],
            indicators: store.ws.slots[0]!.indicators.map((each) => ({
                id: each.id,
                paneId: 'main',
                values: each.hidden ? [] : [{ color: '#fff', value: 1 }],
                hidden: each.hidden === true,
                error: false,
            })),
        }));
        cells[0]!.status();
        const cell = document.querySelector<HTMLElement>('[data-slot="0"]')!;
        const button = (name: string) => within(cell).getByRole('button', { name });

        fireEvent.click(button('Ẩn SMA 20'));
        expect(inst().hidden).toBe(true);
        fireEvent.click(button('Hiện SMA 20'));
        // Hiện lại là xoá trường, không ghi `hidden: false`.
        expect('hidden' in inst()).toBe(false);

        fireEvent.click(button('Tùy chọn SMA 20'));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Đưa ra khung riêng' }));
        expect(inst().pane).toBe('own');
        fireEvent.click(button('Tùy chọn SMA 20'));
        // Về đúng khung của công thức (SMA vẽ ở khung giá) thì xoá trường.
        fireEvent.click(screen.getByRole('menuitem', { name: 'Đưa vào khung giá' }));
        expect('pane' in inst()).toBe(false);
    });

    it('settings load on first open, edit the instance and close when it goes away', async () => {
        const store = grid();
        const sma = () => store.ws.slots[0]!.indicators.find((each) => each.defId === 'sma');
        const id = sma()!.id;
        expect(settingsLoads.count).toBe(0);
        const { host: cell, gear, dialog } = await openSettings(store, 0);
        expect(settingsLoads.count).toBe(1);
        expect(store.settings()).toEqual({ slot: 0, id, opener: gear });

        fireEvent.change(
            Object.assign(within(dialog).getByLabelText<HTMLInputElement>('Độ dài'), {
                value: '50',
            }),
        );
        expect(sma()!.params).toEqual({ length: 50 });

        // Đóng thì tiêu điểm về bánh răng; mở lại không nạp module lần nữa.
        expect(within(cell).getByRole('dialog')).toBe(dialog);
        fireEvent.keyDown(dialog, { key: 'Escape' });
        expect(store.settings()).toBeNull();
        await Promise.resolve();
        expect(document.activeElement).toBe(gear);
        fireEvent.click(gear);
        await within(cell).findByRole('dialog');
        expect(settingsLoads.count).toBe(1);

        // Gỡ phiên bản (từ chú giải, cây đối tượng hay hoàn tác): hộp tự đóng, không mở lại.
        store.actions.removeIndicator(0, id);
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(store.settings()).toBeNull();
    });

    it('settings cancel through the cell keeps the legend hide and the first snapshot', async () => {
        const setItem = vi.fn();
        const store = grid({}, { getItem: () => null, setItem } as unknown as Storage);
        const sma = () => store.ws.slots[0]!.indicators.find((each) => each.defId === 'sma')!;
        const { host, gear, dialog } = await openSettings(store, 0);
        // Huỷ khi chưa sửa gì: không ghi kho.
        fireEvent.click(within(dialog).getByRole('button', { name: 'Huỷ' }));
        expect(setItem).not.toHaveBeenCalled();

        fireEvent.click(gear);
        const again = await within(host).findByRole('dialog');
        fireEvent.change(
            Object.assign(within(again).getByLabelText<HTMLInputElement>('Độ dài'), {
                value: '50',
            }),
        );
        // Bấm lại bánh răng: cùng hộp, bản chụp lúc mở đầu tiên còn nguyên.
        fireEvent.click(gear);
        expect(within(host).getByRole('dialog')).toBe(again);
        fireEvent.change(
            Object.assign(within(again).getByLabelText<HTMLInputElement>('Độ dài'), {
                value: '60',
            }),
        );
        // Ẩn ở chú giải trong lúc hộp mở: Huỷ không hoàn tác việc đó.
        fireEvent.click(within(host).getByRole('button', { name: 'Ẩn SMA 60' }));
        fireEvent.click(within(again).getByRole('button', { name: 'Huỷ' }));
        expect('params' in sma()).toBe(false);
        expect(sma().hidden).toBe(true);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('a first level starts at the last reading; the close only on the price pane', async () => {
        const store = grid();
        store.actions.addIndicator(0, 'rsi');
        const find = (defId: string) =>
            store.ws.slots[0]!.indicators.find((each) => each.defId === defId)!;
        // RSI đã bỏ hết mức: mức mới không cạnh mức nào.
        store.actions.setIndicators(
            0,
            store.ws.slots[0]!.indicators.map((each) =>
                each.defId === 'rsi' ? { ...each, levels: [] } : each,
            ),
        );
        const { host, dialog } = await openSettings(store, 0);
        // Nến cuối: SMA chưa có giá trị (đang khởi động), RSI có, giá đóng cửa 23456.7.
        let rsiValue: number | null = 12.345;
        const readout = cells[0]!.readout;
        readout.mockImplementation(() => ({
            bar: {
                time: T,
                open: 23400,
                high: 23500,
                low: 23300,
                close: 23456.7,
                volume: 1000,
                isClosed: true,
                ohlcFilled: false,
                raw: { open: 23400, high: 23500, low: 23300, close: 23456.7 },
            },
            real: null,
            prevClose: null,
            compare: [],
            indicators: store.ws.slots[0]!.indicators.map((each) => ({
                id: each.id,
                paneId: 'main',
                values: [{ color: '#fff', value: each.defId === 'rsi' ? rsiValue : null }],
                hidden: false,
                error: false,
            })),
        }));
        const addLevel = (box: HTMLElement) => {
            fireEvent.click(within(box).getByRole('tab', { name: 'Kiểu' }));
            fireEvent.click(within(box).getByRole('button', { name: 'Thêm mức' }));
        };

        addLevel(dialog);
        expect(find('sma').levels).toEqual([{ value: 23460, color: '#64748B' }]);
        expect(readout).toHaveBeenLastCalledWith(null);

        fireEvent.click(within(host).getByRole('button', { name: /^Cài đặt RSI/ }));
        const rsi = await within(host).findByRole('dialog', { name: /RSI/ });
        addLevel(rsi);
        expect(find('rsi').levels).toEqual([{ value: 12.35, color: '#64748B' }]);
        // Dao động chưa có giá trị: mức đầu của công thức, không bao giờ là giá.
        rsiValue = null;
        fireEvent.click(within(rsi).getByRole('button', { name: 'Xoá mức 12.35' }));
        addLevel(rsi);
        expect(find('rsi').levels).toEqual([{ value: 70, color: '#64748B' }]);
    });

    it('settings on the phone are a sheet that Back closes', async () => {
        const store = grid({}, null, true);
        const { dialog } = await openSettings(store, 0);
        expect(dialog.classList.contains('sheet')).toBe(true);
        window.dispatchEvent(new PopStateEvent('popstate'));
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(store.settings()).toBeNull();
    });

    it('settings close when their cell leaves the grid', async () => {
        const store = grid();
        await openSettings(store, 1);
        expect(store.settings()?.slot).toBe(1);
        // Phóng to ô 0: ô 1 bị gỡ, hộp không chờ để mở lại khi ô quay về.
        store.actions.toggleMaximize(0);
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(store.settings()).toBeNull();
        store.actions.toggleMaximize(0);
        expect(document.querySelectorAll('[data-slot]')).toHaveLength(4);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('a divider drag saves the height once', () => {
        const setItem = vi.fn();
        const storage = { getItem: () => null, setItem } as unknown as Storage;
        const store = grid({}, storage);
        const volume = store.ws.slots[1]!.indicators.find((each) => each.defId === 'volume')!;
        cells[1]!.setState.mockClear();
        // Lớp chỉ báo đã gộp cả lần kéo thành một lần báo (PF1).
        cells[1]!.heights({ [volume.id]: 0.3 });
        expect(setItem).toHaveBeenCalledTimes(1);
        expect(store.ws.slots[1]!.indicators.find((each) => each.id === volume.id)!.height).toBe(
            0.3,
        );
        // Ô nhận lại chiều cao qua store, đúng một lần.
        expect(cells[1]!.setState).toHaveBeenCalledTimes(1);
        expect(cells[0]!.setState).not.toHaveBeenCalled();
    });
});
