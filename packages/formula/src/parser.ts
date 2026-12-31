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

/** Số nhỏ gắn lỏng hơn. */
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

/** `not a > b` là `not (a > b)`, còn `not a and b` là `(not a) and b`. */
const NOT_OPERAND = PRECEDENCE['==']!;

/** Bộ phân tích đệ quy theo độ lồng của mã nguồn: trần này tránh tràn ngăn xếp. */
const MAX_DEPTH = 128;

/**
 * Trần chiều cao cây: `a + a + a …` không lồng nên `MAX_DEPTH` không thấy, nhưng cây của nó thêm
 * một tầng mỗi số hạng, và mọi bước sau đều đệ quy theo cây.
 */
const MAX_HEIGHT = 256;

/** Phục hồi sau lỗi cũng dừng ở đây. */
function isStatementEnd(token: Token): boolean {
    return (
        token.kind === TokenKind.Newline ||
        token.kind === TokenKind.EndOfFile ||
        (token.kind === TokenKind.Punctuation && token.value === '}')
    );
}

/** Không nhắc lại nội dung chuỗi: thông báo có thể tới người không được đọc công thức. */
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
    /** Nút lá không có mặt ở đây. */
    readonly #heights = new Map<Expression, number>();
    /** Bật sau một lỗi nặng: không báo thêm cho tới câu lệnh sau. */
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

            // Một câu lệnh không đọc token nào sẽ lặp mãi.
            if (this.#index === before) this.#index += 1;
            this.#skipNewlines();
        }

        return {
            statements,
            diagnostics: [...this.#diagnostics].sort(compareDiagnostics),
        };
    }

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

    #expect(kind: TokenKind, value: string | undefined, name: string): boolean {
        if (this.#eat(kind, value)) return true;
        this.#report(DIAGNOSTIC_CODES.expectedToken, this.#peek(), name);
        return false;
    }

    /** Bỏ phần thừa rồi đọc dấu kết thúc câu lệnh. */
    #endStatement(): void {
        if (!isStatementEnd(this.#peek())) {
            this.#report(DIAGNOSTIC_CODES.unexpectedToken, this.#peek(), describe(this.#peek()));
            while (!isStatementEnd(this.#peek())) this.#advance();
        }
        this.#eat(TokenKind.Newline);
    }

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

        // `==` là một token riêng nên không lẫn với `=`.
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

        // Thiếu phiên bản thì báo lỗi nhưng vẫn dựng nút.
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

    /** Từ khoá và `EMIT_CALLS` chỉ bị chặn ở tầng ngoài của thân hàm, không ở trong khối `if`. */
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
            // Kết hợp trái: vế phải chỉ nhận toán tử chặt hơn, nên một chuỗi dài lặp ở đây thay vì
            // đệ quy.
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
        // Phải đi qua token lỗi, nhưng không qua dấu kết thúc: nuốt xuống dòng sẽ gộp câu lệnh sau
        // vào lỗi này.
        if (!isStatementEnd(token)) this.#advance();
        return { kind: 'error', start: token.start, end: token.end };
    }

    #refuseDepth(): void {
        this.#report(DIAGNOSTIC_CODES.nestingTooDeep, this.#peek(), '');
        this.#panic = true;
    }

    /** Báo lỗi luôn khi trả `true`. */
    #tooDeep(): boolean {
        if (this.#depth < MAX_DEPTH) return false;
        this.#refuseDepth();
        return true;
    }

    /** Trả nút lỗi nếu cây đã cao quá `MAX_HEIGHT`. */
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

/** Không ném lỗi. */
export function parse(source: string): Program {
    return new Parser(source).parse();
}
