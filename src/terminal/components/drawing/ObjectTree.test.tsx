// @vitest-environment happy-dom
// Ca lấy từ broker_intelligence `test/object-tree.test.tsx` và `test/drawing-groups.test.tsx`
// (`750b1eb`), viết lại cho component MERIX với engine giả.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library';
import { Show, createSignal } from 'solid-js';
import type { Drawing } from '@merix/chart';
import type { ChartCell } from '../../chartCell';
import type { CellDrawings, CellDrawingState } from '../../drawings/bind';
import { fakeDrawings } from '../../drawings/fakeDrawings';
import { drawingLabel } from '../../drawings/label';
import type { FailureReason } from '../../formula/protocol';
import { terminalT } from '../../i18n';
import { fakeUserHost, ready } from '../../indicators/fakeUserHost';
import type { IndicatorInstance } from '../../indicators/instance';
import { setUserHost } from '../../indicators/user';
import { createDrawingStore } from '../../state/drawing';
import { createNotices } from '../../state/notices';
import { createWorkspaceStore } from '../../state/workspace';
import { DEFAULT_WORKSPACE, type CompareEntry } from '../../workspace/storage';
import { ObjectTree, type ObjectTreeProps } from './ObjectTree';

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
function setup(
    initial: readonly Drawing[],
    state: CellDrawingState = 'ready',
    indicators?: ObjectTreeProps['indicators'],
    compare?: ObjectTreeProps['compare'],
) {
    const drawings = fakeDrawings(initial);
    let current = state;
    const listeners = new Set<(s: CellDrawingState) => void>();
    const binding: CellDrawings = {
        state: () => current,
        onState(cb) {
            listeners.add(cb);
            return () => void listeners.delete(cb);
        },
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
    const [timeframe, setTimeframe] = createSignal('1D');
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
                <ObjectTree
                    store={store}
                    t={t}
                    locale="vi"
                    timeframe={timeframe()}
                    indicators={indicators}
                    compare={compare}
                />
            </Show>
        );
    });
    const setState = (next: CellDrawingState) => {
        current = next;
        for (const cb of listeners) cb(next);
    };
    return { drawings, store, setState, setTimeframe, hide: () => setShown(false) };
}

// Hàng của treegrid hình vẽ (danh sách chỉ báo là `list`, không có `row`).
const options = () => screen.getAllByRole('row');
// Tên chính xác: tên của hàng không được gộp nhãn các nút trong hàng.
const option = (name: string) => screen.getByRole('row', { name });
const ids = () => options().map((o) => o.dataset.id);
const selected = () => options().filter((o) => o.getAttribute('aria-selected') === 'true');

describe('ObjectTree indicators', () => {
    /** Khối lượng và SMA 20 (ẩn) của ô; gỡ thì danh sách bớt như store thật. */
    function withIndicators() {
        const [list, setList] = createSignal<readonly IndicatorInstance[]>([
            { id: 'volume:a', defId: 'volume' },
            { id: 'sma:b', defId: 'sma', hidden: true },
        ]);
        const calls = {
            onToggle: vi.fn(),
            onSettings: vi.fn(),
            onRemove: vi.fn((id: string) => setList((now) => now.filter((i) => i.id !== id))),
        };
        return {
            calls,
            indicators: {
                get list() {
                    return list();
                },
                locale: 'vi' as const,
                ...calls,
            },
        };
    }
    const indicatorList = () => screen.getByRole('list', { name: t('objects.indicators') });

    it('indicators are listed above drawings with hide, settings and remove', async () => {
        const { calls, indicators } = withIndicators();
        setup([shape('a')], 'ready', indicators);
        await settle();
        const list = indicatorList();
        const listbox = screen.getByRole('treegrid');
        expect(list.compareDocumentPosition(listbox) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
        const rows = within(list).getAllByRole('listitem');
        expect(rows.map((r) => r.querySelector('.object-name')?.textContent)).toEqual([
            t('indicator.volume'),
            'SMA 20',
        ]);
        // Khối lượng không có cài đặt (như chú giải); dòng ẩn nói "Hiện" và đánh dấu nút.
        expect(
            within(rows[0]!).queryByRole('button', { name: `${t('legend.settings')} Khối lượng` }),
        ).toBeNull();
        // Như chú giải: tên nói việc sẽ làm, không kèm `aria-pressed` (kẻo đọc "Hiện…, đã nhấn").
        const show = within(list).getByRole('button', { name: `${t('legend.show')} SMA 20` });
        expect(show.hasAttribute('aria-pressed')).toBe(false);
        expect(
            within(list)
                .getByRole('button', { name: `${t('legend.hide')} ${t('indicator.volume')}` })
                .hasAttribute('aria-pressed'),
        ).toBe(false);
        // Vai danh sách tường minh; hình vẽ có tiêu đề riêng ngay sau mục chỉ báo.
        expect(list.getAttribute('role')).toBe('list');
        const headings = screen.getAllByRole('heading', { level: 3 });
        expect(headings.map((h) => h.textContent)).toEqual([
            t('objects.indicators'),
            t('objects.drawings'),
        ]);
        expect(
            headings[1]!.compareDocumentPosition(listbox) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        fireEvent.click(show);
        expect(calls.onToggle).toHaveBeenCalledWith('sma:b');
        const gear = within(list).getByRole('button', { name: `${t('legend.settings')} SMA 20` });
        fireEvent.click(gear);
        expect(calls.onSettings).toHaveBeenCalledWith('sma:b', gear);

        // Gỡ: tiêu điểm sang dòng còn lại, không rơi xuống trang.
        const remove = within(list).getByRole('button', { name: `${t('legend.remove')} SMA 20` });
        remove.focus();
        fireEvent.click(remove);
        expect(calls.onRemove).toHaveBeenCalledWith('sma:b');
        await settle();
        expect(document.activeElement).toBe(
            within(list).getByRole('button', { name: `${t('legend.remove')} Khối lượng` }),
        );
        // Hết chỉ báo thì không còn mục.
        fireEvent.click(document.activeElement!);
        await settle();
        expect(screen.queryByRole('list', { name: t('objects.indicators') })).toBeNull();
        expect(document.activeElement).toBe(option(drawingLabel(shape('a'), 'vi')));
    });

    it('the drawing grid holds no indicator rows', async () => {
        const { indicators } = withIndicators();
        setup([shape('a')], 'ready', indicators);
        await settle();
        expect(ids()).toEqual(['a']);
        expect(within(screen.getByRole('treegrid')).queryByText('SMA 20')).toBeNull();
        // Không có hình: chỉ báo vẫn được liệt kê.
        cleanup();
        setup([], 'ready', withIndicators().indicators);
        await settle();
        expect(screen.queryByRole('treegrid')).toBeNull();
        expect(within(indicatorList()).getAllByRole('listitem')).toHaveLength(2);
    });

    it('a user indicator that cannot be loaded says why on its row', async () => {
        setUserHost(
            fakeUserHost({
                'lib:42': { state: 'failed', rev: 1, name: 'Của An', reason: 'removed' },
                'lib:43': ready({ name: 'Của Bình' }),
            }).host,
        );
        try {
            const { calls } = withIndicators();
            const list: IndicatorInstance[] = [
                { id: 'lib:42:a', defId: 'lib:42' },
                { id: 'lib:43:a', defId: 'lib:43' },
            ];
            setup([], 'ready', { list, locale: 'vi', ...calls });
            await settle();
            const [broken, fine] = within(indicatorList()).getAllByRole('listitem');
            expect(broken!.title).toBe('đã bị gỡ khỏi MERIX');
            expect(broken!.classList.contains('is-hidden')).toBe(true);
            const remove = within(broken!).getByRole('button', { name: 'Gỡ bỏ Của An' });
            expect(remove.getAttribute('aria-description')).toBe('đã bị gỡ khỏi MERIX');
            expect(fine!.title).toBe('');
            expect(fine!.classList.contains('is-hidden')).toBe(false);
        } finally {
            setUserHost(null);
        }
    });

    it('a user indicator stopped while running says why too', async () => {
        setUserHost(fakeUserHost({ 'custom:a': ready({ name: 'Của tôi' }) }).host);
        try {
            const { calls } = withIndicators();
            const [failure, setFailure] = createSignal<FailureReason | null>(null);
            setup([], 'ready', {
                list: [{ id: 'custom:a:1', defId: 'custom:a' }],
                locale: 'vi',
                get readings() {
                    return [{ id: 'custom:a:1', failure: failure() }];
                },
                ...calls,
            });
            await settle();
            const row = within(indicatorList()).getByRole('listitem');
            expect(row.title).toBe('');
            for (const reason of ['timeout', 'budget', 'crashed'] as const) {
                setFailure(reason);
                expect(row.title).toBe(t(`legend.user.${reason}`));
                expect(row.classList.contains('is-hidden')).toBe(true);
            }
            expect(row.querySelector('bdi')!.textContent).toBe('Của tôi');
        } finally {
            setUserHost(null);
        }
    });

    it('no indicators, no section', async () => {
        setup([shape('a')]);
        await settle();
        expect(screen.queryByRole('list', { name: t('objects.indicators') })).toBeNull();
        // Không có mục chỉ báo thì cũng không cần tiêu đề "Hình vẽ".
        expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
    });
});

describe('ObjectTree comparisons', () => {
    it('the compare group has one row per symbol with an eye and remove', async () => {
        const compare = {
            symbol: 'FPT',
            list: [{ symbol: 'HPG' }, { symbol: 'VCB', hidden: true as const }],
            onToggle: vi.fn(),
            onRemove: vi.fn(),
        };
        setup([shape('a')], 'ready', undefined, compare);
        await settle();
        const list = screen.getByRole('list', { name: t('compare.title') });
        const rows = within(list).getAllByRole('listitem');
        expect(rows.map((r) => r.querySelector('.object-name')?.textContent)).toEqual([
            'HPG',
            'VCB',
        ]);
        expect(rows[1]!.classList.contains('is-hidden')).toBe(true);
        fireEvent.click(within(list).getByRole('button', { name: `${t('legend.show')} VCB` }));
        expect(compare.onToggle).toHaveBeenCalledWith('VCB');
        fireEvent.click(
            within(list).getByRole('button', { name: t('compare.remove', { symbol: 'HPG' }) }),
        );
        expect(compare.onRemove).toHaveBeenCalledWith('HPG');
        // Có mục so sánh thì hình vẽ có tiêu đề riêng.
        expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
            t('compare.title'),
            t('objects.drawings'),
        ]);
    });

    it('no comparisons, no group', async () => {
        setup([shape('a')], 'ready', undefined, {
            symbol: 'FPT',
            list: [],
            onToggle: vi.fn(),
            onRemove: vi.fn(),
        });
        await settle();
        expect(screen.queryByRole('list', { name: t('compare.title') })).toBeNull();
    });

    /** Danh sách như store: ẩn hiện thay mục bằng đối tượng mới, gỡ thì bớt. */
    function liveCompare(symbols: string[]) {
        const [list, setList] = createSignal<readonly CompareEntry[]>(
            symbols.map((symbol) => ({ symbol })),
        );
        return {
            symbol: 'FPT',
            get list() {
                return list();
            },
            onToggle: (symbol: string) =>
                setList((all) =>
                    all.map((each) =>
                        each.symbol !== symbol
                            ? each
                            : each.hidden
                              ? { symbol }
                              : { symbol, hidden: true as const },
                    ),
                ),
            onRemove: (symbol: string) =>
                setList((all) => all.filter((each) => each.symbol !== symbol)),
        };
    }

    it('toggling keeps focus on the eye; removing moves it to the next remove button, then the drawings', async () => {
        setup([shape('a')], 'ready', undefined, liveCompare(['HPG', 'VCB', 'SSI']));
        await settle();
        const button = (name: string) => screen.getByRole('button', { name });
        const remove = (symbol: string) => t('compare.remove', { symbol });
        button(`${t('legend.hide')} VCB`).focus();
        fireEvent.click(document.activeElement!);
        await settle();
        expect(document.activeElement).toBe(button(`${t('legend.show')} VCB`));
        // Gỡ dòng giữa: sang nút gỡ của dòng sau.
        button(remove('VCB')).focus();
        fireEvent.click(document.activeElement!);
        await settle();
        expect(document.activeElement).toBe(button(remove('SSI')));
        // Gỡ dòng cuối: sang nút gỡ của dòng trước.
        fireEvent.click(document.activeElement!);
        await settle();
        expect(document.activeElement).toBe(button(remove('HPG')));
        // Hết mã: sang hàng hình vẽ.
        fireEvent.click(document.activeElement!);
        await settle();
        expect(document.activeElement).toBe(option(drawingLabel(shape('a'), 'vi')));
    });

    it("an entry equal to the chart's symbol is dimmed and says it is not drawn", async () => {
        setup([], 'ready', undefined, {
            symbol: 'FPT',
            list: [{ symbol: 'FPT' }, { symbol: 'HPG' }],
            onToggle: vi.fn(),
            onRemove: vi.fn(),
        });
        await settle();
        const rows = within(screen.getByRole('list', { name: t('compare.title') })).getAllByRole(
            'listitem',
        );
        expect(rows[0]!.classList.contains('is-hidden')).toBe(true);
        expect(rows[0]!.title).toBe(t('compare.notDrawn'));
        expect(rows[1]!.classList.contains('is-hidden')).toBe(false);
        expect(rows[1]!.title).toBe('');
        // Bàn phím và trình đọc màn hình nghe lý do trên chính các nút của hàng.
        for (const button of within(rows[0]!).getAllByRole('button'))
            expect(button.getAttribute('aria-description')).toBe(t('compare.notDrawn'));
        for (const button of within(rows[1]!).getAllByRole('button'))
            expect(button.hasAttribute('aria-description')).toBe(false);
    });
});

describe('ObjectTree', () => {
    it('lists drawings top first with names', async () => {
        const a = shape('a', { name: 'Hỗ trợ' });
        const b = shape('b');
        setup([a, b]);
        await settle();
        const list = screen.getByRole('treegrid', { name: t('objects.title') });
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
        expect(screen.queryByRole('row')).toBeNull();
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

        // Shift: từ hàng neo (lần bấm Cmd sau cùng, c) tới d, theo thứ tự danh sách.
        fireEvent.click(options()[0]!, { shiftKey: true });
        await settle();
        expect(selected().map((o) => o.dataset.id)).toEqual(['d', 'c']);
        // Neo đứng yên qua các lần Shift.
        fireEvent.click(options()[3]!, { shiftKey: true });
        await settle();
        expect(selected().map((o) => o.dataset.id)).toEqual(['c', 'b', 'a']);

        // Space thêm bớt hàng đang có tiêu điểm.
        fireEvent.click(options()[0]!);
        await settle();
        fireEvent.keyDown(options()[2]!, { key: ' ' });
        await settle();
        expect(selected().map((o) => o.dataset.id)).toEqual(['d', 'b']);
    });

    it('shift-click follows the order shown and keeps groups whole', async () => {
        // Thứ tự vẽ từ dưới lên: x, a(g1), c, b(g1), y. Hiện: y, [Nhóm], b, a, c, x.
        const s = setup([
            shape('x'),
            shape('a', { groupId: 'g1' }),
            shape('c'),
            shape('b', { groupId: 'g1' }),
            shape('y'),
        ]);
        await settle();
        expect(ids()).toEqual(['y', 'group:g1', 'b', 'a', 'c', 'x']);
        const row = (id: string) => options().find((o) => o.dataset.id === id)!;
        const shown = () => selected().map((o) => o.dataset.id);

        fireEvent.click(row('y'));
        fireEvent.click(row('a'), { shiftKey: true });
        await settle();
        // Không có c, dù trong thứ tự vẽ c nằm giữa b và a.
        expect(shown()).toEqual(['y', 'group:g1', 'b', 'a']);
        expect([...s.drawings.selectedIds()].sort()).toEqual(['a', 'b', 'y']);

        // Dải chạm một thành viên thì lấy cả nhóm, không tách a khỏi b.
        fireEvent.click(row('c'));
        fireEvent.click(row('x'), { shiftKey: true });
        await settle();
        expect(shown()).toEqual(['c', 'x']);
        fireEvent.click(row('a'), { shiftKey: true });
        await settle();
        expect(shown()).toEqual(['group:g1', 'b', 'a', 'c']);

        // Shift+bấm hàng tiêu đề cũng là một dải.
        fireEvent.click(row('x'));
        fireEvent.click(row('group:g1'), { shiftKey: true });
        await settle();
        expect(shown()).toEqual(['group:g1', 'b', 'a', 'c', 'x']);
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
        const head = option(t('objects.group', { count: 2 }));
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

    it('rows are treegrid rows with no button inside an option, and ←/→ reach the buttons', async () => {
        setup([
            shape('a', { groupId: 'g1', locked: true }),
            shape('b', { groupId: 'g1' }),
            shape('c'),
        ]);
        await settle();
        expect(screen.queryByRole('option')).toBeNull();
        expect(options().map((o) => o.getAttribute('aria-level'))).toEqual(['1', '1', '2', '2']);
        for (const row of options())
            expect(within(row).getAllByRole('gridcell').length).toBeGreaterThanOrEqual(2);
        // Hàng khoá: nút xoá tắt, ← → bỏ qua nó.
        const row = options().find((o) => o.dataset.id === 'a')!;
        row.focus();
        fireEvent.keyDown(row, { key: 'ArrowRight' });
        const lock = within(row).getByRole('button', { name: new RegExp(t('objects.lock')) });
        expect(document.activeElement).toBe(lock);
        fireEvent.keyDown(lock, { key: 'ArrowRight' });
        const hide = within(row).getByRole('button', { name: new RegExp(t('objects.hide')) });
        expect(document.activeElement).toBe(hide);
        fireEvent.keyDown(hide, { key: 'ArrowRight' });
        expect(document.activeElement).toBe(hide);
        fireEvent.keyDown(hide, { key: 'ArrowLeft' });
        fireEvent.keyDown(lock, { key: 'ArrowLeft' });
        expect(document.activeElement).toBe(row);
    });

    it('the grid is one tab stop: buttons stay out of the Tab order', async () => {
        setup([shape('a'), shape('b')]);
        await settle();
        const grid = screen.getByRole('treegrid');
        const stops = () => [...grid.querySelectorAll<HTMLElement>('[tabindex="0"]')];
        expect(
            within(grid)
                .getAllByRole('button')
                .every((b) => b.tabIndex === -1),
        ).toBe(true);
        expect(stops().map((s) => s.dataset.id)).toEqual(['b']);
        const row = options().find((o) => o.dataset.id === 'b')!;
        row.focus();
        fireEvent.keyDown(row, { key: 'ArrowRight' });
        // Đang ở nút: hàng cũng rời thứ tự Tab, Shift+Tab ra khỏi cây chứ không về hàng.
        expect(document.activeElement?.classList.contains('row-button')).toBe(true);
        expect(stops()).toEqual([]);
        (document.activeElement as HTMLElement).blur();
        expect(stops()).toEqual([row]);
    });

    it('a focused button that vanishes or turns off never strands the tab stop', async () => {
        const { setState } = setup([shape('a'), shape('b'), shape('c')]);
        await settle();
        const grid = screen.getByRole('treegrid');
        const stops = () => [...grid.querySelectorAll<HTMLElement>('[tabindex="0"]')];
        // Xoá bằng bàn phím từ nút xoá: nút có tiêu điểm biến mất cùng hàng của nó.
        const middle = options().find((o) => o.dataset.id === 'b')!;
        const remove = within(middle).getByRole('button', {
            name: new RegExp(t('objects.remove')),
        });
        remove.focus();
        fireEvent.click(remove);
        await settle();
        await settle();
        expect(ids()).toEqual(['c', 'a']);
        expect(stops()).toHaveLength(1);
        expect(stops()[0]!.getAttribute('role')).toBe('row');
        // Nút có tiêu điểm bị tắt (ô đang tải lại): cây vẫn có đúng một điểm dừng Tab.
        const hide = within(options()[0]!).getByRole<HTMLButtonElement>('button', {
            name: new RegExp(t('objects.hide')),
        });
        hide.focus();
        expect(stops()).toEqual([]);
        setState('loading');
        await settle();
        expect(hide.disabled).toBe(true);
        expect(stops()).toHaveLength(1);
    });

    it('a lock from outside the tree that turns off the focused delete button keeps the tab stop', async () => {
        const { store } = setup([shape('a'), shape('b')]);
        await settle();
        const grid = screen.getByRole('treegrid');
        const stops = () => [...grid.querySelectorAll<HTMLElement>('[tabindex="0"]')];
        const row = options().find((o) => o.dataset.id === 'a')!;
        const remove = within(row).getByRole<HTMLButtonElement>('button', {
            name: new RegExp(t('objects.remove')),
        });
        remove.focus();
        expect(stops()).toEqual([]);
        // Khoá từ biểu đồ (hay hoàn tác), không qua nút khoá của cây: hàng và trạng thái ô không đổi.
        store.actions.update('a', { locked: true });
        await settle();
        await settle();
        expect(remove.disabled).toBe(true);
        expect(stops()).toHaveLength(1);
    });

    it('↑/↓ on a row button move to the row above or below', async () => {
        setup([shape('a'), shape('b'), shape('c')]);
        await settle();
        const middle = options().find((o) => o.dataset.id === 'b')!;
        const hide = within(middle).getByRole('button', { name: new RegExp(t('objects.hide')) });
        hide.focus();
        fireEvent.keyDown(hide, { key: 'ArrowDown' });
        expect((document.activeElement as HTMLElement).dataset.id).toBe('a');
        const lock = within(middle).getByRole('button', { name: new RegExp(t('objects.lock')) });
        lock.focus();
        fireEvent.keyDown(lock, { key: 'ArrowUp' });
        expect((document.activeElement as HTMLElement).dataset.id).toBe('c');
    });

    it('a group row expands and collapses with Enter, ←/→ and its chevron', async () => {
        const { store } = setup([
            shape('a', { groupId: 'g1' }),
            shape('b', { groupId: 'g1' }),
            shape('c'),
        ]);
        await settle();
        const head = option(t('objects.group', { count: 2 }));
        expect(head.getAttribute('aria-expanded')).toBe('true');
        expect(
            options()
                .find((o) => o.dataset.id === 'c')!
                .hasAttribute('aria-expanded'),
        ).toBe(false);
        head.focus();
        fireEvent.keyDown(head, { key: 'Enter' });
        expect(head.getAttribute('aria-expanded')).toBe('false');
        expect(ids()).toEqual(['c', 'group:g1']);
        // Thu gọn rồi thì ↓ bỏ qua thành viên.
        fireEvent.keyDown(head, { key: 'ArrowUp' });
        expect((document.activeElement as HTMLElement).dataset.id).toBe('c');
        head.focus();
        fireEvent.keyDown(head, { key: 'ArrowRight' });
        expect(ids()).toEqual(['c', 'group:g1', 'b', 'a']);
        expect(document.activeElement).toBe(head);
        // ← trên thành viên về hàng nhóm; ← trên hàng nhóm đang mở thì thu gọn.
        const member = options().find((o) => o.dataset.id === 'a')!;
        member.focus();
        fireEvent.keyDown(member, { key: 'ArrowLeft' });
        expect(document.activeElement).toBe(head);
        fireEvent.keyDown(head, { key: 'ArrowLeft' });
        expect(ids()).toEqual(['c', 'group:g1']);
        // Mũi tên trước tên: mở lại mà không đổi lựa chọn.
        fireEvent.click(head.querySelector('.object-chevron')!);
        expect(head.getAttribute('aria-expanded')).toBe('true');
        expect(ids()).toEqual(['c', 'group:g1', 'b', 'a']);
        expect(store.view.selectedIds).toEqual([]);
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
        const s = setup([
            shape('a', { timeframes: ['1W'] }),
            shape('b', { timeframes: ['1D'] }),
            shape('c'),
        ]);
        await settle();
        const [c, b, a] = options();
        expect(a!.classList.contains('is-elsewhere')).toBe(true);
        expect(a!.getAttribute('aria-description')).toBe(t('objects.otherTimeframe'));
        for (const row of [b!, c!]) {
            expect(row.classList.contains('is-elsewhere')).toBe(false);
            expect(row.hasAttribute('aria-description')).toBe(false);
        }
        // Đổi khung của ô: dấu đi theo ngay, không cần store làm mới.
        s.setTimeframe('1W');
        expect(a!.classList.contains('is-elsewhere')).toBe(false);
        expect(b!.classList.contains('is-elsewhere')).toBe(true);
    });

    it('row names are the drawing names only', async () => {
        setup([shape('a', { name: 'Hỗ trợ', groupId: 'g1' }), shape('b', { groupId: 'g1' })]);
        await settle();
        expect(option('Hỗ trợ').dataset.id).toBe('a');
        expect(option(drawingLabel(shape('b'), 'vi')).dataset.id).toBe('b');
        expect(option(t('objects.group', { count: 2 })).dataset.id).toBe('group:g1');
        // Tên đặt thẳng trên hàng: không tính từ nội dung (gồm nhãn các nút "Khoá …", "Xoá …").
        expect(options().map((o) => o.getAttribute('aria-label'))).toEqual([
            t('objects.group', { count: 2 }),
            drawingLabel(shape('b'), 'vi'),
            'Hỗ trợ',
        ]);
    });

    it('the delete button moves focus to the next row, the last row to the empty text', async () => {
        setup([shape('a', { name: 'A' }), shape('b', { name: 'B' })]);
        await settle();
        // Phím Tab tới nút xoá của hàng đang giữ tiêu điểm rồi bấm.
        option('B').focus();
        within(option('B'))
            .getByRole('button', { name: `${t('objects.remove')} B` })
            .click();
        await settle();
        expect(document.activeElement).toBe(option('A'));
        within(option('A'))
            .getByRole('button', { name: `${t('objects.remove')} A` })
            .click();
        await settle();
        const empty = screen.getByText(t('objects.empty'));
        expect(document.activeElement).toBe(empty);
    });

    it('ungroup focuses the first member; an emptied group gives focus to the row above', async () => {
        // Hiện: [Nhóm g2], q, p, x, y, [Nhóm g], b.
        setup([
            shape('b', { name: 'B', groupId: 'g' }),
            shape('y', { name: 'Y' }),
            shape('x', { name: 'X' }),
            shape('p', { name: 'P', groupId: 'g2' }),
            shape('q', { name: 'Q', groupId: 'g2' }),
        ]);
        await settle();
        expect(ids()).toEqual(['group:g2', 'q', 'p', 'x', 'y', 'group:g', 'b']);
        within(options()[0]!)
            .getByRole('button', { name: t('menu.ungroup') })
            .click();
        await settle();
        expect(ids()).toEqual(['q', 'p', 'x', 'y', 'group:g', 'b']);
        expect((document.activeElement as HTMLElement).dataset.id).toBe('q');

        // Xoá thành viên cuối của nhóm g: hàng tiêu đề cũng mất, tiêu điểm lên y chứ không về đầu.
        option('B').focus();
        fireEvent.keyDown(option('B'), { key: 'Delete' });
        await settle();
        expect((document.activeElement as HTMLElement).dataset.id).toBe('y');
    });

    it('Home and End go to the first and last rows', async () => {
        setup([shape('a'), shape('b'), shape('c')]);
        await settle();
        options()[1]!.focus();
        fireEvent.keyDown(options()[1]!, { key: 'End' });
        expect((document.activeElement as HTMLElement).dataset.id).toBe('a');
        fireEvent.keyDown(document.activeElement!, { key: 'Home' });
        expect((document.activeElement as HTMLElement).dataset.id).toBe('c');
    });

    it('a cell that is not ready turns the row controls off and F2 opens nothing', async () => {
        const s = setup([shape('a')], 'loading');
        await settle();
        const row = options()[0]!;
        for (const button of within(row).getAllByRole('button'))
            expect((button as HTMLButtonElement).disabled).toBe(true);
        fireEvent.keyDown(row, { key: 'F2' });
        expect(screen.queryByRole('textbox')).toBeNull();
        s.setState('ready');
        await settle();
        expect(
            within(row)
                .getAllByRole('button')
                .some((b) => (b as HTMLButtonElement).disabled),
        ).toBe(false);
    });

    it('a click in the rename field does not select the row', async () => {
        const s = setup([shape('a', { name: 'A' }), shape('b', { name: 'B' })]);
        await settle();
        fireEvent.click(option('B'));
        await settle();
        fireEvent.keyDown(option('A'), { key: 'F2' });
        fireEvent.click(screen.getByRole('textbox'));
        await settle();
        expect(s.drawings.selectedIds()).toEqual(['b']);
    });
});
