// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { terminalT } from '../i18n';
import { createNotices, NOTICE_ACTION_MS, type NoticeStore } from '../state/notices';
import { NoticeRegion } from './NoticeRegion';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

/** Vùng thông báo trong một terminal giả có một ô biểu đồ đang chọn. */
function mount(): NoticeStore {
    let notices!: NoticeStore;
    render(() => {
        notices = createNotices();
        return (
            <div class="terminal">
                <section class="chart-cell active">
                    <div class="chart-host" tabindex="0" data-testid="chart" />
                </section>
                <NoticeRegion notices={notices} t={terminalT('vi')} />
            </div>
        );
    });
    return notices;
}

describe('NoticeRegion', () => {
    it('shows notices in a status region, with an action as a real button', () => {
        const notices = mount();
        const region = screen.getByRole('status');
        expect(region.textContent).toBe('');

        const run = vi.fn();
        notices.push('drawing.cleared', { count: 3 }, { labelKey: 'toast.undo', run });
        notices.push('drawing.notSaved');
        expect(region.querySelectorAll('p')).toHaveLength(2);
        expect(region.textContent).toContain('Đã xoá 3 hình vẽ');

        const button = screen.getByRole('button', { name: 'Hoàn tác' });
        expect(region.contains(button)).toBe(true);
        expect(button.getAttribute('type')).toBe('button');
        fireEvent.click(button);
        expect(run).toHaveBeenCalledOnce();
        // Đã hoàn tác thì thông báo đi luôn, không để bấm lần hai.
        expect(region.querySelectorAll('p')).toHaveLength(1);
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('pointing at the region or focusing it holds the clocks', () => {
        const notices = mount();
        const region = screen.getByRole('status');
        notices.push('drawing.cleared', { count: 3 }, { labelKey: 'toast.undo', run: vi.fn() });

        fireEvent.pointerMove(region, { pointerType: 'mouse' });
        vi.advanceTimersByTime(NOTICE_ACTION_MS * 3);
        expect(notices.list()).toHaveLength(1);
        fireEvent.pointerLeave(region);
        vi.advanceTimersByTime(NOTICE_ACTION_MS);
        expect(notices.list()).toEqual([]);

        // Ngón tay đặt lên không phải đang đọc: không giữ.
        notices.push('drawing.cleared', { count: 2 }, { labelKey: 'toast.undo', run: vi.fn() });
        fireEvent.pointerMove(region, { pointerType: 'touch' });
        vi.advanceTimersByTime(NOTICE_ACTION_MS);
        expect(notices.list()).toEqual([]);

        notices.push('drawing.cleared', { count: 4 }, { labelKey: 'toast.undo', run: vi.fn() });
        screen.getByRole('button').focus();
        vi.advanceTimersByTime(NOTICE_ACTION_MS * 3);
        expect(notices.list()).toHaveLength(1);
        screen.getByTestId('chart').focus();
        vi.advanceTimersByTime(NOTICE_ACTION_MS);
        expect(notices.list()).toEqual([]);
    });

    it('after the button, focus goes to the chart, not the page body', () => {
        const notices = mount();
        const run = vi.fn();
        notices.push('drawing.cleared', { count: 3 }, { labelKey: 'toast.undo', run });
        const button = screen.getByRole('button');
        button.focus();
        fireEvent.click(button);
        expect(run).toHaveBeenCalledOnce();
        expect(document.activeElement).toBe(screen.getByTestId('chart'));

        // Bấm xong mà chuột còn trên vùng: nút đã đi, các thông báo sau vẫn tự tắt.
        notices.push('drawing.cleared', { count: 2 }, { labelKey: 'toast.undo', run });
        fireEvent.pointerMove(screen.getByRole('status'), { pointerType: 'mouse' });
        fireEvent.click(screen.getByRole('button'));
        notices.push('drawing.notSaved');
        vi.advanceTimersByTime(NOTICE_ACTION_MS);
        expect(notices.list()).toEqual([]);
    });

    it('a ready-made text stays until its close button, and closing runs nothing', () => {
        const notices = mount();
        const run = vi.fn();
        const id = notices.show('Có bản mới.', { labelKey: 'notice.reload', run }, true);
        vi.advanceTimersByTime(NOTICE_ACTION_MS * 10);
        expect(notices.list().map((n) => n.id)).toEqual([id]);
        const region = screen.getByRole('status');
        expect(region.querySelector('p span')!.textContent).toBe('Có bản mới.');
        const labels = () => screen.getAllByRole('button').map((b) => b.textContent);
        expect(labels()).toEqual(['Tải lại', 'Đóng']);
        const close = screen.getByRole('button', { name: 'Đóng' });
        close.focus();
        fireEvent.click(close);
        expect(run).not.toHaveBeenCalled();
        expect(notices.list()).toEqual([]);
        expect(document.activeElement).toBe(screen.getByTestId('chart'));

        notices.show('Phải tải lại.', { labelKey: 'notice.reload', run }, false);
        expect(labels()).toEqual(['Tải lại']);
    });
});
