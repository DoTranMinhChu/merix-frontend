import { expect, type Page } from '@playwright/test';
import type { Published } from '../src/library/types';
import type { ScanRequest, ScanStatus } from '../src/tools/types';
import {
    call,
    forgetAccounts,
    newAccount,
    openChart,
    signIn,
    test,
    type TestAccount,
} from './account';
import { cell, open, readCsv, seed, workspace } from './chart';
import {
    editor,
    et,
    hasNumber,
    legendRow,
    offsetFormula,
    openEditor,
    publishByApi,
    publishHidden,
    uniqueSlug,
    write,
} from './formulas';
import { contains, listen, secretFormula } from './leaks';
import { fieldPaths, openTool, runScan, scanPanel, scanRows, SCANNED, st, viNumber } from './tools';

// Lọc mã từ đầu tới cuối (project `desktop`). Khách chỉ chạy mẫu mặc định: mọi khách của máy này chung
// một IP, chỉ có 5 lượt mới trong 10 phút, còn lượt trúng bộ đệm thì không tính. Công thức riêng thì
// chạy bằng một tài khoản mới.

test.afterAll(forgetAccounts);
test.beforeEach(() => test.setTimeout(180_000));

const button = (page: Page, name: string) =>
    scanPanel(page).getByRole('button', { name, exact: true });
/** Các ô của cột `name`, theo thứ tự đang hiện. */
async function column(page: Page, name: string): Promise<number[]> {
    const heads = await scanPanel(page).locator('.scan-table thead th bdi').allTextContents();
    const at = heads.indexOf(name);
    expect(at, `${name} in ${heads}`).toBeGreaterThan(0);
    return (await scanRows(page)).map((row) => viNumber(row[at]!));
}

/** Lọc thẳng qua backend cho tới khi xong; `acc` là người gọi. */
async function scanByApi(acc: TestAccount, request: ScanRequest): Promise<ScanStatus> {
    let status = await call<ScanStatus>('POST', 'scans', request, acc.token);
    await expect
        .poll(async () => {
            if (!['DONE', 'FAILED'].includes(status.state))
                status = await call<ScanStatus>(
                    'GET',
                    `scans/${status.scanId}`,
                    undefined,
                    acc.token,
                );
            return status.state;
        }, SCANNED)
        .toMatch(/DONE|FAILED/);
    return status;
}

test('a guest runs the RSI preset; its number is the one on the chart', async ({ page }) => {
    // Khởi điểm khác hẳn các mã tìm ra được: bấm dòng phải đổi mã thật.
    await seed(page, { 'merix.workspace': workspace({ symbol: 'VNINDEX', range: 'ALL' }) });
    await open(page, '/chart/VNINDEX');
    await openTool(page, 'scan');
    const first = await runScan(page);
    expect(first.status.state).toBe('DONE');
    expect(first.status.rows.length).toBeGreaterThan(0);
    const rsi = await column(page, 'RSI');
    expect(Math.max(...rsi)).toBeLessThan(30);

    const [symbol] = (await scanRows(page))[0]!;
    await scanPanel(page).locator('.scan-table tbody tr').first().locator('td').nth(1).click();
    await expect(cell(page)).toHaveAttribute('data-symbol', symbol!);
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
    // Thêm RSI bằng tay rồi chờ biểu đồ tải đủ 1.500 phiên như bản ở máy chủ: RSI nhớ cả quá khứ.
    await page.locator('.top-bar').getByRole('button', { name: 'Chỉ báo', exact: true }).click();
    const search = page.locator('.indicator-browser.dialog').getByRole('combobox');
    await search.fill('rsi');
    await search.press('Enter');
    await search.press('Escape');
    await hasNumber(page, 'RSI 14');
    await page.waitForLoadState('networkidle');
    await page.mouse.move(5, 5);
    await expect
        .poll(async () =>
            viNumber(
                (await legendRow(page, 'RSI 14').locator('.legend-value').first().textContent()) ??
                    '',
            ),
        )
        .toBe(rsi[0]);

    // Lượt hai trúng bộ đệm: câu trả lời của chính POST đã có kết quả, không phải hỏi lại.
    const second = await runScan(page);
    expect(second.asked).toBe(1);
    expect(second.status).toMatchObject({ state: 'DONE', session: first.status.session });
    expect(second.status.rows).toEqual(first.status.rows);
});

test('a draft with only column() lists every symbol, sorts by it and saves a CSV', async ({
    page,
}) => {
    await signIn(page, await newAccount());
    await openChart(page);
    await openEditor(page);
    const tag = uniqueSlug();
    await write(
        page,
        `indicator("${tag}")\ncolumn("Biên độ", (high - low) / close * 100, format = "percent")\n`,
    );
    await editor(page)
        .getByRole('button', { name: et('editor.scan'), exact: true })
        .click();
    await expect(scanPanel(page)).toBeVisible();
    const { status } = await runScan(page);
    expect(status.state).toBe('DONE');
    expect(status.rows).toHaveLength(status.total - status.failed);
    expect(status.rows.length).toBeGreaterThan(100);
    await expect(scanPanel(page).locator('.scan-about')).toContainText('bảng có mọi mã');

    const head = scanPanel(page).locator('.scan-table thead th').filter({ hasText: 'Biên độ' });
    const read = async () => (await column(page, 'Biên độ')).filter(Number.isFinite);
    const seen = new Set<string | null>();
    for (let press = 0; press < 2; press++) {
        const before = await head.getAttribute('aria-sort');
        await head.getByRole('button').click();
        await expect.poll(() => head.getAttribute('aria-sort')).not.toBe(before);
        const order = await head.getAttribute('aria-sort');
        seen.add(order);
        const values = await read();
        const by = order === 'ascending' ? 1 : -1;
        expect(values.length).toBeGreaterThan(50);
        expect(values).toEqual([...values].sort((a, b) => by * (a - b)));
    }
    expect([...seen].sort()).toEqual(['ascending', 'descending']);

    const [download] = await Promise.all([
        page.waitForEvent('download'),
        button(page, st('scan.csv')).click(),
    ]);
    expect(download.suggestedFilename()).toBe(`scan_1D_${status.session!.replaceAll('-', '')}.csv`);
    const lines = await readCsv(download);
    expect(lines).toHaveLength(status.rows.length + 1);
    expect(lines[0]).toContain('Biên độ');
});

/** 512 dãy sống cùng lúc, nhiều nhất mà bộ kiểm công thức còn nhận: tốn bộ nhớ nhất trong mức cho phép. */
const LARGEST = (tag: string) =>
    `indicator("${tag}")\n` +
    Array.from({ length: 256 }, (_, i) => `m${i} = close * ${i + 1.5}\n`).join('') +
    `column("Tổng", ${Array.from({ length: 256 }, (_, i) => `m${i}`).join(' + ')})\n`;
/** Qua được bộ kiểm công thức, nhưng lúc chạy thì xin quá số dãy cho phép. */
const TOO_LARGE = (tag: string) =>
    `indicator("${tag}")\na0 = close\n` +
    Array.from({ length: 300 }, (_, i) => `a${i + 1} = a${i} + sma(close, ${i + 2})\n`).join('') +
    'column("Tổng", a300)\n';
/**Độ lệch chuẩn của khoảng 1.000 nến, cộng dồn nên không cái nào bỏ được: chạy lâu nhất. */
const LONGEST = (tag: string) =>
    `indicator("${tag}")\na0 = close\n` +
    Array.from({ length: 100 }, (_, i) => `a${i + 1} = a${i} + stdev(close, ${1000 - i})\n`).join(
        '',
    ) +
    'column("Tổng", a100)\n';

for (const [kind, source, reason] of [
    ['the most memory allowed', LARGEST, null],
    ['too much memory', TOO_LARGE, 'HEAVY'],
    ['too much time', LONGEST, 'HEAVY'],
] as const)
    test(`a formula that takes ${kind} does not stop others from publishing and drawing hidden ones`, async ({
        page,
        device,
    }) => {
        const [attacker, author] = [await newAccount(), await newAccount()];
        const slug = uniqueSlug();
        const name = `Ẩn ${slug}`;
        const { versionId } = await publishHidden(author, offsetFormula(0, slug), { slug, name });
        // Trình soạn đã chạy thử và chặn công thức xin quá nhiều dãy: chỉ người gọi thẳng máy chủ gửi được.
        const byPage = source !== TOO_LARGE;
        const text = source(uniqueSlug());
        if (byPage) {
            await signIn(page, attacker);
            await openChart(page);
            await openEditor(page);
            await editor(page)
                .getByRole('textbox', { name: et('editor.code') })
                .fill(text);
            const send = editor(page).getByRole('button', { name: et('editor.scan'), exact: true });
            await expect(send).toBeEnabled({ timeout: 15_000 });
            await send.click();
        }

        let ended = false;
        const scan = (
            byPage
                ? runScan(page).then(({ status }) => status)
                : scanByApi(attacker, {
                      target: { source: text },
                      params: {},
                      timeframe: '1D',
                      within: 1,
                  })
        ).finally(() => (ended = true));
        // Trong lúc nó chạy: người khác đăng bài và vẽ chỉ báo ẩn, lần nào cũng được.
        const others: number[] = [];
        const visitor = await device();
        await seed(visitor, {
            'merix.workspace': workspace({
                indicators: [{ id: `lib:${versionId}:a`, defId: `lib:${versionId}` }],
            }),
        });
        do {
            const start = Date.now();
            const mine = uniqueSlug();
            await publishByApi(author, offsetFormula(1, mine), { slug: mine, name: mine });
            await open(visitor);
            await hasNumber(visitor, name);
            others.push(Date.now() - start);
            // Khách được 30 lần tính một phút trên một chỉ báo ẩn, tài khoản được đăng 20 lần một giờ.
            await visitor.waitForTimeout(1_000);
        } while (!ended && others.length < 10);
        const status = await scan;
        console.log(
            `${kind}: ${status.state} ${status.reason}, ${status.failed}/${status.total} failed; others ${others} ms`,
        );
        expect(status.reason).toBe(reason);
        if (reason) {
            expect(status.rows).toEqual([]);
            if (byPage) {
                const problem = scanPanel(page).locator('.scan-problem');
                await expect(problem).toHaveText(st('fail.heavy'));
                await expect(scanPanel(page).locator('.scan-table')).toHaveCount(0);
            }
        } else {
            expect(status.failed).toBe(0);
            expect(status.rows).toHaveLength(status.total);
        }
        // Dịch vụ tính còn nguyên: lượt lọc thường của người khác vẫn chạy.
        const after = await scanByApi(author, {
            target: { source: `indicator("${uniqueSlug()}")\nfilter(close > open)\n` },
            params: {},
            timeframe: '1D',
            within: 1,
        });
        expect(after).toMatchObject({ state: 'DONE', failed: 0 });
    });

/** Những trường mà bảng "Chỉ báo ẩn lộ gì" cho lọc mã, cộng phần nói về cả lượt. */
const SCAN_FIELDS = [
    'ahead',
    'columns[].align',
    'columns[].decimals',
    'columns[].format',
    'columns[].name',
    'current',
    'done',
    'failed',
    'reason',
    'rows[].close',
    'rows[].date',
    'rows[].symbol',
    'rows[].values[]',
    'rows[].volume',
    'scanId',
    'session',
    'skipped.adjusting',
    'skipped.quiet',
    'state',
    'total',
];

test('a hidden indicator scans for others without telling what is in it', async ({
    page,
    device,
}) => {
    const author = await newAccount();
    const slug = uniqueSlug();
    const name = `Ẩn ${slug}`;
    const secret = secretFormula('Đường ẩn');
    const source = `${secret.source}filter(close > sma(close, 20))\ncolumn("Mức", close + shift)\n`;
    const made: Published = await publishByApi(
        author,
        source,
        { slug, name },
        undefined,
        'PROTECTED',
    );

    const caller = await newAccount();
    await signIn(page, caller);
    const ear = listen(page);
    await ear.settle();
    await openChart(page);
    await openTool(page, 'scan');
    await scanPanel(page).getByLabel(st('scan.source')).selectOption('library');
    await scanPanel(page)
        .getByRole('combobox', { name: st('scan.source.library') })
        .fill(slug);
    await scanPanel(page).getByRole('option', { name }).click();
    await expect(scanPanel(page).locator('.scan-card')).toContainText(name);
    const { status } = await runScan(page);
    expect(status.state).toBe('DONE');
    expect(status.rows.length).toBeGreaterThan(0);
    expect(status.rows.length).toBeLessThan(status.total);
    expect((await column(page, 'Mức')).every(Number.isFinite)).toBe(true);
    await ear.settle();
    expect(ear.unread).toEqual([]);
    expect(ear.found(secret)).toEqual([]);

    // Hỏi thẳng backend: không có trường nào mà trang phải bỏ đi, và không có gì về mã không thoả.
    const raw = await scanByApi(caller, {
        target: { versionId: made.versionId },
        params: { shift: 3 },
        timeframe: '1D',
        within: 1,
    });
    expect(raw.state).toBe('DONE');
    expect(fieldPaths(raw)).toEqual(SCAN_FIELDS);
    expect(contains(JSON.stringify(raw), secret)).toBe(false);
    for (const row of raw.rows) expect(row.values).toHaveLength(1);

    // Khách được mời đăng nhập, và backend cũng từ chối.
    const guest = await device();
    await seed(guest, {
        'merix.workspace': workspace({
            indicators: [{ id: `lib:${made.versionId}:a`, defId: `lib:${made.versionId}` }],
        }),
    });
    await open(guest);
    await hasNumber(guest, name);
    await openTool(guest, 'scan');
    await scanPanel(guest).getByLabel(st('scan.source')).selectOption('chart');
    await expect(scanPanel(guest).locator('.scan-problem')).toContainText(st('scan.guest'));
    await expect(button(guest, st('scan.run'))).toBeDisabled();
    await expect(scanPanel(guest).getByRole('link', { name: st('scan.signIn') })).toHaveAttribute(
        'href',
        /\/account\/sign-in\?next=/,
    );
    await expect(
        call('POST', 'scans', {
            target: { versionId: made.versionId },
            params: {},
            timeframe: '1D',
            within: 1,
        }),
    ).rejects.toThrow(/401 SIGN_IN_REQUIRED/);
});
