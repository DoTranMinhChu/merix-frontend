// @vitest-environment happy-dom
// Dựa trên broker_intelligence `frontend/test/indicator-search.test.tsx` (`750b1eb`); đã sửa: dựng
// riêng trình duyệt (không dựng cả ứng dụng), React Testing Library thay bằng
// `@solidjs/testing-library`, thêm ca giới hạn, "một mỗi biểu đồ", Esc và dạng bảng.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createRoot, createSignal, Show } from 'solid-js';
import type { Locale } from '@core/i18n';
import { terminalT } from '../../i18n';
import { addInstance, type IndicatorInstance } from '../../indicators/instance';
import { FAVOURITE_INDICATORS_KEY, RECENT_INDICATORS_KEY } from '../../indicators/prefs';
import { BUILTINS } from '../../indicators/registry';
import { saveIndicatorSet, SETS_KEY } from '../../indicators/sets';
import { applySetWithUndo } from '../../state/indicators';
import type { NoticeAction } from '../../state/notices';
import { createWorkspaceStore } from '../../state/workspace';
import { DEFAULT_WORKSPACE } from '../../workspace/storage';
import { IndicatorBrowser } from './IndicatorBrowser';

// Mũi tên đi qua thẻ "Thư viện": không gọi mạng thật.
vi.mock('../../../library/client', () => ({
    searchLibrary: async () => ({ ok: true, data: { items: [], nextCursor: null } }),
    recordUse: () => {},
}));

afterEach(cleanup);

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

interface Options {
    variant?: 'dialog' | 'panel';
    indicators?: IndicatorInstance[];
    locale?: Locale;
    closeOnAdd?: boolean;
    /** Bộ đã lưu sẵn trong kho trước khi mở. */
    sets?: Record<string, IndicatorInstance[]>;
}

/** Trình duyệt với danh sách thật (`addInstance`), như store của ô. */
function setup(options: Options = {}) {
    const storage = memoryStorage();
    const notices = { push: vi.fn(() => 1) };
    const onClose = vi.fn();
    const locale = options.locale ?? 'vi';
    for (const [name, saved] of Object.entries(options.sets ?? {}))
        saveIndicatorSet(name, saved, storage);
    // Store workspace thật: `reconcile` sửa mảng tại chỗ, nên hoàn tác phải chịu được điều đó.
    const store = createRoot(() =>
        createWorkspaceStore({
            initial: {
                ...DEFAULT_WORKSPACE,
                slots: DEFAULT_WORKSPACE.slots.map((slot, i) =>
                    i === 0 ? { ...slot, indicators: options.indicators ?? [] } : slot,
                ),
            },
            storage: null,
            locale,
        }),
    );
    const list = () => store.ws.slots[0]!.indicators;
    const setList = (next: readonly IndicatorInstance[]) => store.actions.setIndicators(0, next);
    const onApplySet = (next: readonly IndicatorInstance[], name: string) =>
        applySetWithUndo(store, notices, 0, next, name);
    const onAdd = vi.fn((defId: Parameters<typeof addInstance>[1]) => {
        const outcome = addInstance(list(), defId);
        if (outcome.ok) setList(outcome.list);
        return outcome;
    });
    render(() => (
        <IndicatorBrowser
            variant={options.variant ?? 'dialog'}
            indicators={list()}
            onAdd={onAdd}
            onApplySet={onApplySet}
            onClose={onClose}
            storage={storage}
            notices={notices}
            t={terminalT(locale)}
            locale={locale}
            closeOnAdd={options.closeOnAdd}
        />
    ));
    return { storage, notices, onClose, onAdd, list, setList };
}

const input = () => screen.getByRole('combobox') as HTMLInputElement;
const labels = () =>
    [...document.querySelectorAll('.search-option .search-label')].map((el) => el.textContent);
const option = (label: string) =>
    [...document.querySelectorAll<HTMLElement>('.search-option')].find(
        (row) => row.querySelector('.search-label')?.textContent === label,
    )!;
const choose = (label: string) => fireEvent.click(option(label).querySelector('[role=option]')!);
const search = (text: string) => fireEvent.input(input(), { target: { value: text } });
const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));

describe('IndicatorBrowser', () => {
    it('lists all 30 under All', () => {
        setup();
        expect(labels()).toHaveLength(30);
        expect(BUILTINS).toHaveLength(30);
        expect(screen.getByRole('tab', { name: 'Tất cả' }).getAttribute('aria-selected')).toBe(
            'true',
        );
        // Khối lượng không có tên tắt: dòng ghi tên đầy đủ.
        expect(labels()).toContain('Khối lượng');
        // Mỗi dòng: tên tắt, tên đầy đủ, nhóm.
        expect(option('RSI').querySelector('.search-name')?.textContent).toBe(
            'Chỉ số sức mạnh tương đối',
        );
        expect(option('RSI').querySelector('.search-meta')?.textContent).toBe('Động lượng');
    });

    it('category tabs filter', () => {
        setup();
        tab('Động lượng');
        expect(labels()).toContain('RSI');
        expect(labels()).not.toContain('SMA');
        expect(labels()).toHaveLength(BUILTINS.filter((d) => d.category === 'momentum').length);
        tab('Biến động');
        expect(labels()).toContain('BB');
        expect(labels()).not.toContain('RSI');
        // Ô tìm lọc trong thẻ đang mở.
        tab('Khối lượng');
        search('vpvr');
        expect(labels()).toEqual(['VPVR']);
        search('rsi');
        expect(labels()).toEqual([]);
        expect(screen.getByText('Không có chỉ báo nào khớp')).toBeTruthy();
    });

    it('search ignores diacritics', () => {
        setup();
        search('rsi');
        expect(labels()).toEqual(['RSI', 'Stoch RSI']);
        search('sức mạnh');
        expect(labels()).toEqual(['RSI']);
        search('suc manh');
        expect(labels()).toEqual(['RSI']);
        search('  SUC MANH ');
        expect(labels()).toEqual(['RSI']);
        search('bollinger');
        expect(labels()).toEqual(['BB']);
        // "đ" không tách dấu được: gõ "d" vẫn ra.
        search('dong tien');
        expect(labels()).toEqual(['MFI', 'CMF']);
        search('');
        expect(labels()).toHaveLength(30);
    });

    it('search uses the English names in English', () => {
        setup({ locale: 'en' });
        search('relative strength');
        expect(labels()).toEqual(['RSI']);
    });

    it('choosing adds and the dialog stays with a tick and a count', () => {
        const { onAdd, onClose, storage } = setup();
        expect(document.querySelector('.indicator-browser-count')).toBeNull();
        choose('RSI');
        expect(onAdd).toHaveBeenCalledWith('rsi');
        expect(onClose).not.toHaveBeenCalled();
        expect(screen.getByRole('dialog')).toBeTruthy();
        expect(option('RSI').textContent).toContain('✓ Đã thêm');
        expect(option('MACD').textContent).not.toContain('✓ Đã thêm');
        expect(document.querySelector('.indicator-browser-count')?.textContent).toBe('Đã thêm 1');
        // Bàn phím: gõ rồi Enter.
        search('macd');
        fireEvent.keyDown(input(), { key: 'Enter' });
        expect(onAdd).toHaveBeenLastCalledWith('macd');
        expect(document.querySelector('.indicator-browser-count')?.textContent).toBe('Đã thêm 2');
        expect(JSON.parse(storage.data.get(RECENT_INDICATORS_KEY)!)).toEqual({
            version: 1,
            ids: ['macd', 'rsi'],
        });
    });

    it('closeOnAdd closes after a successful add', () => {
        const { onClose } = setup({ closeOnAdd: true });
        choose('RSI');
        expect(onClose).toHaveBeenCalledOnce();
    });

    it('a second volume says the chart already has it', () => {
        const { notices, onClose, storage } = setup({
            indicators: [{ id: 'volume:a', defId: 'volume' }],
            closeOnAdd: true,
        });
        expect(option('Khối lượng').textContent).toContain('Đang dùng');
        expect(option('VPVR').textContent).not.toContain('Đang dùng');
        choose('Khối lượng');
        expect(notices.push).toHaveBeenCalledWith('indicators.once', { name: 'Khối lượng' });
        expect(onClose).not.toHaveBeenCalled();
        expect(document.querySelector('.indicator-browser-count')).toBeNull();
        expect(storage.data.has(RECENT_INDICATORS_KEY)).toBe(false);
    });

    it('the 13th says the limit', () => {
        const twelve = Array.from({ length: 12 }, (_, i): IndicatorInstance => ({
            id: `sma:${i}`,
            defId: 'sma',
        }));
        const { notices, onAdd } = setup({ indicators: twelve });
        choose('RSI');
        expect(onAdd).toHaveBeenCalledWith('rsi');
        expect(notices.push).toHaveBeenCalledWith('indicators.limit', { max: 12 });
        expect(option('RSI').textContent).not.toContain('✓ Đã thêm');
    });

    it('star toggles a favourite and the favourites tab lists it', () => {
        const { storage } = setup();
        tab('Ưa thích');
        expect(labels()).toEqual([]);
        expect(screen.getByText('Gắn sao cho một chỉ báo để giữ nó ở đây')).toBeTruthy();
        tab('Tất cả');
        const star = screen.getByRole('button', { name: 'Thêm vào ưa thích MACD' });
        fireEvent.click(star);
        expect(star.getAttribute('aria-pressed')).toBe('true');
        expect(star.getAttribute('aria-label')).toBe('Bỏ khỏi ưa thích MACD');
        // Shift+Enter đổi sao của dòng đang sáng.
        search('sma');
        fireEvent.keyDown(input(), { key: 'Enter', shiftKey: true });
        expect(JSON.parse(storage.data.get(FAVOURITE_INDICATORS_KEY)!)).toEqual({
            version: 1,
            ids: ['macd', 'sma'],
        });
        search('');
        tab('Ưa thích');
        expect(labels()).toEqual(['MACD', 'SMA']);
        fireEvent.click(screen.getByRole('button', { name: 'Bỏ khỏi ưa thích MACD' }));
        expect(labels()).toEqual(['SMA']);
    });

    it('adding on the favourites tab keeps the highlight on its row', () => {
        const { onAdd } = setup();
        for (const name of ['SMA', 'EMA', 'RSI'])
            fireEvent.click(screen.getByRole('button', { name: `Thêm vào ưa thích ${name}` }));
        tab('Ưa thích');
        expect(labels()).toEqual(['SMA', 'EMA', 'RSI']);
        fireEvent.keyDown(input(), { key: 'ArrowDown' });
        fireEvent.keyDown(input(), { key: 'ArrowDown' });
        const highlighted = () =>
            document.querySelector('[role=option][aria-selected="true"] .search-label')
                ?.textContent;
        expect(highlighted()).toBe('RSI');
        fireEvent.keyDown(input(), { key: 'Enter' });
        expect(highlighted()).toBe('RSI');
        fireEvent.keyDown(input(), { key: 'Enter' });
        expect(onAdd.mock.calls.map(([id]) => id)).toEqual(['rsi', 'rsi']);
    });

    it('recent tab is newest first', () => {
        setup();
        tab('Gần đây');
        expect(screen.getByText('Chỉ báo bạn đã thêm sẽ hiện ở đây')).toBeTruthy();
        tab('Tất cả');
        choose('EMA');
        choose('RSI');
        choose('EMA');
        tab('Gần đây');
        expect(labels()).toEqual(['EMA', 'RSI']);
    });

    it('is a labelled modal dialog with focus in the search', () => {
        setup();
        const dialog = screen.getByRole('dialog');
        expect(dialog.getAttribute('aria-modal')).toBe('true');
        const title = document.getElementById(dialog.getAttribute('aria-labelledby')!);
        expect(title?.textContent).toBe('Chỉ báo');
        expect(document.activeElement).toBe(input());
        expect(document.querySelector('.indicator-backdrop')).toBeTruthy();
    });

    it('Escape closes and focus returns to the opener', () => {
        const opener = document.createElement('button');
        document.body.append(opener);
        opener.focus();
        const [open, setOpen] = createSignal(true);
        const onClose = vi.fn(() => setOpen(false));
        render(() => (
            <Show when={open()}>
                <IndicatorBrowser
                    variant="dialog"
                    indicators={[]}
                    onAdd={() => ({ ok: false, reason: 'limit' })}
                    onApplySet={() => {}}
                    onClose={onClose}
                    storage={null}
                    notices={{ push: () => 1 }}
                    t={terminalT('vi')}
                    locale="vi"
                />
            </Show>
        ));
        expect(document.activeElement).toBe(input());
        fireEvent.keyDown(input(), { key: 'Escape' });
        expect(onClose).toHaveBeenCalledOnce();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(document.activeElement).toBe(opener);

        // Esc trên một thẻ, và bấm nền, cũng đóng.
        setOpen(true);
        const allTab = screen.getByRole('tab', { name: 'Tất cả' });
        allTab.focus();
        fireEvent.keyDown(allTab, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(2);
        setOpen(true);
        fireEvent.click(document.querySelector('.indicator-backdrop')!);
        expect(onClose).toHaveBeenCalledTimes(3);
        opener.remove();
    });

    it('panel variant has no backdrop', () => {
        setup({ variant: 'panel' });
        expect(document.querySelector('.indicator-backdrop')).toBeNull();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(document.querySelector('.indicator-browser.panel')).toBeTruthy();
        expect(labels()).toHaveLength(30);
    });

    it('panel variant leaves focus where it was', () => {
        const outside = document.createElement('button');
        document.body.append(outside);
        outside.focus();
        setup({ variant: 'panel' });
        expect(document.activeElement).toBe(outside);
        // Tiêu đề chỉ cho trình đọc: thanh ngăn kéo đã ghi tên trang.
        expect(document.querySelector('.indicator-browser h2')?.className).toBe('sr-only');
        outside.remove();
    });

    it('Escape in the panel keeps the list and gives the keyboard back', () => {
        const { onClose } = setup({ variant: 'panel' });
        input().focus();
        fireEvent.keyDown(input(), { key: 'Escape' });
        expect(onClose).toHaveBeenCalledOnce();
        expect(screen.getByRole('listbox').hidden).toBe(false);
        expect(labels()).toHaveLength(30);
        expect(document.activeElement).not.toBe(input());
    });

    it('ticks and count follow what the chart has now', () => {
        const { list, setList } = setup({ variant: 'panel' });
        choose('RSI');
        choose('MACD');
        expect(document.querySelector('.indicator-browser-count')?.textContent).toBe('Đã thêm 2');
        // Gỡ RSI ở chú giải: dấu và số đếm theo.
        setList(list().filter((each) => each.defId !== 'rsi'));
        expect(option('RSI').textContent).not.toContain('✓ Đã thêm');
        expect(option('MACD').textContent).toContain('✓ Đã thêm');
        expect(document.querySelector('.indicator-browser-count')?.textContent).toBe('Đã thêm 1');
        // Sang ô khác: danh sách của ô đó, không còn dấu nào.
        setList([{ id: 'macd:other', defId: 'macd' }]);
        expect(option('MACD').textContent).not.toContain('✓ Đã thêm');
        expect(document.querySelector('.indicator-browser-count')).toBeNull();
    });

    it('stars and recents stay in step between two browsers', () => {
        const storage = memoryStorage();
        const browser = (variant: 'dialog' | 'panel') => (
            <IndicatorBrowser
                variant={variant}
                indicators={[]}
                onAdd={(defId) => addInstance([], defId)}
                onApplySet={() => {}}
                onClose={() => {}}
                storage={storage}
                notices={{ push: () => 1 }}
                t={terminalT('vi')}
                locale="vi"
            />
        );
        render(() => (
            <>
                {browser('panel')}
                {browser('dialog')}
            </>
        ));
        const dialog = screen.getByRole('dialog');
        const panel = document.querySelector<HTMLElement>('.indicator-browser.panel')!;
        const star = (root: HTMLElement) =>
            root.querySelector<HTMLElement>('[aria-label$=" MACD"].search-star')!;
        fireEvent.click(star(dialog));
        expect(star(panel).getAttribute('aria-pressed')).toBe('true');
        const rsi = [...dialog.querySelectorAll<HTMLElement>('[role=option]')].find(
            (row) => row.querySelector('.search-label')?.textContent === 'RSI',
        )!;
        fireEvent.click(rsi);
        fireEvent.click(panel.querySelector<HTMLElement>('[role=tab]:nth-child(3)')!);
        expect(
            [...panel.querySelectorAll('.search-label')].map((each) => each.textContent),
        ).toEqual(['RSI']);
    });

    it('tabs: one Tab stop, arrows move, a click keeps focus in the search', () => {
        setup();
        const tabs = screen.getAllByRole('tab');
        expect(tabs.map((each) => each.getAttribute('tabindex'))).toEqual([
            '0',
            ...Array<string>(9).fill('-1'),
        ]);
        const panelId = tabs[0]!.getAttribute('aria-controls')!;
        expect(document.getElementById(panelId)?.getAttribute('role')).toBe('tabpanel');
        expect(document.getElementById(panelId)?.getAttribute('aria-labelledby')).toBe(tabs[0]!.id);

        // Bấm chuột: không lấy tiêu điểm (mousedown bị chặn), ô tìm vẫn giữ.
        expect(fireEvent.mouseDown(tabs[3]!)).toBe(false);
        fireEvent.click(tabs[3]!);
        expect(tabs[3]!.getAttribute('aria-selected')).toBe('true');

        tabs[3]!.focus();
        fireEvent.keyDown(tabs[3]!, { key: 'ArrowRight' });
        expect(tabs[4]!.getAttribute('aria-selected')).toBe('true');
        expect(tabs[4]!.getAttribute('tabindex')).toBe('0');
        expect(document.activeElement).toBe(tabs[4]);
        fireEvent.keyDown(tabs[4]!, { key: 'ArrowLeft' });
        fireEvent.keyDown(tabs[3]!, { key: 'ArrowLeft' });
        fireEvent.keyDown(tabs[2]!, { key: 'ArrowLeft' });
        fireEvent.keyDown(tabs[1]!, { key: 'ArrowLeft' });
        fireEvent.keyDown(tabs[0]!, { key: 'ArrowLeft' });
        // Vòng về thẻ cuối.
        expect(document.activeElement).toBe(tabs[9]);
    });

    it('Tab stays inside the dialog', () => {
        setup();
        const selected = screen.getByRole('tab', { name: 'Tất cả' });
        expect(document.activeElement).toBe(input());
        expect(fireEvent.keyDown(input(), { key: 'Tab' })).toBe(false);
        expect(document.activeElement).toBe(selected);
        expect(fireEvent.keyDown(selected, { key: 'Tab', shiftKey: true })).toBe(false);
        expect(document.activeElement).toBe(input());
        // Giữa hai điểm dừng thì để trình duyệt tự đi.
        expect(fireEvent.keyDown(input(), { key: 'Tab', shiftKey: true })).toBe(true);
    });
});

describe('IndicatorBrowser sets', () => {
    const TREND: IndicatorInstance[] = [
        { id: 'sma:a', defId: 'sma', params: { length: 50 } },
        { id: 'rsi:a', defId: 'rsi', hidden: true },
    ];
    const MACD: IndicatorInstance[] = [{ id: 'macd:a', defId: 'macd' }];
    const nameInput = () => screen.getByRole('textbox', { name: 'Tên bộ' }) as HTMLInputElement;
    const saveButton = () =>
        screen.getByRole('button', { name: 'Lưu các chỉ báo đang có' }) as HTMLButtonElement;
    const undoOf = (push: ReturnType<typeof vi.fn>, key = 'indicators.templateApplied') =>
        push.mock.calls.findLast((call) => call[0] === key)![2] as NoticeAction | undefined;
    const storedNames = (storage: ReturnType<typeof memoryStorage>) =>
        JSON.parse(storage.data.get(SETS_KEY)!).sets.map((s: { name: string }) => s.name);
    const withoutIds = (list: readonly IndicatorInstance[]) =>
        list.map((each) => ({ ...each, id: '' }));

    it("save then apply replaces the cell's indicators", () => {
        const { notices, storage, list, setList } = setup({ indicators: TREND });
        tab('Bộ chỉ báo');
        expect(screen.getByText('Chưa có bộ chỉ báo nào')).toBeTruthy();
        fireEvent.input(nameInput(), { target: { value: '  Xu hướng ' } });
        fireEvent.click(saveButton());
        expect(notices.push).toHaveBeenCalledWith('indicators.templateSaved', { name: 'Xu hướng' });
        expect(nameInput().value).toBe('');
        expect(labels()).toEqual(['Xu hướng']);
        expect(JSON.parse(storage.data.get(SETS_KEY)!).sets[0].indicators).toEqual(TREND);

        setList(MACD);
        choose('Xu hướng');
        expect(withoutIds(list())).toEqual(withoutIds(TREND));
        expect(notices.push).toHaveBeenCalledWith(
            'indicators.templateApplied',
            { name: 'Xu hướng' },
            expect.objectContaining({ labelKey: 'toast.undo' }),
        );
    });

    it('undo restores the previous list', () => {
        const { notices, list } = setup({ indicators: MACD, sets: { 'Xu hướng': TREND } });
        tab('Bộ chỉ báo');
        choose('Xu hướng');
        expect(list().map((each) => each.defId)).toEqual(['sma', 'rsi']);
        undoOf(notices.push)!.run();
        expect(list()).toEqual(MACD);
    });

    it('applying twice never repeats an id', () => {
        const { list } = setup({ sets: { 'Xu hướng': TREND } });
        tab('Bộ chỉ báo');
        choose('Xu hướng');
        const first = list().map((each) => each.id);
        choose('Xu hướng');
        const second = list().map((each) => each.id);
        expect(second).toHaveLength(2);
        expect(new Set([...first, ...second, 'sma:a', 'rsi:a']).size).toBe(6);
    });

    it('undo after an edit leaves the edit and says why', () => {
        const { notices, list, setList } = setup({
            indicators: MACD,
            sets: { 'Xu hướng': TREND },
        });
        tab('Bộ chỉ báo');
        choose('Xu hướng');
        const edited = [...list(), { id: 'ema:x', defId: 'ema' } as const];
        setList(edited);
        undoOf(notices.push)!.run();
        expect(list().map((each) => each.defId)).toEqual(['sma', 'rsi', 'ema']);
        expect(notices.push).toHaveBeenLastCalledWith('indicators.templateUndoStale');
    });

    it('delete removes the set and undo brings it back', () => {
        const { notices, storage } = setup({
            sets: { 'Xu hướng': TREND, 'Dao động': MACD },
        });
        tab('Bộ chỉ báo');
        expect(labels()).toEqual(['Dao động', 'Xu hướng']);
        const original = JSON.parse(storage.data.get(SETS_KEY)!).sets;
        fireEvent.click(screen.getByRole('button', { name: 'Xoá bộ Xu hướng' }));
        expect(labels()).toEqual(['Dao động']);
        expect(notices.push).toHaveBeenCalledWith(
            'indicators.templateDeleted',
            { name: 'Xu hướng' },
            expect.objectContaining({ labelKey: 'toast.undo' }),
        );
        expect(storedNames(storage)).toEqual(['Dao động']);
        undoOf(notices.push, 'indicators.templateDeleted')!.run();
        expect(labels()).toEqual(['Dao động', 'Xu hướng']);
        // Đúng bộ cũ: cùng id, cùng nội dung, cùng chỗ.
        expect(JSON.parse(storage.data.get(SETS_KEY)!).sets).toEqual(original);
    });

    it('undoing a delete never overwrites a set saved meanwhile', () => {
        const { notices, storage } = setup({ indicators: MACD, sets: { 'Xu hướng': TREND } });
        tab('Bộ chỉ báo');
        const oldId = JSON.parse(storage.data.get(SETS_KEY)!).sets[0].id;
        fireEvent.click(screen.getByRole('button', { name: 'Xoá bộ Xu hướng' }));
        fireEvent.input(nameInput(), { target: { value: 'xu hướng' } });
        fireEvent.click(saveButton());
        undoOf(notices.push, 'indicators.templateDeleted')!.run();
        expect(notices.push).toHaveBeenLastCalledWith('indicators.templateTaken', {
            name: 'Xu hướng',
        });
        const sets = JSON.parse(storage.data.get(SETS_KEY)!).sets;
        expect(sets).toHaveLength(1);
        expect(sets[0]).toEqual(expect.objectContaining({ name: 'xu hướng', indicators: MACD }));
        expect(sets[0].id).not.toBe(oldId);
    });

    it('the sets tab searches sets and announces its delete keys', () => {
        setup({ sets: { 'Xu hướng': TREND } });
        expect(input().getAttribute('aria-keyshortcuts')).toBe('Shift+Enter');
        expect(input().placeholder).toBe('Tìm chỉ báo…');
        tab('Bộ chỉ báo');
        expect(input().getAttribute('aria-keyshortcuts')).toBe('Shift+Enter Delete');
        expect(input().placeholder).toBe('Tìm bộ chỉ báo…');
        expect(input().getAttribute('aria-label')).toBe('Tìm bộ chỉ báo…');
        search('dao');
        expect(screen.getByText('Không có bộ chỉ báo nào khớp')).toBeTruthy();
    });

    it('Tab stays inside the dialog on the sets tab', () => {
        setup({ indicators: MACD });
        tab('Bộ chỉ báo');
        const selected = screen.getByRole('tab', { name: 'Bộ chỉ báo' });
        fireEvent.input(nameInput(), { target: { value: 'Dao động' } });
        // Ô tìm là điểm dừng cuối: Tab vòng về thẻ đang chọn, Shift+Tab ở thẻ về ô tìm.
        input().focus();
        expect(fireEvent.keyDown(input(), { key: 'Tab' })).toBe(false);
        expect(document.activeElement).toBe(selected);
        expect(fireEvent.keyDown(selected, { key: 'Tab', shiftKey: true })).toBe(false);
        expect(document.activeElement).toBe(input());
        // Ô tên và nút lưu ở giữa: trình duyệt tự đi.
        nameInput().focus();
        expect(fireEvent.keyDown(nameInput(), { key: 'Tab' })).toBe(true);
        saveButton().focus();
        expect(fireEvent.keyDown(saveButton(), { key: 'Tab', shiftKey: true })).toBe(true);
    });

    it('Shift+Enter or Delete on the sets tab deletes the highlighted set, with undo', () => {
        const { notices, storage, list } = setup({
            sets: { 'Xu hướng': TREND, 'Dao động': MACD },
        });
        tab('Bộ chỉ báo');
        fireEvent.keyDown(input(), { key: 'ArrowDown' });
        // Dòng thứ hai đang sáng: xoá đúng nó, không áp bộ nào.
        fireEvent.keyDown(input(), { key: 'Enter', shiftKey: true });
        expect(labels()).toEqual(['Dao động']);
        expect(list()).toEqual([]);
        undoOf(notices.push, 'indicators.templateDeleted')!.run();
        expect(labels()).toEqual(['Dao động', 'Xu hướng']);
        expect(fireEvent.keyDown(input(), { key: 'Delete' })).toBe(false);
        expect(storedNames(storage)).toEqual(['Xu hướng']);
    });

    it('Delete still edits the search text when the caret is not at the end', () => {
        const { storage } = setup({ sets: { 'Xu hướng': TREND } });
        tab('Bộ chỉ báo');
        search('xu');
        input().setSelectionRange(0, 0);
        expect(fireEvent.keyDown(input(), { key: 'Delete' })).toBe(true);
        expect(storedNames(storage)).toEqual(['Xu hướng']);
        // Giữ Delete để xoá chữ: tới cuối ô thì phím lặp không xoá bộ nào.
        input().setSelectionRange(2, 2);
        fireEvent.keyDown(input(), { key: 'Delete', repeat: true });
        fireEvent.keyDown(input(), { key: 'Enter', shiftKey: true, repeat: true });
        expect(storedNames(storage)).toEqual(['Xu hướng']);
        // Ở thẻ chỉ báo, Delete không phải phím của dòng.
        tab('Tất cả');
        search('');
        expect(fireEvent.keyDown(input(), { key: 'Delete' })).toBe(true);
    });

    it('saving over a set says it replaced it', () => {
        const { notices } = setup({ indicators: MACD, sets: { 'Xu hướng': TREND } });
        tab('Bộ chỉ báo');
        // Cùng tên, khác hoa thường và dạng Unicode (dấu rời): vẫn là một bộ.
        fireEvent.input(nameInput(), { target: { value: 'XU HU\u031BO\u031B\u0301NG' } });
        fireEvent.click(saveButton());
        expect(notices.push).toHaveBeenCalledWith('indicators.templateReplaced', {
            name: 'XU HƯỚNG',
        });
        expect(labels()).toEqual(['XU HƯỚNG']);
    });

    it('sets stay in step between two browsers', () => {
        const storage = memoryStorage();
        const browser = (variant: 'dialog' | 'panel') => (
            <IndicatorBrowser
                variant={variant}
                indicators={MACD}
                onAdd={(defId) => addInstance([], defId)}
                onApplySet={() => {}}
                onClose={() => {}}
                storage={storage}
                notices={{ push: () => 1 }}
                t={terminalT('vi')}
                locale="vi"
            />
        );
        render(() => (
            <>
                {browser('panel')}
                {browser('dialog')}
            </>
        ));
        const dialog = screen.getByRole('dialog');
        const panel = document.querySelector<HTMLElement>('.indicator-browser.panel')!;
        const names = (root: HTMLElement) =>
            [...root.querySelectorAll('.search-label')].map((each) => each.textContent);
        for (const root of [panel, dialog])
            fireEvent.click(root.querySelector<HTMLElement>('[id$=tab-templates]')!);
        const name = dialog.querySelector<HTMLInputElement>('input[name=name]')!;
        fireEvent.input(name, { target: { value: 'Dao động' } });
        fireEvent.click(dialog.querySelector<HTMLElement>('button[type=submit]')!);
        expect(names(panel)).toEqual(['Dao động']);
        fireEvent.click(panel.querySelector<HTMLElement>('[aria-label="Xoá bộ Dao động"]')!);
        expect(names(dialog)).toEqual([]);
    });

    it('saving with the button keeps the focus in the dialog', () => {
        // Nút Lưu tắt ngay khi ô tên rỗng: tiêu điểm còn ở nút thì rơi xuống `body`, Esc và Tab
        // không tới hộp nữa (e2e `a set saves and applies with undo`).
        setup({ indicators: TREND });
        tab('Bộ chỉ báo');
        fireEvent.input(nameInput(), { target: { value: 'Xu hướng' } });
        saveButton().focus();
        fireEvent.click(saveButton());
        expect(saveButton().disabled).toBe(true);
        expect(document.activeElement).toBe(nameInput());
    });

    it('saving in the panel keeps the focus off the name field', () => {
        // Ngăn kéo điện thoại: tiêu điểm vào ô chữ làm bàn phím ảo bật lại, che bộ vừa lưu.
        setup({ indicators: TREND, variant: 'panel' });
        tab('Bộ chỉ báo');
        fireEvent.input(nameInput(), { target: { value: 'Xu hướng' } });
        saveButton().focus();
        fireEvent.click(saveButton());
        expect(saveButton().disabled).toBe(true);
        expect(document.activeElement).toBe(nameInput().form);
        expect(nameInput().form!.getAttribute('aria-label')).toBe('Lưu các chỉ báo đang có');
    });

    it('Enter in the name field keeps the focus there, except in the phone drawer', () => {
        // Thanh bên máy tính (cũng là dạng bảng): gõ tên, Enter, gõ tiếp được ngay.
        setup({ indicators: TREND, variant: 'panel' });
        tab('Bộ chỉ báo');
        fireEvent.input(nameInput(), { target: { value: 'Xu hướng' } });
        nameInput().focus();
        fireEvent.submit(nameInput().form!);
        expect(labels()).toEqual(['Xu hướng']);
        expect(document.activeElement).toBe(nameInput());
        cleanup();
        // Ngăn kéo điện thoại: rời ô chữ, kẻo bàn phím ảo che bộ vừa lưu.
        setup({ indicators: TREND, variant: 'panel', closeOnAdd: true });
        tab('Bộ chỉ báo');
        fireEvent.input(nameInput(), { target: { value: 'Xu hướng' } });
        nameInput().focus();
        fireEvent.submit(nameInput().form!);
        expect(document.activeElement).toBe(nameInput().form);
    });

    it('save is disabled with nothing on the chart', () => {
        const { storage } = setup();
        tab('Bộ chỉ báo');
        fireEvent.input(nameInput(), { target: { value: 'Rỗng' } });
        expect(saveButton().disabled).toBe(true);
        expect(storage.data.has(SETS_KEY)).toBe(false);
    });
});
