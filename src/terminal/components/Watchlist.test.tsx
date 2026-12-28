// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import type { MarketAsset } from '@core/api/market';
import type { Locale } from '@core/i18n';
import { download } from '../watchlist/io';
import { createWatchlistStore, type WatchlistStore } from '../state/watchlists';
import type { WorkspaceActions } from '../state/workspace';
import { DEFAULT_WORKSPACE } from '../workspace/storage';
import { WATCHLISTS_KEY } from '../workspace/watchlists';
import { Watchlist } from './Watchlist';
import { fitColumns } from './WatchlistRow';

vi.mock('../watchlist/io', async (orig) => ({
    ...(await orig<typeof import('../watchlist/io')>()),
    download: vi.fn(),
}));

const price = (date: string, close: number) => ({
    date,
    open: close,
    high: close,
    low: close,
    close,
    volume: 1_234_567,
});
const QUOTES = new Map<string, MarketAsset>([
    [
        'FPT',
        {
            symbol: 'FPT',
            name: 'FPT Corp',
            level: 'STOCK',
            exchange: 'HSX',
            sector: '9500',
            prices: [price('2026-12-18', 46700), price('2026-12-19', 47050)],
        } as MarketAsset,
    ],
    ['VCB', { symbol: 'VCB', name: 'VCB', level: 'STOCK', exchange: 'HSX', prices: [] } as never],
]);

let storage: Storage;
beforeEach(() => {
    const data = new Map<string, string>([
        [
            WATCHLISTS_KEY,
            JSON.stringify({
                version: 1,
                lists: [{ id: 'default', name: '', symbols: ['FPT', 'VCB'], sort: null }],
                active: 0,
                columns: null,
            }),
        ],
    ]);
    storage = {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        removeItem: (k: string) => void data.delete(k),
    } as Storage;
});
afterEach(() => {
    cleanup();
    vi.mocked(download).mockClear();
});

function setup(locale: Locale = 'vi') {
    const actions = { setSymbol: vi.fn() } as unknown as WorkspaceActions;
    let lists!: WatchlistStore;
    render(() => {
        lists = createWatchlistStore(storage, locale);
        return (
            <Watchlist
                lists={lists}
                quotes={{ quote: (s) => QUOTES.get(s) }}
                ws={DEFAULT_WORKSPACE}
                actions={actions}
                locale={locale}
                mode={() => 'desktop'}
            />
        );
    });
    return { actions, lists };
}
const row = (symbol: string) =>
    [...document.querySelectorAll<HTMLElement>('.watchlist-row')].find(
        (r) => r.querySelector('.ticker')?.textContent === symbol,
    )!;
const order = () =>
    [...document.querySelectorAll('.watchlist-row .ticker')].map((r) => r.textContent);
const menuButton = () => screen.getByRole('button', { name: /Thao tác danh mục|List actions/ });
/** Menu nạp chậm: bấm (lên nút giữ chỗ hay nút thật) rồi chờ menu mở. */
const openMenu = async () => {
    fireEvent.click(menuButton());
    return screen.findByRole('menu');
};
/** Chunk menu đã tới: nút thật (và ô chọn tệp nhập của nó) đã vào trang. */
const menuReady = () =>
    vi.waitFor(() => expect(document.querySelector('input[type="file"]')).not.toBeNull(), {
        timeout: 3000,
    });
const useSymbols = (symbols: string[]) =>
    storage.setItem(
        WATCHLISTS_KEY,
        JSON.stringify({
            version: 1,
            lists: [{ id: 'default', name: '', symbols, sort: null }],
            active: 0,
            columns: null,
        }),
    );
const removeRow = (symbol: string) =>
    fireEvent.click(row(symbol).parentElement!.querySelector('.watchlist-remove')!);

describe('Watchlist', () => {
    it('shows prices in thousands with the locale marks and a signed change', () => {
        setup('vi');
        expect(row('FPT').textContent).toContain('47,05');
        expect(row('FPT').textContent).toContain('+0,35');
        expect(row('FPT').textContent).toContain('+0,75%');
        // Không có số liệu thì gạch ngang, không phải 0.
        expect(row('VCB').textContent).not.toMatch(/\d/);
        cleanup();
        setup('en');
        expect(row('FPT').textContent).toContain('47.05');
    });

    it('sorts by a column header, symbols without data last', () => {
        setup();
        // Đưa VCB (không số liệu) lên đầu trước, để phép sắp thật sự phải đẩy nó xuống.
        fireEvent.keyDown(row('VCB'), { key: 'ArrowUp', altKey: true });
        expect(order()).toEqual(['VCB', 'FPT']);
        const header = screen.getByRole('button', { name: /^Thay đổi %/ });
        fireEvent.click(header);
        expect(order()).toEqual(['FPT', 'VCB']);
        fireEvent.click(header);
        expect(order()).toEqual(['FPT', 'VCB']);
        expect(header.textContent).toContain('▼');
    });

    it('a narrow sidebar drops the absolute change before the columns overlap', () => {
        // Phần trong của tiêu đề 260 px (test không nạp CSS nên không có đệm): ba cột số cần 266.
        const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(260);
        setup();
        expect(screen.queryByRole('button', { name: /^Thay đổi$/ })).toBeNull();
        expect(screen.getByRole('button', { name: /^Thay đổi %/ })).toBeTruthy();
        expect(row('FPT').textContent).not.toContain('+0,35');
        expect(row('FPT').textContent).toContain('+0,75%');
        expect(row('FPT').style.gridTemplateColumns.split('minmax')).toHaveLength(4);
        width.mockRestore();
    });

    it('a narrow sidebar keeps the column the list is sorted by', () => {
        const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(260);
        const { lists } = setup();
        fireEvent.keyDown(row('VCB'), { key: 'ArrowUp', altKey: true });
        expect(order()).toEqual(['VCB', 'FPT']);
        lists.actions.setSort({ column: 'change', dir: 'desc' });
        // Cột đổi đang sắp nên ở lại kèm ▼; cột phần trăm đi thay. Alt+↑/↓ thôi đổi chỗ, có lý do thấy được.
        const header = screen.getByRole('button', { name: /^Thay đổi\b(?! %)/ });
        expect(header.textContent).toContain('▼');
        expect(screen.queryByRole('button', { name: /^Thay đổi %/ })).toBeNull();
        expect(row('FPT').textContent).toContain('+0,35');
        expect(order()).toEqual(['FPT', 'VCB']);
        fireEvent.keyDown(row('VCB'), { key: 'ArrowUp', altKey: true });
        expect(order()).toEqual(['FPT', 'VCB']);
        // Bỏ sắp thì về thứ tự của người dùng và cột đổi nhường chỗ lại như cũ.
        lists.actions.setSort(null);
        expect(order()).toEqual(['VCB', 'FPT']);
        expect(screen.queryByRole('button', { name: /^Thay đổi$/ })).toBeNull();
        width.mockRestore();
    });

    it('fits columns to the width and the interface scale', () => {
        const all = ['last', 'change', 'changePercent', 'volume', 'name', 'exchange'] as const;
        expect(fitColumns(all, 0, 1)).toBe(all);
        expect(fitColumns(['last', 'change', 'changePercent'], 232, 1)).toEqual([
            'last',
            'changePercent',
        ]);
        expect(fitColumns(['last', 'change', 'changePercent'], 232, 1, 'change')).toEqual([
            'last',
            'change',
        ]);
        expect(fitColumns(['last', 'change', 'changePercent'], 272, 1)).toEqual([
            'last',
            'change',
            'changePercent',
        ]);
        // Chữ to hơn (tỉ lệ 1,25): cùng bề rộng giữ ít cột hơn; thứ tự của người dùng giữ nguyên.
        expect(fitColumns(['changePercent', 'name', 'last', 'volume'], 400, 1.25)).toEqual([
            'changePercent',
            'last',
            'volume',
        ]);
        expect(fitColumns(['changePercent', 'name', 'last', 'volume'], 300, 1.25)).toEqual([
            'changePercent',
            'last',
        ]);
    });

    it('drops a column the reader unticks', async () => {
        const { lists } = setup();
        const spy = vi.spyOn(lists.actions, 'setColumns');
        expect(screen.getByRole('button', { name: /^Thay đổi$/ })).toBeTruthy();
        await openMenu();
        fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /^Thay đổi$/ }));
        expect(spy).toHaveBeenCalledWith(['last', 'changePercent']);
        expect(screen.queryByRole('button', { name: /^Thay đổi$/ })).toBeNull();
        expect(row('FPT').textContent).not.toContain('+0,35');
    });

    it('a row opens its symbol in the active chart', () => {
        const { actions } = setup();
        fireEvent.click(row('VCB'));
        expect(actions.setSymbol).toHaveBeenCalledWith(0, 'VCB');
    });

    it('Alt+ArrowDown moves a row while the list is in its own order', () => {
        const { lists } = setup();
        fireEvent.keyDown(row('FPT'), { key: 'ArrowDown', altKey: true });
        expect(lists.state.lists[0]!.symbols).toEqual(['VCB', 'FPT']);
    });

    it('the default list cannot be deleted or renamed', async () => {
        setup();
        await openMenu();
        expect(screen.queryByRole('menuitem', { name: 'Xoá danh mục' })).toBeNull();
        expect(screen.queryByRole('menuitem', { name: 'Đổi tên danh mục' })).toBeNull();
        expect(screen.getByRole('menuitem', { name: 'Danh mục mới' })).toBeTruthy();
        // Danh mục mặc định hiện bằng tên của giao diện.
        expect(screen.getByRole('combobox', { name: 'Danh mục theo dõi' }).textContent).toBe(
            'Danh mục của tôi',
        );
    });

    it('a new list is named in place; a taken name is refused with a reason', async () => {
        const { lists } = setup();
        await openMenu();
        fireEvent.click(screen.getByRole('menuitem', { name: 'Danh mục mới' }));
        const input = (await screen.findByRole('textbox', {
            name: 'Tên danh mục',
        })) as HTMLInputElement;
        input.value = 'Danh mục của tôi';
        fireEvent.submit(input.form!);
        expect(screen.getByText('Tên này đã được dùng')).toBeTruthy();
        input.value = 'Banks';
        fireEvent.submit(input.form!);
        expect(lists.state.lists.map((l) => l.name)).toEqual(['', 'Banks']);
        expect(screen.queryByRole('textbox', { name: 'Tên danh mục' })).toBeNull();
    });

    it('clearing the list offers an undo that brings the symbols back', async () => {
        const { lists } = setup();
        // Vùng đọc to phải có sẵn trước câu báo, thì trình đọc màn hình mới đọc câu thêm vào.
        const region = screen.getByRole('status');
        expect(region.textContent).toBe('');
        await openMenu();
        fireEvent.click(screen.getByRole('menuitem', { name: 'Xoá hết mã' }));
        expect(lists.state.lists[0]!.symbols).toEqual([]);
        expect(screen.getByRole('status')).toBe(region);
        expect(region.textContent).toContain('Đã xoá hết mã');
        fireEvent.click(screen.getByRole('button', { name: 'Hoàn tác' }));
        expect(lists.state.lists[0]!.symbols).toEqual(['FPT', 'VCB']);
        expect(screen.queryByRole('button', { name: 'Hoàn tác' })).toBeNull();
    });

    it('tells the reader when the browser will not save', () => {
        storage.setItem = () => {
            throw new DOMException('blocked', 'SecurityError');
        };
        const { actions } = setup();
        const region = screen.getByRole('status');
        expect(screen.queryByText('Không lưu được thay đổi trên trình duyệt này')).toBeNull();
        fireEvent.keyDown(row('FPT'), { key: 'ArrowDown', altKey: true });
        expect(screen.getByRole('status')).toBe(region);
        expect(region.textContent).toBe('Không lưu được thay đổi trên trình duyệt này');
        expect(actions.setSymbol).not.toHaveBeenCalled();
    });

    it('focus moves to the next row after removing one', async () => {
        useSymbols(['FPT', 'VCB', 'HPG']);
        setup();
        await menuReady();
        removeRow('VCB');
        expect(row('HPG').parentElement!.contains(document.activeElement)).toBe(true);
        // Dòng cuối thì về dòng trước.
        removeRow('HPG');
        expect(row('FPT').parentElement!.contains(document.activeElement)).toBe(true);
        // Danh mục rỗng thì về nút menu.
        removeRow('FPT');
        expect(document.activeElement).toBe(menuButton());
    });

    it('focus returns to the menu button after renaming', async () => {
        setup();
        await openMenu();
        fireEvent.click(screen.getByRole('menuitem', { name: 'Danh mục mới' }));
        const input = (await screen.findByRole('textbox', {
            name: 'Tên danh mục',
        })) as HTMLInputElement;
        await vi.waitFor(() => expect(document.activeElement).toBe(input));
        input.value = 'Banks';
        fireEvent.submit(input.form!);
        expect(document.activeElement).toBe(menuButton());

        await openMenu();
        fireEvent.click(screen.getByRole('menuitem', { name: 'Đổi tên danh mục' }));
        const rename = (await screen.findByRole('textbox', {
            name: 'Tên danh mục',
        })) as HTMLInputElement;
        await vi.waitFor(() => expect(document.activeElement).toBe(rename));
        rename.value = 'Ngân hàng';
        fireEvent.submit(rename.form!);
        expect(document.activeElement).toBe(menuButton());
    });

    it('exports CSV as raw numbers in display units', async () => {
        setup('vi');
        await openMenu();
        fireEvent.click(screen.getByRole('menuitem', { name: 'Xuất .csv' }));
        const [name, text, type] = vi.mocked(download).mock.calls[0]!;
        expect(name).toBe('Danh mục của tôi.csv');
        expect(type).toBe('text/csv');
        const lines = text.split('\n');
        expect(lines[0]).toBe('Mã,Giá,Thay đổi,Thay đổi %');
        expect(lines[1]).toBe('FPT,47.05,0.35,0.75');
        expect(lines[2]).toBe('VCB,,,');
    });
});
