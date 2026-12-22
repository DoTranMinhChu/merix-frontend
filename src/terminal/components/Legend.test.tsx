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
import { Legend } from './Legend';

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

const reading = (id: string, value: number, color = '#60A5FA'): IndicatorReading => ({
    id,
    paneId: id.startsWith('volume:') ? 'volume' : 'main',
    values: [{ color, value }],
    hidden: false,
    error: false,
});

function show(
    readout: Partial<CellReadout>,
    locale: Locale = 'vi',
    onRemove = vi.fn(),
    paneRect = PANE,
    indicators: readonly IndicatorInstance[] = [],
) {
    render(() => (
        <Legend
            readout={{ bar: bar(), prevClose: 46.5, indicators: [], ...readout }}
            indicators={indicators}
            symbol="FPT"
            timeframe="1D"
            unit="VND"
            locale={locale}
            onRemove={onRemove}
            paneRect={paneRect}
            containerWidth={764}
        />
    ));
    return document.querySelector('.chart-legend')!.textContent!;
}

const labels = () => [...document.querySelectorAll('.field-label')].map((el) => el.textContent);

describe('Legend', () => {
    it('writes prices in the reader locale', () => {
        const vi = show({});
        expect(vi).toContain('FPT');
        expect(vi).toContain('18/12');
        expect(vi).toContain('47,05');
        expect(vi).toMatch(/1,2\sTr/);
        cleanup();
        const en = show({}, 'en');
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
            'vi',
            onRemove,
            PANE,
            [SMA_50, VOLUME],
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
        show({}, 'vi', vi.fn(), { x: 0, y: 0, width: 712, height: 180 });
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
        const text = show({}, 'vi', vi.fn(), { x: 0, y: 0, width: 300, height: 400 });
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
        show({ indicators: [reading('volume:a', 1_234_567, '#16c784')] }, 'vi', vi.fn(), PANE, [
            VOLUME,
        ]);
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
                indicators={[{ id: 'sma:b', defId: 'sma' }]}
                onRemove={() => {}}
                paneRect={PANE}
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
});
