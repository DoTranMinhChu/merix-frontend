import { describe, expect, it } from 'vitest';
import { compile } from '../src/index.js';

describe('the indicator declaration', () => {
    it('reports the name the formula gave itself', () => {
        const result = compile('indicator("My RSI")\nplot(rsi(close, 14))\n');
        expect(result.declaration?.name).toBe('My RSI');
    });

    it('reports an explicit overlay', () => {
        const result = compile('indicator("Bands", overlay = true)\nplot(sma(close, 20))\n');
        expect(result.declaration?.overlay).toBe(true);
    });

    it('reports an explicit refusal to overlay', () => {
        const result = compile('indicator("My RSI", overlay = false)\nplot(rsi(close, 14))\n');
        expect(result.declaration?.overlay).toBe(false);
    });

    it('leaves overlay unstated when the formula did not say', () => {
        // `null` chứ không phải `false`: tác giả không nói.
        const result = compile('indicator("Plain")\nplot(sma(close, 20))\n');
        expect(result.declaration?.overlay).toBeNull();
    });

    it('names a strategy as a strategy', () => {
        const result = compile('strategy("Crossover")\nplot(sma(close, 20))\n');
        expect(result.declaration?.form).toBe('strategy');
    });

    it('reads the name from a named argument too', () => {
        const result = compile('indicator(title = "Named")\nplot(sma(close, 20))\n');
        expect(result.declaration?.name).toBe('Named');
    });

    it('has no declaration for a formula that opens without one', () => {
        const result = compile('plot(sma(close, 20))\n');
        expect(result.declaration).toBeNull();
    });

    it('reports the header even when the body does not compile', () => {
        const result = compile('indicator("Half written")\nplot(sma(close,\n');
        expect(result.program).toBeNull();
        expect(result.declaration?.name).toBe('Half written');
    });

    it('leaves the name null when the title is not a plain string', () => {
        const result = compile('indicator(close)\nplot(sma(close, 20))\n');
        expect(result.declaration?.name).toBeNull();
    });
});
