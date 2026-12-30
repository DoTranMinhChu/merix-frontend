import { expect, type Page } from '@playwright/test';
import { levelText } from '../src/terminal/tools/alerts';
import { writeDate } from '../src/terminal/i18n/dates';
import type { AlertFire, AlertView } from '../src/tools/types';
import {
    call,
    forgetAccounts,
    me,
    newAccount,
    signIn,
    test,
    tt,
    type TestAccount,
} from './account';
import { cell, focusChart, open, plot, seed, workspace } from './chart';
import {
    editor,
    et,
    hasNumber,
    legendRow,
    openEditor,
    publishHidden,
    uniqueSlug,
    write,
} from './formulas';
import { contains, listen, secretFormula } from './leaks';
import {
    addSession,
    checkTestDb,
    dropSessions,
    firesOf,
    pendingAlerts,
    testDbMissing,
} from './testDb';
import { al, alertsPanel, fieldPaths, viNumber } from './tools';

// Cảnh báo từ đầu tới cuối (project `desktop`). Cần một backend riêng chạy trên DB riêng: các ca này ghi
// thêm phiên giao dịch (`e2e/testDb.ts` nói cách khai). Vòng xét của máy chủ chạy mỗi 60 giây.

test.skip(testDbMissing !== null, testDbMissing ?? '');
test.afterAll(() => testDbMissing ?? dropSessions());
test.afterAll(forgetAccounts);
test.beforeEach(() => test.setTimeout(420_000));

/** Một vòng xét, cộng lúc nó chạy. */
const ROUND = { timeout: 150_000, intervals: [2_000] };
const SYMBOL = 'FPT';

const alertsOf = (acc: TestAccount) => me<AlertView[]>(acc, 'GET', '/alerts');
const form = (page: Page) => alertsPanel(page).locator('.alert-form');
const day = (session: string) => writeDate(session, 'vi');
const number = (value: number) => levelText(value, 'vi');

/** Điền form đang mở, lưu, và chờ nó thành một dòng của danh sách. */
async function save(
    page: Page,
    fill: { condition?: AlertView['condition']; level?: string; each?: boolean; message?: string },
): Promise<void> {
    const field = (key: Parameters<typeof al>[0]) =>
        form(page).getByLabel(al(key), { exact: true });
    const before = await alertsPanel(page).locator('.alert-row').count();
    if (fill.condition) await field('alerts.form.condition').selectOption(fill.condition);
    if (fill.level !== undefined) await form(page).getByLabel(/^Mức/).fill(fill.level);
    if (fill.each) await field('alerts.form.repeat').selectOption('each');
    if (fill.message) await field('alerts.form.message').fill(fill.message);
    await form(page)
        .getByRole('button', { name: al('alerts.form.save') })
        .click();
    await expect(form(page)).toHaveCount(0, { timeout: 30_000 });
    await expect(alertsPanel(page).locator('.alert-row')).toHaveCount(before + 1);
}

/** Mở menu của một chỉ báo trong chú giải và chọn đặt cảnh báo. */
async function alertFromLegend(page: Page, name: string, item: string | RegExp): Promise<void> {
    await legendRow(page, name).hover();
    await legendRow(page, name)
        .getByRole('button', { name: `${tt('legend.options')} ${name}` })
        .click();
    await page.getByRole('menuitem', { name: item }).click();
    await expect(form(page)).toBeVisible();
}

const notices = (page: Page) => page.locator('.notices-unread .notice');

/** Mở trang chủ như vừa vào lại (không dùng số đã cất trong 60 giây) và đọc số trên chuông. */
async function bellCount(page: Page): Promise<string> {
    await page.evaluate(() => sessionStorage.removeItem('merix.unread'));
    const asked = page.waitForResponse((res) => res.url().endsWith('/api/community/unread'));
    await page.goto('/account');
    await asked;
    const badge = page.locator('a.bell [data-count]');
    return (await badge.isVisible()) ? ((await badge.textContent()) ?? '') : '';
}

test('alerts set in four places ring once, with the exact sentence', async ({ page }) => {
    const acc = await newAccount();
    checkTestDb(acc.email);
    await signIn(page, acc);
    await seed(page, {
        'merix.workspace': workspace({
            symbol: SYMBOL,
            range: '6M',
            indicators: [{ id: 'rsi:r', defId: 'rsi' }],
        }),
    });
    await open(page, `/chart/${SYMBOL}`);
    await hasNumber(page, 'RSI 14');
    const { bars } = (await (
        await page.request.get(`/api/market?kind=bars&symbol=${SYMBOL}&limit=1`)
    ).json()) as { bars: { close: number }[] };
    const last = bars.at(-1)!.close / 1000;

    // 1. Bấm phải lên biểu đồ: mức điền sẵn là đúng giá đã hiện trong menu.
    const box = await plot(page);
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.25, { button: 'right' });
    const item = page.getByRole('menuitem', { name: /^Cảnh báo tại / });
    const price = (await item.textContent())!.replace('Cảnh báo tại ', '').trim();
    await item.click();
    await expect(form(page).getByLabel(/^Mức/)).toHaveValue(price);
    await save(page, {
        condition: 'CROSS_UP',
        level: number(last * 1.02),
        message: 'Xem lại <b>khối lượng</b>',
    });

    // 2. Đường xu hướng nằm ngang giữa khung.
    await focusChart(page);
    await page.keyboard.press('Alt+T');
    for (const fx of [0.3, 0.7])
        await page.mouse.click(box.x + box.width * fx, box.y + box.height * 0.5);
    await expect
        .poll(() =>
            page.evaluate(
                (key) => JSON.parse(localStorage.getItem(key) ?? '{}').drawings?.length,
                `merix.drawings.${SYMBOL}`,
            ),
        )
        .toBe(1);
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5, { button: 'right' });
    await page.getByRole('menuitem', { name: tt('menu.alertDrawing') }).click();
    const help = form(page).getByText(/^Mức của đường ở phiên tới/);
    const line = viNumber(/khoảng ([\d.,]+\d)/.exec((await help.textContent())!)![1]!);
    await save(page, { condition: line < last * 1.05 ? 'ABOVE' : 'BELOW' });

    // 3. Chú giải của RSI: so với một mức. Báo mỗi lần, nên nó còn được xét ở vòng sau.
    await alertFromLegend(page, 'RSI 14', tt('legend.alert'));
    await form(page).getByLabel(al('alerts.form.against'), { exact: true }).selectOption('level');
    await save(page, { condition: 'ABOVE', level: '5', each: true });

    // 4. Trình soạn, với một công thức chưa lưu.
    await openEditor(page);
    await write(page, `indicator("${uniqueSlug()}")\nfilter(close > 1)\nplot(close)\n`);
    await editor(page)
        .getByRole('button', { name: et('editor.alert'), exact: true })
        .click();
    await expect(form(page)).toContainText(al('alerts.form.formula'));
    await save(page, {});

    const set = await alertsOf(acc);
    expect(set.map(({ kind }) => kind).sort()).toEqual([
        'DRAWING',
        'FORMULA',
        'INDICATOR',
        'PRICE',
    ]);
    // Phiên hiện có không báo gì: cảnh báo chỉ xét phiên tới sau nó.
    expect(set.every(({ state, lastFire }) => state === 'ACTIVE' && lastFire === null)).toBe(true);
    expect(await bellCount(page)).toBe('');

    const session = addSession([SYMBOL], 1.05);
    await expect.poll(async () => firesOf(acc.email).length, ROUND).toBe(4);
    expect(new Set(firesOf(acc.email).map((fire) => fire.session))).toEqual(new Set([session]));

    const fired = await alertsOf(acc);
    const by = (kind: AlertView['kind']) => fired.find((each) => each.kind === kind)!;
    const [atPrice, atLine, atRsi, atFormula] = [
        by('PRICE'),
        by('DRAWING'),
        by('INDICATOR'),
        by('FORMULA'),
    ];
    expect(atPrice.state).toBe('FIRED');
    expect(atRsi.state).toBe('ACTIVE');
    const close = number(atPrice.lastFire!.close);
    expect(Math.abs(atPrice.lastFire!.close - last * 1.05)).toBeLessThan(0.02);
    const rsi = number(atRsi.lastFire!.level!);
    const on = day(session);
    const above = line < last * 1.05;

    await expect.poll(() => bellCount(page), { timeout: 20_000 }).toBe('4');
    await page.locator('a.bell').click();
    await expect(page).toHaveURL(/\/notifications$/);
    await expect(notices(page)).toHaveCount(4);
    const texts = await notices(page).locator('a').allTextContents();
    for (const sentence of [
        `${SYMBOL}: giá đóng cửa ${close} đã cắt lên mức ${number(atPrice.level!)} ở phiên ${on}.`,
        `${SYMBOL}: giá đóng cửa ${close} ${above ? 'đã cao hơn' : 'đã thấp hơn'} “${atLine.label}” (mức ${number(atLine.lastFire!.level!)}) ở phiên ${on}.`,
        `${SYMBOL}: “${atFormula.label}” đã thoả điều kiện ở phiên ${on}. Giá đóng cửa ${close}.`,
    ])
        expect(texts).toContain(sentence);
    // Backend chưa gửi `alertLevel` thì câu chưa nêu được mức đã đặt; gửi rồi thì là câu sau.
    expect([
        `${SYMBOL}: “RSI 14” đã thoả điều kiện ở phiên ${on}, chỉ báo ở ${rsi}. Giá đóng cửa ${close}.`,
        `${SYMBOL}: “RSI 14” ở ${rsi}, đã cao hơn mức 5,00 ở phiên ${on}. Giá đóng cửa ${close}.`,
    ]).toContain(texts.find((text) => text.includes('RSI 14')));
    await expect(notices(page).locator('.notice-note')).toHaveText([
        'Lời nhắn: Xem lại <b>khối lượng</b>',
    ]);

    // Thêm ít nhất một vòng nữa trên cùng phiên ấy: không có gì mới.
    expect(pendingAlerts(session).left).toBe(0);
    await page.waitForTimeout(75_000);
    expect(firesOf(acc.email)).toHaveLength(4);
    await page.reload();
    await expect(page.locator('.notice')).toHaveCount(4);
});

/** Quản trị gỡ hẳn chỉ báo. */
async function removeByAdmin(indicatorId: number): Promise<void> {
    const { E2E_ADMIN_EMAIL: email, E2E_ADMIN_PASSWORD: password } = process.env;
    if (!email || !password) throw new Error('set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD');
    const admin = await call<{ accessToken: string }>('POST', 'auth/login', { email, password });
    await call(
        'PATCH',
        `admin/indicator-removals/${indicatorId}`,
        { removed: true, reason: 'e2e' },
        admin.accessToken,
    );
}

/** Những trường mà bảng "Chỉ báo ẩn lộ gì" cho cảnh báo, cộng những gì người đặt đã tự điền. */
const ALERT_FIELDS = [
    'alertId',
    'checkedSession',
    'condition',
    'expiresOn',
    'indicator.name',
    'indicator.slug',
    'indicator.version',
    'kind',
    'label',
    'lastFire.close',
    'lastFire.level',
    'lastFire.session',
    'level',
    'message',
    'params.shift',
    'plotId',
    'repeat',
    'state',
    'stopReason',
    'symbol',
    'waitingForPrices',
];

test('an alert on a hidden indicator tells its line, and stops with a notice when that is removed', async ({
    page,
}) => {
    const [author, caller] = [await newAccount(), await newAccount()];
    checkTestDb(caller.email);
    const slug = uniqueSlug();
    const name = `Ẩn ${slug}`;
    const secret = secretFormula('Đường ẩn');
    const { indicatorId, versionId } = await publishHidden(author, secret.source, { slug, name });
    await signIn(page, caller);
    const ear = listen(page);
    await ear.settle();
    await seed(page, {
        'merix.workspace': workspace({
            symbol: SYMBOL,
            indicators: [{ id: `lib:${versionId}:a`, defId: `lib:${versionId}` }],
        }),
    });
    await open(page, `/chart/${SYMBOL}`);
    await hasNumber(page, name);
    await alertFromLegend(page, name, tt('legend.alert'));
    await form(page).getByLabel(al('alerts.form.against'), { exact: true }).selectOption('level');
    await save(page, { condition: 'ABOVE', level: '1', each: true });

    const session = addSession([SYMBOL], 1.01);
    await expect.poll(async () => firesOf(caller.email).length, ROUND).toBe(1);
    const [fired] = await alertsOf(caller);
    // Đường ẩn là giá đóng cửa cộng 2: báo đúng giá trị của nó ở phiên đó, không gì hơn.
    expect(fired!.lastFire).toMatchObject({ session });
    expect(fired!.lastFire!.level! - fired!.lastFire!.close).toBeCloseTo(2, 6);
    expect(fieldPaths(fired)).toEqual(ALERT_FIELDS);
    const fires = await me<AlertFire[]>(caller, 'GET', '/alert-fires');
    expect(fieldPaths(fires)).toEqual(['[].alertId', '[].close', '[].level', '[].session']);
    await alertsPanel(page)
        .getByRole('tab', { name: al('alerts.tab.fires') })
        .click();
    await expect(alertsPanel(page).locator('.alert-row')).toContainText(day(session));

    await removeByAdmin(indicatorId);
    // Vòng xét chỉ đọc lại một cảnh báo khi có phiên mới.
    addSession([SYMBOL], 1.01);
    await expect.poll(async () => (await alertsOf(caller))[0]!.state, ROUND).toBe('STOPPED');
    const [stopped] = await alertsOf(caller);
    expect(stopped).toMatchObject({ stopReason: 'REMOVED', lastFire: { session } });
    expect(firesOf(caller.email)).toHaveLength(1);

    await ear.settle();
    await page.goto('/notifications');
    const notice = page.locator('.notice').filter({ hasText: 'đã dừng' });
    await expect(notice.locator('a, span').first()).toHaveText(
        `Cảnh báo “${fired!.label}” trên ${SYMBOL} đã dừng.`,
    );
    await expect(notice.locator('.notice-note')).toHaveText(
        'Lý do: chỉ báo này, hoặc một chỉ báo nó gọi, đã bị gỡ khỏi MERIX.',
    );
    await ear.settle();
    await open(page, `/chart/${SYMBOL}`);
    await expect(alertsPanel(page).locator('.alert-row')).toContainText(al('alerts.state.STOPPED'));
    await expect(cell(page).locator('.legend-error')).toHaveText(tt('legend.user.removed'));
    await ear.settle();
    expect(ear.unread).toEqual([]);
    expect(ear.found(secret)).toEqual([]);
    expect(contains(JSON.stringify([fired, fires, stopped]), secret)).toBe(false);
});

// Chờ API kiểm duyệt (`POST moderation/decisions`, kế hoạch 5a). Khi có: ẩn chỉ báo bằng quyết định `HIDE`
// của một người kiểm duyệt thay cho `removeByAdmin`, còn lại y như ca trên, cùng câu và cùng lý do.
test.fixme('an alert stops with a notice when a moderator hides its indicator', () => {});
