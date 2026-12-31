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

/** Chỉ đọc giá trị viết thẳng: `indicator(someVariable)` không có tên cho tới lúc chạy. */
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

export interface FunctionDeclaration {
    readonly name: string;
    readonly parameters: readonly string[];
    readonly body: readonly Statement[];
    readonly span: Span;
}

export interface CheckResult {
    readonly diagnostics: readonly Diagnostic[];
    readonly types: ReadonlyMap<Expression, Type>;
    readonly inputs: readonly InputDeclaration[];
    readonly imports: readonly ImportDeclaration[];
    readonly functions: readonly FunctionDeclaration[];
    /** `null` khi công thức không có dòng khai báo. */
    readonly declaration: IndicatorDeclaration | null;
}

/** Có thể là một import hay một đường của nó: kiểu duy nhất gọi được mà không phải hàm. */
function mayBeModule(type: Type): boolean {
    return type.kind === 'module' || (type.kind === 'unknown' && type !== VALUE && type !== PLAIN);
}

function isNumeric(type: Type): boolean {
    return (
        type.kind === 'series' ||
        type.kind === 'number' ||
        type.kind === 'int' ||
        type.kind === 'unknown'
    );
}

function isBoolish(type: Type): boolean {
    return type.kind === 'series' || type.kind === 'bool' || type.kind === 'unknown';
}

/**
 * Giá trị viết thẳng, hoặc tên một dãy giá (`close`); còn lại là `null` vì chưa biết trước khi
 * chạy.
 */
function literalDefault(node: Expression): number | string | boolean | null {
    if (node.kind === 'number' || node.kind === 'string' || node.kind === 'boolean') {
        return node.value;
    }
    if (node.kind === 'identifier' && VARIABLES.has(node.name)) return node.name;
    return null;
}

function literalNumber(node: Expression): number | null {
    if (node.kind === 'number') return node.value;
    if (node.kind === 'unary' && node.operator === '-' && node.operand.kind === 'number') {
        return -node.operand.value;
    }
    return null;
}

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

/** Chỉ dùng cho offset: `close[0 - 1]` cũng đọc nến tương lai như `close[-1]`. */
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
 * Tên không dùng được cho một `input`: giá trị được cất theo tên trong một đối tượng thường, nơi ba
 * khoá này bị bỏ qua.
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
     * Phạm vi trong cùng đứng cuối. Tên chỉ có từ chỗ khai báo trở đi và không ra khỏi khối; bước
     * `lower` dựa vào thứ tự ấy.
     */
    readonly #scopes: Map<string, Type>[] = [new Map()];
    readonly #functions: FunctionDeclaration[] = [];
    /** Các hàm có thân đang được kiểm, ngoài cùng đứng đầu: gọi tên nào ở đây là đệ quy. */
    readonly #defining: string[] = [];
    #filterAt: Span | null = null;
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

    #report(code: DiagnosticCode, span: Span, name = ''): void {
        if (this.#diagnostics.length >= MAX_DIAGNOSTICS) return;
        this.#diagnostics.push(diagnostic(code, this.#source, span.start, span.end, name));
    }

    #record(node: Expression, type: Type): Type {
        this.#types.set(node, type);
        return type;
    }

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

    /** Tên hàm được khai báo sau khi kiểm xong thân, nên hàm không thấy chính nó. */
    #function(statement: Extract<Statement, { kind: 'function' }>): void {
        this.#scopes.push(new Map());

        const seen = new Set<string>();
        for (const parameter of statement.parameters) {
            if (seen.has(parameter)) {
                this.#report(DIAGNOSTIC_CODES.duplicateDeclaration, statement, parameter);
                continue;
            }
            seen.add(parameter);
            // Kiểu của tham số tuỳ nơi gọi.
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
            // Từ 1 trở đi: dòng khai báo không hợp lệ trong khối.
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
        // Vế phải mô tả cả ô điều khiển lẫn mặc định; mặc định sai kiểu có mã lỗi riêng.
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

        // Chia hai số nguyên không chắc ra số nguyên.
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

    /** Offset đếm lùi; số âm là đọc nến tương lai. */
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
                this.#report(DIAGNOSTIC_CODES.recursion, callee, callee.name);
                for (const argument of node.args) this.#expression(argument.value);
                return UNKNOWN;
            }

            const signature = FUNCTIONS.get(callee.name);
            if (signature?.emitsOutput === true && this.#defining.length > 0) {
                this.#report(DIAGNOSTIC_CODES.unexpectedToken, callee, callee.name);
                for (const argument of node.args) this.#expression(argument.value);
                return UNKNOWN;
            }

            if (callee.name === 'filter') {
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

            // Kiểm cả các đối số đứng sau một đối số sai.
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

            // Chỉ kiểm được chữ viết thẳng; giá trị tính ra mà sai thì lúc chạy dùng mặc định.
            if (
                argument.value.kind === 'string' &&
                parameter.choices?.includes(argument.value.value) === false
            ) {
                this.#report(
                    DIAGNOSTIC_CODES.unknownChoice,
                    argument,
                    JSON.stringify(argument.value.value),
                );
            }

            // `ref(close, -1)` là `close[-1]`.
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

/** Thứ đã báo lỗi mang kiểu `unknown`, để một lỗi không sinh ra nhiều lỗi khác. */
export function check(program: Program, source: string): CheckResult {
    const result = new Checker(source).check(program);
    return {
        ...result,
        diagnostics: [...program.diagnostics, ...result.diagnostics].sort(compareDiagnostics),
    };
}
