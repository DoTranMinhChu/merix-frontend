import type { Page } from '@playwright/test';

/**
 * Phần tử thấy được trong `root` tràn ngang khung nhìn, hay khung cuộn phải cuộn ngang; trả mô tả ngắn
 * của từng cái. `scrollWidth` của trang không đủ: `.chart-main` cắt phần tràn (`overflow: clip`).
 */
export function horizontalOverflow(page: Page, root: string): Promise<string[]> {
    return page.evaluate((sel) => {
        const width = document.documentElement.clientWidth;
        const name = (el: Element) => `${el.tagName.toLowerCase()}.${el.className}`;
        const bad: string[] = [];
        for (const el of document.querySelectorAll(`${sel}, ${sel} *`)) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const scrolls = ['auto', 'scroll'].includes(getComputedStyle(el).overflowX);
            if (scrolls && el.scrollWidth > el.clientWidth + 1) bad.push(`scrolls ${name(el)}`);
            // Trong một khung cuộn hay khung cắt của chính `root` thì không phải tràn. Khung cắt bên ngoài `root`
            // không tính: nó chính là thứ giấu lỗi.
            let inside = false;
            for (let p = el.parentElement; p && !inside; p = p.parentElement) {
                inside = ['auto', 'scroll', 'hidden', 'clip'].includes(
                    getComputedStyle(p).overflowX,
                );
                if (p.matches(sel)) break;
            }
            if (el.matches(sel)) inside = false;
            if (!inside && (r.left < -0.5 || r.right > width + 0.5)) bad.push(name(el));
        }
        return bad;
    }, root);
}

export const frameText = (page: Page, root = 'body') =>
    page.evaluate((sel) => {
        const copy = document.querySelector(sel)!.cloneNode(true) as HTMLElement;
        // Chữ của tác giả, và tên ngôn ngữ kia (luôn viết bằng tiếng của nó).
        for (const el of copy.querySelectorAll('script, bdi, .lib-text, [lang="vi"]')) el.remove();
        return copy.textContent;
    }, root);
