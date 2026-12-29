import { editorVi, type EditorKey, type EditorT } from '../i18n/editor';

/**
 * Các mã mà `name` có thể là chữ của tác giả hay ký hiệu đang thiếu. Ở FL3001, FL3002, FL3004 và
 * FL3006 nó là câu tiếng Anh; các mã còn lại không có `name`.
 */
const NAMED = new Set([
    'FL1001',
    'FL1003',
    'FL2001',
    'FL2002',
    'FL2003',
    'FL2005',
    'FL3003',
    'FL3005',
    'FL3007',
    'FL3008',
    'FL3009',
]);

/** FL3005 khi gọi một biểu thức thì `name` là tên kiểu, không phải chữ của tác giả. */
const TYPE_NAMES = new Set([
    'series',
    'number',
    'int',
    'bool',
    'string',
    'void',
    'unknown',
    'module',
    'function',
    'colorSeries',
]);

const MAX_SHOWN = 40;

/** Ký tự không nhìn thấy, đảo chiều chữ, khoảng trắng lạ và dấu rời đứng một mình. */
const UNSAFE = /^\p{M}|(?! )[\p{C}\p{Z}]/gu;

/** Phần chép được vào câu dịch, hay `null` khi `name` là một cụm tiếng Anh. */
function shown(name: string): string | null {
    let text = name;
    // Ngoặc kép là do `JSON.stringify` của bộ biên dịch; câu dịch tự đặt ngoặc của mình.
    if (/^".+"$/s.test(name)) {
        try {
            text = String(JSON.parse(name));
        } catch {
            // Không phải JSON: giữ nguyên.
        }
    } else if (/\s/.test(name)) {
        return null;
    }

    const chars = [...text];
    if (chars.length > MAX_SHOWN) text = `${chars.slice(0, MAX_SHOWN).join('')}…`;
    return text.replace(
        UNSAFE,
        (char) => `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`,
    );
}

/** Câu báo lỗi theo ngôn ngữ của người đọc, dựng từ mã chứ không từ `message` tiếng Anh. */
export function diagnosticText(d: { code: string; name?: string }, t: EditorT): string {
    const key = `diag.${d.code}`;
    if (!(key in editorVi)) return t('diag.unknown', { code: d.code });

    const usable =
        d.name !== undefined &&
        NAMED.has(d.code) &&
        !(d.code === 'FL3005' && TYPE_NAMES.has(d.name));
    const name = usable ? shown(d.name!) : null;
    return `${t(key as EditorKey)}${name === null ? '' : `: “${name}”`}.`;
}
