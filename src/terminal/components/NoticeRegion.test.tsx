// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { terminalT } from '../i18n';
import { createNotices, type NoticeStore } from '../state/notices';
import { NoticeRegion } from './NoticeRegion';

afterEach(cleanup);

describe('NoticeRegion', () => {
    it('shows notices in a status region, with an action as a real button', () => {
        let notices!: NoticeStore;
        render(() => {
            notices = createNotices();
            return <NoticeRegion notices={notices} t={terminalT('vi')} />;
        });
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
});
