// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createWorkspaceStore } from '../state/workspace';
import { currentLayoutMode, LAYOUT_QUERIES, type LayoutMode } from '../workspace/layout-mode';
import { DEFAULT_WORKSPACE, WORKSPACE_KEY, type TerminalWorkspace } from '../workspace/storage';
import { WATCHLISTS_KEY } from '../workspace/watchlists';
import { Sidebar } from './Sidebar';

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
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) =>
            new URL(url, 'http://x').searchParams.get('kind') === 'forecast'
                ? new Response(JSON.stringify({ code: 'FORECAST_NOT_READY' }), { status: 404 })
                : new Response(JSON.stringify({ items: [] })),
        ),
    );
    vi.spyOn(history, 'replaceState').mockImplementation(() => {});
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

function setup(mode: () => LayoutMode, initial: Partial<TerminalWorkspace> = {}) {
    let setSidebar!: ReturnType<typeof vi.fn>;
    let setSymbol!: ReturnType<typeof vi.fn>;
    render(() => {
        const store = createWorkspaceStore({
            initial: { ...DEFAULT_WORKSPACE, ...initial },
            storage,
            locale: 'vi',
        });
        setSidebar = vi.fn(store.actions.setSidebar);
        setSymbol = vi.fn(store.actions.setSymbol);
        return (
            <div class="terminal-body">
                <Sidebar
                    ws={store.ws}
                    actions={{ ...store.actions, setSidebar, setSymbol }}
                    locale="vi"
                    mode={mode}
                    storage={storage}
                />
            </div>
        );
    });
    return { setSidebar, setSymbol };
}
const page = (name: string) => screen.getByRole('button', { name });
const savedSidebar = () =>
    data.has(WORKSPACE_KEY) ? JSON.parse(data.get(WORKSPACE_KEY)!).sidebar : null;

describe('Sidebar', () => {
    it('the open page button folds the panel; another page shows symbol info', () => {
        const { setSidebar } = setup(() => 'desktop');
        expect(document.querySelector('.watchlist')).toBeTruthy();
        fireEvent.click(page('Chi tiết mã'));
        expect(document.querySelector('.symbol-info')).toBeTruthy();
        expect(document.querySelector('.watchlist')).toBeNull();
        fireEvent.click(page('Chi tiết mã'));
        expect(setSidebar).toHaveBeenLastCalledWith({ collapsed: true }, true);
        expect(document.querySelector('.sidebar')).toBeNull();
        expect(savedSidebar()).toMatchObject({ collapsed: true, page: 'details' });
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

    it('tablet: a drawer that starts folded, is never saved folded, and closes on a pick', () => {
        vi.stubGlobal('matchMedia', (query: string) => ({
            matches: query === LAYOUT_QUERIES.tablet,
            addEventListener() {},
            removeEventListener() {},
        }));
        const { setSymbol } = setup(() => currentLayoutMode());
        expect(document.querySelector('.sidebar')).toBeNull();
        expect(storage.setItem).not.toHaveBeenCalledWith(WORKSPACE_KEY, expect.anything());
        expect(screen.queryByRole('separator')).toBeNull();

        fireEvent.click(page('Danh mục theo dõi'));
        expect(document.querySelector('.sidebar.drawer')).toBeTruthy();
        // Bấm vùng tối bên ngoài thì đóng.
        fireEvent.click(document.querySelector('.sidebar-backdrop')!);
        expect(document.querySelector('.sidebar')).toBeNull();

        fireEvent.click(page('Danh mục theo dõi'));
        const vcb = [...document.querySelectorAll<HTMLElement>('.watchlist-row')].find(
            (r) => r.querySelector('.ticker')?.textContent === 'VCB',
        )!;
        fireEvent.click(vcb);
        expect(setSymbol).toHaveBeenCalledWith(0, 'VCB');
        expect(document.querySelector('.sidebar')).toBeNull();
        // Đổi mã thì không gian làm việc được ghi, nhưng thanh bên ghi theo bản đã lưu (mở).
        expect(savedSidebar()).toMatchObject({ collapsed: false });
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
