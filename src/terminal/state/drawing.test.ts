// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRoot } from 'solid-js';
import type { Drawing } from '@merix/chart';
import type { ChartCell } from '../chartCell';
import type { CellDrawings, CellDrawingState } from '../drawings/bind';
import { fakeDrawings, type FakeDrawings } from '../drawings/fakeDrawings';
import { DEFAULT_WORKSPACE, WORKSPACE_KEY } from '../workspace/storage';
import { createDrawingStore, type DrawingStore } from './drawing';
import type { NoticeStore } from './notices';
import { createWorkspaceStore } from './workspace';

function memoryStorage() {
    const data = new Map<string, string>();
    return {
        data,
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        removeItem: (k: string) => void data.delete(k),
        clear: () => data.clear(),
        key: () => null,
        length: 0,
    } satisfies Storage & { data: Map<string, string> };
}

function fakeBinding(initial: CellDrawingState) {
    let state = initial;
    const listeners = new Set<(s: CellDrawingState) => void>();
    const binding: CellDrawings & { set(next: CellDrawingState): void } = {
        state: () => state,
        onState(cb) {
            listeners.add(cb);
            return () => void listeners.delete(cb);
        },
        set(next) {
            state = next;
            for (const cb of listeners) cb(next);
        },
        setSymbol: () => {},
        flush: () => {},
        destroy: () => {},
    };
    return binding;
}

function fakeCell(drawings: FakeDrawings) {
    const setCrosshairStyle = vi.fn();
    const cell = {
        chart: { drawings: () => drawings, setCrosshairStyle, subscribeMeasure: () => () => {} },
    } as unknown as ChartCell;
    return { cell, setCrosshairStyle };
}

const line = (id: string, extra: Partial<Drawing> = {}): Drawing => ({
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
    ...extra,
});

const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));

let dispose: (() => void) | undefined;
afterEach(() => dispose?.());

/** Hai ô (layout `two`), ô 0 đang chọn, cả hai `ready` nếu không nói khác. */
function setup(states: [CellDrawingState, CellDrawingState] = ['ready', 'ready']) {
    return createRoot((d) => {
        dispose = d;
        const storage = memoryStorage();
        const workspace = createWorkspaceStore({
            initial: { ...DEFAULT_WORKSPACE, layout: 'two', activeSlot: 0 },
            storage,
            locale: 'vi',
        });
        let id = 0;
        const notices = {
            push: vi.fn((..._args: Parameters<NoticeStore['push']>) => ++id),
            dismiss: vi.fn<NoticeStore['dismiss']>(),
        };
        const notify = notices.push;
        const store: DrawingStore = createDrawingStore({ workspace, storage, notices });
        const cells = states.map((state, slot) => {
            const drawings = fakeDrawings();
            const binding = fakeBinding(state);
            const { cell, setCrosshairStyle } = fakeCell(drawings);
            const off = store.register(slot, cell, binding);
            return { drawings, binding, setCrosshairStyle, off };
        });
        return { store, workspace, storage, notify, notices, a: cells[0]!, b: cells[1]! };
    });
}

describe('createDrawingStore', () => {
    it('tool follows the active cell', () => {
        const { store, workspace, a, b } = setup();
        store.actions.pickTool('trendline');
        expect(store.view.tool).toBe('trendline');
        expect(a.drawings.active()).toBe('trendline');
        expect(b.drawings.active()).toBeNull();

        store.actions.activateOn(1);
        expect(workspace.ws.activeSlot).toBe(1);
        expect(b.drawings.active()).toBe('trendline');
        expect(a.drawings.active()).toBeNull();
        expect(store.view.lastInGroup).toEqual({ lines: 'trendline' });

        store.actions.pickTool(null);
        expect(b.drawings.active()).toBeNull();
    });

    it('the tool is put down once the engine drops it after a shape', async () => {
        const { store, a } = setup();
        store.actions.pickTool('ray');
        a.drawings.cancel(); // engine bỏ công cụ sau khi vẽ xong một hình (không giữ chế độ vẽ)
        a.drawings.edit(line('d-1'));
        await settle();
        expect(store.view.tool).toBeNull();
    });

    it('magnet applies to every cell and is saved', () => {
        const { store, workspace, storage, a, b } = setup();
        store.actions.toggleMagnet();
        store.actions.toggleStay();
        store.actions.setCursor('dot');
        expect([a.drawings.magnet(), b.drawings.magnet()]).toEqual([true, true]);
        expect([a.drawings.stayInDrawingMode(), b.drawings.stayInDrawingMode()]).toEqual([
            true,
            true,
        ]);
        expect(a.setCrosshairStyle).toHaveBeenLastCalledWith({ mode: 'dot' });
        expect(b.setCrosshairStyle).toHaveBeenLastCalledWith({ mode: 'dot' });
        expect(workspace.ws.tools).toEqual({ cursor: 'dot', magnet: true, stay: true });
        expect(store.view).toMatchObject({ cursor: 'dot', magnet: true, stay: true });
        expect(JSON.parse(storage.data.get(WORKSPACE_KEY)!).tools).toEqual({
            cursor: 'dot',
            magnet: true,
            stay: true,
        });

        // Tẩy không có chữ thập riêng: con trỏ mũi tên.
        store.actions.setCursor('eraser');
        expect(a.setCrosshairStyle).toHaveBeenLastCalledWith({ mode: 'arrow' });

        // Ô gắn sau nhận ngay các chế độ đang bật.
        const late = fakeDrawings();
        const { cell, setCrosshairStyle } = fakeCell(late);
        store.register(2, cell, fakeBinding('ready'));
        expect([late.magnet(), late.stayInDrawingMode()]).toEqual([true, true]);
        expect(setCrosshairStyle).toHaveBeenLastCalledWith({ mode: 'arrow' });
    });

    it('failed cell refuses tools', async () => {
        const { store, a } = setup(['failed', 'ready']);
        store.actions.pickTool('trendline');
        expect(store.view.tool).toBeNull();
        expect(a.drawings.active()).toBeNull();
        expect(store.actions.run({ tool: 'ray' })).toBe(false);
        await settle();
        expect(store.view.docState).toBe('failed');

        a.binding.set('ready');
        await settle();
        expect(store.view.docState).toBe('ready');
        store.actions.pickTool('trendline');
        expect(a.drawings.active()).toBe('trendline');

        // Ô rơi về `loading` khi đang cầm công cụ: công cụ bị bỏ.
        a.binding.set('loading');
        await settle();
        expect(store.view.tool).toBeNull();
        expect(store.view.docState).toBe('loading');
    });

    it('a cell that is not ready cannot be edited, even with drawings on screen', async () => {
        const { store, a } = setup();
        a.drawings.replaceAll([line('d-1'), line('d-2')]);
        a.drawings.select('d-1');
        await settle();
        expect(a.drawings.interactive()).toBe(true);

        a.binding.set('loading');
        expect(a.drawings.interactive()).toBe(false);
        const before = a.drawings.all();
        const cancels = a.drawings.calls.cancel;
        store.actions.remove('d-1');
        store.actions.update('d-2', { locked: true });
        store.actions.deleteSelected();
        store.actions.group(['d-1', 'd-2']);
        store.actions.clearAll();
        store.actions.toggleLockAll();
        store.actions.rename('d-1', 'Hỗ trợ');
        expect(store.actions.run('copy')).toBe(false);
        expect(a.drawings.all()).toBe(before);
        expect(a.drawings.calls.cancel).toBeGreaterThan(cancels);

        a.binding.set('ready');
        expect(a.drawings.interactive()).toBe(true);
        store.actions.remove('d-1');
        expect(a.drawings.all().map((d) => d.id)).toEqual(['d-2']);
    });

    it('updateMany is one undo step, refused when not ready', () => {
        const { store, a } = setup();
        a.drawings.replaceAll([line('d-1'), line('d-2')]);
        a.binding.set('loading');
        const before = a.drawings.all();
        store.actions.updateMany(['d-1', 'd-2'], { visible: false });
        expect(a.drawings.all()).toBe(before);
        a.binding.set('ready');
        store.actions.updateMany(['d-1', 'd-2'], { visible: false });
        expect(a.drawings.all().map((d) => d.visible)).toEqual([false, false]);
        store.actions.undo();
        expect(a.drawings.all().map((d) => d.visible)).toEqual([true, true]);
    });

    it('remove refuses a locked drawing', () => {
        const { store, a } = setup();
        a.drawings.replaceAll([line('d-1', { locked: true }), line('d-2')]);
        expect(store.actions.remove('d-1')).toBe(false);
        expect(a.drawings.all().map((d) => d.id)).toEqual(['d-1', 'd-2']);
        expect(store.actions.remove('d-2')).toBe(true);
        expect(a.drawings.all().map((d) => d.id)).toEqual(['d-1']);
    });

    it('removing a note with no words takes back its placing instead of adding a step', () => {
        const { store, a } = setup();
        a.drawings.replaceAll([line('d-1')]);
        a.drawings.edit(line('n-1', { kind: 'text' }));
        expect(store.actions.remove('n-1')).toBe(true);
        expect(a.drawings.all().map((d) => d.id)).toEqual(['d-1']);
        expect(a.drawings.canUndo()).toBe(false);
        expect(a.drawings.canRedo()).toBe(false);
        // Ghi chú có chữ thì xoá như mọi hình: hoàn tác đem lại.
        a.drawings.edit(line('n-2', { kind: 'text', text: 'Hỗ trợ' }));
        store.actions.remove('n-2');
        store.actions.undo();
        expect(a.drawings.all().map((d) => d.id)).toEqual(['d-1', 'n-2']);
    });

    it('selectMany selects exactly those drawings, only when ready', () => {
        const { store, a } = setup();
        a.drawings.replaceAll([line('d-1'), line('d-2'), line('d-3')]);
        store.actions.select('d-2', 'replace');
        store.actions.selectMany(['d-3', 'd-1']);
        expect([...a.drawings.selectedIds()].sort()).toEqual(['d-1', 'd-3']);
        a.binding.set('loading');
        store.actions.selectMany(['d-2']);
        expect([...a.drawings.selectedIds()].sort()).toEqual(['d-1', 'd-3']);
    });

    it('the highlight goes off on the cell that lit it, also when the active cell changes', () => {
        const { store, a, b } = setup();
        a.drawings.replaceAll([line('d-1')]);
        b.drawings.replaceAll([line('d-2')]);
        store.actions.highlight('d-1');
        expect(a.drawings.highlightedId()).toBe('d-1');
        store.actions.activateOn(1);
        expect(a.drawings.highlightedId()).toBeNull();
        store.actions.highlight('d-2');
        store.actions.activateOn(0);
        // Rời hàng sau khi ô đổi: lần tắt tới đúng ô đã sáng.
        store.actions.highlight(null);
        expect(b.drawings.highlightedId()).toBeNull();
    });

    it('clear all can be undone from the notice', () => {
        const { store, notify, a } = setup();
        a.drawings.replaceAll([line('d-1'), line('d-2')]);
        store.actions.clearAll();
        expect(a.drawings.all()).toEqual([]);
        expect(notify).toHaveBeenCalledWith(
            'drawing.cleared',
            { count: 2 },
            { labelKey: 'toast.undo', run: expect.any(Function), onClose: expect.any(Function) },
        );
        // Nút hoàn tác gọi đúng ô đã xoá, dù ô đang chọn đã đổi.
        store.actions.activateOn(1);
        notify.mock.calls[0]![2]!.run();
        expect(a.drawings.all().map((d) => d.id)).toEqual(['d-1', 'd-2']);

        // Đã vẽ thêm sau lần xoá: hoàn tác ở thông báo không được lấy mất hình mới.
        store.actions.activateOn(0);
        store.actions.clearAll();
        a.drawings.edit(line('d-new'));
        notify.mock.calls[1]![2]!.run();
        expect(a.drawings.all().map((d) => d.id)).toEqual(['d-new']);

        a.drawings.replaceAll([line('d-3')]);
        store.actions.activateOn(0);
        store.actions.clearAll();
        expect(notify).toHaveBeenLastCalledWith('drawing.clearedOne', undefined, {
            labelKey: 'toast.undo',
            run: expect.any(Function),
            onClose: expect.any(Function),
        });
    });

    it('the clear notice goes away once the drawings change, cell by cell', () => {
        const { store, notices, a, b } = setup();
        a.drawings.replaceAll([line('d-1'), line('d-2')]);
        b.drawings.replaceAll([line('d-8'), line('d-9')]);
        store.actions.clearAll();
        store.actions.activateOn(1);
        store.actions.clearAll();
        // Mỗi ô một thông báo, mỗi thông báo một id.
        expect(notices.push.mock.results.map((r) => r.value)).toEqual([1, 2]);

        // Chọn hay rê chuột không phải thay đổi hình: thông báo còn.
        a.drawings.select(null);
        expect(notices.dismiss).not.toHaveBeenCalled();
        // Vẽ thêm trên ô 0: chỉ thông báo của ô 0 đi.
        a.drawings.edit(line('d-new'));
        expect(notices.dismiss.mock.calls).toEqual([[1]]);
        a.drawings.edit(line('d-newer'));
        expect(notices.dismiss).toHaveBeenCalledTimes(1);
        // Hoàn tác bằng Ctrl+Z trên ô 1 cũng làm nút của nó thừa.
        store.actions.undo();
        expect(notices.dismiss.mock.calls).toEqual([[1], [2]]);
    });

    it('the clear notice stops watching the cell once it closes', () => {
        const { store, notify, notices, a } = setup();
        a.drawings.replaceAll([line('d-1')]);
        store.actions.clearAll();
        // Thông báo hết giờ (hay được bấm): không còn gì để tắt, ô không bị theo dõi nữa.
        // Lắng nghe của thông báo hỏi `canUndo` ngay trong lần đổi; store chỉ hỏi ở microtask sau.
        const watched = vi.spyOn(a.drawings, 'canUndo');
        notify.mock.calls[0]![2]!.onClose!();
        a.drawings.edit(line('d-new'));
        expect(notices.dismiss).not.toHaveBeenCalled();
        expect(watched).not.toHaveBeenCalled();
    });

    it('duplicate copies the selected drawing, or the given one, only when ready', () => {
        const { store, a } = setup();
        a.drawings.replaceAll([line('d-1'), line('d-2')]);
        a.drawings.select('d-1');
        store.actions.duplicate();
        expect(a.drawings.all()).toHaveLength(3);
        store.actions.duplicate('d-2');
        expect(a.drawings.all()).toHaveLength(4);
        expect(a.drawings.all()[3]!.id).not.toBe('d-2');
        store.actions.undo();
        expect(a.drawings.all()).toHaveLength(3);

        a.binding.set('loading');
        const before = a.drawings.all();
        store.actions.duplicate('d-1');
        expect(a.drawings.all()).toBe(before);
    });

    it('copy in one cell, paste in another', async () => {
        const { store, a, b } = setup();
        a.drawings.replaceAll([line('d-1'), line('d-2')]);
        a.drawings.select('d-1');
        expect(store.actions.run('copy')).toBe(true);
        await settle();
        expect(store.view.clipboardSize).toBe(1);

        store.actions.activateOn(1);
        expect(store.actions.run('paste')).toBe(true);
        expect(b.drawings.all()).toHaveLength(1);
        expect(b.drawings.all()[0]!.id).not.toBe('d-1');
        expect(a.drawings.all()).toHaveLength(2);
    });

    it('lock all toggles', async () => {
        const { store, a } = setup();
        a.drawings.replaceAll([line('d-1'), line('d-2', { locked: true })]);
        await settle();
        expect(store.view.allLocked).toBe(false);
        store.actions.toggleLockAll();
        await settle();
        expect(a.drawings.all().every((d) => d.locked)).toBe(true);
        expect(store.view.allLocked).toBe(true);
        store.actions.toggleLockAll();
        await settle();
        expect(a.drawings.all().some((d) => d.locked)).toBe(false);

        store.actions.toggleHideAll();
        await settle();
        expect(store.view.allHidden).toBe(true);
        store.actions.toggleHideAll();
        expect(a.drawings.all().every((d) => d.visible)).toBe(true);
    });

    it('view follows the active cell, top drawing first, coalesced', async () => {
        const { store, a, b } = setup();
        a.drawings.replaceAll([line('d-1'), line('d-2')]);
        b.drawings.replaceAll([line('d-9')]);
        expect(store.view.objects).toEqual([]);
        await settle();
        expect(store.view.objects.map((d) => d.id)).toEqual(['d-2', 'd-1']);
        store.actions.select('d-1', 'replace');
        store.actions.select('d-2', 'toggle');
        await settle();
        expect(store.view.selectedIds).toEqual(['d-1', 'd-2']);
        store.actions.select('d-1', 'toggle');
        await settle();
        expect(store.view.selectedIds).toEqual(['d-2']);
        expect(store.view.canUndo).toBe(false);
        a.drawings.edit(line('d-3'));
        store.actions.select('d-3', 'replace');
        store.actions.select('d-1', 'range');
        await settle();
        expect(store.view.selectedIds).toEqual(['d-1', 'd-2', 'd-3']);

        store.actions.activateOn(1);
        await settle();
        expect(store.view.objects.map((d) => d.id)).toEqual(['d-9']);
    });

    it('run reports whether it acted', async () => {
        const { store, a } = setup();
        expect(store.actions.run('copy')).toBe(false);
        expect(store.actions.run('paste')).toBe(false);
        expect(store.actions.run('undo')).toBe(false);
        expect(store.actions.run('bringToFront')).toBe(false);

        a.drawings.edit(line('d-1'));
        a.drawings.edit(line('d-2'));
        a.drawings.select('d-1');
        expect(store.actions.run('bringToFront')).toBe(true);
        expect(a.drawings.all().map((d) => d.id)).toEqual(['d-2', 'd-1']);
        expect(store.actions.run('sendToBack')).toBe(true);
        expect(a.drawings.all().map((d) => d.id)).toEqual(['d-1', 'd-2']);
        expect(store.actions.run('undo')).toBe(true);
        expect(store.actions.run('redo')).toBe(true);
        expect(store.actions.run({ tool: 'fib' })).toBe(true);
        expect(a.drawings.active()).toBe('fib');
        expect(store.actions.run('toggleMagnet')).toBe(true);
        expect(store.actions.run('toggleStay')).toBe(true);
        await settle();
        expect(store.view).toMatchObject({ tool: 'fib', magnet: true, stay: true });
    });

    it('favourites are kept and saved', () => {
        const { store, storage } = setup();
        expect(store.view.favourites).toEqual([]);
        store.actions.toggleFavourite('ray');
        expect(store.view.favourites).toEqual(['ray']);
        expect(storage.data.get('merix.drawingFavourites')).toBe(
            JSON.stringify({ version: 1, kinds: ['ray'] }),
        );
    });

    it('properties close when the drawing goes, the symbol changes or another cell is chosen', async () => {
        const { store, a, b } = setup();
        a.drawings.replaceAll([line('d-1'), line('d-2')]);
        b.drawings.replaceAll([line('d-1')]);
        await settle();
        store.actions.openProperties('d-1');
        a.drawings.edit(line('d-3'));
        await settle();
        expect(store.view.propertiesId).toBe('d-1');
        store.actions.remove('d-1');
        await settle();
        expect(store.view.propertiesId).toBeNull();

        // Đổi mã: tài liệu của mã mới thay mọi hình của ô.
        store.actions.openProperties('d-2');
        a.drawings.replaceAll([line('d-9')]);
        await settle();
        expect(store.view.propertiesId).toBeNull();

        // Sang ô khác, dù ô ấy có hình cùng id (cùng mã).
        a.drawings.replaceAll([line('d-1')]);
        await settle();
        store.actions.openProperties('d-1');
        store.actions.activateOn(1);
        expect(store.view.propertiesId).toBeNull();
    });

    it('unregistering a cell stops listening to it', async () => {
        const { store, a } = setup();
        a.off();
        a.drawings.replaceAll([line('d-1')]);
        await settle();
        expect(store.view.objects).toEqual([]);
        expect(store.view.docState).toBe('idle');
        store.actions.pickTool('ray');
        expect(a.drawings.active()).toBeNull();
    });
});
