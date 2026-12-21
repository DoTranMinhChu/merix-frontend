// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import type { WorkspaceActions } from '../state/workspace';
import { DEFAULT_WORKSPACE, type TerminalWorkspace } from '../workspace/storage';
import { Terminal } from './Terminal';
import { TopBar } from './TopBar';

vi.mock('./ChartGrid', () => ({ ChartGrid: () => null }));

beforeEach(() => {
    // Tên mã trên nút: không có mạng thì nút chỉ hiện mã.
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ items: [] }))),
    );
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

type Spied = { [K in keyof WorkspaceActions]: ReturnType<typeof vi.fn> };
const fakeActions = (): Spied =>
    Object.fromEntries(
        [
            'setLayout',
            'focusSlot',
            'setSymbol',
            'setTimeframe',
            'setSlot',
            'toggleQuick',
            'setSync',
            'toggleMaximize',
            'setUiScale',
            'setSidebar',
            'toggleFavourite',
        ].map((k) => [k, vi.fn()]),
    ) as Spied;

function setup(ws: Partial<TerminalWorkspace> = {}, root = document.createElement('div')) {
    const actions = fakeActions();
    render(() => (
        <TopBar
            ws={{ ...DEFAULT_WORKSPACE, ...ws }}
            actions={actions as unknown as WorkspaceActions}
            locale="vi"
            root={root}
        />
    ));
    return actions;
}

describe('TopBar', () => {
    it('the week button sets the active chart to weekly', () => {
        const actions = setup({ layout: 'quad', activeSlot: 2 });
        const week = screen.getByRole('button', { name: 'Nến tuần' });
        expect(week.getAttribute('aria-pressed')).toBe('false');
        expect(screen.getByRole('button', { name: 'Nến ngày' }).getAttribute('aria-pressed')).toBe(
            'true',
        );
        fireEvent.click(week);
        expect(actions.setTimeframe).toHaveBeenCalledWith(2, '1W');
    });

    it('arrow keys walk the timeframe buttons', () => {
        setup();
        const day = screen.getByRole('button', { name: 'Nến ngày' });
        day.focus();
        fireEvent.keyDown(day, { key: 'ArrowRight' });
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Nến tuần' }));
        fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
        fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Nến tháng' }));
    });

    it('picks a layout from the grid menu', () => {
        const actions = setup();
        fireEvent.click(screen.getByRole('button', { name: 'Lưới biểu đồ' }));
        fireEvent.click(screen.getByRole('menuitemradio', { name: '4 biểu đồ' }));
        expect(actions.setLayout).toHaveBeenCalledWith('quad');
    });

    it('chart type and quick indicators act on the active chart', () => {
        const actions = setup({ layout: 'two', activeSlot: 1 });
        fireEvent.click(screen.getByRole('button', { name: 'Kiểu biểu đồ' }));
        fireEvent.click(screen.getByRole('menuitemradio', { name: 'Đường' }));
        expect(actions.setSlot).toHaveBeenCalledWith(1, { seriesType: 'line' });
        fireEvent.click(screen.getByRole('button', { name: 'Chỉ báo' }));
        fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'MA50' }));
        expect(actions.toggleQuick).toHaveBeenCalledWith(1, 'ma50');
    });

    it('the link menu is off for a single chart', () => {
        setup({ layout: 'single' });
        expect(
            (screen.getByRole('button', { name: 'Liên kết biểu đồ' }) as HTMLButtonElement)
                .disabled,
        ).toBe(true);
        cleanup();
        const actions = setup({ layout: 'quad' });
        fireEvent.click(screen.getByRole('button', { name: 'Liên kết biểu đồ' }));
        fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Khung thời gian' }));
        expect(actions.setSync).toHaveBeenCalledWith('timeframe', true);
    });

    it('fullscreen asks the root and follows fullscreenchange', () => {
        const root = document.createElement('div');
        const request = vi.fn(async () => {});
        root.requestFullscreen = request;
        setup({}, root);
        const button = screen.getByRole('button', { name: 'Toàn màn hình' });
        fireEvent.click(button);
        expect(request).toHaveBeenCalled();
        Object.defineProperty(document, 'fullscreenElement', { value: root, configurable: true });
        document.dispatchEvent(new Event('fullscreenchange'));
        expect(button.getAttribute('aria-pressed')).toBe('true');
        Object.defineProperty(document, 'fullscreenElement', { value: null, configurable: true });
    });

    it('no fullscreen button where fullscreen is off', () => {
        Object.defineProperty(document, 'fullscreenEnabled', { value: false, configurable: true });
        setup();
        expect(screen.queryByRole('button', { name: 'Toàn màn hình' })).toBeNull();
        Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
    });
});

describe('TopBar in the terminal', () => {
    it('115% scales the whole terminal', () => {
        const data = new Map<string, string>();
        vi.stubGlobal('localStorage', {
            getItem: (k: string) => data.get(k) ?? null,
            setItem: (k: string, v: string) => void data.set(k, v),
        });
        render(() => <Terminal symbol="FPT" locale="vi" />);
        fireEvent.click(screen.getByRole('button', { name: 'Cỡ giao diện' }));
        fireEvent.click(screen.getByRole('menuitemradio', { name: '115%' }));
        expect(document.querySelector('.terminal')!.getAttribute('style')).toContain(
            '--ui-scale: 1.15',
        );
    });
});
