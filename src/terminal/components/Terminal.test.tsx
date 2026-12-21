// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, within } from '@solidjs/testing-library';
import { createRoot } from 'solid-js';
import type { CellStatus } from '../chartCell';
import { DEFAULT_WORKSPACE, WORKSPACE_KEY } from '../workspace/storage';
import { ChartLink } from '../workspace/link';
import { createWorkspaceStore } from '../state/workspace';
import { ChartGrid } from './ChartGrid';
import { Terminal } from './Terminal';

interface FakeCell {
    symbol: string;
    setState: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    status(s: CellStatus): void;
}
const cells: FakeCell[] = [];

vi.mock('../chartCell', async () => {
    const { fakeDrawings } = await import('../drawings/fakeDrawings');
    return {
        mountChartCell: (_el: HTMLElement, opts: { state: { symbol: string } }) => {
            const listeners = new Set<(s: CellStatus) => void>();
            const cell: FakeCell = {
                symbol: opts.state.symbol,
                setState: vi.fn(async () => {}),
                destroy: vi.fn(),
                status: (s) => listeners.forEach((cb) => cb(s)),
            };
            cells.push(cell);
            const off = () => () => {};
            const drawings = fakeDrawings();
            return {
                chart: {
                    bars: () => [],
                    paneRect: () => ({ x: 0, y: 0, width: 700, height: 400 }),
                    subscribeLayoutChange: () => () => {},
                    drawings: () => drawings,
                },
                setState: cell.setState,
                destroy: cell.destroy,
                readout: () => ({ bar: null, prevClose: null, quick: [] }),
                onCrosshair: off,
                onVisibleRange: off,
                showLinkedCrosshair() {},
                setVisibleTimeRange() {},
                onStatus(cb: (s: CellStatus) => void) {
                    listeners.add(cb);
                    cb({ kind: 'loading' });
                    return () => listeners.delete(cb);
                },
            };
        },
    };
});

const slots = () => [...document.querySelectorAll<HTMLElement>('[data-slot]')];

let data: Map<string, string>;

beforeEach(() => {
    cells.length = 0;
    // Node 22+ có `localStorage` toàn cục riêng che mất bản của happy-dom: thay bằng kho trong bộ nhớ.
    data = new Map();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
    });
    // Máy tính để bàn: không câu media nào khớp.
    vi.stubGlobal('matchMedia', (query: string) => ({
        matches: false,
        media: query,
        addEventListener() {},
        removeEventListener() {},
    }));
    // Thanh trên hỏi tên mã: trả rỗng, khỏi gọi mạng thật.
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ items: [] }))),
    );
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('Terminal', () => {
    it('opens the stored quad layout with four cells', () => {
        data.set(WORKSPACE_KEY, JSON.stringify({ ...DEFAULT_WORKSPACE, layout: 'quad' }));
        render(() => <Terminal symbol="FPT" locale="vi" />);
        expect(slots()).toHaveLength(4);
        expect(document.querySelector('.terminal')?.getAttribute('data-layout')).toBe('desktop');
    });

    it('puts the URL symbol in the active slot, upper-cased', () => {
        render(() => <Terminal symbol="hpg" locale="vi" />);
        expect(document.querySelector('[data-slot="0"]')?.getAttribute('data-symbol')).toBe('HPG');
        expect(cells[0]?.symbol).toBe('HPG');
    });

    it('still builds one cell when storage throws', () => {
        const blocked = () => {
            throw new DOMException('blocked', 'SecurityError');
        };
        vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
        render(() => <Terminal symbol="FPT" locale="vi" />);
        expect(slots()).toHaveLength(1);
    });

    it('shows the status line until the cell is ready', () => {
        render(() => <Terminal symbol="NOPE" locale="vi" />);
        // Thanh bên cũng có dòng trạng thái (thông báo của danh mục): chỉ lấy dòng của ô.
        const status = within(document.querySelector<HTMLElement>('.chart-grid')!).getByRole(
            'status',
        );
        cells[0]!.status({ kind: 'empty' });
        expect(status.textContent).toBe('Chưa có dữ liệu giá');
        cells[0]!.status({
            kind: 'ready',
            first: '2026-01-02',
            last: '2026-12-18',
            unit: 'VND',
            symbol: 'NOPE',
            priceBasis: null,
        });
        expect(slots()[0]!.getAttribute('data-ready')).toBe('true');
        expect(status.textContent).toBe('');
    });

    it('a drawing notice shows in the terminal status region', async () => {
        data.set(
            'merix.drawings.FPT',
            JSON.stringify({
                version: 1,
                symbol: 'FPT',
                priceBasis: '2026-01-01T00:00:00.000000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
                drawings: [],
            }),
        );
        // API điều chỉnh giá hết giờ: tài liệu không tính lại được.
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) =>
                String(url).includes('adjustments')
                    ? Response.json({ code: 'TIMEOUT' }, { status: 504 })
                    : Response.json({ items: [] }),
            ),
        );
        render(() => <Terminal symbol="FPT" locale="vi" />);
        const region = document.querySelector<HTMLElement>('.terminal-notices')!;
        expect(region.getAttribute('role')).toBe('status');
        expect(region.textContent).toBe('');
        cells[0]!.status({
            kind: 'ready',
            first: '2026-01-02',
            last: '2026-12-18',
            unit: 'VND',
            symbol: 'FPT',
            priceBasis: '2026-12-09T14:20:31.123456Z',
        });
        await vi.waitFor(() =>
            expect(region.textContent).toBe(
                'Chưa tính lại được hình vẽ theo giá điều chỉnh mới; tải lại trang để thử lại',
            ),
        );
    });
});

describe('ChartGrid', () => {
    it('unmounts hidden cells and brings them back with their symbols', () => {
        const store = createRoot(() =>
            createWorkspaceStore({
                initial: { ...DEFAULT_WORKSPACE, layout: 'quad' },
                storage: null,
                locale: 'vi',
            }),
        );
        render(() => (
            <ChartGrid
                ws={store.ws}
                actions={store.actions}
                link={new ChartLink()}
                mode={() => 'desktop'}
                locale="vi"
            />
        ));
        expect(slots()).toHaveLength(4);
        store.actions.setSymbol(2, 'SSI');
        expect(cells[2]!.setState).toHaveBeenCalledWith({ symbol: 'SSI' });

        store.actions.setLayout('single');
        expect(slots()).toHaveLength(1);
        expect(cells.slice(1, 4).every((c) => c.destroy.mock.calls.length === 1)).toBe(true);
        expect(cells[0]!.destroy).not.toHaveBeenCalled();

        store.actions.setLayout('quad');
        expect(slots().map((s) => s.dataset.symbol)).toEqual(['VNINDEX', 'FPT', 'SSI', 'VCB']);
        expect(cells.slice(4).map((c) => c.symbol)).toEqual(['FPT', 'SSI', 'VCB']);
    });
});
