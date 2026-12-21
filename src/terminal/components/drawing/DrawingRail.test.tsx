// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import type { Drawing } from '@merix/chart';
import type { ChartCell } from '../../chartCell';
import type { CellDrawings, CellDrawingState } from '../../drawings/bind';
import { fakeDrawings } from '../../drawings/fakeDrawings';
import { terminalT } from '../../i18n';
import { createDrawingStore } from '../../state/drawing';
import { createNotices } from '../../state/notices';
import { createWorkspaceStore } from '../../state/workspace';
import { DEFAULT_WORKSPACE } from '../../workspace/storage';
import { NoticeRegion } from '../NoticeRegion';
import { DrawingRail } from './DrawingRail';

const t = terminalT('vi');
const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

const line = (id: string): Drawing => ({
    id,
    kind: 'trendline',
    anchors: [
        { time: 1, price: 10 },
        { time: 2, price: 11 },
    ],
    style: {
        color: '#fff',
        lineWidth: 1,
        lineStyle: 'solid',
        opacity: 1,
        fill: false,
        fontSize: 12,
    },
    locked: false,
    visible: true,
});

/** Một ô (`single`), tài liệu ở trạng thái `state`; thanh công cụ và vùng thông báo dựng cùng gốc. */
function setup(state: CellDrawingState = 'ready', initial: readonly Drawing[] = []) {
    const drawings = fakeDrawings(initial);
    const binding: CellDrawings = {
        state: () => state,
        onState: () => () => {},
        setSymbol: () => {},
        flush: () => {},
        destroy: () => {},
    };
    const cell = {
        chart: {
            drawings: () => drawings,
            setCrosshairStyle: vi.fn(),
            subscribeMeasure: () => () => {},
        },
    } as unknown as ChartCell;
    let store!: ReturnType<typeof createDrawingStore>;
    render(() => {
        const workspace = createWorkspaceStore({
            initial: structuredClone(DEFAULT_WORKSPACE),
            storage: null,
            locale: 'vi',
        });
        const notices = createNotices();
        store = createDrawingStore({ workspace, storage: null, notices });
        store.register(0, cell, binding);
        return (
            <>
                <DrawingRail store={store} t={t} />
                <NoticeRegion notices={notices} t={t} />
            </>
        );
    });
    return { store, drawings, cell };
}

const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

describe('DrawingRail', () => {
    it('group button picks its last tool', async () => {
        const { store } = setup();
        await settle();
        expect(button(t('tool.trendline'))).toBeTruthy();
        fireEvent.click(button(t('toolgroup.lines')));
        fireEvent.click(screen.getByRole('menuitem', { name: t('tool.ray') }));
        expect(store.view.tool).toBe('ray');
        expect(screen.queryByRole('menu')).toBeNull();
        // Mặt nhóm giờ là "Tia"; bỏ công cụ rồi bấm mặt nhóm thì cầm lại "Tia".
        expect(button(t('tool.ray')).getAttribute('aria-pressed')).toBe('true');
        store.actions.pickTool(null);
        fireEvent.click(button(t('tool.ray')));
        expect(store.view.tool).toBe('ray');
    });

    it('star adds a favourites group', async () => {
        const { store } = setup();
        await settle();
        expect(screen.queryByRole('button', { name: t('toolgroup.favourites') })).toBeNull();
        fireEvent.click(button(t('toolgroup.lines')));
        const star = screen.getByRole('menuitemcheckbox', {
            name: `${t('tool.favourite')}: ${t('tool.ray')}`,
        });
        expect(star.getAttribute('aria-checked')).toBe('false');
        fireEvent.click(star);
        expect(store.view.favourites).toEqual(['ray']);
        expect(button(t('toolgroup.favourites'))).toBeTruthy();
        // Nhóm ★ đứng đầu, ngay sau nút con trỏ.
        const faces = [...document.querySelectorAll('.drawing-rail .tool-group')];
        expect(faces[1]!.classList.contains('favourites')).toBe(true);
    });

    it('arrow keys reach the stars of a flyout', async () => {
        setup();
        await settle();
        fireEvent.click(button(t('toolgroup.lines')));
        const first = screen.getByRole('menuitem', { name: t('tool.trendline') });
        expect(document.activeElement).toBe(first);
        fireEvent.keyDown(first, { key: 'ArrowDown' });
        expect(document.activeElement).toBe(
            screen.getByRole('menuitemcheckbox', {
                name: `${t('tool.favourite')}: ${t('tool.trendline')}`,
            }),
        );
    });

    it('unstarring inside the favourites flyout keeps focus', async () => {
        const { store } = setup();
        await settle();
        store.actions.toggleFavourite('ray');
        store.actions.toggleFavourite('vertical');
        fireEvent.click(button(t('toolgroup.favourites')));
        const menu = screen.getByRole('menu', { name: t('toolgroup.favourites') });
        const unstar = (name: string) => {
            const star = screen.getByRole('menuitemcheckbox', {
                name: `${t('tool.unfavourite')}: ${name}`,
            });
            star.focus();
            fireEvent.click(star);
        };
        // Hàng bỏ sao biến mất, bảng con vẫn mở và focus ở lại trong nó.
        unstar(t('tool.ray'));
        expect(screen.getByRole('menu')).toBe(menu);
        expect(menu.contains(document.activeElement)).toBe(true);
        // Bỏ sao cuối cùng: nhóm ★ mất, focus về mặt nhóm thật của công cụ ấy.
        unstar(t('tool.vertical'));
        expect(screen.queryByRole('menu')).toBeNull();
        expect(document.activeElement?.closest('[data-group="lines"]')).not.toBeNull();
    });

    it('toggles report aria-pressed', async () => {
        const { store } = setup('ready', [line('d-1')]);
        await settle();
        for (const name of [
            'tool.magnet',
            'tool.stayMode',
            'tool.lockAll',
            'tool.hideAll',
        ] as const) {
            const b = button(t(name));
            expect(b.getAttribute('aria-pressed')).toBe('false');
            fireEvent.click(b);
            await settle();
            expect(b.getAttribute('aria-pressed')).toBe('true');
        }
        expect(store.view.magnet && store.view.stay).toBe(true);
        expect(store.view.allLocked && store.view.allHidden).toBe(true);
    });

    it('clear all asks nothing and offers undo', async () => {
        const confirm = vi.fn(() => false);
        vi.stubGlobal('confirm', confirm);
        const { drawings } = setup('ready', [line('d-1'), line('d-2')]);
        await settle();
        fireEvent.click(button(t('tool.clear')));
        expect(confirm).not.toHaveBeenCalled();
        expect(drawings.all()).toHaveLength(0);
        expect(document.querySelector('.terminal-notices')!.textContent).toContain(
            t('drawing.cleared', { count: 2 }),
        );
        fireEvent.click(button(t('toast.undo')));
        expect(drawings.all()).toHaveLength(2);
        vi.unstubAllGlobals();
    });

    it('disabled while the document is not ready', async () => {
        const { store } = setup('loading');
        await settle();
        const all = [...document.querySelectorAll<HTMLButtonElement>('.drawing-rail button')];
        expect(all.length).toBeGreaterThan(10);
        expect(all.every((b) => b.disabled)).toBe(true);
        fireEvent.click(button(t('tool.trendline')));
        expect(store.view.tool).toBeNull();
    });

    it('long press opens a group on touch', async () => {
        const { store } = setup();
        await settle();
        vi.useFakeTimers();
        const face = button(t('tool.trendline'));
        fireEvent.pointerDown(face, { pointerType: 'touch' });
        vi.advanceTimersByTime(449);
        expect(screen.queryByRole('menu')).toBeNull();
        vi.advanceTimersByTime(1);
        expect(screen.getByRole('menu', { name: t('toolgroup.lines') })).toBeTruthy();
        // Lần nhấc ngón tay sau khi bảng con đã mở không cầm công cụ.
        fireEvent.pointerUp(face, { pointerType: 'touch' });
        fireEvent.click(face, { detail: 1 });
        expect(store.view.tool).toBeNull();
        expect(screen.getByRole('menu')).toBeTruthy();
    });

    it('cursor modes go through the store', async () => {
        const { store, cell } = setup();
        await settle();
        fireEvent.click(button(t('tool.cursorModes')));
        fireEvent.click(screen.getByRole('menuitemradio', { name: t('cursor.eraser') }));
        expect(store.view.cursor).toBe('eraser');
        expect(cell.chart.setCrosshairStyle).toHaveBeenLastCalledWith({ mode: 'arrow' });
    });
});
