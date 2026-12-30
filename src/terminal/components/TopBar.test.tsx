// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { createStore } from 'solid-js/store';
import { rememberName } from '../data/symbols';
import { terminalT } from '../i18n';
import type { DrawingStore } from '../state/drawing';
import type { WorkspaceActions } from '../state/workspace';
import {
    DEFAULT_CHART_TYPE_PARAMS,
    DEFAULT_WORKSPACE,
    type TerminalWorkspace,
} from '../workspace/storage';
import { Terminal } from './Terminal';
import { TopBar, type PopoverApi } from './TopBar';

vi.mock('./ChartGrid', () => ({ ChartGrid: () => null }));

// Biên dịch sẵn: lần biên dịch đầu lúc cả bộ chạy song song có thể quá hạn chờ của menu.
beforeAll(() => Promise.all([import('./LayoutPicker'), import('./ChartTypeFields')]), 30_000);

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
            'addIndicator',
            'updateIndicator',
            'removeIndicator',
            'moveIndicator',
            'setIndicators',
            'setIndicatorHeights',
            'setSync',
            'toggleMaximize',
            'setUiScale',
            'setSidebar',
            'toggleFavourite',
        ].map((k) => [k, vi.fn()]),
    ) as Spied;

function setup(
    ws: Partial<TerminalWorkspace> = {},
    root = document.createElement('div'),
    onIndicators?: (opener: HTMLButtonElement) => void,
) {
    const actions = fakeActions();
    render(() => (
        <TopBar
            ws={{ ...DEFAULT_WORKSPACE, ...ws }}
            actions={actions as unknown as WorkspaceActions}
            locale="vi"
            root={root}
            onIndicators={onIndicators}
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

    it('the symbol button names the company and its exchange', async () => {
        rememberName({ symbol: 'TCB', name: 'Ngân hàng Á Châu', exchange: 'HSX' });
        setup({ slots: [{ ...DEFAULT_WORKSPACE.slots[0]!, symbol: 'TCB' }] });
        await vi.waitFor(() =>
            expect(document.querySelector('.symbol-name')?.textContent).toBe('Ngân hàng Á Châu'),
        );
        expect(document.querySelector('.symbol-exchange')?.textContent).toBe('HOSE');
    });

    it('a custom timeframe shows as a fourth pressed button', () => {
        setup({ slots: [{ ...DEFAULT_WORKSPACE.slots[0]!, timeframe: '2W' }] });
        const custom = screen.getByRole('button', { name: 'Nến 2 tuần' });
        expect(custom.textContent).toBe('2T');
        expect(custom.getAttribute('aria-pressed')).toBe('true');
    });

    it('the other-interval button opens the entry box and applies the choice', () => {
        const actions = setup();
        fireEvent.click(screen.getByRole('button', { name: /^Khung khác/ }));
        const box = screen.getByRole('textbox', { name: 'Đổi khung thời gian' });
        fireEvent.input(box, { target: { value: '6m' } });
        fireEvent.keyDown(box, { key: 'Enter' });
        expect(actions.setTimeframe).toHaveBeenCalledWith(0, '6M');
        expect(screen.queryByRole('textbox')).toBeNull();
    });

    it('the interval api opens the box with the typed digit', () => {
        let api: PopoverApi | undefined;
        render(() => (
            <TopBar
                ws={DEFAULT_WORKSPACE}
                actions={fakeActions() as unknown as WorkspaceActions}
                locale="vi"
                root={document.createElement('div')}
                onPopoverApi={(a) => (api = a)}
            />
        ));
        api!.openInterval('3');
        expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('3');
    });

    it('the custom timeframe button opens the box with the current interval', () => {
        setup({ slots: [{ ...DEFAULT_WORKSPACE.slots[0]!, timeframe: '2W' }] });
        fireEvent.click(screen.getByRole('button', { name: 'Nến 2 tuần' }));
        expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('2W');
    });

    it.each(['Escape', 'Enter'])('reopening the box keeps the focus to return to (%s)', (key) => {
        let api: PopoverApi | undefined;
        render(() => (
            <TopBar
                ws={DEFAULT_WORKSPACE}
                actions={fakeActions() as unknown as WorkspaceActions}
                locale="vi"
                root={document.createElement('div')}
                onPopoverApi={(a) => (api = a)}
            />
        ));
        const chart = document.body.appendChild(document.createElement('button'));
        chart.focus();
        api!.openInterval('3');
        expect(document.activeElement).toBe(screen.getByRole('textbox'));
        api!.openInterval('2');
        fireEvent.keyDown(screen.getByRole('textbox'), { key });
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(document.activeElement).toBe(chart);
        chart.remove();
    });

    it('search opened through the api with no text returns focus to where it was', () => {
        let api: PopoverApi | undefined;
        render(() => (
            <TopBar
                ws={DEFAULT_WORKSPACE}
                actions={fakeActions() as unknown as WorkspaceActions}
                locale="vi"
                root={document.createElement('div')}
                onPopoverApi={(a) => (api = a)}
            />
        ));
        const chart = document.body.appendChild(document.createElement('button'));
        chart.focus();
        api!.openSearch('');
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
        expect(document.activeElement).toBe(chart);
        chart.remove();
    });

    it('compare asked from a chart menu returns focus to that chart, not the menu item', () => {
        let api: PopoverApi | undefined;
        render(() => (
            <TopBar
                ws={DEFAULT_WORKSPACE}
                actions={fakeActions() as unknown as WorkspaceActions}
                locale="vi"
                root={document.createElement('div')}
                onPopoverApi={(a) => (api = a)}
            />
        ));
        const chart = document.body.appendChild(document.createElement('div'));
        chart.tabIndex = 0;
        const item = document.body.appendChild(document.createElement('button'));
        item.focus();
        // Menu chuột phải gỡ mục vừa chọn: tiêu điểm phải về khung biểu đồ của ô.
        api!.openCompare(chart);
        item.remove();
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
        expect(document.activeElement).toBe(chart);
        chart.remove();
    });

    it('compare opens the search in compare mode; a pick adds, a refusal is said', () => {
        const actions = setup({
            slots: [
                { ...DEFAULT_WORKSPACE.slots[0]!, symbol: 'FPT', compare: [{ symbol: 'VCB' }] },
            ],
        });
        actions.addComparison = vi.fn(() => false);
        const pick = (symbol: string) => {
            const box = screen.getByRole('combobox', { name: 'Chọn mã để so sánh' });
            fireEvent.input(box, { target: { value: symbol } });
            fireEvent.keyDown(box, { key: 'Enter' });
        };
        fireEvent.click(screen.getByRole('button', { name: 'So sánh với mã khác' }));
        // Mã của ô hay mã đã so sánh: không thêm, hộp vẫn mở và nói lý do.
        for (const symbol of ['FPT', 'VCB']) {
            pick(symbol);
            expect(screen.getByRole('status').textContent).toBe('Mã này đã có trên biểu đồ');
        }
        expect(actions.addComparison).not.toHaveBeenCalled();
        // Đã đủ 5 mã: store từ chối.
        pick('HPG');
        expect(actions.addComparison).toHaveBeenCalledWith(0, 'HPG');
        expect(screen.getByRole('status').textContent).toBe('Chỉ so sánh tối đa 5 mã');
        actions.addComparison = vi.fn(() => true);
        pick('HPG');
        expect(actions.addComparison).toHaveBeenCalledWith(0, 'HPG');
        expect(actions.setSymbol).not.toHaveBeenCalled();
        expect(screen.queryByRole('combobox')).toBeNull();
    });

    it('choosing a plain interval from the custom button keeps the focus on the bar', () => {
        const [ws, setWs] = createSignal<TerminalWorkspace>({
            ...DEFAULT_WORKSPACE,
            slots: [{ ...DEFAULT_WORKSPACE.slots[0]!, timeframe: '2W' }],
        });
        const actions = fakeActions();
        actions.setTimeframe.mockImplementation((_: number, timeframe: string) =>
            setWs((w) => ({ ...w, slots: [{ ...w.slots[0]!, timeframe }] })),
        );
        render(() => (
            <TopBar
                ws={ws()}
                actions={actions as unknown as WorkspaceActions}
                locale="vi"
                root={document.createElement('div')}
            />
        ));
        const custom = screen.getByRole('button', { name: 'Nến 2 tuần' });
        custom.focus();
        fireEvent.click(custom);
        const box = screen.getByRole('textbox');
        fireEvent.input(box, { target: { value: '1W' } });
        fireEvent.keyDown(box, { key: 'Enter' });
        expect(custom.isConnected).toBe(false);
        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Khung khác/ }));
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

    it('picks a layout from the grid menu', async () => {
        const actions = setup();
        fireEvent.click(screen.getByRole('button', { name: 'Lưới biểu đồ' }));
        // Các ô lưới nạp chậm: lần mở đầu có thể tới sau, tiêu điểm vẫn vào mục đầu.
        const first = await screen.findByRole('menuitemradio', { name: '1 biểu đồ' });
        await vi.waitFor(() => expect(document.activeElement).toBe(first));
        fireEvent.click(screen.getByRole('menuitemradio', { name: '4 biểu đồ' }));
        expect(actions.setLayout).toHaveBeenCalledWith('quad');
    });

    it('chart type acts on the active chart', () => {
        const actions = setup({ layout: 'two', activeSlot: 1 });
        fireEvent.click(screen.getByRole('button', { name: 'Kiểu biểu đồ' }));
        fireEvent.click(screen.getByRole('menuitemradio', { name: 'Đường' }));
        expect(actions.setSlot).toHaveBeenCalledWith(1, { seriesType: 'line' });
    });

    it('choosing Renko writes the chart type; the data part sits under a separator', () => {
        const actions = setup({ layout: 'two', activeSlot: 1 });
        fireEvent.click(screen.getByRole('button', { name: 'Kiểu biểu đồ' }));
        const menu = screen.getByRole('menu');
        expect(menu.querySelector('[role="separator"]')).not.toBeNull();
        expect(screen.getAllByRole('menuitemradio').map((el) => el.textContent)).toEqual([
            'Nến',
            'Thanh',
            'Đường',
            'Vùng',
            'Thường',
            'Heikin Ashi',
            'Renko',
            'Kagi',
            'Point & Figure',
            'Line Break',
        ]);
        // Kiểu thường: không có ô tham số.
        expect(screen.queryByRole('menuitemcheckbox')).toBeNull();
        fireEvent.click(screen.getByRole('menuitemradio', { name: 'Renko' }));
        expect(actions.setSlot).toHaveBeenCalledWith(1, { chartType: 'renko' });
    });

    it('renko box: switching method writes its start value, 0 fixed is refused and said', async () => {
        const renko = {
            ...DEFAULT_WORKSPACE.slots[0]!,
            chartType: 'renko' as const,
            chartTypeParams: {
                ...DEFAULT_CHART_TYPE_PARAMS,
                renkoBox: { kind: 'fixed' as const, value: 2 },
            },
        };
        const actions = setup({ slots: [renko] });
        fireEvent.click(screen.getByRole('button', { name: 'Kiểu biểu đồ' }));
        fireEvent.change(await screen.findByLabelText('Kích thước hộp: cách tính'), {
            target: { value: 'atr' },
        });
        expect(actions.setSlot).toHaveBeenLastCalledWith(0, {
            chartTypeParams: { ...renko.chartTypeParams, renkoBox: { kind: 'atr', value: 14 } },
        });
        actions.setSlot.mockClear();

        const box = screen.getByLabelText<HTMLInputElement>('Kích thước hộp');
        fireEvent.change(box, { target: { value: '0' } });
        expect(box.getAttribute('aria-invalid')).toBe('true');
        expect(screen.getByRole('alert').textContent).toBe('Nhập một số lớn hơn 0');
        expect(actions.setSlot).not.toHaveBeenCalled();

        fireEvent.change(box, { target: { value: '3' } });
        expect(box.getAttribute('aria-invalid')).toBe('false');
        expect(actions.setSlot).toHaveBeenLastCalledWith(0, {
            chartTypeParams: { ...renko.chartTypeParams, renkoBox: { kind: 'fixed', value: 3 } },
        });

        fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Giá thực trên thang giá' }));
        expect(actions.setSlot).toHaveBeenLastCalledWith(0, { realPrices: false });
    });

    it('point and figure takes a reversal count, line break a line count', async () => {
        const pnf = { ...DEFAULT_WORKSPACE.slots[0]!, chartType: 'pointAndFigure' as const };
        const actions = setup({ slots: [pnf] });
        fireEvent.click(screen.getByRole('button', { name: 'Kiểu biểu đồ' }));
        const reversal = await screen.findByLabelText<HTMLInputElement>('Đảo chiều (số hộp)');
        fireEvent.change(reversal, { target: { value: '11' } });
        expect(reversal.getAttribute('aria-invalid')).toBe('true');
        expect(actions.setSlot).not.toHaveBeenCalled();
        fireEvent.change(reversal, { target: { value: '2' } });
        expect(actions.setSlot).toHaveBeenLastCalledWith(0, {
            chartTypeParams: { ...DEFAULT_CHART_TYPE_PARAMS, pnfReversal: 2 },
        });
    });

    it('kagi reversal names its unit: percent, or bars for ATR', async () => {
        const kagi = { ...DEFAULT_WORKSPACE.slots[0]!, chartType: 'kagi' as const };
        setup({ slots: [kagi] });
        fireEvent.click(screen.getByRole('button', { name: 'Kiểu biểu đồ' }));
        expect((await screen.findByLabelText<HTMLInputElement>('Đảo chiều (%)')).value).toBe('1');
        cleanup();
        setup({
            slots: [
                {
                    ...kagi,
                    chartTypeParams: {
                        ...DEFAULT_CHART_TYPE_PARAMS,
                        kagiReversal: { kind: 'atr', value: 14 },
                    },
                },
            ],
        });
        fireEvent.click(screen.getByRole('button', { name: 'Kiểu biểu đồ' }));
        expect((await screen.findByLabelText<HTMLInputElement>('Đảo chiều (nến)')).value).toBe(
            '14',
        );
    });

    it('the indicators button shows only when wired and hands over itself', () => {
        setup();
        expect(screen.queryByRole('button', { name: 'Chỉ báo' })).toBeNull();
        cleanup();
        const onIndicators = vi.fn();
        setup({}, document.createElement('div'), onIndicators);
        const button = screen.getByRole('button', { name: 'Chỉ báo' });
        expect(button.textContent).toContain('Chỉ báo');
        fireEvent.click(button);
        expect(onIndicators).toHaveBeenCalledWith(button);
        // Không còn menu bảy chỉ báo nhanh.
        expect(screen.queryByRole('menu')).toBeNull();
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

    it('undo and redo follow the store', () => {
        const [view, setView] = createStore({
            canUndo: false,
            canRedo: false,
            docState: 'ready' as string,
        });
        const undo = vi.fn();
        const redo = vi.fn();
        const drawing = { view, actions: { undo, redo } } as unknown as DrawingStore;
        render(() => (
            <TopBar
                ws={DEFAULT_WORKSPACE}
                actions={fakeActions() as unknown as WorkspaceActions}
                locale="vi"
                root={document.createElement('div')}
                drawing={drawing}
            />
        ));
        const undoButton = screen.getByRole('button', { name: 'Hoàn tác' }) as HTMLButtonElement;
        const redoButton = screen.getByRole('button', { name: 'Làm lại' }) as HTMLButtonElement;
        expect(undoButton.disabled && redoButton.disabled).toBe(true);
        setView({ canUndo: true });
        expect(undoButton.disabled).toBe(false);
        expect(redoButton.disabled).toBe(true);
        fireEvent.click(undoButton);
        expect(undo).toHaveBeenCalledOnce();
        setView({ canUndo: false, canRedo: true });
        fireEvent.click(redoButton);
        expect(redo).toHaveBeenCalledOnce();
        expect(undoButton.disabled).toBe(true);
        // Tài liệu của ô chưa `ready` (đang tải, đang tính lại giá, hỏng): như mọi nút vẽ khác.
        setView({ canUndo: true, canRedo: true, docState: 'loading' });
        expect(undoButton.disabled && redoButton.disabled).toBe(true);
    });

    it('no fullscreen button where fullscreen is off', () => {
        Object.defineProperty(document, 'fullscreenEnabled', { value: false, configurable: true });
        setup();
        expect(screen.queryByRole('button', { name: 'Toàn màn hình' })).toBeNull();
        Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
    });
});

describe('TopBar symbol button', () => {
    it('names the ticker, and never shows the previous symbol’s name', async () => {
        const pending: Record<string, (body: unknown) => void> = {};
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) => {
                const p = new URL(url, 'http://x').searchParams;
                const symbol = p.get('symbols')!;
                if (p.get('level') !== 'STOCK')
                    return Promise.resolve(new Response(JSON.stringify({ items: [] })));
                return new Promise<Response>((resolve) => {
                    pending[symbol] = (items) => resolve(new Response(JSON.stringify({ items })));
                });
            }),
        );
        const [ws, setWs] = createStore<TerminalWorkspace>(structuredClone(DEFAULT_WORKSPACE));
        const setSymbol = (symbol: string) =>
            setWs((w) => ({
                ...w,
                slots: w.slots.map((s, i) => (i === 0 ? { ...s, symbol } : s)),
            }));
        setSymbol('ACB');
        render(() => (
            <TopBar
                ws={ws}
                actions={fakeActions() as unknown as WorkspaceActions}
                locale="vi"
                root={document.createElement('div')}
            />
        ));
        const button = () => screen.getByRole('button', { name: /^Tìm mã: / });
        expect(button().getAttribute('aria-label')).toBe('Tìm mã: ACB');
        pending.ACB!([{ symbol: 'ACB', name: 'Ngân hàng ACB' }]);
        await vi.waitFor(() => expect(button().textContent).toContain('Ngân hàng ACB'));
        setSymbol('SSI');
        expect(button().getAttribute('aria-label')).toBe('Tìm mã: SSI');
        expect(button().textContent).not.toContain('Ngân hàng ACB');
        // Tên của mã mới hiện khi về.
        pending.SSI!([{ symbol: 'SSI', name: 'Chứng khoán SSI' }]);
        await vi.waitFor(() => expect(button().textContent).toContain('Chứng khoán SSI'));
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

describe('TopBar folds into "More"', () => {
    const tt = terminalT('vi');
    /** Trình nghe đổi cỡ của thanh: gọi tay khi nội dung nở ra. */
    let resized = () => {};
    /** Bề rộng giả: happy-dom không dàn trang. Mỗi nút gập được rộng 70px. */
    const WIDTHS: [string, number][] = [
        ['.tb-item:has(.top-bar-name)', 250],
        ['.tb-item', 70],
        ['.symbol-select', 100],
        ['.intervals', 90],
        ['.tb-button', 34],
        ['.top-bar-divider', 1],
    ];
    function sized(width: number) {
        vi.stubGlobal(
            'ResizeObserver',
            class {
                constructor(callback: () => void) {
                    resized = callback;
                }
                observe() {}
                disconnect() {}
            },
        );
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
            this: Element,
        ) {
            const found = WIDTHS.find(([selector]) => this.matches(selector));
            return new DOMRect(0, 0, found?.[1] ?? 0, 34);
        });
        const actions = fakeActions();
        const root = document.createElement('div');
        root.requestFullscreen = vi.fn(async () => {});
        const tools = {
            paletteKey: 'Ctrl + K',
            commandPalette: vi.fn(),
            screenshot: vi.fn(),
            copyImage: vi.fn(),
            exportCsv: vi.fn(),
            dataWindow: vi.fn(),
            formulaEditor: vi.fn(),
            scan: vi.fn(),
            tester: vi.fn(),
            alerts: vi.fn(),
            chartSettings: vi.fn(),
            shortcuts: vi.fn(),
        };
        const drawing = {
            view: { canUndo: true, canRedo: false, docState: 'ready' },
            actions: { undo: vi.fn(), redo: vi.fn() },
        };
        const onShare = vi.fn();
        render(() => (
            <TopBar
                ws={DEFAULT_WORKSPACE}
                actions={actions as unknown as WorkspaceActions}
                locale="vi"
                root={root}
                drawing={drawing as unknown as DrawingStore}
                onIndicators={() => {}}
                templates={{ storage: null, notices: { push: vi.fn() } }}
                onReplay={() => {}}
                replayReady
                onShare={onShare}
                tools={tools}
            />
        ));
        return { actions, tools, drawing, onShare };
    }
    afterEach(() => vi.restoreAllMocks());

    const folded = () =>
        [...document.querySelectorAll<HTMLElement>('.tb-item.folded')].map((el) => el.dataset.tb);
    const more = () => screen.getByRole('button', { name: tt('toolbar.more') });
    const menuNames = () =>
        [...screen.getByRole('menu', { name: tt('toolbar.more') }).querySelectorAll('button')].map(
            (b) =>
                b.getAttribute('aria-label') ?? b.querySelector('.phone-more-label')?.textContent,
        );
    const extras = () => [
        tt('shortcuts.commandPalette'),
        tt('toolbar.screenshot'),
        tt('toolbar.copyImage'),
        tt('toolbar.shareLink'),
        tt('toolbar.exportCsv'),
        tt('panel.dataWindow'),
        tt('toolbar.formulaEditor'),
        tt('panel.tab.scan'),
        tt('panel.tab.tester'),
        tt('widget.alerts'),
        tt('settings.chartTitle'),
        tt('shortcuts.title'),
    ];

    it('at 768 px the lowest priority controls fold into More in order', () => {
        sized(768);
        expect(new Set(folded())).toEqual(new Set(['layout', 'sync', 'uiScale', 'fullscreen']));
        expect(more().getAttribute('aria-expanded')).toBe('false');
        // Nút đã gập rời khỏi cây truy cập.
        expect(screen.queryByRole('button', { name: tt('toolbar.layout') })).toBeNull();
        fireEvent.click(more());
        expect(more().getAttribute('aria-expanded')).toBe('true');
        expect(menuNames()).toEqual([
            tt('toolbar.layout'),
            tt('sync.title'),
            tt('toolbar.uiScale'),
            tt('toolbar.fullscreen'),
            ...extras(),
        ]);
    });

    it('nothing folds at 1440 px', () => {
        sized(1440);
        expect(folded()).toEqual([]);
        fireEvent.click(more());
        expect(menuNames()).toEqual(extras());
    });

    it('folded controls work from the More menu', async () => {
        const { actions, tools, onShare } = sized(768);
        fireEvent.click(more());
        const layout = screen.getByRole('menuitem', { name: tt('toolbar.layout') });
        fireEvent.click(layout);
        fireEvent.click(await screen.findByRole('menuitemradio', { name: tt('layout.quad') }));
        expect(actions.setLayout).toHaveBeenCalledWith('quad');
        // Menu con đóng, menu "Thêm" còn mở và giữ tiêu điểm ở mục vừa dùng.
        expect(screen.getByRole('menu', { name: tt('toolbar.more') })).toBeTruthy();
        expect(document.activeElement).toBe(layout);

        fireEvent.click(
            screen.getByRole('menuitem', { name: new RegExp(tt('toolbar.shareLink')) }),
        );
        expect(onShare).toHaveBeenCalledWith(more());
        expect(screen.queryByRole('menu')).toBeNull();
        fireEvent.click(more());
        fireEvent.click(screen.getByRole('menuitem', { name: /Ctrl \+ K/ }));
        expect(tools.commandPalette).toHaveBeenCalled();
    });

    it('Escape closes the submenu first, then More, and returns focus', async () => {
        sized(768);
        fireEvent.click(more());
        const scale = screen.getByRole('menuitem', { name: tt('toolbar.uiScale') });
        fireEvent.click(scale);
        fireEvent.keyDown(screen.getByRole('menuitemradio', { name: '115%' }), { key: 'Escape' });
        expect(document.activeElement).toBe(scale);
        fireEvent.keyDown(scale, { key: 'ArrowDown' });
        expect(document.activeElement).toBe(
            screen.getByRole('menuitemcheckbox', { name: tt('toolbar.fullscreen') }),
        );
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
        expect(screen.queryByRole('menu')).toBeNull();
        expect(document.activeElement).toBe(more());
    });

    it('the fullscreen item in More is a checkbox item, not a pressed menu item', () => {
        sized(300);
        fireEvent.click(more());
        const item = screen.getByRole('menuitemcheckbox', { name: tt('toolbar.fullscreen') });
        expect(item.getAttribute('aria-checked')).toBe('false');
        expect(item.hasAttribute('aria-pressed')).toBe(false);
    });

    it('Tab in a submenu closes the whole More menu', () => {
        sized(300);
        fireEvent.click(more());
        fireEvent.click(screen.getByRole('menuitem', { name: tt('toolbar.uiScale') }));
        fireEvent.keyDown(screen.getByRole('menuitemradio', { name: '115%' }), { key: 'Tab' });
        expect(screen.queryByRole('menu')).toBeNull();
        expect(document.activeElement).toBe(more());
    });

    it('Escape in the template name field inside More closes only the field', async () => {
        sized(300);
        fireEvent.click(more());
        fireEvent.click(screen.getByRole('menuitem', { name: tt('template.menu') }));
        fireEvent.click(await screen.findByRole('menuitem', { name: tt('template.save') }));
        const field = screen.getByRole('textbox', { name: tt('template.name') });
        fireEvent.keyDown(field, { key: 'Escape' });
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(screen.getByRole('menu', { name: tt('toolbar.more') })).toBeTruthy();
        expect(document.activeElement).toBe(
            screen.getByRole('menuitem', { name: tt('template.menu') }),
        );
    });

    it('naming a template on the bar folds others so "More" stays on screen', async () => {
        sized(768);
        const before = folded().length;
        fireEvent.click(screen.getByRole('button', { name: tt('template.menu') }));
        fireEvent.click(await screen.findByRole('menuitem', { name: tt('template.save') }));
        resized();
        expect(folded()).not.toContain('templates');
        expect(folded().length).toBeGreaterThan(before);
        fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
        resized();
        expect(folded()).toHaveLength(before);
    });
});
