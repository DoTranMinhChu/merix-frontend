// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library';
import { terminalT } from '../i18n';
import { LAYOUT_QUERIES } from '../workspace/layout-mode';
import { DEFAULT_WORKSPACE, WORKSPACE_KEY } from '../workspace/storage';
import { WATCHLISTS_KEY } from '../workspace/watchlists';
import { Terminal } from './Terminal';

const mount = vi.fn();
const destroyed: string[] = [];

vi.mock('../chartCell', () => ({
    mountChartCell: (_el: HTMLElement, opts: { state: { symbol: string } }) => {
        mount(opts.state.symbol);
        const off = () => () => {};
        return {
            chart: { bars: () => [] },
            setState: async () => {},
            destroy: () => destroyed.push(opts.state.symbol),
            readout: () => ({ bar: null, prevClose: null, quick: [] }),
            onCrosshair: off,
            onVisibleRange: off,
            showLinkedCrosshair() {},
            setVisibleTimeRange() {},
            onStatus: off,
        };
    },
}));

const tt = terminalT('vi');
let data: Map<string, string>;
/** Lịch sử giả: một chồng trạng thái; `back` bỏ đỉnh rồi phát `popstate` như trình duyệt. */
let stack: unknown[];

beforeEach(() => {
    mount.mockClear();
    destroyed.length = 0;
    data = new Map([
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
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        removeItem: (k: string) => void data.delete(k),
    });
    // Điện thoại: chỉ câu media của `phone` khớp.
    vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query === LAYOUT_QUERIES.phone,
        media: query,
        addEventListener() {},
        removeEventListener() {},
    }));
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ items: [] }))),
    );
    stack = [null];
    vi.spyOn(history, 'state', 'get').mockImplementation(() => stack.at(-1));
    vi.spyOn(history, 'pushState').mockImplementation((state) => void stack.push(state));
    vi.spyOn(history, 'replaceState').mockImplementation((state) => {
        stack[stack.length - 1] = state;
    });
    vi.spyOn(history, 'back').mockImplementation(() => {
        stack.pop();
        window.dispatchEvent(new PopStateEvent('popstate', { state: stack.at(-1) }));
    });
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const slots = () => [...document.querySelectorAll<HTMLElement>('[data-slot]')];
const tabBar = () => document.querySelector<HTMLElement>('nav.mobile-tab-bar')!;
const tab = (name: string) => within(tabBar()).getByRole('button', { name });
const drawer = () => document.querySelector<HTMLElement>('.more-drawer');

function open(layout: Partial<typeof DEFAULT_WORKSPACE> = {}) {
    data.set(WORKSPACE_KEY, JSON.stringify({ ...DEFAULT_WORKSPACE, ...layout }));
    render(() => <Terminal symbol={DEFAULT_WORKSPACE.slots[0]!.symbol} locale="vi" />);
}

describe('phone layout', () => {
    it('mounts one engine for the eight-chart grid, with a "Chart 1/8" switcher', () => {
        open({ layout: 'eight', activeSlot: 0 });
        expect(document.querySelector('.terminal')?.getAttribute('data-layout')).toBe('phone');
        expect(slots()).toHaveLength(1);
        expect(mount).toHaveBeenCalledTimes(1);
        const switcher = screen.getByRole('button', { name: new RegExp(tt('phone.slots')) });
        expect(switcher.textContent).toBe(tt('phone.slot', { n: 1, count: 8 }));
        // Trên điện thoại thanh trên chỉ còn nút mã, nhóm khung và nút chuyển biểu đồ.
        expect(screen.queryByRole('button', { name: tt('toolbar.layout') })).toBeNull();
    });

    it('the switcher shows slot 3 and destroys the old cell', () => {
        open({ layout: 'eight', activeSlot: 0 });
        const first = slots()[0]!.dataset.symbol!;
        fireEvent.click(screen.getByRole('button', { name: new RegExp(tt('phone.slots')) }));
        const item = screen.getByRole('menuitemradio', {
            name: new RegExp(tt('phone.slot', { n: 4, count: 8 })),
        });
        fireEvent.click(item);
        expect(slots()).toHaveLength(1);
        expect(document.querySelector('[data-slot="3"]')).toBeTruthy();
        expect(destroyed).toEqual([first]);
        expect(mount).toHaveBeenCalledTimes(2);
    });

    it('a single chart needs no switcher', () => {
        open({ layout: 'single' });
        expect(screen.queryByRole('button', { name: new RegExp(tt('phone.slots')) })).toBeNull();
    });

    it('the tab bar has three tabs with the chart current', () => {
        open();
        expect(tabBar().getAttribute('aria-label')).toBe(tt('phone.tabs'));
        expect(within(tabBar()).getAllByRole('button')).toHaveLength(3);
        expect(tab(tt('phone.tab.chart')).getAttribute('aria-current')).toBe('page');
        expect(tab(tt('phone.tab.more')).hasAttribute('aria-current')).toBe(false);
    });

    it('picking VCB on the watchlist page goes back to the chart with VCB', () => {
        open();
        fireEvent.click(tab(tt('phone.tab.watchlist')));
        expect(tab(tt('phone.tab.watchlist')).getAttribute('aria-current')).toBe('page');
        const row = [...document.querySelectorAll<HTMLElement>('.watchlist-row')].find(
            (r) => r.querySelector('.ticker')?.textContent === 'VCB',
        )!;
        fireEvent.click(row);
        expect(tab(tt('phone.tab.chart')).getAttribute('aria-current')).toBe('page');
        expect(document.querySelector('.watchlist')).toBeNull();
        expect(slots()[0]!.dataset.symbol).toBe('VCB');
    });

    it('More pushes a history entry; Back closes it', () => {
        open();
        fireEvent.click(tab(tt('phone.tab.more')));
        expect(history.pushState).toHaveBeenCalledWith({ merixSheet: true }, '');
        expect(drawer()).toBeTruthy();
        expect(drawer()!.contains(document.activeElement)).toBe(true);
        // Nút Back của điện thoại: trình duyệt đã bỏ mục lịch sử rồi mới báo.
        stack.pop();
        window.dispatchEvent(new PopStateEvent('popstate'));
        expect(drawer()).toBeNull();
        expect(history.back).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(tab(tt('phone.tab.more')));
    });

    it('Escape closes More and gives focus back to the More tab', () => {
        open();
        fireEvent.click(tab(tt('phone.tab.more')));
        fireEvent.keyDown(drawer()!, { key: 'Escape' });
        expect(drawer()).toBeNull();
        expect(document.activeElement).toBe(tab(tt('phone.tab.more')));
        expect(stack).toEqual([null]);
    });

    it('closing with the button many times leaves no history behind', () => {
        open();
        for (let i = 0; i < 3; i++) {
            fireEvent.click(tab(tt('phone.tab.more')));
            fireEvent.click(within(drawer()!).getByRole('button', { name: tt('phone.back') }));
            expect(drawer()).toBeNull();
        }
        expect(stack).toEqual([null]);
        expect(document.activeElement).toBe(tab(tt('phone.tab.more')));
        // Sang thẻ khác khi ngăn đang mở cũng trả mục lịch sử.
        fireEvent.click(tab(tt('phone.tab.more')));
        fireEvent.click(tab(tt('phone.tab.watchlist')));
        expect(drawer()).toBeNull();
        expect(stack).toEqual([null]);
    });

    it('Escape inside a menu in More closes only the menu', () => {
        open();
        fireEvent.click(tab(tt('phone.tab.more')));
        fireEvent.click(within(drawer()!).getByRole('button', { name: /Kiểu biểu đồ/ }));
        const menu = screen.getByRole('menu');
        fireEvent.keyDown(within(menu).getAllByRole('menuitemradio')[0]!, { key: 'Escape' });
        expect(screen.queryByRole('menu')).toBeNull();
        expect(drawer()).toBeTruthy();
        // Esc đã có người nhận (`defaultPrevented`) cũng không đóng ngăn.
        const taken = new KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
        });
        taken.preventDefault();
        drawer()!.dispatchEvent(taken);
        expect(drawer()).toBeTruthy();
    });

    it('More holds symbol info, the chart type, the grid, the interface size and the asset link', () => {
        open();
        fireEvent.click(tab(tt('phone.tab.more')));
        const d = within(drawer()!);
        expect(d.getByRole('button', { name: new RegExp(tt('toolbar.layout')) })).toBeTruthy();
        expect(d.getByRole('button', { name: new RegExp(tt('toolbar.uiScale')) })).toBeTruthy();
        expect(d.getByRole('link', { name: tt('details.openAssetPage') })).toBeTruthy();
    });

    it('the phone keyboard (a height-only resize) keeps the symbol search open', () => {
        open();
        fireEvent.click(screen.getByRole('button', { name: new RegExp(tt('search.symbol')) }));
        const input = screen.getByRole('combobox');
        input.focus();
        window.dispatchEvent(new Event('resize'));
        expect(screen.queryByRole('combobox')).toBeTruthy();
        // Đổi chiều ngang (xoay máy) thì vẫn đóng.
        const width = window.innerWidth;
        Object.defineProperty(window, 'innerWidth', { value: width + 100, configurable: true });
        window.dispatchEvent(new Event('resize'));
        expect(screen.queryByRole('combobox')).toBeNull();
        Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
    });
});
