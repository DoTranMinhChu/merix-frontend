// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createRoot } from 'solid-js';
import { createWorkspaceStore } from '../state/workspace';
import { ChartLink } from '../workspace/link';
import { DEFAULT_WORKSPACE, type SyncAxis } from '../workspace/storage';
import { ChartGrid } from './ChartGrid';

type Range = { from: number; to: number };
interface FakeCell {
    setState: ReturnType<typeof vi.fn>;
    showLinkedCrosshair: ReturnType<typeof vi.fn>;
    setVisibleTimeRange: ReturnType<typeof vi.fn>;
    /** Giả người dùng rê chuột hay kéo trên ô này. */
    crosshair(time: number | null, index: number | null): void;
    range(r: Range): void;
}
const cells: FakeCell[] = [];

vi.mock('../chartCell', () => ({
    mountChartCell: () => {
        const crosshair = new Set<(t: number | null, i: number | null) => void>();
        const ranges = new Set<(r: Range) => void>();
        const cell: FakeCell = {
            setState: vi.fn(async () => {}),
            showLinkedCrosshair: vi.fn(),
            // Engine thật phát `onChange` ngay khi đặt khung: ô nhận phát lại trong lúc áp dụng.
            setVisibleTimeRange: vi.fn((r: Range) => ranges.forEach((cb) => cb(r))),
            crosshair: (t, i) => crosshair.forEach((cb) => cb(t, i)),
            range: (r) => ranges.forEach((cb) => cb(r)),
        };
        cells.push(cell);
        const on =
            <T,>(set: Set<T>) =>
            (cb: T) => {
                set.add(cb);
                return () => set.delete(cb);
            };
        return {
            chart: { bars: () => [] },
            setState: cell.setState,
            showLinkedCrosshair: cell.showLinkedCrosshair,
            setVisibleTimeRange: cell.setVisibleTimeRange,
            readout: () => ({ bar: null, prevClose: null, quick: [] }),
            onStatus: () => () => {},
            onCrosshair: on(crosshair),
            onVisibleRange: on(ranges),
            destroy: vi.fn(),
        };
    },
}));

beforeEach(() => {
    cells.length = 0;
});
afterEach(cleanup);

function grid(sync: Partial<Record<SyncAxis, boolean>> = {}) {
    const store = createRoot(() =>
        createWorkspaceStore({
            initial: {
                ...DEFAULT_WORKSPACE,
                layout: 'quad',
                sync: { ...DEFAULT_WORKSPACE.sync, ...sync },
            },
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
    return store;
}

const T = Date.UTC(2026, 11, 17, 17);

describe('ChartGrid sync', () => {
    it('crosshair sync', () => {
        const store = grid({ crosshair: true });
        cells[0]!.crosshair(T, 10);
        expect(cells[1]!.showLinkedCrosshair).toHaveBeenCalledWith(T);
        expect(cells[0]!.showLinkedCrosshair).not.toHaveBeenCalledWith(T);

        store.actions.setSync('crosshair', false);
        cells[1]!.showLinkedCrosshair.mockClear();
        cells[0]!.crosshair(T + 1, 11);
        expect(cells[1]!.showLinkedCrosshair).not.toHaveBeenCalledWith(T + 1);
    });

    it('range sync without echo', () => {
        grid({ timeRange: true });
        const A = T - 30 * 86_400_000;
        cells[0]!.range({ from: A, to: T });
        expect(cells[1]!.setVisibleTimeRange).toHaveBeenCalledWith({ from: A, to: T });
        expect(cells[3]!.setVisibleTimeRange).toHaveBeenCalledWith({ from: A, to: T });
        expect(cells[0]!.setVisibleTimeRange).not.toHaveBeenCalled();
    });

    it('does not link ranges when the switch is off', () => {
        grid();
        cells[0]!.range({ from: T - 1, to: T });
        expect(cells[1]!.setVisibleTimeRange).not.toHaveBeenCalled();
    });

    it('symbol sync', () => {
        const store = grid({ symbol: true });
        store.actions.setSymbol(0, 'SSI');
        for (const cell of cells) expect(cell.setState).toHaveBeenCalledWith({ symbol: 'SSI' });
    });

    it('maximize', () => {
        grid();
        const slots = () => [...document.querySelectorAll<HTMLElement>('[data-slot]')];
        expect(slots()).toHaveLength(4);
        fireEvent.click(
            slots()[2]!.querySelector('button[aria-label="Phóng biểu đồ này toàn khung"]')!,
        );
        expect(slots().map((s) => s.dataset.slot)).toEqual(['2']);
        fireEvent.click(screen.getByRole('button', { name: 'Hiện lại mọi biểu đồ' }));
        expect(slots()).toHaveLength(4);
    });

    it('maximizes on a double click on the cell title', () => {
        grid();
        const title = document.querySelector('[data-slot="1"] .chart-overlay')!;
        fireEvent.dblClick(title);
        expect(document.querySelectorAll('[data-slot]')).toHaveLength(1);
    });
});
