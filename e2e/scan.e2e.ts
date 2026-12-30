import { expect, type Page } from '@playwright/test';
import type { BarWindow, Published, RunResult } from '../src/library/types';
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
import {
    fieldPaths,
    openScan,
    runScan,
    scanPanel,
    scanRows,
    SCANNED,
    st,
    unfold,
    viNumber,
} from './tools';

// "Điều kiện của tôi" của trang Lọc mã từ đầu tới cuối (project `desktop`). Khách chỉ chạy mẫu mặc định: mọi khách của máy này chung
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
    await seed(page, { 'merix.workspace': workspace({ symbol: 'VNINDEX', range: 'ALL' }) });
    await openScan(page);
    const first = await runScan(page);
    expect(first.status.state).toBe('DONE');
    expect(first.status.rows.length).toBeGreaterThan(0);
    const rsi = await column(page, 'RSI');
    expect(Math.max(...rsi)).toBeLessThanOrEqual(30);

    const [symbol] = (await scanRows(page))[0]!;
    await scanPanel(page).locator('.scan-table tbody tr').first().locator('td').nth(1).click();
    await expect(scanPanel(page).locator('.scan-table [aria-current]')).toHaveCount(1);
    await expect(cell(page)).toHaveAttribute('data-symbol', symbol!);
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
    // RSI tự bật theo điều kiện. Chờ biểu đồ tải đủ 1.500 phiên như bản ở máy chủ: RSI nhớ cả quá khứ.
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
    // Sang trang Lọc mã, với đúng công thức đang soạn dở.
    await expect(page).toHaveURL(/\/scan\?c=mine#scan=formula$/);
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

    await unfold(page, '.scan-more-tools');
    const [download] = await Promise.all([
        page.waitForEvent('download'),
        button(page, st('scan.csv')).click(),
    ]);
    expect(download.suggestedFilename()).toBe(`scan_1D_${status.session!.replaceAll('-', '')}.csv`);
    const lines = await readCsv(download);
    expect(lines).toHaveLength(status.rows.length + 1);
    expect(lines[0]).toContain('Biên độ');

    // Mẫu sẵn với số khác: biểu đồ cho thấy đúng đường đã lọc.
    await unfold(page, '.scan-side');
    await scanPanel(page).getByLabel(st('scan.source')).selectOption('preset');
    await scanPanel(page).getByLabel(st('scan.preset')).selectOption('belowSma');
    await scanPanel(page).getByLabel(st('scan.value.sma')).fill('50');
    expect((await runScan(page)).status.state).toBe('DONE');
    await hasNumber(page, 'SMA 50');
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
    test(`a formula that takes ${kind} does not stop others from publishing and running hidden ones`, async ({
        page,
    }) => {
        const [attacker, author, visitor] = [
            await newAccount(),
            await newAccount(),
            await newAccount(),
        ];
        const slug = uniqueSlug();
        const { versionId } = await publishHidden(author, offsetFormula(0, slug), {
            slug,
            name: slug,
        });
        const check = (status: ScanStatus) => {
            expect(status.reason).toBe(reason);
            expect(status.rows).toHaveLength(reason ? 0 : status.total - status.failed);
            // Mỗi mã chỉ có 200 mili giây thật, nên máy bận thì vài mã quá hạn; lượt lọc vẫn xong khi
            // không quá năm mã như thế.
            if (!reason) expect(status.failed).toBeLessThanOrEqual(5);
        };
        // Trình soạn đã chạy thử và chặn công thức xin quá nhiều dãy: chỉ người gọi thẳng máy chủ gửi được.
        if (source !== TOO_LARGE) {
            await signIn(page, attacker);
            await openChart(page);
            await openEditor(page);
            await editor(page)
                .getByRole('textbox', { name: et('editor.code') })
                .fill(source(uniqueSlug()));
            const send = editor(page).getByRole('button', { name: et('editor.scan'), exact: true });
            await expect(send).toBeEnabled({ timeout: 15_000 });
            await send.click();
            check((await runScan(page)).status);
            const panel = scanPanel(page);
            await expect(panel.locator('.scan-table')).toHaveCount(reason ? 0 : 1);
            if (reason) await expect(panel.locator('.scan-problem')).toHaveText(st('fail.heavy'));
        }

        // Gửi lại nó cho tới khi có một lượt của người khác bắt đầu và xong trong lúc nó còn chạy. Mỗi lượt
        // một `shift` mới, nếu không thì câu trả lời là của bộ đệm chứ không phải của dịch vụ tính.
        const { priceBasis, bars } = await call<{ priceBasis: string; bars: { date: string }[] }>(
            'GET',
            'chart/FPT/bars?limit=1500',
        );
        const window: BarWindow = {
            symbol: 'FPT',
            timeframe: '1D',
            from: bars[0]!.date,
            to: bars.at(-1)!.date,
            priceBasis,
        };
        const turns: { took: number; during: boolean }[] = [];
        let sent = 0;
        while (!turns.some(({ during }) => during) && sent < 10 && turns.length < 15) {
            sent += 1;
            let status = await call<ScanStatus>(
                'POST',
                'scans',
                {
                    target: { source: source(uniqueSlug()) },
                    params: {},
                    timeframe: '1D',
                    within: 1,
                },
                attacker.token,
            );
            const running = async () => {
                status = await call('GET', `scans/${status.scanId}`, undefined, attacker.token);
                return status.state === 'RUNNING';
            };
            while (!['DONE', 'FAILED'].includes(status.state)) {
                const began = await running();
                // Mỗi tài khoản đăng được 20 lần một giờ: đủ lượt rồi thì chỉ chờ nó xong.
                if (turns.length === 15) {
                    await page.waitForTimeout(250);
                    continue;
                }
                const start = Date.now();
                const params = { shift: 10 + turns.length };
                const drawn = await call<RunResult>(
                    'POST',
                    `indicator-versions/${versionId}/run`,
                    { window, params },
                    visitor.token,
                );
                expect(drawn.times).toHaveLength(bars.length);
                const mine = uniqueSlug();
                await publishByApi(author, offsetFormula(1, mine), { slug: mine, name: mine });
                const took = Date.now() - start;
                turns.push({ took, during: (await running()) && began });
            }
            check(status);
        }
        console.log(
            `${kind}: ${sent} scans; others ${turns.map((t) => `${t.took}${t.during ? '*' : ''}`)} ms`,
        );
        expect(turns.some(({ during }) => during)).toBe(true);
        expect(Math.max(...turns.map(({ took }) => took))).toBeLessThan(5_000);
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
    await openScan(page);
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
    await openScan(guest);
    await scanPanel(guest).getByLabel(st('scan.source')).selectOption('chart');
    await expect(scanPanel(guest).locator('.scan-problem')).toContainText(st('scan.guest'));
    await expect(button(guest, st('scan.run'))).toBeDisabled();
    await expect(scanPanel(guest).getByRole('link', { name: st('scan.signIn') })).toHaveAttribute(
        'href',
        new RegExp(`/account/sign-in\\?next=.*%23scan%3D${made.versionId}$`),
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
