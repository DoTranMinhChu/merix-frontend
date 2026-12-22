// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import type { Rect } from '@merix/chart';
import type { Locale } from '@core/i18n';
import type { CellReadout } from '../chartCell';
import type { MerixBar } from '../data/merixBars';
import { terminalT } from '../i18n';
import type { IndicatorInstance } from '../indicators/instance';
import type { IndicatorReading } from '../indicators/layer';
import { Legend, type LegendProps } from './Legend';

afterEach(cleanup);

const bar = (patch: Partial<Pick<MerixBar, 'ohlcFilled' | 'raw'>> = {}): MerixBar => ({
    // 18/12/2026 nửa đêm UTC+7.
    time: Date.UTC(2026, 11, 17, 17),
    open: 47.1,
    high: 47.5,
    low: 46.7,
    close: 47.05,
    volume: 1_234_567,
    isClosed: true,
    ohlcFilled: false,
    raw: { open: 47.1, high: 47.5, low: 46.7, close: 47.05 },
    ...patch,
});

const PANE: Rect = { x: 0, y: 0, width: 700, height: 400 };
const SMA_50: IndicatorInstance = { id: 'sma:a', defId: 'sma', params: { length: 50 } };
const VOLUME: IndicatorInstance = { id: 'volume:a', defId: 'volume' };
const RSI: IndicatorInstance = { id: 'rsi:a', defId: 'rsi' };
const MACD: IndicatorInstance = { id: 'macd:a', defId: 'macd' };
const VPVR: IndicatorInstance = { id: 'vpvr:a', defId: 'vpvr' };

const reading = (
    id: string,
    value: number,
    color = '#60A5FA',
    patch: Partial<IndicatorReading> = {},
): IndicatorReading => ({
    id,
    paneId: id.startsWith('volume:') ? 'volume' : 'main',
    values: [{ color, value }],
    hidden: false,
    error: false,
    ...patch,
});

type Options = Partial<Omit<LegendProps, 'readout'>> & { paneRect?: Rect };

function show(readout: Partial<CellReadout>, options: Options = {}) {
    const { paneRect = PANE, ...rest } = options;
    const props: LegendProps = {
        readout: { bar: bar(), prevClose: 46.5, indicators: [], ...readout },
        indicators: [],
        symbol: 'FPT',
        timeframe: '1D',
        unit: 'VND',
        locale: 'vi' as Locale,
        phone: false,
        paneRects: { main: paneRect },
        containerWidth: 764,
        onToggle: vi.fn(),
        onRemove: vi.fn(),
        onMove: vi.fn(),
        onPlace: vi.fn(),
        ...rest,
    };
    render(() => <Legend {...props} />);
    return document.querySelector('.chart-legend')!.textContent!;
}

const labels = () => [...document.querySelectorAll('.field-label')].map((el) => el.textContent);
const menuItems = () =>
    [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].map((el) => ({
        text: el.textContent,
        disabled: el.disabled,
    }));
/** Hai khung con RSI rồi MACD, mỗi khung ở toạ độ riêng. */
const SUB_PANES = {
    indicators: [RSI, MACD],
    paneRects: {
        main: PANE,
        'pane:rsi:a': { x: 0, y: 300, width: 700, height: 100 },
        'pane:macd:a': { x: 0, y: 404, width: 700, height: 100 },
    },
};
const subReadout = {
    indicators: [
        reading('rsi:a', 55, '#22C7E5', { paneId: 'pane:rsi:a' }),
        reading('macd:a', 0.4, '#60A5FA', { paneId: 'pane:macd:a' }),
    ],
};

describe('Legend', () => {
    it('writes prices in the reader locale', () => {
        const vi = show({});
        expect(vi).toContain('FPT');
        expect(vi).toContain('18/12');
        expect(vi).toContain('47,05');
        expect(vi).toMatch(/1,2\sTr/);
        cleanup();
        const en = show({}, { locale: 'en' });
        expect(en).toContain('47.05');
        expect(en).toContain('12/18');
    });

    it('shows the change against the previous close', () => {
        expect(show({})).toContain('+1,18%');
    });

    it('says close only for a filled session, without the O/H/L labels', () => {
        const text = show({ bar: bar({ ohlcFilled: true }) });
        const t = terminalT('vi');
        expect(text).toContain(t('legend.closeOnly'));
        expect(labels()).not.toContain(t('chart.open'));
        expect(labels()).toContain(t('chart.close'));
    });

    it('shows the raw close when it differs from the adjusted one', () => {
        const text = show({ bar: bar({ raw: { open: 48, high: 48.5, low: 47.9, close: 48.2 } }) });
        expect(text).toContain(terminalT('vi')('legend.rawClose'));
        expect(text).toContain('48,2');
        cleanup();
        expect(show({})).not.toContain(terminalT('vi')('legend.rawClose'));
    });

    it('names indicator rows by their short label and removes one', () => {
        const onRemove = vi.fn();
        const text = show(
            {
                indicators: [
                    reading('sma:a', 46.912, '#A78BFA'),
                    reading('volume:a', 2_000_000, '#16c784'),
                ],
            },
            { onRemove, indicators: [SMA_50, VOLUME] },
        );
        expect(text).toContain('SMA 50');
        expect(text).toContain('46,91');
        // Khối lượng không có tên tắt: tên trong catalog terminal.
        expect(text).toContain(terminalT('vi')('indicator.volume'));
        fireEvent.click(screen.getByRole('button', { name: 'Gỡ bỏ SMA 50' }));
        expect(onRemove).toHaveBeenCalledWith('sma:a');
        fireEvent.click(screen.getByRole('button', { name: 'Gỡ bỏ Khối lượng' }));
        expect(onRemove).toHaveBeenLastCalledWith('volume:a');
    });

    it('small cell hides the volume line and uses the pane width', () => {
        const volume = terminalT('vi')('legend.volume');
        expect(labels()).toEqual([]);
        show({});
        expect(labels()).toContain(volume);
        cleanup();
        show({}, { paneRect: { x: 0, y: 0, width: 712, height: 180 } });
        expect(labels()).not.toContain(volume);
        // Lề phải là phần khung không thuộc vùng giá: trục giá, đo thật chứ không đoán.
        const legend = document.querySelector<HTMLElement>('.chart-legend')!;
        expect(legend.style.marginRight).toBe(`${764 - 0 - 712}px`);
    });

    it('narrow cell keeps the header on one line without the volume field', () => {
        const volume = terminalT('vi')('legend.volume');
        show({});
        expect(document.querySelector('.chart-header')!.classList.contains('one-line')).toBe(false);
        cleanup();
        const text = show({}, { paneRect: { x: 0, y: 0, width: 300, height: 400 } });
        expect(document.querySelector('.chart-header')!.classList.contains('one-line')).toBe(true);
        expect(labels()).not.toContain(volume);
        // Chỉ mã, giá đóng cửa và thay đổi %: không ngày, không giá mở cửa.
        const t = terminalT('vi');
        expect(text).toContain('FPT');
        expect(labels()).toEqual([t('chart.close')]);
        expect(text).toContain('47,05');
        expect(text).toContain('+1,18%');
        expect(text).not.toContain('18/12');
        expect(text).not.toContain('47,1');
    });

    it('a volume row hides the header volume field at any size', () => {
        show({ indicators: [reading('volume:a', 1_234_567, '#16c784')] }, { indicators: [VOLUME] });
        expect(labels()).not.toContain(terminalT('vi')('legend.volume'));
        // Số khối lượng vẫn còn, ở dòng chỉ báo.
        expect(document.querySelector('.legend-row')!.textContent).toContain('Khối lượng');
    });

    it('keeps the focused remove button across a refresh', () => {
        const indicators = (value: number) => [reading('sma:b', value)];
        const [readout, setReadout] = createSignal<CellReadout>({
            bar: bar(),
            prevClose: 46.5,
            indicators: indicators(46.9),
        });
        render(() => (
            <Legend
                readout={readout()}
                symbol="FPT"
                timeframe="1D"
                unit="VND"
                locale="vi"
                phone={false}
                indicators={[{ id: 'sma:b', defId: 'sma' }]}
                onToggle={() => {}}
                onRemove={() => {}}
                onMove={() => {}}
                onPlace={() => {}}
                paneRects={{ main: PANE }}
                containerWidth={764}
            />
        ));
        const button = screen.getByRole('button', { name: 'Gỡ bỏ SMA 20' });
        button.focus();
        // Con trỏ di: mỗi khung hình một bản đọc mới, đối tượng mới.
        setReadout({ bar: bar(), prevClose: 46.5, indicators: indicators(47.3) });
        expect(document.activeElement).toBe(button);
        expect(document.querySelector('.chart-legend')!.textContent).toContain('47,30');
    });

    it('sub-pane rows sit at their pane top', () => {
        const text = show(subReadout, SUB_PANES);
        const blocks = [...document.querySelectorAll<HTMLElement>('.pane-legend')];
        expect(blocks.map((el) => el.style.top)).toEqual(['304px', '408px']);
        expect(blocks[0]!.textContent).toContain('RSI 14');
        expect(blocks[1]!.textContent).toContain('MACD 12 26 9');
        // Khối khung giá chỉ còn dòng đầu.
        expect(text).not.toContain('RSI 14');
    });

    it('hide dims the row and drops its values', () => {
        const onToggle = vi.fn();
        show({ indicators: [reading('rsi:a', 55.5)] }, { indicators: [RSI], onToggle });
        fireEvent.click(screen.getByRole('button', { name: 'Ẩn RSI 14' }));
        expect(onToggle).toHaveBeenCalledWith('rsi:a');
        cleanup();
        show(
            { indicators: [reading('rsi:a', 55.5, '#22C7E5', { hidden: true })] },
            { indicators: [{ ...RSI, hidden: true }] },
        );
        const row = document.querySelector('.legend-row')!;
        expect(row.classList.contains('is-hidden')).toBe(true);
        expect(row.textContent).not.toContain('55,5');
        expect(row.querySelector('.legend-value')).toBeNull();
    });

    it('show brings it back', () => {
        const onToggle = vi.fn();
        show(
            { indicators: [reading('rsi:a', 55.5, '#22C7E5', { hidden: true })] },
            { indicators: [{ ...RSI, hidden: true }], onToggle },
        );
        fireEvent.click(screen.getByRole('button', { name: 'Hiện RSI 14' }));
        expect(onToggle).toHaveBeenCalledWith('rsi:a');
    });

    it('buttons name their indicator', () => {
        show({ indicators: [reading('rsi:a', 55.5)] }, { indicators: [RSI], onSettings: vi.fn() });
        for (const name of ['Ẩn RSI 14', 'Cài đặt RSI 14', 'Gỡ bỏ RSI 14', 'Thêm RSI 14'])
            expect(screen.getByRole('button', { name })).toBeTruthy();
    });

    it('settings passes the button that opened it', () => {
        const onSettings = vi.fn();
        show({ indicators: [reading('rsi:a', 55.5)] }, { indicators: [RSI], onSettings });
        const gear = screen.getByRole('button', { name: 'Cài đặt RSI 14' });
        fireEvent.click(gear);
        expect(onSettings).toHaveBeenCalledWith('rsi:a', gear);
    });

    it('no settings button for volume', () => {
        show(
            { indicators: [reading('volume:a', 1_000_000)] },
            { indicators: [VOLUME], onSettings: vi.fn() },
        );
        expect(screen.queryByRole('button', { name: /^Cài đặt/ })).toBeNull();
        // Khối lượng cũng không vào được khung giá.
        fireEvent.click(screen.getByRole('button', { name: 'Thêm Khối lượng' }));
        const texts = menuItems().map((item) => item.text);
        expect(texts).not.toContain('Đưa vào khung giá');
    });

    it('move up and down are disabled at the ends', () => {
        const onMove = vi.fn();
        show(subReadout, { ...SUB_PANES, onMove });
        fireEvent.click(screen.getByRole('button', { name: 'Thêm RSI 14' }));
        expect(menuItems().slice(0, 2)).toEqual([
            { text: 'Đưa khung này lên', disabled: true },
            { text: 'Đưa khung này xuống', disabled: false },
        ]);
        fireEvent.click(screen.getByRole('menuitem', { name: 'Đưa khung này xuống' }));
        expect(onMove).toHaveBeenCalledWith('rsi:a', 1);
        fireEvent.click(screen.getByRole('button', { name: 'Thêm MACD 12 26 9' }));
        expect(menuItems().slice(0, 2)).toEqual([
            { text: 'Đưa khung này lên', disabled: false },
            { text: 'Đưa khung này xuống', disabled: true },
        ]);
    });

    it('move to the price pane', () => {
        const onPlace = vi.fn();
        show(subReadout, { ...SUB_PANES, onPlace });
        fireEvent.click(screen.getByRole('button', { name: 'Thêm RSI 14' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Đưa vào khung giá' }));
        expect(onPlace).toHaveBeenCalledWith('rsi:a', 'main');
        cleanup();
        // SMA vốn ở khung giá: menu đưa nó ra khung riêng, không có mục đưa khung lên xuống.
        show({ indicators: [reading('sma:a', 46.9)] }, { indicators: [SMA_50], onPlace });
        fireEvent.click(screen.getByRole('button', { name: 'Thêm SMA 50' }));
        expect(menuItems().map((item) => item.text)).toEqual(['Đưa ra khung riêng', 'Gỡ bỏ']);
        fireEvent.click(screen.getByRole('menuitem', { name: 'Đưa ra khung riêng' }));
        expect(onPlace).toHaveBeenLastCalledWith('sma:a', 'own');
    });

    it('no move items for vpvr', () => {
        const onRemove = vi.fn();
        show({ indicators: [reading('vpvr:a', 0)] }, { indicators: [VPVR], onRemove });
        fireEvent.click(screen.getByRole('button', { name: 'Thêm VPVR 24' }));
        expect(menuItems().map((item) => item.text)).toEqual(['Gỡ bỏ']);
        fireEvent.click(screen.getByRole('menuitem', { name: 'Gỡ bỏ' }));
        expect(onRemove).toHaveBeenCalledWith('vpvr:a');
    });

    it('collapsed shows the count', () => {
        show(
            {
                indicators: [reading('sma:a', 46.9), ...subReadout.indicators],
            },
            { ...SUB_PANES, indicators: [SMA_50, RSI, MACD] },
        );
        expect(document.querySelectorAll('.legend-row')).toHaveLength(3);
        fireEvent.click(screen.getByRole('button', { name: 'Thu gọn chú giải' }));
        // Cả khối khung con cũng gộp vào một dòng.
        expect(document.querySelectorAll('.legend-row')).toHaveLength(0);
        expect(document.querySelectorAll('.pane-legend')).toHaveLength(0);
        const toggle = screen.getByRole('button', { name: '3 chỉ báo' });
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        fireEvent.click(toggle);
        expect(document.querySelectorAll('.legend-row')).toHaveLength(3);
    });

    it('starts collapsed on the phone, one indicator in words', () => {
        show({ indicators: [reading('rsi:a', 55.5)] }, { indicators: [RSI], phone: true });
        expect(document.querySelectorAll('.legend-row')).toHaveLength(0);
        expect(screen.getByRole('button', { name: '1 chỉ báo' })).toBeTruthy();
        cleanup();
        // Không có chỉ báo thì không có nút thu gọn.
        show({}, { phone: true });
        expect(document.querySelector('.legend-toggle')).toBeNull();
    });

    it('failed indicator says so', () => {
        show(
            { indicators: [reading('rsi:a', 0, '#22C7E5', { error: true, values: [] })] },
            { indicators: [RSI] },
        );
        expect(document.querySelector('.legend-row')!.textContent).toContain(
            terminalT('vi')('legend.failed'),
        );
    });
});
