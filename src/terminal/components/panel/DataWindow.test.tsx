// @vitest-environment happy-dom
// Dựa trên broker_intelligence `frontend/test/data-window.test.tsx` (`750b1eb`); đã sửa: viết lại
// cho Solid và chú giải MERIX; bỏ ca giờ trong phiên, số phiên đã tải, dòng dữ liệu mô phỏng và
// định dạng riêng của chỉ báo.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@solidjs/testing-library';
import { fakeUserHost, ready } from '../../indicators/fakeUserHost';
import type { IndicatorInstance } from '../../indicators/instance';
import { setUserHost } from '../../indicators/user';
import type { CellReadout } from '../../chartCell';
import { DataWindow, type DataWindowProps } from './DataWindow';

const RAW = { open: 88.1, high: 89.4, low: 87.6, close: 89 };
const BAR = {
    time: Date.UTC(2026, 0, 4, 17),
    open: 88.1,
    high: 89.4,
    low: 87.6,
    close: 89,
    volume: 1_240_000,
    isClosed: true,
    ohlcFilled: false,
    raw: RAW,
};
const INDICATORS = [
    { id: 'a', defId: 'sma' },
    { id: 'b', defId: 'macd' },
] as unknown as IndicatorInstance[];
const reading = (id: string, ...values: (number | null)[]) => ({
    id,
    paneId: 'main',
    values: values.map((value, i) => ({
        title: ['MACD', 'Signal', 'Histogram'][i]!,
        color: '#fff',
        value,
    })),
    hidden: false,
    error: false,
    pending: false,
    failure: null,
});
const READOUT: CellReadout = {
    bar: BAR,
    real: BAR,
    prevClose: 88.4,
    indicators: [reading('a', 87.42), reading('b', 0.31, 0.18, 0.13)],
    compare: [],
};

const show = (patch: Partial<DataWindowProps> = {}) =>
    render(() => (
        <DataWindow
            readout={READOUT}
            symbol="FPT"
            timeframe="1D"
            unit="VND"
            locale="en"
            chartType="regular"
            indicators={INDICATORS}
            {...patch}
        />
    ));
const rows = () => [...document.querySelectorAll('.data-row')];
const find = (label: string) =>
    rows().find((each) => each.querySelector('.data-label')?.textContent === label);
const value = (label: string) => find(label)?.querySelector('.data-value')?.textContent ?? '';
const text = () => document.querySelector('.data-window')!.textContent!;

afterEach(cleanup);

describe('the data window', () => {
    it('names the instrument and the timeframe', () => {
        show();
        const head = [...document.querySelector('.data-window-head')!.children];
        expect(head.slice(0, 2).map((each) => each.textContent)).toEqual(['FPT', 'D']);
    });

    it('shows all four prices', () => {
        show();
        expect(['O', 'H', 'L', 'C'].map(value)).toEqual(['88.10', '89.40', '87.60', '89.00']);
    });

    it('shows the volume', () => {
        show();
        expect(value('Volume')).toBe('1.2M');
    });

    it('shows the change in points and percent, and its direction', () => {
        show();
        expect(value('Change')).toBe('+0.60 (+0.68%)');
        expect(find('Change')!.querySelector('.data-value')!.className).toContain('up');
    });

    it('reads the change against the previous close, not the open', () => {
        show({ readout: { ...READOUT, prevClose: 90 } });
        expect(value('Change')).toBe('\u22121.00 (\u22121.11%)');
        expect(find('Change')!.querySelector('.data-value')!.className).toContain('down');
    });

    it("starts with the bar's date in Vietnam time", () => {
        show();
        expect(rows()[0]!.querySelector('.data-label')!.textContent).toBe('Time');
        expect(value('Time')).toBe('01/05/2026');
    });

    it('writes numbers and dates the reader way', () => {
        show({ locale: 'vi' });
        expect(value('Thời gian')).toBe('05/01/2026');
        expect(value('Đ')).toBe('89.00');
        expect(value('Khối lượng')).toBe('1.2tr');
    });

    it('shows what every indicator read at that bar', () => {
        show();
        expect(value('SMA 20')).toBe('87.42');
    });

    it('shows every plot of an indicator that draws more than one, by name', () => {
        show();
        const macd = rows().filter((each) => each.textContent!.startsWith('MACD'));
        expect(macd).toHaveLength(3);
        expect(
            new Set(macd.map((each) => each.querySelector('.data-label')!.textContent)).size,
        ).toBe(3);
    });

    it('names the lines of a user indicator from what it drew, not from its sample', () => {
        setUserHost(fakeUserHost({ 'lib:42': ready({ name: 'X' }) }).host);
        try {
            show({
                indicators: [{ id: 'u', defId: 'lib:42' }] as unknown as IndicatorInstance[],
                readout: { ...READOUT, indicators: [reading('u', 1, 2)] },
            });
            expect(value('X MACD')).toBe('1.00');
            expect(value('X Signal')).toBe('2.00');
        } finally {
            setUserHost(null);
        }
    });

    it('a user indicator with nothing to read keeps a row that says why', () => {
        setUserHost(fakeUserHost({ 'lib:42': ready({ name: 'X' }) }).host);
        try {
            const state = (patch: object) => {
                cleanup();
                show({
                    locale: 'vi',
                    indicators: [{ id: 'u', defId: 'lib:42' }] as unknown as IndicatorInstance[],
                    readout: { ...READOUT, indicators: [{ ...reading('u'), ...patch }] },
                });
                return value('X');
            };
            expect(state({ error: true, failure: 'timeout' })).toBe('chạy quá lâu, đã dừng');
            expect(state({ pending: true })).toBe('–');
            // Tên viết từ phải sang trái không đảo chữ quanh nó.
            expect(find('X')!.querySelector('bdi')!.textContent).toBe('X');
        } finally {
            setUserHost(null);
        }
    });

    it('does not repeat the volume as an indicator row', () => {
        show({
            indicators: [{ id: 'v', defId: 'volume' }] as unknown as IndicatorInstance[],
            readout: { ...READOUT, indicators: [reading('v', 5)] },
        });
        expect(rows().filter((each) => each.textContent!.startsWith('Volume'))).toHaveLength(1);
    });

    it('shows the em dash the legend uses for an indicator still warming up', () => {
        show({ readout: { ...READOUT, indicators: [reading('a', null)] } });
        expect(value('SMA 20')).toBe('–');
    });

    it('says the pointer is away rather than showing the last bar as if hovered', () => {
        show({ readout: { ...READOUT, bar: null } });
        expect(text()).toContain('Point at a bar to read it.');
        expect(rows()).toHaveLength(0);
    });

    it('says the same before a chart exists', () => {
        show({ readout: null });
        expect(text()).toContain('Point at a bar to read it.');
    });

    it('raw OHLC shows only when it differs', () => {
        show();
        expect(text()).not.toContain('Unadjusted');
        cleanup();
        show({
            readout: { ...READOUT, bar: { ...BAR, raw: { ...RAW, close: 91, low: null } } },
        });
        expect(value('Unadjusted C')).toBe('91.00');
        expect(value('Unadjusted O')).toBe('88.10');
        expect(find('Unadjusted L')).toBeUndefined();
    });

    it('ohlcFilled note', () => {
        show({ readout: { ...READOUT, bar: { ...BAR, ohlcFilled: true } } });
        expect(text()).toContain('Close only');
        expect(find('O')).toBeUndefined();
        expect(value('C')).toBe('89.00');
    });

    it('a suspect bar is explained', () => {
        const note = 'Open or close is outside the high–low range of the source';
        show();
        expect(text()).not.toContain(note);
        cleanup();
        show({ readout: { ...READOUT, bar: { ...BAR, ohlcSuspect: true } } });
        expect(text()).toContain(note);
        expect(value('O')).toBe('88.10');
    });

    it('real price row on renko', () => {
        show({ chartType: 'renko', readout: { ...READOUT, real: { ...BAR, close: 90.5 } } });
        expect(value('Real price')).toBe('90.50');
        cleanup();
        show({ readout: { ...READOUT, real: { ...BAR, close: 90.5 } } });
        expect(find('Real price')).toBeUndefined();
    });

    it('comparison rows', () => {
        const entry = { color: '#f00', hidden: false, error: false };
        show({
            readout: {
                ...READOUT,
                compare: [
                    { ...entry, symbol: 'VNINDEX', close: 1250.5, percent: -2.5 },
                    { ...entry, symbol: 'HPG', close: null, percent: null },
                    { ...entry, symbol: 'MWG', close: 1, percent: 1, hidden: true },
                ],
            },
        });
        expect(value('VNINDEX')).toBe('1,250.50 (\u22122.50%)');
        expect(value('HPG')).toBe('–');
        expect(find('MWG')).toBeUndefined();
    });
});
