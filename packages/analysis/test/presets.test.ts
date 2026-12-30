import { describe, expect, it } from 'vitest';
import { compile, run, signalsOf } from '@merix/formula';
import { presetMax, PRESETS, presetSource, scanHit, type PresetId } from '../src/index.js';

const DAY = { timeframe: '1D', within: 1 } as const;

/** 60 nến; `closeAt` và `volumeAt` cho giá và khối lượng từng nến. */
function hit(
    id: PresetId,
    value: number,
    closeAt: (index: number) => number,
    volumeAt: (index: number) => number = () => 1_000,
) {
    const close = Array.from({ length: 60 }, (_v, index) => closeAt(index));
    const volume = close.map((_v, index) => volumeAt(index));
    const { program } = compile(presetSource(id, value, DAY));
    const outcome = run(program!, {
        bars: { open: close, high: close, low: close, close, volume },
    });
    expect(outcome.diagnostics).toEqual([]);
    return scanHit(outcome, close.length, 1);
}

const rising = (index: number) => 50 + index;
const falling = (index: number) => 150 - index;

describe('presets', () => {
    it('are the five of the original, each once', () => {
        expect(PRESETS.map((preset) => preset.id)).toEqual([
            'rsiBelow',
            'rsiAbove',
            'aboveSma',
            'belowSma',
            'volumeSpike',
        ]);
    });

    it.each(PRESETS)('every preset compiles and has a filter and a column: $id', (preset) => {
        for (const value of [preset.min, preset.defaultValue, preset.max]) {
            const source = presetSource(preset.id, value, DAY);
            const { program, diagnostics } = compile(source);
            expect(diagnostics, source).toEqual([]);
            expect(signalsOf(program!.lowered)).toEqual(['FILTER', 'COLUMN']);
            expect(source).toContain(String(value));
        }
    });

    it.each(PRESETS)('a value outside the bounds is refused: $id', ({ id, min, max }) => {
        // Ô trống đọc thành 0 hay NaN: không được lặng lẽ lọc theo số đó.
        const wrong = [min - 0.5, max + 0.5, 0, Number.NaN, Number.POSITIVE_INFINITY];
        for (const value of [...wrong, null, '20'])
            expect(() => presetSource(id, value as number, DAY), String(value)).toThrow(RangeError);
    });

    it('an average over part of a bar is refused, a fractional level is not', () => {
        expect(() => presetSource('aboveSma', 20.5, DAY)).toThrow(RangeError);
        expect(() => presetSource('belowSma', 20.5, DAY)).toThrow(RangeError);
        expect(presetSource('rsiBelow', 27.5, DAY)).toContain('27.5');
        expect(presetSource('volumeSpike', 1.5, DAY)).toContain('1.5');
    });

    it('an average the bars of a scan cannot give is refused', () => {
        const month = { timeframe: '1M', within: 1 } as const;
        expect(presetMax('aboveSma', DAY)).toBe(200);
        expect(presetMax('belowSma', { timeframe: '1W', within: 20 })).toBe(200);
        expect(presetMax('aboveSma', month)).toBe(70);
        // Nến xa nhất trong 20 nến gần nhất cũng phải có giá trị.
        expect(presetMax('aboveSma', { ...month, within: 20 })).toBe(51);
        expect(presetMax('rsiBelow', month)).toBe(99);
        expect(presetSource('belowSma', 70, month)).toContain('70');
        expect(() => presetSource('belowSma', 71, month)).toThrow(RangeError);
    });

    it('each one finds what its name says', () => {
        expect(hit('rsiBelow', 30, falling)).not.toBeNull();
        expect(hit('rsiBelow', 30, rising)).toBeNull();
        expect(hit('rsiAbove', 70, rising)).not.toBeNull();
        expect(hit('rsiAbove', 70, falling)).toBeNull();
        expect(hit('aboveSma', 20, rising)?.values).toEqual([109]);
        expect(hit('aboveSma', 20, falling)).toBeNull();
        expect(hit('belowSma', 20, falling)?.values).toEqual([91]);
        expect(hit('belowSma', 20, rising)).toBeNull();
    });

    it('the largest volume multiple can still be met', () => {
        const { max } = PRESETS.find((preset) => preset.id === 'volumeSpike')!;
        const spike = (index: number) => (index === 59 ? 100_000 : 1_000);
        expect(hit('volumeSpike', max, rising, spike)?.values).toEqual([100_000]);
        expect(hit('volumeSpike', 2, rising)).toBeNull();
    });
});
