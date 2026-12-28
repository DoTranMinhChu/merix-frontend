// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { IntervalEntry } from './IntervalEntry';

afterEach(cleanup);

function setup(initial = '') {
    const onChoose = vi.fn();
    const onClose = vi.fn();
    render(() => (
        <IntervalEntry locale="vi" initial={initial} onChoose={onChoose} onClose={onClose} />
    ));
    const box = screen.getByRole<HTMLInputElement>('textbox', { name: 'Đổi khung thời gian' });
    const type = (value: string) => fireEvent.input(box, { target: { value } });
    const press = (key: string) => fireEvent.keyDown(box, { key });
    return { box, type, press, onChoose, onClose };
}

describe('IntervalEntry', () => {
    it('previews the interval being typed', () => {
        const { box, type } = setup();
        expect(document.activeElement).toBe(box);
        type('3');
        expect(screen.getByRole('status').textContent).toBe('Nến 3 ngày');
        type('1w');
        expect(screen.getByRole('status').textContent).toBe('Nến tuần');
    });

    it('an invalid interval reports and Enter does nothing', () => {
        const { box, type, press, onChoose } = setup();
        type('0');
        expect(screen.getByRole('status').textContent).toContain('Không phải khung hợp lệ');
        press('Enter');
        expect(onChoose).not.toHaveBeenCalled();
        expect(box.getAttribute('aria-invalid')).toBe('true');
        type('3');
        expect(box.hasAttribute('aria-invalid')).toBe(false);
    });

    it('an invalid interval is linked to its message, a good one is not', () => {
        const { box, type } = setup();
        type('0');
        expect(document.getElementById(box.getAttribute('aria-describedby')!)).toBe(
            screen.getByRole('status'),
        );
        type('3');
        expect(box.hasAttribute('aria-describedby')).toBe(false);
    });

    it('Enter chooses the canonical interval', () => {
        const { type, press, onChoose } = setup();
        type('6m');
        press('Enter');
        expect(onChoose).toHaveBeenCalledWith('6M');
    });

    it('Escape closes', () => {
        const { press, onClose } = setup('2');
        press('Escape');
        expect(onClose).toHaveBeenCalled();
    });
});
