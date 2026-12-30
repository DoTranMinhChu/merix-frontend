// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { inkOn, themeStyles, type Rect } from '@merix/chart';
import type { Locale } from '@core/i18n';
import type { CellReadout } from '../chartCell';
import type { MerixBar } from '../data/merixBars';
import type { FailureReason } from '../formula/protocol';
import { terminalT } from '../i18n';
import type { IndicatorInstance } from '../indicators/instance';
import type { IndicatorReading } from '../indicators/layer';
import { resolveSample } from '../indicators/resolve';
import { palette } from '../drawings/palette';
import { defaultColour } from '../theme';
import { fakeUserHost, ready } from '../indicators/fakeUserHost';
import { setUserHost } from '../indicators/user';
import { Legend, type LegendProps } from './Legend';

// Đếm số lần chạy công thức trên nến giả (ô màu của dòng ẩn).
vi.mock('../indicators/resolve', async (importOriginal) => {
    const real = await importOriginal<typeof import('../indicators/resolve')>();
    return { ...real, resolveSample: vi.fn(real.resolveSample) };
});

afterEach(cleanup);
// Dòng so sánh nạp chậm: biên dịch sẵn chunk, kẻo lần đầu lúc cả bộ chạy song song quá hạn chờ.
beforeAll(() => import('./CompareRows'), 30_000);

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
    values: [{ title: '', color, value }],
    hidden: false,
    error: false,
    pending: false,
    failure: null,
    ...patch,
});

type Options = Partial<Omit<LegendProps, 'readout'>> & { paneRect?: Rect };

function show(readout: Partial<CellReadout>, options: Options = {}) {
    const { paneRect = PANE, ...rest } = options;
    const props: LegendProps = {
        readout: {
            bar: bar(),
            real: null,
            prevClose: 46.5,
            indicators: [],
            compare: [],
            ...readout,
        },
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
        // Ngày đủ năm theo mẫu của ngôn ngữ (`datePattern`): kéo về năm cũ vẫn biết nến năm nào.
        expect(vi).toContain('18/12/2026');
        expect(vi).toContain('47.05');
        expect(vi).toContain('1.2tr');
        cleanup();
        const en = show({}, { locale: 'en' });
        expect(en).toContain('47.05');
        expect(en).toContain('12/18/2026');
    });

    it('shows the change against the previous close', () => {
        expect(show({})).toContain('+1.18%');
    });

    it('names a transformed chart type after the timeframe, never the plain one', () => {
        const metas = () =>
            [...document.querySelectorAll('.chart-meta')].map((el) => el.textContent);
        show({}, { chartType: 'heikinAshi' });
        expect(metas()[1]).toBe('Heikin Ashi');
        cleanup();
        show({}, { chartType: 'regular' });
        expect(metas()).not.toContain('Thường');
        expect(metas()).toHaveLength(2);
    });

    it('the change on a transformed chart is the real move, not the brick’s', () => {
        const brick: MerixBar = { ...bar(), open: 49, high: 50, low: 49, close: 50 };
        const text = show({ bar: brick, real: bar(), prevClose: 46.5 }, { chartType: 'renko' });
        expect(text).toContain('+1.18%');
        expect(text).toContain('50.00');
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
        expect(text).toContain('48.2');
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
        expect(text).toContain('46.91');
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
        expect(text).toContain('47.05');
        expect(text).toContain('+1.18%');
        expect(text).not.toContain('18/12');
        expect(text).not.toContain('47.1');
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
            real: null,
            prevClose: 46.5,
            indicators: indicators(46.9),
            compare: [],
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
        const eye = document.querySelector('.legend-eye path');
        // Con trỏ di: mỗi khung hình một bản đọc mới, đối tượng mới.
        setReadout({
            bar: bar(),
            real: null,
            prevClose: 46.5,
            indicators: indicators(47.3),
            compare: [],
        });
        expect(document.activeElement).toBe(button);
        // Hình con mắt không đổi thì không dựng lại SVG (mỗi lần rê chuột, mỗi dòng).
        expect(document.querySelector('.legend-eye path')).toBe(eye);
        expect(document.querySelector('.chart-legend')!.textContent).toContain('47.30');
    });

    it('a crosshair move rewrites the header fields, not their nodes', () => {
        // Mỗi lần rê chuột là một khung hình: dựng lại span của từng ô giá tốn thời gian khung.
        // Nến tăng rồi nến giảm: màu của ô giá phải đổi theo, không chỉ chữ.
        const up = { open: 47.1, high: 47.5, low: 46.7, close: 47.4 };
        const [readout, setReadout] = createSignal<CellReadout>({
            bar: { ...bar(), ...up, raw: up },
            real: null,
            prevClose: 46.5,
            indicators: [],
            compare: [],
        });
        render(() => (
            <Legend
                readout={readout()}
                symbol="FPT"
                timeframe="1D"
                unit="VND"
                locale="vi"
                phone={false}
                indicators={[]}
                onToggle={() => {}}
                onRemove={() => {}}
                onMove={() => {}}
                onPlace={() => {}}
                paneRects={{ main: PANE }}
                containerWidth={764}
            />
        ));
        const values = () => [...document.querySelectorAll('.chart-header .field-value')];
        const before = values();
        expect(before.length).toBeGreaterThanOrEqual(4);
        expect(before[0]!.className).toContain('up');
        const raw = { open: 48.2, high: 48.5, low: 47.6, close: 47.9 };
        setReadout({
            bar: { ...bar(), ...raw, raw },
            real: null,
            prevClose: 46.5,
            indicators: [],
            compare: [],
        });
        const after = values();
        expect(after).toHaveLength(before.length);
        after.forEach((node, i) => expect(node).toBe(before[i]));
        expect(after[0]!.textContent).toBe('48.20');
        expect(after[0]!.className).toContain('down');
        expect(after[0]!.className).not.toContain('up');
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
        // Lớp chỉ báo không trả giá trị cho phiên bản ẩn.
        show(
            { indicators: [reading('rsi:a', 0, '', { hidden: true, values: [] })] },
            { indicators: [{ ...RSI, hidden: true, plots: { '0': { color: '#ff0000' } } }] },
        );
        const row = document.querySelector('.legend-row')!;
        expect(row.classList.contains('is-hidden')).toBe(true);
        expect(row.textContent).not.toContain('55.5');
        expect(row.querySelector('.legend-value')).toBeNull();
        // Ô màu vẫn giữ màu của đường (CSS làm mờ): màu người chọn, không thì màu của danh mục.
        const swatch = () => row.querySelector<HTMLElement>('.legend-swatch')!.style.background;
        expect(swatch()).toBe('#ff0000');
        cleanup();
        show(
            { indicators: [reading('rsi:a', 0, '', { hidden: true, values: [] })] },
            { indicators: [{ ...RSI, hidden: true }] },
        );
        expect(
            document.querySelector<HTMLElement>('.legend-swatch')!.style.background.toUpperCase(),
        ).toBe('#22C7E5');
    });

    it('hiding a sub-pane row keeps focus on its eye button', async () => {
        const [list, setList] = createSignal<readonly IndicatorInstance[]>([SMA_50, RSI]);
        const readout = (): CellReadout => ({
            bar: bar(),
            real: null,
            prevClose: 46.5,
            indicators: list().map((inst) =>
                inst.hidden
                    ? reading(inst.id, 0, '', { hidden: true, values: [] })
                    : reading(inst.id, 55.5, '#22C7E5', {
                          paneId: inst.defId === 'rsi' ? 'pane:rsi:a' : 'main',
                      }),
            ),
            compare: [],
        });
        render(() => (
            <div class="chart-overlay">
                <Legend
                    readout={readout()}
                    symbol="FPT"
                    timeframe="1D"
                    unit="VND"
                    locale="vi"
                    phone={false}
                    indicators={list()}
                    onToggle={(id) =>
                        setList((all) =>
                            all.map((each) =>
                                each.id !== id
                                    ? each
                                    : each.hidden
                                      ? { ...each, hidden: undefined }
                                      : { ...each, hidden: true },
                            ),
                        )
                    }
                    onRemove={(id) => setList((all) => all.filter((each) => each.id !== id))}
                    onMove={() => {}}
                    onPlace={() => {}}
                    paneRects={SUB_PANES.paneRects}
                    containerWidth={764}
                />
            </div>
        ));
        const hide = screen.getByRole('button', { name: 'Ẩn RSI 14' });
        hide.focus();
        fireEvent.click(hide);
        // Dòng chuyển từ khối khung con về khối khung giá: nút mới, tiêu điểm theo sang.
        await Promise.resolve();
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Hiện RSI 14' }));
        fireEvent.click(document.activeElement!);
        await Promise.resolve();
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ẩn RSI 14' }));
        // Gỡ: dòng mất, tiêu điểm về nút thu gọn của chú giải thay vì rơi xuống `body`.
        screen.getByRole('button', { name: 'Gỡ bỏ RSI 14' }).focus();
        fireEvent.click(document.activeElement!);
        await Promise.resolve();
        expect(document.querySelectorAll('.legend-row')).toHaveLength(1);
        expect(document.activeElement).toBe(
            screen.getByRole('button', { name: 'Thu gọn chú giải' }),
        );
    });

    it('a hidden multi-line row keeps the swatch of its first line', () => {
        // MACD: đường đầu là Histogram (#64748B), khác màu của danh mục (#60A5FA).
        show(
            { indicators: [reading('macd:a', 0, '', { hidden: true, values: [] })] },
            { indicators: [{ ...MACD, hidden: true }] },
        );
        expect(
            document.querySelector<HTMLElement>('.legend-swatch')!.style.background.toUpperCase(),
        ).toBe('#64748B');
    });

    it('a hidden row runs its sample once, not on every crosshair move', () => {
        // Hai MACD ẩn khác tham số: bộ đệm theo loại của `resolve.ts` không giúp được.
        const other: IndicatorInstance = { ...MACD, id: 'macd:b', params: { fast: 5 } };
        const hidden = [
            { ...MACD, hidden: true as const },
            { ...other, hidden: true as const },
        ];
        const [time, setTime] = createSignal(0);
        render(() => (
            <Legend
                readout={{
                    bar: { ...bar(), time: bar().time + time() },
                    real: null,
                    prevClose: 46.5,
                    indicators: hidden.map((inst) =>
                        reading(inst.id, 0, '', { hidden: true, values: [] }),
                    ),
                    compare: [],
                }}
                symbol="FPT"
                timeframe="1D"
                unit="VND"
                locale="vi"
                phone={false}
                indicators={hidden}
                onToggle={() => {}}
                onRemove={() => {}}
                onMove={() => {}}
                onPlace={() => {}}
                paneRects={{ main: PANE }}
                containerWidth={764}
            />
        ));
        const runs = vi.mocked(resolveSample).mock.calls.length;
        expect(runs).toBeGreaterThan(0);
        for (let n = 1; n <= 5; n++) setTime(n);
        expect(vi.mocked(resolveSample).mock.calls.length).toBe(runs);
    });

    it('moving a pane or a row keeps focus on the row options button', async () => {
        const [list, setList] = createSignal<readonly IndicatorInstance[]>([RSI, MACD]);
        const readout = (): CellReadout => ({
            bar: bar(),
            real: null,
            prevClose: 46.5,
            indicators: list().map((inst) =>
                reading(inst.id, 1, '#22C7E5', {
                    paneId: inst.pane === 'main' ? 'main' : `pane:${inst.id}`,
                }),
            ),
            compare: [],
        });
        render(() => (
            <div class="chart-overlay">
                <Legend
                    readout={readout()}
                    symbol="FPT"
                    timeframe="1D"
                    unit="VND"
                    locale="vi"
                    phone={false}
                    indicators={list()}
                    onToggle={() => {}}
                    onRemove={() => {}}
                    onMove={(id) => {
                        // Trình duyệt bỏ tiêu điểm của nút bị dời chỗ trong cây; happy-dom thì không.
                        (document.activeElement as HTMLElement | null)?.blur();
                        setList((all) => (all[0]!.id === id ? [all[1]!, all[0]!] : all));
                    }}
                    onPlace={(id, pane) =>
                        setList((all) =>
                            all.map((each) => (each.id === id ? { ...each, pane } : each)),
                        )
                    }
                    paneRects={SUB_PANES.paneRects}
                    containerWidth={764}
                />
            </div>
        ));
        const options = () => screen.getByRole('button', { name: 'Tùy chọn RSI 14' });
        const pick = async (name: string) => {
            options().focus();
            fireEvent.click(options());
            fireEvent.click(screen.getByRole('menuitem', { name }));
            await Promise.resolve();
        };
        await pick('Đưa khung này xuống');
        expect(list().map((each) => each.id)).toEqual(['macd:a', 'rsi:a']);
        expect(document.activeElement).toBe(options());
        // Dòng dựng lại ở khối khung giá: nút "⋯" mới, tiêu điểm theo sang.
        await pick('Đưa vào khung giá');
        expect(options().closest('.pane-legend')).toBeNull();
        expect(document.activeElement).toBe(options());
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
        for (const name of ['Ẩn RSI 14', 'Cài đặt RSI 14', 'Gỡ bỏ RSI 14', 'Tùy chọn RSI 14'])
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
        fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn Khối lượng' }));
        const texts = menuItems().map((item) => item.text);
        expect(texts).not.toContain('Đưa vào khung giá');
    });

    it('move up and down are disabled at the ends', () => {
        const onMove = vi.fn();
        show(subReadout, { ...SUB_PANES, onMove });
        fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn RSI 14' }));
        expect(menuItems().slice(0, 2)).toEqual([
            { text: 'Đưa khung này lên', disabled: true },
            { text: 'Đưa khung này xuống', disabled: false },
        ]);
        fireEvent.click(screen.getByRole('menuitem', { name: 'Đưa khung này xuống' }));
        expect(onMove).toHaveBeenCalledWith('rsi:a', 1);
        fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn MACD 12 26 9' }));
        expect(menuItems().slice(0, 2)).toEqual([
            { text: 'Đưa khung này lên', disabled: false },
            { text: 'Đưa khung này xuống', disabled: true },
        ]);
    });

    it('move to the price pane', () => {
        const onPlace = vi.fn();
        show(subReadout, { ...SUB_PANES, onPlace });
        fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn RSI 14' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Đưa vào khung giá' }));
        expect(onPlace).toHaveBeenCalledWith('rsi:a', 'main');
        cleanup();
        // SMA vốn ở khung giá: menu đưa nó ra khung riêng, không có mục đưa khung lên xuống.
        show({ indicators: [reading('sma:a', 46.9)] }, { indicators: [SMA_50], onPlace });
        fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn SMA 50' }));
        expect(menuItems().map((item) => item.text)).toEqual(['Đưa ra khung riêng', 'Gỡ bỏ']);
        fireEvent.click(screen.getByRole('menuitem', { name: 'Đưa ra khung riêng' }));
        expect(onPlace).toHaveBeenLastCalledWith('sma:a', 'own');
    });

    it('no move items for vpvr', () => {
        const onRemove = vi.fn();
        show({ indicators: [reading('vpvr:a', 0)] }, { indicators: [VPVR], onRemove });
        fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn VPVR 24' }));
        expect(menuItems().map((item) => item.text)).toEqual(['Gỡ bỏ']);
        fireEvent.click(screen.getByRole('menuitem', { name: 'Gỡ bỏ' }));
        expect(onRemove).toHaveBeenCalledWith('vpvr:a');
    });

    it('no pane items for vol ma inside the volume pane', () => {
        const volMa: IndicatorInstance = { id: 'volumeMa:a', defId: 'volumeMa' };
        show(
            {
                indicators: [
                    reading('volume:a', 1_000_000),
                    reading('volumeMa:a', 900_000, '#fff', { paneId: 'volume' }),
                    reading('rsi:a', 55, '#22C7E5', { paneId: 'pane:rsi:a' }),
                ],
            },
            {
                indicators: [VOLUME, volMa, RSI],
                paneRects: {
                    main: PANE,
                    volume: { x: 0, y: 300, width: 700, height: 80 },
                    'pane:rsi:a': { x: 0, y: 384, width: 700, height: 80 },
                },
            },
        );
        fireEvent.click(screen.getByRole('button', { name: /^Tùy chọn Vol MA/ }));
        // Không có khung riêng để đổi chỗ, cũng không đổi khung được: chỉ còn gỡ.
        expect(menuItems().map((item) => item.text)).toEqual(['Gỡ bỏ']);
        // Khung Khối lượng thì đổi chỗ được với RSI.
        fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn Khối lượng' }));
        expect(menuItems().slice(0, 2)).toEqual([
            { text: 'Đưa khung này lên', disabled: true },
            { text: 'Đưa khung này xuống', disabled: false },
        ]);
    });

    it('collapsed shows the count', () => {
        show(
            {
                indicators: [reading('sma:a', 46.9), ...subReadout.indicators],
            },
            { ...SUB_PANES, indicators: [SMA_50, RSI, MACD] },
        );
        expect(document.querySelectorAll('.legend-row')).toHaveLength(3);
        const toggle = screen.getByRole('button', { name: 'Thu gọn chú giải' });
        toggle.focus();
        fireEvent.click(toggle);
        // Cả khối khung con cũng gộp vào một dòng.
        expect(document.querySelectorAll('.legend-row')).toHaveLength(0);
        expect(document.querySelectorAll('.pane-legend')).toHaveLength(0);
        // Vẫn là nút ấy, vẫn giữ tiêu điểm.
        expect(screen.getByRole('button', { name: '3 chỉ báo' })).toBe(toggle);
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(toggle);
        fireEvent.click(toggle);
        expect(document.querySelectorAll('.legend-row')).toHaveLength(3);
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(document.activeElement).toBe(toggle);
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

    const hpg = {
        symbol: 'HPG',
        color: '#FF9800',
        close: 20.5,
        percent: 1.25,
        hidden: false,
        error: false,
    };
    // Dòng so sánh nạp chậm: chờ chunk.
    const compareRows = async (count: number) => {
        // Dòng so sánh nạp chậm: lần đầu nạp module thật, máy bận có thể quá 1 giây mặc định.
        await vi.waitFor(
            () => expect(document.querySelectorAll('.compare-row')).toHaveLength(count),
            { timeout: 3000 },
        );
        return [...document.querySelectorAll<HTMLElement>('.compare-row')];
    };

    it('a comparison row has its eye and ×, and × removes it', async () => {
        const onCompareToggle = vi.fn();
        const onCompareRemove = vi.fn();
        show(
            { compare: [hpg, { ...hpg, symbol: 'NOPE', close: null, percent: null, error: true }] },
            { onCompareToggle, onCompareRemove },
        );
        const rows = await compareRows(2);
        expect(rows.map((row) => row.dataset.symbol)).toEqual(['HPG', 'NOPE']);
        expect(rows[0]!.textContent).toContain('20.5');
        expect(rows[0]!.textContent).toContain('+1.25%');
        expect(rows[0]!.querySelector<HTMLElement>('.legend-swatch')!.style.background).toBe(
            '#FF9800',
        );
        expect(rows[1]!.textContent).toContain('Không tải được NOPE');
        fireEvent.click(screen.getByRole('button', { name: 'Ẩn HPG' }));
        expect(onCompareToggle).toHaveBeenCalledWith('HPG');
        fireEvent.click(screen.getByRole('button', { name: 'Bỏ so sánh HPG' }));
        expect(onCompareRemove).toHaveBeenCalledWith('HPG');
        cleanup();
        // Dòng ẩn vẫn còn, không có số, nút mắt nói "Hiện".
        show({ compare: [{ ...hpg, hidden: true }] }, { onCompareToggle, onCompareRemove });
        const [hidden] = await compareRows(1);
        expect(hidden!.classList.contains('is-hidden')).toBe(true);
        expect(hidden!.textContent).not.toContain('20.5');
        expect(screen.getByRole('button', { name: 'Hiện HPG' })).toBeTruthy();
    });

    it('no comparison, no compare rows chunk', () => {
        show({});
        expect(document.querySelector('.compare-rows')).toBeNull();
    });

    it('toggling a comparison keeps focus on its eye; removing one goes where indicator rows go', async () => {
        const [rows, setRows] = createSignal([
            hpg,
            { ...hpg, symbol: 'VCB' },
            { ...hpg, symbol: 'SSI' },
        ]);
        render(() => (
            <div class="chart-cell">
                <div class="chart-host" tabIndex={-1} />
                <div class="chart-overlay">
                    <Legend
                        readout={{
                            bar: bar(),
                            real: null,
                            prevClose: 46.5,
                            indicators: [reading('sma:a', 1)],
                            compare: rows(),
                        }}
                        symbol="FPT"
                        timeframe="1D"
                        unit="VND"
                        locale="vi"
                        phone={false}
                        indicators={[SMA_50]}
                        onToggle={() => {}}
                        onRemove={() => {}}
                        onMove={() => {}}
                        onPlace={() => {}}
                        onCompareToggle={(symbol) =>
                            setRows((all) =>
                                all.map((each) =>
                                    each.symbol === symbol
                                        ? { ...each, hidden: !each.hidden }
                                        : { ...each },
                                ),
                            )
                        }
                        onCompareRemove={(symbol) =>
                            setRows((all) => all.filter((each) => each.symbol !== symbol))
                        }
                        paneRects={{ main: PANE }}
                        containerWidth={764}
                    />
                </div>
            </div>
        ));
        await compareRows(3);
        screen.getByRole('button', { name: 'Ẩn VCB' }).focus();
        fireEvent.click(document.activeElement!);
        await Promise.resolve();
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Hiện VCB' }));
        // Gỡ dòng giữa: tiêu điểm không lặng lẽ sang nút × của mã sau, mà về nút thu gọn.
        screen.getByRole('button', { name: 'Bỏ so sánh VCB' }).focus();
        fireEvent.click(document.activeElement!);
        await compareRows(2);
        await Promise.resolve();
        expect(document.activeElement).toBe(
            screen.getByRole('button', { name: 'Thu gọn chú giải' }),
        );
    });

    it('a user indicator that is not there yet still has a working row', () => {
        const inst: IndicatorInstance = { id: 'lib:42:a', defId: 'lib:42' };
        const swatch = () =>
            document.querySelector<HTMLElement>('.legend-swatch')!.style.background;
        const row = (patch: Partial<IndicatorReading>) => {
            cleanup();
            show(
                { indicators: [reading(inst.id, 1, '', { values: [], ...patch })] },
                { indicators: [inst] },
            );
            return document.querySelector('.legend-row')!.textContent!;
        };
        // Chưa tải: có tên tạm và ô màu, gỡ được.
        expect(row({ pending: true })).toContain(terminalT('vi')('indicator.user.loading'));
        expect(swatch()).toBe(defaultColour());
        expect(document.querySelector('.legend-button.danger')).not.toBeNull();

        setUserHost(fakeUserHost({ 'lib:42': ready() }).host);
        try {
            expect(row({ hidden: true })).toContain('My line');
            // Màu gần như chìm vào nền tối: ô màu sáng lên như đường trên biểu đồ.
            expect(swatch()).toBe(inkOn('#112233', themeStyles('dark').background));
        } finally {
            setUserHost(null);
        }
    });

    it('a swatch shows the colour as the chart draws it, and follows the theme', () => {
        show({ indicators: [reading('sma:a', 46, '#FFFFFF')] }, { indicators: [SMA_50] });
        const swatch = () =>
            document.querySelector<HTMLElement>('.legend-swatch')!.style.background;
        expect(swatch()).toBe('#FFFFFF');
        try {
            document.documentElement.dataset['theme'] = 'light';
            document.dispatchEvent(new CustomEvent('merix:theme'));
            expect(swatch()).toBe(inkOn('#FFFFFF', themeStyles('light').background));
            expect(palette()).not.toContain('#F9FAFB');
        } finally {
            delete document.documentElement.dataset['theme'];
            document.dispatchEvent(new CustomEvent('merix:theme'));
        }
        expect(swatch()).toBe('#FFFFFF');
        expect(palette()).toContain('#F9FAFB');
    });

    it('a known indicator says it is loading; an unknown one says it once', () => {
        const row = (info: Parameters<typeof ready>[0] | null) => {
            cleanup();
            setUserHost(
                fakeUserHost(
                    info ? { 'custom:a': { state: 'loading', rev: 2, name: 'My line' } } : {},
                ).host,
            );
            show(
                { indicators: [reading('u', 1, '', { values: [], pending: true })] },
                { indicators: [{ id: 'u', defId: 'custom:a' }] },
            );
            return document.querySelector('.legend-row')!.textContent!;
        };
        try {
            expect(row({})).toBe('My lineĐang tải chỉ báo');
            expect(document.querySelector('bdi')!.textContent).toBe('My line');
            expect(row(null)).toBe('Đang tải chỉ báo');
        } finally {
            setUserHost(null);
        }
    });

    it('focus follows an indicator that is back in its own pane after retry or upgrade', async () => {
        setUserHost(
            fakeUserHost({
                'lib:42': ready({ name: 'Cũ', newer: { versionId: 43, version: '1.1.0' } }),
                'lib:43': ready({ name: 'Mới' }),
            }).host,
        );
        try {
            // Chỉ báo của người dùng đứng trước SMA: lúc nó rời khung giá, dòng SMA lên thay chỗ.
            const [list, setList] = createSignal<readonly IndicatorInstance[]>([
                { id: 'u', defId: 'lib:42' },
                SMA_50,
            ]);
            const [state, setState] = createSignal<'failed' | 'loading' | 'ready'>('failed');
            const readout = (): CellReadout => ({
                bar: bar(),
                real: null,
                prevClose: 46.5,
                indicators: list().map((inst) => {
                    if (inst.defId === 'sma') return reading(inst.id, 1);
                    if (state() === 'ready') return reading(inst.id, 1, '', { paneId: 'pane:u' });
                    return reading(inst.id, 1, '', {
                        values: [],
                        ...(state() === 'failed'
                            ? { error: true, failure: 'timeout' as const }
                            : { pending: true }),
                    });
                }),
                compare: [],
            });
            render(() => (
                <div class="chart-overlay">
                    <Legend
                        readout={readout()}
                        symbol="FPT"
                        timeframe="1D"
                        unit="VND"
                        locale="vi"
                        phone={false}
                        indicators={list()}
                        onToggle={() => {}}
                        onRemove={() => {}}
                        onMove={() => {}}
                        onPlace={() => {}}
                        onRetry={() => setState('loading')}
                        onUpgrade={() => {
                            // Như store: phiên bản mới có id mới, ở đúng chỗ cũ.
                            setState('loading');
                            setList((all) => [{ id: 'u2', defId: 'lib:43' }, all[1]!]);
                        }}
                        paneRects={{
                            main: PANE,
                            'pane:u': { x: 0, y: 300, width: 700, height: 100 },
                        }}
                        containerWidth={764}
                    />
                </div>
            ));
            const options = (name: string) => screen.getByRole('button', { name });
            const retry = screen.getByRole('button', { name: 'Thử lại Cũ' });
            retry.focus();
            fireEvent.click(retry);
            await Promise.resolve();
            expect(document.activeElement).toBe(options('Tùy chọn Cũ'));
            setState('ready');
            await Promise.resolve();
            expect(options('Tùy chọn Cũ').closest('.pane-legend')).not.toBeNull();
            expect(document.activeElement).toBe(options('Tùy chọn Cũ'));

            fireEvent.click(options('Tùy chọn Cũ'));
            fireEvent.click(screen.getByRole('menuitem', { name: 'Cập nhật lên 1.1.0' }));
            await Promise.resolve();
            expect(document.activeElement).toBe(options('Tùy chọn Mới'));
            setState('ready');
            await Promise.resolve();
            expect(options('Tùy chọn Mới').closest('.pane-legend')).not.toBeNull();
            expect(document.activeElement).toBe(options('Tùy chọn Mới'));
        } finally {
            setUserHost(null);
        }
    });

    it('each failure has its own words and only recoverable ones offer retry', () => {
        const inst: IndicatorInstance = { id: 'lib:42:a', defId: 'lib:42' };
        setUserHost(fakeUserHost({ 'lib:42': ready() }).host);
        try {
            const reasons = [
                'missing',
                'removed',
                'compile',
                'timeout',
                'budget',
                'offline',
                'unsupported',
                'crashed',
            ] as const;
            const onRetry = vi.fn();
            const offered = reasons.filter((failure) => {
                cleanup();
                show(
                    { indicators: [reading(inst.id, 1, '', { values: [], error: true, failure })] },
                    { indicators: [inst], onRetry },
                );
                expect(document.querySelector('.legend-error')!.textContent).toBe(
                    failure === 'missing'
                        ? 'không tìm thấy trong thư viện'
                        : terminalT('vi')(`legend.user.${failure}`),
                );
                const retry = screen.queryByRole('button', { name: 'Thử lại My line' });
                if (retry) fireEvent.click(retry);
                return retry !== null;
            });
            expect(offered).toEqual(['timeout', 'offline', 'crashed']);
            expect(onRetry.mock.calls).toEqual([[inst.id], [inst.id], [inst.id]]);
        } finally {
            setUserHost(null);
        }
    });

    /** Dòng của một chỉ báo thư viện hỏng vì `failure`. */
    const failing = (failure: FailureReason, options: Options = {}) => {
        const inst: IndicatorInstance = { id: 'lib:42:a', defId: 'lib:42' };
        cleanup();
        show(
            { indicators: [reading(inst.id, 1, '', { values: [], error: true, failure })] },
            { indicators: [inst], ...options },
        );
        return document.querySelector<HTMLElement>('.legend-error')!;
    };

    it('each server reason has its own words', () => {
        const words = {
            busy: 'máy chủ đang bận',
            limited: 'chạy quá nhiều lần, chờ một phút',
            paramsLimit: 'đã thử quá nhiều bộ tham số hôm nay',
            signIn: 'cần đăng nhập để xem chỉ báo ẩn công thức',
            accountChanged: 'tài khoản đã đổi ở thẻ khác, tải lại trang',
            chartType: 'chỉ chạy trên nến thường',
            replay: 'không dùng được khi phát lại',
            barsChanged: 'dữ liệu giá vừa đổi, tải lại biểu đồ',
            argument: 'gọi chỉ báo ẩn sai cách, mở công thức để xem',
        } as const;
        setUserHost(fakeUserHost({ 'lib:42': ready() }).host);
        try {
            const onRetry = vi.fn();
            const offered = (Object.keys(words) as (keyof typeof words)[]).filter((failure) => {
                expect(failing(failure, { onRetry }).textContent).toBe(words[failure]);
                return screen.queryByRole('button', { name: 'Thử lại My line' }) !== null;
            });
            expect(offered).toEqual(['busy', 'limited', 'barsChanged']);
        } finally {
            setUserHost(null);
        }
    });

    it('sign-in links back to this chart', () => {
        history.replaceState(null, '', '/en/asset/FPT?tf=1W');
        try {
            const link = failing('signIn', { locale: 'en' });
            expect(link.matches('a')).toBe(true);
            expect(link.getAttribute('href')).toBe(
                '/en/account/sign-in?next=' + encodeURIComponent('/en/asset/FPT?tf=1W'),
            );
            expect(failing('busy').matches('a')).toBe(false);
        } finally {
            history.replaceState(null, '', '/');
        }
    });

    it('the lock has a text label', () => {
        const inst: IndicatorInstance = { id: 'lib:42:a', defId: 'lib:42' };
        const fake = fakeUserHost({ 'lib:42': ready({ server: true }) });
        setUserHost(fake.host);
        try {
            const lock = () => {
                cleanup();
                show({ indicators: [reading(inst.id, 1)] }, { indicators: [inst] });
                return screen.queryByRole('img', { name: 'Ẩn công thức' });
            };
            // Máy chủ tính vì có gọi bản ẩn, nhưng chính nó vẫn mở mã.
            expect(lock()).toBeNull();
            fake.change('lib:42', ready({ server: true, hidden: true }));
            expect(lock()!.getAttribute('title')).toBe('Ẩn công thức');
        } finally {
            setUserHost(null);
        }
    });

    it('a new version is offered, not applied', () => {
        const inst: IndicatorInstance = { id: 'lib:42:a', defId: 'lib:42' };
        const newer = { versionId: 43, version: '1.1.0' };
        const fake = fakeUserHost({ 'lib:42': ready({ newer }) });
        setUserHost(fake.host);
        try {
            const onUpgrade = vi.fn();
            const open = () => {
                cleanup();
                show({ indicators: [reading(inst.id, 1)] }, { indicators: [inst], onUpgrade });
                fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn My line' }));
                return menuItems().map((item) => item.text);
            };
            expect(open()).toContain('Cập nhật lên 1.1.0');
            expect(screen.getByRole('img', { name: 'Có bản mới' })).toBeTruthy();
            expect(onUpgrade).not.toHaveBeenCalled();
            fireEvent.click(screen.getByRole('menuitem', { name: 'Cập nhật lên 1.1.0' }));
            expect(onUpgrade).toHaveBeenCalledExactlyOnceWith(inst.id);

            fake.change('lib:42', ready({ rev: 2 }));
            expect(open().join()).not.toContain('Cập nhật');
            expect(screen.queryByRole('img', { name: 'Có bản mới' })).toBeNull();
        } finally {
            setUserHost(null);
        }
    });

    it('only a draft offers its formula for editing', () => {
        const onEdit = vi.fn();
        const open = (inst: IndicatorInstance) => {
            cleanup();
            show({ indicators: [reading(inst.id, 1)] }, { indicators: [inst], onEdit });
            fireEvent.click(screen.getByRole('button', { name: /^Tùy chọn/ }));
            return menuItems().map((item) => item.text);
        };
        expect(open({ id: 'lib:42:a', defId: 'lib:42' })).not.toContain('Sửa công thức');
        expect(open(SMA_50)).not.toContain('Sửa công thức');
        expect(open({ id: 'custom:a:b', defId: 'custom:a' })).toContain('Sửa công thức');
        fireEvent.click(screen.getByRole('menuitem', { name: 'Sửa công thức' }));
        expect(onEdit).toHaveBeenCalledExactlyOnceWith('custom:a:b');
    });
});
