import { expect, type Page } from '@playwright/test';
import type { TestReply, TestRequest } from '../src/tools/types';
import { call, forgetAccounts, newAccount, signIn, test } from './account';
import { open, seed, workspace } from './chart';
import { hasNumber, publishByApi, publishHidden, uniqueSlug } from './formulas';
import { contains, listen, secretFormula } from './leaks';
import { crossFormula, fieldPaths, openTool, te, testerPanel } from './tools';

// Kiểm thử và dò tham số từ đầu tới cuối (project `desktop`): bản mở chạy trong trình duyệt, bản ẩn ở
// máy chủ, và hai bên phải ra cùng những con số.

test.afterAll(forgetAccounts);
test.beforeEach(() => test.setTimeout(180_000));

const lib = (versionId: number) => ({ id: `lib:${versionId}:a`, defId: `lib:${versionId}` });
const button = (page: Page, name: string) =>
    testerPanel(page).getByRole('button', { name, exact: true });
const pickFormula = (page: Page, name: string) =>
    testerPanel(page).getByLabel(te('tester.formula')).selectOption({ label: name });

/** Bấm chạy và chờ xong; trả nút chạy của chế độ đang chọn. */
async function run(page: Page, mode: 'test' | 'sweep'): Promise<void> {
    await button(page, te(mode === 'test' ? 'tester.run' : 'sweep.run')).click();
    await expect(testerPanel(page).getByText(te('tester.finished'))).toBeVisible({
        timeout: 60_000,
    });
    await expect(testerPanel(page).locator('.tester-problem')).toHaveCount(0);
}

const cells = (page: Page, table: string): Promise<string[]> =>
    testerPanel(page)
        .locator(`${table} tbody tr`)
        .evaluateAll((rows) =>
            rows.map((row) =>
                [...row.children].map((each) => each.textContent!.trim()).join(' | '),
            ),
        );
const figures = (page: Page) => testerPanel(page).locator('.tester-figures > div').allInnerTexts();

test('the open and the hidden version of a strategy give the same report and trades', async ({
    page,
}) => {
    const [author, caller] = [await newAccount(), await newAccount()];
    const [openSlug, hiddenSlug] = [uniqueSlug(), uniqueSlug()];
    const source = crossFormula(openSlug);
    const shown = await publishByApi(author, source, { slug: openSlug, name: openSlug });
    const hidden = await publishHidden(author, source, { slug: hiddenSlug, name: hiddenSlug });
    await signIn(page, caller);
    await seed(page, {
        'merix.workspace': workspace({
            indicators: [lib(shown.versionId), lib(hidden.versionId)],
        }),
    });
    const sent: string[] = [];
    page.on('request', (request) => {
        const { pathname } = new URL(request.url());
        if (/\/api\/tools\/(tests|draft-tests)/.test(pathname)) sent.push(pathname);
    });
    await open(page);
    for (const slug of [openSlug, hiddenSlug]) await hasNumber(page, slug);
    await openTool(page, 'tester');
    // Cả lịch sử: nhiều lệnh nhất, nên khác nhau ở đâu cũng lộ ra.
    await testerPanel(page).getByLabel(te('tester.years')).selectOption('all');

    const read = async (slug: string) => {
        await pickFormula(page, slug);
        await run(page, 'test');
        await expect(testerPanel(page).locator('.tester-outcome h3')).toContainText(slug);
        return { figures: await figures(page), trades: await cells(page, '.tester-trades') };
    };
    const mine = await read(openSlug);
    expect(sent).toEqual([]);
    expect(mine.figures).toHaveLength(8);
    expect(mine.trades.length).toBeGreaterThan(20);
    const theirs = await read(hiddenSlug);
    expect(sent).toEqual([`/api/tools/tests/${hidden.versionId}`]);
    expect(theirs).toEqual(mine);

    // Dò: cùng những bộ, cùng thứ tự, cùng con số. Rồi đổi phí: cả hai bảng đổi theo.
    await button(page, te('tester.mode.sweep')).click();
    const sweep = async (slug: string) => {
        await pickFormula(page, slug);
        for (const [label, value] of [
            [te('sweep.from'), '8'],
            [te('sweep.to'), '16'],
            [te('sweep.step'), '4'],
        ] as const)
            await testerPanel(page).getByLabel(label).first().fill(value);
        await run(page, 'sweep');
        await expect(testerPanel(page).locator('.tester-outcome h3')).toContainText(slug);
        return cells(page, '.tester-sweep');
    };
    const [before, hiddenBefore] = [await sweep(openSlug), await sweep(hiddenSlug)];
    expect(before).toHaveLength(3);
    expect(hiddenBefore).toEqual(before);

    await testerPanel(page).getByTitle(te('tester.rulesEdit')).click();
    await testerPanel(page).getByLabel(te('tester.fee')).fill('1');
    await testerPanel(page).getByLabel(te('tester.fee')).press('Tab');
    await expect(testerPanel(page).getByText(te('tester.stale'))).toBeVisible();
    const [after, hiddenAfter] = [await sweep(openSlug), await sweep(hiddenSlug)];
    expect(hiddenAfter).toEqual(after);
    const profits = (rows: string[]) =>
        Object.fromEntries(rows.map((row) => row.split(' | ').slice(0, 2)));
    for (const [set, profit] of Object.entries(profits(before)))
        expect(profits(after)[set], set).not.toBe(profit);

    // Lần kiểm thử cũng dùng phí mới.
    await button(page, te('tester.mode.test')).click();
    expect((await read(openSlug)).figures).not.toEqual(mine.figures);
});

const REPORT = [
    'cagr',
    'filledOpens',
    'holdReturn',
    'maxDrawdown',
    'missed.locked',
    'missed.noTrading',
    'missed.tooSmall',
    'openProfit',
    'profitFactor',
    'sharpe',
    'totalReturn',
    'trades',
    'winRate',
];
const TRADE = ['entryPrice', 'entryTime', 'exitPrice', 'exitTime', 'open', 'profit', 'quantity'];

test('testing a hidden strategy tells its trades and nothing of the formula', async ({
    page,
    device,
}) => {
    const [author, caller] = [await newAccount(), await newAccount()];
    const slug = uniqueSlug();
    const name = `Ẩn ${slug}`;
    const secret = secretFormula('Đường ẩn');
    const source =
        `${secret.source}input n = int(20, title = "Kỳ", min = 5, max = 60)\n` +
        'buy(crossover(close, sma(close, n)))\nsell(crossunder(close, sma(close, n)))\n';
    const { versionId } = await publishHidden(author, source, { slug, name });
    const items = { 'merix.workspace': workspace({ indicators: [lib(versionId)] }) };

    await signIn(page, caller);
    const ear = listen(page);
    await ear.settle();
    await seed(page, items);
    let asked: TestRequest | undefined;
    page.on('request', (request) => {
        if (/\/api\/tools\/tests/.test(request.url())) asked ??= request.postDataJSON();
    });
    await open(page);
    await hasNumber(page, name);
    await openTool(page, 'tester');
    await run(page, 'test');
    expect((await cells(page, '.tester-trades')).length).toBeGreaterThan(0);
    await button(page, te('tester.mode.sweep')).click();
    await expect(testerPanel(page)).toContainText(te('tester.server', { max: 36 }));
    await run(page, 'sweep');
    await expect(testerPanel(page).locator('.tester-trades')).toHaveCount(0);
    await ear.settle();
    expect(ear.unread).toEqual([]);
    expect(ear.found(secret)).toEqual([]);

    // Backend trả gì, trước khi trang kịp bỏ đi: chỉ lệnh đã khớp; dò thì không có lệnh nào.
    const send = (body: TestRequest) =>
        call<TestReply>('POST', `indicator-versions/${versionId}/test`, body, caller.token);
    const one = await send({ ...asked!, grid: null });
    const many = await send({ ...asked!, grid: [{ name: 'n', from: 10, to: 20, step: 10 }] });
    expect(fieldPaths(one)).toEqual(
        [
            'kind',
            ...REPORT.map((each) => `report.${each}`),
            ...TRADE.map((each) => `trades[].${each}`),
        ].sort(),
    );
    expect(fieldPaths(many)).toEqual(
        [
            'kind',
            'split',
            'cells[].failure',
            'cells[].params.n',
            ...['train', 'check'].flatMap((part) =>
                REPORT.map((each) => `cells[].${part}.${each}`),
            ),
        ].sort(),
    );
    for (const reply of [one, many]) expect(contains(JSON.stringify(reply), secret)).toBe(false);

    const guest = await device();
    await seed(guest, items);
    await open(guest);
    await hasNumber(guest, name);
    await openTool(guest, 'tester');
    await expect(testerPanel(guest).locator('.tester-problem')).toContainText(te('tester.guest'));
    await expect(button(guest, te('tester.run'))).toBeDisabled();
    await expect(
        testerPanel(guest).getByRole('link', { name: te('tester.signIn') }),
    ).toHaveAttribute('href', /\/account\/sign-in\?next=/);
    await expect(call('POST', `indicator-versions/${versionId}/test`, asked)).rejects.toThrow(
        /401/,
    );
});
