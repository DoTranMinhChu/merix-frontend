import { expect, test, type Page } from '@playwright/test';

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
});
