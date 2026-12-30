// @vitest-environment happy-dom
import { createSignal } from 'solid-js';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import type { InputDeclaration, ParameterValue } from '@merix/formula';
import { terminalT } from '../../i18n';
import { InputControl } from './InputControl';

afterEach(cleanup);

function field(
    patch: Partial<InputDeclaration> & { kind?: 'int' | 'number' } = {},
    start: ParameterValue = 1,
    locale: 'vi' | 'en' = 'vi',
) {
    const { kind = 'number', ...rest } = patch;
    const [value, setValue] = createSignal<ParameterValue>(start);
    const seen: ParameterValue[] = [];
    render(() => (
        <InputControl
            input={{ name: 'x', type: { kind }, defaultValue: 1, span: {}, ...rest } as never}
            value={value()}
            onValue={(next) => {
                seen.push(next);
                setValue(next);
            }}
            t={terminalT(locale)}
            locale={locale}
            label="Hệ số"
        />
    ));
    const input = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Hệ số' });
    return { input, seen };
}
/** Gõ từng phím vào thứ đang có trong ô, rồi rời ô. */
function type(input: HTMLInputElement, text: string) {
    input.value = '';
    for (const key of text) fireEvent.input(input, { target: { value: input.value + key } });
    fireEvent.change(input);
}

describe('InputControl numbers', () => {
    it.each(['vi', 'en'] as const)('reads both decimal marks in %s', (locale) => {
        const { input, seen } = field({}, 1, locale);
        type(input, '0,3');
        type(input, '0.4');
        type(input, '-5');
        expect(seen).toEqual([0.3, 0.4, -5]);
    });

    it('writes a value the way the same field reads it back', () => {
        // "1.125" ở tiếng Việt là một nghìn một trăm hai mươi lăm.
        const { input, seen } = field({}, 1.125);
        expect(input.value).toBe('1,125');
        fireEvent.change(input);
        expect(seen).toEqual([]);
        type(input, '0.0000001');
        expect(seen).toEqual([0.0000001]);
        expect(input.value).toBe('0,0000001');
        // Dấu chấm chia nghìn: ô hiện ngay số đã hiểu.
        type(input, '1.125');
        expect(input.value).toBe('1125');
    });

    it('refuses an empty or unreadable value instead of taking 0', () => {
        const { input, seen } = field({ min: 0, max: 5 });
        for (const text of ['', '-', '1,2,3', '9', 'a']) {
            type(input, text);
            expect(input.getAttribute('aria-invalid'), text).toBe('true');
        }
        expect(seen).toEqual([]);
        expect(screen.getByRole('alert')).toBeTruthy();
    });

    it('arrow keys step from the typed value and stay inside the bounds', () => {
        const { input, seen } = field({ min: 0, max: 1, step: 0.25 }, 0.5);
        const press = (key: string) => fireEvent.keyDown(input, { key });
        press('ArrowUp');
        press('ArrowUp');
        press('ArrowUp');
        expect(seen).toEqual([0.75, 1]);
        expect(input.value).toBe('1');
        input.value = '0,3';
        press('ArrowDown');
        press('ArrowDown');
        press('ArrowDown');
        expect(seen).toEqual([0.75, 1, 0.25, 0]);
        // Phím đã dùng thì phím tắt của biểu đồ không nhận.
        expect(press('ArrowUp')).toBe(false);
        expect(press('a')).toBe(true);
    });

    it.each<[number, Parameters<typeof field>[0], number, number]>([
        [0.1, { step: 0.1 }, 0.2, 0],
        [0.2, { step: 0.1 }, 0.3, 0.1],
        [0.1, {}, 1.1, -0.9],
        [1234567, { step: 0.000001 }, 1234567.000001, 1234566.999999],
        [1234567.000001, { step: 0.000001 }, 1234567.000002, 1234567],
        [1000000.3, { min: 1000000.1, step: 0.1 }, 1000000.4, 1000000.2],
        [1234567890123, {}, 1234567890124, 1234567890122],
        [1234567890123, { step: 1000 }, 1234567891000, 1234567890000],
        [3e-7, { step: 1e-7 }, 4e-7, 2e-7],
        // Cận có nhiều số lẻ hơn giá trị: làm tròn không được vượt cận.
        [0.5, { min: -0.25, max: 1.25 }, 1.25, -0.25],
    ])('an arrow key moves %d by exactly one step of %o', (start, input, up, down) => {
        for (const [key, next] of [
            ['ArrowUp', up],
            ['ArrowDown', down],
        ] as const) {
            const { input: box, seen } = field(input, start);
            fireEvent.keyDown(box, { key });
            expect(seen).toEqual([next]);
            cleanup();
        }
    });

    it('whole numbers step by one, and a wrong value goes back inside', () => {
        const { input, seen } = field({ kind: 'int', min: 2, max: 9 }, 5);
        fireEvent.keyDown(input, { key: 'ArrowUp' });
        input.value = '40';
        fireEvent.keyDown(input, { key: 'ArrowUp' });
        expect(seen).toEqual([6, 9]);
        type(input, '2,5');
        expect(input.getAttribute('aria-invalid')).toBe('true');
    });

    it('the phone keypad has a minus key when negatives are allowed', () => {
        expect(field({ min: 0 }).input.inputMode).toBe('decimal');
        cleanup();
        expect(field({ kind: 'int', min: 1 }).input.inputMode).toBe('numeric');
        cleanup();
        expect(field({ min: -1 }).input.inputMode).toBe('text');
        cleanup();
        expect(field().input.inputMode).toBe('text');
    });
});
