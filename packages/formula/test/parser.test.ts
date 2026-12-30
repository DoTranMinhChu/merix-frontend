import { describe, expect, it } from 'vitest';
import { parse } from '../src/parser.js';
import type { Expression, Statement } from '../src/ast.js';
import { DIAGNOSTIC_CODES } from '../src/diagnostics.js';

/**
 * Render an expression as an s-expression.
 *
 * Precedence and associativity are claims about tree shape, and a deep object
 * matcher buries the shape under twenty lines of spans. `(+ 1 (* 2 3))` says
 * the same thing in a line a reader can check at a glance.
 */
function sexp(node: Expression): string {
    switch (node.kind) {
        case 'number':
            return String(node.value);
        case 'string':
            return JSON.stringify(node.value);
        case 'boolean':
            return String(node.value);
        case 'identifier':
            return node.name;
        case 'member':
            return `(. ${sexp(node.object)} ${node.property})`;
        case 'index':
            return `(ref ${sexp(node.target)} ${sexp(node.offset)})`;
        case 'call':
            return `(call ${sexp(node.callee)}${node.args
                .map((arg) => ` ${arg.name === null ? '' : `${arg.name}=`}${sexp(arg.value)}`)
                .join('')})`;
        case 'unary':
            return `(${node.operator} ${sexp(node.operand)})`;
        case 'binary':
            return `(${node.operator} ${sexp(node.left)} ${sexp(node.right)})`;
        case 'error':
            return '<error>';
    }
}

/** Parse one expression, through the assignment that is the only way in. */
function shape(source: string): string {
    const program = parse(`x = ${source}`);
    const first = program.statements[0];
    if (first?.kind !== 'assignment') {
        throw new Error(`expected an assignment, got ${first?.kind ?? 'nothing'}`);
    }
    return sexp(first.value);
}

function statements(source: string): readonly Statement[] {
    return parse(source).statements;
}

function codes(source: string): string[] {
    return parse(source).diagnostics.map((item) => item.code);
}

describe('arithmetic precedence', () => {
    it('multiplies before it adds', () => {
        expect(shape('1 + 2 * 3')).toBe('(+ 1 (* 2 3))');
    });

    it('keeps the multiplication on the left when it comes first', () => {
        expect(shape('1 * 2 + 3')).toBe('(+ (* 1 2) 3)');
    });

    it('groups subtraction to the left, so 1 - 2 - 3 is -4 and not 2', () => {
        expect(shape('1 - 2 - 3')).toBe('(- (- 1 2) 3)');
    });

    it('groups division to the left', () => {
        expect(shape('8 / 4 / 2')).toBe('(/ (/ 8 4) 2)');
    });

    it('treats modulo like multiplication', () => {
        expect(shape('a % b * c')).toBe('(* (% a b) c)');
    });

    it('lets parentheses override precedence', () => {
        expect(shape('(1 + 2) * 3')).toBe('(* (+ 1 2) 3)');
    });

    it('binds unary minus tighter than multiplication', () => {
        expect(shape('-a * b')).toBe('(* (- a) b)');
    });

    it('binds unary minus looser than indexing, so -close[1] negates the old bar', () => {
        expect(shape('-close[1]')).toBe('(- (ref close 1))');
    });
});

describe('comparison and logic precedence', () => {
    it('compares before it ands', () => {
        expect(shape('a > b and c < d')).toBe('(and (> a b) (< c d))');
    });

    it('ands before it ors', () => {
        expect(shape('a and b or c')).toBe('(or (and a b) c)');
    });

    it('applies not to its operand alone, not to the conjunction', () => {
        expect(shape('not a and b')).toBe('(and (not a) b)');
    });

    it('compares before it negates, so not a > b is not (not a) > b', () => {
        expect(shape('not a > b')).toBe('(not (> a b))');
        expect(shape('not a == b')).toBe('(not (== a b))');
        expect(shape('a and not b > c + d or e')).toBe('(or (and a (not (> b (+ c d)))) e)');
        expect(shape('not not a > b')).toBe('(not (not (> a b)))');
        expect(shape('(not a) > b')).toBe('(> (not a) b)');
        expect(shape('a == not b')).toBe('(== a (not b))');
        expect(shape('not -a > b')).toBe('(not (> (- a) b))');
    });

    it('adds before it compares, so a + b > c is not a + (b > c)', () => {
        expect(shape('a + b > c')).toBe('(> (+ a b) c)');
    });

    it('reads every comparison operator', () => {
        for (const operator of ['==', '!=', '<', '<=', '>', '>=']) {
            expect(shape(`a ${operator} b`)).toBe(`(${operator} a b)`);
        }
    });
});

describe('postfix', () => {
    it('reads a historical reference', () => {
        expect(shape('close[1]')).toBe('(ref close 1)');
    });

    it('allows an expression as the offset', () => {
        expect(shape('close[length - 1]')).toBe('(ref close (- length 1))');
    });

    it('reads member access, which is how an imported indicator is called', () => {
        expect(shape('ta.ema(close, 20)')).toBe('(call (. ta ema) close 20)');
    });

    it('chains member access to the left', () => {
        expect(shape('a.b.c')).toBe('(. (. a b) c)');
    });

    it('indexes the result of a call', () => {
        expect(shape('ema(close, 20)[1]')).toBe('(ref (call ema close 20) 1)');
    });
});

describe('calls', () => {
    it('reads a call with no arguments', () => {
        expect(shape('now()')).toBe('(call now)');
    });

    it('reads named arguments, which is how plot options are written', () => {
        expect(shape('plot(x, color = "#fff", title = "EMA")')).toBe(
            '(call plot x color="#fff" title="EMA")',
        );
    });

    it('accepts a trailing comma, because a multi-line argument list grows a line at a time', () => {
        expect(shape('f(a, b,)')).toBe('(call f a b)');
    });

    it('reports a named argument whose name is not a plain identifier', () => {
        expect(codes('f(1 = "x")')).toContain(DIAGNOSTIC_CODES.unexpectedToken);
    });
});

describe('declarations', () => {
    it('reads an indicator declaration with named options', () => {
        const first = statements('indicator("My RSI", overlay = true)')[0];
        expect(first?.kind).toBe('declaration');
        if (first?.kind !== 'declaration') throw new Error('not a declaration');
        expect(first.form).toBe('indicator');
        expect(first.args).toHaveLength(2);
        expect(first.args[1]?.name).toBe('overlay');
    });

    it('reads a strategy declaration', () => {
        const first = statements('strategy("Mine")')[0];
        expect(first?.kind === 'declaration' && first.form).toBe('strategy');
    });
});

describe('inputs and assignments', () => {
    it('reads an input with a bare default', () => {
        const first = statements('input length = 14')[0];
        expect(first?.kind).toBe('input');
        expect(first?.kind === 'input' && first.name).toBe('length');
    });

    it('reads an input whose options are ordinary named arguments', () => {
        const first = statements('input length = int(14, min = 1, max = 500)')[0];
        if (first?.kind !== 'input') throw new Error('not an input');
        expect(sexp(first.value)).toBe('(call int 14 min=1 max=500)');
    });

    it('reads an assignment', () => {
        const first = statements('fast = ema(close, 12)')[0];
        expect(first?.kind).toBe('assignment');
        expect(first?.kind === 'assignment' && first.name).toBe('fast');
    });

    it('reads a bare call as a statement, which is what plot is', () => {
        expect(statements('plot(x)')[0]?.kind).toBe('expression');
    });

    it('separates statements by newline', () => {
        expect(statements('a = 1\nb = 2\nplot(b)')).toHaveLength(3);
    });

    it('ignores blank lines between statements', () => {
        expect(statements('\n\na = 1\n\n\nb = 2\n\n')).toHaveLength(2);
    });

    it('ignores comments between statements', () => {
        expect(statements('// a note\na = 1\n/* and another */\nb = 2')).toHaveLength(2);
    });
});

describe('imports', () => {
    it('reads an import with a pinned version', () => {
        const first = statements('import ta@1.2.0')[0];
        if (first?.kind !== 'import') throw new Error('not an import');
        expect(first.path).toEqual(['ta']);
        expect(first.version).toBe('1.2.0');
        expect(first.alias).toBeNull();
    });

    it('reads a dotted path and an alias', () => {
        const first = statements('import team.rsiPlus@2 as base')[0];
        if (first?.kind !== 'import') throw new Error('not an import');
        expect(first.path).toEqual(['team', 'rsiPlus']);
        expect(first.version).toBe('2');
        expect(first.alias).toBe('base');
    });

    it('reports an import with no version, because a floating import is not reproducible', () => {
        expect(codes('import ta')).toContain(DIAGNOSTIC_CODES.expectedToken);
    });

    it('still yields the import when the version is missing, so the editor keeps working', () => {
        const first = statements('import ta')[0];
        expect(first?.kind === 'import' && first.version).toBeNull();
    });
});

describe('extend', () => {
    it('reads an extend declaration', () => {
        const first = statements('extend team.base@1.0.0')[0];
        if (first?.kind !== 'extend') throw new Error('not an extend');
        expect(first.path).toEqual(['team', 'base']);
        expect(first.version).toBe('1.0.0');
    });

    it('reads an alias, which is how the parent gets called', () => {
        const first = statements('extend team.base@1.0.0 as parent')[0];
        expect(first?.kind === 'extend' && first.alias).toBe('parent');
    });
});

describe('if', () => {
    it('reads both branches', () => {
        const first = statements('if fast > slow {\n  plot(fast)\n} else {\n  plot(slow)\n}')[0];
        if (first?.kind !== 'if') throw new Error('not an if');
        expect(sexp(first.test)).toBe('(> fast slow)');
        expect(first.consequent).toHaveLength(1);
        expect(first.alternate).toHaveLength(1);
    });

    it('leaves the alternate empty when there is no else', () => {
        const first = statements('if a {\n  plot(b)\n}')[0];
        expect(first?.kind === 'if' && first.alternate).toHaveLength(0);
    });

    it('nests', () => {
        const first = statements('if a {\n  if b {\n    plot(c)\n  }\n}')[0];
        expect(first?.kind === 'if' && first.consequent[0]?.kind).toBe('if');
    });

    it('reports an unclosed block rather than running to the end of the file silently', () => {
        expect(codes('if a {\n  plot(b)\n')).toContain(DIAGNOSTIC_CODES.expectedToken);
    });
});

describe('error recovery', () => {
    it('keeps parsing the statements after a broken one', () => {
        const parsed = statements('x = )\ny = 2\nz = 3');
        const names = parsed.flatMap((item) => (item.kind === 'assignment' ? [item.name] : []));
        expect(names).toContain('y');
        expect(names).toContain('z');
    });

    it('reports the broken statement', () => {
        expect(codes('x = )\ny = 2')).toContain(DIAGNOSTIC_CODES.unexpectedToken);
    });

    it('reports one diagnostic per broken statement, not a cascade', () => {
        expect(codes('x = )\ny = )')).toHaveLength(2);
    });

    it('points at the line the mistake is on', () => {
        expect(parse('x = 1\ny = )').diagnostics[0]?.start.line).toBe(2);
    });

    it('recovers at the closing brace of a block, not only at a newline', () => {
        const parsed = statements('if a {\n  x = )\n}\ny = 2');
        expect(parsed.at(-1)?.kind).toBe('assignment');
    });

    it("carries the lexer's own diagnostics through", () => {
        expect(codes('x = "unterminated')).toContain(DIAGNOSTIC_CODES.unterminatedString);
    });
});

describe('nesting depth', () => {
    it('parses nesting a person might plausibly write', () => {
        const source = `${'('.repeat(32)}1${')'.repeat(32)}`;
        expect(shape(source)).toBe('1');
    });

    it('reports a thousand nested parentheses instead of overflowing the stack', () => {
        const source = `x = ${'('.repeat(1000)}1${')'.repeat(1000)}`;
        expect(() => parse(source)).not.toThrow();
        expect(parse(source).diagnostics.map((item) => item.code)).toContain(
            DIAGNOSTIC_CODES.nestingTooDeep,
        );
    });

    it('survives deep nesting that never closes', () => {
        expect(() => parse(`x = ${'('.repeat(5000)}`)).not.toThrow();
    });

    it('survives a long chain of binary operators, which recurses on the right in a naive parser', () => {
        const source = `x = ${Array.from({ length: 5000 }, (_, i) => i).join(' + ')}`;
        expect(() => parse(source)).not.toThrow();
    });
});

describe('spans', () => {
    it('covers the whole expression, so an editor can highlight it', () => {
        const first = parse('x = 1 + 2').statements[0];
        if (first?.kind !== 'assignment') throw new Error('not an assignment');
        expect([first.value.start, first.value.end]).toEqual([4, 9]);
    });

    it('starts a statement at its first token, not at the whitespace before it', () => {
        const first = parse('   x = 1').statements[0];
        expect(first?.start).toBe(3);
    });
});
