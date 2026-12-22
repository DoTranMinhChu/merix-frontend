// @vitest-environment happy-dom
// Dựa trên broker_intelligence `frontend/test/indicator-search.test.tsx` (`750b1eb`); đã sửa: dựng
// riêng trình duyệt (không dựng cả ứng dụng), React Testing Library thay bằng
// `@solidjs/testing-library`, thêm ca giới hạn, "một mỗi biểu đồ", Esc và dạng bảng.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal, Show } from 'solid-js';
import type { Locale } from '@core/i18n';
import { terminalT } from '../../i18n';
import { addInstance, type IndicatorInstance } from '../../indicators/instance';
import { FAVOURITE_INDICATORS_KEY, RECENT_INDICATORS_KEY } from '../../indicators/prefs';
import { BUILTINS } from '../../indicators/registry';
import { IndicatorBrowser } from './IndicatorBrowser';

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
}

/** Trình duyệt với danh sách thật (`addInstance`), như store của ô. */
function setup(options: Options = {}) {
    const storage = memoryStorage();
    const notices = { push: vi.fn(() => 1) };
    const onClose = vi.fn();
    const locale = options.locale ?? 'vi';
    const [list, setList] = createSignal<IndicatorInstance[]>(options.indicators ?? []);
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
        const { setList } = setup({ variant: 'panel' });
        choose('RSI');
        choose('MACD');
        expect(document.querySelector('.indicator-browser-count')?.textContent).toBe('Đã thêm 2');
        // Gỡ RSI ở chú giải: dấu và số đếm theo.
        setList((list) => list.filter((each) => each.defId !== 'rsi'));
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
            '-1',
            '-1',
            '-1',
            '-1',
            '-1',
            '-1',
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
        expect(document.activeElement).toBe(tabs[6]);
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
