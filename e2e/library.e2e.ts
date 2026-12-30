import { expect, type Page } from '@playwright/test';
import type { CasePage, CaseView, DecisionInput } from '../src/community/types';
import {
    call,
    forgetAccounts,
    me,
    newAccount,
    openChart,
    signIn,
    snapshot,
    SYNCED,
    t,
    test,
    tt,
} from './account';
import { cell, stored } from './chart';
import {
    addToChart,
    codeBox,
    editor,
    et,
    hasNumber,
    lastOffset,
    legendRow,
    offsetFormula,
    openEditor,
    publish,
    publishByApi,
    publishPanel,
    saveAs,
    sendPublish,
    uniqueSlug,
    watch,
    write,
} from './formulas';

// Thư viện chỉ báo từ đầu tới cuối (project `desktop`): đăng, dùng, ghim phiên bản, tạo bản sửa, gọi,
// gỡ. "Máy khác" là `device()`. Mã định danh `e2e_…`, tác giả `e2e-…@merix.local`; `forgetAccounts`
// đưa mọi bài ra khỏi thư viện, còn bản thân bài đăng thì không có API nào xoá.

test.afterAll(forgetAccounts);
test.beforeEach(() => test.setTimeout(120_000));

const cards = (page: Page) => page.locator('.lib-item');

/** Mở trang của chỉ báo rồi bấm "Thêm vào biểu đồ". */
async function addFromPage(page: Page, slug: string, name: string): Promise<void> {
    await page.goto(`/indicator/${slug}`);
    await page.getByRole('link', { name: t('indicatorPage.add') }).click();
    await expect(page).toHaveURL(/\/chart\/VNINDEX$/);
    await hasNumber(page, name);
}

test('a visitor finds a published indicator, reads its source and adds it', async ({
    page,
    device,
}) => {
    const acc = await newAccount();
    const slug = uniqueSlug();
    const name = `Đường ${slug}`;
    const source = offsetFormula(0, slug);
    await signIn(page, acc);
    await openChart(page);
    await openEditor(page);
    await write(page, source);
    await saveAs(page, name);
    await publish(page, slug);

    const visitor = await device();
    await visitor.goto(`/library?q=${slug}`);
    await expect(cards(visitor)).toHaveCount(1);
    await expect(cards(visitor)).toContainText(acc.handle);
    await cards(visitor).getByRole('link', { name }).click();
    await expect(visitor).toHaveURL(new RegExp(`/indicator/${slug}$`));
    expect(await visitor.locator('pre.ind-source').textContent()).toBe(source);

    await visitor.getByRole('link', { name: t('indicatorPage.add') }).click();
    await expect(visitor).toHaveURL(/\/chart\/VNINDEX$/);
    await hasNumber(visitor, name);
    expect(await lastOffset(visitor)).toBe(2);
    await visitor
        .locator('.terminal-notices')
        .getByRole('button', { name: tt('toast.undo') })
        .click();
    await expect(legendRow(visitor, name)).toHaveCount(0);
});

test('a chart keeps the version it added until its owner updates it', async ({ page, device }) => {
    const acc = await newAccount();
    const slug = uniqueSlug();
    const name = `Ghim ${slug}`;
    await signIn(page, acc);
    await openChart(page);
    await openEditor(page);
    await write(page, offsetFormula(0, slug));
    await saveAs(page, name);
    await publish(page, slug);

    const visitor = await device();
    await addFromPage(visitor, slug, name);
    await legendRow(visitor, name)
        .getByRole('button', { name: `Cài đặt ${name}` })
        .click();
    const settings = cell(visitor).locator('.indicator-settings');
    await settings.getByLabel('Shift').fill('7');
    await settings.getByRole('button', { name: tt('settings.done') }).click();
    await expect.poll(() => lastOffset(visitor)).toBe(7);

    await write(page, offsetFormula(1000, slug));
    await publish(page, slug, '1.1.0', null);

    await visitor.reload();
    await hasNumber(visitor, name);
    expect(await lastOffset(visitor)).toBe(7);
    const newer = legendRow(visitor, name).getByRole('img', { name: tt('legend.newVersion') });
    await expect(newer).toBeVisible();
    await legendRow(visitor, name)
        .getByRole('button', { name: `Tùy chọn ${name}` })
        .click();
    await visitor
        .getByRole('menuitem', { name: tt('legend.upgrade', { version: '1.1.0' }) })
        .click();
    await expect(newer).toHaveCount(0);
    await expect.poll(() => lastOffset(visitor)).toBe(1007);
    const indicators = (await stored(visitor)).slots[0]!['indicators'] as { params?: object }[];
    expect(indicators.at(-1)!.params).toEqual({ shift: 7 });
});

test('a fork needs a change of its own, and both pages name each other', async ({
    page,
    device,
}) => {
    const author = await newAccount();
    const slug = uniqueSlug();
    const name = `Gốc ${slug}`;
    // Dưới 40 token thì ai đăng lại cũng được (`COPY_CHECK_TOKENS` của backend): viết dài hơn mức đó.
    const long = (extra: number) =>
        offsetFormula(extra, slug).replace(
            '+ shift',
            '+ shift + 0 * (sma(close, 5) - sma(close, 5))',
        );
    await publishByApi(author, long(0), { slug, name });

    const other = await newAccount();
    await signIn(page, other);
    await page.goto(`/indicator/${slug}`);
    await page.getByRole('link', { name: t('indicatorPage.fork') }).click();
    const from = et('editor.basedOn', { name, version: '1.0.0', author: author.handle });
    await expect(editor(page).getByText(from).first()).toBeVisible({ timeout: 15_000 });
    expect(await codeBox(page).inputValue()).toBe(long(0));
    const forked = uniqueSlug();
    await sendPublish(page, { version: '1.0.0', slug: forked, name: `Sửa ${forked}` });
    await expect(publishPanel(page).getByRole('alert')).toHaveText(
        et('publish.error.SOURCE_ALREADY_PUBLISHED'),
    );
    await publishPanel(page).getByRole('button', { name: 'Đóng' }).click();
    await write(page, long(1));
    await publish(page, forked, '1.0.0', { name: `Sửa ${forked}` });

    // Một công thức khác của người này gọi bản gốc, với tham số riêng.
    await editor(page)
        .getByRole('button', { name: et('editor.open') })
        .click();
    await page.getByRole('menuitem', { name: et('editor.new') }).click();
    await write(
        page,
        `indicator("Caller", overlay = true)\nimport ${slug}@1.0.0 as base\nplot(base(40))\n`,
    );
    const caller = uniqueSlug();
    await saveAs(page, `Gọi ${caller}`);
    await addToChart(page);
    await hasNumber(page, `Gọi ${caller}`);
    expect(await lastOffset(page)).toBe(40);
    await publish(page, caller);

    // Dùng bản gốc khi đã đăng nhập thì được đếm.
    await addFromPage(page, slug, name);

    const visitor = await device();
    await visitor.goto(`/indicator/${forked}`);
    const refs = (heading: string) =>
        visitor.locator('h3', { hasText: heading }).locator('xpath=following-sibling::*[1]');
    await expect(refs('Dựa trên')).toContainText(name);
    await expect(refs('Dựa trên')).toContainText(`@${author.handle}`);
    await expect(async () => {
        await visitor.goto(`/indicator/${slug}`);
        await expect(visitor.locator('.ind-head')).toContainText('1 người dùng', { timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await expect(refs('Đang được gọi bởi (1)')).toContainText(`Gọi ${caller}`);
    await expect(refs('Các bản sửa (1)')).toContainText(`Sửa ${forked}`);
});

test('taking an indicator out of the library leaves the charts that use it alone', async ({
    page,
    device,
}) => {
    const acc = await newAccount();
    const slug = uniqueSlug();
    const name = `Rút ${slug}`;
    await publishByApi(acc, offsetFormula(0, slug), { slug, name });
    const visitor = await device();
    await addFromPage(visitor, slug, name);

    await signIn(page, acc);
    await openChart(page);
    await openEditor(page);
    await editor(page)
        .getByRole('button', { name: et('publish.open') })
        .click();
    const own = publishPanel(page);
    await own.getByRole('button', { name: `${et('publish.unlist')} ${name}` }).click();
    await expect(
        own.getByRole('button', { name: `${et('publish.relist')} ${name}` }),
    ).toBeVisible();

    await visitor.reload();
    await hasNumber(visitor, name);
    expect(await lastOffset(visitor)).toBe(2);
    await visitor.goto(`/library?q=${slug}`);
    await expect(visitor.getByText(t('library.empty'))).toBeVisible();
});

test('an indicator removed by an administrator stops everywhere and says so', async ({
    device,
}) => {
    const { E2E_ADMIN_EMAIL: email, E2E_ADMIN_PASSWORD: password } = process.env;
    // Không bỏ qua: thiếu tài khoản quản trị thì việc gỡ chưa hề được thử.
    if (!email || !password) throw new Error('set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD');
    const acc = await newAccount();
    const slug = uniqueSlug();
    const name = `Gỡ ${slug}`;
    await publishByApi(acc, offsetFormula(0, slug), { slug, name });
    const visitor = await device();
    await addFromPage(visitor, slug, name);

    // Có báo cáo mới có vụ để quyết định.
    const report = { kind: 'INDICATOR', target: slug, rule: 'OTHER', note: 'e2e' };
    await me(await newAccount(), 'POST', '/community/reports', report);
    const { accessToken } = await call<{ accessToken: string }>('POST', 'auth/login', {
        email,
        password,
    });
    let found: CaseView | undefined;
    let before = '';
    do {
        const path = `moderation/queue?state=open${before && `&before=${before}`}`;
        const page = await call<CasePage>('GET', path, undefined, accessToken);
        found = page.cases.find(({ target }) => target.label === name);
        before = page.nextBefore ?? '';
    } while (!found && before);
    const decision: DecisionInput = {
        caseId: found!.caseId,
        action: 'HIDE',
        rule: 'OTHER',
        note: 'e2e',
        lastDecisionId: null,
    };
    await call('POST', 'moderation/decisions', decision, accessToken);
    await visitor.reload();
    await expect(cell(visitor).locator('.legend-error')).toHaveText(tt('legend.user.removed'), {
        timeout: 15_000,
    });
    const page = await visitor.goto(`/indicator/${slug}`);
    expect(page!.status()).toBe(410);
    await expect(visitor.getByText(t('indicatorPage.removed'))).toBeVisible();
});

test('a draft reaches the other device of its author', async ({ page, device }) => {
    const acc = await newAccount();
    await signIn(page, acc);
    await openChart(page);
    await openEditor(page);
    await write(page, offsetFormula(3));
    await saveAs(page, 'Nháp hai máy');
    const drafts = async () =>
        (await snapshot(acc)).documents.filter(({ kind }) => kind === 'customIndicators').length;
    await expect.poll(drafts, SYNCED).toBe(1);

    const second = await device();
    await signIn(second, acc);
    await openChart(second);
    await openEditor(second);
    await editor(second)
        .getByRole('button', { name: et('editor.open') })
        .click();
    await second.getByRole('menuitem', { name: 'Nháp hai máy' }).click();
    await expect(codeBox(second)).toHaveValue(offsetFormula(3));
});

test('markup in a name is only ever text', async ({ page, device }) => {
    const acc = await newAccount();
    const slug = uniqueSlug();
    const name = `<img src=x onerror=alert(1)> ${slug}`;
    await signIn(page, acc);
    const mine = watch(page);
    await openChart(page);
    await openEditor(page);
    await write(page, offsetFormula(0, slug));
    await saveAs(page, name);
    await publish(page, slug);

    const visitor = await device();
    const seen = watch(visitor);
    await visitor.goto(`/library?q=${slug}`);
    await expect(cards(visitor).getByRole('link', { name })).toHaveText(name);
    await visitor.goto(`/indicator/${slug}`);
    await expect(visitor.getByRole('heading', { level: 1 })).toHaveText(name);
    await visitor.getByRole('link', { name: t('indicatorPage.add') }).click();
    await hasNumber(visitor, name);
    await expect(visitor.locator('.terminal-notices')).toContainText(name);
    for (const each of [page, visitor])
        await expect(each.locator('img[src="x"], [onerror]')).toHaveCount(0);
    expect({ mine, seen }).toEqual({
        mine: { errors: [], outside: [] },
        seen: { errors: [], outside: [] },
    });
});
