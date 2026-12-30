import { expect, type Page } from '@playwright/test';
import { communityError } from '../src/core/i18n/community-errors';
import { DIACRITIC } from '../src/core/i18n/hardcoded';
import {
    call,
    fillSignIn,
    forgetAccounts,
    me,
    newAccount,
    signIn,
    signOut,
    t,
    test,
    tt,
    type TestAccount,
} from './account';
import { cell } from './chart';
import {
    allWords,
    bell,
    bellIsQuiet,
    bellShows,
    caseOf,
    comment,
    ct,
    decide,
    hideIndicator,
    likeButton,
    newIndicator,
    openCase,
    report,
    say,
    signInAdmin,
    signInModerator,
    unfold,
} from './community';
import { hasNumber, offsetFormula, publishByApi, uniqueSlug, watch } from './formulas';

// Cộng đồng từ đầu tới cuối (project `desktop`): thích, bình luận, theo dõi, chuông, trang tác giả,
// kiểm duyệt. Mỗi người là một trình duyệt riêng (`device()`); mỗi bước nhìn từ người kia.

test.afterAll(forgetAccounts);
test.beforeEach(() => test.setTimeout(120_000));

/** Trình duyệt mới, đã đăng nhập bằng một tài khoản mới. */
async function signedIn(page: Page): Promise<TestAccount> {
    const acc = await newAccount();
    await signIn(page, acc);
    return acc;
}

const say2 = (acc: TestAccount, indicatorId: number, body: string, replyToId: string | null) =>
    me<{ commentId: string }>(acc, 'POST', '/community/comments', {
        indicatorId: String(indicatorId),
        replyToId,
        body,
    });

test('a like counts once, survives a reload and moves the indicator up', async ({ page }) => {
    const author = await newAccount();
    const word = uniqueSlug();
    const liked = await newIndicator(author, `Được thích ${word}`);
    const plain = await newIndicator(author, `Chưa ai thích ${word}`);
    await signedIn(page);
    await page.goto(liked.path);
    await expect(likeButton(page)).toHaveAttribute('aria-pressed', 'false');
    await likeButton(page).click();
    await expect(likeButton(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(likeButton(page)).toHaveText(/ 1\s*$/);
    await page.reload();
    await expect(likeButton(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(likeButton(page)).toHaveText(/ 1\s*$/);

    // Bài chưa ai thích đăng sau: cách xếp khác đưa nó lên trước.
    const names = page.locator('.lib-item h2');
    await page.goto(`/library?q=${word}&sort=new`);
    await expect(names).toHaveText([plain.name, liked.name]);
    await page.getByRole('link', { name: ct('library.sort.liked') }).click();
    await expect(names).toHaveText([liked.name, plain.name]);
    await expect(page.locator('.lib-item').first()).toContainText(ct('like.count', { n: 1 }));

    await page.goto(liked.path);
    await likeButton(page).click();
    await expect(likeButton(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(likeButton(page)).toHaveText(/ 0\s*$/);
});

test('comment, reply, edit, pin and delete, each seen by the other person', async ({
    page,
    device,
}) => {
    const author = await device();
    const indicator = await newIndicator(await signedIn(author));
    const reader = await signedIn(page);
    await page.goto(indicator.path);
    await expect(page.locator('#comments')).toContainText(ct('comment.empty'));
    await say(page, 'Đường này trễ mấy phiên?');

    // Tác giả tới đúng chuỗi từ thông báo của mình.
    await bellShows(author, 1);
    await bell(author).click();
    await author
        .getByRole('link', { name: `(@${reader.handle}) đã bình luận về ${indicator.name}` })
        .click();
    await expect(author).toHaveURL(/\?thread=\d+#comment-\d+$/);
    const question = comment(author, 'Đường này trễ mấy phiên?');
    await expect(question).toBeInViewport();
    await unfold(question, ct('comment.reply'));
    const form = question.locator('form[data-path="comments"]');
    await form.getByRole('textbox').fill('Trễ hai phiên.');
    await form.getByRole('button', { name: ct('comment.sendReply') }).click();
    await expect(comment(author, 'Trễ hai phiên.')).toBeVisible();

    await page.reload();
    const answer = comment(page, 'Trễ hai phiên.');
    await expect(answer).toContainText(ct('comment.byAuthor'));
    const own = comment(page, 'Đường này trễ mấy phiên?');
    await unfold(own, ct('comment.edit'));
    await own.getByLabel(ct('comment.editLabel')).fill('Đường này trễ bao nhiêu phiên?');
    await own.getByRole('button', { name: ct('comment.save') }).click();
    await expect(comment(page, 'bao nhiêu phiên?')).toContainText(ct('comment.edited'));

    await author.goto(indicator.path);
    const edited = comment(author, 'bao nhiêu phiên?');
    await expect(edited).toContainText(ct('comment.edited'));
    await edited.getByRole('button', { name: ct('comment.pin') }).click();
    await expect(edited).toContainText(ct('comment.pinned'));

    await page.reload();
    const pinned = comment(page, 'bao nhiêu phiên?');
    await expect(pinned).toContainText(ct('comment.pinned'));
    await unfold(pinned, ct('comment.delete'));
    await pinned.getByRole('button', { name: ct('comment.deleteYes') }).click();
    await expect(page.getByText(ct('comment.deleted'))).toBeVisible();

    await author.reload();
    const comments = author.locator('#comments');
    await expect(comments).toContainText(ct('comment.deleted'));
    await expect(comments).not.toContainText('bao nhiêu phiên?');
    await expect(comments).not.toContainText(ct('comment.pinned'));
    await expect(comment(author, 'Trễ hai phiên.')).toBeVisible();
});

test('hostile text is only text, and a refused link keeps what was typed', async ({
    page,
    device,
}) => {
    const indicator = await newIndicator(await newAccount());
    await signedIn(page);
    const visitor = await device();
    const seen = watch(visitor);
    await page.goto(indicator.path);
    // Có mã riêng của lần chạy: chữ từ 40 ký tự mà ba tài khoản khác đã gửi trong ngày thì bị từ chối.
    const markup = `<img src=x onerror=alert(1)> <script>alert(2)</script> ${indicator.slug}`;
    await say(page, markup);
    await say(page, 'Bấm javascript:alert(1) đi');
    await say(page, `Xem https://example.com/bai?a=1&b=2, rất hay. ${indicator.slug}`);

    await visitor.goto(indicator.path);
    await expect(comment(visitor, markup)).toBeVisible();
    await expect(comment(visitor, 'javascript:alert(1)').locator('.rich-text a')).toHaveCount(0);
    const link = comment(visitor, 'rất hay').locator('.rich-text a');
    await expect(link).toHaveText('https://example.com/bai?a=1&b=2');
    await expect(link).toHaveAttribute('href', 'https://example.com/bai?a=1&b=2');
    await expect(link).toHaveAttribute('rel', 'nofollow ugc noopener noreferrer');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(visitor.locator('img[src="x"], [onerror]')).toHaveCount(0);
    expect(seen).toEqual({ errors: [], outside: [] });

    const box = page.getByLabel(ct('comment.write'));
    await box.fill('Vào nhóm t.me/nhomkin nhé');
    await page.getByRole('button', { name: ct('comment.send') }).click();
    await expect(page.locator('#comments').getByRole('alert')).toHaveText(ct('error.LINK_BLOCKED'));
    await expect(box).toHaveValue('Vào nhóm t.me/nhomkin nhé');
    await expect(page.locator('article.comment')).toHaveCount(3);
});

test('a follower hears about a new version, and the next person does not', async ({
    page,
    device,
}) => {
    const author = await newAccount();
    const indicator = await newIndicator(author);
    const release = (extra: number, version: string) =>
        publishByApi(author, offsetFormula(extra, indicator.slug), indicator, {
            indicatorId: indicator.indicatorId,
            version,
        });
    await signedIn(page);
    await page.goto(`/u/${author.handle}`);
    await page.getByRole('button', { name: ct('follow.follow') }).click();
    await expect(page.getByRole('button', { name: ct('follow.unfollow') })).toBeVisible();
    await expect(page.locator('.lib-meta').first()).toHaveText(ct('follow.count', { n: 1 }));
    await bellIsQuiet(page);

    await release(1, '1.1.0');
    await bellShows(page, 1);
    await bell(page).click();
    await expect(page.locator('.notices-unread li')).toHaveCount(1);
    await bellIsQuiet(page);
    const text = ct('notice.NEW_VERSION', { indicator: indicator.name, version: '1.1.0' });
    await page.getByRole('link', { name: text }).click();
    await expect(page).toHaveURL(new RegExp(`${indicator.path}$`));
    await expect(page.locator('.ind-head code')).toHaveText(`${indicator.slug}@1.1.0`);
    await bellIsQuiet(page);
    await page.goto('/notifications');
    await expect(page.locator('.notices-unread')).toHaveCount(0);
    await expect(page.locator('.notices-earlier')).toContainText(text);

    // Còn một thông báo chưa đọc lúc đăng xuất.
    await release(2, '1.2.0');
    await bellShows(page, 1);
    await signOut(page);
    await expect(bell(page)).toHaveCount(0);
    const counted = page.waitForResponse((res) => res.url().endsWith('/api/community/unread'));
    await signedIn(page);
    expect(await (await counted).json()).toEqual({ count: 0 });
    await bellIsQuiet(page);
    await page.goto('/notifications');
    await expect(page.locator('main')).toContainText(ct('notice.empty'));

    // Tác giả được báo có người theo dõi.
    const own = await device();
    await signIn(own, author);
    await bellShows(own, 1);
});

test('a visitor reads everything and comes back to the same page after signing in', async ({
    page,
    device,
}) => {
    const author = await newAccount();
    const indicator = await newIndicator(author);
    const reader = await newAccount();
    const { commentId } = await say2(reader, indicator.indicatorId, 'Ai cũng đọc được', null);
    await say2(author, indicator.indicatorId, 'Cảm ơn bạn', commentId);

    await page.goto(`/u/${author.handle}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(`@${author.handle}`);
    await expect(page.locator('main')).not.toContainText('@merix.local');
    await page.locator('.lib-item').getByRole('link', { name: indicator.name }).click();
    await expect(comment(page, 'Ai cũng đọc được')).toBeVisible();
    await expect(comment(page, 'Cảm ơn bạn')).toContainText(ct('comment.byAuthor'));
    await expect(page.locator('#comments textarea, #comments button')).toHaveCount(0);

    const here = `${indicator.path}?version=1.0.0`;
    await page.goto(here);
    await page.getByRole('link', { name: ct('like.signIn') }).click();
    await expect(page).toHaveURL(/\/account\/sign-in\?next=/);
    await fillSignIn(page, reader.email, reader.password);
    await expect(page).toHaveURL(new RegExp(`${indicator.path}\\?version=1\\.0\\.0$`));
    await likeButton(page).click();
    await expect(likeButton(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(new RegExp(`${indicator.path}\\?version=1\\.0\\.0$`));

    // Không JavaScript: khách và người đã đăng nhập đều đọc đủ, và được báo vì sao không gửi được.
    const guest = await device({ javaScriptEnabled: false });
    await guest.goto(indicator.path);
    await expect(comment(guest, 'Ai cũng đọc được')).toBeVisible();
    await expect(comment(guest, 'Cảm ơn bạn')).toBeVisible();
    await expect(guest.locator('pre.ind-source')).toContainText('indicator("Offset"');
    await expect(guest.locator('.social-bar')).toContainText(ct('like.count', { n: 1 }));
    await guest.goto(`/u/${author.handle}`);
    await expect(guest.locator('.lib-item')).toContainText(indicator.name);
    const storageState = await page.context().storageState();
    const quiet = await device({ javaScriptEnabled: false, storageState });
    await quiet.goto(indicator.path);
    await expect(quiet.locator('#comments noscript p')).toHaveText(ct('needsScript'));
    await expect(quiet.locator('#comments noscript p')).toBeVisible();
    await expect(likeButton(quiet)).toBeDisabled();
    await expect(quiet.getByRole('button', { name: ct('comment.send') })).toBeDisabled();
});

test('the English pages have no Vietnamese in them', async ({ page }) => {
    const author = await newAccount();
    // Tên hiển thị không dấu, để mọi chữ có dấu còn lại trên trang là của giao diện.
    await me(author, 'PATCH', '', { displayName: 'Author' });
    const indicator = await newIndicator(author, 'Line');
    const reader = await newAccount();
    await me(reader, 'PATCH', '', { displayName: 'Reader' });
    await me(reader, 'PUT', `/community/follows/${author.handle}`);
    const root = await say2(reader, indicator.indicatorId, 'How late is it?', null);
    await say2(author, indicator.indicatorId, 'Two sessions.', root.commentId);
    await me(author, 'PUT', `/community/pins/${root.commentId}`);

    for (const who of [null, reader, author]) {
        if (who) await signIn(page, who);
        const pages = [`/u/${author.handle}`, indicator.path, ...(who ? ['/notifications'] : [])];
        for (const path of pages) {
            await page.goto(`/en${path}`);
            await expect(page.locator('main h1')).toBeVisible();
            const words = await allWords(page);
            const line = words.split('\n').find((each) => DIACRITIC.test(each));
            expect(line, `${path} for ${who?.handle ?? 'a visitor'}`).toBeUndefined();
        }
        if (who) await page.context().clearCookies();
    }
});

test.describe('moderation', () => {
    /** Người kiểm duyệt mới, đã đăng nhập. */
    async function moderator(page: Page, adminPage: Page): Promise<TestAccount> {
        const acc = await newAccount();
        await signInAdmin(adminPage);
        await signInModerator(page, adminPage, acc);
        return acc;
    }

    test('a hidden indicator stops everywhere, and works again when restored', async ({
        page,
        device,
    }) => {
        const author = await device();
        const indicator = await newIndicator(await signedIn(author));
        const user = await device();
        await user.goto(indicator.path);
        await user.getByRole('link', { name: t('indicatorPage.add') }).click();
        await hasNumber(user, indicator.name);

        const reporter = await device();
        await signedIn(reporter);
        await reporter.goto(indicator.path);
        await report(reporter.locator('.social-bar'), ct('report.INDICATOR'), 'Quảng cáo nhóm kín');

        await moderator(page, await device());
        const second = await page.context().newPage();
        const stale = await openCase(second, indicator.slug);
        await hideIndicator(page, indicator.slug, 'Có lời mời vào nhóm trả phí.');
        await expect(caseOf(page, indicator.slug)).toContainText('Quảng cáo nhóm kín');

        // Thẻ kia của chính người này còn trạng thái cũ.
        await stale.locator('button[value="DISMISS"]').click();
        await expect(second.locator('#form-error')).toHaveText(ct('moderation.ownChange'));

        expect((await reporter.goto(indicator.path))!.status()).toBe(410);
        await expect(reporter.getByText(t('indicatorPage.removed'))).toBeVisible();
        await user.reload();
        await expect(cell(user).locator('.legend-error')).toHaveText(tt('legend.user.removed'), {
            timeout: 15_000,
        });

        await bellShows(author, 1);
        await bell(author).click();
        const notice = author.locator('.notices-unread li');
        await expect(notice).toContainText(
            ct('notice.HIDE.INDICATOR', { indicator: indicator.name }),
        );
        await expect(notice).toContainText(ct('rule.SPAM'));
        await expect(notice).toContainText('Có lời mời vào nhóm trả phí.');

        await decide(await openCase(page, indicator.slug, 'closed'), 'RESTORE');
        expect((await reporter.goto(indicator.path))!.status()).toBe(200);
        await user.reload();
        await hasNumber(user, indicator.name);
        await bellShows(author, 1);
    });

    test('a locked account disappears with its comments and likes, and comes back', async ({
        page,
        device,
    }) => {
        const indicator = await newIndicator(await newAccount());
        const locked = await newAccount();
        const spam = `Lãi chắc ${locked.handle}`;
        await say2(locked, indicator.indicatorId, spam, null);
        await me(locked, 'PUT', `/community/likes/${indicator.indicatorId}`);
        const visitor = await device();
        await visitor.goto(indicator.path);
        const likes = (n: number) =>
            expect(async () => {
                await visitor.goto(indicator.path);
                await expect(visitor.locator('.social-bar')).toContainText(
                    ct('like.count', { n }),
                    { timeout: 500 },
                );
            }).toPass({ timeout: 20_000 });
        await expect(comment(visitor, spam)).toBeVisible();
        await likes(1);

        const reporter = await device();
        await signedIn(reporter);
        await reporter.goto(indicator.path);
        await report(comment(reporter, spam), ct('report.COMMENT'));
        await me(await newAccount(), 'POST', '/community/reports', {
            kind: 'USER',
            target: locked.handle,
            rule: 'SPAM',
            note: '',
        });

        const adminPage = await device();
        await moderator(page, adminPage);
        await decide(await openCase(page, spam), 'LOCK', { note: 'Rao bán tín hiệu.' });

        await likes(0);
        await expect(comment(visitor, spam)).toHaveCount(0);
        expect((await visitor.goto(`/u/${locked.handle}`))!.status()).toBe(410);
        const victim = await device();
        await victim.goto('/account/sign-in');
        await fillSignIn(victim, locked.email, locked.password);
        await expect(victim.getByRole('alert')).toBeVisible();
        await expect(victim).toHaveURL(/\/account\/sign-in/);
        const mails = async (template: string) =>
            (
                await call<{ items: { template: string; bodyText: string }[] }>(
                    'GET',
                    `dev/outbox?to=${encodeURIComponent(locked.email)}`,
                )
            ).items.filter((mail) => mail.template === template);
        const [mail, ...more] = await mails('ACCOUNT_LOCKED');
        expect(more).toEqual([]);
        expect(mail!.bodyText).toContain('Rao bán tín hiệu.');

        // Quản trị viên nhận lấy khoá này ở vụ còn chờ: không có thư thứ hai, và người kiểm duyệt không
        // mở được nữa.
        const waiting = await openCase(adminPage, `@${locked.handle}`);
        await expect(waiting).toContainText(ct('moderation.takeOverConfirm'));
        await decide(waiting, 'LOCK');
        expect(await mails('ACCOUNT_LOCKED')).toHaveLength(1);
        const kept = await openCase(page, spam, 'closed');
        await expect(kept).toContainText(communityError('vi', 'LOCKED_BY_ADMIN'));
        await expect(kept.locator('button[value="UNLOCK"]')).toHaveCount(0);

        await decide(await openCase(adminPage, spam, 'closed'), 'UNLOCK');
        await likes(1);
        await expect(comment(visitor, spam)).toBeVisible();
        await signIn(victim, locked);
        expect(await mails('ACCOUNT_LOCKED')).toHaveLength(1);
        expect(await mails('ACCOUNT_UNLOCKED')).toHaveLength(1);
    });

    test('a moderator sees one admin page, and never a hidden formula', async ({
        page,
        device,
    }) => {
        const author = await newAccount();
        const slug = uniqueSlug();
        const probe = `bimat_${slug}`;
        const source = `${offsetFormula(0, slug)}${probe} = 0.7391\n`;
        const name = `Ẩn ${slug}`;
        await publishByApi(author, source, { slug, name }, undefined, 'PROTECTED');
        const reporter = await newAccount();
        await me(reporter, 'POST', '/community/reports', {
            kind: 'INDICATOR',
            target: slug,
            rule: 'COPIED',
            note: 'Giống của tôi',
        });

        const acc = await moderator(page, await device());
        const bodies: Promise<string>[] = [];
        page.on('response', (res) => {
            const redirect = res.status() >= 300 && res.status() < 400;
            if (!redirect) bodies.push(res.text().catch(() => ''));
        });
        const view = await openCase(page, slug);
        await expect(view).toContainText(ct('moderation.protected'));
        await expect(view.getByRole('link', { name: ct('moderation.protectedLink') })).toHaveCount(
            0,
        );
        // Hai thẻ của trang (`?state=`) không phải mục của menu.
        await expect(page.locator('nav a[href^="/admin"]:not([href*="?"])')).toHaveCount(1);
        await decide(view, 'DISMISS');
        const { accessToken } = await call<{ accessToken: string }>('POST', 'auth/login', {
            email: acc.email,
            password: acc.password,
        });
        for (const state of ['open', 'closed'])
            bodies.push(
                call('GET', `moderation/queue?state=${state}`, undefined, accessToken).then(
                    JSON.stringify,
                ),
            );
        const all = await Promise.all(bodies);
        expect(all.some((body) => body.includes(name))).toBe(true);
        // Không đưa thân vào câu báo lỗi: nó dài cả trang.
        expect(all.filter((body) => body.includes(probe)).length).toBe(0);

        for (const path of ['', '/users', '/protected', '/sources', '/validation', '/monitor']) {
            await page.goto(`/admin${path}`);
            await expect(page, path).toHaveURL(/\/account\?notice=adminRequired$/);
        }
        for (const [method, path] of [
            ['GET', 'admin/users'],
            ['POST', 'admin/source-reads'],
            ['GET', 'admin/indicator-audit'],
        ] as const)
            await expect(
                call(method, path, method === 'GET' ? undefined : {}, accessToken),
            ).rejects.toThrow(/: 403 /);
    });
});
