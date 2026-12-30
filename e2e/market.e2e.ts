import { expect, test, type Page } from '@playwright/test';

// Trang Thị trường. Cần máy chủ có `/api/v1/market-board`; chạy ở cả hai project, riêng bấm tiêu đề
// cột, bảng ngành và sao chỉ có trên máy tính.

const board = (page: Page) => page.locator('#board');
/** Dòng ngoài ngành hay thẻ của địa chỉ có sẵn trong HTML nhưng ẩn. */
const rows = (page: Page) => page.locator('.board-table tbody tr:not([hidden])');
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
/** Phần trăm hôm nay (hay cột khác) của mọi dòng đang hiện. */
const column = (page: Page, n: number) =>
    page
        .locator(`.board-table tbody tr td:nth-child(${n})`)
        .evaluateAll((cells) =>
            cells.map((c) => Number(c.textContent!.replace('\u2212', '-').replace(/[^\d.-]/g, ''))),
        );
const sorted = (list: number[], way: 1 | -1) => [...list].sort((a, b) => way * (a - b));
const wide = (page: Page) => page.viewportSize()!.width >= 1024;

test('the page stands still while the board scrolls', async ({ page }) => {
    const sizes = wide(page)
        ? [
              [1366, 768],
              [1440, 900],
              [1200, 800],
              [1100, 768],
              [1024, 600],
          ]
        : [[390, 844]];
    for (const [width, height] of sizes) {
        await page.setViewportSize({ width: width!, height: height! });
        await page.goto('/');
        await expect(rows(page).first()).toBeVisible();
        const cut = await page
            .locator('.strip > *')
            .evaluateAll(
                (parts) => parts.filter((p) => p.getBoundingClientRect().right > innerWidth).length,
            );
        expect(cut, `strip at ${width}`).toBe(0);
        await board(page).hover();
        await page.mouse.wheel(0, 900);
        await expect.poll(() => board(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(300);
        const still = await page.evaluate(() => {
            const root = document.scrollingElement!;
            root.scrollTo(200, 200);
            return [root.scrollTop, root.scrollLeft];
        });
        expect(still, `${width}x${height}`).toEqual([0, 0]);
    }
});

test('the session date is on the screen at every width', async ({ page }) => {
    const sizes = wide(page) ? [1440, 1101, 1100, 1024, 768] : [390];
    await page.goto('/');
    const date = page.getByText(/Phiên \d\d\/\d\d\/\d{4}/).filter({ visible: true });
    for (const width of sizes) {
        await page.setViewportSize({ width, height: 800 });
        await expect(date, `at ${width}`).toHaveCount(1);
    }
});

test('Page Down moves the board before anything is clicked', async ({ page }) => {
    test.skip(!wide(page), 'the phone has no keyboard');
    await page.goto('/');
    await expect(rows(page).first()).toBeVisible();
    await page.keyboard.press('PageDown');
    await expect.poll(() => board(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(300);
});

test('the search box starts with the most traded stocks and finds names without accents', async ({
    page,
}) => {
    await page.goto('/');
    const first = await rows(page).locator('th').allTextContents();
    const options = page.getByRole('option');
    await page.locator('#global-search').click();
    await expect(options.locator('b')).toHaveText(first.slice(0, 8));
    await page.locator('#global-search').fill('ngan hang');
    await expect(options.first()).toContainText('Ngân hàng');
    await expect(options).toHaveCount(8);
});

test('each tab keeps its own stocks in its own order', async ({ page }) => {
    await page.goto('/');
    const all = await rows(page).count();
    expect(all).toBeGreaterThan(100);
    await tab(page, 'Tăng mạnh').click();
    const up = await column(page, 5);
    expect(up.length).toBeLessThan(all);
    expect(Math.min(...up)).toBeGreaterThanOrEqual(0);
    expect(up).toEqual(sorted(up, -1));
    // Mũi tên chuyển thẻ như mọi dãy thẻ.
    await tab(page, 'Tăng mạnh').press('ArrowRight');
    await expect(tab(page, 'Giảm mạnh')).toBeFocused();
    await expect(tab(page, 'Giảm mạnh')).toHaveAttribute('aria-selected', 'true');
    const down = await column(page, 5);
    expect(down).toEqual(sorted(down, 1));
    await tab(page, 'Giao dịch nhiều').click();
    await expect(rows(page)).toHaveCount(all);
});

test('a header sorts, and again turns it round', async ({ page }) => {
    test.skip(!wide(page), 'the phone has no column headers');
    await page.goto('/');
    const head = page.getByRole('columnheader', { name: 'Khả năng tăng' });
    await head.getByRole('button').click();
    await expect(head).toHaveAttribute('aria-sort', 'descending');
    const known = async () =>
        (await page.locator('.board-table td:nth-child(6)').allTextContents()).map((s) =>
            s === '–' ? null : parseInt(s, 10),
        );
    for (const way of [-1, 1] as const) {
        const list = await known();
        const numbers = list.filter((n) => n !== null);
        // Mã không có dự báo nằm cuối ở cả hai chiều.
        expect(list.slice(0, numbers.length)).toEqual(sorted(numbers, way));
        await head.getByRole('button').click();
    }
});

test('a sector filters the board from the table, the picker and the address', async ({ page }) => {
    test.skip(!wide(page), 'the phone has no sector table');
    await page.goto('/');
    const all = await rows(page).count();
    const bank = page.getByRole('button', { name: 'Ngân hàng', exact: true });
    await bank.click();
    await expect(bank).toHaveAttribute('aria-pressed', 'true');
    const banks = await rows(page).count();
    expect(banks).toBeLessThan(all);
    await expect(page.locator('#board-count')).toHaveText(
        `${banks} trong ${all} mã giao dịch nhiều nhất`,
    );
    await bank.click();
    await expect(rows(page)).toHaveCount(all);

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByLabel('Lọc theo ngành').selectOption({ label: 'Ngân hàng' });
    await expect(rows(page)).toHaveCount(banks);
    const code = await page.getByLabel('Lọc theo ngành').inputValue();
    await page.goto(`/?sector=${code}`);
    await expect(rows(page)).toHaveCount(banks);
    await expect(page.getByLabel('Lọc theo ngành')).toHaveValue(code);
});

test('the watch tab shows the open list, stars change it', async ({ page }) => {
    await page.goto('/?view=watchlist');
    await expect(page.locator('#board-empty')).toContainText('Bạn chưa theo dõi mã nào');
    const lists = {
        version: 1,
        lists: [
            { id: 'default', name: '', symbols: ['HPG'], sort: null },
            { id: 'w-1', name: 'Riêng', symbols: ['FPT', 'VNINDEX'], sort: null },
        ],
        active: 1,
        columns: null,
    };
    await page.evaluate((v) => localStorage.setItem('merix.watchlists', v), JSON.stringify(lists));
    await page.goto('/?view=watchlist');
    await expect(rows(page).locator('th')).toHaveText(['FPT']);
    // Chỉ số có thể nằm trong danh mục nhưng không có dòng trong bảng cổ phiếu.
    await expect(page.locator('#board-missing')).toContainText('VNINDEX');
    // Điện thoại không có ô đếm, nên tên danh mục nằm ở đầu bảng.
    await expect(page.locator(wide(page) ? '#board-count' : '#board-list')).toHaveText(
        '1 mã trong danh mục “Riêng”',
    );
    if (!wide(page)) return;

    await tab(page, 'Giao dịch nhiều').click();
    await page.locator('[data-star="VCB"]').click();
    await tab(page, 'Đang theo dõi').click();
    await expect(rows(page)).toHaveCount(2);
    await page.locator('[data-star="FPT"]').press('Enter');
    await expect(rows(page).locator('th')).toHaveText(['VCB']);
    await expect(page.locator('[data-star="VCB"]')).toBeFocused();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('merix.watchlists')!));
    expect(saved.lists[0].symbols).toEqual(['HPG']);
    expect(saved.lists[1].symbols).toEqual(['VNINDEX', 'VCB']);
});

test('Back returns to the same tab, sector, order and place', async ({ page }) => {
    await page.goto('/');
    await tab(page, 'Giảm mạnh').click();
    if (wide(page)) await page.locator('[data-sort="weekPct"]').click();
    const before = await rows(page).locator('th').allTextContents();
    await board(page).evaluate((el) => el.scrollTo(0, 640));
    const symbol = before[Math.floor((640 + 200) / (wide(page) ? 32 : 56))]!;
    // Cả dòng bấm được, không riêng chữ của mã.
    const row = page.locator(`tr[data-s="${symbol}"]`);
    await row.click({ position: { x: (await row.boundingBox())!.width - 40, y: 16 } });
    await expect(page).toHaveURL(new RegExp(`/asset/${symbol}$`));
    await page.goBack();
    await expect(tab(page, 'Giảm mạnh')).toHaveAttribute('aria-selected', 'true');
    expect(await rows(page).locator('th').allTextContents()).toEqual(before);
    await expect.poll(() => board(page).evaluate((el) => el.scrollTop)).toBe(640);
});
