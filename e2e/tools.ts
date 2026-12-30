import { expect, type Locator, type Page } from '@playwright/test';
import { alertsT } from '../src/terminal/i18n/alerts';
import { scanT } from '../src/terminal/i18n/scan';
import { testerT } from '../src/terminal/i18n/tester';
import type { ScanStatus } from '../src/tools/types';
import { tt } from './account';

// Helper chung của các spec lọc mã, kiểm thử và cảnh báo.

/** Chữ của ba bảng (nạp chậm trên trang). */
export const st = scanT('vi');
export const te = testerT('vi');
export const al = alertsT('vi');

/** Lượt lọc đầu sau khi có giá mới phải đọc giá của cả thị trường. */
export const SCANNED = { timeout: 90_000 };

/** Mở "Điều kiện của tôi" của trang Lọc mã. */
export async function openScan(page: Page, path = '/scan?c=mine'): Promise<void> {
    await page.goto(path);
    await expect(scanPanel(page)).toBeVisible();
}

/** Mở kiểm thử từ menu "Thao tác khác", rồi chờ bảng vẽ xong. */
export async function openTester(page: Page): Promise<void> {
    await page
        .locator('.top-bar')
        .getByRole('button', { name: tt('toolbar.more') })
        .click();
    await page.getByRole('menuitem', { name: tt('panel.tab.tester'), exact: true }).click();
    await expect(testerPanel(page)).toBeVisible();
}

export const scanPanel = (page: Page) => page.locator('section.scan');
export const testerPanel = (page: Page) => page.locator('section.tester');
export const alertsPanel = (page: Page) => page.locator('section.alerts-panel');

const button = (root: Locator, name: string) => root.getByRole('button', { name, exact: true });
/** Mở một phần gập của bảng lọc nếu nó đang đóng: cài đặt, hay tìm và tải về. */
export const unfold = (page: Page, part: '.scan-side' | '.scan-more-tools') =>
    scanPanel(page)
        .locator(part)
        .evaluate((el) => void ((el as HTMLDetailsElement).open = true));

/** Bấm "Lọc mọi mã" và trả câu trả lời của lượt đó: của POST khi trúng bộ đệm, của lần hỏi cuối khi không. */
export async function runScan(page: Page): Promise<{ status: ScanStatus; asked: number }> {
    let asked = 0;
    let last: ScanStatus | null = null;
    const read = async (response: { url(): string; ok(): boolean; json(): Promise<unknown> }) => {
        if (!/\/api\/tools\/scans/.test(response.url()) || !response.ok()) return;
        asked += 1;
        last = (await response.json().catch(() => null)) as ScanStatus | null;
    };
    page.on('response', read);
    await unfold(page, '.scan-side');
    await button(scanPanel(page), st('scan.run')).click();
    await expect.poll(() => last?.state, SCANNED).toMatch(/DONE|FAILED/);
    page.off('response', read);
    return { status: last!, asked };
}

/** Các ô của bảng kết quả đang hiện, theo dòng; ô đầu là mã. */
export const scanRows = (page: Page): Promise<string[][]> =>
    scanPanel(page)
        .locator('.scan-table tbody tr')
        .evaluateAll((rows) =>
            rows.map((row) => [...row.children].map((cell) => cell.textContent!.trim())),
        );

/** Số như trang viết (`1,234.5`, `−2.5%`) thành số. */
export const viNumber = (text: string): number =>
    Number(text.replace(/[,%+\s]/g, '').replace('\u2212', '-'));

/** Công thức mua bán theo hai đường trung bình; `title` để phân biệt các bài đăng. */
export const crossFormula = (title: string) =>
    `indicator("${title}", overlay = true)\n` +
    'input fast = int(10, title = "Nhanh", min = 2, max = 60)\n' +
    'input slow = int(30, title = "Chậm", min = 5, max = 200)\n' +
    'a = ema(close, fast)\nb = ema(close, slow)\n' +
    'plot(a, title = "Nhanh")\n' +
    'buy(crossover(a, b))\nsell(crossunder(a, b))\n';

/** Mọi đường dẫn tới một trường trong câu trả lời (`rows[].symbol`): để so với danh sách được phép. */
export function fieldPaths(value: unknown, at = ''): string[] {
    if (Array.isArray(value))
        return [...new Set(value.flatMap((each) => fieldPaths(each, `${at}[]`)))];
    if (value === null || typeof value !== 'object') return [at];
    return [
        ...new Set(
            Object.entries(value).flatMap(([key, each]) =>
                fieldPaths(each, at ? `${at}.${key}` : key),
            ),
        ),
    ].sort();
}
