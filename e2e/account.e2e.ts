import { expect, type Page } from '@playwright/test';
import { DIACRITIC } from '../src/core/i18n/hardcoded';
import {
    accountBox,
    addToWatchlist,
    at,
    button,
    chartReady,
    drawHorizontal,
    expectWatched,
    field,
    fillSignIn,
    forgetAccounts,
    lastMailAt,
    newAccount,
    notices,
    openChart,
    openMailLink,
    pickRange,
    putServerDoc,
    putServerSymbols,
    rangeButton,
    rangeOf,
    reloadNotice,
    serverDoc,
    serverDrawings,
    serverSymbols,
    setHidden,
    signIn,
    signOut,
    stored,
    SYNCED,
    t,
    test,
    tt,
    uniqueAccount,
    wholeStorage,
} from './account';
import { horizontalOverflow } from './overflow';

// Tài khoản và đồng bộ qua giao diện thật (project `desktop`); mỗi `device()` là một máy khác.
// Hai thẻ, mất mạng, kho đầy và nút Quay lại ở `account-sync.e2e.ts`.

test.describe.configure({ timeout: 90_000 });
test.afterAll(forgetAccounts);

/** Số mã trong danh mục mặc định của trình duyệt này. */
const watching = (page: Page, count: number) =>
    expect
        .poll(async () => {
            const saved = await stored(page, 'merix.watchlists');
            return saved ? JSON.parse(saved).lists[0].symbols.length : 0;
        })
        .toBe(count);

test('sign up, verify, and the watchlist of this browser reaches the account', async ({ page }) => {
    const acc = uniqueAccount();
    await page.goto('/asset/FPT');
    await page.locator('.facts .watch').click();
    await watching(page, 1);
    expect(await stored(page, 'merix.watchlists')).toContain('FPT');

    await page.goto('/account/sign-up');
    await page.screenshot({ path: test.info().outputPath('sign-up.png') });
    await field(page, t('auth.email')).fill(acc.email);
    await field(page, t('account.handle')).fill(acc.handle);
    await field(page, t('account.displayName')).fill(acc.displayName);
    await field(page, t('auth.password')).fill(acc.password);
    await button(page, t('account.signUp')).click();
    await expect(page.getByText(t('account.checkInbox', acc.email))).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('check-inbox.png') });

    await openMailLink(page, acc.email, '/account/verify');
    await field(page, t('auth.password')).fill(acc.password);
    await button(page, t('account.verifyTitle')).click();
    await expect(page).toHaveURL(/\/account\?notice=verified$/);
    await expect(page.getByText(t('account.verified'))).toBeVisible();
    await expect(accountBox(page)).toContainText(`@${acc.handle}`);
    await expect.poll(() => serverSymbols(acc), SYNCED).toEqual(['FPT']);
});

test('a second device gets the account, and its change reaches the first one', async ({
    page,
    device,
}) => {
    const acc = await newAccount();
    await putServerSymbols(acc, ['FPT']);
    await signIn(page, acc);
    await watching(page, 1);

    const second = await device();
    await signIn(second, acc);
    await openChart(second);
    await expectWatched(second, ['FPT']);
    await addToWatchlist(second, 'HPG');
    await expect.poll(() => serverSymbols(acc), SYNCED).toEqual(['FPT', 'HPG']);

    await page.goto('/');
    await watching(page, 2);
    await page.screenshot({ path: test.info().outputPath('top-bar-1440.png') });
});

test('the account wins over the data of this browser, which is kept as a copy', async ({
    page,
}) => {
    const acc = await newAccount();
    await putServerSymbols(acc, ['FPT', 'HPG']);
    await page.goto('/asset/VNM');
    await page.locator('.facts .watch').click();
    await watching(page, 1);

    await signIn(page, acc);
    await watching(page, 2);
    expect(await stored(page, 'merix.watchlists')).not.toContain('VNM');
    expect(await stored(page, 'merix.localBackup')).toContain('VNM');
    expect(await serverSymbols(acc)).toEqual(['FPT', 'HPG']);

    const backup = page.locator('[data-local-backup]');
    await expect(backup).toBeVisible();
    await expect(backup.locator('li')).toHaveCount(1);
    await expect(backup.locator('li')).toContainText(at('data.watchlists'));
    await expect(page.locator('[data-sync-status]')).not.toHaveText('');
    await page.screenshot({ path: test.info().outputPath('account.png'), fullPage: true });

    const [file] = await Promise.all([
        page.waitForEvent('download'),
        button(page, t('account.backupDownload')).click(),
    ]);
    const chunks = await (await file.createReadStream()).toArray();
    const saved = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    expect(saved.entries).toHaveLength(1);
    expect(saved.entries[0].value).toContain('VNM');

    // Một cú nháy đúp không phải là hai lần đồng ý.
    await button(page, t('account.backupDelete')).dblclick();
    const confirm = button(page, t('account.backupDeleteConfirm'));
    await expect(confirm).toBeVisible();
    expect(await stored(page, 'merix.localBackup')).toContain('VNM');
    await confirm.click();
    await expect(backup).toBeHidden();
    expect(await stored(page, 'merix.localBackup')).toBeNull();
});

test('a drawing follows the account to another device', async ({ page, device }) => {
    const acc = await newAccount();
    await signIn(page, acc);
    await openChart(page);
    await drawHorizontal(page);
    await expect.poll(() => serverDrawings(acc), SYNCED).toBe(1);

    const second = await device();
    await signIn(second, acc);
    await openChart(second);
    await second.getByRole('button', { name: tt('widget.objects') }).click();
    await expect(second.locator('.object-tree [role="treegrid"] [role="row"]')).toHaveCount(1);
});

test('signing out clears this browser and leaves the account alone', async ({ page }) => {
    const acc = await newAccount();
    await putServerSymbols(acc, ['FPT', 'HPG']);
    await signIn(page, acc);
    await openChart(page);
    await expectWatched(page, ['FPT', 'HPG']);
    await drawHorizontal(page);
    await expect.poll(() => serverDrawings(acc), SYNCED).toBe(1);

    await signOut(page);
    await watching(page, 0);
    for (const key of ['merix.watchlists', 'merix.sync', 'merix.drawings.FPT'])
        expect(await stored(page, key), key).toBeNull();
    expect(await serverSymbols(acc)).toEqual(['FPT', 'HPG']);
    expect(await serverDrawings(acc)).toBe(1);
});

test('the next account on the same browser starts without the data of the last one', async ({
    page,
}) => {
    const [first, second] = [await newAccount(), await newAccount()];
    // Không phải HPG: bố cục mặc định có sẵn mã ấy.
    await putServerSymbols(first, ['FPT', 'SSI']);
    await signIn(page, first);
    await openChart(page);
    await drawHorizontal(page);
    await expect.poll(() => serverDrawings(first), SYNCED).toBe(1);
    await signOut(page);

    await signIn(page, second);
    await openChart(page);
    await expectWatched(page, []);
    expect(await wholeStorage(page)).not.toContain('SSI');
    expect((await stored(page, 'merix.localBackup')) ?? '').not.toContain('FPT');
    // Một việc của chính người này lên tới máy chủ: mọi thứ gửi trước nó cũng đã tới.
    await addToWatchlist(page, 'VNM');
    await expect.poll(() => serverSymbols(second), SYNCED).toEqual(['VNM']);
    expect(await serverDrawings(second)).toBe(0);
});

test('wrong password, unverified email and the English page', async ({ page }) => {
    const [known, unverified] = [await newAccount(), uniqueAccount()];
    await page.goto('/account/sign-in');
    for (let i = 0; i < 3; i++) {
        await fillSignIn(page, known.email, `sai ${known.password}`);
        await expect(page.locator('#form-error')).toHaveText(t('error.LOGIN_FAILED'));
        // Email còn đó, mật khẩu thì không.
        await expect(field(page, t('auth.email'))).toHaveValue(known.email);
        await expect(field(page, t('auth.password'))).toHaveValue('');
    }

    await page.goto('/account/sign-up');
    await field(page, t('auth.email')).fill(unverified.email);
    await field(page, t('account.handle')).fill(unverified.handle);
    await field(page, t('account.displayName')).fill(unverified.displayName);
    await field(page, t('auth.password')).fill(unverified.password);
    await button(page, t('account.signUp')).click();
    await expect(page.getByText(t('account.checkInbox', unverified.email))).toBeVisible();
    await page.goto('/account/sign-in');
    await fillSignIn(page, unverified.email, unverified.password);
    await expect(page.locator('#form-error')).toHaveText(t('error.EMAIL_NOT_VERIFIED'));
    const before = await lastMailAt(unverified.email);
    expect(before).toBeDefined();
    await button(page, t('account.resend')).click();
    // Câu trả lời giống nhau dù có gửi hay không: chỉ hộp thư nói được là đã gửi.
    await expect(page.getByText(t('account.resent'))).toBeVisible();
    await expect.poll(() => lastMailAt(unverified.email), SYNCED).not.toBe(before);

    await page.goto('/en/account/sign-in');
    await expect(page.getByRole('heading', { name: 'Sign in to MERIX' })).toBeVisible();
    expect(await page.locator('main').innerText()).not.toMatch(DIACRITIC);
});

test('a forgotten password is replaced through the mail', async ({ page, device }) => {
    const acc = await newAccount();
    const other = await device();
    await signIn(other, acc);

    await page.goto('/account/forgot');
    await field(page, t('auth.email')).fill(acc.email);
    await button(page, t('account.sendLink')).click();
    await expect(page.getByText(t('account.forgotSent'))).toBeVisible();

    await openMailLink(page, acc.email, '/account/reset');
    const old = acc.password;
    // Phiên riêng của test bị thu hồi cùng lúc: lần gọi sau đăng nhập lại bằng mật khẩu mới.
    acc.password = `${old} mới`;
    acc.token = undefined;
    await field(page, t('account.newPassword')).fill(acc.password);
    await field(page, t('account.confirmPassword')).fill(acc.password);
    await button(page, t('account.resetButton')).click();
    await expect(page).toHaveURL(/\/account\?notice=reset$/);
    await expect(page.getByText(t('account.resetDone'))).toBeVisible();

    const third = await device();
    await third.goto('/account/sign-in');
    await fillSignIn(third, acc.email, old);
    await expect(third.locator('#form-error')).toHaveText(t('error.LOGIN_FAILED'));
    await fillSignIn(third, acc.email, acc.password);
    await expect(third).toHaveURL(/\/account$/);
});

test('the admin area sends an ordinary account back', async ({ page }) => {
    await signIn(page, await newAccount());
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/account\?notice=adminRequired$/);
    await expect(page.getByText(t('account.adminRequired'))).toBeVisible();
});

test('a visitor never calls the account API nor loads the sync chunk', async ({ page }) => {
    const calls: string[] = [];
    page.on('request', (r) => {
        const { pathname } = new URL(r.url());
        if (/^\/api\/account\/|^\/_astro\/sync\./.test(pathname)) calls.push(pathname);
    });
    for (const path of ['/', '/asset/FPT']) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
    }
    await openChart(page);
    await drawHorizontal(page);
    await pickRange(page, '1Y');
    await page.waitForLoadState('networkidle');
    await openChart(page);
    expect(calls).toEqual([]);
    // Tên chunk ở phép kiểm trên phải còn đúng: đăng nhập thì chunk đó được tải.
    await signIn(page, await newAccount());
    await expect.poll(() => calls.some((path) => path.startsWith('/_astro/sync.'))).toBe(true);
    await expect.poll(() => calls).toContain('/api/account/sync');
});

test('the layout of the account is there before the chart is drawn', async ({ page }) => {
    const acc = await newAccount();
    await signIn(page, acc);
    await openChart(page);
    await pickRange(page, '1Y');
    await expect.poll(async () => rangeOf(await serverDoc(acc, 'workspace')), SYNCED).toBe('1Y');
    // Lần mở đầu của một máy khác: kho trống, bố cục phải tới trước khi terminal đọc kho. Đồng hồ của
    // trang đứng yên tới khi kéo xong, nên máy chậm không làm mức chờ 800 ms của terminal hết trước.
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 60_000);
    await page.evaluate(() => localStorage.clear());
    await page.goto('/asset/FPT');
    const synced = async () => JSON.parse((await stored(page, 'merix.sync')) ?? '{}').lastSyncAt;
    await expect.poll(synced, SYNCED).toBeTruthy();
    await page.clock.resume();
    await chartReady(page);
    await expect(rangeButton(page, '1Y')).toHaveAttribute('aria-pressed', 'true');
    await expect(notices(page)).toHaveCount(0);
});

test('a slow first pull offers a reload that applies the layout', async ({ page }) => {
    const acc = await newAccount();
    await signIn(page, acc);
    await openChart(page);
    await pickRange(page, '1Y');
    await expect.poll(async () => rangeOf(await serverDoc(acc, 'workspace')), SYNCED).toBe('1Y');
    await page.evaluate(() => localStorage.clear());

    let release!: () => void;
    const shut = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/api/account/sync', async (route) => {
        await shut;
        await route.continue();
    });
    await openChart(page);
    await expect(rangeButton(page, '1Y')).toHaveAttribute('aria-pressed', 'false');
    release();
    await reloadNotice(page).click();
    await chartReady(page);
    await expect(rangeButton(page, '1Y')).toHaveAttribute('aria-pressed', 'true');
    expect(rangeOf(await serverDoc(acc, 'workspace'))).toBe('1Y');
});

test('a layout changed elsewhere is offered when the tab is shown again', async ({ page }) => {
    const acc = await newAccount();
    // Đồng hồ giả từ trước khi trang chạy: chỉ kéo lại khi thẻ đã ẩn quá một phút.
    await page.clock.install();
    await signIn(page, acc);
    await openChart(page);
    await pickRange(page, '3M');
    await expect.poll(async () => rangeOf(await serverDoc(acc, 'workspace')), SYNCED).toBe('3M');

    const body = (await serverDoc<{ slots: { range: string }[] }>(acc, 'workspace'))!;
    body.slots[0]!.range = '1Y';
    await putServerDoc(acc, 'workspace', body);
    await setHidden(page, true);
    await page.clock.fastForward(61_000);
    await setHidden(page, false);
    const reload = reloadNotice(page);
    await expect(reload).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('reload-notice.png') });
    await page.setViewportSize({ width: 360, height: 740 });
    await expect(reload).toBeInViewport({ ratio: 1 });
    expect(await horizontalOverflow(page, '.terminal-notices')).toEqual([]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await reload.click();
    await chartReady(page);
    await expect(rangeButton(page, '1Y')).toHaveAttribute('aria-pressed', 'true');
    expect(rangeOf(await serverDoc(acc, 'workspace'))).toBe('1Y');
});

test('first chart frame under 1.5 s while signed in', async ({ page, request }) => {
    const acc = await newAccount();
    await putServerSymbols(acc, ['FPT', 'HPG']);
    await signIn(page, acc);
    await openChart(page);
    await drawHorizontal(page);
    await pickRange(page, '1Y');
    await expect.poll(() => serverDrawings(acc), SYNCED).toBe(1);
    await expect.poll(async () => rangeOf(await serverDoc(acc, 'workspace')), SYNCED).toBe('1Y');
    await request.get('/api/market?kind=bars&symbol=FPT&limit=500');
    // Máy mới của người này: phải kéo cả bố cục và hình vẽ trước khung đầu.
    await page.evaluate(() => localStorage.clear());
    await page.goto('/asset/FPT');
    const first = () =>
        page.evaluate(
            () => performance.getEntriesByName('merix:first-chart-frame')[0]?.startTime ?? null,
        );
    await expect.poll(first).not.toBeNull();
    const startTime = (await first())!;
    // Khung đầu của một trang chưa nhận dữ liệu tài khoản không phải là khung cần đo.
    await expect(rangeButton(page, '1Y')).toHaveAttribute('aria-pressed', 'true');
    test.info().annotations.push({
        type: 'first-chart-frame-signed-in',
        description: `${startTime.toFixed(0)} ms`,
    });
    console.log(`first-chart-frame, signed in ${startTime.toFixed(0)} ms`);
    expect(startTime).toBeLessThan(1500);
});

test('the account pages fit a narrow phone', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    for (const path of ['sign-in', 'sign-up', 'forgot', 'verify', 'reset']) {
        await page.goto(`/account/${path}`);
        expect(await horizontalOverflow(page, 'main'), path).toEqual([]);
    }
    await signIn(page, await newAccount());
    await expect(page.locator('[data-sync-status]')).not.toHaveText('');
    expect(await horizontalOverflow(page, 'main')).toEqual([]);
    await page.goto('/en/account');
    await expect(page.locator('[data-sync-status]')).toHaveText(/^Synced at/);
});
