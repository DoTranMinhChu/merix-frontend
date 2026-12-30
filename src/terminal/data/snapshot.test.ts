// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sessionTime } from '@merix/market';
import type { ChartCell } from '../chartCell';
import { terminalT } from '../i18n';
import type { ChartSlot } from '../workspace/storage';
import { copyCanvas, snapshotCanvas, snapshotFileName, takeImage } from './snapshot';

/** happy-dom không có canvas 2D: ghi lại lời vẽ. */
function fakeContext() {
    const ctx = {
        fillStyle: '',
        font: '',
        textAlign: '',
        textBaseline: '',
        fillRect: vi.fn(),
        drawImage: vi.fn(),
        fillText: vi.fn(),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
        ctx as unknown as CanvasRenderingContext2D,
    );
    return ctx;
}

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('chart snapshot', () => {
    const image = { width: 800, height: 400 } as HTMLImageElement;

    it('adds a 28 px title strip above the chart', () => {
        const ctx = fakeContext();
        const out = snapshotCanvas(image, 'FPT · D · 28/12/2026', 'MERIX');
        expect([out.width, out.height]).toEqual([800, 428]);
        expect(ctx.drawImage).toHaveBeenCalledWith(image, 0, 28);
        expect(ctx.fillText).toHaveBeenCalledWith('FPT · D · 28/12/2026', expect.any(Number), 14);
        expect(ctx.fillText).toHaveBeenCalledWith('MERIX', expect.any(Number), 14);
    });

    it('titles the image in the colours of the theme now showing', () => {
        const ctx = fakeContext();
        const fills: string[] = [];
        ctx.fillRect.mockImplementation(() => fills.push(ctx.fillStyle));
        ctx.fillText.mockImplementation(() => fills.push(ctx.fillStyle));
        const { style } = document.documentElement;
        style.setProperty('--color-panel', '#f2f6f7');
        style.setProperty('--color-ink', '#182e37');
        snapshotCanvas(image, 't', 'MERIX');
        expect(fills).toEqual(['#f2f6f7', '#182e37', '#182e37']);
        style.removeProperty('--color-panel');
        style.removeProperty('--color-ink');
    });

    it('scales the strip with the device pixel ratio of the chart image', () => {
        fakeContext();
        expect(snapshotCanvas(image, 't', 'MERIX', 2).height).toBe(456);
    });

    it('copies the canvas as a png, and says no when the browser refuses', async () => {
        const write = vi.fn(async () => {});
        vi.stubGlobal('navigator', { clipboard: { write } });
        vi.stubGlobal('ClipboardItem', class {});
        const canvas = {
            toBlob: (done: (blob: Blob) => void) => done(new Blob()),
        } as unknown as HTMLCanvasElement;
        expect(await copyCanvas(canvas)).toBe(true);
        write.mockRejectedValueOnce(new Error('NotAllowedError'));
        expect(await copyCanvas(canvas)).toBe(false);
    });

    it('titles the image with the last real session, not the last drawn brick', async () => {
        const ctx = fakeContext();
        vi.stubGlobal(
            'Image',
            class {
                src = '';
                width = 800;
                height = 400;
                decode = async () => {};
            },
        );
        vi.stubGlobal('navigator', { clipboard: { write: async () => {} } });
        vi.stubGlobal('ClipboardItem', class {});
        HTMLCanvasElement.prototype.toBlob ??= () => {};
        vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
            done(new Blob()),
        );
        // Renko: viên cuối từ 10/12, phiên thật cuối 29/12.
        const cell = {
            chart: { toDataURL: () => 'data:image/png;base64,' },
            readout: () => ({
                bar: { time: sessionTime('2026-12-10') },
                real: { time: sessionTime('2026-12-29') },
            }),
        } as unknown as ChartCell;
        const slot = { symbol: 'FPT', timeframe: '1D' } as ChartSlot;
        expect(await takeImage(cell, slot, 'vi', terminalT('vi'), true)).toBe(
            'toolbar.imageCopied',
        );
        expect(ctx.fillText).toHaveBeenCalledWith(
            expect.stringContaining('29/12/2026'),
            expect.any(Number),
            expect.any(Number),
        );
    });

    it('names the file SYMBOL_TF_YYYYMMDD in Vietnam time', () => {
        expect(snapshotFileName('FPT', '1D', Date.UTC(2026, 11, 27, 18))).toBe(
            'FPT_1D_20261228.png',
        );
    });
});
