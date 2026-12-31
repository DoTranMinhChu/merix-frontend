import { expect, type Page } from '@playwright/test';
import { forgetAccounts, me, newAccount, signIn, test } from './account';
import {
    bell,
    bellShows,
    comment,
    ct,
    newIndicator,
    openCase,
    say,
    signInAdmin,
    signInModerator,
} from './community';
import { horizontalOverflow } from './overflow';

test.use({ viewport: { width: 360, height: 800 } });
test.afterAll(forgetAccounts);
test.beforeEach(() => test.setTimeout(120_000));

/** `mark` riêng cho mỗi lần: backend từ chối chữ từ 40 ký tự mà ba tài khoản khác đã gửi trong 24 giờ. */
const long = (mark: string) =>
    `${'dài'.repeat(60)}\n\n${mark}\nXem https://example.com/${'mot-duong-dan-rat-dai/'.repeat(8)}\n` +
    'Một câu bình thường, đủ dài để xuống dòng vài lần trên màn hình hẹp. '.repeat(6);

async function fits(page: Page): Promise<void> {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
    );
    // Khung ngoài cắt thì trang vẫn rộng 360: phải xem từng phần tử.
    expect(await horizontalOverflow(page, 'main')).toEqual([]);
}

test('long comments fit, and one can be written and sent', async ({ page }) => {
    const author = await newAccount();
    const indicator = await newIndicator(author, 'Tên_dài_không_có_chỗ_ngắt_nào_cả');
    const reader = await newAccount();
    const { commentId } = await me<{ commentId: string }>(reader, 'POST', '/community/comments', {
        indicatorId: String(indicator.indicatorId),
        replyToId: null,
        body: long(indicator.slug),
    });
    await me(author, 'POST', '/community/comments', {
        indicatorId: String(indicator.indicatorId),
        replyToId: commentId,
        body: `Trả lời: ${long(indicator.slug)}`,
    });
    await page.goto(indicator.path);
    await expect(comment(page, 'Trả lời: dài')).toBeVisible();
    await fits(page);

    await signIn(page, reader);
    await page.goto(indicator.path);
    await say(page, 'Viết từ điện thoại');
    await fits(page);
    for (const each of await page.locator('main summary').all()) await each.click();
    await fits(page);

    await page.goto(`/u/${author.handle}`);
    await expect(page.locator('.lib-item')).toContainText(indicator.name);
    await fits(page);

    await page.context().clearCookies();
    await signIn(page, author);
    await bellShows(page, 1);
    const box = (await bell(page).boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
    await bell(page).tap();
    await expect(page).toHaveURL(/\/notifications$/);
    await expect(page.locator('.notices-unread li')).toHaveCount(1);
    await expect(page.locator('.notices-unread li')).toContainText(
        ct('notice.COMMENT.one', {
            name: `${reader.displayName} (@${reader.handle})`,
            indicator: indicator.name,
        }),
    );
    await fits(page);
});

test('a moderation case fits and its buttons can be pressed', async ({ page, device }) => {
    const indicator = await newIndicator(
        await newAccount(),
        'Tên_dài_không_có_chỗ_ngắt_nào_cả_trong_vụ',
    );
    await me(await newAccount(), 'POST', '/community/reports', {
        kind: 'INDICATOR',
        target: indicator.slug,
        rule: 'SPAM',
        note: 'dài'.repeat(150),
    });
    const adminPage = await device();
    await signInAdmin(adminPage);
    await signInModerator(page, adminPage, await newAccount());
    const view = await openCase(page, indicator.slug);
    await fits(page);
    await view.locator('button[value="DISMISS"]').tap();
    await expect(page.getByRole('main').getByRole('status')).toContainText(ct('moderation.saved'));
    await fits(page);
});
