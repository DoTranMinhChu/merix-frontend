/** Kiểm chữ trước khi đăng, cùng luật với `validate.rs` của backend. */
import { KEYWORDS } from '@merix/formula';

// Ký tự điều khiển và ký tự đảo chiều, độ rộng bằng 0, BOM.
const HIDDEN = /[\p{Cc}\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/u;
const SLUG = /^[a-z][a-z0-9_]{2,39}$/;
const RESERVED = new Set(['as', 'true', 'false', 'new', 'library']);

/** `allowNewline`: mô tả, ghi chú, mã nguồn được có `\n`, `\t` (`\r\n` đổi thành `\n` trước). */
export function hasHidden(text: string, allowNewline: boolean): boolean {
    return HIDDEN.test(allowNewline ? text.replace(/\r\n/g, '\n').replace(/[\n\t]/g, '') : text);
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
