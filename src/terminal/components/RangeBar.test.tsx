// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { RangeBar } from './RangeBar';

afterEach(cleanup);

describe('RangeBar', () => {
    it('marks the current range and names each one', () => {
        render(() => <RangeBar range="6M" locale="vi" onRange={async () => {}} />);
        const pressed = screen
            .getAllByRole('button')
            .filter((b) => b.getAttribute('aria-pressed') === 'true');
        expect(pressed.map((b) => b.textContent)).toEqual(['6T']);
        expect(screen.getByText('Tất cả').title).toBe('Toàn bộ lịch sử');
    });

    it('is busy while ALL loads', async () => {
        let release!: () => void;
        const onRange = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
        render(() => <RangeBar range="6M" locale="vi" onRange={onRange} />);
        const group = screen.getByRole('group');
        fireEvent.click(screen.getByText('Tất cả'));
        expect(onRange).toHaveBeenCalledWith('ALL');
        expect(group.getAttribute('aria-busy')).toBe('true');
        expect((screen.getByText('1N') as HTMLButtonElement).disabled).toBe(true);
        release();
        await Promise.resolve();
        await Promise.resolve();
        expect(group.getAttribute('aria-busy')).toBe('false');
        expect((screen.getByText('1N') as HTMLButtonElement).disabled).toBe(false);
    });
});
