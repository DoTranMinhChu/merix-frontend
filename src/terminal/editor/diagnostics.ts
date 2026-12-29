import { editorVi, type EditorKey, type EditorT } from '../i18n/editor';

/**
 * Các mã mà `name` có thể là tên trong công thức. Ở lỗi kiểu và lỗi số đối số (và vài mã khác),
 * `name` là câu tiếng Anh hay tên kiểu, nên không chèn vào câu dịch.
 */
const NAMED = new Set(['FL2001', 'FL2002', 'FL2005', 'FL3003', 'FL3007', 'FL3008', 'FL3009']);

/** Câu báo lỗi theo ngôn ngữ của người đọc, dựng từ mã chứ không từ `message` tiếng Anh. */
export function diagnosticText(d: { code: string; name?: string }, t: EditorT): string {
    const key = `diag.${d.code}`;
    if (!(key in editorVi)) return t('diag.unknown', { code: d.code });

    const name =
        d.name !== undefined && NAMED.has(d.code) && /^[A-Za-z_]\w*$/.test(d.name)
            ? `: ${d.name}`
            : '';
    return `${t(key as EditorKey)}${name}.`;
}
