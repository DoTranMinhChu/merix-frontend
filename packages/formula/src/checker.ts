import {
    spanOf,
    type Argument,
    type DeclarationStatement,
    type Expression,
    type IndexExpression,
    type Program,
    type Span,
    type Statement,
} from './ast.js';
import {
    compareDiagnostics,
    diagnostic,
    DIAGNOSTIC_CODES,
    MAX_DIAGNOSTICS,
    type Diagnostic,
    type DiagnosticCode,
} from './diagnostics.js';
import {
    FUNCTIONS,
    inputDefaultExpression,
    VARIABLES,
    type FunctionSignature,
    type ParameterSignature,
} from './builtins/registry.js';
import {
    BOOL,
    INT,
    MODULE,
    NUMBER,
    PLAIN,
    SERIES,
    STRING,
    UNKNOWN,
    VALUE,
    broadcast,
    controlBounds,
    isAssignable,
    typeName,
    type ControlBounds,
    type ImportDeclaration,
    type IndicatorDeclaration,
    type InputDeclaration,
    type Type,
} from './types.js';

export type { ImportDeclaration, IndicatorDeclaration, InputDeclaration };

/**
 * The header's two facts, read off the literals.
 *
 * Only literals: `indicator(someVariable)` has no name until the formula runs,
 * and a host that guessed one would print something the author never wrote.
 */
function readDeclaration(statement: DeclarationStatement): IndicatorDeclaration {
    let name: string | null = null;
    let overlay: boolean | null = null;

    for (const [index, argument] of statement.args.entries()) {
        const positional = argument.name === null;
        const isTitle = argument.name === 'title' || (positional && index === 0);
        if (isTitle && argument.value.kind === 'string') name = argument.value.value;
        if (argument.name === 'overlay' && argument.value.kind === 'boolean') {
            overlay = argument.value.value;
        }
    }

    return { form: statement.form, name, overlay, span: statement };
}

/** A function the author declared, for lowering and for the editor. */
export interface FunctionDeclaration {
    readonly name: string;
    readonly parameters: readonly string[];
    readonly body: readonly Statement[];
    readonly span: Span;
}

export interface CheckResult {
    readonly diagnostics: readonly Diagnostic[];
    /** Every expression's type, for lowering to read rather than re-derive. */
    readonly types: ReadonlyMap<Expression, Type>;
    readonly inputs: readonly InputDeclaration[];
    readonly imports: readonly ImportDeclaration[];
    /** Functions declared in this formula, in the order they were written. */
    readonly functions: readonly FunctionDeclaration[];
    /** Null when the formula opens without a header at all. */
    readonly declaration: IndicatorDeclaration | null;
}

/** Có thể là một import hay một đường của nó: kiểu duy nhất gọi được mà không phải hàm. */
function mayBeModule(type: Type): boolean {
    return type.kind === 'module' || (type.kind === 'unknown' && type !== VALUE && type !== PLAIN);
}

/** Types arithmetic will accept. */
function isNumeric(type: Type): boolean {
    return (
        type.kind === 'series' ||
        type.kind === 'number' ||
        type.kind === 'int' ||
        type.kind === 'unknown'
    );
}

/** Types `and`, `or` and `not` will accept. */
function isBoolish(type: Type): boolean {
    return type.kind === 'series' || type.kind === 'bool' || type.kind === 'unknown';
}

/**
 * An input's default, when it is something a control can open on.
 *
 * A literal is itself; a bar series is its name, so a source control can show
 * "close" before anything has run. Anything else is an expression whose value
 * is not known until the formula runs, and a control cannot show that.
 */
function literalDefault(node: Expression): number | string | boolean | null {
    if (node.kind === 'number' || node.kind === 'string' || node.kind === 'boolean') {
        return node.value;
    }
    if (node.kind === 'identifier' && VARIABLES.has(node.name)) return node.name;
    return null;
}

/** A literal number, negative ones included (`min = -100`). */
function literalNumber(node: Expression): number | null {
    if (node.kind === 'number') return node.value;
    if (node.kind === 'unary' && node.operator === '-' && node.operand.kind === 'number') {
        return -node.operand.value;
    }
    return null;
}

/** An input constructor's `title`, `min`, `max` and `step`, where written as literals. */
function controlMetadata(
    args: readonly { readonly name: string | null; readonly value: Expression }[],
): ControlBounds {
    const out: Record<string, unknown> = {};
    for (const { name, value } of args) {
        if (name === 'title' && value.kind === 'string') out['title'] = value.value;
        if (name === 'min' || name === 'max' || name === 'step') out[name] = literalNumber(value);
    }
    return controlBounds(out);
}

const COMPARISONS = new Set(['<', '<=', '>', '>=']);
const EQUALITIES = new Set(['==', '!=']);
const LOGIC = new Set(['and', 'or']);

/**
 * Fold an expression down to a whole number, if it is one.
 *
 * Only used for offsets. `close[0 - 1]` reads the future exactly as much as
 * `close[-1]` does, and refusing to fold would let the obvious spelling of the
 * mistake through while catching only the naive one.
 */
function constantInt(node: Expression): number | null {
    if (node.kind === 'number') return Number.isInteger(node.value) ? node.value : null;

    if (node.kind === 'unary' && node.operator === '-') {
        const inner = constantInt(node.operand);
        return inner === null ? null : -inner;
    }

    if (node.kind === 'binary') {
        const left = constantInt(node.left);
        const right = constantInt(node.right);
        if (left === null || right === null) return null;

        switch (node.operator) {
            case '+':
                return left + right;
            case '-':
                return left - right;
            case '*':
                return left * right;
            case '/':
                return right === 0 || !Number.isInteger(left / right) ? null : left / right;
            case '%':
                return right === 0 ? null : left % right;
            default:
                return null;
        }
    }

    return null;
}

/**
 * Tên không dùng được cho một `input`.
 *
 * Giá trị người dùng đặt được cất theo tên `input`, mà ở một đối tượng thường ba khoá này là
 * phần ruột của nó: nơi cất bỏ qua chúng và giá trị mất không một lời báo.
 */
const REFUSED_INPUTS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

class Checker {
    readonly #source: string;
    readonly #diagnostics: Diagnostic[] = [];
    readonly #types = new Map<Expression, Type>();
    readonly #inputs: InputDeclaration[] = [];
    #declaration: IndicatorDeclaration | null = null;
    readonly #imports: ImportDeclaration[] = [];
    /**
     * Innermost scope last.
     *
     * A formula reads downwards: a name exists from its definition onward and
     * nowhere earlier, and a name defined inside a block does not escape it.
     * That is what makes a formula's dependency order the same as its reading
     * order, which lowering relies on.
     */
    readonly #scopes: Map<string, Type>[] = [new Map()];
    readonly #functions: FunctionDeclaration[] = [];
    /**
     * The functions whose bodies are being checked, outermost first.
     *
     * A name on this stack is one that cannot be called from where we are: a
     * function is declared only after its body is checked, so recursion would
     * otherwise be reported as an unknown function — which is baffling when you
     * are looking at the definition.
     */
    readonly #defining: string[] = [];
    /** Where the formula's one `filter` was declared, if it declared one. */
    #filterAt: Span | null = null;
    /** The same, for a strategy's entry and exit. */
    #buyAt: Span | null = null;
    #sellAt: Span | null = null;

    constructor(source: string) {
        this.#source = source;
    }

    check(program: Program): CheckResult {
        this.#header(program);

        for (const [index, statement] of program.statements.entries()) {
            this.#statement(statement, index);
        }

        return {
            diagnostics: [...this.#diagnostics].sort(compareDiagnostics),
            types: this.#types,
            inputs: this.#inputs,
            imports: this.#imports,
            functions: this.#functions,
            declaration: this.#declaration,
        };
    }

    // ------------------------------------------------------------- reporting

    #report(code: DiagnosticCode, span: Span, name = ''): void {
        if (this.#diagnostics.length >= MAX_DIAGNOSTICS) return;
        this.#diagnostics.push(diagnostic(code, this.#source, span.start, span.end, name));
    }

    #record(node: Expression, type: Type): Type {
        this.#types.set(node, type);
        return type;
    }

    // ---------------------------------------------------------------- scope

    #lookup(name: string): Type | undefined {
        for (let i = this.#scopes.length - 1; i >= 0; i -= 1) {
            const found = this.#scopes[i]!.get(name);
            if (found !== undefined) return found;
        }
        return VARIABLES.get(name);
    }

    #declare(name: string, type: Type, span: Span): void {
        if (name === '') return;
        if (this.#lookup(name) !== undefined || FUNCTIONS.has(name)) {
            this.#report(DIAGNOSTIC_CODES.duplicateDeclaration, span, name);
            return;
        }
        this.#scopes.at(-1)!.set(name, type);
    }

    // ----------------------------------------------------------- statements

    #header(program: Program): void {
        const first = program.statements[0];
        if (first?.kind === 'declaration') {
            this.#declaration = readDeclaration(first);
            return;
        }

        const span = first ?? { start: 0, end: 0 };
        this.#report(DIAGNOSTIC_CODES.missingIndicatorDeclaration, span);
    }

    #statement(statement: Statement, index: number): void {
        switch (statement.kind) {
            case 'declaration':
                // One header, and it opens the file. A second would mean two names and
                // two sets of options for one formula, with no rule for which wins.
                if (index > 0)
                    this.#report(DIAGNOSTIC_CODES.duplicateDeclaration, statement, 'indicator');
                for (const argument of statement.args) this.#expression(argument.value);
                return;

            case 'import':
            case 'extend': {
                const name = statement.alias ?? statement.path.at(-1) ?? '';
                this.#declare(name, MODULE, statement);
                this.#imports.push({
                    name,
                    path: statement.path,
                    version: statement.version,
                    form: statement.kind,
                    span: statement,
                });
                return;
            }

            case 'input':
                this.#input(statement);
                return;

            case 'function':
                this.#function(statement);
                return;

            case 'assignment': {
                const type = this.#expression(statement.value);
                if (type.kind === 'void') {
                    this.#report(
                        DIAGNOSTIC_CODES.typeMismatch,
                        statement,
                        'this produces no value',
                    );
                }
                this.#declare(statement.name, type.kind === 'void' ? UNKNOWN : type, statement);
                return;
            }

            case 'expression':
                this.#expression(statement.expression);
                return;

            case 'if': {
                const test = this.#expression(statement.test);
                if (!isAssignable(test, BOOL)) {
                    this.#report(
                        DIAGNOSTIC_CODES.typeMismatch,
                        statement.test,
                        `a condition must be true or false, not ${typeName(test)}`,
                    );
                }
                this.#block(statement.consequent);
                this.#block(statement.alternate);
                return;
            }
        }
    }

    /**
     * A function the author declared.
     *
     * Checked in a scope of its own, with the parameters bound and nothing of
     * the body's leaking back out — two calls to a helper that published its
     * working would interfere, which is the bug this rule exists to stop.
     *
     * The name is declared *after* the body is checked, so a function cannot
     * see itself. There are no loops in this language and no call stack in the
     * runtime; recursion would be the one way to write something that does not
     * finish, and refusing it here is what keeps both of those true.
     */
    #function(statement: Extract<Statement, { kind: 'function' }>): void {
        this.#scopes.push(new Map());

        const seen = new Set<string>();
        for (const parameter of statement.parameters) {
            if (seen.has(parameter)) {
                this.#report(DIAGNOSTIC_CODES.duplicateDeclaration, statement, parameter);
                continue;
            }
            seen.add(parameter);
            // A parameter's type is whatever is passed. `unknown` broadcasts with
            // everything, which is what lets one helper take a series from one
            // caller and a number from the next.
            this.#scopes.at(-1)!.set(parameter, VALUE);
        }

        const last = statement.body.at(-1);
        let result: Type = UNKNOWN;
        this.#defining.push(statement.name);
        for (const [index, inner] of statement.body.entries()) {
            this.#statement(inner, index + 1);
        }
        this.#defining.pop();

        if (last === undefined || last.kind !== 'expression') {
            this.#report(
                DIAGNOSTIC_CODES.typeMismatch,
                statement,
                'a function ends with the value it produces',
            );
        } else {
            result = this.#types.get(last.expression) ?? UNKNOWN;
            if (result.kind === 'void') {
                this.#report(
                    DIAGNOSTIC_CODES.typeMismatch,
                    last,
                    'a function ends with the value it produces',
                );
            }
        }

        this.#scopes.pop();

        const plain = result === PLAIN || !['unknown', 'module', 'record'].includes(result.kind);
        this.#declare(
            statement.name,
            {
                kind: 'function',
                parameters: statement.parameters,
                returns: plain ? PLAIN : VALUE,
            },
            statement,
        );
        if (statement.name !== '') {
            this.#functions.push({
                name: statement.name,
                parameters: statement.parameters,
                body: statement.body,
                span: statement,
            });
        }
    }

    #block(statements: readonly Statement[]): void {
        this.#scopes.push(new Map());
        for (const [index, statement] of statements.entries()) {
            // Index 1 and up: a declaration is never legal inside a block, and
            // passing a non-zero index is what says so.
            this.#statement(statement, index + 1);
        }
        this.#scopes.pop();
    }

    #input(statement: Extract<Statement, { kind: 'input' }>): void {
        if (REFUSED_INPUTS.has(statement.name)) {
            this.#report(
                DIAGNOSTIC_CODES.unexpectedToken,
                statement,
                JSON.stringify(statement.name),
            );
        }

        const value = statement.value;
        // `input length = int(14, min = 1)`: the right-hand side describes the
        // control as well as the default, and a mismatched default is reported
        // against the input rather than as an ordinary argument error.
        const constructor =
            value.kind === 'call' && value.callee.kind === 'identifier'
                ? FUNCTIONS.get(value.callee.name)
                : undefined;

        let type: Type;
        if (value.kind === 'call' && constructor?.inputConstructor === true) {
            this.#arguments(value.args, constructor, value, true);
            type = this.#record(value, constructor.returns);
        } else {
            type = this.#expression(value);
        }

        this.#declare(statement.name, type, statement);
        this.#inputs.push({
            name: statement.name,
            type,
            defaultValue: literalDefault(inputDefaultExpression(value)),
            ...(constructor?.inputConstructor === true && value.kind === 'call'
                ? controlMetadata(value.args)
                : {}),
            span: spanOf(statement),
        });
    }

    // ---------------------------------------------------------- expressions

    #expression(node: Expression): Type {
        switch (node.kind) {
            case 'number':
                return this.#record(node, Number.isInteger(node.value) ? INT : NUMBER);
            case 'string':
                return this.#record(node, STRING);
            case 'boolean':
                return this.#record(node, BOOL);
            case 'error':
                return this.#record(node, UNKNOWN);

            case 'identifier': {
                const found = this.#lookup(node.name);
                if (found === undefined) {
                    this.#report(DIAGNOSTIC_CODES.unknownIdentifier, node, node.name);
                    return this.#record(node, UNKNOWN);
                }
                if (found.kind === 'function') {
                    // A function is something to call, not something to hold. Plotting
                    // one would otherwise be a plot of nothing with no complaint.
                    this.#report(
                        DIAGNOSTIC_CODES.typeMismatch,
                        node,
                        `${node.name} is a function; call it`,
                    );
                    return this.#record(node, UNKNOWN);
                }
                return this.#record(node, found);
            }

            case 'member': {
                const object = this.#expression(node.object);
                if (object !== PLAIN && (object.kind === 'module' || object.kind === 'unknown')) {
                    return this.#record(node, UNKNOWN);
                }
                if (object.kind === 'record') {
                    const field = Object.hasOwn(object.fields, node.property)
                        ? object.fields[node.property]
                        : undefined;
                    if (field === undefined) {
                        this.#report(DIAGNOSTIC_CODES.unknownIdentifier, node, node.property);
                        return this.#record(node, UNKNOWN);
                    }
                    return this.#record(node, field);
                }
                this.#report(
                    DIAGNOSTIC_CODES.typeMismatch,
                    node,
                    `${object === PLAIN ? 'this value' : typeName(object)} has no parts to read`,
                );
                return this.#record(node, UNKNOWN);
            }

            case 'index':
                return this.#record(node, this.#index(node));

            case 'call':
                return this.#record(node, this.#call(node));

            case 'unary': {
                const operand = this.#expression(node.operand);
                if (node.operator === '-') {
                    if (!isNumeric(operand)) {
                        this.#report(
                            DIAGNOSTIC_CODES.typeMismatch,
                            node,
                            `${typeName(operand)} cannot be negated`,
                        );
                        return this.#record(node, UNKNOWN);
                    }
                    return this.#record(node, operand.kind === 'unknown' ? PLAIN : operand);
                }

                if (!isBoolish(operand)) {
                    this.#report(
                        DIAGNOSTIC_CODES.typeMismatch,
                        node,
                        `${typeName(operand)} is not true or false`,
                    );
                    return this.#record(node, UNKNOWN);
                }
                return this.#record(node, operand.kind === 'series' ? SERIES : BOOL);
            }

            case 'binary':
                return this.#record(node, this.#binary(node));
        }
    }

    #binary(node: Extract<Expression, { kind: 'binary' }>): Type {
        const left = this.#expression(node.left);
        const right = this.#expression(node.right);
        const operator = node.operator;

        const mismatch = (): Type => {
            this.#report(
                DIAGNOSTIC_CODES.typeMismatch,
                node,
                `${typeName(left)} and ${typeName(right)} cannot be combined with ${operator}`,
            );
            return UNKNOWN;
        };

        if (LOGIC.has(operator)) {
            return isBoolish(left) && isBoolish(right) ? broadcast(left, right, BOOL) : mismatch();
        }

        if (EQUALITIES.has(operator)) {
            const comparable =
                left.kind === 'unknown' ||
                right.kind === 'unknown' ||
                (isNumeric(left) && isNumeric(right)) ||
                (left.kind === 'string' && right.kind === 'string') ||
                (left.kind === 'bool' && right.kind === 'bool');
            return comparable ? broadcast(left, right, BOOL) : mismatch();
        }

        if (!isNumeric(left) || !isNumeric(right)) return mismatch();

        if (COMPARISONS.has(operator)) return broadcast(left, right, BOOL);

        // Arithmetic. Division is the one operator that is not closed over whole
        // numbers, so it widens even when both sides are integers.
        if (operator === '/') return broadcast(left, right, NUMBER);
        const scalar = left.kind === 'number' || right.kind === 'number' ? NUMBER : INT;
        return broadcast(left, right, scalar);
    }

    #index(node: IndexExpression): Type {
        const target = this.#expression(node.target);
        if (!isAssignable(target, SERIES)) {
            this.#report(
                DIAGNOSTIC_CODES.typeMismatch,
                node.target,
                `${typeName(target)} has no earlier bars to read`,
            );
        }

        this.#offset(node.offset);
        return SERIES;
    }

    /** An offset counts bars backwards; a negative one would count forwards. */
    #offset(node: Expression): void {
        const type = this.#expression(node);
        if (!isAssignable(type, INT)) {
            this.#report(
                DIAGNOSTIC_CODES.typeMismatch,
                node,
                `an offset must be a whole number of bars, not ${typeName(type)}`,
            );
            return;
        }

        const folded = constantInt(node);
        if (folded !== null && folded < 0) {
            this.#report(DIAGNOSTIC_CODES.lookAhead, node, 'a negative offset');
        }
    }

    #call(node: Extract<Expression, { kind: 'call' }>): Type {
        const callee = node.callee;

        if (callee.kind === 'identifier') {
            const local = this.#lookup(callee.name);
            if (local !== undefined) {
                if (local.kind === 'function') {
                    for (const argument of node.args) this.#expression(argument.value);

                    if (node.args.length !== local.parameters.length) {
                        this.#report(
                            DIAGNOSTIC_CODES.wrongArgumentCount,
                            node,
                            `${callee.name} takes ${local.parameters.length}`,
                        );
                        return UNKNOWN;
                    }

                    // A named argument would have to match a parameter the caller can
                    // see; a helper's parameter names are the author's own working, and
                    // binding to them would make renaming one a breaking change inside
                    // a single file.
                    for (const argument of node.args) {
                        if (argument.name !== null) {
                            this.#report(DIAGNOSTIC_CODES.unknownArgument, argument, argument.name);
                        }
                    }
                    return local.returns;
                }

                if (mayBeModule(local)) {
                    for (const argument of node.args) this.#expression(argument.value);
                    return PLAIN;
                }
                this.#report(DIAGNOSTIC_CODES.notCallable, callee, callee.name);
                for (const argument of node.args) this.#expression(argument.value);
                return UNKNOWN;
            }

            if (this.#defining.includes(callee.name)) {
                // Mutual recursion lands here too: `a` calling `b` while `b` is being
                // checked inside `a` is the same loop with an extra step.
                this.#report(DIAGNOSTIC_CODES.recursion, callee, callee.name);
                for (const argument of node.args) this.#expression(argument.value);
                return UNKNOWN;
            }

            if (callee.name === 'filter') {
                // One per formula: two conditions would be two answers with no rule
                // for which wins.
                if (this.#filterAt !== null) {
                    this.#report(DIAGNOSTIC_CODES.duplicateDeclaration, callee, 'filter');
                }
                this.#filterAt = callee;
            }

            if (callee.name === 'buy') {
                if (this.#buyAt !== null) {
                    this.#report(DIAGNOSTIC_CODES.duplicateDeclaration, callee, 'buy');
                }
                this.#buyAt = callee;
            }

            if (callee.name === 'sell') {
                if (this.#sellAt !== null) {
                    this.#report(DIAGNOSTIC_CODES.duplicateDeclaration, callee, 'sell');
                }
                this.#sellAt = callee;
            }

            const signature = FUNCTIONS.get(callee.name);
            // An input constructor outside an `input` statement is not a function a
            // formula may call: it describes a control, and there is nothing to
            // attach that control to here.
            if (signature === undefined || signature.inputConstructor === true) {
                this.#report(DIAGNOSTIC_CODES.unknownFunction, callee, callee.name);
                for (const argument of node.args) this.#expression(argument.value);
                return UNKNOWN;
            }

            this.#arguments(node.args, signature, node, false);
            return signature.returns;
        }

        const calleeType = this.#expression(callee);
        if (mayBeModule(calleeType)) {
            for (const argument of node.args) this.#expression(argument.value);
            return PLAIN;
        }

        // `unknown` không phải chữ để nói với tác giả: không nêu tên thì câu là "This value…".
        this.#report(
            DIAGNOSTIC_CODES.notCallable,
            callee,
            calleeType.kind === 'unknown' ? '' : typeName(calleeType),
        );
        for (const argument of node.args) this.#expression(argument.value);
        return UNKNOWN;
    }

    #arguments(
        args: readonly Argument[],
        signature: FunctionSignature,
        span: Span,
        inInput: boolean,
    ): void {
        const filled = new Set<string>();
        let positional = 0;

        for (const argument of args) {
            let parameter: ParameterSignature | undefined;

            if (argument.name === null) {
                parameter = signature.parameters[positional];
                positional += 1;
                if (parameter === undefined) {
                    this.#report(
                        DIAGNOSTIC_CODES.wrongArgumentCount,
                        argument,
                        `${signature.name} takes at most ${signature.parameters.length}`,
                    );
                    this.#expression(argument.value);
                    continue;
                }
            } else {
                parameter = signature.parameters.find((item) => item.name === argument.name);
                if (parameter === undefined) {
                    this.#report(DIAGNOSTIC_CODES.unknownArgument, argument, argument.name);
                    this.#expression(argument.value);
                    continue;
                }
            }

            if (filled.has(parameter.name)) {
                this.#report(DIAGNOSTIC_CODES.duplicateDeclaration, argument, parameter.name);
            }
            filled.add(parameter.name);

            // Every argument is checked, including the ones after a mistake: a
            // broker fixing one error should not discover a second on the next run.
            const actual = this.#expression(argument.value);
            if (!isAssignable(actual, parameter.type)) {
                const isDefault = inInput && parameter.name === 'default';
                this.#report(
                    isDefault
                        ? DIAGNOSTIC_CODES.inputDefaultMismatch
                        : DIAGNOSTIC_CODES.typeMismatch,
                    argument,
                    isDefault
                        ? `this input`
                        : `${signature.name} wants ${typeName(parameter.type)} for ${parameter.name}, not ${typeName(actual)}`,
                );
            }

            // `ref(close, -1)` is `close[-1]` spelled as a call, and must fail the
            // same way: there is no back door to the future.
            if (signature.name === 'ref' && parameter.name === 'offset') {
                const folded = constantInt(argument.value);
                if (folded !== null && folded < 0) {
                    this.#report(DIAGNOSTIC_CODES.lookAhead, argument, 'a negative offset');
                }
            }
        }

        for (const parameter of signature.parameters) {
            if (parameter.optional === true || filled.has(parameter.name)) continue;
            this.#report(
                DIAGNOSTIC_CODES.wrongArgumentCount,
                span,
                `${signature.name} needs ${parameter.name}`,
            );
        }
    }
}

/**
 * Check a parsed program.
 *
 * Reports everything it finds rather than stopping at the first problem, and
 * gives anything already reported the unknown type so one mistake does not
 * become a page of them.
 */
export function check(program: Program, source: string): CheckResult {
    const result = new Checker(source).check(program);
    return {
        ...result,
        diagnostics: [...program.diagnostics, ...result.diagnostics].sort(compareDiagnostics),
    };
}
