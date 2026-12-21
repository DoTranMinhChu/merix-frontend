import { describe, expect, it } from 'vitest';
import { parse } from '../src/parser.js';
import { check } from '../src/checker.js';
import { lower } from '../src/lower.js';
import { OPCODES, type Instruction, type LoweredProgram } from '../src/ir.js';
import { isNA } from '../src/runtime/values.js';

const HEADER = 'indicator("Test")\n';

function build(body: string): LoweredProgram {
    const source = HEADER + body;
    const program = parse(source);
    const checked = check(program, source);
    if (checked.diagnostics.length > 0) {
        throw new Error(`fixture does not compile: ${checked.diagnostics[0]!.message}`);
    }
    return lower(program, checked);
}

/** Every instruction, branch bodies included. */
function flatten(instructions: readonly Instruction[]): Instruction[] {
    return instructions.flatMap((instruction) =>
        instruction.op === OPCODES.Branch
            ? [instruction, ...flatten(instruction.consequent), ...flatten(instruction.alternate)]
            : [instruction],
    );
}

function ops(program: LoweredProgram): string[] {
    return flatten(program.instructions).map((instruction) => instruction.op);
}

function find<T extends Instruction['op']>(
    program: LoweredProgram,
    op: T,
): Extract<Instruction, { op: T }>[] {
    return flatten(program.instructions).filter(
        (instruction): instruction is Extract<Instruction, { op: T }> => instruction.op === op,
    );
}

describe('the instruction set', () => {
    it('emits nothing the interpreter does not know', () => {
        const known = new Set<string>(Object.values(OPCODES));
        const program = build(
            'input n = int(14)\nx = ema(close, n)\nplot(x, title = "EMA")\nhline(0)',
        );
        expect(ops(program).every((op) => known.has(op))).toBe(true);
    });

    it('counts every register it allocated', () => {
        const program = build('plot(ema(close, 20) + 1)');
        const highest = Math.max(
            ...flatten(program.instructions).flatMap((instruction) =>
                'dest' in instruction ? [instruction.dest] : [],
            ),
        );
        expect(program.registerCount).toBeGreaterThan(highest);
    });

    it('lowers a bar series to a bar read', () => {
        expect(find(build('plot(close)'), OPCODES.Bar)[0]?.field).toBe('close');
    });

    it('lowers an input to an input read, resolved when the formula runs', () => {
        expect(find(build('input n = int(14)\nplot(ema(close, n))'), OPCODES.Input)[0]?.name).toBe(
            'n',
        );
    });

    it('lowers a text literal to a text constant', () => {
        expect(find(build('plot(close, title = "EMA")'), OPCODES.Text)[0]?.value).toBe('EMA');
    });

    it('reads a field of a multi-series result', () => {
        const program = build('m = macd(close)\nplot(m.signal)');
        expect(find(program, OPCODES.Field)[0]?.field).toBe('signal');
    });
});

describe('constant folding', () => {
    it('folds arithmetic the reader wrote for clarity', () => {
        const program = build('plot(2 * 3 + 1)');
        expect(ops(program)).not.toContain(OPCODES.Binary);
        expect(find(program, OPCODES.Constant).map((item) => item.value)).toContain(7);
    });

    it('folds through a name bound to a constant', () => {
        const program = build('x = 2\ny = x * 3\nplot(y)');
        expect(ops(program)).not.toContain(OPCODES.Binary);
        expect(find(program, OPCODES.Constant).map((item) => item.value)).toContain(6);
    });

    it('folds a negation', () => {
        expect(find(build('plot(-3)'), OPCODES.Constant).map((item) => item.value)).toContain(-3);
    });

    it('folds division by zero to absence, not to infinity', () => {
        const program = build('plot(1 / 0)');
        expect(find(program, OPCODES.Constant).some((item) => isNA(item.value))).toBe(true);
    });

    it('does not fold what depends on a bar', () => {
        expect(ops(build('plot(close * 2)'))).toContain(OPCODES.Binary);
    });

    it('does not fold what depends on an input, which changes per run', () => {
        expect(ops(build('input n = int(2)\nplot(close * n)'))).toContain(OPCODES.Binary);
    });

    it('emits one constant for a value used twice', () => {
        const program = build('plot(close + 1)\nplot(open + 1)');
        expect(find(program, OPCODES.Constant).filter((item) => item.value === 1)).toHaveLength(1);
    });
});

describe('unused work', () => {
    it('drops a binding nobody reads', () => {
        const program = build('unused = ema(close, 20)\nplot(close)');
        expect(find(program, OPCODES.Call)).toHaveLength(0);
    });

    it('keeps a binding that is read', () => {
        const program = build('fast = ema(close, 20)\nplot(fast)');
        expect(find(program, OPCODES.Call).map((item) => item.name)).toEqual(['ema']);
    });

    it('keeps an unread call into an import, whose effects it cannot know', () => {
        const program = build('import ta@1.0.0\nunused = ta.thing(close)\nplot(close)');
        expect(find(program, OPCODES.Call).map((item) => item.name)).toContain('ta.thing');
    });

    it('drops a chain of bindings when the end of it is unread', () => {
        const program = build('a = ema(close, 20)\nb = a + 1\nc = b * 2\nplot(close)');
        expect(find(program, OPCODES.Call)).toHaveLength(0);
        expect(ops(program)).not.toContain(OPCODES.Binary);
    });

    it('never drops a plot, which is the whole point of the formula', () => {
        expect(find(build('plot(close)'), OPCODES.Emit)).toHaveLength(1);
    });
});

describe('arguments', () => {
    it("puts a named argument in its parameter's slot", () => {
        const program = build('plot(close, color = "#fff")');
        const emit = find(program, OPCODES.Emit)[0]!;
        // plot(value, title, color, lineWidth)
        expect(emit.args[1]).toBeNull();
        expect(emit.args[2]).not.toBeNull();
    });

    it('leaves an omitted optional argument empty rather than guessing', () => {
        const emit = find(build('plot(close)'), OPCODES.Emit)[0]!;
        // Every slot after the value is optional, and the author gave none.
        expect(emit.args.slice(1).every((slot) => slot === null)).toBe(true);
        expect(emit.args.length).toBeGreaterThan(1);
    });

    it("orders a call's arguments by parameter, not by how they were written", () => {
        const written = build('plot(ema(length = 20, source = close))');
        const positional = build('plot(ema(close, 20))');
        expect(find(written, OPCODES.Call)[0]?.args.length).toBe(
            find(positional, OPCODES.Call)[0]?.args.length,
        );
        expect(ops(written)).toEqual(ops(positional));
    });

    it('names each kind of output so the host knows what to draw', () => {
        expect(find(build('plot(close)'), OPCODES.Emit)[0]?.form).toBe('plot');
        expect(find(build('hline(0)'), OPCODES.Emit)[0]?.form).toBe('hline');
        expect(find(build('plotShape(close > open)'), OPCODES.Emit)[0]?.form).toBe('plotShape');
    });
});

describe('history', () => {
    it('lowers an index to a reference', () => {
        expect(ops(build('plot(close[1])'))).toContain(OPCODES.Ref);
    });

    it('lowers ref spelled as a call to the same instruction', () => {
        expect(ops(build('plot(ref(close, 1))'))).toEqual(ops(build('plot(close[1])')));
    });
});

describe('branches', () => {
    it('keeps a branch whose condition is only known at run time', () => {
        const program = build(
            'input useFast = bool(true)\nif useFast {\n  plot(close)\n} else {\n  plot(open)\n}',
        );
        expect(find(program, OPCODES.Branch)).toHaveLength(1);
    });

    it('takes the known branch when the condition folds, and emits only that one', () => {
        const program = build('if 1 > 2 {\n  plot(close)\n} else {\n  plot(open)\n}');
        expect(find(program, OPCODES.Branch)).toHaveLength(0);
        expect(find(program, OPCODES.Bar).map((item) => item.field)).toEqual(['open']);
    });

    it('emits neither branch when a folded condition has no else', () => {
        const program = build('if 1 > 2 {\n  plot(close)\n}');
        expect(find(program, OPCODES.Emit)).toHaveLength(0);
    });
});

describe('determinism', () => {
    it('lowers the same source to the same instructions every time', () => {
        const body =
            'input n = int(14)\nfast = ema(close, n)\nslow = sma(close, n * 2)\n' +
            'plot(fast, title = "Fast")\nplotShape(crossover(fast, slow))';
        expect(JSON.stringify(build(body))).toBe(JSON.stringify(build(body)));
    });

    it('allocates registers in reading order, so two runs cannot diverge', () => {
        const program = build('a = close + 1\nb = open + 2\nplot(a)\nplot(b)');
        const destinations = flatten(program.instructions).flatMap((instruction) =>
            'dest' in instruction ? [instruction.dest] : [],
        );
        expect(destinations).toEqual([...destinations].sort((x, y) => x - y));
    });
});
