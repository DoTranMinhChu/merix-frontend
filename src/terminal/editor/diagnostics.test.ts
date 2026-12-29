import { compile, DIAGNOSTIC_CODES, run, type Diagnostic, type RunRequest } from '@merix/formula';
import { describe, expect, it } from 'vitest';
import { DIACRITIC } from '../../core/i18n/hardcoded';
import { editorEn, editorT, editorVi, type EditorKey } from '../i18n/editor';
import { diagnosticText } from './diagnostics';

const vi = editorT('vi');

/**
 * Trường `name` do task 2 thêm. Gói chưa có trường đó thì lấy lại đúng phần đã ghép vào câu
 * tiếng Anh, nên ca kiểm chạy như nhau trước và sau khi gộp.
 */
const INTERPOLATED = [
    /^Unexpected character (.*)\.$/s,
    /^(.*) is not a valid number\.$/s,
    /^(.*) is not defined\.$/s,
    /^Unexpected (.*)\.$/s,
    /^Expected (.*)\.$/s,
    /^(.*) is already defined\.$/s,
    /^Type mismatch: (.*)\.$/s,
    /^Wrong number of arguments: (.*)\.$/s,
    /^(.*) is not a known function\.$/s,
    /^(.*) cannot call itself\./s,
    /^(.*) would read a future bar/s,
    /^(.*) is not a function\.$/s,
    /^The default for (.*) does not match/s,
    /^(.*) is not an argument this function takes\.$/s,
    /^(.*) is not a setting this indicator has\.$/s,
];

function named(found: Diagnostic): { code: string; name?: string } {
    const name =
        (found as { name?: string }).name ??
        INTERPOLATED.map((pattern) => pattern.exec(found.message)?.[1]).find(Boolean);
    return { code: found.code, ...(name === undefined ? {} : { name }) };
}

const HEAD = 'indicator("t")\n';

function compiled(source: string, code: string): { code: string; name?: string } {
    const whole = code === 'FL2006' ? source : HEAD + source;
    const found = compile(whole).diagnostics.find((d) => d.code === code);
    expect(found, `${code}: ${source}`).toBeDefined();
    return named(found!);
}

function ran(request: Partial<RunRequest>, code: string): { code: string; name?: string } {
    const program = compile(`${HEAD}plot(sma(close, 2))`).program!;
    const found = run(program, { bars: { close: [1, 2, 3] }, ...request }).diagnostics.find(
        (d) => d.code === code,
    );
    expect(found, code).toBeDefined();
    return named(found!);
}

/** Mỗi mã: công thức làm nó xuất hiện, và phần được chèn vào câu (`null`: không chèn gì). */
const COMPILE_CASES: [code: string, source: string, shown: string | null][] = [
    ['FL1001', 'x = $', '$'],
    ['FL1001', 'x = ’', '’'],
    ['FL1001', 'x = \u202E', 'U+202E'],
    ['FL1001', 'x =\u00A01', 'U+00A0'],
    ['FL1002', 'x = "abc', null],
    ['FL1003', 'x = 1.2.3', '1.2.3'],
    ['FL1003', `x = 1.${'2.'.repeat(40)}3`, `1.${'2.'.repeat(19)}…`],
    ['FL1004', '/* abc', null],
    ['FL2001', 'x = clsoe', 'clsoe'],
    ['FL2002', 'x = 1 close', 'close'],
    ['FL2002', 'x = 1 2', '2'],
    ['FL2002', 'x = )', ')'],
    ['FL2002', 'x = 1 "a b"', null],
    ['FL2002', 'x =', null],
    ['FL2003', 'x = sma(close, 2', ')'],
    ['FL2003', 'x = close[1', ']'],
    ['FL2003', 'import a as b', null],
    ['FL2004', `x = ${'('.repeat(300)}1${')'.repeat(300)}`, null],
    ['FL2005', 'input a = int(1)\ninput a = int(2)', 'a'],
    ['FL2006', 'x = 1', null],
    ['FL3001', 'x = sma(close, "a")', null],
    ['FL3002', 'x = sma(close)', null],
    ['FL3003', 'x = smaa(close, 2)', 'smaa'],
    ['FL3004', 'x = close[-1]', null],
    ['FL3005', 'x = close\ny = x(1)', 'x'],
    ['FL3005', 'y = close[1](2)', null],
    ['FL3006', 'input a = int("x")', null],
    ['FL3007', 'x = sma(close, speed = 2)', 'speed'],
    ['FL3009', 'fn f(a) {\n f(a)\n}\nx = f(1)', 'f'],
];

let tick = 0;
const RUN_CASES: [code: string, request: Partial<RunRequest>, shown: string | null][] = [
    ['FL3008', { params: { zz: 1 } }, 'zz'],
    ['FL4001', { budget: { instructions: 0 } }, null],
    ['FL4002', { budget: { allocations: 0 } }, null],
    ['FL4003', { budget: { outputPoints: 0 } }, null],
    ['FL4004', { budget: { milliseconds: 0, timeCheckInterval: 1 }, now: () => (tick += 1) }, null],
];

const expected = (code: string, shown: string | null) =>
    `${editorVi[`diag.${code}` as EditorKey]}${shown === null ? '' : `: “${shown}”`}.`;

describe('diagnostics', () => {
    it('every diagnostic code has both languages', () => {
        for (const code of Object.values(DIAGNOSTIC_CODES)) {
            const key = `diag.${code}` as EditorKey;
            expect(editorVi[key], code).toBeTruthy();
            expect(editorEn[key], code).toBeTruthy();
            expect(diagnosticText({ code }, vi), code).toMatch(DIACRITIC);
        }
    });

    it('has a case for every code', () => {
        const covered = new Set([...COMPILE_CASES, ...RUN_CASES].map(([code]) => code));
        expect([...covered].sort()).toEqual(Object.values(DIAGNOSTIC_CODES).sort());
    });

    it.each(COMPILE_CASES)('%s from %j', (code, source, shown) => {
        expect(diagnosticText(compiled(source, code), vi)).toBe(expected(code, shown));
    });

    it.each(RUN_CASES)('%s from a run', (code, request, shown) => {
        expect(diagnosticText(ran(request, code), vi)).toBe(expected(code, shown));
    });

    it('diagnosticText keeps the name but not English phrases', () => {
        const version = diagnosticText({ code: 'FL2003', name: 'a version, such as @1.0.0' }, vi);
        expect(version).toBe(expected('FL2003', null));
    });

    it('still says something for a code it does not know', () => {
        expect(diagnosticText({ code: 'FL9999' }, vi)).toContain('FL9999');
    });
});
