// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyCanvas, snapshotCanvas, snapshotFileName } from './snapshot';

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

    it('names the file SYMBOL_TF_YYYYMMDD in Vietnam time', () => {
        expect(snapshotFileName('FPT', '1D', Date.UTC(2026, 11, 27, 18))).toBe(
            'FPT_1D_20261228.png',
        );
    });
});
