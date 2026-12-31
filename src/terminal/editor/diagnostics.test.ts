import { compile, DIAGNOSTIC_CODES, run, type Diagnostic, type RunRequest } from '@merix/formula';
import { describe, expect, it } from 'vitest';
import { DIACRITIC } from '../../core/i18n/hardcoded';
import { editorEn, editorT, editorVi, type EditorKey } from '../i18n/editor';
import { diagnosticText } from './diagnostics';

const vi = editorT('vi');

const HEAD = 'indicator("t")\n';

function compiled(source: string, code: string): Diagnostic {
    const whole = code === 'FL2006' ? source : HEAD + source;
    const found = compile(whole).diagnostics.find((d) => d.code === code);
    expect(found, `${code}: ${source}`).toBeDefined();
    return found!;
}

function ran(request: Partial<RunRequest>, code: string, body = 'plot(sma(close, 2))'): Diagnostic {
    const program = compile(HEAD + body).program!;
    const found = run(program, { bars: { close: [1, 2, 3] }, ...request }).diagnostics.find(
        (d) => d.code === code,
    );
    expect(found, code).toBeDefined();
    return found!;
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
    ['FL3005', 'fn f(a) = a\ny = f(1)(2)', null],
    ['FL3006', 'input a = int("x")', null],
    ['FL3007', 'x = sma(close, speed = 2)', 'speed'],
    ['FL3010', 'plot(close, style = "dotz")', 'dotz'],
    ['FL3009', 'fn f(a) {\n f(a)\n}\nx = f(1)', 'f'],
];

const hidden = compile(`${HEAD}input a = source(close)\nplot(a)`).program!;
const imports = new Map([['h', { ...hidden, imports: new Map(), sealed: true }]]);

let tick = 0;
const RUN_CASES: [
    code: string,
    request: Partial<RunRequest>,
    shown: string | null,
    body?: string,
][] = [
    ['FL3008', { params: { zz: 1 } }, 'zz'],
    ['FL4001', { budget: { instructions: 0 } }, null],
    ['FL4002', { budget: { allocations: 0 } }, null],
    ['FL4003', { budget: { outputPoints: 0 } }, null],
    ['FL4004', { budget: { milliseconds: 0, timeCheckInterval: 1 }, now: () => (tick += 1) }, null],
    ['FL5001', { imports }, null, 'import h@1.0.0 as h\nplot(h(1))'],
    ['FL5002', { imports }, null, `import h@1.0.0 as h\n${'h()\n'.repeat(9)}`],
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

    it.each(RUN_CASES)('%s from a run', (code, request, shown, body) => {
        expect(diagnosticText(ran(request, code, body), vi)).toBe(expected(code, shown));
    });

    it('shows a whole emoji, never half of its code', () => {
        const source = `${HEAD}x = 1 😀`;
        const found = compile(source).diagnostics.filter((d) => d.code === 'FL1001');
        expect(found.length).toBeGreaterThan(0);
        for (const d of found) {
            expect(diagnosticText(d, vi, source)).toBe(expected('FL1001', '😀'));
            // Không có mã nguồn thì thà không nêu ký tự còn hơn nêu một nửa mã của nó.
            expect(diagnosticText(d, vi)).toBe(expected('FL1001', null));
        }
    });

    it('diagnosticText keeps the name but not English phrases', () => {
        const version = diagnosticText({ code: 'FL2003', name: 'a version, such as @1.0.0' }, vi);
        expect(version).toBe(expected('FL2003', null));
    });

    it('blames the imports, not the author, when linking them goes over the limit', () => {
        const d = { code: 'FL2004', name: 'a2' };
        expect(diagnosticText(d, vi)).toBe(
            'Các chỉ báo được import cộng lại quá lớn, vượt mức cho phép ở: “a2”.',
        );
        expect(diagnosticText(d, editorT('en'))).toBe(
            'The imported indicators are too large together, over the limit at: “a2”.',
        );
    });

    it('still says something for a code it does not know', () => {
        expect(diagnosticText({ code: 'FL9999' }, vi)).toContain('FL9999');
    });
});
