// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { terminalT } from '../../i18n';
import { startReplay, type ReplayState } from '../../replay/state';
import { ReplayBar } from './ReplayBar';

afterEach(cleanup);
const t = terminalT('vi');

function setup(width = 800, state: ReplayState = startReplay(100, 60)) {
    const [s, setS] = createSignal(state);
    const calls = {
        onPlay: vi.fn(),
        onPause: vi.fn(),
        onStep: vi.fn(),
        onStepBack: vi.fn(),
        onSpeed: vi.fn(),
        onSeek: vi.fn(),
        onStop: vi.fn(),
    };
    render(() => <ReplayBar locale="vi" state={s()} width={width} {...calls} />);
    return { calls, setS };
}

describe('ReplayBar', () => {
    it('play, pause, step, back, speed, seek and stop call their callbacks', () => {
        const { calls, setS } = setup();
        fireEvent.click(screen.getByRole('button', { name: t('replay.play') }));
        expect(calls.onPlay).toHaveBeenCalledTimes(1);
        setS((s) => ({ ...s, playing: true }));
        fireEvent.click(screen.getByRole('button', { name: t('replay.pause') }));
        expect(calls.onPause).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole('button', { name: t('replay.step') }));
        fireEvent.click(screen.getByRole('button', { name: t('replay.back') }));
        expect(calls.onStep).toHaveBeenCalledTimes(1);
        expect(calls.onStepBack).toHaveBeenCalledTimes(1);

        const speed = screen.getByRole('combobox', { name: t('replay.speed') });
        expect([...speed.querySelectorAll('option')].map((o) => o.textContent)).toEqual([
            '0.5×',
            '1×',
            '2×',
            '4×',
            '10×',
        ]);
        fireEvent.change(speed, { target: { value: '4' } });
        expect(calls.onSpeed).toHaveBeenCalledWith(4);

        const scrub = screen.getByRole('slider', { name: t('replay.position') });
        expect(scrub.getAttribute('aria-valuetext')).toBe(
            t('replay.positionText', { index: 60, total: 100 }),
        );
        fireEvent.input(scrub, { target: { value: '80' } });
        expect(calls.onSeek).toHaveBeenCalledWith(80);
        expect(screen.getByText(t('replay.positionText', { index: 60, total: 100 }))).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: t('replay.stop') }));
        expect(calls.onStop).toHaveBeenCalledTimes(1);
    });

    it('at the end play and step are off; at the first bar back is off', () => {
        const { setS } = setup(800, startReplay(100, 100));
        const button = (key: 'replay.play' | 'replay.step' | 'replay.back') =>
            screen.getByRole('button', { name: t(key) }) as HTMLButtonElement;
        expect(button('replay.play').disabled).toBe(true);
        expect(button('replay.step').disabled).toBe(true);
        setS(startReplay(100, 1));
        expect(button('replay.back').disabled).toBe(true);
        expect(button('replay.play').disabled).toBe(false);
    });

    it('the position reads in the locale number format', () => {
        setup(800, startReplay(2000, 1234));
        expect(screen.getByText('Nến 1,234 trên 2,000')).toBeTruthy();
        expect(
            screen
                .getByRole('slider', { name: t('replay.position') })
                .getAttribute('aria-valuetext'),
        ).toBe('Nến 1,234 trên 2,000');
    });

    it('a 320 px cell keeps only back, play, step and stop', () => {
        setup(320);
        expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
            t('replay.back'),
            t('replay.play'),
            t('replay.step'),
            t('replay.stop'),
        ]);
        expect(screen.queryByRole('combobox')).toBeNull();
        expect(screen.queryByRole('slider')).toBeNull();
    });
});
