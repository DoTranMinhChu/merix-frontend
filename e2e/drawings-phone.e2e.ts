import { expect, test, type Page } from '@playwright/test';
import { horizontalOverflow } from './overflow';

// Hình vẽ trên điện thoại (project `phone`: 390×844, cảm ứng). Chỉ đọc DOM và `localStorage`.

const KEY = 'merix.drawings.FPT';

const stored = (page: Page) =>
    page.evaluate((key) => {
        const raw = localStorage.getItem(key);
        return raw === null ? [] : (JSON.parse(raw).drawings as { kind: string }[]);
    }, KEY);

/** Mở trang, chờ ô sẵn sàng, bấm nút bút; bảng công cụ mở và đã dùng được. */
async function openPalette(page: Page) {
    await page.locator('.draw-fab').tap();
    const drawer = page.getByRole('dialog', { name: 'Công cụ vẽ' });
    await expect(drawer).toBeVisible();
    const tool = drawer.locator('.palette-tool', { hasText: /^Đường ngang$/ }).first();
    await expect(tool).toBeEnabled();
    return { drawer, tool };
}

test.beforeEach(async ({ page }) => {
    await page.goto('/chart/FPT');
    await expect(page.locator('[data-slot][data-ready="true"]')).toHaveCount(1);
});

test('pencil, palette, chip', async ({ page }) => {
    const chip = page.locator('.drawing-chip');
    const stop = page.getByRole('button', { name: 'Thôi vẽ' });

    // Cầm công cụ rồi thôi: dải hiện rồi mất, không vẽ gì.
    let { tool } = await openPalette(page);
    await tool.tap();
    await expect(chip).toContainText('Đang vẽ: Đường ngang');
    await stop.tap();
    await expect(chip).toHaveCount(0);

    // Cầm lại và chạm biểu đồ: một đường ngang được lưu, công cụ được đặt xuống.
    ({ tool } = await openPalette(page));
    await tool.tap();
    await expect(chip).toContainText('Đang vẽ: Đường ngang');
    const box = (await page.locator('[data-slot] .chart-host').boundingBox())!;
    await page.touchscreen.tap(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await expect.poll(async () => (await stored(page)).map((d) => d.kind)).toEqual(['horizontal']);
    await expect(chip).toHaveCount(0);
});

test('no horizontal scroll', async ({ page }) => {
    await openPalette(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        390,
    );
    // Trang không cuộn ngang được vì `.chart-main` cắt phần tràn: soi từng phần tử của ngăn.
    expect(await horizontalOverflow(page, '.more-drawer')).toEqual([]);
});

test('eraser, lock all and hide all from the palette', async ({ page }) => {
    const box = (await page.locator('[data-slot] .chart-host').boundingBox())!;
    const centre = { x: box.x + box.width * 0.5, y: box.y + box.height * 0.5 };
    // Một đường ngang giữa biểu đồ.
    let { drawer, tool } = await openPalette(page);
    await tool.tap();
    await page.touchscreen.tap(centre.x, centre.y);
    await expect.poll(async () => (await stored(page)).length).toBe(1);

    // Khoá hết rồi mở lại: hai lần ghi, hình vẫn còn.
    ({ drawer } = await openPalette(page));
    const lockAll = drawer.getByRole('button', { name: 'Khoá mọi hình vẽ' });
    await lockAll.tap();
    await expect(lockAll).toHaveAttribute('aria-pressed', 'true');
    await lockAll.tap();
    await expect(lockAll).toHaveAttribute('aria-pressed', 'false');
    const hideAll = drawer.getByRole('button', { name: 'Ẩn mọi hình vẽ' });
    await expect(hideAll).toBeEnabled();

    // Tẩy: ngăn đóng, dải "Đang tẩy" hiện; chạm lên đường ngang thì nó mất.
    await drawer.getByRole('button', { name: 'Tẩy' }).tap();
    await expect(page.locator('.drawing-chip')).toContainText('Đang tẩy');
    await page.touchscreen.tap(centre.x, centre.y);
    await expect.poll(async () => (await stored(page)).length).toBe(0);
    await page.getByRole('button', { name: 'Thôi tẩy' }).tap();
    await expect(page.locator('.drawing-chip')).toHaveCount(0);
});
