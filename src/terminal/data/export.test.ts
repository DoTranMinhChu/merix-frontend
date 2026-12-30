// Dựa trên broker_intelligence `frontend/test/export-and-watchlists.test.ts` (phần xuất CSV,
// `750b1eb`); đã sửa: chỉ nến ngày (bỏ ca giờ trong phiên), tiêu đề chữ thường, cột chỉ báo truyền rời.
import { describe, expect, it, vi } from 'vitest';
import type { ChartCell } from '../chartCell';
import { terminalT } from '../i18n';
import { fakeUserHost, ready } from '../indicators/fakeUserHost';
import { setUserHost } from '../indicators/user';
import { DEFAULT_WORKSPACE } from '../workspace/storage';
import { barsToCsv, csvFileName, exportVisible } from './export';

const saved = vi.hoisted(() => [] as string[]);
vi.mock('../watchlist/io', () => ({
    downloadCsv: (_name: string, text: string) => void saved.push(text),
}));

const BARS = [
    // 22:13 UTC ngày 14 là 05:13 ngày 15 ở Việt Nam.
    { time: 1_700_000_000_000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 },
    { time: 1_700_086_400_000, open: 1.5, high: 2.5, low: 1, close: 2 },
];

describe('exporting what is on screen', () => {
    it('writes a header a spreadsheet understands', () => {
        expect(barsToCsv(BARS, []).split('\n')[0]).toBe('date,open,high,low,close,volume');
    });

    it('writes one line per bar', () => {
        expect(barsToCsv(BARS, []).split('\n')).toHaveLength(3);
    });

    it("writes a bar's date as YYYY-MM-DD in Vietnam time", () => {
        expect(barsToCsv(BARS, []).split('\n')[1]!.split(',')[0]).toBe('2023-11-15');
    });

    it('writes a missing volume as nothing, not as zero', () => {
        expect(barsToCsv(BARS, []).split('\n')[2]!.split(',')[5]).toBe('');
    });

    it('adds one column per plot and leaves null empty', () => {
        const csv = barsToCsv(BARS, [
            { name: 'SMA 20', values: [1.25, null] },
            { name: 'MACD 12 26 9 Signal', values: [0.5, 0.75] },
        ]).split('\n');
        expect(csv[0]).toBe('date,open,high,low,close,volume,SMA 20,MACD 12 26 9 Signal');
        expect(csv[1]!.endsWith(',10,1.25,0.5')).toBe(true);
        expect(csv[2]!.endsWith(',,,0.75')).toBe(true);
    });

    it('writes decimals with a point whatever the reader language', () => {
        expect(barsToCsv(BARS, []).split('\n')[1]).toContain(',1.5,');
    });

    it('quotes a column name with a comma', () => {
        const head = barsToCsv([], [{ name: 'Env 20 2,5 "up"', values: [] }]);
        expect(head).toBe('date,open,high,low,close,volume,"Env 20 2,5 ""up"""');
    });

    it('a column named by a stranger never runs as a spreadsheet formula', () => {
        const names = ['=1+1', '+a', '-a', '@a', 'a=1'];
        const head = barsToCsv(
            [],
            names.map((name) => ({ name, values: [] })),
        );
        expect(head).toBe("date,open,high,low,close,volume,'=1+1,'+a,'-a,'@a,a=1");
    });

    it('names the file SYMBOL_TF_YYYYMMDD', () => {
        expect(csvFileName('HPG', '1D', BARS[0]!.time)).toBe('HPG_1D_20231115.csv');
    });

    it('a column carries the name of the line it reads, not of the one the sample has there', () => {
        // Mẫu (tham số mặc định) chỉ có "Line"; lần chạy thật vẽ hai đường khác.
        setUserHost(fakeUserHost({ 'lib:42': ready({ name: 'X' }) }).host);
        const reading = {
            id: 'lib:42:a',
            paneId: 'main',
            values: [
                { title: 'Vol', color: '#fff', value: 7 },
                { title: 'High', color: '#fff', value: 2 },
            ],
            hidden: false,
            error: false,
            pending: false,
            failure: null,
        };
        const cell = {
            chart: {
                barCount: () => 1,
                timeScale: () => ({ visibleLogicalRange: () => ({ from: 0, to: 0 }) }),
            },
            readout: () => ({ bar: BARS[0], indicators: [reading], compare: [] }),
        } as unknown as ChartCell;
        const slot = {
            ...DEFAULT_WORKSPACE.slots[0]!,
            indicators: [{ id: 'lib:42:a', defId: 'lib:42' as const }],
        };
        expect(exportVisible(cell, slot, 'vi', terminalT('vi'))).toBe(true);
        expect(saved.at(-1)!.split('\n')).toEqual([
            'date,open,high,low,close,volume,X Vol,X High',
            '2023-11-15,1,2,0.5,1.5,10,7,2',
        ]);
        setUserHost(null);
    });

    it('exports an empty range as a header and nothing else', () => {
        expect(barsToCsv([], [])).toBe('date,open,high,low,close,volume');
    });
});
