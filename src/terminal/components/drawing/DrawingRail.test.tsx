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
    const listeners = new Set<(s: CellDrawingState) => void>();
    /** Tài liệu của ô đổi trạng thái (đổi mã, tải xong). */
    const setState = (next: CellDrawingState) => {
        state = next;
        for (const cb of listeners) cb(next);
    };
    const binding: CellDrawings = {
        state: () => state,
        onState: (cb) => {
            listeners.add(cb);
            return () => listeners.delete(cb);
        },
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
    return { store, drawings, cell, setState };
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

    it('a held finger the browser turns into a context menu opens the flyout; a mouse does not', async () => {
        const { store } = setup();
        await settle();
        const face = button(t('tool.trendline'));
        // Trình duyệt huỷ lần nhấn trước khi hết 450 ms và mở menu của nó.
        fireEvent.pointerDown(face, { pointerType: 'touch' });
        fireEvent.pointerCancel(face, { pointerType: 'touch' });
        expect(fireEvent.contextMenu(face)).toBe(false);
        expect(screen.getByRole('menu', { name: t('toolgroup.lines') })).toBeTruthy();
        // Ngón tay nhấc lên: không cầm công cụ.
        fireEvent.click(face, { detail: 1 });
        expect(store.view.tool).toBeNull();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(screen.queryByRole('menu')).toBeNull();

        fireEvent.pointerDown(face, { pointerType: 'mouse', button: 2 });
        fireEvent.contextMenu(face);
        expect(screen.queryByRole('menu')).toBeNull();
    });

    it('a key on the face arms the tool even right after a long press', async () => {
        const { store } = setup();
        await settle();
        vi.useFakeTimers();
        const face = button(t('tool.trendline'));
        fireEvent.pointerDown(face, { pointerType: 'mouse' });
        vi.advanceTimersByTime(450);
        expect(screen.getByRole('menu')).toBeTruthy();
        fireEvent.pointerUp(face, { pointerType: 'mouse' });
        fireEvent.keyDown(document, { key: 'Escape' });
        // Bấm phím (click không có con trỏ, `detail` 0): cầm công cụ.
        fireEvent.click(face, { detail: 0 });
        expect(store.view.tool).toBe('trendline');
    });

    it('a tap on the armed face opens its flyout, and the next tap closes it', async () => {
        const { store } = setup();
        await settle();
        const face = button(t('tool.trendline'));
        const tap = () => {
            fireEvent.pointerDown(face, { pointerType: 'touch' });
            fireEvent.pointerUp(face, { pointerType: 'touch' });
            fireEvent.click(face, { detail: 1 });
        };
        tap();
        expect(store.view.tool).toBe('trendline');
        expect(screen.queryByRole('menu')).toBeNull();
        tap();
        expect(screen.getByRole('menu', { name: t('toolgroup.lines') })).toBeTruthy();
        expect(store.view.tool).toBe('trendline');
        tap();
        expect(screen.queryByRole('menu')).toBeNull();
    });

    it('the ★ face is the tool last picked from it, and lights only for that tool', async () => {
        const { store } = setup();
        await settle();
        store.actions.toggleFavourite('ray');
        store.actions.toggleFavourite('vertical');
        const fav = () =>
            document.querySelector<HTMLButtonElement>('.tool-group.favourites .tool')!;
        expect(fav().getAttribute('aria-label')).toBe(t('tool.ray'));
        fireEvent.click(button(t('toolgroup.favourites')));
        fireEvent.click(screen.getByRole('menuitem', { name: t('tool.vertical') }));
        expect(store.view.tool).toBe('vertical');
        expect(fav().getAttribute('aria-label')).toBe(t('tool.vertical'));
        expect(fav().getAttribute('aria-pressed')).toBe('true');
        // "Tia" cầm từ nhóm thật: nhóm ★ (mặt là "Đường dọc") không sáng.
        store.actions.pickTool('ray');
        expect(fav().getAttribute('aria-pressed')).toBe('false');
    });

    it('focus stays on the rail while it is locked, and goes back to its button', async () => {
        const { setState } = setup();
        await settle();
        const magnet = button(t('tool.magnet'));
        magnet.focus();
        setState('loading');
        await settle();
        expect(magnet.disabled).toBe(true);
        const nav = screen.getByRole('navigation', { name: t('toolbar.drawing') });
        expect(document.activeElement).toBe(nav);
        setState('ready');
        await settle();
        expect(magnet.disabled).toBe(false);
        expect(document.activeElement).toBe(magnet);
    });

    it('a finger opens the pointer modes by touching the pointer again; a mouse does not', async () => {
        const { store } = setup();
        await settle();
        const face = button(t('tool.cursor'));
        const press = (pointerType: string) => {
            fireEvent.pointerDown(face, { pointerType });
            fireEvent.click(face, { detail: 1 });
        };
        store.actions.pickTool('trendline');
        press('touch');
        expect(store.view.tool).toBeNull();
        expect(screen.queryByRole('menu')).toBeNull();
        press('mouse');
        expect(screen.queryByRole('menu')).toBeNull();
        press('touch');
        expect(screen.getByRole('menu', { name: t('tool.cursorModes') })).toBeTruthy();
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
