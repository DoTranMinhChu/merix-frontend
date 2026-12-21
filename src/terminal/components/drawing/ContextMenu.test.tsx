// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import type { ContextMenuEvent, Drawing } from '@merix/chart';
import type { ChartCell } from '../../chartCell';
import type { CellDrawings, CellDrawingState } from '../../drawings/bind';
import { fakeDrawings } from '../../drawings/fakeDrawings';
import { terminalT, type TerminalKey } from '../../i18n';
import { createDrawingStore } from '../../state/drawing';
import { createNotices } from '../../state/notices';
import { createWorkspaceStore } from '../../state/workspace';
import { DEFAULT_WORKSPACE } from '../../workspace/storage';
import { ContextMenu } from './ContextMenu';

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

function setup(initial: readonly Drawing[], state: CellDrawingState = 'ready') {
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
            subscribeContextMenu: (fn: (e: ContextMenuEvent) => void) => {
                listener = fn;
                return () => (listener = null);
            },
            resetViewport,
        },
    } as unknown as ChartCell;
    const host = document.createElement('div');
    host.tabIndex = 0;
    document.body.append(host);
    let store!: ReturnType<typeof createDrawingStore>;
    render(() => {
        const workspace = createWorkspaceStore({
            initial: structuredClone(DEFAULT_WORKSPACE),
            storage: null,
            locale: 'vi',
        });
        store = createDrawingStore({ workspace, storage: null, notices: createNotices() });
        store.register(0, cell, binding);
        return <ContextMenu store={store} cell={cell} host={host} t={t} />;
    });
    /** Như engine: bấm phải lên hình chưa chọn thì chọn nó trước (giữ lựa chọn có nó). */
    const open = (drawingId: string | null, region: ContextMenuEvent['region'] = 'plot') => {
        if (drawingId !== null && !drawings.selectedIds().includes(drawingId))
            drawings.select(drawingId);
        listener!({ x: 40, y: 60, drawingId, region });
    };
    return { store, drawings, host, open, resetViewport };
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

    it('empty area menu', () => {
        const { open, store, resetViewport, drawings } = setup([shape('a')]);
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

    it('locked cell: the empty-area entries go through the store, which refuses them', () => {
        const { open, drawings } = setup([shape('a')], 'loading');
        open(null);
        fireEvent.click(item('tool.clear'));
        expect(drawings.all()).toHaveLength(1);
    });

    it('only the plot has this menu', () => {
        const { open } = setup([shape('a')]);
        open(null, 'priceAxis');
        open(null, 'timeAxis');
        expect(screen.queryByRole('menu')).toBeNull();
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
        const esc = fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
        expect(esc).toBe(false);
        expect(screen.queryByRole('menu')).toBeNull();
        expect(document.activeElement).toBe(host);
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
