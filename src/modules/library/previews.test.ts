import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));

import { compile } from '@merix/formula';
import type { MarketBoard } from '@core/api/marketBoard';
import type { ChartBarDto } from '@core/api/types';
import { builtinById, isBuiltinId } from '../../terminal/indicators/registry';
import { busiest, drawAll, previews, TILES, tileSource, VIEW } from './previews';

const bars = (n: number): ChartBarDto[] =>
    Array.from({ length: n }, (_, i) => {
        const close = 50_000 + Math.round(8000 * Math.sin(i / 9));
        const raw = { openRaw: null, highRaw: null, lowRaw: null, closeRaw: null };
        return {
            date: `d${i}`,
            open: close,
            high: close + 300,
            low: close - 300,
            close,
            volume: i % 7 ? 1000 + i : null,
            value: null,
            ...raw,
            ohlcFilled: false,
        };
    });
const numbers = (d: string) => (d.match(/-?[\d.]+/g) ?? []).map(Number);

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('indicator pictures', () => {
    it('every link names indicators the chart has, with a length it takes', () => {
        for (const { link } of TILES)
            for (const part of link.split(',')) {
                expect(part).toMatch(/^[a-zA-Z]+(:\d+)?$/);
                const [id, length] = part.split(':');
                expect(isBuiltinId(id), part).toBe(true);
                const { inputs } = compile(builtinById(id!)!.source!);
                if (length) expect(inputs.map((input) => input.name)).toContain('length');
            }
    });

    it('every formula compiles and draws inside the picture', () => {
        const pictures = drawAll(bars(250));
        for (const tile of TILES) {
            expect(compile(tileSource(tile)).program, tile.id).not.toBeNull();
            const strokes = pictures.get(tile.id)!;
            const kinds = strokes.map((s) => s.kind);
            expect(kinds, tile.id).toContain('price');
            expect(kinds.length, tile.id).toBeGreaterThan(1);
            for (const { d } of strokes) {
                expect(d, tile.id).not.toMatch(/NaN|null|undefined/);
                for (const n of numbers(d)) {
                    expect(n, tile.id).toBeGreaterThanOrEqual(0);
                    expect(n, tile.id).toBeLessThanOrEqual(VIEW.width);
                }
            }
        }
        const of = (id: string) => pictures.get(id as never)!.map((s) => s.kind);
        expect(of('ma')).toEqual(['price', 'one', 'two']);
        expect(of('bbands')).toEqual(['band', 'price', 'one', 'two', 'one']);
        expect(of('rsi')).toEqual(['level', 'level', 'price', 'one']);
        expect(of('ema')).toEqual(['price', 'one', 'two']);
        // Cột khối lượng và đường trung bình 20 phiên, đúng thứ biểu đồ mở ra.
        expect(of('volume')).toEqual(['bars', 'price', 'one']);
    });

    it('a short history still draws', () => {
        for (const strokes of drawAll(bars(5)).values())
            for (const { d } of strokes) expect(d).not.toMatch(/NaN|null|undefined|Infinity/);
    });

    it('prices of a symbol are asked for once an hour, and no price is no picture', async () => {
        vi.useFakeTimers();
        const answer = (status: number, body: unknown = {}) => {
            const asked = vi.fn(async () => Response.json(body, { status }));
            vi.stubGlobal('fetch', asked);
            return asked;
        };
        const ip = '203.0.113.7';
        answer(503);
        expect((await previews('SHB', ip))!.size).toBe(0);
        const asked = answer(200, { bars: bars(250) });
        const first = (await previews('SHB', ip))!;
        expect(first.size).toBe(9);
        expect(await previews('SHB', '203.0.113.8')).toBe(first);
        expect(asked).toHaveBeenCalledOnce();
        expect(await previews('VIC', ip)).not.toBe(first);
        // Backend hỏng sau khi hết hạn nhớ: giữ hình cũ.
        vi.advanceTimersByTime(3_600_001);
        answer(503);
        expect(await previews('SHB', ip)).toBe(first);
        // Không có mã, hay mã mới một phiên.
        answer(404);
        expect(await previews('ZZZ', ip)).toBeNull();
        answer(200, { bars: bars(1) });
        expect(await previews('NEW', ip)).toBeNull();
        vi.useRealTimers();
    });

    it('the busiest symbol has the largest volume, not the largest value', () => {
        const item = (symbol: string, volume: number | null) => ({ symbol, volume });
        const board = {
            items: [item('VIC', 2), item('NEW', null), item('SHB', 33), item('HDB', 25)],
        };
        expect(busiest(board as unknown as MarketBoard)).toBe('SHB');
        expect(busiest(null)).toBe('FPT');
    });
});
