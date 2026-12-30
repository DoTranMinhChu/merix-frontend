import { expect, type Locator, type Page } from '@playwright/test';
import type { Action, Rule } from '../src/community/types';
import { communityT } from '../src/core/i18n/community';
import { BACKEND, setHidden, signIn, t, type TestAccount } from './account';
import { offsetFormula, publishByApi, uniqueSlug } from './formulas';

// Helper của các spec cộng đồng: trang chỉ báo, bình luận, chuông, kiểm duyệt.

export const ct = communityT('vi');

/** Đăng một chỉ báo mở; tên có mã định danh để tìm được. */
export async function newIndicator(acc: TestAccount, title = 'Đường') {
    const slug = uniqueSlug();
    const name = `${title} ${slug}`;
    const { indicatorId } = await publishByApi(acc, offsetFormula(0, slug), { slug, name });
    return { slug, name, indicatorId, path: `/indicator/${slug}` };
}

/** Khung của bình luận hay câu trả lời có chữ này (chữ trong ô sửa không tính). */
export const comment = (page: Page, text: string) =>
    page
        .locator('article.comment')
        .filter({ has: page.locator('.rich-text').filter({ hasText: text }) });

/** Mở phần xổ `name` (Trả lời, Sửa, Xoá, Báo cáo…) của một khung. */
export const unfold = (item: Locator | Page, name: string) =>
    item.locator('summary').filter({ hasText: name }).click();

/** Gửi một bình luận gốc từ trang chỉ báo đang mở. */
export async function say(page: Page, text: string): Promise<void> {
    await page.getByLabel(ct('comment.write')).fill(text);
    await page.getByRole('button', { name: ct('comment.send') }).click();
    await expect(comment(page, text)).toBeVisible();
}

export const likeButton = (page: Page) =>
    page.locator('.social-bar').getByRole('button', { name: ct('like.button') });

export const bell = (page: Page) => page.locator('header.top a.bell');

/** Chuông hỏi lại số khi người ta quay lại thẻ; việc báo chạy nền nên có thể phải hỏi vài lần. */
export async function bellShows(page: Page, count: number): Promise<void> {
    await expect(async () => {
        await setHidden(page, false);
        // Sau một câu trả lời lỗi (hạn mức 300 request mỗi phút là chung cho cả máy) chuông im vài
        // phút: câu báo lỗi phải nói điều đó, không đổ cho thông báo.
        const at = await page.evaluate(
            () => JSON.parse(sessionStorage.getItem('merix.unread') ?? 'null')?.at ?? 0,
        );
        expect(at, 'the bell waits after a refused request').toBeLessThan(Date.now() + 5000);
        await expect(bell(page)).toHaveAccessibleName(ct('bell.unread', { n: count }), {
            timeout: 700,
        });
    }).toPass({ timeout: 20_000 });
    await expect(bell(page).locator('[data-count]')).toHaveText(String(count));
}

export async function bellIsQuiet(page: Page): Promise<void> {
    await expect(bell(page)).toHaveAccessibleName(ct('bell.label'));
    await expect(bell(page).locator('[data-count]')).toBeHidden();
}

/** Mọi chữ của trang, gồm tên cho trình đọc màn hình; tên ngôn ngữ kia viết bằng tiếng của nó. */
export const allWords = (page: Page): Promise<string> =>
    page.evaluate(() => {
        const copy = document.body.cloneNode(true) as HTMLElement;
        for (const el of copy.querySelectorAll('script, [lang="vi"]')) el.remove();
        const named = ['aria-label', 'title', 'placeholder', 'data-done', 'data-bell'].flatMap(
            (name) => [...copy.querySelectorAll(`[${name}]`)].map((el) => el.getAttribute(name)),
        );
        return [document.title, copy.textContent, ...named].join('\n');
    });

// ── Kiểm duyệt ────────────────────────────────────────────────────────────────────────────────

/** Backend đang chạy đã có `/moderation` chưa: chưa đăng nhập thì có là 401, không có là 404. */
export const hasModeration = async (): Promise<boolean> =>
    (await fetch(`${BACKEND.origin}/api/v1/moderation/queue`)).status !== 404;

export async function signInAdmin(page: Page): Promise<void> {
    const { E2E_ADMIN_EMAIL: email, E2E_ADMIN_PASSWORD: password } = process.env;
    // Không bỏ qua: thiếu tài khoản quản trị thì kiểm duyệt chưa hề được thử.
    if (!email || !password) throw new Error('set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD');
    await page.goto('/account/sign-in');
    await page.getByLabel(t('auth.email'), { exact: true }).fill(email);
    await page.getByLabel(t('auth.password'), { exact: true }).fill(password);
    await page
        .getByRole('main')
        .getByRole('button', { name: t('auth.signIn') })
        .click();
    await expect(page).toHaveURL(/\/account$/);
}

/** Đổi vai trò trên `/admin/users`. Người đó phải đăng nhập lại thì vai trò mới có hiệu lực. */
export async function makeModerator(adminPage: Page, handle: string): Promise<void> {
    await adminPage.goto(`/admin/users?q=${handle}`);
    const row = adminPage.locator('tbody tr').filter({ hasText: `@${handle}` });
    await row.getByRole('combobox').selectOption('moderator');
    await row.getByRole('button', { name: new RegExp(`^${t('admin.users.save')}`) }).click();
    await expect(adminPage.getByRole('status')).toContainText(t('admin.users.role.moderator'));
}

/** Một người kiểm duyệt mới, đã đăng nhập ở `page`. `adminPage` đã đăng nhập bằng quản trị viên. */
export async function signInModerator(page: Page, adminPage: Page, acc: TestAccount) {
    await makeModerator(adminPage, acc.handle);
    await signIn(page, acc);
}

/** Báo cáo từ trang đang mở; `where` là khung chứa nút báo cáo. */
export async function report(where: Locator | Page, summary: string, note = ''): Promise<void> {
    await unfold(where, summary);
    const form = where.locator('form[data-path="reports"]').filter({ visible: true });
    await form.getByLabel(ct('report.rule')).selectOption('SPAM' satisfies Rule);
    await form.getByLabel(ct('report.note')).fill(note);
    await form.getByRole('button', { name: ct('report.send') }).click();
    await expect(where.getByRole('status')).toHaveText(ct('report.sent'));
}

/** Khung của vụ có `text` trên trang kiểm duyệt; qua từng trang của hàng đợi tới khi thấy. */
export async function openCase(
    page: Page,
    text: string,
    state: 'open' | 'closed' = 'open',
): Promise<Locator> {
    const found = caseOf(page, text);
    let path: string | null = `/admin/moderation?state=${state}`;
    do {
        await page.goto(path);
        if (await found.count()) return found;
        const next = page.getByRole('link', { name: ct('moderation.next') });
        path = (await next.count()) ? await next.getAttribute('href') : null;
    } while (path);
    throw new Error(`no ${state} case with "${text}"`);
}

export const caseOf = (page: Page, text: string) =>
    page.locator('section[aria-labelledby^="case-"]').filter({ hasText: text });

/** Bấm một quyết định trong khung của vụ, rồi chờ trang nói đã ghi. */
export async function decide(
    view: Locator,
    action: Action,
    { note = '', rule = 'SPAM' }: { note?: string; rule?: Rule } = {},
): Promise<void> {
    if (action === 'HIDE' || action === 'LOCK')
        await view.getByLabel(ct('moderation.rule')).selectOption(rule);
    if (action === 'LOCK') await view.getByLabel(ct('moderation.lockConfirm')).check();
    await view.getByLabel(ct('moderation.note')).fill(note);
    await view.locator(`button[value="${action}"]`).click();
    await expect(view.page().getByRole('status')).toContainText(ct('moderation.saved'));
}

/** Ẩn chỉ báo của vụ đang mở; tên của nó có mã định danh. */
export const hideIndicator = async (moderatorPage: Page, slug: string, note = '') =>
    decide(await openCase(moderatorPage, slug), 'HIDE', { note });
