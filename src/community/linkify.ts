/**
 * Tìm địa chỉ web trong chữ của người dùng (kế hoạch 5a, quyết định 2). Chỉ dùng ở máy chủ, qua
 * `RichText.astro`. Chữ hiện ra luôn là đúng địa chỉ sẽ mở.
 */
export type Segment = { text: string } | { text: string; href: string };

const CANDIDATE = /(?<![\p{L}\p{N}])https?:\/\/[^\s<>"]+/giu;
/**
 * Tên miền chữ thường gồm chữ cái không dấu và số, đuôi chỉ gồm chữ cái; ngay sau nó là đường dẫn hay
 * hết. Vì thế địa chỉ IP, cổng, `user@`, `xn--`, chữ ngoài ASCII và `\` đều trượt.
 */
const SAFE = /^https?:\/\/(?:(?!xn--)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?:[/?#]|$)/i;
/** Ký tự không nhìn thấy hay đổi chiều chữ: địa chỉ có nó không phải thứ người đọc thấy. */
const HIDDEN = /[\p{C}\p{Default_Ignorable_Code_Point}]/u;
const CLOSING = new Set('.,;:!?\'"’”»…)]}');
const PAIRS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

/** Độ dài địa chỉ sau khi bỏ dấu câu ở cuối; ngoặc đóng có cặp trong địa chỉ thì giữ. */
function trimmed(url: string): number {
    const count: Record<string, number> = {};
    for (const c of url) count[c] = (count[c] ?? 0) + 1;
    let end = url.length;
    for (; end > 0 && CLOSING.has(url[end - 1]!); end--) {
        const last = url[end - 1]!;
        const open = PAIRS[last];
        if (open && count[last]! <= (count[open] ?? 0)) break;
        count[last]!--;
    }
    return end;
}

/** Nối `text` của mọi đoạn lại thì ra đúng `body`. */
export function linkify(body: string): Segment[] {
    // Ký tự đảo chiều đứng ngoài địa chỉ vẫn làm địa chỉ đọc thành một trang khác.
    if (/\p{Bidi_Control}/u.test(body)) return [{ text: body }];
    const segments: Segment[] = [];
    let done = 0;
    for (const match of body.matchAll(CANDIDATE)) {
        const url = match[0].slice(0, trimmed(match[0]));
        if (!SAFE.test(url) || HIDDEN.test(match[0])) continue;
        if (match.index > done) segments.push({ text: body.slice(done, match.index) });
        segments.push({ text: url, href: url });
        done = match.index + url.length;
    }
    if (done < body.length || !segments.length) segments.push({ text: body.slice(done) });
    return segments;
}
