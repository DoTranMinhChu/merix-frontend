// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import type { Drawing } from '@merix/chart';
import type { ChartCell } from '../../chartCell';
import type { CellDrawings } from '../../drawings/bind';
import { fakeDrawings } from '../../drawings/fakeDrawings';
import { terminalT } from '../../i18n';
import { createDrawingStore } from '../../state/drawing';
import { createNotices } from '../../state/notices';
import { shortcutFor } from '../../shortcuts/registry';
import { createWorkspaceStore } from '../../state/workspace';
import { DEFAULT_WORKSPACE } from '../../workspace/storage';
import { NoteEditor } from './NoteEditor';
import { watchTextEdits } from './textEdits';
import { SelectionToolbar } from './SelectionToolbar';

const t = terminalT('vi');
const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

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

/** Một ô sẵn sàng; `ui` dựng thành phần cần kiểm trên store và ô ấy. */
function setup(
    initial: readonly Drawing[],
    ui: (s: ReturnType<typeof createDrawingStore>, cell: ChartCell, host: HTMLElement) => unknown,
) {
    const drawings = fakeDrawings(initial);
    drawings.bounds = () => ({ x: 100, y: 200, width: 80, height: 40 });
    drawings.points = () => [{ x: 100, y: 200 }];
    const binding: CellDrawings = {
        state: () => 'ready',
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
        },
    } as unknown as ChartCell;
    const host = document.createElement('div');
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
        return ui(store, cell, host) as never;
    });
    return { store, drawings, host };
}

const toolbar = (initial: readonly Drawing[]) =>
    setup(initial, (store, cell, host) => (
        <SelectionToolbar store={store} cell={cell} host={host} t={t} locale="vi" />
    ));
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

describe('SelectionToolbar', () => {
    it('shows for one selection', async () => {
        const { store } = toolbar([shape('a'), shape('b')]);
        store.actions.select('a', 'replace');
        await settle();
        expect(screen.getByRole('toolbar', { name: t('drawing.properties') })).toBeTruthy();
        // Hai hình rời nhau: không phải một hình, cũng không phải một nhóm.
        store.actions.select('b', 'toggle');
        await settle();
        expect(screen.queryByRole('toolbar')).toBeNull();
    });

    it('sits above the drawing, below it at the top edge, and inside the cell', async () => {
        const frames: FrameRequestCallback[] = [];
        vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
        vi.stubGlobal('cancelAnimationFrame', () => {});
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(120);
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(30);
        const { store, drawings } = toolbar([shape('a')]);
        store.actions.select('a', 'replace');
        await settle();
        const bar = () => screen.getByRole('toolbar');
        const at = () => {
            frames.shift()?.(0);
            return [bar().style.left, bar().style.top];
        };
        // Hình ở (100, 200) rộng 80, cao 40: giữa thanh trên giữa hình, cách 10px.
        expect(at()).toEqual(['80px', '160px']);
        // Sát mép trên: xuống dưới hình.
        drawings.bounds = () => ({ x: 100, y: 20, width: 80, height: 40 });
        expect(at()).toEqual(['80px', '70px']);
        // Sát mép phải: kẹp trong ô, chừa 4px.
        drawings.bounds = () => ({ x: 760, y: 200, width: 80, height: 40 });
        expect(at()).toEqual([`${800 - 120 - 4}px`, '160px']);
    });

    it('hidden for none', async () => {
        toolbar([shape('a')]);
        await settle();
        expect(screen.queryByRole('toolbar')).toBeNull();
    });

    it('shows for one group and edits every member', async () => {
        const green = shape('b', { groupId: 'g-1' });
        const { store, drawings } = toolbar([
            shape('a', { groupId: 'g-1' }),
            { ...green, style: { ...green.style, color: '#22C55E' } },
        ]);
        // Như engine: chọn một thành viên là chọn cả nhóm.
        store.actions.select('a', 'replace');
        await settle();
        expect([...drawings.selectedIds()].sort()).toEqual(['a', 'b']);
        fireEvent.click(button(t('style.colour')));
        fireEvent.click(screen.getByRole('menuitemradio', { name: t('colour.red') }));
        expect(drawings.all().map((d) => d.style.color)).toEqual(['#EF4444', '#EF4444']);
        // Một bước hoàn tác cho cả nhóm, mỗi hình về màu của chính nó.
        drawings.undo();
        expect(drawings.all().map((d) => d.style.color)).toEqual(['#60A5FA', '#22C55E']);
        expect(drawings.canUndo()).toBe(false);
        await settle();
        fireEvent.click(button(t('drawing.lock')));
        expect(drawings.all().map((d) => d.locked)).toEqual([true, true]);
    });

    it('colour click updates the drawing', async () => {
        const { store, drawings } = toolbar([shape('a')]);
        store.actions.select('a', 'replace');
        await settle();
        fireEvent.click(button(t('style.colour')));
        fireEvent.click(screen.getByRole('menuitemradio', { name: t('colour.red') }));
        expect(drawings.get('a')!.style.color).toBe('#EF4444');
        expect(screen.queryByRole('menu')).toBeNull();
    });

    it('width and style', async () => {
        const { store, drawings } = toolbar([shape('a')]);
        store.actions.select('a', 'replace');
        await settle();
        fireEvent.click(button(t('style.width')));
        const widths = screen
            .getAllByRole('menuitemradio')
            .map((el) => el.getAttribute('aria-label'));
        expect(widths).toEqual(['1', '1.5', '2', '3', '4']);
        fireEvent.click(screen.getByRole('menuitemradio', { name: '3' }));
        expect(drawings.get('a')!.style.lineWidth).toBe(3);
        fireEvent.click(button(t('style.lineStyle')));
        fireEvent.click(screen.getByRole('menuitemradio', { name: t('style.dashed') }));
        expect(drawings.get('a')!.style.lineStyle).toBe('dashed');
    });

    it('lock and delete', async () => {
        const { store, drawings } = toolbar([shape('a')]);
        store.actions.select('a', 'replace');
        await settle();
        fireEvent.click(button(t('drawing.lock')));
        expect(drawings.get('a')!.locked).toBe(true);
        await settle();
        // Hình khoá: không đổi màu, không xoá; nút khoá sáng (một tên, trạng thái ở `aria-pressed`).
        expect(button(t('drawing.delete')).disabled).toBe(true);
        expect(button(t('style.colour')).disabled).toBe(true);
        expect(button(t('drawing.lock')).getAttribute('aria-pressed')).toBe('true');
        fireEvent.click(button(t('drawing.lock')));
        await settle();
        fireEvent.click(button(t('drawing.delete')));
        expect(drawings.get('a')).toBeUndefined();
    });

    it('gear opens the properties of the selection', async () => {
        const { store } = toolbar([shape('a')]);
        store.actions.select('a', 'replace');
        await settle();
        expect(store.view.propertiesId).toBeNull();
        fireEvent.click(button(t('menu.properties')));
        expect(store.view.propertiesId).toBe('a');
    });

    it('hides while the properties panel is open, and comes back with the same gear', async () => {
        const { store } = toolbar([shape('a')]);
        store.actions.select('a', 'replace');
        await settle();
        const gear = button(t('menu.properties'));
        fireEvent.click(gear);
        const bar = document.querySelector<HTMLElement>('.selection-toolbar')!;
        expect(bar.hidden).toBe(true);
        store.actions.openProperties(null);
        expect(bar.hidden).toBe(false);
        // Cùng nút: bảng đóng trả tiêu điểm về đúng nút bánh răng.
        expect(button(t('menu.properties'))).toBe(gear);
    });

    it('stops measuring every frame while hidden behind the properties panel', async () => {
        let next = 0;
        const queued = new Map<number, FrameRequestCallback>();
        vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
            queued.set(++next, cb);
            return next;
        });
        vi.stubGlobal('cancelAnimationFrame', (id: number) => queued.delete(id));
        const tick = () => {
            const due = [...queued.values()];
            queued.clear();
            for (const cb of due) cb(0);
        };
        const { store } = toolbar([shape('a')]);
        store.actions.select('a', 'replace');
        await settle();
        tick();
        expect(queued.size).toBe(1);
        fireEvent.click(button(t('menu.properties')));
        tick();
        expect(queued.size).toBe(0);
        expect(document.querySelector<HTMLElement>('.selection-toolbar')!.hidden).toBe(true);
        store.actions.openProperties(null);
        expect(queued.size).toBe(1);
    });
});

describe('NoteEditor', () => {
    const note = (text?: string) => shape('n', { kind: 'text', text });

    function editor(initial: readonly Drawing[], onDone = vi.fn()) {
        const r = setup(initial, (store, cell, host) => (
            <NoteEditor store={store} cell={cell} host={host} id="n" t={t} onDone={onDone} />
        ));
        const field = screen.getByRole('textbox', { name: t('drawing.noteText') });
        return { ...r, field: field as HTMLTextAreaElement, onDone };
    }

    it('Enter saves, Escape cancels', () => {
        const a = editor([note('cũ')]);
        expect(document.activeElement).toBe(a.field);
        expect(a.field.value).toBe('cũ');
        a.field.value = 'mới';
        fireEvent.input(a.field);
        // Shift+Enter xuống dòng, không lưu.
        fireEvent.keyDown(a.field, { key: 'Enter', shiftKey: true });
        expect(a.drawings.get('n')!.text).toBe('cũ');
        fireEvent.keyDown(a.field, { key: 'Enter' });
        expect(a.drawings.get('n')!.text).toBe('mới');
        expect(a.onDone).toHaveBeenCalledTimes(1);
        cleanup();

        const b = editor([note('cũ')]);
        b.field.value = 'bỏ';
        fireEvent.input(b.field);
        fireEvent.keyDown(b.field, { key: 'Escape' });
        fireEvent.blur(b.field);
        expect(b.drawings.get('n')!.text).toBe('cũ');
        expect(b.onDone).toHaveBeenCalledTimes(1);
    });

    it('Enter while the IME composes does not save', () => {
        const { field, drawings, onDone } = editor([note('cũ')]);
        field.value = 'mới';
        fireEvent.input(field);
        fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
        expect(drawings.get('n')!.text).toBe('cũ');
        expect(onDone).not.toHaveBeenCalled();
    });

    it("the placing tap's own mouse press does not take the field's focus", () => {
        const { field, host, drawings } = editor([note()]);
        // Sau lần chạm đặt ghi chú, trình duyệt gửi mousedown giả không có pointerdown mới.
        expect(fireEvent.mouseDown(host)).toBe(false);
        expect(document.activeElement).toBe(field);
        expect(drawings.get('n')).toBeDefined();
        // Một lần bấm thật (có pointerdown) thì lưu và để chuột đi tiếp.
        fireEvent.pointerDown(host);
        expect(fireEvent.mouseDown(host)).toBe(true);
    });

    it('a refused save still closes the editor', () => {
        const { field, drawings, onDone } = editor([note('cũ')]);
        // Tab khác khoá hình trong lúc gõ: engine từ chối đổi chữ của hình khoá.
        drawings.update = () => {
            throw new Error('locked');
        };
        field.value = 'mới';
        fireEvent.input(field);
        fireEvent.keyDown(field, { key: 'Enter' });
        expect(onDone).toHaveBeenCalledTimes(1);
    });

    it('a refused save says the text was not saved', () => {
        const notices = { push: vi.fn() };
        const r = setup([note('cũ')], (store, cell, host) => (
            <NoteEditor
                store={store}
                cell={cell}
                host={host}
                id="n"
                t={t}
                notices={notices}
                onDone={() => {}}
            />
        ));
        r.drawings.update = () => {
            throw new Error('locked');
        };
        const field = screen.getByRole('textbox') as HTMLTextAreaElement;
        field.value = 'mới';
        fireEvent.keyDown(field, { key: 'Enter' });
        expect(notices.push).toHaveBeenCalledWith('drawing.textNotSaved');
        cleanup();

        // Lưu được thì không báo gì.
        notices.push.mockClear();
        setup([note('cũ')], (store, cell, host) => (
            <NoteEditor
                store={store}
                cell={cell}
                host={host}
                id="n"
                t={t}
                notices={notices}
                onDone={() => {}}
            />
        ));
        const again = screen.getByRole('textbox') as HTMLTextAreaElement;
        again.value = 'mới';
        fireEvent.keyDown(again, { key: 'Enter' });
        expect(notices.push).not.toHaveBeenCalled();
    });

    it('follows its note while the chart pans or zooms under it', () => {
        const frames: FrameRequestCallback[] = [];
        vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
        vi.stubGlobal('cancelAnimationFrame', () => {});
        const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
        const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
        const { field, drawings } = editor([note('cũ')]);
        // Chữ cỡ 12: mép trái lùi 5px, giữa dòng cao 22px nằm trên neo nửa cỡ chữ.
        expect([field.style.left, field.style.top]).toEqual(['95px', '183px']);
        drawings.points = () => [{ x: 300, y: 100 }];
        frames.shift()!(0);
        expect([field.style.left, field.style.top]).toEqual(['295px', '83px']);
        expect(document.activeElement).toBe(field);
        width.mockRestore();
        height.mockRestore();
    });

    it('grows with its text where the browser has no field-sizing', () => {
        vi.stubGlobal('CSS', { supports: () => false });
        const { field } = editor([note('cũ')]);
        vi.spyOn(field, 'scrollHeight', 'get').mockReturnValue(48);
        field.value = 'một\nhai';
        fireEvent.input(field);
        expect(field.style.height).toBe('48px');
    });

    it('an empty new text note goes again', () => {
        const { field, drawings } = editor([note()]);
        fireEvent.keyDown(field, { key: 'Escape' });
        expect(drawings.get('n')).toBeUndefined();
    });

    it('Ctrl+Z inside the editor does not undo the chart', () => {
        const { field, drawings, store } = editor([note('cũ')]);
        drawings.edit(shape('x'));
        // Như listener phím của Terminal.
        const onKey = (e: KeyboardEvent) => {
            if (shortcutFor(e)?.id === 'undo' && store.actions.run('undo')) e.preventDefault();
        };
        document.addEventListener('keydown', onKey);
        try {
            const ev = fireEvent.keyDown(field, { key: 'z', ctrlKey: true });
            expect(ev).toBe(true);
            expect(drawings.get('x')).toBeDefined();
            expect(drawings.canUndo()).toBe(true);
        } finally {
            document.removeEventListener('keydown', onKey);
        }
    });

    it('a new empty text note asks for its text, a double-click on one too', () => {
        const drawings = fakeDrawings([note('có chữ'), shape('L', { kind: 'text', locked: true })]);
        const host = document.createElement('div');
        const open = vi.fn();
        const off = watchTextEdits(drawings, host, open);
        // Như engine: thêm hình (một lần báo) rồi chọn nó (lần báo sau).
        const place = (d: Drawing) => {
            drawings.edit(d);
            drawings.select(d.id);
        };
        place(shape('a'));
        place(shape('m', { kind: 'note', text: 'đã có chữ' }));
        expect(open).not.toHaveBeenCalled();
        place(shape('t', { kind: 'callout' }));
        expect(open).toHaveBeenCalledExactlyOnceWith('t');
        // Chọn lại sau đó không mở nữa: chỉ lần vừa đặt.
        drawings.select(null);
        drawings.select('t');
        expect(open).toHaveBeenCalledTimes(1);

        drawings.drawingAt = () => 'L';
        host.dispatchEvent(new MouseEvent('dblclick'));
        expect(open).toHaveBeenCalledTimes(1);
        drawings.drawingAt = () => 'n';
        host.dispatchEvent(new MouseEvent('dblclick'));
        expect(open).toHaveBeenLastCalledWith('n');
        off();
        host.dispatchEvent(new MouseEvent('dblclick'));
        expect(open).toHaveBeenCalledTimes(2);
    });

    it('a double-click on any other drawing, or a locked note, opens its properties', () => {
        const drawings = fakeDrawings([shape('a'), shape('L', { kind: 'text', locked: true })]);
        const host = document.createElement('div');
        const open = vi.fn();
        const properties = vi.fn();
        const off = watchTextEdits(drawings, host, open, properties);
        drawings.drawingAt = () => 'a';
        host.dispatchEvent(new MouseEvent('dblclick'));
        expect(properties).toHaveBeenLastCalledWith('a');
        drawings.drawingAt = () => 'L';
        host.dispatchEvent(new MouseEvent('dblclick'));
        expect(properties).toHaveBeenLastCalledWith('L');
        drawings.drawingAt = () => null;
        host.dispatchEvent(new MouseEvent('dblclick'));
        expect(properties).toHaveBeenCalledTimes(2);
        expect(open).not.toHaveBeenCalled();
        off();
    });
});
