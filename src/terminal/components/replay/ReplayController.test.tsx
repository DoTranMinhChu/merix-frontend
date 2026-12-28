// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { sessionTime } from '@merix/market';
import type { CellStatus, ChartCell } from '../../chartCell';
import { terminalT } from '../../i18n';
import { ReplayController } from './ReplayController';

afterEach(cleanup);
const t = terminalT('vi');
const READY: CellStatus = {
    kind: 'ready',
    first: '2026-01-01',
    last: '2026-02-19',
    unit: 'VND',
    symbol: 'FPT',
    priceBasis: null,
};

/** Ô giả: 50 nến ngày từ 01/01/2026; chỉ phát lại được khi `ready`, như ô thật. */
function fakeCell(initial: CellStatus = READY) {
    let status = initial;
    let replaying = false;
    const listeners = new Set<(s: CellStatus) => void>();
    /** Số nến cũ nhất bị bỏ khi nạp lại giữ khung có thêm phiên mới: chỉ số dịch đi chừng ấy. */
    let dropped = 0;
    const day = (i: number) =>
        new Date(Date.UTC(2026, 0, 1 + i + dropped)).toISOString().slice(0, 10);
    const timeAt = (i: number) => sessionTime(day(i));
    const cell = {
        barIndexAt: (time: number) => {
            for (let i = 49; i >= 0; i--) if (timeAt(i) <= time) return i;
            return -1;
        },
        chart: {
            barCount: () => 50,
            barAt: (i: number) => ({ time: timeAt(i) }),
            timeScale: () => ({
                visibleLogicalRange: () => ({ from: 10, to: 30 }),
                indexToX: (i: number) => i * 10,
            }),
            paneRect: () => ({ x: 0, y: 0, width: 500, height: 300 }),
        },
        startReplay: vi.fn(() => {
            if (status.kind === 'ready') replaying = true;
        }),
        replayTo: vi.fn(),
        stopReplay: vi.fn(() => (replaying = false)),
        isReplaying: () => replaying,
        replayTotal: () => 50,
        replayTimeAt: (i: number) => (i >= 0 && i < 50 ? timeAt(i) : null),
        replayIndexAt: (time: number) => cell.barIndexAt(time),
        indexAtX: () => 5,
        onStatus(cb: (s: CellStatus) => void) {
            listeners.add(cb);
            cb(status);
            return () => listeners.delete(cb);
        },
    };
    const setStatus = (s: CellStatus) => {
        status = s;
        listeners.forEach((cb) => cb(s));
    };
    const drop = (n: number) => (dropped = n);
    return { cell, setStatus, drop };
}

function setup(cell: ReturnType<typeof fakeCell>['cell'], at: number | null = null) {
    const onClose = vi.fn();
    const [ask, setAsk] = createSignal({ at });
    render(() => (
        <ReplayController
            cell={cell as unknown as ChartCell}
            ask={ask()}
            locale="vi"
            width={800}
            top={0}
            height={300}
            onClose={onClose}
            focusChart={() => {}}
        />
    ));
    return { onClose, setAsk };
}

const picker = () => screen.queryByRole('slider', { name: t('replay.pick') });

describe('ReplayController', () => {
    it('the picker reads its bar and date from the start', () => {
        setup(fakeCell().cell);
        // Bàn phím bắt đầu ở nến giữa khung (10..30 → 20): trình đọc màn hình nghe đúng nến ấy.
        expect(picker()!.getAttribute('aria-valuenow')).toBe('20');
        expect(picker()!.getAttribute('aria-valuetext')).toBe('21/01/2026');
    });

    it('the picker counts replay steps, not drawn bars (sessions under Kagi or Renko)', () => {
        const { cell } = fakeCell();
        // 100 phiên dưới 50 nến vẽ: nến vẽ thứ i bắt đầu ở phiên 2i.
        const sessionAt = (i: number) => sessionTime(`2026-01-01`) + i * 86_400_000;
        Object.assign(cell, {
            replayTotal: () => 100,
            replayTimeAt: (i: number) => (i >= 0 && i < 100 ? sessionAt(i) : null),
            replayIndexAt: (time: number) => Math.floor((time - sessionAt(0)) / 86_400_000),
        });
        cell.chart.barAt = (i: number) => ({ time: sessionAt(2 * i) });
        setup(cell);
        // Nến vẽ giữa khung (20) là phiên 40, ngày 10/02.
        expect(picker()!.getAttribute('aria-valuenow')).toBe('40');
        expect(picker()!.getAttribute('aria-valuetext')).toBe('10/02/2026');
        expect(picker()!.getAttribute('aria-valuemax')).toBe('99');
        fireEvent.keyDown(picker()!, { key: 'End' });
        fireEvent.keyDown(picker()!, { key: 'Enter' });
        expect(cell.startReplay).toHaveBeenCalledWith(99);
    });

    it('Enter starts the replay at the bar under the guide and shows the bar', () => {
        const { cell } = fakeCell();
        setup(cell);
        fireEvent.keyDown(picker()!, { key: 'ArrowRight' });
        fireEvent.keyDown(picker()!, { key: 'Enter' });
        expect(cell.startReplay).toHaveBeenCalledWith(21);
        expect(picker()).toBeNull();
        expect(
            screen
                .getByRole('slider', { name: t('replay.position') })
                .getAttribute('aria-valuetext'),
        ).toBe(t('replay.positionText', { index: 22, total: 50 }));
    });

    it('a pick while the cell is loading waits and applies once it is ready', () => {
        const { cell, setStatus } = fakeCell({ kind: 'loading' });
        setup(cell);
        fireEvent.keyDown(picker()!, { key: 'Enter' });
        // Chưa phát lại được: lớp chọn còn đó, không im lặng bỏ lần chọn.
        expect(picker()).not.toBeNull();
        expect(cell.isReplaying()).toBe(false);
        setStatus(READY);
        expect(cell.startReplay).toHaveBeenLastCalledWith(20);
        expect(cell.isReplaying()).toBe(true);
        expect(picker()).toBeNull();
        expect(screen.getByRole('group', { name: t('replay.title') })).toBeTruthy();
    });

    it('a waiting pick keeps its bar by time when the reload renumbers the bars', () => {
        const { cell, setStatus, drop } = fakeCell({ kind: 'loading' });
        setup(cell);
        // Nến giữa khung (20) là ngày 21/01.
        fireEvent.keyDown(picker()!, { key: 'Enter' });
        drop(2);
        setStatus(READY);
        expect(cell.startReplay).toHaveBeenLastCalledWith(18);
        expect(cell.isReplaying()).toBe(true);
    });

    it('a waiting pick gives up when the reload ends in an error or with no bars', () => {
        for (const end of [{ kind: 'error', message: 'x' }, { kind: 'empty' }] as CellStatus[]) {
            const { cell, setStatus } = fakeCell({ kind: 'loading' });
            const { onClose } = setup(cell);
            fireEvent.keyDown(picker()!, { key: 'Enter' });
            setStatus(end);
            expect(onClose).toHaveBeenCalledTimes(1);
            setStatus(READY);
            expect(cell.isReplaying()).toBe(false);
            cleanup();
        }
    });

    it('a new ask while replaying seeks there, or with no bar stops and picks again', () => {
        const { cell } = fakeCell();
        const { setAsk, onClose } = setup(cell, 10);
        expect(cell.startReplay).toHaveBeenCalledWith(10);
        setAsk({ at: 30 });
        expect(cell.replayTo).toHaveBeenLastCalledWith(30);
        setAsk({ at: null });
        expect(cell.stopReplay).toHaveBeenCalled();
        expect(picker()).not.toBeNull();
        fireEvent.click(screen.getByRole('button', { name: t('replay.cancelPick') }));
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('the stop button closes the controller', () => {
        const { cell } = fakeCell();
        const { onClose } = setup(cell, 10);
        fireEvent.click(screen.getByRole('button', { name: t('replay.stop') }));
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
