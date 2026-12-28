// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import type { PriceScaleMode } from '@merix/chart';
import { RangeBar, type RangeBarProps } from './RangeBar';

afterEach(cleanup);

const props = (patch: Partial<RangeBarProps> = {}): RangeBarProps => ({
    range: '6M',
    locale: 'vi',
    onRange: async () => {},
    scaleMode: 'linear',
    autoScaled: true,
    onScaleMode: () => {},
    onAutoScale: () => {},
    onGoToDate: () => {},
    ...patch,
});

describe('RangeBar', () => {
    it('marks the current range and names each one', () => {
        render(() => <RangeBar {...props()} />);
        const pressed = screen
            .getAllByRole('button')
            .filter((b) => b.getAttribute('aria-pressed') === 'true');
        expect(pressed.map((b) => b.textContent)).toEqual(['6T', 'A']);
        expect(screen.getByText('Tất cả').title).toBe('Toàn bộ lịch sử');
    });

    it('is busy while ALL loads', async () => {
        let release!: () => void;
        const onRange = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
        render(() => <RangeBar {...props({ onRange })} />);
        const group = screen.getByRole('group', { name: 'Mốc thời gian' });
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

    it('each switch asks to toggle its own mode and shows the current one', () => {
        const [mode, setMode] = createSignal<PriceScaleMode>('linear');
        // Như `toggleScaleMode` khi không so sánh: bấm lại công tắc đang bật thì về tuyến tính.
        const onScaleMode = vi.fn((m: 'logarithmic' | 'percentage') =>
            setMode((now) => (now === m ? 'linear' : m)),
        );
        render(() => <RangeBar {...props({ onScaleMode })} scaleMode={mode()} />);
        const percent = screen.getByRole('button', { name: 'Thang phần trăm' });
        fireEvent.click(percent);
        expect(onScaleMode).toHaveBeenLastCalledWith('percentage');
        expect(percent.getAttribute('aria-pressed')).toBe('true');
        fireEvent.click(percent);
        expect(onScaleMode).toHaveBeenLastCalledWith('percentage');
        expect(percent.getAttribute('aria-pressed')).toBe('false');
        fireEvent.click(screen.getByRole('button', { name: 'Thang logarit' }));
        expect(onScaleMode).toHaveBeenLastCalledWith('logarithmic');
    });

    it('A fits the scale and shows whether it is fitted; the calendar opens go-to-date', () => {
        const onAutoScale = vi.fn();
        const onGoToDate = vi.fn();
        render(() => <RangeBar {...props({ autoScaled: false, onAutoScale, onGoToDate })} />);
        const auto = screen.getByRole('button', { name: 'Tự khớp thang giá' });
        expect(auto.getAttribute('aria-pressed')).toBe('false');
        fireEvent.click(auto);
        expect(onAutoScale).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole('button', { name: 'Tới ngày' }));
        expect(onGoToDate).toHaveBeenCalledTimes(1);
    });
});
