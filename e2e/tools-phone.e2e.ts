import { expect, type Page } from '@playwright/test';
import { DIACRITIC } from '../src/core/i18n/hardcoded';
import { loadTerminalCatalog, terminalT, type TerminalKey } from '../src/terminal/i18n';
import { alertsT } from '../src/terminal/i18n/alerts';
import { fillSignIn, forgetAccounts, me, newAccount, test, tt } from './account';
import { open, seed, workspace } from './chart';
import { draftItem, hasNumber, legendRow } from './formulas';
import { frameText, horizontalOverflow } from './overflow';
import {
    al,
    alertsPanel,
    crossFormula,
    openScan,
    runScan,
    scanPanel,
    scanRows,
    st,
    te,
    testerPanel,
    unfold,
} from './tools';

// Lọc mã, kiểm thử và cảnh báo trên điện thoại 360 px (project `phone`): mở từ ngăn "Thêm", dùng được,
// không cuộn ngang. Nội dung của chúng thì các spec `desktop` đã xét.

test.use({ viewport: { width: 360, height: 740 } });
test.afterAll(forgetAccounts);
test.beforeEach(() => test.setTimeout(150_000));

const drawer = (page: Page) => page.locator('.more-drawer');
const scrollWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);
const ID = '5b0c3f1e-0000-4000-8000-00000000e2e1';
const ITEMS = {
    ...draftItem(ID, 'Hai đường', crossFormula('Hai')),
    'merix.workspace': workspace({
        indicators: [
            { id: `custom:${ID}:a`, defId: `custom:${ID}` },
            { id: 'rsi:r', defId: 'rsi' },
        ],
    }),
};

/** Mở một mục của ngăn "Thêm"; `name` là chữ của mục đó ở ngôn ngữ của trang. */
async function openFromMore(page: Page, name: string): Promise<void> {
    await page.locator('nav.mobile-tab-bar [data-tab="more"]').tap();
    await drawer(page).getByRole('button', { name, exact: true }).tap();
    // Bấm nhanh hơn thế vào nút hiện ra ở đúng chỗ này là nửa sau của một cú bấm đúp (`press.ts`).
    await page.waitForTimeout(600);
}

/** Không cuộn ngang. */
async function fits(page: Page): Promise<void> {
    expect(await horizontalOverflow(page, '.more-drawer')).toEqual([]);
    expect(await scrollWidth(page)).toBeLessThanOrEqual(360);
}

test('screening works on a 360 px phone', async ({ page }) => {
    await seed(page, ITEMS);
    await open(page);
    // Lọc mã là một trang riêng.
    await openFromMore(page, tt('panel.tab.scan'));
    await expect(page).toHaveURL(/\/scan$/);
    await page.locator('.screen-found select[name="c"]').selectOption('mine');
    await expect(scanPanel(page)).toBeVisible();
    expect(await horizontalOverflow(page, '.screen-found')).toEqual([]);
    const { status } = await runScan(page);
    expect(status.state).toBe('DONE');
    const [symbol] = (await scanRows(page))[0]!;
    await unfold(page, '.scan-more-tools');
    await expect(scanPanel(page).getByRole('button', { name: st('scan.csv') })).toBeVisible();
    // Bảng rộng hơn màn hình thì chỉ khung của nó cuộn, không phải trang.
    expect(await scrollWidth(page)).toBeLessThanOrEqual(360);
    const row = scanPanel(page).locator('.scan-table tbody tr').first();
    await row.scrollIntoViewIfNeeded();
    // Cả dòng là vùng chạm, không chỉ mấy chữ của mã.
    await row.locator('td:visible').last().tap();
    await expect(page).toHaveURL(new RegExp(`/asset/${symbol}$`));
    await expect(page.locator('[data-slot="0"]')).toHaveAttribute('data-symbol', symbol!);

    // Quay lại thì kết quả còn đó; tải lại trang cũng vậy, nên không phải nhờ bộ nhớ của trình duyệt.
    const before = status.rows.length;
    await page.goBack();
    await expect(scanPanel(page).locator('.scan-about')).toContainText(`: ${before} trong`);
    await page.reload();
    await expect(scanPanel(page).locator('.scan-table tbody tr').first()).toHaveAttribute(
        'data-s',
        symbol!,
    );
});

test('testing a strategy works on a 360 px phone', async ({ page }) => {
    await seed(page, ITEMS);
    await open(page);
    await openFromMore(page, tt('panel.tab.tester'));
    await expect(testerPanel(page)).toBeVisible();
    await testerPanel(page)
        .getByRole('button', { name: te('tester.run') })
        .tap();
    await expect(testerPanel(page).locator('.tester-figures > div')).toHaveCount(8);
    await expect(testerPanel(page).locator('.tester-trades tbody tr').first()).toBeVisible();
    await fits(page);

    await testerPanel(page)
        .getByRole('button', { name: te('tester.mode.sweep'), exact: true })
        .tap();
    await fits(page);
    await testerPanel(page)
        .getByRole('button', { name: te('sweep.run') })
        .tap();
    const first = testerPanel(page).locator('.tester-sweep tbody tr').first();
    await expect(first).toBeVisible({ timeout: 30_000 });
    await fits(page);
    await first.getByRole('button').tap();
    await expect(testerPanel(page).getByText(/^Đã đặt .* cho lần kiểm thử/)).toBeVisible();
});

test('alerts work on a 360 px phone', async ({ page }) => {
    const acc = await newAccount();
    await seed(page, ITEMS);
    await open(page);
    // Khách: được mời đăng nhập, không phải một danh sách rỗng.
    await openFromMore(page, tt('widget.alerts'));
    await expect(alertsPanel(page)).toContainText(al('alerts.guest'));
    await expect(alertsPanel(page).getByRole('link', { name: al('alerts.signIn') })).toBeVisible();
    await fits(page);

    await page.goto('/account/sign-in');
    await fillSignIn(page, acc.email, acc.password);
    await expect(page).toHaveURL(/\/account$/);
    await open(page);
    await page.locator('[data-slot="0"] .legend-toggle').tap();
    await hasNumber(page, 'RSI 14');
    await legendRow(page, 'RSI 14')
        .getByRole('button', { name: `${tt('legend.options')} RSI 14` })
        .tap();
    await page.getByRole('menuitem', { name: tt('legend.alert') }).tap();
    const form = alertsPanel(page).locator('.alert-form');
    await expect(form).toBeVisible();
    await fits(page);
    const save = form.getByRole('button', { name: al('alerts.form.save') });
    await save.scrollIntoViewIfNeeded();
    await expect(save).toBeInViewport({ ratio: 1 });
    await form.getByLabel(al('alerts.form.against'), { exact: true }).selectOption('level');
    await form.getByLabel(/^Mức/).fill('70');
    await save.tap();
    const row = alertsPanel(page).locator('.alert-row');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('RSI 14');
    await expect(row).toContainText(al('alerts.state.ACTIVE'));
    await fits(page);

    // Đóng mở lại từ ngăn "Thêm": vẫn còn đó. Xoá thì đi hẳn.
    await page.goBack();
    await expect(drawer(page)).toHaveCount(0);
    await openFromMore(page, tt('widget.alerts'));
    await expect(row).toHaveCount(1);
    await row.getByRole('button', { name: /^Xoá/ }).tap();
    await expect(row.getByRole('button', { name: al('alerts.undo') })).toBeVisible();
    await expect
        .poll(async () => (await me<unknown[]>(acc, 'GET', '/alerts')).length, { timeout: 20_000 })
        .toBe(0);
});

test('the three panels are in English on the English site', async ({ page }) => {
    await loadTerminalCatalog('en');
    const en = terminalT('en');
    // Tên chỉ báo là chữ của người dùng: ở đây cũng không dấu để lỗi nào thấy được là của giao diện.
    await seed(page, {
        ...draftItem(
            ID,
            'Two lines',
            crossFormula('Two')
                .replace('Nhanh', 'Fast')
                .replace('Chậm', 'Slow')
                .replace('Nhanh', 'Fast'),
        ),
        'merix.workspace': ITEMS['merix.workspace'],
    });
    await open(page, '/en/asset/FPT');
    const tools: [TerminalKey, (page: Page) => ReturnType<Page['locator']>][] = [
        ['panel.tab.tester', testerPanel],
        ['widget.alerts', alertsPanel],
    ];
    for (const [key, panel] of tools) {
        await openFromMore(page, en(key));
        await expect(panel(page)).toBeVisible();
        if (key === 'panel.tab.tester') {
            await panel(page).getByRole('button', { name: 'Run test' }).tap();
            await expect(panel(page).locator('.tester-figures')).toBeVisible();
        }
        expect(await frameText(page, '.more-drawer'), key).not.toMatch(DIACRITIC);
        expect(await scrollWidth(page), key).toBeLessThanOrEqual(360);
        await page.goBack();
        await expect(drawer(page)).toHaveCount(0);
    }

    await openScan(page, '/en/scan?c=mine');
    await scanPanel(page).getByRole('button', { name: 'Screen all stocks' }).tap();
    await expect(scanPanel(page).locator('.scan-table')).toBeVisible({ timeout: 90_000 });
    expect(await frameText(page, 'section.scan')).not.toMatch(DIACRITIC);
    expect(await scrollWidth(page)).toBeLessThanOrEqual(360);

    // Khách chỉ thấy lời mời: form và danh sách cảnh báo cần đăng nhập.
    const acc = await newAccount();
    await page.goto('/account/sign-in');
    await fillSignIn(page, acc.email, acc.password);
    await expect(page).toHaveURL(/\/account$/);
    await open(page, '/en/asset/FPT');
    await page.locator('[data-slot="0"] .legend-toggle').tap();
    await hasNumber(page, 'RSI 14');
    await legendRow(page, 'RSI 14')
        .getByRole('button', { name: `${en('legend.options')} RSI 14` })
        .tap();
    await page.getByRole('menuitem', { name: en('legend.alert') }).tap();
    const form = alertsPanel(page).locator('.alert-form');
    await expect(form).toBeVisible();
    expect(await frameText(page, '.more-drawer')).not.toMatch(DIACRITIC);
    const say = alertsT('en');
    await form.getByLabel(say('alerts.form.against'), { exact: true }).selectOption('level');
    await form.getByLabel(/^Level/).fill('70');
    await form.getByRole('button', { name: say('alerts.form.save') }).tap();
    await expect(alertsPanel(page).locator('.alert-row')).toContainText(say('alerts.state.ACTIVE'));
    expect(await frameText(page, '.more-drawer')).not.toMatch(DIACRITIC);
    expect(await scrollWidth(page)).toBeLessThanOrEqual(360);
});
