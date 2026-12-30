// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import type { PanelTab } from '../../workspace/storage';
import { BottomPanel, panelFit } from './BottomPanel';

afterEach(cleanup);

function show(initial = 240) {
    const [height, setHeight] = createSignal(initial);
    const onHeight = vi.fn((h: number, _persist: boolean) => void setHeight(h));
    const onClose = vi.fn();
    const [tab, setTab] = createSignal<PanelTab>('data');
    render(() => (
        <BottomPanel
            locale="vi"
            height={height()}
            onHeight={onHeight}
            tab={tab()}
            onTab={setTab}
            onClose={onClose}
        >
            <p>nội dung</p>
        </BottomPanel>
    ));
    return { onHeight, onClose, handle: screen.getByRole('separator') };
}

describe('BottomPanel', () => {
    it('keeps a drag within 140 and 720', () => {
        const { onHeight, handle } = show();
        fireEvent.pointerDown(handle, { clientY: 500 });
        fireEvent.pointerMove(document, { clientY: 2000 });
        expect(onHeight).toHaveBeenLastCalledWith(140, false);
        fireEvent.pointerMove(document, { clientY: -2000 });
        expect(onHeight).toHaveBeenLastCalledWith(720, false);
        fireEvent.pointerUp(document);
        expect(onHeight).toHaveBeenLastCalledWith(720, true);
    });

    it('resizes by 16 px with the arrow keys', () => {
        const { onHeight, handle } = show();
        expect(handle.getAttribute('aria-orientation')).toBe('horizontal');
        expect(handle.getAttribute('aria-valuemin')).toBe('140');
        expect(handle.getAttribute('aria-valuemax')).toBe('720');
        fireEvent.keyDown(handle, { key: 'ArrowUp' });
        expect(onHeight).toHaveBeenLastCalledWith(256, true);
        fireEvent.keyDown(handle, { key: 'ArrowDown' });
        expect(onHeight).toHaveBeenLastCalledWith(240, true);
        expect(handle.getAttribute('aria-valuenow')).toBe('240');
    });

    it('arrow keys move between tabs', () => {
        show();
        const chosen = () => screen.getByRole('tab', { selected: true });
        expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
            'Soạn công thức',
            'Dữ liệu',
            'Kết quả',
        ]);
        expect(chosen().textContent).toBe('Dữ liệu');
        const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
        chosen().focus();
        press('ArrowRight');
        expect(chosen().textContent).toBe('Kết quả');
        expect(document.activeElement).toBe(chosen());
        // Hết hàng thì vòng lại; Tab chỉ dừng ở thẻ đang chọn.
        press('ArrowRight');
        expect(chosen().textContent).toBe('Soạn công thức');
        press('ArrowLeft');
        press('ArrowLeft');
        expect(chosen().textContent).toBe('Dữ liệu');
        expect(screen.getAllByRole('tab').map((tab) => tab.tabIndex)).toEqual([-1, 0, -1]);
        const panel = screen.getByRole('tabpanel', { name: 'Dữ liệu' });
        expect(chosen().getAttribute('aria-controls')).toBe(panel.id);
        expect(panel.textContent).toBe('nội dung');
    });

    it('has a labelled close button', () => {
        const { onClose } = show();
        fireEvent.click(screen.getByRole('button', { name: 'Đóng bảng dưới' }));
        expect(onClose).toHaveBeenCalled();
    });

    it('gives way to the chart, and covers it when there is no room for both', () => {
        expect(panelFit(600, null)).toEqual({ height: 600, overlay: false });
        expect(panelFit(600, 500)).toEqual({ height: 340, overlay: false });
        expect(panelFit(240, 299)).toEqual({ height: 240, overlay: true });
    });
});
