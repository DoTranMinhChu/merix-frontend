// Chép từ broker_intelligence `frontend/src/ide/completion.ts` (`750b1eb`); đã sửa: không biên dịch
// trên luồng chính, tên do công thức khai báo lấy từ lần kiểm gần nhất của worker; biết cả chú
// thích khối và `\"` trong chuỗi.
import { REFERENCE, typeName } from '@merix/formula';
import { blankLiterals, LITERAL } from './highlight';

/** Danh sách dài hơn khung soạn thì không ai cuộn. */
const MAX_ITEMS = 12;

export type CompletionKind = 'function' | 'series' | 'local' | 'import';

export interface CompletionItem {
    readonly name: string;
    /** Chữ ký, hay loại giá trị. */
    readonly detail: string;
    readonly kind: CompletionKind;
}

export interface CompletionResult {
    readonly items: readonly CompletionItem[];
    /** Đoạn định danh dưới con trỏ, bị thay khi chọn một mục. */
    readonly from: number;
    readonly to: number;
}

export interface KnownNames {
    readonly inputs: readonly { name: string; type: string }[];
    readonly imports: readonly { name: string; path: string }[];
    readonly functions: readonly { name: string; parameters: readonly string[] }[];
}

const EMPTY: CompletionResult = { items: [], from: 0, to: 0 };

/** Các chuỗi giá có sẵn. */
const SERIES_NAMES = ['open', 'high', 'low', 'close', 'volume', 'barIndex'] as const;

const ASSIGNMENT = /^[ \t]*([A-Za-z_]\w*)\s*=(?!=)/u;

/** Định danh kết thúc tại con trỏ; đọc ký tự vì tên gõ dở chưa phải token. */
function wordAt(source: string, caret: number): { text: string; from: number } | null {
    let from = caret;
    while (from > 0 && /[A-Za-z0-9_]/u.test(source[from - 1]!)) from -= 1;
    if (from === caret || !/[A-Za-z_]/u.test(source[from]!)) return null;
    return { text: source.slice(from, caret), from };
}

/** Trong chuỗi hay chú thích, gợi ý tên là viết lại lời của người soạn. */
function inLiteral(source: string, from: number): boolean {
    const before = source.slice(0, from);
    const last = [...before.matchAll(LITERAL)].at(-1);
    if (last === undefined || last.index + last[0].length !== before.length) return false;
    return !/^(?:\/\*[\s\S]*\*\/|"(?:\\[\s\S]|[^"\\\n])*")$/u.test(last[0]);
}

function declaredNames(source: string, caret: number, known: KnownNames | null): CompletionItem[] {
    const items: CompletionItem[] = [];

    for (const input of known?.inputs ?? []) {
        items.push({ name: input.name, detail: input.type, kind: 'local' });
    }
    for (const imported of known?.imports ?? []) {
        items.push({ name: imported.name, detail: imported.path, kind: 'import' });
    }
    for (const declared of known?.functions ?? []) {
        items.push({
            name: declared.name,
            detail: `(${declared.parameters.join(', ')})`,
            kind: 'function',
        });
    }

    // Biến gán đọc thẳng từ chữ. Bỏ dòng đang gõ: `total = tot` chưa phải tham chiếu tới `total`.
    const lineStart = source.lastIndexOf('\n', caret - 1) + 1;
    const earlier = blankLiterals(source).slice(0, lineStart);
    // Từng dòng một: biểu thức `^\s*` nhiều dòng chạy bậc hai theo số dòng trống.
    for (const line of earlier.split('\n')) {
        const match = ASSIGNMENT.exec(line);
        if (match !== null) items.push({ name: match[1]!, detail: '', kind: 'local' });
    }

    return items;
}

export function signatureOf(signature: (typeof REFERENCE)[number]): string {
    const parameters = signature.parameters
        .map(
            (parameter) =>
                `${parameter.name}${parameter.optional === true ? '?' : ''}: ${typeName(parameter.type)}`,
        )
        .join(', ');
    return `(${parameters}) → ${typeName(signature.returns)}`;
}

/** Khớp đầu tên lên trước, khớp giữa tên vẫn hiện cho người chỉ nhớ một phần. */
function rank(items: readonly CompletionItem[], prefix: string): CompletionItem[] {
    const needle = prefix.toLowerCase();

    return items
        .map((item) => ({ item, at: item.name.toLowerCase().indexOf(needle) }))
        .filter((scored) => scored.at !== -1)
        .sort(
            (left, right) =>
                left.at - right.at ||
                left.item.name.length - right.item.name.length ||
                left.item.name.localeCompare(right.item.name),
        )
        .slice(0, MAX_ITEMS)
        .map((scored) => scored.item);
}

export function completionsAt(
    source: string,
    caret: number,
    known: KnownNames | null,
): CompletionResult {
    const word = wordAt(source, caret);
    if (word === null || inLiteral(source, word.from)) return EMPTY;

    const candidates: CompletionItem[] = [
        ...REFERENCE.map((signature) => ({
            name: signature.name,
            detail: signatureOf(signature),
            kind: 'function' as const,
        })),
        ...SERIES_NAMES.map((name) => ({ name, detail: 'series', kind: 'series' as const })),
        ...declaredNames(source, caret, known),
    ];

    // Một tên một mục: tên vừa là input vừa được gán chỉ hiện một lần.
    const unique = new Map<string, CompletionItem>();
    for (const item of candidates) if (!unique.has(item.name)) unique.set(item.name, item);

    const to = caret + /^\w*/u.exec(source.slice(caret))![0].length;
    return { items: rank([...unique.values()], word.text), from: word.from, to };
}
