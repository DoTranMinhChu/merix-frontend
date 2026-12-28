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

function setup(
    run = vi.fn(),
    label = 'Alpha',
    names: string[] = [],
    before: Command[] = [],
    storage: Storage | null = null,
) {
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
                    storage={storage}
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
    // đầu, kể cả khi tên lệnh ("MACD", "Comparisons", "Pan back") bắt đầu bằng chữ ấy.
    it.each([
        ['mac', 'MACD'],
        ['com', 'Comparisons'],
        ['pan', 'Pan back'],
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

    it('an index longer than three letters stays ahead of a command matched by keyword', () => {
        vi.useFakeTimers();
        const loose: Command = {
            id: 'y',
            label: 'Khác',
            group: 'command',
            keywords: 'vnindex',
            run: vi.fn(),
        };
        const { input, onSymbol } = setup(vi.fn(), 'Alpha', [], [loose]);
        fireEvent.input(input, { target: { value: 'vnindex' } });
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(onSymbol).toHaveBeenCalledWith('VNINDEX');
    });

    /** Lệnh `x` vừa dùng gần đây, nên thắng mọi dòng cùng hạng. */
    const recent = () =>
        ({
            getItem: () => JSON.stringify({ version: 1, ids: ['x'] }),
            setItem() {},
        }) as unknown as Storage;

    it('after results, a real ticker beats a recently used command of the same name', async () => {
        vi.mocked(searchSymbols).mockResolvedValueOnce([
            { symbol: 'SMA', name: 'SMA JSC', level: 'STOCK', exchange: null, sector: null },
        ]);
        const { input, onSymbol, run } = setup(vi.fn(), 'SMA', [], [], recent());
        fireEvent.input(input, { target: { value: 'sma' } });
        await screen.findByText('SMA JSC');
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(onSymbol).toHaveBeenCalledWith('SMA');
        expect(run).not.toHaveBeenCalled();
    });

    it('after results with no such ticker, "sma" runs the indicator', async () => {
        vi.mocked(searchSymbols).mockResolvedValueOnce([]);
        const { input, onSymbol, run } = setup(vi.fn(), 'SMA');
        fireEvent.input(input, { target: { value: 'sma' } });
        await vi.waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
        await vi.waitFor(() => expect(searchSymbols).toHaveBeenCalled());
        await vi.waitFor(() =>
            expect(screen.getByRole('option').querySelector('.search-label')!.textContent).toBe(
                'SMA',
            ),
        );
        await new Promise((done) => setTimeout(done, 250));
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(run).toHaveBeenCalledOnce();
        expect(onSymbol).not.toHaveBeenCalled();
    });

    it('the delayed Enter runs the row highlighted by then, after the list is rebuilt', async () => {
        const run = vi.fn();
        const rows = (): Command[] =>
            ['Một', 'Hai'].map((label) => ({
                id: label,
                label: `lệnh ${label}`,
                group: 'command',
                keywords: '',
                run: () => run(label),
            }));
        const [commands, setCommands] = createSignal(rows());
        let ready!: () => void;
        const enterAfter = new Promise<void>((resolve) => (ready = resolve));
        render(() => (
            <CommandPalette
                locale="vi"
                commands={commands()}
                storage={null}
                initialQuery="lệnh"
                enterAfter={enterAfter}
                onSymbol={() => {}}
                onClose={() => {}}
            />
        ));
        fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
        // Như khi catalog `en` tới: cùng lệnh, đối tượng mới.
        setCommands(rows());
        ready();
        await enterAfter;
        expect(run).toHaveBeenCalledWith('Hai');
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
