// Dựa trên broker_intelligence `frontend/test/watchlist-io.test.ts` (`750b1eb`); đã sửa: test
// "tickers it does not carry" thành kiểm dạng mã.
import { describe, expect, it, vi } from 'vitest';
import {
    download,
    downloadCsv,
    exportCsv,
    exportTxt,
    importListName,
    parseWatchlist,
    shortList,
} from './io';

describe('watchlist files', () => {
    it('writes one ticker per line', () => {
        expect(exportTxt(['VN30', 'FPT', 'MWG'])).toBe('VN30\nFPT\nMWG\n');
    });

    it('writes a CSV with a header and the visible columns', () => {
        const csv = exportCsv(['FPT', 'MWG'], ['Symbol', 'Last'], (symbol) => [
            symbol,
            symbol === 'FPT' ? '140.9' : '90.10',
        ]);
        expect(csv).toBe('Symbol,Last\nFPT,140.9\nMWG,90.10\n');
    });

    it('quotes a CSV field holding a comma or a quote', () => {
        const csv = exportCsv(['FPT'], ['Symbol', 'Name'], () => ['FPT', 'FPT "Corp", JSC']);
        expect(csv).toBe('Symbol,Name\nFPT,"FPT ""Corp"", JSC"\n');
    });

    it('writes numbers as numbers, a blank for none, and text no spreadsheet runs', () => {
        const csv = exportCsv(['FPT'], ['Symbol', 'Last', 'Change %', 'Volume', 'Name'], () => [
            'FPT',
            1656.09,
            -0.02,
            null,
            '=HYPERLINK(1)',
        ]);
        expect(csv).toBe("Symbol,Last,Change %,Volume,Name\nFPT,1656.09,-0.02,,'=HYPERLINK(1)\n");
    });

    it('reads a text file back, any case and line ending, skipping blanks', () => {
        expect(parseWatchlist('vn30\r\nFPT\n\n  mwg  \n')).toEqual({
            symbols: ['VN30', 'FPT', 'MWG'],
            skipped: [],
        });
    });

    it('reads a CSV by its first column and drops the header', () => {
        expect(parseWatchlist('Symbol,Last\nFPT,140.9\nMWG,90.10\n')).toEqual({
            symbols: ['FPT', 'MWG'],
            skipped: [],
        });
    });

    it('keeps well-formed tickers, skips malformed ones and the header', () => {
        expect(parseWatchlist('Symbol\nfpt\n<bad>\nVCB;x\nFPT\n')).toEqual({
            symbols: ['FPT', 'VCB'],
            skipped: ['<BAD>'],
        });
    });

    it('round-trips its own export', () => {
        const symbols = ['TCB', 'VN30', 'HPG'];
        expect(parseWatchlist(exportTxt(symbols)).symbols).toEqual(symbols);
    });

    it('reads a long file quickly, in order, each ticker once', () => {
        const lines = Array.from({ length: 50_000 }, (_v, i) => `<${i}`);
        const started = performance.now();
        const read = parseWatchlist([...lines, 'FPT', 'fpt'].join('\n'));
        expect(performance.now() - started).toBeLessThan(500);
        expect(read.symbols).toEqual(['FPT']);
        expect(read.skipped).toHaveLength(50_000);
    });

    it('names a few skipped tickers and says how many more', () => {
        expect(shortList(['AAA', 'AAM'])).toBe('AAA, AAM');
        expect(shortList(['A', 'B', 'C', 'D', 'E', 'F', 'G'])).toBe('A, B, C, D, E…');
    });

    it('names the list after the file, or the fallback when the name is blank', () => {
        expect(importListName('Banks.txt', 'Imported')).toBe('Banks');
        expect(importListName('   .txt', 'Imported')).toBe('Imported');
        expect(importListName('x'.repeat(60) + '.csv', 'Imported')).toHaveLength(40);
    });

    it('a CSV file starts with the UTF-8 mark, and still comes back in', async () => {
        vi.stubGlobal('document', { createElement: () => ({ click: () => {} }) });
        const url = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
        try {
            downloadCsv('a.csv', 'Mã,Giá\nFPT,1\n');
            const file = url.mock.calls[0]![0] as Blob;
            const bytes = new Uint8Array(await file.arrayBuffer());
            expect([...bytes].slice(0, 4)).toEqual([0xef, 0xbb, 0xbf, 0x4d]);
            expect(parseWatchlist(await file.text())).toEqual({ symbols: ['FPT'], skipped: [] });
        } finally {
            vi.restoreAllMocks();
            vi.unstubAllGlobals();
        }
    });

    it('download revokes the URL later', () => {
        vi.useFakeTimers();
        const click = vi.fn();
        vi.stubGlobal('document', { createElement: () => ({ click }) });
        const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
        try {
            download('a.txt', 'FPT\n', 'text/plain');
            expect(click).toHaveBeenCalledOnce();
            // Huỷ ngay thì vài bản Firefox, Safari huỷ luôn lượt tải.
            expect(revoke).not.toHaveBeenCalled();
            vi.runAllTimers();
            expect(revoke).toHaveBeenCalledWith('blob:x');
        } finally {
            vi.restoreAllMocks();
            vi.unstubAllGlobals();
            vi.useRealTimers();
        }
    });
});
