// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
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

    it('five tabs are reachable with arrow keys and scroll at 360 px', () => {
        show();
        const chosen = () => screen.getByRole('tab', { selected: true });
        expect(chosen().textContent).toBe('Dữ liệu');
        const press = (key: string) => {
            fireEvent.keyDown(document.activeElement!, { key });
            // Tiêu điểm theo thẻ: trình duyệt cuộn thẻ đang khuất vào hàng.
            expect(document.activeElement).toBe(chosen());
            return chosen().textContent;
        };
        chosen().focus();
        // Hết hàng thì vòng lại; Tab chỉ dừng ở thẻ đang chọn.
        expect(Array.from({ length: 5 }, () => press('ArrowRight'))).toEqual([
            'Kết quả',
            'Lọc mã',
            'Kiểm thử',
            'Soạn công thức',
            'Dữ liệu',
        ]);
        expect(press('ArrowLeft')).toBe('Soạn công thức');
        expect(press('ArrowLeft')).toBe('Kiểm thử');
        press('ArrowRight');
        press('ArrowRight');
        expect(screen.getAllByRole('tab').map((tab) => tab.tabIndex)).toEqual([-1, 0, -1, -1, -1]);
        // happy-dom không dựng khung: hàng thẻ cuộn được là do CSS này.
        const css = readFileSync('src/terminal/styles/panel.css', 'utf8');
        const row = /\.panel-tabs \{([^}]*)\}/.exec(css)![1];
        expect(row).toContain('overflow-x: auto');
        expect(row).toContain('min-width: 0');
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
