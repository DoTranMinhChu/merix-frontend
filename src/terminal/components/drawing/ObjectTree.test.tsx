// @vitest-environment happy-dom
// Ca lấy từ broker_intelligence `test/object-tree.test.tsx` và `test/drawing-groups.test.tsx`
// (`750b1eb`), viết lại cho component MERIX với engine giả.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library';
import { Show, createSignal } from 'solid-js';
import type { Drawing } from '@merix/chart';
import type { ChartCell } from '../../chartCell';
import type { CellDrawings } from '../../drawings/bind';
import { fakeDrawings } from '../../drawings/fakeDrawings';
import { drawingLabel } from '../../drawings/label';
import { terminalT } from '../../i18n';
import { createDrawingStore } from '../../state/drawing';
import { createNotices } from '../../state/notices';
import { createWorkspaceStore } from '../../state/workspace';
import { DEFAULT_WORKSPACE } from '../../workspace/storage';
import { ObjectTree } from './ObjectTree';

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
        lineWidth: 1.5,
        lineStyle: 'solid',
        opacity: 1,
        fill: false,
        fontSize: 12,
    },
    locked: false,
    visible: true,
    ...extra,
});

/** Một ô sẵn sàng với các hình cho sẵn (phần tử cuối nằm trên cùng), cây gắn trong một `Show`. */
function setup(initial: readonly Drawing[]) {
    const drawings = fakeDrawings(initial);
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
    const [shown, setShown] = createSignal(true);
    let store!: ReturnType<typeof createDrawingStore>;
    render(() => {
        const workspace = createWorkspaceStore({
            initial: structuredClone(DEFAULT_WORKSPACE),
            storage: null,
            locale: 'vi',
        });
        store = createDrawingStore({ workspace, storage: null, notices: createNotices() });
        store.register(0, cell, binding);
        return (
            <Show when={shown()}>
                <ObjectTree store={store} t={t} locale="vi" timeframe="1D" />
            </Show>
        );
    });
    return { drawings, store, hide: () => setShown(false) };
}

const options = () => screen.getAllByRole('option');
const option = (name: string) => screen.getByRole('option', { name: new RegExp(name) });
const ids = () => options().map((o) => o.dataset.id);
const selected = () => options().filter((o) => o.getAttribute('aria-selected') === 'true');

describe('ObjectTree', () => {
    it('lists drawings top first with names', async () => {
        const a = shape('a', { name: 'Hỗ trợ' });
        const b = shape('b');
        setup([a, b]);
        await settle();
        const list = screen.getByRole('listbox', { name: t('objects.title') });
        expect(list.getAttribute('aria-multiselectable')).toBe('true');
        expect(ids()).toEqual(['b', 'a']);
        expect(options()[0]!.textContent).toContain(drawingLabel(b, 'vi'));
        expect(options()[1]!.textContent).toContain('Hỗ trợ');
        // Chỉ một hàng nằm trong thứ tự Tab (roving tabindex).
        expect(options().map((o) => o.tabIndex)).toEqual([0, -1]);
    });

    it('shows the empty text with no drawings', async () => {
        setup([]);
        await settle();
        expect(screen.queryByRole('option')).toBeNull();
        expect(screen.getByText(t('objects.empty'))).toBeTruthy();
    });

    it('click, ctrl-click and shift-click select', async () => {
        const s = setup([shape('a'), shape('b'), shape('c'), shape('d')]);
        await settle();
        // Hàng: d, c, b, a.
        fireEvent.click(options()[1]!);
        await settle();
        expect(s.drawings.selectedIds()).toEqual(['c']);
        expect(selected().map((o) => o.dataset.id)).toEqual(['c']);

        fireEvent.click(options()[3]!, { ctrlKey: true });
        await settle();
        expect([...s.drawings.selectedIds()].sort()).toEqual(['a', 'c']);
        fireEvent.click(options()[1]!, { metaKey: true });
        await settle();
        expect(s.drawings.selectedIds()).toEqual(['a']);

        // Shift: từ hình chọn sau cùng (a) tới d, theo thứ tự danh sách.
        fireEvent.click(options()[0]!, { shiftKey: true });
        await settle();
        expect(selected().map((o) => o.dataset.id)).toEqual(['d', 'c', 'b', 'a']);

        // Space thêm bớt hàng đang có tiêu điểm.
        fireEvent.click(options()[0]!);
        await settle();
        fireEvent.keyDown(options()[2]!, { key: ' ' });
        await settle();
        expect(selected().map((o) => o.dataset.id)).toEqual(['d', 'b']);
    });

    it('group rows gather members and ungroup', async () => {
        const s = setup([
            shape('a', { groupId: 'g-1' }),
            shape('c'),
            shape('b', { groupId: 'g-1' }),
        ]);
        await settle();
        // Hàng tiêu đề nằm ở chỗ của thành viên trên cùng, mọi thành viên ngay dưới nó.
        expect(ids()).toEqual(['group:g-1', 'b', 'a', 'c']);
        const head = option(t('objects.group', { count: 2 }).replace(/[()]/g, '\\$&'));
        expect(head.dataset.id).toBe('group:g-1');

        fireEvent.click(head);
        await settle();
        expect([...s.drawings.selectedIds()].sort()).toEqual(['a', 'b']);
        expect(head.getAttribute('aria-selected')).toBe('true');

        fireEvent.click(within(head).getByRole('button', { name: t('menu.ungroup') }));
        await settle();
        expect(s.drawings.all().some((d) => d.groupId !== undefined)).toBe(false);
        expect(ids()).toEqual(['b', 'c', 'a']);
    });

    it('rename with F2, Enter saves, Escape cancels', async () => {
        const s = setup([shape('a'), shape('b', { locked: true })]);
        await settle();
        const row = options()[1]!;
        row.focus();
        fireEvent.keyDown(row, { key: 'F2' });
        const field = screen.getByRole('textbox', { name: t('objects.renameField') });
        expect(document.activeElement).toBe(field);
        // Ô bắt đầu từ tên riêng (chưa có), nhãn tự sinh chỉ là gợi ý.
        expect((field as HTMLInputElement).value).toBe('');
        expect(field.getAttribute('placeholder')).toBe(drawingLabel(shape('a'), 'vi'));
        fireEvent.input(field, { target: { value: 'Kháng cự' } });
        fireEvent.keyDown(field, { key: 'Enter' });
        await settle();
        expect(s.drawings.get('a')!.name).toBe('Kháng cự');
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(document.activeElement).toBe(option('Kháng cự'));

        fireEvent.keyDown(option('Kháng cự'), { key: 'F2' });
        const again = screen.getByRole('textbox');
        fireEvent.input(again, { target: { value: 'Khác' } });
        const esc = new KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
        });
        again.dispatchEvent(esc);
        // Esc thuộc ô nhập: ngăn kéo của thanh bên không đóng theo.
        expect(esc.defaultPrevented).toBe(true);
        await settle();
        expect(s.drawings.get('a')!.name).toBe('Kháng cự');
        expect(document.activeElement).toBe(option('Kháng cự'));

        // Hình khoá vẫn đổi tên được: khoá giữ hình dạng, không giữ tên (như `update` của engine).
        const locked = options()[0]!;
        fireEvent.keyDown(locked, { key: 'F2' });
        const third = screen.getByRole('textbox');
        fireEvent.input(third, { target: { value: 'Đỉnh' } });
        fireEvent.keyDown(third, { key: 'Enter' });
        await settle();
        expect(s.drawings.get('b')!.name).toBe('Đỉnh');
    });

    it('Delete removes and focus moves to the next row', async () => {
        const s = setup([shape('a'), shape('b'), shape('c', { locked: true })]);
        await settle();
        // Hàng: c (khoá), b, a.
        options()[1]!.focus();
        fireEvent.keyDown(options()[1]!, { key: 'Delete' });
        await settle();
        expect(s.drawings.all().map((d) => d.id)).toEqual(['a', 'c']);
        expect((document.activeElement as HTMLElement).dataset.id).toBe('a');

        // Hàng cuối: tiêu điểm lùi lên hàng trước.
        fireEvent.keyDown(document.activeElement!, { key: 'Delete' });
        await settle();
        expect(ids()).toEqual(['c']);
        expect((document.activeElement as HTMLElement).dataset.id).toBe('c');

        // Hình khoá: nút xoá tắt, phím Delete không làm gì.
        const remove = within(options()[0]!).getByRole('button', {
            name: new RegExp(t('objects.remove')),
        }) as HTMLButtonElement;
        expect(remove.disabled).toBe(true);
        fireEvent.keyDown(options()[0]!, { key: 'Delete' });
        await settle();
        expect(ids()).toEqual(['c']);
    });

    it('Alt+arrows reorder and keep focus', async () => {
        const s = setup([shape('a'), shape('b'), shape('c')]);
        await settle();
        const a = options()[2]!;
        a.focus();
        fireEvent.keyDown(a, { key: 'ArrowUp', altKey: true });
        await settle();
        await settle();
        expect(ids()).toEqual(['a', 'c', 'b']);
        expect(document.activeElement).toBe(a);
        fireEvent.keyDown(a, { key: 'ArrowDown', altKey: true });
        await settle();
        await settle();
        expect(s.drawings.all()[0]!.id).toBe('a');
        expect(document.activeElement).toBe(a);
        // ↑/↓ không Alt chỉ dời tiêu điểm.
        fireEvent.keyDown(a, { key: 'ArrowUp' });
        expect((document.activeElement as HTMLElement).dataset.id).toBe('b');
    });

    it('lock and hide buttons report aria-pressed', async () => {
        const s = setup([shape('a')]);
        await settle();
        const row = options()[0]!;
        const lock = within(row).getByRole('button', { name: new RegExp(t('objects.lock')) });
        const hide = within(row).getByRole('button', { name: new RegExp(t('objects.hide')) });
        expect(lock.getAttribute('aria-pressed')).toBe('false');
        expect(hide.getAttribute('aria-pressed')).toBe('false');
        fireEvent.click(lock);
        fireEvent.click(hide);
        await settle();
        expect(lock.getAttribute('aria-pressed')).toBe('true');
        expect(hide.getAttribute('aria-pressed')).toBe('true');
        expect(s.drawings.get('a')).toMatchObject({ locked: true, visible: false });
        // Bấm nút trong hàng không đổi lựa chọn.
        expect(s.drawings.selectedIds()).toEqual([]);
    });

    it('hover highlights on the chart', async () => {
        const s = setup([shape('a'), shape('b')]);
        await settle();
        fireEvent.pointerEnter(options()[0]!);
        expect(s.drawings.highlightedId()).toBe('b');
        fireEvent.pointerLeave(options()[0]!);
        expect(s.drawings.highlightedId()).toBeNull();
        fireEvent.focus(options()[1]!);
        expect(s.drawings.highlightedId()).toBe('a');
        // Cây bị gỡ khi hàng còn dưới con trỏ: không để hình sáng mãi.
        s.hide();
        expect(s.drawings.highlightedId()).toBeNull();
    });

    it('elsewhere rows are marked', async () => {
        setup([shape('a', { timeframes: ['1W'] }), shape('b', { timeframes: ['1D'] }), shape('c')]);
        await settle();
        const [c, b, a] = options();
        expect(a!.classList.contains('is-elsewhere')).toBe(true);
        expect(a!.getAttribute('aria-description')).toBe(t('objects.otherTimeframe'));
        for (const row of [b!, c!]) {
            expect(row.classList.contains('is-elsewhere')).toBe(false);
            expect(row.hasAttribute('aria-description')).toBe(false);
        }
    });
});
