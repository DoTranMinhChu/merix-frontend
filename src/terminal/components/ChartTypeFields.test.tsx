// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createStore } from 'solid-js/store';
import type { WorkspaceActions } from '../state/workspace';
import { DEFAULT_WORKSPACE, type ChartSlot, type TerminalWorkspace } from '../workspace/storage';
import { ChartTypeFields } from './ChartTypeFields';

afterEach(cleanup);

function open(patch: Partial<ChartSlot>, locale: 'vi' | 'en' = 'vi') {
    const [ws, setWs] = createStore<TerminalWorkspace>(structuredClone(DEFAULT_WORKSPACE));
    const patchSlot = (at: number, next: Partial<ChartSlot>) =>
        setWs({
            slots: ws.slots.map((slot, index) => (index === at ? { ...slot, ...next } : slot)),
        });
    patchSlot(0, patch);
    const actions = { setSlot: patchSlot } as unknown as WorkspaceActions;
    render(() => <ChartTypeFields ws={ws} actions={actions} locale={locale} />);
    return {
        params: () => ws.slots[0]!.chartTypeParams,
        input: screen.getByRole<HTMLInputElement>('spinbutton'),
    };
}
/** Gõ từng phím vào thứ đang có trong ô, rồi rời ô. */
function type(input: HTMLInputElement, text: string) {
    input.value = '';
    for (const key of text) fireEvent.input(input, { target: { value: input.value + key } });
    fireEvent.change(input);
}

describe('the numbers of a chart type', () => {
    it.each(['vi', 'en'] as const)('reads both decimal marks in %s', (locale) => {
        const { params, input } = open({ chartType: 'kagi' }, locale);
        type(input, '0,3');
        expect(params().kagiReversal).toMatchObject({ kind: 'percent', value: 0.3 });
        type(input, '1.25');
        expect(params().kagiReversal.value).toBe(1.25);
        expect(input.value).toBe(locale === 'vi' ? '1,25' : '1.25');
    });

    it('refuses a value outside its range and keeps the last good one', () => {
        const { params, input } = open({ chartType: 'lineBreak' });
        const before = params().lineBreakLines;
        for (const text of ['', '2,5', '11', '0']) {
            type(input, text);
            expect(input.getAttribute('aria-invalid'), text).toBe('true');
            expect(screen.getByRole('alert').id).toBe(input.getAttribute('aria-describedby'));
        }
        expect(params().lineBreakLines).toBe(before);
        fireEvent.keyDown(input, { key: 'ArrowUp' });
        expect(params().lineBreakLines).toBe(1);
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('a fixed box must be above 0', () => {
        const { params, input } = open({
            chartType: 'renko',
            chartTypeParams: {
                ...DEFAULT_WORKSPACE.slots[0]!.chartTypeParams,
                renkoBox: { kind: 'fixed', value: 1 },
            },
        });
        type(input, '0');
        expect(screen.getByRole('alert').textContent).toBe('Nhập một số lớn hơn 0');
        type(input, '0,05');
        expect(params().renkoBox.value).toBe(0.05);
    });
});
