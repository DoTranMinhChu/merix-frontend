// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { createEffect } from 'solid-js';
import type { TerminalProps } from './components/Terminal';
import { mountTerminal } from './mount';

const asked = vi.hoisted(() => [] as string[]);
vi.mock('./components/Terminal', () => ({
    Terminal(props: TerminalProps) {
        createEffect(() => asked.push(props.symbol));
        return null;
    },
}));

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
