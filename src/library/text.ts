/** Kiểm chữ trước khi đăng, cùng luật với `validate.rs` của backend. */
import { KEYWORDS } from '@merix/formula';

// Hai bảng và luật của `hasHidden` chép từ `has_hidden` (`kernel/src/text.rs`): sửa thì sửa cả hai.
const HIDDEN =
    /\u{34f}|[\u{fe00}-\u{fe0e}]|[\p{Cc}\u{ad}\u{61c}\u{70f}\u{115f}\u{1160}\u{17b4}\u{17b5}\u{180b}-\u{180f}\u{200b}\u{200c}\u{200e}\u{200f}\u{2028}-\u{202e}\u{2060}-\u{206f}\u{2800}\u{3164}\u{feff}\u{ffa0}\u{fff0}-\u{fffb}\u{13430}-\u{1343f}\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\u{e0000}-\u{e0fff}]/u;
const EMOJI =
    /[\u{a9}\u{ae}\u{203c}\u{2049}\u{2122}\u{2139}\u{2190}-\u{27ff}\u{2900}-\u{2bff}\u{3030}\u{303d}\u{3297}\u{3299}\u{1f000}-\u{1faff}]/u;
const JOINER = '\u{200d}';
const EMOJI_STYLE = '\u{fe0f}';
const KEYCAP = '\u{20e3}';
const SLUG = /^[a-z][a-z0-9_]{2,39}$/;
const RESERVED = new Set(['as', 'true', 'false', 'new', 'library']);

/**
 * Có ký tự điều khiển, đổi chiều chữ hay không nhìn thấy. U+200D chỉ được nằm giữa hai emoji;
 * U+FE0F phải ngay sau một emoji, hay giữa một phím và khung phím U+20E3.
 *
 * `allowNewline`: mô tả, ghi chú, mã nguồn được có `\n`, `\t` (`\r\n` đổi thành `\n` trước).
 */
export function hasHidden(text: string, allowNewline: boolean): boolean {
    const chars = [...(allowNewline ? text.replace(/\r\n/g, '\n') : text)];
    return chars.some((c, i) => {
        const before = chars[i - 1] ?? '';
        const after = chars[i + 1] ?? '';
        if (c === '\n' || c === '\t') return !allowNewline;
        if (c === JOINER)
            return !(EMOJI.test(before) || before === EMOJI_STYLE) || !EMOJI.test(after);
        if (c === EMOJI_STYLE)
            return !(EMOJI.test(before) || (/[0-9#*]/.test(before) && after === KEYCAP));
        return HIDDEN.test(c);
    });
}

export function slugError(slug: string): 'SLUG_INVALID' | 'SLUG_RESERVED' | null {
    if (!SLUG.test(slug)) return 'SLUG_INVALID';
    return KEYWORDS.has(slug) || RESERVED.has(slug) || slug.startsWith('merix')
        ? 'SLUG_RESERVED'
        : null;
}

/** Bản vá kế tiếp của `x.y.z`; mỗi số tối đa 9999 nên tràn thì nhớ sang số trước. */
export function nextVersion(v: string): string {
    let [major, minor, patch] = v.split('.').map(Number) as [number, number, number];
    patch += 1;
    if (patch > 9999) [minor, patch] = [minor + 1, 0];
    if (minor > 9999) [major, minor] = [major + 1, 0];
    return `${major}.${minor}.${patch}`;
}
