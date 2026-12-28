// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import type { NavigationResult } from '@merix/chart';
import { GoToDate } from './GoToDate';

afterEach(cleanup);

const typeDate = (text: string) => {
    fireEvent.input(screen.getByRole('textbox'), { target: { value: text } });
    fireEvent.submit(screen.getByRole('dialog'));
};

describe('GoToDate', () => {
    it('a wrong date shows an alert and goes nowhere', () => {
        const onGo = vi.fn();
        render(() => <GoToDate locale="vi" onGo={onGo} onClose={() => {}} />);
        expect(screen.getByRole('dialog').getAttribute('aria-modal')).toBe('true');
        typeDate('31/02/2026');
        expect(screen.getByRole('alert').textContent).toBe('Nhập ngày theo dạng dd/mm/yyyy');
        expect(onGo).not.toHaveBeenCalled();
    });

    it('a good date goes there, shows progress, then closes', async () => {
        let arrive!: (r: NavigationResult) => void;
        const onGo = vi.fn(() => new Promise<NavigationResult>((resolve) => (arrive = resolve)));
        const onClose = vi.fn();
        render(() => <GoToDate locale="en" onGo={onGo} onClose={onClose} />);
        typeDate('2026-12-28');
        expect(onGo).toHaveBeenCalledWith(Date.UTC(2026, 11, 27, 17));
        expect(screen.getByRole('status').textContent).toBe('Loading history…');
        expect(onClose).not.toHaveBeenCalled();
        arrive({ reached: true, earliest: 0 });
        await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    });

    it('Tab stays inside the dialog', () => {
        render(() => <GoToDate locale="vi" onGo={vi.fn()} onClose={() => {}} />);
        const dialog = screen.getByRole('dialog');
        const submit = screen.getByRole('button', { name: 'Tới ngày' });
        const close = screen.getByRole('button', { name: 'Đóng' });
        submit.focus();
        fireEvent.keyDown(submit, { key: 'Tab' });
        expect(document.activeElement).toBe(close);
        fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
        expect(document.activeElement).toBe(submit);
        expect(dialog.contains(document.activeElement)).toBe(true);
    });

    it('a wrong date is linked to its message', () => {
        render(() => <GoToDate locale="vi" onGo={vi.fn()} onClose={() => {}} />);
        typeDate('31/02/2026');
        const field = screen.getByRole('textbox');
        expect(document.getElementById(field.getAttribute('aria-describedby')!)).toBe(
            screen.getByRole('alert'),
        );
    });

    it('Escape closes', () => {
        const onClose = vi.fn();
        render(() => <GoToDate locale="vi" onGo={vi.fn()} onClose={onClose} />);
        fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
