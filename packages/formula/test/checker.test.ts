import { describe, expect, it } from 'vitest';
import { parse } from '../src/parser.js';
import { check } from '../src/checker.js';
import { MAX_INPUT_TITLE, controlBounds, typeName } from '../src/types.js';
import { DIAGNOSTIC_CODES } from '../src/diagnostics.js';
import { compile } from '../src/index.js';
import {
    COLUMN_ALIGNS,
    COLUMN_FORMATS,
    COLUMN_SCALES,
    LINE_STYLES,
    PLOT_KINDS,
    SHAPE_LOCATIONS,
    SHAPE_SIZES,
    SHAPE_STYLES,
} from '../src/output.js';

const HEADER = 'indicator("Test")\n';

/** Thêm sẵn dòng khai báo. */
function codes(body: string): string[] {
    const source = HEADER + body;
    return check(parse(source), source).diagnostics.map((item) => item.code);
}

function codesRaw(source: string): string[] {
    return check(parse(source), source).diagnostics.map((item) => item.code);
}

function typeOf(body: string, name: string): string {
    const source = HEADER + body;
    const program = parse(source);
    const result = check(program, source);

    for (const statement of program.statements) {
        if (statement.kind === 'assignment' && statement.name === name) {
            const type = result.types.get(statement.value);
            if (type === undefined) throw new Error(`no type recorded for ${name}`);
            return typeName(type);
        }
    }
    throw new Error(`no assignment to ${name}`);
}

describe('the indicator header', () => {
    it('accepts a formula that opens with one', () => {
        expect(codesRaw('indicator("Test")\nplot(close)')).toEqual([]);
    });

    it('accepts a strategy declaration in its place', () => {
        expect(codesRaw('strategy("Test")\nplot(close)')).toEqual([]);
    });

    it('reports a formula with no declaration at all', () => {
        expect(codesRaw('plot(close)')).toContain(DIAGNOSTIC_CODES.missingIndicatorDeclaration);
    });

    it('reports a declaration that is not the first statement', () => {
        expect(codesRaw('x = 1\nindicator("Test")')).toContain(
            DIAGNOSTIC_CODES.missingIndicatorDeclaration,
        );
    });

    it('reports a second declaration', () => {
        expect(codesRaw('indicator("a")\nindicator("b")')).toContain(
            DIAGNOSTIC_CODES.duplicateDeclaration,
        );
    });
});

describe('scope', () => {
    it('knows the bar series without being told', () => {
        expect(codes('plot(close)\nplot(open)\nplot(high)\nplot(low)\nplot(volume)')).toEqual([]);
    });

    it('reports a name that was never defined', () => {
        expect(codes('plot(nope)')).toContain(DIAGNOSTIC_CODES.unknownIdentifier);
    });

    it('remembers a name that was assigned', () => {
        expect(codes('fast = ema(close, 12)\nplot(fast)')).toEqual([]);
    });

    it('reports a name used before it is defined, because a formula reads downwards', () => {
        expect(codes('plot(x)\nx = close')).toContain(DIAGNOSTIC_CODES.unknownIdentifier);
    });

    it('reports the same name defined twice', () => {
        expect(codes('x = 1\nx = 2')).toContain(DIAGNOSTIC_CODES.duplicateDeclaration);
    });

    it('reports a name that shadows a bar series', () => {
        expect(codes('close = 1')).toContain(DIAGNOSTIC_CODES.duplicateDeclaration);
    });

    it('reports a name that shadows a built-in function', () => {
        expect(codes('ema = 1')).toContain(DIAGNOSTIC_CODES.duplicateDeclaration);
    });

    it('declares the name an input introduces', () => {
        expect(codes('input length = int(14)\nplot(ema(close, length))')).toEqual([]);
    });

    it('names declared inside a block are not visible outside it', () => {
        expect(codes('if 1 > 2 {\n  inner = close\n}\nplot(inner)')).toContain(
            DIAGNOSTIC_CODES.unknownIdentifier,
        );
    });

    it('a block sees the names declared before it', () => {
        expect(codes('outer = close\nif 1 > 2 {\n  plot(outer)\n}')).toEqual([]);
    });
});

describe('calls', () => {
    it('accepts a call that matches its signature', () => {
        expect(codes('plot(ema(close, 20))')).toEqual([]);
    });

    it('reports too few arguments', () => {
        expect(codes('plot(ema(close))')).toContain(DIAGNOSTIC_CODES.wrongArgumentCount);
    });

    it('reports too many arguments', () => {
        expect(codes('plot(ema(close, 20, 30))')).toContain(DIAGNOSTIC_CODES.wrongArgumentCount);
    });

    it('accepts optional arguments being left out', () => {
        expect(codes('plot(change(close))')).toEqual([]);
    });

    it('accepts named arguments', () => {
        expect(codes('plot(close, title = "Price", width = 2)')).toEqual([]);
    });

    it('reports a modifier under its old name rather than ignoring it', () => {
        expect(codes('plot(close, lineWidth = 2)')).toContain(DIAGNOSTIC_CODES.unknownArgument);
    });

    it('accepts every modifier the plot contract names', () => {
        expect(
            codes(
                'plot(close, title = "T", color = "#fff", width = 2, style = "histogram",' +
                    ' pane = "own", opacity = 0.5, lineStyle = "dashed", baseline = 0,' +
                    ' offset = 1, trackPrice = true)',
            ),
        ).toEqual([]);
    });

    it.each([
        ['plot(close, style = "', PLOT_KINDS],
        ['plot(close, lineStyle = "', LINE_STYLES],
        ['hline(1, lineStyle = "', LINE_STYLES],
        ['column("X", close, format = "', COLUMN_FORMATS],
        ['column("X", close, colorScale = "', COLUMN_SCALES],
        ['column("X", close, align = "', COLUMN_ALIGNS],
        ['plotShape(close > 1, shape = "', SHAPE_STYLES],
        ['plotShape(close > 1, location = "', SHAPE_LOCATIONS],
        ['plotShape(close > 1, size = "', SHAPE_SIZES],
    ])('knows every choice of %s and reports any other', (call, choices) => {
        for (const choice of choices) expect(codes(`${call}${choice}")`)).toEqual([]);
        expect(codes(`${call}nonsense")`)).toEqual([DIAGNOSTIC_CODES.unknownChoice]);
    });

    it('reports an unknown choice at its argument, positional or named', () => {
        const [found] = compile('indicator("T")\nplot(close, "a", "#fff", 1, "dotz")').diagnostics;
        expect(found).toMatchObject({ code: 'FL3010', name: '"dotz"', severity: 'error' });
        expect(found!.start).toMatchObject({ line: 2, column: 29 });
    });

    it('leaves a choice it cannot read before the run alone', () => {
        expect(codes('input kind = text("dotz")\nplot(close, style = kind)')).toEqual([]);
    });

    it('accepts a band fill between two series and between two levels', () => {
        expect(codes('fill(30, 70)')).toEqual([]);
        expect(codes('fill(sma(close, 3), sma(close, 7))')).toEqual([]);
    });

    it('accepts a marker with a location, a size and a price', () => {
        expect(
            codes('plotShape(close > open, "triangleUp", "belowBar", "#0f0", "small", "Buy", low)'),
        ).toEqual([]);
    });

    it('reports a named argument that is not a parameter', () => {
        expect(codes('plot(close, nope = 1)')).toContain(DIAGNOSTIC_CODES.unknownArgument);
    });

    it('reports a parameter given twice, once positionally and once by name', () => {
        expect(codes('plot(close, "a", title = "b")')).toContain(
            DIAGNOSTIC_CODES.duplicateDeclaration,
        );
    });

    it('reports a function nobody defined', () => {
        expect(codes('plot(nope(close))')).toContain(DIAGNOSTIC_CODES.unknownFunction);
    });

    it('reports calling something that is not a function', () => {
        expect(codes('x = 1\nplot(x(2))')).toContain(DIAGNOSTIC_CODES.notCallable);
    });
});

describe('types', () => {
    it('reports a string where a series is wanted', () => {
        expect(codes('plot("hello")')).toContain(DIAGNOSTIC_CODES.typeMismatch);
    });

    it('accepts a plain number as a series, because a constant is a flat line', () => {
        expect(codes('plot(1)')).toEqual([]);
    });

    it('reports a string argument to an average', () => {
        expect(codes('plot(ema("x", 20))')).toContain(DIAGNOSTIC_CODES.typeMismatch);
    });

    it('reports a series where a whole number is wanted', () => {
        expect(codes('plot(ema(close, close))')).toContain(DIAGNOSTIC_CODES.typeMismatch);
    });

    it('reports a fractional length where a whole number is wanted', () => {
        expect(codes('plot(ema(close, 2.5))')).toContain(DIAGNOSTIC_CODES.typeMismatch);
    });

    it('reports arithmetic on a string', () => {
        expect(codes('x = "a" + 1')).toContain(DIAGNOSTIC_CODES.typeMismatch);
    });

    it('reports assigning a function that returns nothing', () => {
        expect(codes('x = plot(close)')).toContain(DIAGNOSTIC_CODES.typeMismatch);
    });

    it('reports a non-boolean if condition', () => {
        expect(codes('if close {\n  plot(close)\n}')).toContain(DIAGNOSTIC_CODES.typeMismatch);
    });

    it('accepts a boolean if condition', () => {
        expect(codes('if 1 > 2 {\n  plot(close)\n}')).toEqual([]);
    });

    it('reports not applied to a string', () => {
        expect(codes('x = not "a"')).toContain(DIAGNOSTIC_CODES.typeMismatch);
    });

    it('reports negating a string', () => {
        expect(codes('x = -"a"')).toContain(DIAGNOSTIC_CODES.typeMismatch);
    });
});

describe('broadcasting', () => {
    it('a series plus a number is a series', () => {
        expect(typeOf('x = close + 1', 'x')).toBe('series');
    });

    it('a number plus a series is a series, whichever side it is on', () => {
        expect(typeOf('x = 1 + close', 'x')).toBe('series');
    });

    it('two whole numbers stay whole', () => {
        expect(typeOf('x = 1 + 2', 'x')).toBe('int');
    });

    it('division is not closed over whole numbers, so it widens', () => {
        expect(typeOf('x = 1 / 2', 'x')).toBe('number');
    });

    it('comparing two numbers gives a plain boolean', () => {
        expect(typeOf('x = 1 > 2', 'x')).toBe('bool');
    });

    it('comparing a series gives a series of booleans', () => {
        expect(typeOf('x = close > 1', 'x')).toBe('series');
    });

    it('and over two series is a series', () => {
        expect(typeOf('x = close > 1 and close < 2', 'x')).toBe('series');
    });

    it('a boolean broadcasts into a series argument', () => {
        expect(codes('plotShape(1 > 2)')).toEqual([]);
    });
});

describe('history and look-ahead', () => {
    it('accepts reading an earlier bar', () => {
        expect(codes('plot(close[1])')).toEqual([]);
    });

    it('rejects a negative offset, which would read the future', () => {
        expect(codes('plot(close[-1])')).toContain(DIAGNOSTIC_CODES.lookAhead);
    });

    it('rejects a negative offset given to ref', () => {
        expect(codes('plot(ref(close, -1))')).toContain(DIAGNOSTIC_CODES.lookAhead);
    });

    it('rejects negation that resolves to the future however it is written', () => {
        expect(codes('plot(close[0 - 1])')).toContain(DIAGNOSTIC_CODES.lookAhead);
    });

    it('accepts an offset it cannot know statically, which the runtime clamps', () => {
        expect(codes('input n = int(2)\nplot(close[n])')).toEqual([]);
    });

    it('reports a fractional offset', () => {
        expect(codes('plot(close[1.5])')).toContain(DIAGNOSTIC_CODES.typeMismatch);
    });

    it('reports indexing something that is not a series', () => {
        expect(codes('x = "a"\nplot(x[1])')).toContain(DIAGNOSTIC_CODES.typeMismatch);
    });
});

describe('inputs', () => {
    it('accepts a whole-number input', () => {
        expect(codes('input length = int(14)\nplot(ema(close, length))')).toEqual([]);
    });

    it('accepts a bare default without a constructor', () => {
        expect(codes('input length = 14\nplot(ema(close, length))')).toEqual([]);
    });

    it('refuses an input named after what an object already has inside', () => {
        for (const name of ['__proto__', 'constructor', 'prototype']) {
            // Còn dùng được ở dưới: một lỗi, không kéo theo "chưa khai báo".
            expect(codes(`input ${name} = int(14)\nplot(ema(close, ${name}))`), name).toEqual([
                DIAGNOSTIC_CODES.unexpectedToken,
            ]);
            // Chỉ `input` mới thành khoá của các giá trị đã lưu.
            expect(codes(`${name} = 14\nplot(ema(close, ${name}))`), name).toEqual([]);
        }
        expect(codes('input toString = int(14)\nplot(ema(close, toString))')).toEqual([]);
    });

    it('reports a default that does not match the declared type', () => {
        expect(codes('input length = int("x")')).toContain(DIAGNOSTIC_CODES.inputDefaultMismatch);
    });

    it('reports a fractional default for a whole-number input', () => {
        expect(codes('input length = int(2.5)')).toContain(DIAGNOSTIC_CODES.inputDefaultMismatch);
    });

    it('reports a number where text was declared', () => {
        expect(codes('input label = text(1)')).toContain(DIAGNOSTIC_CODES.inputDefaultMismatch);
    });

    it('accepts a source input defaulting to a bar series', () => {
        expect(codes('input src = source(close)\nplot(ema(src, 20))')).toEqual([]);
    });

    it('carries the input out for the host to render a control for', () => {
        const source = `${HEADER}input length = int(14, title = "Length")`;
        const result = check(parse(source), source);
        expect(result.inputs.map((input) => input.name)).toEqual(['length']);
        expect(typeName(result.inputs[0]!.type)).toBe('int');
    });

    it("carries a control's title and bounds out of the named arguments (WP-14)", () => {
        const source = `${HEADER}input length = int(20, title = "Length", min = 1, max = 500, step = 1)
input mult = float(2, min = -0.5, step = 0.1)
input on = bool(true)`;
        const [length, mult, on] = check(parse(source), source).inputs;
        expect(length).toMatchObject({
            title: 'Length',
            min: 1,
            max: 500,
            step: 1,
            defaultValue: 20,
        });
        expect(mult).toMatchObject({ min: -0.5, step: 0.1 });
        expect(mult).not.toHaveProperty('title');
        expect(mult).not.toHaveProperty('max');
        expect(on).not.toHaveProperty('min');
    });

    it('keeps a control committable: a long title cut, an empty one, min > max and a zero step dropped', () => {
        const source = `${HEADER}input a = int(20, title = "${'x'.repeat(100)}", min = 10, max = 5, step = 0)
input b = int(20, title = "   ")`;
        const [a, b] = check(parse(source), source).inputs;
        expect(a!.title).toHaveLength(MAX_INPUT_TITLE);
        expect(a).not.toHaveProperty('min');
        expect(a).not.toHaveProperty('max');
        expect(a).not.toHaveProperty('step');
        expect(b).not.toHaveProperty('title');
        expect(controlBounds({ title: 'x'.repeat(39) + '📈📈' })).toEqual({
            title: 'x'.repeat(39) + '📈',
        });
        expect(controlBounds({ title: 3, min: '1', max: Infinity, step: 2 })).toEqual({ step: 2 });
    });

    it('leaves out a bound that is not a literal number', () => {
        const source = `${HEADER}input length = int(20, min = 1 + 1)`;
        expect(check(parse(source), source).inputs[0]).not.toHaveProperty('min');
    });

    it('gives an input constructor used outside an input statement a diagnostic', () => {
        expect(codes('x = int(14)')).toContain(DIAGNOSTIC_CODES.unknownFunction);
    });
});

describe('records', () => {
    it('reads a field of a multi-series result', () => {
        expect(codes('m = macd(close)\nplot(m.signal)\nplot(m.histogram)')).toEqual([]);
    });

    it('reports a field that does not exist', () => {
        expect(codes('m = macd(close)\nplot(m.nope)')).toContain(
            DIAGNOSTIC_CODES.unknownIdentifier,
        );
    });

    it("reports a field named like an object's own machinery", () => {
        for (const name of ['constructor', '__proto__', 'toString']) {
            expect(codes(`m = macd(close)\nplot(m.${name})`), name).toEqual([
                DIAGNOSTIC_CODES.unknownIdentifier,
            ]);
        }
    });

    it('reports reaching into something that has no fields', () => {
        expect(codes('x = 1\nplot(x.y)')).toContain(DIAGNOSTIC_CODES.typeMismatch);
    });

    it('reports plotting the record itself rather than one of its series', () => {
        expect(codes('m = macd(close)\nplot(m)')).toContain(DIAGNOSTIC_CODES.typeMismatch);
    });
});

describe('imports and extend', () => {
    it('accepts calling into an import whose signature only the server knows', () => {
        expect(codes('import ta@1.0.0\nplot(ta.ema(close, 20))')).toEqual([]);
    });

    it('accepts the alias in place of the path', () => {
        expect(codes('import team.rsiPlus@1.0.0 as rsiPlus\nplot(rsiPlus.line(close))')).toEqual(
            [],
        );
    });

    it('reports using a module that was never imported', () => {
        expect(codes('plot(ta.ema(close, 20))')).toContain(DIAGNOSTIC_CODES.unknownIdentifier);
    });

    it('reports importing the same name twice', () => {
        expect(codes('import ta@1.0.0\nimport ta@2.0.0')).toContain(
            DIAGNOSTIC_CODES.duplicateDeclaration,
        );
    });

    it('accepts calling the parent an extend declares', () => {
        expect(codes('extend team.base@1.0.0 as parent\nplot(parent.line(close))')).toEqual([]);
    });
});

describe('cascades', () => {
    it('does not report a name whose definition already failed to parse', () => {
        expect(codesRaw(`${HEADER}x = )\nplot(x)`)).not.toContain(
            DIAGNOSTIC_CODES.unknownIdentifier,
        );
    });

    it('reports one mistake once, not once per use', () => {
        const reported = codes('plot(nope)\nplot(nope)\nplot(nope)').filter(
            (code) => code === DIAGNOSTIC_CODES.unknownIdentifier,
        );
        expect(reported).toHaveLength(3);
    });

    it('does not let a bad argument hide the rest of the call', () => {
        expect(
            codes('plot(ema("x", "y"))').filter((c) => c === DIAGNOSTIC_CODES.typeMismatch),
        ).toHaveLength(2);
    });
});

describe('diagnostics', () => {
    it('points at the line the mistake is on', () => {
        const source = `${HEADER}x = close\nplot(nope)`;
        expect(check(parse(source), source).diagnostics[0]?.start.line).toBe(3);
    });

    it('lists mistakes in the order a reader meets them', () => {
        const source = `${HEADER}plot(nope)\nplot(alsoNope)`;
        const lines = check(parse(source), source).diagnostics.map((item) => item.start.line);
        expect(lines).toEqual([...lines].sort((a, b) => a - b));
    });

    it('never quotes a string literal from the source, which M4 would leak', () => {
        const source = `${HEADER}x = "a secret" + 1`;
        const messages = check(parse(source), source).diagnostics.map((item) => item.message);
        expect(messages.join(' ')).not.toContain('a secret');
    });
});
