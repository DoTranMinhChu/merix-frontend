// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import type { Locale } from '@core/i18n';
import type { CellReadout } from '../chartCell';
import type { MerixBar } from '../data/merixBars';
import { terminalT } from '../i18n';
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

function show(readout: Partial<CellReadout>, locale: Locale = 'vi', onRemoveQuick = vi.fn()) {
    render(() => (
        <Legend
            readout={{ bar: bar(), prevClose: 46.5, quick: [], ...readout }}
            symbol="FPT"
            timeframe="1D"
            unit="VND"
            locale={locale}
            onRemoveQuick={onRemoveQuick}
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

    it('lists quick indicators and removes one', () => {
        const onRemoveQuick = vi.fn();
        const text = show(
            {
                quick: [
                    { id: 'ma20', values: [{ color: '#60A5FA', value: 46.912 }] },
                    { id: 'volume', values: [{ color: '#16c784', value: 2_000_000 }] },
                ],
            },
            'vi',
            onRemoveQuick,
        );
        expect(text).toContain('MA20');
        expect(text).toContain('46,91');
        expect(text).toContain('Khối lượng');
        fireEvent.click(screen.getByRole('button', { name: 'Gỡ bỏ MA20' }));
        expect(onRemoveQuick).toHaveBeenCalledWith('ma20');
    });

    it('keeps the focused remove button across a refresh', () => {
        const quick = (value: number): CellReadout['quick'] => [
            { id: 'ma20', values: [{ color: '#60A5FA', value }] },
        ];
        const [readout, setReadout] = createSignal<CellReadout>({
            bar: bar(),
            prevClose: 46.5,
            quick: quick(46.9),
        });
        render(() => (
            <Legend
                readout={readout()}
                symbol="FPT"
                timeframe="1D"
                unit="VND"
                locale="vi"
                onRemoveQuick={() => {}}
            />
        ));
        const button = screen.getByRole('button', { name: 'Gỡ bỏ MA20' });
        button.focus();
        // Con trỏ di: mỗi khung hình một bản đọc mới, đối tượng mới.
        setReadout({ bar: bar(), prevClose: 46.5, quick: quick(47.3) });
        expect(document.activeElement).toBe(button);
        expect(document.querySelector('.chart-legend')!.textContent).toContain('47,30');
    });
});
