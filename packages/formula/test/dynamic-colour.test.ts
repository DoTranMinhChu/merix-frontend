import { describe, expect, it } from 'vitest';
import { compile, run } from '../src/index.js';

const HEADER = 'indicator("T")\n';

function bars(length: number): Record<string, number[]> {
    return {
        open: Array.from({ length }, (_value, i) => 100 + i),
        high: Array.from({ length }, (_value, i) => 101 + i),
        low: Array.from({ length }, (_value, i) => 99 + i),
        close: Array.from({ length }, (_value, i) => (i % 2 === 0 ? 100 : 200)),
        volume: Array.from({ length }, () => 1_000),
        barIndex: Array.from({ length }, (_value, i) => i),
        time: Array.from({ length }, (_value, i) => 1_700_000_000_000 + i * 86_400_000),
    };
}

function output(source: string, length = 4) {
    const compiled = compile(HEADER + source);
    const errors = compiled.diagnostics.filter((item) => item.severity === 'error');
    expect(
        errors.map((item) => item.message),
        'unexpected errors',
    ).toEqual([]);
    return run(compiled.program!, { bars: bars(length) });
}

describe('dynamic colour', () => {
    it('takes a colour per bar', () => {
        const result = output('plot(close, colors = colorWhen(close > 150, "#0f0", "#f00"))');
        expect(result.plots[0]!.colors).toEqual(['#f00', '#0f0', '#f00', '#0f0']);
    });

    it('has no per-bar colours unless asked', () => {
        expect(output('plot(close)').plots[0]!.colors).toBeNull();
    });

    it('leaves a bar uncoloured where the condition is absent', () => {
        const result = output(
            'plot(close, colors = colorWhen(sma(close, 3) > 150, "#0f0", "#f00"))',
        );
        expect(result.plots[0]!.colors?.[0]).toBeNull();
    });

    it("keeps the plot's own colour alongside", () => {
        const result = output(
            'plot(close, color = "#123456", colors = colorWhen(close > 150, "#0f0", "#f00"))',
        );
        expect(result.plots[0]!.style.color).toBe('#123456');
    });

    it('costs an allocation, as any other series does', () => {
        const colours = 'plot(close, colors = colorWhen(close > 150, "#0f0", "#f00"))\n';
        const allocations = (source: string) => output(source).stats.allocations;
        expect(allocations(colours)).toBe(allocations('plot(iif(close > 150, 1, 0))'));

        const { program } = compile(HEADER + colours.repeat(10));
        const outcome = run(program!, { bars: bars(4), budget: { allocations: 15 } });
        expect(outcome.diagnostics.map((item) => item.code)).toEqual(['FL4002']);
    });

    it('refuses a colour series that is not one', () => {
        expect(compile(HEADER + 'plot(close, colors = 5)').diagnostics.length).toBeGreaterThan(0);
    });
});
