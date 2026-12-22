import { expect, test } from '@playwright/test';

test('asset chart renders', async ({ page }) => {
    await page.goto('/asset/FPT');
    await expect(page.locator('#candle-body canvas').first()).toBeVisible();
    await expect(page.locator('#candle-status')).toHaveText('');
});

test('loads older history when the chart is dragged right', async ({ page, isMobile }) => {
    test.skip(isMobile, 'kéo chuột chỉ kiểm trên desktop');
    const urls: string[] = [];
    page.on('request', (r) => {
        if (r.url().includes('kind=bars')) urls.push(r.url());
    });
    await page.goto('/asset/FPT');
    // Khoảng "Tất cả" để dữ liệu trang đầu phủ hết khung nhìn, kéo tới biên là phải tải trang cũ hơn.
    await page.locator('[data-chart="range"] [data-value="ALL"]').click();
    await expect(page.locator('#candle-body canvas').first()).toBeVisible();
    const box = (await page.locator('#candle-body').boundingBox())!;
    const y = box.y + box.height / 3;
    for (let i = 0; i < 6 && !urls.some((u) => u.includes('before=')); i++) {
        await page.mouse.move(box.x + 50, y);
        await page.mouse.down();
        await page.mouse.move(box.x + 650, y, { steps: 10 });
        await page.mouse.up();
        await page.waitForTimeout(400);
    }
    await expect.poll(() => urls.filter((u) => u.includes('before=')).length).toBeGreaterThan(0);
    expect(urls.length).toBeGreaterThanOrEqual(2);
});

test('timeframe week', async ({ page }) => {
    await page.goto('/asset/FPT');
    const week = page.locator('[data-chart="timeframe"] [data-value="1W"]');
    await week.click();
    await expect(week).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(week).toHaveAttribute('aria-pressed', 'true');
});

test('index has no ceiling line', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/asset/VNINDEX');
    await expect(page.locator('#candle-body canvas').first()).toBeVisible();
    expect(errors).toEqual([]);
});

test('phone fits the viewport', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'chỉ project phone');
    await page.goto('/asset/FPT');
    await expect(page.locator('#candle-body canvas').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        390,
    );
    const box = (await page.locator('#candle-body').boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(390);
});

test('indicator menu closes on Escape and outside click', async ({ page }) => {
    await page.goto('/asset/FPT');
    await expect(page.locator('#candle-body canvas').first()).toBeVisible();
    const menu = page.locator('details.ctb-menu');
    const summary = menu.locator('summary');
    await summary.click();
    await expect(menu).toHaveAttribute('open', '');
    await page.keyboard.press('Escape');
    await expect(menu).not.toHaveAttribute('open');
    await expect(summary).toBeFocused();
    await summary.click();
    await expect(menu).toHaveAttribute('open', '');
    await page.locator('#candle-body').click();
    await expect(menu).not.toHaveAttribute('open');
});

test('asset page keeps its quick menu', async ({ page }) => {
    const browserChunks: string[] = [];
    page.on('request', (r) => {
        if (r.url().includes('IndicatorBrowser')) browserChunks.push(r.url());
    });
    await page.goto('/asset/FPT');
    await expect(page.locator('#candle-body canvas').first()).toBeVisible();
    const menu = page.locator('details.ctb-menu');
    await menu.locator('summary').click();
    const boxes = menu.getByRole('checkbox');
    await expect(boxes).toHaveCount(7);
    await menu.getByRole('checkbox', { name: 'MA50' }).check();
    const quick = await page.evaluate(
        () => JSON.parse(localStorage.getItem('merix.assetChart')!).quick as string[],
    );
    expect(quick).toContain('ma50');
    // Phím mở trình duyệt chỉ báo của terminal: ở đây không được tải hay mở gì. Lần mở nhầm gọi
    // `import()` ngay khi dựng, nên sau hai khung hình request đã đi.
    await page.locator('#candle-body').click();
    await page.keyboard.press('Alt+I');
    await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    expect(browserChunks).toEqual([]);
    await expect(page.locator('.indicator-browser')).toHaveCount(0);
});

test('no drawing tools on the asset page', async ({ page }) => {
    await page.goto('/asset/FPT');
    await expect(page.locator('#candle-body canvas').first()).toBeVisible();
    await expect(page.locator('.drawing-rail')).toHaveCount(0);
    const box = (await page.locator('#candle-body').boundingBox())!;
    const y = box.y + box.height / 2;
    // Phím vẽ đường xu hướng của terminal: có công cụ vẽ thì cú bấm và kéo dưới đây sẽ vẽ và ghi khoá.
    await page.keyboard.press('Alt+T');
    await page.mouse.click(box.x + box.width * 0.3, y);
    await page.mouse.move(box.x + box.width * 0.3, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.7, y, { steps: 5 });
    await page.mouse.up();
    const keys = await page.evaluate(() =>
        Object.keys(localStorage).filter((k) => k.startsWith('merix.drawings')),
    );
    expect(keys).toEqual([]);
});

test('open full chart link', async ({ page }) => {
    await page.goto('/asset/FPT');
    await page.locator('a.ctb-full').click();
    await expect(page).toHaveURL(/\/chart\/FPT$/);
    await expect(page.locator('[data-slot][data-ready="true"]')).toHaveCount(1);
});
