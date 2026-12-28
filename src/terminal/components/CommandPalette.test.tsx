// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal, Show } from 'solid-js';
import { searchSymbols } from '../data/symbols';
import type { Command } from '../shortcuts/commands';
import { CommandPalette } from './CommandPalette';

vi.mock('../data/symbols', () => ({
    searchSymbols: vi.fn(async () => [{ symbol: 'FPT', name: 'FPT Corp' }]),
    rememberName: vi.fn(),
}));

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});
beforeEach(() => vi.mocked(searchSymbols).mockClear());

function setup(run = vi.fn(), label = 'Alpha', names: string[] = [], before: Command[] = []) {
    const onSymbol = vi.fn();
    const keywords = names.join(' ');
    const commands: Command[] = [
        ...before,
        { id: 'x', label, group: 'command', keywords, names, run },
    ];
    const [open, setOpen] = createSignal(false);
    render(() => (
        <>
            <button type="button" onClick={() => setOpen(true)}>
                opener
            </button>
            <Show when={open()}>
                <CommandPalette
                    locale="vi"
                    commands={commands}
                    storage={null}
                    onSymbol={onSymbol}
                    onClose={() => setOpen(false)}
                />
            </Show>
        </>
    ));
    const opener = screen.getByRole('button', { name: 'opener' });
    opener.focus();
    fireEvent.click(opener);
    const input = screen.getByRole<HTMLInputElement>('combobox');
    return { opener, input, onSymbol, run };
}

describe('CommandPalette', () => {
    it('Enter runs the command and closes, focus back first', () => {
        let focusedAtRun: Element | null = null;
        const { opener, input, run } = setup(vi.fn(() => (focusedAtRun = document.activeElement)));
        expect(screen.getByRole('dialog').getAttribute('aria-modal')).toBe('true');
        expect(document.activeElement).toBe(input);
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(run).toHaveBeenCalledOnce();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(focusedAtRun).toBe(opener);
    });

    it('typing fpt searches symbols once after 150 ms, and choosing one reports it', async () => {
        vi.useFakeTimers();
        const { input, onSymbol } = setup();
        for (const value of ['f', 'fp', 'fpt']) fireEvent.input(input, { target: { value } });
        await vi.advanceTimersByTimeAsync(149);
        expect(searchSymbols).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(searchSymbols).toHaveBeenCalledOnce();
        expect(vi.mocked(searchSymbols).mock.calls[0]!.slice(0, 2)).toEqual([
            'fpt',
            { kind: 'ALL', limit: 8 },
        ]);
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(onSymbol).toHaveBeenCalledWith('FPT');
    });

    it('says when nothing matches', async () => {
        vi.mocked(searchSymbols).mockResolvedValueOnce([]);
        const { input } = setup();
        fireEvent.input(input, { target: { value: 'zzz' } });
        expect(await screen.findByText('Không có lệnh nào khớp')).toBeTruthy();
    });

    it('before results, the typed ticker leads and Enter opens it', () => {
        vi.useFakeTimers();
        const { input, onSymbol, run } = setup();
        // "lph" nằm giữa "Alpha": lệnh không liên quan không được nhận Enter.
        fireEvent.input(input, { target: { value: 'lph' } });
        expect(screen.getAllByRole('option')[0]!.textContent).toContain('LPH');
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(onSymbol).toHaveBeenCalledWith('LPH');
        expect(run).not.toHaveBeenCalled();
    });

    it('a command whose name starts with the typed text stays ahead of the typed ticker', () => {
        vi.useFakeTimers();
        const { input, onSymbol, run } = setup();
        fireEvent.input(input, { target: { value: 'alph' } });
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(run).toHaveBeenCalledOnce();
        expect(onSymbol).not.toHaveBeenCalled();
    });

    // Mã cổ phiếu Việt Nam đúng 3 chữ, và MAC, COM, PAN đều là mã thật: tới 3 ký tự thì mã luôn đứng
    // đầu, kể cả khi tên lệnh ("MACD", "Comparisons", "Pan back") bắt đầu bằng chữ ấy. Chỉ số dài hơn
    // không trùng tên lệnh nào nên vẫn đứng đầu.
    it.each([
        ['mac', 'MACD'],
        ['com', 'Comparisons'],
        ['pan', 'Pan back'],
        ['vnindex', 'Pan back'],
    ])('before results, Enter on "%s" switches symbol', (typed, name) => {
        vi.useFakeTimers();
        const { input, onSymbol, run } = setup(vi.fn(), name, [name]);
        fireEvent.input(input, { target: { value: typed } });
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(onSymbol).toHaveBeenCalledWith(typed.toUpperCase());
        expect(run).not.toHaveBeenCalled();
    });

    it('a command named in the other language also stays ahead: "replay" runs Phát lại', () => {
        vi.useFakeTimers();
        const { input, onSymbol, run } = setup(vi.fn(), 'Phát lại', ['Phát lại', 'Replay']);
        fireEvent.input(input, { target: { value: 'replay' } });
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(run).toHaveBeenCalledOnce();
        expect(onSymbol).not.toHaveBeenCalled();
    });

    it('before results, a match by category word only stays below the typed ticker', () => {
        vi.useFakeTimers();
        const other = vi.fn();
        const loose: Command = {
            id: 'y',
            label: 'Khác',
            group: 'command',
            keywords: 'replay',
            run: other,
        };
        const { input, run } = setup(vi.fn(), 'Phát lại', ['Phát lại', 'Replay'], [loose]);
        fireEvent.input(input, { target: { value: 'replay' } });
        expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
            expect.stringContaining('Phát lại'),
            expect.stringContaining('REPLAY'),
            expect.stringContaining('Khác'),
        ]);
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(run).toHaveBeenCalledOnce();
        expect(other).not.toHaveBeenCalled();
    });

    it('does not say nothing matches while the search is still running', () => {
        vi.useFakeTimers();
        const { input } = setup();
        fireEvent.input(input, { target: { value: 'không có' } });
        expect(screen.queryByText('Không có lệnh nào khớp')).toBeNull();
    });

    it('the dialog itself takes focus, so a click on empty space keeps Tab inside', () => {
        const { input } = setup();
        const dialog = screen.getByRole('dialog');
        expect(dialog.getAttribute('tabindex')).toBe('-1');
        dialog.focus();
        expect(document.activeElement).toBe(dialog);
        expect(fireEvent.keyDown(dialog, { key: 'Tab' })).toBe(false);
        expect(dialog.contains(document.activeElement)).toBe(true);
        expect(document.activeElement).not.toBe(input.ownerDocument.body);
    });

    it('Tab stays inside, Escape closes and gives focus back', () => {
        const { opener, input } = setup();
        const close = screen.getByRole('button', { name: 'Đóng' });
        expect(fireEvent.keyDown(input, { key: 'Tab' })).toBe(false);
        expect(document.activeElement).toBe(close);
        fireEvent.keyDown(close, { key: 'Escape' });
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(document.activeElement).toBe(opener);
    });
});
