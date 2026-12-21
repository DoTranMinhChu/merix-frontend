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

vi.mock('../chartCell', async () => {
    const { fakeDrawings } = await import('../drawings/fakeDrawings');
    return {
        mountChartCell: (_el: HTMLElement, opts: { state: { symbol: string } }) => {
            mount(opts.state.symbol);
            const off = () => () => {};
            const drawings = fakeDrawings();
            return {
                chart: {
                    bars: () => [],
                    paneRect: () => ({ x: 0, y: 0, width: 700, height: 400 }),
                    subscribeLayoutChange: () => () => {},
                    drawings: () => drawings,
                    setCrosshairStyle() {},
                    subscribeMeasure: () => () => {},
                    subscribeContextMenu: () => () => {},
                },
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
    };
});

const tt = terminalT('vi');
let data: Map<string, string>;
/** Lịch sử giả: một chồng mục (trạng thái, URL); `back` bỏ đỉnh rồi phát `popstate` như trình duyệt. */
let stack: { state: unknown; url: string }[];
const top = () => stack.at(-1)!;
const states = () => stack.map((e) => e.state);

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
    stack = [{ state: null, url: '/chart/' + DEFAULT_WORKSPACE.slots[0]!.symbol }];
    vi.spyOn(history, 'state', 'get').mockImplementation(() => top().state);
    vi.spyOn(history, 'pushState').mockImplementation(
        (state, _t, url) => void stack.push({ state, url: String(url ?? top().url) }),
    );
    vi.spyOn(history, 'replaceState').mockImplementation((state, _t, url) => {
        stack[stack.length - 1] = { state, url: String(url ?? top().url) };
    });
    vi.spyOn(history, 'back').mockImplementation(() => {
        stack.pop();
        window.dispatchEvent(new PopStateEvent('popstate', { state: top().state }));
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
    const symbol = DEFAULT_WORKSPACE.slots[layout.activeSlot ?? 0]!.symbol;
    top().url = '/chart/' + symbol;
    render(() => <Terminal symbol={symbol} locale="vi" />);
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

    it.each(['button', 'escape', 'pick'] as const)(
        'the watchlist page takes focus and gives it back to its tab (%s)',
        (how) => {
            open();
            const watch = tab(tt('phone.tab.watchlist'));
            // Chạm trên điện thoại thường không đặt tiêu điểm lên nút: không focus trước.
            fireEvent.click(watch);
            const page = document.querySelector<HTMLElement>('.sidebar.drawer')!;
            expect(page.contains(document.activeElement)).toBe(true);
            if (how === 'button')
                fireEvent.click(within(page).getByRole('button', { name: tt('phone.back') }));
            else if (how === 'escape') fireEvent.keyDown(page, { key: 'Escape' });
            else {
                const vcb = [...page.querySelectorAll<HTMLElement>('.watchlist-row')].find(
                    (r) => r.querySelector('.ticker')?.textContent === 'VCB',
                )!;
                vcb.focus();
                fireEvent.click(vcb);
            }
            expect(document.querySelector('.sidebar')).toBeNull();
            expect(document.activeElement).toBe(watch);
        },
    );

    it('More pushes a history entry; Back closes it', () => {
        open();
        fireEvent.click(tab(tt('phone.tab.more')));
        expect(history.pushState).toHaveBeenCalledWith({ merixSheet: expect.any(String) }, '');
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
        expect(states()).toEqual([null]);
    });

    it('closing with the button many times leaves no history behind', () => {
        open();
        for (let i = 0; i < 3; i++) {
            fireEvent.click(tab(tt('phone.tab.more')));
            fireEvent.click(within(drawer()!).getByRole('button', { name: tt('phone.back') }));
            expect(drawer()).toBeNull();
        }
        expect(states()).toEqual([null]);
        expect(document.activeElement).toBe(tab(tt('phone.tab.more')));
        // Sang thẻ khác khi ngăn đang mở cũng trả mục lịch sử.
        fireEvent.click(tab(tt('phone.tab.more')));
        fireEvent.click(tab(tt('phone.tab.watchlist')));
        expect(drawer()).toBeNull();
        expect(states()).toEqual([null]);
    });

    it.each(['button', 'escape', 'back'] as const)(
        'the URL keeps the new symbol after More closes (%s)',
        (how) => {
            open({ layout: 'eight', activeSlot: 3 });
            const before = slots()[0]!.dataset.symbol!;
            fireEvent.click(tab(tt('phone.tab.more')));
            // Lưới nhỏ hơn: ô 4 không còn, ô đang chọn về ô 1, mã đổi ngay trong ngăn.
            fireEvent.click(
                within(drawer()!).getByRole('button', { name: new RegExp(tt('toolbar.layout')) }),
            );
            fireEvent.click(screen.getByRole('menuitemradio', { name: tt('layout.single') }));
            const now = slots()[0]!.dataset.symbol!;
            expect(now).not.toBe(before);
            if (how === 'button')
                fireEvent.click(within(drawer()!).getByRole('button', { name: tt('phone.back') }));
            else if (how === 'escape') fireEvent.keyDown(drawer()!, { key: 'Escape' });
            else history.back();
            expect(drawer()).toBeNull();
            expect(states()).toEqual([null]);
            expect(top().url).toBe('/chart/' + now);
        },
    );

    it.each([true, 'old'])(
        "a sheet marker from an earlier page load (%s) is not this drawer's",
        (old) => {
            open();
            top().state = { merixSheet: old };
            fireEvent.click(tab(tt('phone.tab.more')));
            expect(history.pushState).toHaveBeenCalledTimes(1);
            fireEvent.click(within(drawer()!).getByRole('button', { name: tt('phone.back') }));
            // Chỉ bỏ mục của chính ngăn, không lùi khỏi trang.
            expect(states()).toEqual([{ merixSheet: old }]);
            expect(drawer()).toBeNull();
        },
    );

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
