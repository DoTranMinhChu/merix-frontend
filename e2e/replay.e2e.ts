import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
    cell,
    colourPixels,
    csvDates,
    dataRow,
    hover,
    legendDate,
    open,
    plot,
    rgbOf,
    seed,
    visibleCsv,
    workspace,
} from './chart';

// Phát lại (project `desktop`). Dựa trên broker_intelligence `e2e/replay.e2e.ts` (`750b1eb`); viết
// lại cho MERIX: chỉ số nến đọc ở thanh phát lại, nến con trỏ ở cửa sổ dữ liệu, chú giải và CSV.

/** Mọi ngày phiên của mã (cũ trước), lần theo `nextBefore`. */
async function allDays(request: APIRequestContext, symbol: string): Promise<string[]> {
    const pages: string[][] = [];
    let before: string | null = null;
    for (let n = 0; n < 50; n++) {
        const query: string = before === null ? '' : `&before=${before}`;
        const body = (await (
            await request.get(`/api/market?kind=bars&symbol=${symbol}&limit=2000${query}`)
        ).json()) as { bars: { date: string }[]; nextBefore: string | null };
        pages.unshift(body.bars.map((b) => b.date));
        if (body.nextBefore === null) break;
        before = body.nextBefore;
    }
    return pages.flat();
}

const bar = (page: Page) => cell(page).locator('.replay-bar');
const position = (page: Page) =>
    bar(page)
        .getByRole('slider', { name: 'Vị trí phát lại' })
        .evaluate((el) => Number((el as HTMLInputElement).value));
const iso = (vi: string) => vi.split('/').reverse().join('-');

/** Bấm phải lên khung giá chính ở `fx` rồi chọn "Phát lại từ đây". */
async function replayFrom(page: Page, fx: number) {
    const box = await plot(page);
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * 0.4, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Phát lại từ đây' }).click();
    await expect(bar(page)).toBeVisible();
}

/** Mở ô ở mốc "Tất cả" và chờ hết lịch sử (chỉ số nến khi ấy là chỉ số trong cả lịch sử). */
async function openAll(page: Page, indicators: unknown[] = []) {
    let last = false;
    page.on('response', async (res) => {
        if (!res.url().includes('kind=bars') || !res.ok()) return;
        const body = (await res.json().catch(() => null)) as { nextBefore: string | null } | null;
        if (body?.nextBefore === null) last = true;
    });
    await seed(page, { 'merix.workspace': workspace({ range: 'ALL', indicators }) });
    await open(page);
    await expect.poll(() => last, { timeout: 30_000 }).toBe(true);
    await page.waitForLoadState('networkidle');
}

test('replay from the context menu starts on the picked bar', async ({ page, request }) => {
    const days = await allDays(request, 'FPT');
    await openAll(page);
    await page.keyboard.press('Alt+D');
    await expect(page.locator('.data-window')).toBeVisible();
    await hover(page, 0.6);
    const picked = (await dataRow(page, 'Thời gian').textContent())!;
    const index = days.indexOf(iso(picked));
    expect(index).toBeGreaterThan(0);
    await replayFrom(page, 0.6);
    // Số nến trên biểu đồ là chỉ số đã chọn cộng 1; tổng là cả lịch sử.
    await expect.poll(() => position(page)).toBe(index + 1);
    await expect(bar(page).locator('.replay-position')).toHaveText(
        `Nến ${(index + 1).toLocaleString('vi-VN')} trên ${days.length.toLocaleString('vi-VN')}`,
    );
    expect(csvDates(await visibleCsv(page)).at(-1)).toBe(iso(picked));
    // Con trỏ chuột rời biểu đồ: chú giải đọc nến con trỏ phát lại, không phải nến mới nhất.
    await page.mouse.move(5, 5);
    await expect(legendDate(page)).toHaveText(picked.slice(0, 5));
});

test('ten times speed moves about ten bars a second', async ({ page }) => {
    await seed(page, { 'merix.workspace': workspace({}) });
    await open(page);
    await replayFrom(page, 0.3);
    await bar(page).getByLabel('Tốc độ phát lại').selectOption('10');
    const start = await position(page);
    await bar(page).getByRole('button', { name: 'Chạy' }).click();
    await page.waitForTimeout(1000);
    await bar(page).getByRole('button', { name: 'Tạm dừng' }).click();
    const moved = (await position(page)) - start;
    test.info().annotations.push({ type: 'bars-in-1s-at-10x', description: String(moved) });
    expect(moved).toBeGreaterThanOrEqual(6);
    expect(moved).toBeLessThanOrEqual(14);
});

test('stopping gives back the latest session', async ({ page, request }) => {
    const days = await allDays(request, 'FPT');
    const latest = days.at(-1)!;
    await seed(page, { 'merix.workspace': workspace({}) });
    await open(page);
    await replayFrom(page, 0.4);
    expect(csvDates(await visibleCsv(page)).at(-1)).not.toBe(latest);
    await bar(page).getByRole('button', { name: 'Thoát phát lại' }).click();
    await expect(bar(page)).toHaveCount(0);
    await page.mouse.move(5, 5);
    await expect(legendDate(page)).toHaveText(latest.slice(8, 10) + '/' + latest.slice(5, 7));
    await expect.poll(async () => csvDates(await visibleCsv(page)).at(-1)).toBe(latest);
});

test('changing the symbol stops the replay', async ({ page }) => {
    await seed(page, { 'merix.workspace': workspace({}) });
    await open(page);
    await replayFrom(page, 0.4);
    await page.locator('.top-bar .symbol-select').click();
    const input = page.locator('.symbol-popover').getByRole('combobox');
    await input.fill('HPG');
    await input.press('Enter');
    await expect(cell(page)).toHaveAttribute('data-symbol', 'HPG');
    await expect(bar(page)).toHaveCount(0);
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
});

test('VPVR counts only the bars up to the cursor', async ({ page }) => {
    await openAll(page, [{ id: 'vpvr:p1', defId: 'vpvr' }]);
    // Đường POC màu tím. FPT năm đầu giá thấp, khối lượng nhỏ; năm sau giá và khối lượng gấp bội.
    // Hồ sơ mà đọc cả nến sau con trỏ thì POC nằm ở giá tương lai, ngoài trục đã tự khớp theo nến
    // tới con trỏ, nên không còn điểm ảnh tím nào.
    const poc = rgbOf('#D946EF');
    await replayFrom(page, 0.2);
    await expect.poll(() => colourPixels(page, poc)).toBeGreaterThan(50);
});
