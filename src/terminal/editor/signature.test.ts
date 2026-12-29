// Chép từ broker_intelligence `frontend/test/editor-tools.test.ts` (`750b1eb`); ca thêm ở cuối là của MERIX.
import { describe, expect, it } from 'vitest';
import { signatureAt } from './signature';

describe('signature help', () => {
    it('names the function the caret is inside', () => {
        const source = 'plot(sma(close, ';
        expect(signatureAt(source, source.length)?.name).toBe('sma');
    });

    it('says which argument is being typed', () => {
        const source = 'plot(sma(close, ';
        expect(signatureAt(source, source.length)?.activeParameter).toBe(1);
    });

    it('counts the first argument as zero', () => {
        const source = 'plot(sma(';
        expect(signatureAt(source, source.length)?.activeParameter).toBe(0);
    });

    it('steps back out of a nested call', () => {
        // After `sma(close, 20)` closes, the caret is back in `plot`.
        const source = 'plot(sma(close, 20), ';
        expect(signatureAt(source, source.length)?.name).toBe('plot');
    });

    it('says nothing outside a call', () => {
        expect(signatureAt('x = close', 9)).toBeNull();
    });

    it('says nothing for a name it does not know', () => {
        expect(signatureAt('nonsense(', 9)).toBeNull();
    });

    it('carries the parameter list, for the editor to show', () => {
        const help = signatureAt('plot(sma(', 9)!;
        expect(help.parameters.length).toBeGreaterThan(0);
        expect(help.parameters[0]).toContain('series');
    });

    it('is not confused by a bracket inside a string', () => {
        const source = 'plot(close, title = "a (b", ';
        expect(signatureAt(source, source.length)?.name).toBe('plot');
    });

    it('ignores brackets and commas inside comments and escaped strings', () => {
        const source = 'plot(close /* sma(a, b */, title = "a\\" (, b", // ema(\n';
        const help = signatureAt(source, source.length);
        expect(help?.name).toBe('plot');
        expect(help?.activeParameter).toBe(2);
    });

    it('allows a space before the bracket', () => {
        expect(signatureAt('x = sma (close, ', 16)?.name).toBe('sma');
    });
});
