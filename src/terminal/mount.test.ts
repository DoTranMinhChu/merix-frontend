// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { createEffect } from 'solid-js';
import type { TerminalProps } from './components/Terminal';
import { mountTerminal } from './mount';

const asked = vi.hoisted(() => [] as string[]);
const loadShare = vi.hoisted(() => vi.fn());
vi.mock('./components/pageLinks', () => ({ loadShare }));
vi.mock('./components/Terminal', () => ({
    Terminal(props: TerminalProps) {
        createEffect(() => asked.push(props.symbol));
        return null;
    },
}));

it('a #view link waits for the code that reads it; without one it is not asked for', async () => {
    const options = { symbol: 'FPT', locale: 'vi' } as const;
    mountTerminal(document.createElement('div'), options).dispose();
    expect(loadShare).not.toHaveBeenCalled();
    let arrive!: () => void;
    loadShare.mockReturnValue(new Promise<void>((resolve) => (arrive = resolve)));
    history.replaceState(null, '', '/asset/FPT#view=1.x');
    const mounted = mountTerminal(document.createElement('div'), options);
    history.replaceState(null, '', '/');
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(asked).toEqual([]);
    arrive();
    await vi.waitFor(() => expect(asked).toEqual(['FPT']));
    mounted.dispose();
    asked.length = 0;
});

it('asks for the same symbol again: the reader may have moved the chart since', async () => {
    const mounted = mountTerminal(document.createElement('div'), {
        symbol: 'FPT',
        locale: 'vi',
        persist: false,
    });
    await vi.waitFor(() => expect(asked).toEqual(['FPT']));
    mounted.setSymbol('HPG');
    mounted.setSymbol('HPG');
    expect(asked).toEqual(['FPT', 'HPG', 'HPG']);
    mounted.dispose();
    mounted.setSymbol('VCB');
    expect(asked).toHaveLength(3);
});
