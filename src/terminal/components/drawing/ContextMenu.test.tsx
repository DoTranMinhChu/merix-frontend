// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal, onCleanup, Show } from 'solid-js';
import type { ContextMenuEvent, Drawing } from '@merix/chart';
import type { ChartCell } from '../../chartCell';
import type { CellDrawings, CellDrawingState } from '../../drawings/bind';
import { fakeDrawings } from '../../drawings/fakeDrawings';
import { terminalT, type TerminalKey } from '../../i18n';
import { createDrawingStore } from '../../state/drawing';
import { createNotices } from '../../state/notices';
import { createWorkspaceStore } from '../../state/workspace';
import { DEFAULT_WORKSPACE } from '../../workspace/storage';
import { ContextMenu, type ChartMenus, type ContextMenuProps } from './ContextMenu';

const t = terminalT('vi');
const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));

afterEach(cleanup);

const shape = (id: string, extra: Partial<Drawing> = {}): Drawing => ({
    id,
    kind: 'trendline',
    anchors: [
        { time: 1, price: 10 },
        { time: 2, price: 11 },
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

function makeCell(initial: readonly Drawing[], state: CellDrawingState) {
    const drawings = fakeDrawings(initial);
    let listener: ((e: ContextMenuEvent) => void) | null = null;
    const resetViewport = vi.fn();
    const binding: CellDrawings = {
        state: () => state,
        onState: () => () => {},
        setSymbol: () => {},
        flush: () => {},
        destroy: () => {},
    };
    const cell = {
        chart: {
            drawings: () => drawings,
            setCrosshairStyle: vi.fn(),
            subscribeMeasure: () => () => {},
            resetTimeScale: vi.fn(),
            subscribeContextMenu: (fn: (e: ContextMenuEvent) => void) => {
                listener = fn;
                return () => (listener = null);
            },
        },
        resetView: resetViewport,
        toLatest: vi.fn(),
        // Nến dưới điểm bấm: theo toạ độ màn hình như engine.
        indexAtX: vi.fn((clientX: number) => clientX * 2),
    } as unknown as ChartCell;
    const host = document.createElement('div');
    host.tabIndex = 0;
    document.body.append(host);
    /** Như engine: bấm phải lên hình chưa chọn thì chọn nó trước (giữ lựa chọn có nó). */
    const open = (drawingId: string | null, region: ContextMenuEvent['region'] = 'plot') => {
        if (drawingId !== null && !drawings.selectedIds().includes(drawingId))
            drawings.select(drawingId);
        listener!({ x: 40, y: 60, drawingId, region });
    };
    return { drawings, binding, cell, host, open, resetViewport };
}

/** Ô 0 (và ô 1 khi có `other`, lưới hai ô), mỗi ô một menu, chung một store. */
function setup(
    initial: readonly Drawing[],
    state: CellDrawingState = 'ready',
    other?: readonly Drawing[],
    chartMenus: ChartMenus = { goToDate: vi.fn() },
) {
    const a = makeCell(initial, state);
    const b = other ? makeCell(other, 'ready') : undefined;
    const [volumeOn, setVolumeOn] = createSignal(true);
    const volume = {
        get on() {
            return volumeOn();
        },
        toggle: vi.fn(() => setVolumeOn((on) => !on)),
    };
    let store!: ReturnType<typeof createDrawingStore>;
    render(() => {
        const workspace = createWorkspaceStore({
            initial: { ...structuredClone(DEFAULT_WORKSPACE), layout: other ? 'two' : 'single' },
            storage: null,
            locale: 'vi',
        });
        store = createDrawingStore({ workspace, storage: null, notices: createNotices() });
        store.register(0, a.cell, a.binding);
        if (b) store.register(1, b.cell, b.binding);
        return (
            <>
                <Menu
                    store={store}
                    slot={0}
                    cell={a.cell}
                    host={a.host}
                    t={t}
                    locale="vi"
                    volume={volume}
                    menus={chartMenus}
                />
                {b && (
                    <Menu
                        menus={chartMenus}
                        store={store}
                        slot={1}
                        cell={b.cell}
                        host={b.host}
                        t={t}
                        locale="vi"
                        volume={volume}
                    />
                )}
            </>
        );
    });
    return { store, volume, ...a, b };
}

/** Như `ChartCell`: mỗi lần bấm phải dựng một menu mới (trục giá thì ô mở menu thang). */
function Menu(props: Omit<ContextMenuProps, 'request' | 'onClose'>) {
    const [ask, setAsk] = createSignal<ContextMenuEvent | null>(null);
    onCleanup(
        props.cell.chart.subscribeContextMenu((e) => {
            if (e.region !== 'priceAxis') setAsk(e);
        }),
    );
    return (
        <Show when={ask()} keyed>
            {(request) => <ContextMenu {...props} request={request} onClose={() => setAsk(null)} />}
        </Show>
    );
}

const items = () => screen.queryAllByRole('menuitem').map((el) => el.textContent);
const names = (...keys: TerminalKey[]) => keys.map((key) => t(key));
const item = (key: TerminalKey) => screen.getByRole('menuitem', { name: t(key) });

describe('ContextMenu', () => {
    it('drawing menu items in order', () => {
        const { open } = setup([shape('a')]);
        open('a');
        expect(screen.getByRole('menu', { name: t('menu.label') })).toBeTruthy();
        expect(items()).toEqual(
            names(
                'menu.properties',
                'drawing.duplicate',
                'menu.copy',
                'menu.bringToFront',
                'menu.sendToBack',
                'drawing.lock',
                'drawing.hide',
                'drawing.delete',
            ),
        );
    });

    it('acts on the drawing through the store', async () => {
        const { open, drawings, store } = setup([shape('a'), shape('b')]);
        open('a');
        fireEvent.click(item('drawing.lock'));
        expect(drawings.get('a')!.locked).toBe(true);
        expect(screen.queryByRole('menu')).toBeNull();
        open('a');
        // Hình khoá: "Xoá" tắt, "Mở khoá" thay "Khoá".
        expect((item('drawing.delete') as HTMLButtonElement).disabled).toBe(true);
        fireEvent.click(item('drawing.unlock'));
        open('a');
        fireEvent.click(item('drawing.hide'));
        expect(drawings.get('a')!.visible).toBe(false);
        open('b');
        fireEvent.click(item('menu.bringToFront'));
        expect(drawings.all().at(-1)!.id).toBe('b');
        open('b');
        fireEvent.click(item('menu.properties'));
        expect(store.view.propertiesId).toBe('b');
        open('b');
        fireEvent.click(item('drawing.delete'));
        expect(drawings.all().map((d) => d.id)).toEqual(['a']);
        await settle();
    });

    it('group needs two drawings', () => {
        const { open, drawings, store } = setup([shape('a'), shape('b')]);
        open('a');
        expect(items()).not.toContain(t('menu.group'));
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
        store.actions.select('b', 'toggle');
        open('a');
        expect(items()).toContain(t('menu.group'));
        fireEvent.click(item('menu.group'));
        const [a, b] = drawings.all();
        expect(a!.groupId).toBeDefined();
        expect(b!.groupId).toBe(a!.groupId);
        // Cả hai đã cùng nhóm: không nhóm lại nữa.
        open('a');
        expect(items()).not.toContain(t('menu.group'));
    });

    it('ungroup shows for a grouped drawing', () => {
        const { open, drawings } = setup([
            shape('a', { groupId: 'g-1' }),
            shape('b', { groupId: 'g-1' }),
            shape('c'),
        ]);
        open('c');
        expect(items()).not.toContain(t('menu.ungroup'));
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
        open('a');
        fireEvent.click(item('menu.ungroup'));
        expect(drawings.all().map((d) => d.groupId)).toEqual([undefined, undefined, undefined]);
    });

    it('empty area menu', async () => {
        const { open, store, resetViewport, drawings } = setup([shape('a')]);
        await settle();
        open(null);
        expect(items()).toEqual(names('menu.resetView', 'tool.clear'));
        fireEvent.click(item('menu.resetView'));
        expect(resetViewport).toHaveBeenCalledTimes(1);

        store.actions.select('a', 'replace');
        store.actions.copy();
        open(null);
        expect(items()).toEqual(names('menu.paste', 'menu.resetView', 'tool.clear'));
        fireEvent.click(item('menu.paste'));
        expect(drawings.all()).toHaveLength(2);
        open(null);
        fireEvent.click(item('tool.clear'));
        expect(drawings.all()).toHaveLength(0);
    });

    it('"replay from here" starts the replay at the bar under the pointer', async () => {
        const a = makeCell([], 'ready');
        const startReplay = vi.fn();
        const [ready, setReady] = createSignal(false);
        const box = { left: 100, top: 10, right: 500, bottom: 310, width: 400, height: 300 };
        vi.spyOn(a.host, 'getBoundingClientRect').mockReturnValue({
            ...box,
            x: 100,
            y: 10,
            toJSON: () => box,
        } as DOMRect);
        render(() => {
            const workspace = createWorkspaceStore({
                initial: structuredClone(DEFAULT_WORKSPACE),
                storage: null,
                locale: 'vi',
            });
            const store = createDrawingStore({
                workspace,
                storage: null,
                notices: createNotices(),
            });
            store.register(0, a.cell, a.binding);
            return (
                <Menu
                    store={store}
                    slot={0}
                    cell={a.cell}
                    host={a.host}
                    t={t}
                    locale="vi"
                    volume={{ on: false, toggle: () => {} }}
                    startReplay={startReplay}
                    replayReady={ready()}
                    menus={{ goToDate: () => {} }}
                />
            );
        });
        await settle();
        // Ô chưa có nến (đang nạp): mục tắt, không bỏ im lặng lần bấm.
        a.open(null);
        expect((item('replay.start') as HTMLButtonElement).disabled).toBe(true);
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
        setReady(true);
        a.open(null);
        expect(items()).toEqual(names('menu.resetView', 'replay.start', 'tool.clear'));
        expect((item('replay.start') as HTMLButtonElement).disabled).toBe(false);
        fireEvent.click(item('replay.start'));
        // Điểm bấm phải ở x = 40 trong khung: 140 trên màn hình.
        expect(a.cell.indexAtX).toHaveBeenCalledWith(140);
        expect(startReplay).toHaveBeenCalledWith(280);
        // Menu của hình không có mục này.
        a.drawings.replaceAll([shape('a')]);
        a.open('a');
        expect(items()).not.toContain(t('replay.start'));
    });

    it('volume toggles from the empty-area menu', async () => {
        const { open, volume, host } = setup([shape('a')]);
        await settle();
        open(null);
        const check = () => screen.getByRole('menuitemcheckbox', { name: t('menu.volume') });
        expect(check().getAttribute('aria-checked')).toBe('true');
        // Dấu ✓ như menu liên kết của thanh trên: ẩn với trình đọc, tên chỉ là "Khối lượng".
        expect(check().querySelector('.menu-check[aria-hidden="true"]')?.textContent).toBe('✓');
        // Mũi tên đi qua cả mục bật tắt.
        const all = [...screen.getByRole('menu').querySelectorAll('button')];
        expect(all.map((el) => el.textContent!.replace('✓', ''))).toEqual(
            names('menu.resetView', 'menu.volume', 'tool.clear'),
        );
        fireEvent.keyDown(all[0]!, { key: 'ArrowDown' });
        expect(document.activeElement).toBe(check());
        fireEvent.click(check());
        expect(volume.toggle).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('menu')).toBeNull();
        expect(document.activeElement).toBe(host);
        open(null);
        expect(check().getAttribute('aria-checked')).toBe('false');
        expect(check().querySelector('.menu-check')?.textContent).toBe('');
        // Menu của hình không có mục này.
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
        open('a');
        expect(screen.queryByRole('menuitemcheckbox')).toBeNull();
    });

    it('locked cell: the empty-area entries are off, and the store refuses them anyway', async () => {
        const { open, drawings, store } = setup([shape('a')], 'loading');
        await settle();
        open(null);
        expect((item('tool.clear') as HTMLButtonElement).disabled).toBe(true);
        store.actions.clearAll();
        expect(drawings.all()).toHaveLength(1);
    });

    it('clear all is off on a chart with no drawings', async () => {
        const { open } = setup([]);
        await settle();
        open(null);
        expect((item('tool.clear') as HTMLButtonElement).disabled).toBe(true);
    });

    it('the time axis has a menu of three items', () => {
        const chartMenus = { goToDate: vi.fn() };
        const { open, cell } = setup([shape('a')], 'ready', undefined, chartMenus);
        open(null, 'timeAxis');
        expect(items()).toEqual(names('timeMenu.reset', 'nav.goToDate', 'chart.goToRealtime'));
        fireEvent.click(item('timeMenu.reset'));
        expect(cell.chart.resetTimeScale).toHaveBeenCalledTimes(1);
        open(null, 'timeAxis');
        fireEvent.click(item('nav.goToDate'));
        expect(chartMenus.goToDate).toHaveBeenCalledTimes(1);
        open(null, 'timeAxis');
        fireEvent.click(item('chart.goToRealtime'));
        expect(cell.toLatest).toHaveBeenCalledTimes(1);
    });

    it('the empty-area menu compares and opens the chart settings', async () => {
        const chartMenus = { goToDate: vi.fn(), compare: vi.fn(), openSettings: vi.fn() };
        const { open } = setup([], 'ready', undefined, chartMenus);
        await settle();
        open(null);
        expect(items()).toEqual(
            names('menu.resetView', 'menu.compare', 'menu.chartSettings', 'tool.clear'),
        );
        fireEvent.click(item('menu.compare'));
        open(null);
        fireEvent.click(item('menu.chartSettings'));
        expect(chartMenus.compare).toHaveBeenCalledTimes(1);
        expect(chartMenus.openSettings).toHaveBeenCalledTimes(1);
    });

    it('keyboard and Escape', () => {
        const { open, host } = setup([shape('a')]);
        open('a');
        const list = screen.getAllByRole('menuitem');
        expect(document.activeElement).toBe(list[0]);
        fireEvent.keyDown(list[0]!, { key: 'ArrowDown' });
        expect(document.activeElement).toBe(list[1]);
        fireEvent.keyDown(list[1]!, { key: 'ArrowUp' });
        fireEvent.keyDown(list[0]!, { key: 'ArrowUp' });
        expect(document.activeElement).toBe(list.at(-1));
        fireEvent.keyDown(document.activeElement!, { key: 'Home' });
        expect(document.activeElement).toBe(list[0]);
        fireEvent.keyDown(list[0]!, { key: 'End' });
        expect(document.activeElement).toBe(list.at(-1));
        const esc = fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
        expect(esc).toBe(false);
        expect(screen.queryByRole('menu')).toBeNull();
        expect(document.activeElement).toBe(host);
    });

    it('stays inside the viewport', () => {
        const box = { left: 0, top: 0, right: 200, bottom: 300, width: 200, height: 300 };
        const rect = vi
            .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
            .mockReturnValue({ ...box, x: 0, y: 0, toJSON: () => box } as DOMRect);
        vi.stubGlobal('innerWidth', 220);
        vi.stubGlobal('innerHeight', 320);
        const { open } = setup([shape('a')]);
        // Bấm ở (40, 60) mà menu 200×300: dời vào trong, chừa 8px mép phải và mép dưới.
        open('a');
        const menu = screen.getByRole('menu');
        expect([menu.style.left, menu.style.top]).toEqual(['12px', '12px']);
        rect.mockRestore();
        vi.unstubAllGlobals();
    });

    it('items stay out of the Tab order; Tab closes the menu back to the chart', () => {
        const { open, host } = setup([shape('a')]);
        open('a');
        const list = screen.getAllByRole('menuitem');
        expect(list.every((el) => el.tabIndex === -1)).toBe(true);
        expect(fireEvent.keyDown(list[0]!, { key: 'Tab' })).toBe(true);
        expect(screen.queryByRole('menu')).toBeNull();
        expect(document.activeElement).toBe(host);
    });

    it("a cell's menu acts on its own cell, and closing for another menu keeps focus", async () => {
        const { open, drawings, host, b, store } = setup([shape('a')], 'ready', [shape('x')]);
        open('a');
        // Cell B's menu opens while A is still the active cell (a touch hold gives B no focus).
        b!.open('x');
        expect(screen.getAllByRole('menu')).toHaveLength(1);
        expect(document.activeElement).not.toBe(host);
        fireEvent.click(item('drawing.delete'));
        expect(b!.drawings.all()).toHaveLength(0);
        expect(drawings.all().map((d) => d.id)).toEqual(['a']);
        expect(document.activeElement).toBe(b!.host);
        await settle();
        expect(store.view.objects.map((d) => d.id)).toEqual([]);
        // Bấm ra ngoài không kéo tiêu điểm về ô cũ.
        open('a');
        fireEvent.pointerDown(b!.host);
        expect(screen.queryByRole('menu')).toBeNull();
        expect(document.activeElement).not.toBe(host);
    });

    it('a press outside or another menu closes it', () => {
        const { open } = setup([shape('a')]);
        open('a');
        fireEvent.pointerDown(document.body);
        expect(screen.queryByRole('menu')).toBeNull();
        open('a');
        const seen = vi.fn();
        document.addEventListener('merix:menu-open', seen);
        // Mở lại menu này cũng báo các menu khác đóng.
        open(null);
        expect(seen).toHaveBeenCalledTimes(1);
        document.removeEventListener('merix:menu-open', seen);
        document.dispatchEvent(new CustomEvent('merix:menu-open'));
        expect(screen.queryByRole('menu')).toBeNull();
    });
});
