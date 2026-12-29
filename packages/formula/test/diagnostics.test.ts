import { describe, expect, it } from 'vitest';
import {
    DIAGNOSTIC_CODES,
    compareDiagnostics,
    diagnostic,
    positionAt,
    type Diagnostic,
} from '../src/diagnostics.js';

describe('positionAt', () => {
    const source = 'a = 1\nb = 2\n\nc = 3';

    it('reports line 1, column 1 for the start of the source', () => {
        expect(positionAt(source, 0)).toEqual({ line: 1, column: 1, offset: 0 });
    });

    it('counts columns from 1, as an editor shows them', () => {
        expect(positionAt(source, 4)).toEqual({ line: 1, column: 5, offset: 4 });
    });

    it('advances the line past a newline', () => {
        expect(positionAt(source, 6)).toEqual({ line: 2, column: 1, offset: 6 });
    });

    it('handles a blank line', () => {
        expect(positionAt(source, 13).line).toBe(4);
    });

    it('clamps an offset past the end to the end', () => {
        expect(positionAt(source, 9_999).offset).toBe(source.length);
    });

    it('clamps a negative offset to the start', () => {
        expect(positionAt(source, -5)).toEqual({ line: 1, column: 1, offset: 0 });
    });

    it('handles an empty source', () => {
        expect(positionAt('', 0)).toEqual({ line: 1, column: 1, offset: 0 });
    });
});

describe('diagnostic codes', () => {
    it('are unique', () => {
        const codes = Object.values(DIAGNOSTIC_CODES);
        expect(new Set(codes).size).toBe(codes.length);
    });

    it('all follow the FLnnnn shape, so they can be matched and documented', () => {
        for (const code of Object.values(DIAGNOSTIC_CODES)) {
            expect(code).toMatch(/^FL\d{4}$/);
        }
    });

    it('are stable strings rather than positions in an array', () => {
        expect(DIAGNOSTIC_CODES.unexpectedCharacter).toBe('FL1001');
    });
});

describe('diagnostic', () => {
    const source = 'close = 1\nplot(nope)';

    it('carries its code, severity, message and span', () => {
        const result = diagnostic(DIAGNOSTIC_CODES.unknownIdentifier, source, 15, 19, 'nope');
        expect(result.code).toBe('FL2001');
        expect(result.severity).toBe('error');
        expect(result.start.line).toBe(2);
        expect(result.end.offset).toBe(19);
    });

    it('interpolates the names it was given', () => {
        const result = diagnostic(DIAGNOSTIC_CODES.unknownIdentifier, source, 15, 19, 'nope');
        expect(result.message).toContain('nope');
    });

    it('carries the name on its own, for a message in another language', () => {
        const named = diagnostic(DIAGNOSTIC_CODES.unknownIdentifier, source, 15, 19, 'nope');
        expect(named.name).toBe('nope');
        const bare = diagnostic(DIAGNOSTIC_CODES.timeBudget, source, 0, 0);
        expect(bare).not.toHaveProperty('name');
    });

    it('never quotes a span of the source itself', () => {
        const secret = 'secretAlpha = 42\nplot(secretAlpha)';
        const result = diagnostic(DIAGNOSTIC_CODES.unexpectedCharacter, secret, 0, 11, '@');
        expect(result.message).not.toContain('secretAlpha');
    });
});

describe('compareDiagnostics', () => {
    function at(line: number, column: number): Diagnostic {
        return {
            code: DIAGNOSTIC_CODES.unexpectedCharacter,
            severity: 'error',
            message: 'x',
            start: { line, column, offset: line * 100 + column },
            end: { line, column, offset: line * 100 + column },
        };
    }

    it('orders by line, then column', () => {
        const sorted = [at(3, 1), at(1, 5), at(1, 2)].sort(compareDiagnostics);
        expect(sorted.map((d) => [d.start.line, d.start.column])).toEqual([
            [1, 2],
            [1, 5],
            [3, 1],
        ]);
    });

    it('is stable for identical positions', () => {
        expect(compareDiagnostics(at(1, 1), at(1, 1))).toBe(0);
    });
});
