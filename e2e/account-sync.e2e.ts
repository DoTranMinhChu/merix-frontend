import { spawn } from 'node:child_process';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { chromium, expect, type Page } from '@playwright/test';
import {
    accountBox,
    addToWatchlist,
    at,
    BACKEND,
    button,
    chartReady,
    drawHorizontal,
    expireSession,
    field,
    fillSignIn,
    forgetAccounts,
    localDrawings,
    newAccount,
    notices,
    openChart,
    openPulled,
    pageReload,
    pickRange,
    pressHorizontal,
    pressSignOut,
    profile,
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
    snapshot,
    stored,
    SYNCED,
    t,
    test,
    watchRows,
    wholeStorage,
    type TestAccount,
} from './account';
import { horizontalOverflow } from './overflow';

// Những ca mà test đơn vị chỉ giả lập: hai thẻ thật với Web Locks thật, đổi người ở một thẻ khi thẻ
// kia đang mở biểu đồ, trang đóng ngay sau lần sửa, mất mạng, kho gần đầy, nút Quay lại.

test.describe.configure({ timeout: 90_000 });
test.afterAll(forgetAccounts);

const API = '**/api/account/**';
const layoutOf = async (acc: TestAccount) => rangeOf(await serverDoc(acc, 'workspace'));

/** Tài khoản có danh mục và một hình trên máy chủ: thứ không được lọt sang ai khác. */
async function accountWithData(page: Page): Promise<TestAccount> {
    const acc = await newAccount();
    await putServerSymbols(acc, ['FPT', 'HPG']);
    await signIn(page, acc);
    await openChart(page);
    await expect(watchRows(page)).toHaveText(['FPT', 'HPG']);
    await drawHorizontal(page, 0.3);
    await pickRange(page, '1Y');
    await expect.poll(() => serverDrawings(acc), SYNCED).toBe(1);
    await expect.poll(() => layoutOf(acc), SYNCED).toBe('1Y');
    return acc;
}

/** Không có gì của người khác trong tài khoản trống này. */
async function expectUntouched(acc: TestAccount): Promise<void> {
    expect(await serverSymbols(acc)).toEqual([]);
    expect((await snapshot(acc)).documents.filter((d) => d.kind === 'drawings')).toEqual([]);
    expect(await layoutOf(acc)).not.toBe('1Y');
}

test('two tabs change the account at the same time, one push at a time', async ({ page }) => {
    const acc = await accountWithData(page);
    const other = await page.context().newPage();
    await openChart(other);

    // Giữ lần ghi đầu của thẻ một trên đường đi: thẻ hai phải chờ khoá thật, không gửi chen vào.
    let release!: () => void;
    const shut = new Promise<void>((resolve) => (release = resolve));
    const writes: string[] = [];
    await page.context().route(API, async (route) => {
        if (route.request().method() === 'PUT') {
            const tab = route.request().frame().page() === page ? 'one' : 'two';
            writes.push(tab);
            if (tab === 'one') await shut;
        }
        await route.continue();
    });
    await drawHorizontal(page, 0.5);
    await expect.poll(() => writes).toEqual(['one']);
    await drawHorizontal(other, 0.7);
    await addToWatchlist(other, 'VNM');
    const waiting = () =>
        other.evaluate(async () => (await navigator.locks.query()).pending!.map((l) => l.name));
    await expect.poll(waiting, SYNCED).toEqual(['merix-sync']);
    expect(writes).toEqual(['one']);
    release();

    await expect.poll(() => serverDrawings(acc), SYNCED).toBe(3);
    await expect.poll(() => serverSymbols(acc), SYNCED).toEqual(['FPT', 'HPG', 'VNM']);
    // Cả hai thẻ thấy đủ, không thẻ nào báo gì.
    for (const tab of [page, other]) {
        await expect(watchRows(tab)).toHaveText(['FPT', 'HPG', 'VNM']);
        await expect(notices(tab)).toHaveCount(0);
    }
});

test('signing out in one tab: an open chart brings nothing back and gives nothing away', async ({
    page,
}) => {
    const first = await accountWithData(page);
    const second = await newAccount();
    const other = await page.context().newPage();
    await signOut(other);

    await expect(reloadNotice(page)).toBeVisible();
    expect(await stored(page, 'merix.sync')).toBeNull();
    // Người ngồi trước máy vẫn bấm vào biểu đồ đang mở.
    await pressHorizontal(page, 0.6);
    await pickRange(page, '3M');
    await signIn(other, second);
    // Khách ngồi sau không được thấy lại bố cục hay hình của người vừa đăng xuất. Hỏi sau lần đăng
    // nhập: hình vẽ chỉ được ghi sau 150 ms.
    for (const key of ['merix.workspace', 'merix.drawings.FPT'])
        expect(await stored(page, key), key).toBeNull();
    await openChart(other);
    await expect(watchRows(other)).toHaveCount(0);
    await addToWatchlist(other, 'VNM');
    await expect.poll(() => serverSymbols(second), SYNCED).toEqual(['VNM']);
    expect(await serverDrawings(second)).toBe(0);
    expect(await localDrawings(other)).toBe(0);
    expect(await layoutOf(second)).not.toBe('3M');

    await reloadNotice(page).click();
    await chartReady(page);
    await expect(accountBox(page)).toContainText(`@${second.handle}`);
    await expect(watchRows(page)).toHaveText(['VNM']);
    expect(await localDrawings(page)).toBe(0);
    // Tài khoản đầu còn nguyên những gì đã có lúc đăng xuất.
    expect(await serverSymbols(first)).toEqual(['FPT', 'HPG']);
    expect(await serverDrawings(first)).toBe(1);
    expect(await layoutOf(first)).toBe('1Y');
});

test('another account signs in while a chart of the first one is open', async ({ page }) => {
    const first = await accountWithData(page);
    const second = await newAccount();
    const other = await page.context().newPage();
    // Phiên hết hạn, không ai đăng xuất: biểu đồ của người đầu vẫn đang chạy đồng bộ.
    await expireSession(page.context());
    await signIn(other, second);

    await expect(reloadNotice(page)).toBeVisible();
    await pressHorizontal(page, 0.6);
    await pickRange(page, '3M');
    // Đợt đẩy của người mới đi sau các lần sửa đó.
    await openChart(other);
    await expect(watchRows(other)).toHaveCount(0);
    await addToWatchlist(other, 'VNM');
    await expect.poll(() => serverSymbols(second), SYNCED).toEqual(['VNM']);
    expect(await serverDrawings(second)).toBe(0);
    expect(await layoutOf(second)).not.toBe('3M');
    expect(await localDrawings(other)).toBe(0);

    // Thẻ bị bỏ lại mà không còn ai nhìn thì tự tải lại thành trang của người mới.
    await setHidden(page, true);
    await expect(accountBox(page)).toContainText(`@${second.handle}`);
    await chartReady(page);
    await expect(watchRows(page)).toHaveText(['VNM']);
    expect(await serverDrawings(first)).toBe(1);
    expect(await layoutOf(first)).toBe('1Y');
});

test('a page of one account cannot write with the session of another', async ({ page, device }) => {
    const first = await accountWithData(page);
    const second = await newAccount();
    // Cookie đã là của người mới mà chưa trang nào của họ chạy: trang cũ chưa được ai báo.
    const elsewhere = await device();
    await signIn(elsewhere, second);
    await expireSession(page.context());
    await page.context().addCookies(await elsewhere.context().cookies());
    const refused = page.waitForResponse(
        (r) => r.url().includes('/api/account/documents/') && r.request().method() === 'PUT',
    );
    await drawHorizontal(page, 0.6);
    expect((await refused).status()).toBe(401);
    await expect(reloadNotice(page)).toBeVisible();
    await expectUntouched(second);
    expect(await serverDrawings(first)).toBe(1);
});

test('a chart opened before signing in does not replace the layout of the account', async ({
    page,
    device,
}) => {
    const acc = await accountWithData(await device());
    await openChart(page);
    const other = await page.context().newPage();
    await signIn(other, acc);

    await expect(reloadNotice(page)).toBeVisible();
    await pickRange(page, '3M');
    await pressHorizontal(page, 0.6);
    await addToAccount(other, acc);
    expect(await layoutOf(acc)).toBe('1Y');
    expect(await serverDrawings(acc)).toBe(1);
    await reloadNotice(page).click();
    await expect(accountBox(page)).toContainText(`@${acc.handle}`);
    await chartReady(page);
    expect(await localDrawings(page)).toBe(1);
    expect(rangeOf(JSON.parse((await stored(page, 'merix.workspace'))!))).toBe('1Y');
});

/** Một thay đổi mới từ thẻ này tới máy chủ: những gì thẻ khác ghi trước đó cũng đã có dịp đi theo. */
async function addToAccount(tab: Page, acc: TestAccount): Promise<void> {
    await openChart(tab);
    await addToWatchlist(tab, 'VNM');
    await expect.poll(() => serverSymbols(acc), SYNCED).toEqual(['FPT', 'HPG', 'VNM']);
}

test('the reload offered on a form page does not send the form again', async ({ page }) => {
    const [first, second] = [await newAccount(), await newAccount()];
    await signIn(page, first);
    await field(page, t('account.displayName')).fill('Tên của người đầu');
    await button(page, t('account.save')).click();
    await expect(page.getByText(t('account.saved'))).toBeVisible();

    const other = await page.context().newPage();
    await expireSession(page.context());
    await signIn(other, second);
    const methods: string[] = [];
    page.on('request', (r) => r.isNavigationRequest() && methods.push(r.method()));
    await pageReload(page).click();
    await expect(accountBox(page)).toHaveAccessibleName(t('account.menu', second.handle));
    expect(methods).toEqual(['GET']);
    expect((await profile(first)).displayName).toBe('Tên của người đầu');
    expect((await profile(second)).displayName).toBe(second.displayName);
});

for (const how of ['leaving', 'closing'] as const)
    test(`an edit just before ${how} the page reaches the account`, async ({ page }) => {
        const acc = await newAccount();
        await signIn(page, acc);
        await openPulled(page, '/chart/FPT');
        await chartReady(page);
        await drawHorizontal(page);
        // Trang trống không chạy gì, và 1,5 giây chờ chưa qua: chỉ request `keepalive` gửi được.
        if (how === 'leaving') await page.goto('about:blank');
        else await page.close({ runBeforeUnload: true });
        await expect.poll(() => serverDrawings(acc), SYNCED).toBe(1);
    });

test('an edit made offline is sent when the network is back', async ({ page, context }) => {
    const acc = await accountWithData(page);
    await context.setOffline(true);
    const failed = page.waitForEvent('requestfailed', (r) => r.url().includes('/api/account/'));
    await drawHorizontal(page, 0.6);
    await failed;
    expect(await serverDrawings(acc)).toBe(1);
    await context.setOffline(false);
    // Không ai làm gì thêm: lần thử lại tự chạy.
    await expect.poll(() => serverDrawings(acc), { timeout: 30_000 }).toBe(2);
    await expect(notices(page)).toHaveCount(0);
});

/**
 * Sửa khi phiên đã hết rồi rời trang, để thay đổi chỉ có trên máy này. Không giả bằng `route` hay mất
 * mạng: cả hai đều không chặn được request `keepalive` gửi lúc trang đóng.
 */
async function editUnsent(page: Page, edit: () => Promise<void>): Promise<void> {
    await expireSession(page.context());
    await edit();
    // Câu báo phiên đã hết: từ đây trang không gửi gì nữa.
    await expect(notices(page)).toHaveCount(1, SYNCED);
    await page.goto('about:blank');
}

test('unsent work at sign-out: stay, sign out anyway, and it comes back', async ({ page }) => {
    const acc = await accountWithData(page);
    const next = await newAccount();
    const sync = async () => JSON.parse((await stored(page, 'merix.sync'))!);
    const session = await page.context().cookies();
    await editUnsent(page, () => drawHorizontal(page, 0.6));
    await page.context().addCookies(session);
    // Tài khoản không nhận được thay đổi nào, nhưng trang vẫn mở được.
    await page.route(API, (route) =>
        route.request().method() === 'GET' ? route.continue() : route.abort(),
    );

    await page.goto('/account');
    await pressSignOut(page);
    const question = page.getByRole('alert');
    await expect(question).toContainText(at('signOutKept'));
    await question.getByRole('button', { name: at('signOutStay') }).click();
    await expect(question).toHaveCount(0);
    await expect(accountBox(page)).toHaveAccessibleName(t('account.menu', acc.handle));
    await expect.poll(() => localDrawings(page)).toBe(2);
    expect((await sync()).docs['drawings/FPT'].dirty).toBe(true);

    await page.setViewportSize({ width: 360, height: 740 });
    await pressSignOut(page);
    await expect(question).toBeVisible();
    expect(await horizontalOverflow(page, 'main')).toEqual([]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await question.getByRole('button', { name: at('signOutAnyway') }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(accountBox(page)).toHaveText(t('auth.signIn'));
    await page.unroute(API);

    // Khách và người kế tiếp không thấy và không nhận gì.
    await openChart(page);
    await expect(watchRows(page)).toHaveCount(0);
    expect(await localDrawings(page)).toBe(0);
    await signIn(page, next);
    await openChart(page);
    expect(await localDrawings(page)).toBe(0);
    await signOut(page);
    await expectUntouched(next);

    await signIn(page, acc);
    await expect.poll(() => serverDrawings(acc), SYNCED).toBe(2);
    await openChart(page);
    expect(await localDrawings(page)).toBe(2);
});

test('unsent work of an expired session does not reach the next account', async ({ page }) => {
    const first = await accountWithData(page);
    const second = await newAccount();
    await editUnsent(page, async () => {
        await drawHorizontal(page, 0.6);
        await pickRange(page, '3M');
    });

    // Đăng nhập thẳng, không qua đăng xuất: dữ liệu của người trước còn nguyên trên máy lúc này.
    await signIn(page, second);
    await expect(page.locator('[data-sync-status]')).not.toHaveText('');
    expect(await stored(page, 'merix.drawings.FPT')).toBeNull();
    expect(await stored(page, 'merix.localBackup')).toBeNull();
    await openChart(page);
    await addToWatchlist(page, 'VNM');
    await expect.poll(() => serverSymbols(second), SYNCED).toEqual(['VNM']);
    expect(await serverDrawings(second)).toBe(0);
    expect(await layoutOf(second)).not.toBe('3M');
    expect(await serverDrawings(first)).toBe(1);
    await signOut(page);

    await signIn(page, first);
    await expect.poll(() => serverDrawings(first), SYNCED).toBe(2);
    await expect.poll(() => layoutOf(first), SYNCED).toBe('3M');
    expect(await serverSymbols(first)).toEqual(['FPT', 'HPG']);
});

test('signing out does not wait for an API or a chunk that never answers', async ({ page }) => {
    const acc = await accountWithData(page);
    const never = () => new Promise<void>(() => {});
    await page.goto('/account');
    await expect(page.locator('[data-sync-status]')).not.toHaveText('');
    await page.route(API, never);
    await page.route(/\/_astro\/prompts\.[\w-]+\.js$/, never);
    await page.evaluate(() => {
        // Một thay đổi chưa gửi, để câu hỏi (chunk đang treo) là việc phải làm.
        const key = 'merix.shortcuts';
        localStorage.setItem(key, JSON.stringify({ version: 1, overrides: {} }));
        dispatchEvent(new CustomEvent('merix-local-write', { detail: key }));
    });
    const started = Date.now();
    await button(page, t('account.signOut')).click();
    await expect(accountBox(page)).toHaveText(t('auth.signIn'), { timeout: 12_000 });
    const took = Date.now() - started;
    test.info().annotations.push({ type: 'sign-out-hanging', description: `${took} ms` });
    expect(took).toBeLessThan(9000);
    expect(await stored(page, 'merix.shortcuts')).toBeNull();
    expect(await stored(page, 'merix.sync')).toBeNull();
    // Việc chưa gửi được cất dưới tên chủ.
    expect(await stored(page, `merix.sync.kept.${(await profile(acc)).id}`)).toContain('shortcuts');
});

test('the same person signs in again in a second tab: the first one goes on syncing', async ({
    page,
}) => {
    const acc = await newAccount();
    await signIn(page, acc);
    await openPulled(page, '/asset/FPT');
    const other = await page.context().newPage();
    await expireSession(page.context());
    await signIn(other, acc);

    // Không tải lại, không rời thẻ: hai cửa sổ cạnh nhau. Thẻ đầu không gọi gì trong lúc mất phiên.
    await page.locator('#asset-watch').click();
    await expect.poll(() => serverSymbols(acc), SYNCED).toEqual(['FPT']);
    await expect(pageReload(page)).toHaveCount(0);
});

test('signing out and in again in a second tab restarts the first one in place', async ({
    page,
}) => {
    const acc = await newAccount();
    await signIn(page, acc);
    await openPulled(page, '/asset/FPT');
    const loads: string[] = [];
    page.on('request', (r) => r.isNavigationRequest() && loads.push(r.url()));
    const other = await page.context().newPage();
    await signOut(other);
    await expect(pageReload(page)).toBeVisible();

    await signIn(other, acc);
    await expect(pageReload(page)).toHaveCount(0);
    await page.locator('#asset-watch').click();
    await expect.poll(() => serverSymbols(acc), SYNCED).toEqual(['FPT']);
    await expect(pageReload(page)).toHaveCount(0);
    expect(loads).toEqual([]);
});

test('a mark that never synced does not restart the first tab', async ({ page }) => {
    const acc = await newAccount();
    await signIn(page, acc);
    await openPulled(page, '/asset/FPT');
    const pulls: number[] = [];
    page.on('response', (r) => r.url().endsWith('/api/account/sync') && pulls.push(r.status()));
    const other = await page.context().newPage();
    await signOut(other);
    await expect(pageReload(page)).toBeVisible();
    // Dấu như của một thẻ cũ ghi khi không còn ai đăng nhập. Khởi động lại vì nó thì gặp ngay một 401.
    const mark = { version: 1, docs: {}, lists: {}, lastSyncAt: null };
    const { id: userId } = await profile(acc);
    await other.evaluate(
        (value) => localStorage.setItem('merix.sync', value),
        JSON.stringify({ ...mark, userId }),
    );

    await signIn(other, acc);
    await expect(pageReload(page)).toHaveCount(0);
    await expect.poll(() => pulls.length).toBeGreaterThan(0);
    expect(pulls).toEqual([200]);
});

test('the chart of the next person never shows the layout left behind, even before the server answers', async ({
    page,
}) => {
    const first = await accountWithData(page);
    const second = await newAccount();
    const other = await page.context().newPage();
    // Không ai đăng xuất, và máy chủ chưa trả lời lượt kéo nào của người mới.
    await expireSession(page.context());
    let release!: () => void;
    const shut = new Promise<void>((resolve) => (release = resolve));
    await page.context().route('**/api/account/sync', async (route) => {
        await shut;
        await route.continue();
    });
    await signIn(other, second);
    await openChart(other);
    await expect(rangeButton(other, '1Y')).toHaveAttribute('aria-pressed', 'false');
    await expect(watchRows(other)).toHaveCount(0);
    expect(await localDrawings(other)).toBe(0);
    await expect(reloadNotice(page)).toBeVisible();

    release();
    await addToWatchlist(other, 'VNM');
    await expect.poll(() => serverSymbols(second), SYNCED).toEqual(['VNM']);
    expect(await serverDrawings(second)).toBe(0);
    expect(await layoutOf(second)).not.toBe('1Y');
    expect(await serverDrawings(first)).toBe(1);
    expect(await layoutOf(first)).toBe('1Y');
});

/** Server của trang với một backend mà phần đăng nhập có lúc không trả lời. */
async function siteWithSilentAuth() {
    const baseURL = 'http://[::1]:4412';
    const up = async () => (await fetch(`${baseURL}/healthz`).catch(() => null))?.ok ?? false;
    // Server bị bỏ quên của lượt trước trỏ tới một proxy đã tắt.
    if (await up()) throw new Error('port 4412 is taken by another server');
    let silent = false;
    const held = new Set<http.ServerResponse>();
    const proxy = http.createServer((req, res) => {
        if (silent && req.url!.startsWith('/api/v1/auth/')) return void held.add(res);
        const { method, headers } = req;
        const ask = http.request(new URL(req.url!, BACKEND), { method, headers }, (answer) => {
            res.writeHead(answer.statusCode!, answer.headers);
            answer.pipe(res);
        });
        ask.on('error', () => res.destroy());
        req.pipe(ask);
    });
    await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done));
    const backend = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
    const server = spawn(process.execPath, ['server.mjs'], {
        env: { ...process.env, PORT: '4412', HOST: '::1', BACKEND_URL: backend },
        stdio: 'ignore',
    });
    const close = () => {
        server.kill();
        proxy.close();
        proxy.closeAllConnections();
    };
    const started = () => {
        if (server.exitCode !== null) throw new Error(`server.mjs exited: ${server.exitCode}`);
        return up();
    };
    try {
        await expect.poll(started, { timeout: 20_000 }).toBe(true);
    } catch (error) {
        close();
        throw error;
    }
    return {
        baseURL,
        close,
        hold: () => (silent = true),
        release() {
            silent = false;
            for (const res of held) res.destroy();
            held.clear();
        },
    };
}

test('a backend that does not answer when the session is due signs nobody out', async ({
    device,
}) => {
    const site = await siteWithSilentAuth();
    try {
        const page = await device({ baseURL: site.baseURL });
        const acc = await accountWithData(page);
        // Access token đã hết hạn, refresh token còn: trang kế tiếp phải hỏi backend.
        site.hold();
        await page.context().clearCookies({ name: 'merix_at' });
        await openChart(page);
        expect(await localDrawings(page)).toBe(1);
        await expect(watchRows(page)).toHaveText(['FPT', 'HPG']);
        await drawHorizontal(page, 0.6);

        site.release();
        await openChart(page);
        await expect(accountBox(page)).toContainText(`@${acc.handle}`);
        await expect.poll(() => serverDrawings(acc), SYNCED).toBe(2);
        expect(await localDrawings(page)).toBe(2);
        expect(await serverSymbols(acc)).toEqual(['FPT', 'HPG']);
    } finally {
        site.close();
    }
});

/** Lấp kho của trình duyệt, chừa đúng `free` ký tự. */
const fillStorage = (page: Page, free: number) =>
    page.evaluate((room) => {
        const key = 'e2e.filler';
        localStorage.removeItem(key);
        let size = 0;
        for (let step = 2 ** 23; step >= 1; step = Math.floor(step / 2)) {
            try {
                localStorage.setItem(key, 'x'.repeat(size + step));
                size += step;
            } catch {
                /* Bước này quá lớn. */
            }
        }
        localStorage.setItem(key, 'x'.repeat(size - room));
    }, free);

test('browser storage nearly full: nothing is lost and it recovers', async ({ page }) => {
    const acc = await newAccount();
    // Bản của tài khoản nặng khoảng 300 KB, máy này chỉ còn chỗ cho phần nhỏ hơn nhiều.
    const heavy = {
        version: 1,
        templates: [{ id: 'nang', name: 'Mẫu nặng', note: 'x'.repeat(300_000) }],
    };
    await putServerDoc(acc, 'chartTemplates', heavy);
    await putServerSymbols(acc, ['FPT', 'HPG']);
    await page.goto('/');
    await fillStorage(page, 60_000);
    await signIn(page, acc);
    await openChart(page);
    // Phần vừa chỗ thì vào, phần không vừa thì ở lại máy chủ, và người dùng được biết.
    await expect(watchRows(page)).toHaveText(['FPT', 'HPG']);
    await expect(notices(page).filter({ hasText: at('data.chartTemplates') })).toBeVisible();
    expect(await stored(page, 'merix.chartTemplates')).toBeNull();
    await drawHorizontal(page);
    await expect.poll(() => serverDrawings(acc), SYNCED).toBe(1);
    expect(await serverDoc(acc, 'chartTemplates')).toEqual(heavy);

    // Không còn cả chỗ cho dấu của một lần sửa: lần sửa không được mất trong im lặng.
    await fillStorage(page, 5);
    await pressHorizontal(page, 0.7);
    await expect(notices(page).filter({ hasNotText: at('data.chartTemplates') })).not.toHaveCount(
        0,
    );
    expect(await localDrawings(page)).toBe(1);

    // Có chỗ lại thì mọi thứ về đủ.
    await page.evaluate(() => localStorage.removeItem('e2e.filler'));
    await openChart(page);
    await expect.poll(async () => (await stored(page, 'merix.chartTemplates')) !== null).toBe(true);
    await drawHorizontal(page, 0.4);
    await expect.poll(() => serverDrawings(acc), SYNCED).toBeGreaterThanOrEqual(2);
    expect(await serverDoc(acc, 'chartTemplates')).toEqual(heavy);
    await signOut(page);
    expect(await wholeStorage(page)).not.toContain('Mẫu nặng');
});

// `Playwright` tắt bộ nhớ đệm quay lại (bfcache) của trình duyệt; chạy cả hai cách.
for (const cached of [false, true])
    test(`Back after signing in and out, ${cached ? 'with' : 'without'} the back/forward cache`, async ({
        baseURL,
        locale,
    }) => {
        const browser = await chromium.launch({
            channel: 'msedge',
            ignoreDefaultArgs: cached ? ['--disable-back-forward-cache'] : [],
        });
        try {
            const context = await browser.newContext({ baseURL, locale });
            const page = await context.newPage();
            await page.addInitScript(() => {
                const loads = Number(sessionStorage.getItem('e2e.loads'));
                sessionStorage.setItem('e2e.loads', String(loads + 1));
                addEventListener('pageshow', (e) => {
                    if (e.persisted) sessionStorage.setItem('e2e.restored', '1');
                });
            });
            const loads = () => page.evaluate(() => Number(sessionStorage.getItem('e2e.loads')));
            /** Lùi hai trang tới biểu đồ, rồi chờ nó được dựng lại từ máy chủ. */
            const backToChart = async () => {
                const before = await loads();
                await page.evaluate(() => void setTimeout(() => history.go(-2)));
                await expect(async () => {
                    expect(await loads()).toBeGreaterThan(before);
                }).toPass(SYNCED);
                await expect(page).toHaveURL(/\/chart\/FPT$/);
            };
            const acc = await newAccount();
            await putServerSymbols(acc, ['FPT', 'HPG']);
            await putServerDoc(acc, 'workspace', {
                version: 3,
                layout: 'single',
                slots: [{ symbol: 'FPT', range: '1Y', indicators: [] }],
            });

            // Khách mở biểu đồ, đăng nhập từ thanh trên, rồi quay lại trang của lúc còn là khách.
            await openChart(page);
            await accountBox(page).click();
            await fillSignIn(page, acc.email, acc.password);
            await expect(accountBox(page)).toContainText(`@${acc.handle}`);
            await chartReady(page);
            await expect(watchRows(page)).toHaveText(['FPT', 'HPG']);
            await backToChart();
            await expect(accountBox(page)).toContainText(`@${acc.handle}`);
            await chartReady(page);
            await expect(watchRows(page)).toHaveText(['FPT', 'HPG']);
            const restored = await page.evaluate(() => sessionStorage.getItem('e2e.restored'));
            expect(restored).toBe(cached ? '1' : null);
            // Trang của khách không ghi bố cục của nó lên tài khoản.
            await addToWatchlist(page, 'VNM');
            await expect.poll(() => serverSymbols(acc), SYNCED).toEqual(['FPT', 'HPG', 'VNM']);
            expect(await layoutOf(acc)).toBe('1Y');

            // Đăng xuất rồi quay lại biểu đồ: không còn gì của tài khoản, kể cả sau một lần sửa.
            await signOut(page);
            await backToChart();
            await expect(accountBox(page)).toHaveText(t('auth.signIn'));
            await chartReady(page);
            await expect(watchRows(page)).toHaveCount(0);
            expect(await stored(page, 'merix.sync')).toBeNull();
            expect((await stored(page, 'merix.workspace')) ?? '').not.toContain('1Y');
            await pickRange(page, '3M');
            expect(await stored(page, 'merix.watchlists')).toBeNull();
            expect(await layoutOf(acc)).toBe('1Y');
        } finally {
            await browser.close();
        }
    });
