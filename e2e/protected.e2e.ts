import { expect, type Locator, type Page } from '@playwright/test';
import {
    BACKEND,
    call,
    fillSignIn,
    forgetAccounts,
    me,
    newAccount,
    openChart,
    signIn,
    t,
    test,
    tt,
    type TestAccount,
} from './account';
import {
    cell,
    csvDates,
    drag,
    hover,
    open,
    plot,
    searchSymbol,
    seed,
    visibleCsv,
    workspace,
} from './chart';
import {
    addToChart,
    codeBox,
    draftItem,
    editor,
    et,
    hasNumber,
    lastOffset,
    legendRow,
    levelChoice,
    offsetFormula,
    openEditor,
    problems,
    publish,
    publishByApi,
    publishHidden,
    publishPanel,
    saveAs,
    uniqueSlug,
    watch,
    write,
} from './formulas';
import { contains, listen, secretFormula } from './leaks';

// Công thức ẩn từ đầu tới cuối (project `desktop`): không lộ mã, cùng con số với bản mở, gọi như hàm,
// đổi mức, gỡ, quản trị đọc mã, phát lại, dịch vụ tính bận. Bài đăng không cần thư viện thì đưa ra
// khỏi đó ngay (`publishHidden`).

test.afterAll(forgetAccounts);
test.beforeEach(() => test.setTimeout(120_000));

const RUN = /\/api\/library\/(?:run\/\d+|draft-run)$/;

/** Những lần trang nhờ máy chủ tính, từ lúc gọi hàm này. */
function serverRuns(page: Page): string[] {
    const sent: string[] = [];
    page.on('request', (request) => {
        const { pathname } = new URL(request.url());
        if (RUN.test(pathname)) sent.push(pathname);
    });
    return sent;
}

const values = (row: Locator) => row.locator('.legend-value').allTextContents();
const lib = (versionId: number) => ({ id: `lib:${versionId}:a`, defId: `lib:${versionId}` });
const legendError = (page: Page) => cell(page).locator('.legend-error');

/** Câu trả lời thô của backend cho người gọi nó thẳng, không qua trang. */
async function raw(path: string, acc: TestAccount, body?: object) {
    const res = await fetch(`${BACKEND.origin}/api/v1/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: `Bearer ${acc.token}`, 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body),
    });
    return { status: res.status, text: await res.text() };
}

test('the leak check sees a word however it is written', () => {
    const { source, words } = secretFormula('Đường ẩn');
    // Từng chuỗi một: chuỗi có dấu và ký tự lạ thì mỗi kiểu viết một khác.
    for (const word of words) {
        const secret = { source, words: [word] };
        const encoded = [
            source,
            JSON.stringify({ source }),
            JSON.stringify(JSON.stringify({ source })),
            encodeURIComponent(source),
            String(new URLSearchParams({ source })),
            ...[0, 1, 2].map((pad) => Buffer.from('.'.repeat(pad) + source).toString('base64url')),
            Buffer.from(source).toString('hex').toUpperCase(),
        ];
        expect(encoded.map((text) => contains(text, secret))).toEqual(encoded.map(() => true));
        expect(contains(secretFormula('Đường ẩn').source, secret)).toBe(false);
    }
});

test('the source of a hidden indicator reaches nobody but its author', async ({ page, device }) => {
    test.setTimeout(240_000);
    const author = await newAccount();
    const slug = uniqueSlug();
    const name = `Ẩn ${slug}`;
    const secret = secretFormula('Đường ẩn');
    await signIn(page, author);
    await openChart(page);
    await openEditor(page);
    await write(page, secret.source);
    await saveAs(page, name);
    await publish(page, slug, '1.0.0', {}, 'PROTECTED');
    const [own] = await me<{ card: { latestVersionId: number } }[]>(author, 'GET', '/indicators');
    const versionId = own!.card.latestVersionId;

    const visitor = await device();
    const ear = listen(visitor);
    await visitor.goto(`/library?q=${slug}`);
    await expect(visitor.locator('.lib-item')).toContainText(t('library.protected'));
    await ear.settle();
    await visitor.getByRole('link', { name }).click();
    await expect(visitor.getByText(t('indicatorPage.protectedTitle'))).toBeVisible();
    await expect(visitor.getByRole('link', { name: t('indicatorPage.fork') })).toHaveCount(0);
    await expect(visitor.locator('pre.ind-source')).toHaveCount(0);
    await ear.settle();

    // Thêm, đổi tham số, đổi mã, đổi khung nến, tải lại.
    await visitor.getByRole('link', { name: t('indicatorPage.add') }).click();
    await hasNumber(visitor, name);
    await expect(
        legendRow(visitor, name).getByRole('img', { name: tt('indicator.user.hidden') }),
    ).toBeVisible();
    expect(await lastOffset(visitor)).toBe(2);
    await legendRow(visitor, name)
        .getByRole('button', { name: `${tt('legend.settings')} ${name}` })
        .click();
    const settings = cell(visitor).locator('.indicator-settings');
    await expect(settings).toContainText(tt('indicator.user.server'));
    await settings.getByLabel('Shift').fill('7');
    await settings.getByRole('button', { name: tt('settings.done') }).click();
    await expect.poll(() => lastOffset(visitor)).toBe(7);
    await searchSymbol(visitor, 'HPG');
    await expect(cell(visitor)).toHaveAttribute('data-symbol', 'HPG');
    await hasNumber(visitor, name);
    await visitor.getByRole('button', { name: t('chart.tfName.1W') }).click();
    await expect.poll(async () => (await visibleCsv(visitor)).length).toBeLessThan(60);
    await hasNumber(visitor, name);
    expect(await lastOffset(visitor)).toBe(7);
    await ear.settle();
    await visitor.reload();
    await hasNumber(visitor, name);
    await ear.settle();

    // Những lối đi thẳng tới mã: liên kết tạo bản sửa, các đường của thư viện, trang tác giả.
    await visitor.goto(`/chart/FPT#fork=${versionId}`);
    await expect(cell(visitor)).toHaveAttribute('data-ready', 'true');
    await ear.settle();
    await visitor.evaluate(
        (paths) => Promise.all(paths.map((path) => fetch(path).then((res) => res.text()))),
        [
            `/api/library/bundle?id=${versionId}`,
            `/api/library/bundle?refs=${slug}@1.0.0`,
            `/api/library/indicators?q=${slug}`,
            `/api/library/mine/versions/${versionId}/source`,
            `/indicator/${slug}?version=1.0.0`,
            `/en/indicator/${slug}`,
            `/u/${author.handle}`,
        ],
    );
    await ear.settle();
    expect(ear.unread).toEqual([]);
    expect(ear.found(secret)).toEqual([]);

    // Người có tài khoản và gọi thẳng backend cũng vậy.
    const other = await newAccount();
    const run = `indicator-versions/${versionId}/run`;
    const calling = `indicator("C")\nimport ${slug}@1.0.0 as h\nplot(h(1))\n`;
    for (const [path, status, body] of [
        [`indicators/${slug}`, 200],
        [`indicators/${slug}?version=1.0.0`, 200],
        [`indicator-bundles?id=${versionId}`, 200],
        [`indicator-bundles?refs=${slug}@1.0.0`, 200],
        ['me/indicators', 200],
        [run, 200, { window: null, params: {} }],
        [run, 400, { window: null, params: { nothing: 1 } }],
        ['me/formula-runs', 200, { source: calling, window: null, params: {} }],
        [`me/indicator-versions/${versionId}/source`, 404],
        ['admin/source-reads', 403, { versionId, reason: 'e2e: không phải quản trị' }],
        ['admin/indicator-audit', 403],
    ] as const) {
        const got = await raw(path, other, body);
        expect(got.status, path).toBe(status);
        expect(contains(got.text, secret), path).toBe(false);
    }
    // Tìm bằng một chữ của mã thì không được trả lời là có.
    const oracle = await raw(`indicators?q=${secret.words[0]}`, other);
    expect(JSON.parse(oracle.text)).toMatchObject({ items: [] });

    // Tác giả mở lại được mã của mình ở một máy khác.
    const second = await device();
    await signIn(second, author);
    await openChart(second);
    await openEditor(second);
    await editor(second)
        .getByRole('button', { name: et('publish.open') })
        .click();
    await publishPanel(second)
        .getByRole('button', { name: `${et('publish.ownSource')} ${name}` })
        .click();
    await expect
        .poll(async () => (await codeBox(second).inputValue()) === secret.source)
        .toBe(true);

    // Phép dò có thấy được một công thức để mở: nếu không, các danh sách rỗng ở trên không nói gì.
    const shown = secretFormula('Đường mở');
    const openSlug = uniqueSlug();
    const made = await publishByApi(author, shown.source, { slug: openSlug, name: 'Mở' });
    await visitor.goto(`/indicator/${openSlug}`);
    await ear.settle();
    await openChart(visitor, `/chart/FPT#add=${made.versionId}`);
    await hasNumber(visitor, 'Mở');
    await ear.settle();
    expect(ear.found(shown)).toEqual(
        expect.arrayContaining([
            expect.stringContaining(`/indicator/${openSlug}`),
            expect.stringContaining('/api/library/bundle'),
            'HTML',
        ]),
    );
});

test('a hidden formula that fails says nothing about why', async ({ page, device }) => {
    const author = await newAccount();
    const slug = uniqueSlug();
    const name = `Hỏng ${slug}`;
    // Quá số dãy cho phép: dừng ngay, không chiếm giờ của dịch vụ tính.
    const secret = secretFormula('Đường ẩn');
    const sum = (i: number) => `${secret.words[0]}_${i}`;
    const long = Array.from(
        { length: 300 },
        (_, i) => `${sum(i + 1)} = ${sum(i)} + sma(close, ${i + 2})\n`,
    );
    const source = `${secret.source}${sum(0)} = close\n${long.join('')}plot(${sum(300)})\n`;
    const { versionId } = await publishHidden(author, source, { slug, name });

    const visitor = await device();
    const ear = listen(visitor);
    await seed(visitor, { 'merix.workspace': workspace({ indicators: [lib(versionId)] }) });
    const answers: { status: number; body: unknown }[] = [];
    visitor.on('response', async (res) => {
        if (RUN.test(new URL(res.url()).pathname))
            answers.push({ status: res.status(), body: await res.json() });
    });
    await open(visitor);
    await expect(legendError(visitor)).toBeVisible({ timeout: 15_000 });
    await ear.settle();
    expect(answers.length).toBeGreaterThan(0);
    for (const { status, body } of answers) {
        expect(status).toBeGreaterThanOrEqual(400);
        expect(Object.keys(body as object)).toEqual(['code']);
    }
    expect(ear.unread).toEqual([]);
    expect(ear.found(secret)).toEqual([]);

    // Người gọi nó cũng chỉ biết là hỏng: không có dòng nào của họ hay của tác giả bị chỉ ra.
    const caller = await newAccount();
    await signIn(page, caller);
    const heard = listen(page);
    await heard.settle();
    await openChart(page);
    await openEditor(page);
    await codeBox(page).fill(
        `indicator("Caller", overlay = true)\nimport ${slug}@1.0.0 as h\nplot(h(3))\n`,
    );
    await expect(problems(page)).toHaveCount(1, { timeout: 15_000 });
    await expect(problems(page)).not.toContainText(/Dòng|cột|\d/);
    await heard.settle();
    expect(heard.unread).toEqual([]);
    expect(heard.found(secret)).toEqual([]);
});

for (const symbol of ['FPT', 'VNINDEX'])
    test(`${symbol}: a hidden formula gives the same digits as the open one`, async ({
        device,
    }) => {
        test.setTimeout(180_000);
        const author = await newAccount();
        const [openSlug, hiddenSlug] = [uniqueSlug(), uniqueSlug()];
        // Phụ thuộc cả lịch sử đã tải (ema, rsi), không chỉ nến đang đọc.
        const source =
            // Tên riêng của lần chạy này: người khác không đăng lại được một công thức đã có.
            `indicator("${openSlug}", overlay = false)\n` +
            'input n = int(14, title = "N")\n' +
            'plot(ema(close, n), title = "Ema")\nplot(rsi(close, n), title = "Rsi")\n' +
            'plot(stdev(close, n), title = "Stdev")\n' +
            'plot((high - low) / close * volume / sma(volume, n), title = "Mix")\n';
        const shown = await publishByApi(author, source, { slug: openSlug, name: openSlug });
        const hidden = await publishHidden(author, source, {
            slug: hiddenSlug,
            name: hiddenSlug,
        });
        const indicators = [lib(shown.versionId), lib(hidden.versionId)];

        for (const timeframe of ['1D', '3D', '1W']) {
            const chart = await device();
            let olderPages = 0;
            chart.on('response', (res) => {
                if (/kind=bars.*before=/.test(res.url())) olderPages += 1;
            });
            const runs = serverRuns(chart);
            await seed(chart, { 'merix.workspace': workspace({ symbol, timeframe, indicators }) });
            await open(chart, `/chart/${symbol}`);
            const same = async (when: string) => {
                for (const slug of [openSlug, hiddenSlug]) await hasNumber(chart, slug);
                await chart.waitForLoadState('networkidle');
                // Mọi nến đang thấy, đủ chữ số.
                await expect(async () => {
                    const rows = (await visibleCsv(chart)).slice(1).map((line) => line.split(','));
                    expect(rows.length).toBeGreaterThan(5);
                    for (const row of rows) {
                        const [mine, theirs] = [row.slice(-8, -4), row.slice(-4)];
                        expect(theirs, `${timeframe} ${when} ${row[0]}`).toEqual(mine);
                        expect(mine.every((cell) => /\d/.test(cell))).toBe(true);
                    }
                }).toPass({ timeout: 20_000 });
                // Chú giải ở ba nến.
                const read: string[] = [];
                for (const fx of [0.25, 0.55, 0.85]) {
                    await hover(chart, fx);
                    await expect(async () => {
                        const [mine, theirs] = [
                            await values(legendRow(chart, openSlug)),
                            await values(legendRow(chart, hiddenSlug)),
                        ];
                        expect(mine).toHaveLength(4);
                        expect(theirs).toEqual(mine);
                        read.push(mine.join());
                    }).toPass({ timeout: 5_000 });
                }
                expect(new Set(read).size).toBe(3);
                return (await visibleCsv(chart))[1]!.split(',')[0]!;
            };
            const first = await same('at first');
            const [loaded, ran] = [olderPages, runs.length];
            expect(ran).toBeGreaterThan(0);
            await expect(async () => {
                await drag(chart, 600);
                expect(olderPages).toBeGreaterThan(loaded);
            }).toPass({ timeout: 60_000 });
            expect((await same('after more history')) < first).toBe(true);
            // Chỉ bản ẩn được tính ở máy chủ, và tính lại khi có thêm nến.
            expect(runs.length).toBeGreaterThan(ran);
            expect(new Set(runs)).toEqual(new Set([`/api/library/run/${hidden.versionId}`]));
            await chart.close();
        }
    });

test('a formula calls a hidden one like a function, and only with plain values', async ({
    page,
    device,
}) => {
    test.setTimeout(180_000);
    const author = await newAccount();
    const slug = uniqueSlug();
    const secret = secretFormula('Đường ẩn');
    // Cùng những chữ bí mật ấy, thêm một nguồn giá mà người gọi chọn được.
    const source = secret.source
        .replace('input shift', 'input src = source(close)\ninput shift')
        .replace('(close)\nplot', '(src)\nplot');
    await publishHidden(author, source, { slug, name: `Ẩn ${slug}` });

    const caller = await newAccount();
    const mine = uniqueSlug();
    const name = `Gọi ${mine}`;
    await signIn(page, caller);
    const ear = listen(page);
    await ear.settle();
    await openChart(page);
    await openEditor(page);
    const formula = (argument: string) =>
        `indicator("Caller", overlay = true)\nimport ${slug}@1.0.0 as h\n` +
        `twice = close * 2\nplot(h(${argument}, 40), title = "Gọi")\n`;
    await codeBox(page).fill(formula('twice'));
    await expect(problems(page)).toHaveCount(1, { timeout: 15_000 });
    await expect(problems(page).getByRole('button')).toHaveText(/^Dòng 4, cột \d+/);
    await expect(problems(page)).toContainText(et('diag.FL5001'));

    // Tên tham số ẩn không có ở đây thì báo lỗi cũng chỉ nói về dòng của người gọi.
    await write(page, formula('close'));
    await saveAs(page, name);
    await addToChart(page);
    await hasNumber(page, name);
    expect(await lastOffset(page)).toBe(40);
    await ear.settle();
    expect(ear.unread).toEqual([]);
    expect(ear.found(secret)).toEqual([]);
    await publish(page, mine);

    const visitor = await device();
    const heard = listen(visitor);
    await visitor.goto(`/indicator/${mine}`);
    await expect(visitor.getByText(t('indicatorPage.runsOnServer'))).toBeVisible();
    await heard.settle();
    const runs = serverRuns(visitor);
    await visitor.getByRole('link', { name: t('indicatorPage.add') }).click();
    await hasNumber(visitor, name);
    expect(await lastOffset(visitor)).toBe(40);
    expect(runs.length).toBeGreaterThan(0);
    await heard.settle();
    expect(heard.unread).toEqual([]);
    expect(heard.found(secret)).toEqual([]);
});

test('formulas that call nothing hidden never go to the server', async ({ page }) => {
    const author = await newAccount();
    const slug = uniqueSlug();
    const { versionId } = await publishByApi(author, offsetFormula(0), { slug, name: slug });
    const id = '22222222-2222-4222-8222-222222222222';
    const runs = serverRuns(page);
    await seed(page, {
        'merix.workspace': workspace({
            indicators: [
                { id: 'sma:s', defId: 'sma' },
                lib(versionId),
                { id: `custom:${id}:a`, defId: `custom:${id}` },
            ],
        }),
        ...draftItem(
            id,
            'Gọi bản mở',
            `indicator("C", overlay = true)\nimport ${slug}@1.0.0 as o\nplot(o(5))\n`,
        ),
    });
    await open(page);
    for (const name of ['SMA 20', slug, 'Gọi bản mở']) await hasNumber(page, name);
    expect(await lastOffset(page)).toBe(5);
    await page.getByRole('button', { name: t('chart.tfName.1W') }).click();
    await drag(page, 400);
    for (const name of ['SMA 20', slug, 'Gọi bản mở']) await hasNumber(page, name);
    await openEditor(page);
    await write(page, offsetFormula(4));
    await page.waitForLoadState('networkidle');
    expect(runs).toEqual([]);
});

test('opening a later version leaves the hidden one hidden', async ({ page, device }) => {
    const author = await newAccount();
    const slug = uniqueSlug();
    const name = `Mức ${slug}`;
    const [secret, shown] = [secretFormula('Đường ẩn'), secretFormula('Đường mở')];
    await signIn(page, author);
    await openChart(page);
    await openEditor(page);
    await write(page, secret.source);
    await saveAs(page, name);
    await publish(page, slug, '1.0.0', {}, 'PROTECTED');
    await write(page, shown.source);
    await publish(page, slug, '1.1.0', null, 'OPEN');

    const visitor = await device();
    const ear = listen(visitor);
    await visitor.goto(`/indicator/${slug}`);
    expect((await visitor.locator('pre.ind-source').textContent()) === shown.source).toBe(true);
    await ear.settle();
    await visitor.goto(`/indicator/${slug}?version=1.0.0`);
    await expect(visitor.getByText(t('indicatorPage.protectedTitle'))).toBeVisible();
    await expect(visitor.locator('pre.ind-source')).toHaveCount(0);
    await ear.settle();
    expect(ear.unread).toEqual([]);
    expect(ear.found(secret)).toEqual([]);

    // Bản sửa của bản mở: nút ẩn khoá, và máy chủ cũng từ chối khi hỏi thẳng.
    const other = await newAccount();
    const second = await device();
    await signIn(second, other);
    await second.goto(`/indicator/${slug}`);
    await second.getByRole('link', { name: t('indicatorPage.fork') }).click();
    await expect.poll(async () => (await codeBox(second).inputValue()) === shown.source).toBe(true);
    await editor(second)
        .getByRole('button', { name: et('publish.open') })
        .click();
    await expect(levelChoice(second, 'PROTECTED')).toBeDisabled({ timeout: 15_000 });
    await expect(levelChoice(second, 'OPEN')).toBeChecked();
    await expect(publishPanel(second)).toContainText(et('publish.levelFork'));
    const [{ card }] = await me<[{ card: { latestVersionId: number } }]>(
        author,
        'GET',
        '/indicators',
    );
    const asked = me(other, 'POST', '/indicators', {
        slug: uniqueSlug(),
        name: 'Lách',
        description: '',
        category: 'OTHER',
        version: '1.0.0',
        notes: '',
        source: offsetFormula(9),
        derivedFromVersionId: card.latestVersionId,
        visibility: 'PROTECTED',
    });
    await expect(asked).rejects.toThrow('FORK_MUST_STAY_OPEN');
});

const admin = () => {
    const { E2E_ADMIN_EMAIL: email, E2E_ADMIN_PASSWORD: password } = process.env;
    // Không bỏ qua: thiếu tài khoản quản trị thì phần này chưa hề được thử.
    if (!email || !password) throw new Error('set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD');
    return { email, password };
};

test('removing a hidden indicator stops the formulas that call it', async ({ device }) => {
    const author = await newAccount();
    const slug = uniqueSlug();
    const hidden = await publishHidden(author, secretFormula('Đường ẩn').source, {
        slug,
        name: `Gỡ ${slug}`,
    });
    const caller = await newAccount();
    const mine = uniqueSlug();
    const name = `Gọi ${mine}`;
    const made = await publishByApi(
        caller,
        `indicator("Caller", overlay = true)\nimport ${slug}@1.0.0 as h\nplot(h(6))\n`,
        { slug: mine, name },
    );
    const visitor = await device();
    await openChart(visitor, `/chart/FPT#add=${made.versionId}`);
    await hasNumber(visitor, name);

    const { accessToken } = await call<{ accessToken: string }>('POST', 'auth/login', admin());
    const removal = `admin/indicator-removals/${hidden.indicatorId}`;
    await call('PATCH', removal, { removed: true, reason: 'e2e' }, accessToken);
    // Đường đã vẽ ở lại tới khi tải lại trang.
    expect(await lastOffset(visitor)).toBe(6);
    await visitor.reload();
    await expect(legendError(visitor)).toHaveText(tt('legend.user.removed'), { timeout: 15_000 });
});

test('an administrator reads a hidden source with a reason, and the author is told', async ({
    page,
    device,
}) => {
    const author = await newAccount();
    const slug = uniqueSlug();
    const name = `Đọc ${slug}`;
    const secret = secretFormula('Đường ẩn');
    const { versionId } = await publishHidden(author, secret.source, { slug, name });
    const { email, password } = admin();
    const reason = `Kiểm tra tự động của bài ${slug}`;

    await page.goto('/admin/protected');
    await fillSignIn(page, email, password);
    await expect(page).toHaveURL(/\/admin\/protected$/);
    const ear = listen(page);
    await page.getByLabel(t('admin.protected.version')).fill(String(versionId));
    await page.getByLabel(t('admin.protected.reason')).fill(reason);
    await ear.settle();
    expect(ear.found(secret)).toEqual([]);
    await page.getByRole('button', { name: t('admin.protected.read') }).click();
    await expect(page.getByText(t('admin.protected.readDone'))).toBeVisible();
    const box = page.getByRole('region', { name: t('admin.protected.source'), exact: true });
    expect((await box.textContent()) === secret.source).toBe(true);
    const entry = page.getByRole('row').filter({ hasText: slug }).first();
    await expect(entry).toContainText(t('admin.protected.action.SOURCE_READ'));
    await expect(entry).toContainText(reason);
    await expect(page.getByText(t('admin.protected.broken'))).toHaveCount(0);
    await ear.settle();
    expect(ear.unread).toEqual([]);
    expect(ear.found(secret)).toEqual([
        expect.stringMatching(/^POST .+\/admin\/protected$/),
        'HTML',
    ]);

    // Mở lại trang thì mã không còn, và chỗ nào khác cũng không giữ nó.
    const after = listen(page);
    await page.goto('/admin/protected');
    await expect(page.getByRole('row').filter({ hasText: slug }).first()).toBeVisible();
    await after.settle();
    expect(after.found(secret)).toEqual([]);

    const letter = async () => {
        const { items } = await call<{ items: { subject: string; bodyText: string }[] }>(
            'GET',
            `dev/outbox?to=${encodeURIComponent(author.email)}`,
        );
        return items.map(({ bodyText }) => bodyText).find((text) => text.includes(reason)) ?? '';
    };
    // Thư gọi chỉ báo bằng mã định danh; danh sách bài thì hiện tên, và liên kết tới mã đó.
    await expect.poll(letter, { timeout: 15_000 }).toContain(slug);
    expect(contains(await letter(), secret)).toBe(false);

    const own = await device();
    await signIn(own, author);
    await openChart(own);
    await openEditor(own);
    await editor(own)
        .getByRole('button', { name: et('publish.open') })
        .click();
    const item = publishPanel(own).getByRole('listitem').filter({ hasText: name });
    await expect(item.getByRole('link', { name })).toHaveAttribute('href', `/indicator/${slug}`);
    await expect(item).toContainText('Quản trị đã đọc mã 1.0.0');
    await expect(item).toContainText(reason);
});

test('fifty steps of replay ask the server at most once and show nothing later', async ({
    page,
}) => {
    const author = await newAccount();
    const slug = uniqueSlug();
    const { versionId } = await publishHidden(author, secretFormula('Đường ẩn').source, {
        slug,
        name: slug,
    });
    await seed(page, { 'merix.workspace': workspace({ indicators: [lib(versionId)] }) });
    await open(page);
    await hasNumber(page, slug);
    const whole = await visibleCsv(page);
    await page.waitForLoadState('networkidle');

    const runs = serverRuns(page);
    const box = await plot(page);
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.4, { button: 'right' });
    await page.getByRole('menuitem', { name: tt('replay.start') }).click();
    const step = cell(page).getByRole('button', { name: tt('replay.step') });
    await expect(step).toBeVisible();
    for (let i = 0; i <= 50; i++) {
        if (i > 0) await step.click();
        if (i % 10 !== 0) continue;
        await hasNumber(page, slug);
        const shown = await visibleCsv(page);
        // Nến con trỏ có đúng số nó có khi xem cả lịch sử, và không dòng nào ở sau nó.
        const last = csvDates(shown).at(-1)!;
        expect(shown.at(-1)).toBe(whole.find((line) => line.startsWith(last)));
        expect(last < csvDates(whole).at(-1)!).toBe(true);
        expect(await lastOffset(page)).toBe(2);
    }
    await page.waitForLoadState('networkidle');
    expect(runs.length).toBeLessThanOrEqual(1);
});

test('without the formula service only hidden indicators wait, and Retry brings them back', async ({
    page,
}) => {
    const author = await newAccount();
    const [slug, openSlug] = [uniqueSlug(), uniqueSlug()];
    const hidden = await publishHidden(author, secretFormula('Đường ẩn').source, {
        slug,
        name: slug,
    });
    const shown = await publishByApi(author, offsetFormula(0), { slug: openSlug, name: openSlug });
    // Dịch vụ là của máy phát triển, nên không tắt nó: trả đúng câu backend trả khi nó không chạy.
    await page.route(RUN, (route) =>
        route.fulfill({ status: 503, json: { code: 'RUNNER_UNAVAILABLE' } }),
    );
    const seen = watch(page);
    await seed(page, {
        'merix.workspace': workspace({
            indicators: [
                { id: 'sma:s', defId: 'sma' },
                lib(shown.versionId),
                lib(hidden.versionId),
            ],
        }),
    });
    await open(page);
    for (const name of ['SMA 20', openSlug]) await hasNumber(page, name);
    await expect(legendError(page)).toHaveText(tt('legend.user.busy'), { timeout: 15_000 });
    await drag(page, 200);
    for (const name of ['SMA 20', openSlug]) await hasNumber(page, name);
    expect(seen.outside).toEqual([]);

    await page.unroute(RUN);
    await cell(page)
        .getByRole('button', { name: `${tt('legend.retry')} ${slug}` })
        .click();
    await hasNumber(page, slug);
    await expect(legendError(page)).toHaveCount(0);
});
