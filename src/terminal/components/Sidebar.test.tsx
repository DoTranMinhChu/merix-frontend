// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { createDrawingStore } from '../state/drawing';
import { createNotices, type NoticeStore } from '../state/notices';
import { createWatchlistStore } from '../state/watchlists';
import { createWorkspaceStore } from '../state/workspace';
import { currentLayoutMode, LAYOUT_QUERIES, type LayoutMode } from '../workspace/layout-mode';
import { DEFAULT_WORKSPACE, WORKSPACE_KEY, type TerminalWorkspace } from '../workspace/storage';
import { WATCHLISTS_KEY } from '../workspace/watchlists';
import { Sidebar } from './Sidebar';
import { fakeMarket } from './symbol/fixture';
import { createSymbolAbout } from './symbol/overview';

// Đếm số lần module cây đối tượng được nạp, và giả một lần tải chunk hỏng (mất mạng, bản mới).
const treeLoads = vi.hoisted(() => ({ count: 0, fail: false }));
vi.mock('./drawing/ObjectTree', async (importOriginal) => {
    treeLoads.count++;
    if (treeLoads.fail) throw new Error('chunk failed');
    return importOriginal();
});

const browserLoads = vi.hoisted(() => ({ count: 0 }));
vi.mock('./indicators/IndicatorBrowser', async (importOriginal) => {
    browserLoads.count++;
    return importOriginal();
});

// Biên dịch sẵn module thật của hai bảng (không qua mock nên không tính lần nạp): lần biên dịch
// đầu lúc cả bộ chạy song song có thể quá hạn chờ của `findBy…`.
beforeAll(async () => {
    await Promise.all([
        vi.importActual('./symbol/SymbolPanels'),
        vi.importActual('./drawing/ObjectTree'),
        vi.importActual('./indicators/IndicatorBrowser'),
        import('./Watchlist'),
    ]);
}, 30_000);

let data: Map<string, string>;
let storage: Storage & { setItem: ReturnType<typeof vi.fn> };

beforeEach(() => {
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
    storage = {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: vi.fn((k: string, v: string) => void data.set(k, v)),
        removeItem: (k: string) => void data.delete(k),
    } as unknown as typeof storage;
    vi.stubGlobal('fetch', vi.fn(fakeMarket));
    vi.spyOn(history, 'replaceState').mockImplementation(() => {});
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    // Ca hỏng giữa chừng không để cờ lại cho ca sau.
    treeLoads.fail = false;
    treeLoads.count = 0;
});

function setup(mode: () => LayoutMode, initial: Partial<TerminalWorkspace> = {}) {
    let setSidebar!: ReturnType<typeof vi.fn>;
    let setSymbol!: ReturnType<typeof vi.fn>;
    let notices!: NoticeStore;
    render(() => {
        const store = createWorkspaceStore({
            initial: {
                ...DEFAULT_WORKSPACE,
                sidebar: { ...DEFAULT_WORKSPACE.sidebar, page: 'watchlist' },
                ...initial,
            },
            storage,
            locale: 'vi',
        });
        setSidebar = vi.fn(store.actions.setSidebar);
        setSymbol = vi.fn(store.actions.setSymbol);
        notices = createNotices();
        // Dựng ngoài JSX: prop là getter, mỗi lần đọc sẽ dựng một bộ tải mới.
        const about = createSymbolAbout(() => store.ws.slots[store.ws.activeSlot]!.symbol, {
            overview: () => true,
            forecast: () => true,
        });
        const drawing = createDrawingStore({ workspace: store, storage: null, notices });
        return (
            <div class="terminal-body">
                <Sidebar
                    ws={store.ws}
                    actions={{ ...store.actions, setSidebar, setSymbol }}
                    locale="vi"
                    mode={mode}
                    storage={storage}
                    drawing={drawing}
                    notices={notices}
                    lists={createWatchlistStore(storage)}
                    about={about}
                />
            </div>
        );
    });
    return { setSidebar, setSymbol, notices };
}
const page = (name: string) => screen.getByRole('button', { name });
/** Danh mục theo dõi nạp chậm: chờ dòng của mã. */
const row = (symbol: string) =>
    vi.waitFor(() => {
        const found = [...document.querySelectorAll<HTMLElement>('.watchlist-row')].find(
            (r) => r.querySelector('.ticker')?.textContent === symbol,
        );
        expect(found).toBeTruthy();
        return found!;
    });
const savedSidebar = () =>
    data.has(WORKSPACE_KEY) ? JSON.parse(data.get(WORKSPACE_KEY)!).sidebar : null;

describe('Sidebar', () => {
    it('the open page button folds the panel; another page shows the forecast', async () => {
        const { setSidebar } = setup(() => 'desktop');
        await row('FPT');
        fireEvent.click(page('Dự báo'));
        // Ngăn của mã nạp chậm: lần đầu nạp module thật, máy bận có thể quá 1 giây mặc định.
        await vi.waitFor(() => expect(document.querySelector('.symbol-panels')).toBeTruthy(), {
            timeout: 3000,
        });
        expect(document.querySelector('.watchlist')).toBeNull();
        fireEvent.click(page('Dự báo'));
        expect(setSidebar).toHaveBeenLastCalledWith({ collapsed: true }, true);
        expect(document.querySelector('.sidebar')).toBeNull();
        expect(savedSidebar()).toMatchObject({ collapsed: true, page: 'forecast' });
    });

    // Chạy trước ca nạp được: module đã nạp xong thì import sau không hỏng nữa.
    it('objects page that fails to load shows the watchlist with a notice, and stays the saved page', async () => {
        treeLoads.fail = true;
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { notices } = setup(() => 'desktop');
        fireEvent.click(page('Cây đối tượng'));
        await row('FPT');
        // Mạng hỏng không phải lựa chọn của người dùng: lần sau vẫn mở trang họ đã chọn.
        expect(savedSidebar()).toMatchObject({ page: 'objects', collapsed: false });
        expect(notices.list().map((n) => n.key)).toEqual(['panel.loadFailed']);
        // Lỗi thật được in ra để còn lần nguyên do.
        expect(logged).toHaveBeenCalled();
    });

    it('phone: a page that fails to load goes back to the chart, not to the full-screen watchlist', async () => {
        treeLoads.fail = true;
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const { notices, setSidebar } = setup(() => 'phone');
        setSidebar({ page: 'objects', collapsed: false }, false);
        await vi.waitFor(() =>
            expect(notices.list().map((n) => n.key)).toEqual(['panel.loadFailed']),
        );
        expect(document.querySelector('.sidebar')).toBeNull();
    });

    it('objects page is lazy', async () => {
        setup(() => 'desktop');
        expect(treeLoads.count).toBe(0);
        fireEvent.click(page('Cây đối tượng'));
        expect(page('Cây đối tượng').getAttribute('aria-pressed')).toBe('true');
        await screen.findByText('Chưa có gì được vẽ trên biểu đồ này.');
        expect(treeLoads.count).toBe(1);
        expect(document.querySelector('.sidebar')?.getAttribute('aria-label')).toBe(
            'Cây đối tượng',
        );
        expect(savedSidebar()).toMatchObject({ page: 'objects' });
    });

    it('indicators page is lazy', async () => {
        setup(() => 'desktop');
        expect(browserLoads.count).toBe(0);
        fireEvent.click(page('Chỉ báo'));
        expect(page('Chỉ báo').getAttribute('aria-pressed')).toBe('true');
        // Dạng bảng: không có nền tối, không là hộp thoại.
        await vi.waitFor(() =>
            expect(document.querySelector('.indicator-browser.panel')).toBeTruthy(),
        );
        expect(browserLoads.count).toBe(1);
        expect(document.querySelector('.indicator-backdrop')).toBeNull();
        expect(document.querySelector('.sidebar')?.getAttribute('aria-label')).toBe('Chỉ báo');
        expect(savedSidebar()).toMatchObject({ page: 'indicators' });

        // Chọn thì thêm vào ô đang chọn.
        const rsi = [
            ...document.querySelectorAll<HTMLElement>('.indicator-browser [role=option]'),
        ].find((row) => row.querySelector('.search-label')?.textContent === 'RSI')!;
        fireEvent.click(rsi);
        const saved = JSON.parse(data.get(WORKSPACE_KEY)!);
        expect(
            saved.slots[saved.activeSlot].indicators.map((i: { defId: string }) => i.defId),
        ).toContain('rsi');
    });

    it('Resizer: ArrowLeft widens by 16 and stops at 560', () => {
        setup(() => 'desktop', { sidebar: { collapsed: false, width: 500, page: 'watchlist' } });
        const handle = screen.getByRole('separator', { name: 'Đổi rộng bảng bên' });
        expect(handle.getAttribute('aria-valuemin')).toBe('260');
        expect(handle.getAttribute('aria-valuemax')).toBe('560');
        fireEvent.keyDown(handle, { key: 'ArrowLeft' });
        expect(handle.getAttribute('aria-valuenow')).toBe('516');
        for (let i = 0; i < 8; i += 1) fireEvent.keyDown(handle, { key: 'ArrowLeft' });
        expect(handle.getAttribute('aria-valuenow')).toBe('560');
        expect(savedSidebar()).toMatchObject({ width: 560 });
    });

    it('tablet: a drawer that starts folded, is never saved folded, and closes on a pick', async () => {
        vi.stubGlobal('matchMedia', (query: string) => ({
            matches: query === LAYOUT_QUERIES.tablet,
            addEventListener() {},
            removeEventListener() {},
        }));
        const { setSymbol } = setup(() => currentLayoutMode());
        expect(document.querySelector('.sidebar')).toBeNull();
        expect(storage.setItem).not.toHaveBeenCalledWith(WORKSPACE_KEY, expect.anything());
        expect(document.querySelector('.sidebar-resizer')).toBeNull();

        fireEvent.click(page('Danh mục theo dõi'));
        expect(document.querySelector('.sidebar.drawer')).toBeTruthy();
        // Bấm vùng tối bên ngoài thì đóng.
        fireEvent.click(document.querySelector('.sidebar-backdrop')!);
        expect(document.querySelector('.sidebar')).toBeNull();

        fireEvent.click(page('Danh mục theo dõi'));
        fireEvent.click(await row('VCB'));
        expect(setSymbol).toHaveBeenCalledWith(0, 'VCB');
        expect(document.querySelector('.sidebar')).toBeNull();
        // Đổi mã thì không gian làm việc được ghi, nhưng thanh bên ghi theo bản đã lưu (mở).
        expect(savedSidebar()).toMatchObject({ collapsed: false });
    });

    it('tablet drawer: Tab stays inside, and it is a modal; a docked side bar is not', async () => {
        const [mode, setMode] = createSignal<LayoutMode>('tablet');
        setup(mode);
        const opener = page('Danh mục theo dõi');
        fireEvent.click(opener);
        await row('VCB');
        const aside = document.querySelector<HTMLElement>('.sidebar.drawer')!;
        expect(aside.getAttribute('aria-modal')).toBe('true');
        const close = screen.getByRole('button', { name: 'Đóng bảng bên' });
        close.focus();
        fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
        const last = document.activeElement as HTMLElement;
        expect([aside.contains(last), last === close]).toEqual([true, false]);
        expect(fireEvent.keyDown(last, { key: 'Tab' })).toBe(false);
        expect(document.activeElement).toBe(close);
        setMode('desktop');
        const docked = document.querySelector('.sidebar')!;
        expect(docked.hasAttribute('aria-modal')).toBe(false);
        expect(fireEvent.keyDown(docked, { key: 'Tab' })).toBe(true);
    });

    it('a side bar another page closed stays closed after the window was narrow', () => {
        const [mode, setMode] = createSignal<LayoutMode>('desktop');
        let query = '';
        vi.stubGlobal('matchMedia', (asked: string) => ({ matches: asked === query }));
        const resize = (next: 'desktop' | 'tablet') => {
            query = next === 'tablet' ? LAYOUT_QUERIES.tablet : '';
            setMode(next);
        };
        const otherPage = (collapsed: boolean) => {
            const sidebar = { ...DEFAULT_WORKSPACE.sidebar, page: 'watchlist', collapsed };
            data.set(WORKSPACE_KEY, JSON.stringify({ ...DEFAULT_WORKSPACE, sidebar }));
            const event = new StorageEvent('storage', { key: WORKSPACE_KEY });
            Object.defineProperty(event, 'isTrusted', { value: true });
            window.dispatchEvent(event);
        };
        const open = () => document.querySelector('.sidebar') !== null;
        setup(mode);
        expect(open()).toBe(true);
        otherPage(true);
        resize('tablet');
        resize('desktop');
        expect(open()).toBe(false);
        // Trang kia mở nó trong lúc cửa sổ này hẹp; rộng lại thì theo, và còn theo tiếp.
        resize('tablet');
        otherPage(false);
        expect(open()).toBe(false);
        resize('desktop');
        expect(open()).toBe(true);
        otherPage(true);
        expect(open()).toBe(false);
    });

    it('tablet drawer: focus goes in on open and back to the opener on ✕, Esc and a pick', async () => {
        setup(() => 'tablet');
        const opener = page('Danh mục theo dõi');
        const openDrawer = () => {
            // Trình duyệt đặt tiêu điểm lên nút được bấm; happy-dom thì không.
            opener.focus();
            fireEvent.click(opener);
            const aside = document.querySelector('.sidebar.drawer')!;
            expect(aside.getAttribute('role')).toBe('dialog');
            expect(aside.contains(document.activeElement)).toBe(true);
        };
        openDrawer();
        fireEvent.click(screen.getByRole('button', { name: 'Đóng bảng bên' }));
        expect(document.querySelector('.sidebar')).toBeNull();
        expect(document.activeElement).toBe(opener);

        openDrawer();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(document.activeElement).toBe(opener);

        openDrawer();
        const vcb = await row('VCB');
        vcb.focus();
        fireEvent.click(vcb);
        expect(document.querySelector('.sidebar')).toBeNull();
        expect(document.activeElement).toBe(opener);
    });

    it('closing the drawer focuses its toggle', () => {
        setup(() => 'tablet');
        const opener = page('Danh mục theo dõi');
        // iPad: chạm không đặt tiêu điểm lên nút, nên lúc mở tiêu điểm vẫn ở `body`.
        fireEvent.pointerDown(opener);
        fireEvent.click(opener);
        expect(document.activeElement).not.toBe(opener);
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(document.querySelector('.sidebar')).toBeNull();
        expect(document.activeElement).toBe(opener);
    });

    it('drawer: Esc closes unless a control inside already took it', () => {
        setup(() => 'tablet');
        fireEvent.click(page('Danh mục theo dõi'));
        const taken = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
        taken.preventDefault();
        document.dispatchEvent(taken);
        expect(document.querySelector('.sidebar')).toBeTruthy();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(document.querySelector('.sidebar')).toBeNull();
    });
});
