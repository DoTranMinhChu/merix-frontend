// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { symbolName } from '../data/symbols';
import type { WorkspaceActions } from '../state/workspace';
import { DEFAULT_WORKSPACE, type TerminalWorkspace } from '../workspace/storage';
import { SymbolSearch } from './SymbolSearch';

let fetchMock: ReturnType<typeof vi.fn>;
const calls = () =>
    fetchMock.mock.calls.map((c) => ({
        url: new URL(String(c[0]), 'http://x').searchParams,
        signal: (c[1] as RequestInit).signal!,
    }));

beforeEach(() => {
    vi.useFakeTimers();
    fetchMock = vi.fn(async (url: string) => {
        const level = new URL(url, 'http://x').searchParams.get('level');
        const items =
            level === 'STOCK'
                ? [{ symbol: 'FPT', name: 'FPT Corp', level, exchange: 'HOSE', sector: '9500' }]
                : [];
        return new Response(JSON.stringify({ items }));
    });
    vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const actions = () =>
    ({ toggleFavourite: vi.fn() }) as unknown as WorkspaceActions & {
        toggleFavourite: ReturnType<typeof vi.fn>;
    };

function setup(ws: Partial<TerminalWorkspace> = {}) {
    const onPick = vi.fn();
    const onClose = vi.fn();
    const acts = actions();
    render(() => (
        <SymbolSearch
            ws={{ ...DEFAULT_WORKSPACE, ...ws }}
            actions={acts}
            locale="vi"
            onPick={onPick}
            onClose={onClose}
        />
    ));
    return { onPick, onClose, acts, input: screen.getByRole('combobox') as HTMLInputElement };
}
const type = (input: HTMLInputElement, value: string) =>
    fireEvent.input(input, { target: { value } });
const rows = () =>
    screen.queryAllByRole('option').map((o) => o.querySelector('.search-label')!.textContent);

describe('SymbolSearch', () => {
    it('waits 200 ms, asks once per level, and cancels the previous lookup', async () => {
        const { input } = setup();
        type(input, 'f');
        await vi.advanceTimersByTimeAsync(50);
        type(input, 'fp');
        await vi.advanceTimersByTimeAsync(50);
        type(input, 'fpt');
        expect(fetchMock).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(200);
        expect(
            calls()
                .map((c) => c.url.get('level'))
                .sort(),
        ).toEqual(['MARKET', 'SECTOR', 'STOCK']);
        expect(calls().every((c) => c.url.get('search') === 'fpt')).toBe(true);
        const first = calls().map((c) => c.signal);
        type(input, 'fpts');
        await vi.advanceTimersByTimeAsync(200);
        expect(first.every((s) => s.aborted)).toBe(true);
        expect(fetchMock).toHaveBeenCalledTimes(6);
    });

    it('Enter picks the first row', async () => {
        const { input, onPick } = setup();
        type(input, 'fpt');
        await vi.advanceTimersByTimeAsync(200);
        expect(rows()).toEqual(['FPT']);
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(onPick).toHaveBeenCalledWith('FPT');
        // Tên trong kết quả được nhớ: nút mã không phải hỏi lại.
        const before = fetchMock.mock.calls.length;
        expect((await symbolName('FPT')).name).toBe('FPT Corp');
        expect(fetchMock).toHaveBeenCalledTimes(before);
    });

    it('Enter before the results arrive opens the typed ticker', () => {
        const { input, onPick } = setup({ favouriteSymbols: ['VCB'] });
        type(input, 'hpg');
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(onPick).toHaveBeenCalledWith('HPG');
    });

    it('Enter while a name lookup is pending opens nothing stale', async () => {
        const { input, onPick } = setup();
        type(input, 'hoa');
        await vi.advanceTimersByTimeAsync(200);
        expect(rows()).toEqual(['FPT']);
        type(input, 'hoa phat');
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(onPick).not.toHaveBeenCalled();
    });

    it('Escape closes', () => {
        const { input, onClose } = setup();
        fireEvent.keyDown(input, { key: 'Escape' });
        expect(onClose).toHaveBeenCalled();
    });

    it('empty field: favourites, then recents', () => {
        setup({ favouriteSymbols: ['VCB'], recentSymbols: ['HPG', 'VCB'] });
        expect(rows()).toEqual(['VCB', 'HPG']);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('the star toggles a favourite, and says so when the list is full', async () => {
        const full = Array.from({ length: 50 }, (_, i) => `S${i}`);
        const { input, acts } = setup({ favouriteSymbols: full });
        type(input, 'fpt');
        await vi.advanceTimersByTimeAsync(200);
        const star = screen.getByRole('button', { name: /ưa thích FPT/ });
        expect(star.getAttribute('aria-pressed')).toBe('false');
        fireEvent.click(star);
        expect(acts.toggleFavourite).not.toHaveBeenCalled();
        expect(screen.getByRole('status').textContent).toContain('50');
    });

    it('aria-expanded follows the list', async () => {
        const { input } = setup();
        expect(input.getAttribute('aria-expanded')).toBe('false');
        type(input, 'fpt');
        await vi.advanceTimersByTimeAsync(200);
        expect(input.getAttribute('aria-expanded')).toBe('true');
        fireEvent.keyDown(input, { key: 'Escape' });
        expect(input.getAttribute('aria-expanded')).toBe('false');
    });

    it('aria-controls names the listbox', async () => {
        const { input } = setup();
        const controlled = () => document.getElementById(input.getAttribute('aria-controls')!);
        expect(controlled()?.getAttribute('role')).toBe('listbox');
        type(input, 'fpt');
        await vi.advanceTimersByTimeAsync(200);
        expect(controlled()?.getAttribute('role')).toBe('listbox');
    });

    it('no button inside an option', async () => {
        const { input } = setup();
        type(input, 'fpt');
        await vi.advanceTimersByTimeAsync(200);
        const listbox = screen.getByRole('listbox');
        expect(listbox.querySelectorAll('[role=option]').length).toBe(1);
        expect(listbox.querySelectorAll('[role=option] button').length).toBe(0);
    });

    it('Shift+Enter stars the active option', async () => {
        const { input, acts, onPick } = setup();
        expect(input.getAttribute('aria-keyshortcuts')).toBe('Shift+Enter');
        type(input, 'fpt');
        await vi.advanceTimersByTimeAsync(200);
        fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
        expect(acts.toggleFavourite).toHaveBeenCalledWith('FPT');
        expect(onPick).not.toHaveBeenCalled();
    });

    it('clicking a star keeps focus on the input', async () => {
        const { input, acts } = setup();
        type(input, 'fpt');
        await vi.advanceTimersByTimeAsync(200);
        expect(document.activeElement).toBe(input);
        const star = screen.getByRole('button', { name: /ưa thích FPT/ });
        // `false`: trình duyệt không chuyển tiêu điểm sang nút sao.
        expect(fireEvent.mouseDown(star)).toBe(false);
        fireEvent.click(star);
        expect(acts.toggleFavourite).toHaveBeenCalledWith('FPT');
        expect(document.activeElement).toBe(input);
    });

    it('Enter does nothing while the list is collapsed', async () => {
        const { input, onPick, acts } = setup();
        type(input, 'fpt');
        await vi.advanceTimersByTimeAsync(200);
        fireEvent.keyDown(input, { key: 'Escape' });
        expect(input.getAttribute('aria-expanded')).toBe('false');
        fireEvent.keyDown(input, { key: 'Enter' });
        fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
        expect(onPick).not.toHaveBeenCalled();
        expect(acts.toggleFavourite).not.toHaveBeenCalled();
    });

    it('the sector filter shows on the stocks tab and narrows the lookup', async () => {
        fetchMock.mockImplementation(async (url: string) => {
            const p = new URL(url, 'http://x').searchParams;
            const items =
                p.get('level') === 'SECTOR' && !p.has('search')
                    ? [{ symbol: 'ICB9500', name: 'Công nghệ', sector: '9500' }]
                    : [];
            return new Response(JSON.stringify({ items }));
        });
        const { input } = setup();
        expect(screen.queryByRole('combobox', { name: 'Ngành' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Cổ phiếu' }));
        await vi.advanceTimersByTimeAsync(0);
        const sector = screen.getByRole('combobox', { name: 'Ngành' }) as HTMLSelectElement;
        fireEvent.change(sector, { target: { value: '9500' } });
        type(input, 'f');
        await vi.advanceTimersByTimeAsync(200);
        const last = calls().at(-1)!.url;
        expect(last.get('level')).toBe('STOCK');
        expect(last.get('sector')).toBe('9500');
    });
});
