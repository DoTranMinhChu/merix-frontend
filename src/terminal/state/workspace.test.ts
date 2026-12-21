// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRoot } from 'solid-js';
import { DEFAULT_WORKSPACE, LAST_SYMBOL_KEY, WORKSPACE_KEY } from '../workspace/storage';
import { createWorkspaceStore } from './workspace';

/** Kho giả ghi lại mọi lần `setItem`. */
function memoryStorage() {
    const data = new Map<string, string>();
    return {
        data,
        getItem: (k: string) => data.get(k) ?? null,
        setItem: vi.fn((k: string, v: string) => void data.set(k, v)),
        removeItem: (k: string) => void data.delete(k),
        clear: () => data.clear(),
        key: () => null,
        length: 0,
    } satisfies Storage & { data: Map<string, string> };
}

const withStore = <T>(fn: (s: ReturnType<typeof createWorkspaceStore>) => T, opts = {}) =>
    createRoot((dispose) => {
        const store = createWorkspaceStore({
            initial: DEFAULT_WORKSPACE,
            storage: null,
            locale: 'vi',
            ...opts,
        });
        try {
            return fn(store);
        } finally {
            dispose();
        }
    });

afterEach(() => vi.restoreAllMocks());

describe('createWorkspaceStore', () => {
    it('setLayout writes the workspace', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                actions.setLayout('quad');
                expect(ws.layout).toBe('quad');
                expect(storage.data.get(WORKSPACE_KEY)).toContain('"layout":"quad"');
            },
            { storage },
        );
    });

    it('a new symbol in the active slot moves the URL and merix.lastSymbol', () => {
        const storage = memoryStorage();
        const replace = vi.spyOn(history, 'replaceState');
        withStore(
            ({ ws, actions }) => {
                actions.setSymbol(0, 'HPG');
                expect(ws.slots[0]!.symbol).toBe('HPG');
                expect(replace).toHaveBeenCalledWith(null, '', '/en/chart/HPG');
                expect(storage.data.get(LAST_SYMBOL_KEY)).toBe('HPG');
                expect(document.title).toContain('HPG chart');
                expect(ws.recentSymbols[0]).toBe('HPG');
            },
            { storage, locale: 'en' },
        );
    });

    it('a new symbol in another slot leaves the URL alone', () => {
        const replace = vi.spyOn(history, 'replaceState');
        withStore(({ ws, actions }) => {
            actions.setLayout('quad');
            actions.setSymbol(2, 'SSI');
            expect(ws.slots[2]!.symbol).toBe('SSI');
            expect(replace).not.toHaveBeenCalled();
        });
    });

    it('does not keep a drawer toggle (persist=false) in later writes', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                actions.setSidebar({ collapsed: true }, false);
                expect(ws.sidebar.collapsed).toBe(true);
                expect(storage.setItem).not.toHaveBeenCalled();
                actions.setUiScale(1.15);
                expect(storage.data.get(WORKSPACE_KEY)).toContain('"collapsed":false');
            },
            { storage },
        );
    });

    it('a persisted sidebar change does not save an earlier drawer toggle', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                actions.setSidebar({ collapsed: true }, false);
                actions.setSidebar({ width: 400 });
                expect(ws.sidebar).toMatchObject({ collapsed: true, width: 400 });
                const saved = JSON.parse(storage.data.get(WORKSPACE_KEY)!);
                expect(saved.sidebar).toMatchObject({ collapsed: false, width: 400 });
            },
            { storage },
        );
    });

    it('setTools merges and writes the workspace', () => {
        const storage = memoryStorage();
        withStore(
            ({ ws, actions }) => {
                actions.setTools({ magnet: true });
                expect(ws.tools).toEqual({ cursor: 'cross', magnet: true, stay: false });
                const saved = JSON.parse(storage.data.get(WORKSPACE_KEY)!);
                expect(saved.tools).toEqual({ cursor: 'cross', magnet: true, stay: false });
                actions.setTools({ cursor: 'eraser' });
                expect(ws.tools).toEqual({ cursor: 'eraser', magnet: true, stay: false });
            },
            { storage },
        );
    });

    it('points the "Chart" nav tab at the new active symbol', () => {
        document.body.innerHTML = '<a data-nav="chart" href="/en/chart/FPT">Chart</a>';
        vi.spyOn(history, 'replaceState');
        withStore(
            ({ actions }) => {
                actions.setSymbol(0, 'HPG');
                expect(document.querySelector('a[data-nav="chart"]')?.getAttribute('href')).toBe(
                    '/en/chart/HPG',
                );
            },
            { locale: 'en' },
        );
    });

    it('does not mutate the initial workspace', () => {
        withStore(({ actions }) => actions.setSymbol(0, 'HPG'));
        expect(DEFAULT_WORKSPACE.slots[0]!.symbol).toBe('VNINDEX');
    });

    it('runs every action without storage', () => {
        withStore(({ ws, actions }) => {
            expect(() => {
                actions.setLayout('eight');
                actions.focusSlot(3);
                actions.setSymbol(3, 'FPT');
                actions.setTimeframe(3, '1W');
                actions.setSlot(3, { seriesType: 'line', range: '1Y' });
                actions.toggleQuick(3, 'ma20');
                actions.setSync('symbol', true);
                actions.toggleMaximize(3);
                actions.setUiScale(1.3);
                actions.setSidebar({ page: 'details' });
                actions.toggleFavourite('FPT');
            }).not.toThrow();
            expect(ws.activeSlot).toBe(3);
            expect(ws.maximizedSlot).toBe(3);
            expect(ws.slots[3]).toMatchObject({
                symbol: 'FPT',
                timeframe: '1W',
                seriesType: 'line',
                range: '1Y',
            });
            expect(ws.slots[3]!.quick).not.toContain('ma20');
            expect(ws.favouriteSymbols).toEqual(['FPT']);
        });
    });
});
