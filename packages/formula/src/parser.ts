import type {
    Argument,
    BinaryOperator,
    Expression,
    Program,
    Statement,
    UnaryOperator,
} from './ast.js';
import {
    compareDiagnostics,
    diagnostic,
    DIAGNOSTIC_CODES,
    MAX_DIAGNOSTICS,
    type Diagnostic,
    type DiagnosticCode,
} from './diagnostics.js';
import { tokenize, TokenKind, type Token } from './lexer.js';

/**
 * Binding power, loosest first.
 *
 * `or` below `and` below comparison below arithmetic is the order every
 * language a broker has met uses; departing from it would make correct-looking
 * formulas quietly mean something else.
 */
const PRECEDENCE: Record<string, number> = {
    or: 1,
    and: 2,
    '==': 3,
    '!=': 3,
    '<': 3,
    '<=': 3,
    '>': 3,
    '>=': 3,
    '+': 4,
    '-': 4,
    '*': 5,
    '/': 5,
    '%': 5,
};

/** `not a > b` is `not (a > b)`, and `not a and b` is `(not a) and b`, as in Pine and Python. */
const NOT_OPERAND = PRECEDENCE['==']!;

/**
 * How deep an expression may nest.
 *
 * The parser is recursive descent, so source nesting becomes call stack. A
 * formula nested past this is either generated or hostile; either way it must
 * produce a diagnostic rather than take the worker down with a stack overflow,
 * and the limit is far above anything a person writes by hand.
 */
const MAX_DEPTH = 128;

/**
 * Cây biểu thức được cao tới đâu.
 *
 * `a + a + a …` không lồng gì trong mã nguồn nên `MAX_DEPTH` không thấy, nhưng
 * cây của nó lệch hẳn về bên trái: mỗi số hạng thêm một tầng, và mọi bước sau
 * đều đệ quy theo cây. 64 kB dấu cộng đủ làm tràn ngăn xếp của bước kiểm kiểu.
 */
const MAX_HEIGHT = 256;

/** A statement ends here, and recovery stops here. */
function isStatementEnd(token: Token): boolean {
    return (
        token.kind === TokenKind.Newline ||
        token.kind === TokenKind.EndOfFile ||
        (token.kind === TokenKind.Punctuation && token.value === '}')
    );
}

/**
 * Name a token for a diagnostic.
 *
 * A string's contents are never echoed: a message travels further than the
 * source it came from, and for a protected indicator it travels to someone
 * who is not allowed to read the program at all.
 */
function describe(token: Token): string {
    switch (token.kind) {
        case TokenKind.EndOfFile:
            return 'end of file';
        case TokenKind.Newline:
            return 'end of line';
        case TokenKind.String:
            return 'a string';
        case TokenKind.Number:
            return String(token.value);
        default:
            return JSON.stringify(String(token.value));
    }
}

/** The forms that produce the formula's output. Never a helper's. */
const EMIT_CALLS = new Set(['plot', 'hline', 'fill', 'plotShape']);

function calleeName(expression: Expression): string {
    return expression.kind === 'call' && expression.callee.kind === 'identifier'
        ? expression.callee.name
        : '';
}

function isEmitCall(expression: Expression): boolean {
    return EMIT_CALLS.has(calleeName(expression));
}

class Parser {
    readonly #source: string;
    readonly #tokens: readonly Token[];
    readonly #diagnostics: Diagnostic[];
    readonly #diagnosticLimit: number;
    #index = 0;
    #depth = 0;
    /** Chiều cao của các nút đã ghép; nút lá không có mặt ở đây. */
    readonly #heights = new Map<Expression, number>();
    /**
     * Set when a statement has gone wrong beyond useful reporting.
     *
     * One mistake usually produces one real diagnostic and a train of
     * consequences. Suppressing the train until the next statement is what makes
     * the editor's error list readable instead of a wall.
     */
    #panic = false;

    constructor(source: string) {
        this.#source = source;
        const lexed = tokenize(source);
        this.#tokens = lexed.tokens;
        this.#diagnostics = [...lexed.diagnostics];
        this.#diagnosticLimit = this.#diagnostics.length + MAX_DIAGNOSTICS;
    }

    parse(): Program {
        const statements: Statement[] = [];

        this.#skipNewlines();
        while (!this.#at(TokenKind.EndOfFile)) {
            const before = this.#index;
            this.#panic = false;

            const statement = this.#statement();
            if (statement !== null) statements.push(statement);
            this.#endStatement();

            // A statement that consumed nothing would spin forever; this cannot
            // happen by design, and costs one comparison to make true by force.
            if (this.#index === before) this.#index += 1;
            this.#skipNewlines();
        }

        return {
            statements,
            diagnostics: [...this.#diagnostics].sort(compareDiagnostics),
        };
    }

    // ------------------------------------------------------------- tokens

    #peek(offset = 0): Token {
        const at = Math.max(0, Math.min(this.#index + offset, this.#tokens.length - 1));
        return this.#tokens[at]!;
    }

    #at(kind: TokenKind, value?: string): boolean {
        const token = this.#peek();
        return token.kind === kind && (value === undefined || token.value === value);
    }

    #advance(): Token {
        const token = this.#peek();
        if (token.kind !== TokenKind.EndOfFile) this.#index += 1;
        return token;
    }

    #eat(kind: TokenKind, value?: string): boolean {
        if (!this.#at(kind, value)) return false;
        this.#advance();
        return true;
    }

    #skipNewlines(): void {
        while (this.#at(TokenKind.Newline)) this.#advance();
    }

    #report(code: DiagnosticCode, token: Token, name: string): void {
        if (this.#panic || this.#diagnostics.length >= this.#diagnosticLimit) return;
        this.#diagnostics.push(diagnostic(code, this.#source, token.start, token.end, name));
    }

    /** Consume an expected token, or report what was found instead. */
    #expect(kind: TokenKind, value: string | undefined, name: string): boolean {
        if (this.#eat(kind, value)) return true;
        this.#report(DIAGNOSTIC_CODES.expectedToken, this.#peek(), name);
        return false;
    }

    /** Finish a statement: consume its terminator, discarding any debris first. */
    #endStatement(): void {
        if (!isStatementEnd(this.#peek())) {
            this.#report(DIAGNOSTIC_CODES.unexpectedToken, this.#peek(), describe(this.#peek()));
            while (!isStatementEnd(this.#peek())) this.#advance();
        }
        this.#eat(TokenKind.Newline);
    }

    // --------------------------------------------------------- statements

    #statement(): Statement | null {
        const token = this.#peek();

        if (token.kind === TokenKind.Keyword) {
            switch (token.value) {
                case 'indicator':
                case 'strategy':
                    return this.#declaration(token.value);
                case 'import':
                case 'extend':
                    return this.#importLike(token.value);
                case 'input':
                    return this.#input();
                case 'if':
                    return this.#ifStatement();
                case 'fn':
                    return this.#functionStatement();
                default:
                    break;
            }
        }

        // `name = value`, distinguished from an expression by one token of
        // lookahead. `==` lexes whole, so there is no ambiguity to resolve.
        if (
            token.kind === TokenKind.Identifier &&
            this.#peek(1).kind === TokenKind.Operator &&
            this.#peek(1).value === '='
        ) {
            this.#advance();
            this.#advance();
            const value = this.#expression();
            return {
                kind: 'assignment',
                name: String(token.value),
                value,
                start: token.start,
                end: value.end,
            };
        }

        const expression = this.#expression();
        return {
            kind: 'expression',
            expression,
            start: token.start,
            end: expression.end,
        };
    }

    #declaration(form: 'indicator' | 'strategy'): Statement {
        const start = this.#advance().start;
        const args = this.#at(TokenKind.Punctuation, '(')
            ? this.#argumentList()
            : (this.#report(DIAGNOSTIC_CODES.expectedToken, this.#peek(), '"("'), []);

        return { kind: 'declaration', form, args, start, end: this.#peek(-1).end };
    }

    #importLike(form: 'import' | 'extend'): Statement {
        const start = this.#advance().start;
        const path: string[] = [];

        if (this.#at(TokenKind.Identifier)) {
            path.push(String(this.#advance().value));
            while (this.#at(TokenKind.Punctuation, '.')) {
                this.#advance();
                if (this.#at(TokenKind.Identifier)) {
                    path.push(String(this.#advance().value));
                } else {
                    this.#report(DIAGNOSTIC_CODES.expectedToken, this.#peek(), 'a name');
                    break;
                }
            }
        } else {
            this.#report(DIAGNOSTIC_CODES.expectedToken, this.#peek(), 'a name');
        }

        // An unpinned import is not reproducible, and reproducibility is the whole
        // basis of a cached, audited result. Reported, but the node is still built.
        let version: string | null = null;
        if (this.#at(TokenKind.Version)) {
            version = String(this.#advance().value);
        } else {
            this.#report(DIAGNOSTIC_CODES.expectedToken, this.#peek(), 'a version, such as @1.0.0');
        }

        let alias: string | null = null;
        if (this.#at(TokenKind.Identifier, 'as')) {
            this.#advance();
            if (this.#at(TokenKind.Identifier)) {
                alias = String(this.#advance().value);
            } else {
                this.#report(DIAGNOSTIC_CODES.expectedToken, this.#peek(), 'a name');
            }
        }

        return { kind: form, path, version, alias, start, end: this.#peek(-1).end };
    }

    #input(): Statement {
        const start = this.#advance().start;

        let name = '';
        if (this.#at(TokenKind.Identifier)) {
            name = String(this.#advance().value);
        } else {
            this.#report(DIAGNOSTIC_CODES.expectedToken, this.#peek(), 'a name');
        }

        this.#expect(TokenKind.Operator, '=', '"="');
        const value = this.#expression();
        return { kind: 'input', name, value, start, end: value.end };
    }

    /**
     * `fn name(a, b) = expr` or `fn name(a, b) { ... }`.
     *
     * The body is a statement list either way: the expression form is the
     * one-element list, so nothing downstream has two shapes to handle.
     */
    #functionStatement(): Statement {
        const start = this.#advance().start;

        const name = this.#at(TokenKind.Identifier) ? String(this.#advance().value) : '';
        if (name === '') {
            this.#report(DIAGNOSTIC_CODES.expectedToken, this.#peek(), 'a function name');
            return { kind: 'function', name: '', parameters: [], body: [], start, end: start };
        }

        const parameters: string[] = [];
        if (this.#expect(TokenKind.Punctuation, '(', '"("')) {
            while (!this.#at(TokenKind.Punctuation, ')') && !this.#at(TokenKind.EndOfFile)) {
                if (this.#at(TokenKind.Identifier)) parameters.push(String(this.#advance().value));
                else {
                    this.#report(DIAGNOSTIC_CODES.expectedToken, this.#peek(), 'a parameter name');
                    this.#advance();
                }
                if (!this.#eat(TokenKind.Punctuation, ',')) break;
            }
            this.#expect(TokenKind.Punctuation, ')', '")"');
        }

        if (this.#eat(TokenKind.Operator, '=')) {
            const value = this.#expression();
            return {
                kind: 'function',
                name,
                parameters,
                body: [
                    { kind: 'expression', expression: value, start: value.start, end: value.end },
                ],
                start,
                end: value.end,
            };
        }

        const body = this.#functionBody();
        return { kind: 'function', name, parameters, body, start, end: this.#peek(-1).end };
    }

    /**
     * A function's block: assignments and a final expression, nothing else.
     *
     * An `input` inside a helper would be a control whose existence depended on
     * whether anything called it, and a `plot` would make the number of plots
     * depend on how many times it did. Both are refused here rather than in the
     * checker, because neither is a shape this language has a meaning for.
     */
    #functionBody(): Statement[] {
        const statements: Statement[] = [];
        if (!this.#expect(TokenKind.Punctuation, '{', '"{"')) return statements;

        this.#skipNewlines();
        while (!this.#at(TokenKind.Punctuation, '}') && !this.#at(TokenKind.EndOfFile)) {
            const before = this.#index;
            this.#panic = false;

            const token = this.#peek();
            if (token.kind === TokenKind.Keyword && token.value !== 'not' && token.value !== 'if') {
                this.#report(DIAGNOSTIC_CODES.unexpectedToken, token, String(token.value));
                while (!this.#at(TokenKind.Newline) && !this.#at(TokenKind.EndOfFile))
                    this.#advance();
                this.#skipNewlines();
                continue;
            }

            const statement = this.#statement();
            if (statement !== null) {
                if (statement.kind === 'expression' && isEmitCall(statement.expression)) {
                    this.#report(
                        DIAGNOSTIC_CODES.unexpectedToken,
                        token,
                        calleeName(statement.expression),
                    );
                } else {
                    statements.push(statement);
                }
            }
            this.#endStatement();

            if (this.#index === before) this.#index += 1;
            this.#skipNewlines();
        }

        this.#panic = false;
        this.#expect(TokenKind.Punctuation, '}', '"}"');
        return statements;
    }

    #ifStatement(): Statement {
        const start = this.#advance().start;
        const test = this.#expression();
        const consequent = this.#block();
        const alternate = this.#eat(TokenKind.Keyword, 'else') ? this.#block() : [];

        return { kind: 'if', test, consequent, alternate, start, end: this.#peek(-1).end };
    }

    #block(): Statement[] {
        const statements: Statement[] = [];
        if (this.#tooDeep()) return statements;
        if (!this.#expect(TokenKind.Punctuation, '{', '"{"')) return statements;

        this.#depth += 1;
        this.#skipNewlines();
        while (!this.#at(TokenKind.Punctuation, '}') && !this.#at(TokenKind.EndOfFile)) {
            const before = this.#index;
            this.#panic = false;

            const statement = this.#statement();
            if (statement !== null) statements.push(statement);
            this.#endStatement();

            if (this.#index === before) this.#index += 1;
            this.#skipNewlines();
        }

        this.#depth -= 1;
        this.#panic = false;
        this.#expect(TokenKind.Punctuation, '}', '"}"');
        return statements;
    }

    // -------------------------------------------------------- expressions

    #expression(): Expression {
        return this.#binary(1);
    }

    #binary(minimum: number): Expression {
        let left = this.#unary();

        for (;;) {
            const token = this.#peek();
            const isOperator =
                (token.kind === TokenKind.Operator || token.kind === TokenKind.Keyword) &&
                typeof token.value === 'string' &&
                token.value in PRECEDENCE;
            if (!isOperator) break;

            const operator = String(token.value);
            const precedence = PRECEDENCE[operator]!;
            if (precedence < minimum) break;

            this.#advance();
            // Left-associative: the right operand binds only tighter operators, so a
            // chain loops here instead of recursing once per term.
            const right = this.#binary(precedence + 1);
            left = this.#node(
                {
                    kind: 'binary',
                    operator: operator as BinaryOperator,
                    left,
                    right,
                    start: left.start,
                    end: right.end,
                },
                [left, right],
            );
        }

        return left;
    }

    #unary(): Expression {
        const token = this.#peek();
        const isMinus = token.kind === TokenKind.Operator && token.value === '-';
        const isNot = token.kind === TokenKind.Keyword && token.value === 'not';

        if (isMinus || isNot) {
            this.#advance();
            const operand = this.#nested(() => (isNot ? this.#binary(NOT_OPERAND) : this.#unary()));
            return this.#node(
                {
                    kind: 'unary',
                    operator: String(token.value) as UnaryOperator,
                    operand,
                    start: token.start,
                    end: operand.end,
                },
                [operand],
            );
        }

        return this.#postfix();
    }

    #postfix(): Expression {
        let node = this.#primary();

        for (;;) {
            if (this.#at(TokenKind.Punctuation, '.')) {
                this.#advance();
                if (!this.#at(TokenKind.Identifier)) {
                    this.#report(DIAGNOSTIC_CODES.expectedToken, this.#peek(), 'a name');
                    return { kind: 'error', start: node.start, end: this.#peek().end };
                }
                const property = this.#advance();
                node = this.#node(
                    {
                        kind: 'member',
                        object: node,
                        property: String(property.value),
                        start: node.start,
                        end: property.end,
                    },
                    [node],
                );
                continue;
            }

            if (this.#at(TokenKind.Punctuation, '(')) {
                const args = this.#argumentList();
                node = this.#node(
                    {
                        kind: 'call',
                        callee: node,
                        args,
                        start: node.start,
                        end: this.#peek(-1).end,
                    },
                    [node, ...args.map((argument) => argument.value)],
                );
                continue;
            }

            if (this.#at(TokenKind.Punctuation, '[')) {
                this.#advance();
                const offset = this.#nested(() => this.#expression());
                this.#expect(TokenKind.Punctuation, ']', '"]"');
                node = this.#node(
                    {
                        kind: 'index',
                        target: node,
                        offset,
                        start: node.start,
                        end: this.#peek(-1).end,
                    },
                    [node, offset],
                );
                continue;
            }

            return node;
        }
    }

    #primary(): Expression {
        const token = this.#peek();

        switch (token.kind) {
            case TokenKind.Number:
                this.#advance();
                return {
                    kind: 'number',
                    value: Number(token.value),
                    start: token.start,
                    end: token.end,
                };

            case TokenKind.String:
                this.#advance();
                return {
                    kind: 'string',
                    value: String(token.value),
                    start: token.start,
                    end: token.end,
                };

            case TokenKind.Boolean:
                this.#advance();
                return {
                    kind: 'boolean',
                    value: token.value === true,
                    start: token.start,
                    end: token.end,
                };

            case TokenKind.Identifier:
                this.#advance();
                return {
                    kind: 'identifier',
                    name: String(token.value),
                    start: token.start,
                    end: token.end,
                };

            default:
                break;
        }

        if (this.#at(TokenKind.Punctuation, '(')) {
            this.#advance();
            const inner = this.#nested(() => this.#expression());
            this.#expect(TokenKind.Punctuation, ')', '")"');
            return inner;
        }

        this.#report(DIAGNOSTIC_CODES.unexpectedToken, token, describe(token));
        // Guarantee progress past the offending token, but never past a terminator:
        // consuming the newline would merge the next statement into this mistake.
        if (!isStatementEnd(token)) this.#advance();
        return { kind: 'error', start: token.start, end: token.end };
    }

    #refuseDepth(): void {
        this.#report(DIAGNOSTIC_CODES.nestingTooDeep, this.#peek(), '');
        this.#panic = true;
    }

    /** Đã ở tầng sâu nhất cho phép; nếu vậy thì báo lỗi luôn. */
    #tooDeep(): boolean {
        if (this.#depth < MAX_DEPTH) return false;
        this.#refuseDepth();
        return true;
    }

    /** Đặt một nút lên các con của nó, hay một nút lỗi nếu cây đã cao quá. */
    #node(node: Expression, children: readonly Expression[]): Expression {
        let height = 1;
        for (const child of children) {
            height = Math.max(height, (this.#heights.get(child) ?? 0) + 1);
        }
        if (height > MAX_HEIGHT) {
            this.#refuseDepth();
            return { kind: 'error', start: node.start, end: node.end };
        }
        this.#heights.set(node, height);
        return node;
    }

    /** Descend one level of nesting, refusing to go deeper than the stack allows. */
    #nested(parse: () => Expression): Expression {
        if (this.#tooDeep()) {
            const token = this.#peek();
            return { kind: 'error', start: token.start, end: token.end };
        }

        this.#depth += 1;
        try {
            return parse();
        } finally {
            this.#depth -= 1;
        }
    }

    #argumentList(): Argument[] {
        const args: Argument[] = [];
        this.#advance(); // "("
        this.#skipNewlines();

        while (!this.#at(TokenKind.Punctuation, ')') && !this.#at(TokenKind.EndOfFile)) {
            const start = this.#peek().start;

            // A named argument: `color = "#fff"`. Two tokens of lookahead keep it
            // apart from an expression that merely starts with a name.
            let name: string | null = null;
            if (
                this.#at(TokenKind.Identifier) &&
                this.#peek(1).kind === TokenKind.Operator &&
                this.#peek(1).value === '='
            ) {
                name = String(this.#advance().value);
                this.#advance();
            }

            const value = this.#nested(() => this.#expression());
            args.push({ name, value, start, end: value.end });
            this.#skipNewlines();

            if (this.#eat(TokenKind.Punctuation, ',')) {
                this.#skipNewlines();
                continue;
            }

            if (!this.#at(TokenKind.Punctuation, ')')) {
                this.#report(
                    DIAGNOSTIC_CODES.unexpectedToken,
                    this.#peek(),
                    describe(this.#peek()),
                );
                while (
                    !this.#at(TokenKind.Punctuation, ')') &&
                    !this.#at(TokenKind.Punctuation, ',') &&
                    !isStatementEnd(this.#peek())
                ) {
                    this.#advance();
                }
                if (this.#eat(TokenKind.Punctuation, ',')) {
                    this.#skipNewlines();
                    continue;
                }
            }

            break;
        }

        this.#expect(TokenKind.Punctuation, ')', '")"');
        return args;
    }
}

/**
 * Source to a program.
 *
 * Never throws: a parse failure is data, because this runs on every keystroke
 * in the editor and inside a worker that must survive whatever is sent to it.
 */
export function parse(source: string): Program {
    return new Parser(source).parse();
}
