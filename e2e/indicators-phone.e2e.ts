import { expect, type Page } from '@playwright/test';
import { DIACRITIC } from '../src/core/i18n/hardcoded';
import { fillSignIn, forgetAccounts, newAccount, test, tt } from './account';
import {
    codeBox,
    editor,
    et,
    hasNumber,
    legendRow,
    levelChoice,
    offsetFormula,
    publishByApi,
    publishPanel,
    saveAs,
    uniqueSlug,
    write,
} from './formulas';
import { horizontalOverflow } from './overflow';

// Chỉ báo của terminal trên điện thoại (project `phone`: 390×844, cảm ứng).

const cell = (page: Page) => page.locator('[data-slot="0"]');
const drawer = (page: Page) => page.locator('.more-drawer');
const scrollWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

/** Chữ của khung giao diện, để trang tiếng Anh không lẫn tiếng Việt. */
const frameText = (page: Page) =>
    page.evaluate(() => {
        const copy = document.body.cloneNode(true) as HTMLElement;
        // Tên và mô tả là chữ của tác giả; tên ngôn ngữ kia luôn viết bằng tiếng của nó.
        for (const el of copy.querySelectorAll('script, bdi, .lib-text, [lang="vi"]')) el.remove();
        return copy.textContent;
    });

test.afterAll(forgetAccounts);

const WITH_RSI = JSON.stringify({
    version: 2,
    layout: 'single',
    slots: [
        {
            symbol: 'FPT',
            indicators: [
                { id: 'volume:v', defId: 'volume' },
                { id: 'sma:s', defId: 'sma' },
                { id: 'rsi:r', defId: 'rsi' },
            ],
        },
    ],
});

async function open(page: Page, workspace?: string) {
    if (workspace)
        await page.addInitScript(
            (value) => localStorage.setItem('merix.workspace', value),
            workspace,
        );
    await page.goto('/chart/FPT');
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
}

/** Chú giải điện thoại mặc định thu gọn: mở ra rồi bấm bánh răng của RSI. */
async function openRsiSettings(page: Page) {
    await cell(page).locator('.legend-toggle').click();
    await cell(page).getByRole('button', { name: 'Cài đặt RSI 14' }).click();
    await expect(cell(page).locator('.indicator-settings.sheet')).toBeVisible();
}

test('indicators tab adds and closes', async ({ page }) => {
    await open(page);
    await page.locator('nav.mobile-tab-bar [data-tab="indicators"]').click();
    await expect(drawer(page).locator('.indicator-browser.panel')).toBeVisible();
    await drawer(page).getByRole('option', { name: /^RSI/ }).click();
    await expect(drawer(page)).toHaveCount(0);
    // Khối lượng và SMA 20 mặc định, cộng RSI.
    await expect(cell(page).locator('.legend-toggle')).toHaveText(/3 chỉ báo/);
});

test('settings as a sheet', async ({ page }) => {
    await open(page, WITH_RSI);
    await openRsiSettings(page);
    const sheet = cell(page).locator('.indicator-settings.sheet');
    await expect(sheet.getByRole('heading')).toContainText('RSI 14');
    const box = (await sheet.boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(390);
});

test('no horizontal scroll', async ({ page }) => {
    await open(page, WITH_RSI);
    await page.locator('nav.mobile-tab-bar [data-tab="indicators"]').click();
    await expect(drawer(page).locator('.indicator-browser.panel')).toBeVisible();
    expect(await scrollWidth(page)).toBeLessThanOrEqual(390);
    await page.goBack();
    await expect(drawer(page)).toHaveCount(0);
    await openRsiSettings(page);
    expect(await scrollWidth(page)).toBeLessThanOrEqual(390);
});

test('the formula drawer opens from More, takes typing and saves', async ({ page }) => {
    await open(page);
    await page.locator('nav.mobile-tab-bar [data-tab="more"]').click();
    await drawer(page)
        .getByRole('button', { name: et('editor.title') })
        .click();
    const code = codeBox(page);
    await expect(code).toBeVisible();
    await code.fill('');
    await code.pressSequentially(offsetFormula(1));
    await expect(editor(page).getByText(et('editor.noErrors'))).toBeVisible({ timeout: 15_000 });
    expect(await code.inputValue()).toBe(offsetFormula(1));
    await saveAs(page, 'Nháp điện thoại');
    expect(await scrollWidth(page)).toBeLessThanOrEqual(390);
    const box = (await editor(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);

    // Nháp ở thẻ "Của tôi" sau khi tải lại trang.
    await page.reload();
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
    await page.locator('nav.mobile-tab-bar [data-tab="indicators"]').click();
    await drawer(page)
        .getByRole('tab', { name: et('mine.tab') })
        .click();
    await expect(drawer(page).getByText('Nháp điện thoại')).toBeVisible();
});

test('the English library is English and does not scroll sideways', async ({ page }) => {
    await page.goto('/en/library');
    await expect(page.locator('main h1')).toBeVisible();
    expect(await scrollWidth(page)).toBeLessThanOrEqual(390);
    expect(await frameText(page)).not.toMatch(DIACRITIC);
});

test('at 360 px a hidden indicator is added, read and published without scrolling sideways', async ({
    page,
}) => {
    test.setTimeout(120_000);
    const author = await newAccount();
    const slug = uniqueSlug();
    const name = `Sóng ngầm ${slug}`;
    // Có trong thư viện: thêm nó từ ô tìm là việc của ca này.
    await publishByApi(author, offsetFormula(0), { slug, name }, undefined, 'PROTECTED');
    await page.setViewportSize({ width: 360, height: 740 });
    await open(page);
    await page.locator('nav.mobile-tab-bar [data-tab="indicators"]').click();
    await drawer(page)
        .getByRole('tab', { name: et('library.tab') })
        .click();
    await drawer(page).getByRole('combobox').fill(slug);
    const row = drawer(page).getByRole('option', { name });
    await expect(row).toContainText(tt('indicator.user.hidden'));
    expect(await horizontalOverflow(page, '.more-drawer')).toEqual([]);
    await row.click();
    await expect(drawer(page)).toHaveCount(0);
    await cell(page).locator('.legend-toggle').click();
    await hasNumber(page, name);
    await expect(
        legendRow(page, name).getByRole('img', { name: tt('indicator.user.hidden') }),
    ).toBeVisible();
    expect(await horizontalOverflow(page, '.legend-row')).toEqual([]);
    expect(await scrollWidth(page)).toBeLessThanOrEqual(360);

    await page.goto(`/en/indicator/${slug}`);
    await expect(page.locator('main h1')).toHaveText(name);
    expect(await frameText(page)).not.toMatch(DIACRITIC);
    expect(await scrollWidth(page)).toBeLessThanOrEqual(360);

    await page.goto('/account/sign-in');
    await fillSignIn(page, author.email, author.password);
    await expect(page).toHaveURL(/\/account$/);
    await open(page);
    await page.locator('nav.mobile-tab-bar [data-tab="more"]').click();
    await drawer(page)
        .getByRole('button', { name: et('editor.title') })
        .click();
    await write(page, offsetFormula(1));
    await editor(page)
        .getByRole('button', { name: et('publish.open') })
        .click();
    await levelChoice(page, 'PROTECTED').check();
    const form = publishPanel(page);
    await expect(form).toContainText(et('publish.disclosureProtected'));
    await expect(form).toContainText('Shift (shift)');
    const send = form.getByRole('button', { name: et('publish.send'), exact: true });
    await send.scrollIntoViewIfNeeded();
    await expect(send).toBeInViewport();
    expect(await horizontalOverflow(page, '.formula-editor')).toEqual([]);
    expect(await scrollWidth(page)).toBeLessThanOrEqual(360);
});
