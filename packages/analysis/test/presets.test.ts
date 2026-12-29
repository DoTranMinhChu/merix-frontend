import { describe, expect, it } from 'vitest';
import { compile, run, signalsOf } from '@merix/formula';
import { PRESETS, presetSource, scanHit, type PresetId } from '../src/index.js';

/** 60 nến; `closeAt` và `volumeAt` cho giá và khối lượng từng nến. */
function hit(
    id: PresetId,
    value: number,
    closeAt: (index: number) => number,
    volumeAt: (index: number) => number = () => 1_000,
) {
    const close = Array.from({ length: 60 }, (_v, index) => closeAt(index));
    const volume = close.map((_v, index) => volumeAt(index));
    const { program } = compile(presetSource(id, value));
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
            const source = presetSource(preset.id, value);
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
            expect(() => presetSource(id, value as number), String(value)).toThrow(RangeError);
    });

    it('an average over part of a bar is refused, a fractional level is not', () => {
        expect(() => presetSource('aboveSma', 20.5)).toThrow(RangeError);
        expect(() => presetSource('belowSma', 20.5)).toThrow(RangeError);
        expect(presetSource('rsiBelow', 27.5)).toContain('27.5');
        expect(presetSource('volumeSpike', 1.5)).toContain('1.5');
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
