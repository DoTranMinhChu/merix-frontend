import { expect } from '@playwright/test';
import { test, tt } from './account';
import { cell, csvDates, drag, open, plot, seed, visibleCsv, workspace } from './chart';
import {
    addToChart,
    codeBox,
    draftItem,
    editor,
    et,
    hasNumber,
    lastOffset,
    legendRow,
    offsetFormula,
    openEditor,
    problems,
    saveAs,
} from './formulas';

// Viết công thức trên máy, chưa đăng nhập (project `desktop`): soạn, sửa lỗi, đưa lên biểu đồ, công
// thức phá hoại, phát lại.

const SMA = { id: 'sma:s', defId: 'sma' };

test('a signed-out visitor writes a formula, fixes its error and keeps it on the chart', async ({
    page,
}) => {
    await seed(page, { 'merix.workspace': workspace({}) });
    await open(page);
    await openEditor(page);
    const code = codeBox(page);
    await code.fill('');
    // Gõ từng phím, để danh sách gợi ý mở và đóng như khi người ta gõ thật.
    await code.pressSequentially(
        'indicator("EMA", overlay = true)\n' +
            'input length = int(10, title = "Length")\n' +
            'plot(ema(close, lenght), title = "EMA")\n',
    );
    const wrong = problems(page).getByRole('button', { name: /^Dòng 3, cột 17 / });
    await expect(wrong).toBeVisible();
    // Bấm vào lỗi thì đúng chữ sai được chọn: gõ là thay nó.
    await wrong.click();
    await code.pressSequentially('length');
    await expect(editor(page).getByText(et('editor.noErrors'))).toBeVisible();
    expect(await code.inputValue()).toContain('plot(ema(close, length), title = "EMA")\n');

    await saveAs(page, 'EMA của tôi');
    await addToChart(page);
    await expect(
        editor(page).getByText(tt('indicators.addedOne', { name: 'EMA của tôi' })),
    ).toBeVisible();
    await hasNumber(page, 'EMA của tôi');
    await page.reload();
    await hasNumber(page, 'EMA của tôi');
    await expect(legendRow(page, 'EMA của tôi')).toHaveCount(1);
});

/** Mỗi hàm gọi hàm trước hai lần: 2^40 phép tính nếu trải ra. */
const EXPONENTIAL =
    'indicator("Boom", overlay = true)\nfn f0(x) = x + 1\n' +
    Array.from({ length: 40 }, (_, i) => `fn f${i + 1}(x) = f${i}(x) + f${i}(x)\n`).join('') +
    'plot(f40(close))\n';

/** 100 độ lệch chuẩn của khoảng 1.000 nến, cộng dồn nên không cái nào bỏ được; nhiều hơn thì hết bộ nhớ trước. */
const LONGEST =
    'indicator("Slow", overlay = true)\na0 = close\n' +
    Array.from({ length: 100 }, (_, i) => `a${i + 1} = a${i} + stdev(close, ${1000 - i})\n`).join(
        '',
    ) +
    'plot(a100)\n';

test('hostile formulas stop within 4 s and leave the chart and its other indicators alone', async ({
    page,
}) => {
    test.setTimeout(90_000);
    // "Tất cả": công thức chạy trên cả lịch sử, không phải vài tháng.
    await seed(page, { 'merix.workspace': workspace({ range: 'ALL', indicators: [SMA] }) });
    await open(page);
    await page.waitForLoadState('networkidle');
    await openEditor(page);
    for (const { source, why } of [
        { source: EXPONENTIAL, why: new RegExp(et('diag.FL2004')) },
        // Số phép tính hay đồng hồ 2 giây hết trước là tuỳ máy nhanh hay chậm.
        { source: LONGEST, why: new RegExp(`${et('diag.FL4001')}|${et('diag.FL4004')}`) },
    ]) {
        const before = csvDates(await visibleCsv(page)).at(-1);
        const start = Date.now();
        await codeBox(page).fill(source);
        const stopped = expect(problems(page).filter({ hasText: why }))
            .toBeVisible({ timeout: 4_000 })
            .then(() => Date.now() - start);
        // Kéo ngay trong lúc nó đang chạy: phần nhìn thấy vẫn đổi.
        await drag(page, 200);
        console.log(`hostile formula stopped after ${await stopped} ms: ${why}`);
        expect(csvDates(await visibleCsv(page)).at(-1)).not.toBe(before);
        await hasNumber(page, 'SMA 20');
    }

    // Đưa lên biểu đồ cũng vậy: dòng của nó nêu lý do, chỉ báo khác vẫn có số.
    await codeBox(page).fill(LONGEST);
    await addToChart(page);
    const field = editor(page).getByRole('textbox', { name: et('editor.name') });
    await field.fill('Chậm');
    await field.press('Enter');
    await expect(legendRow(page, 'Chậm').locator('.legend-error')).toHaveText(/đã dừng/, {
        timeout: 4_000,
    });
    await hasNumber(page, 'SMA 20');
    await drag(page, 150);
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
});

test('during replay a user indicator shows nothing after the cursor', async ({ page }) => {
    const id = '11111111-1111-4111-8111-111111111111';
    const defId = `custom:${id}`;
    await seed(page, {
        'merix.workspace': workspace({ indicators: [{ id: `${defId}:a`, defId }] }),
        ...draftItem(id, 'Cộng năm', offsetFormula(3)),
    });
    await open(page);
    await hasNumber(page, 'Cộng năm');
    const whole = await visibleCsv(page);
    const box = await plot(page);
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.4, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Phát lại từ đây' }).click();
    const bar = cell(page).locator('.replay-bar');
    await expect(bar).toBeVisible();

    await hasNumber(page, 'Cộng năm');
    const shown = await visibleCsv(page);
    const [last] = csvDates(shown).slice(-1);
    expect(last! < csvDates(whole).at(-1)!).toBe(true);
    // Nến con trỏ có đúng số nó có khi xem cả lịch sử, và không dòng nào ở sau nó.
    expect(shown.at(-1)).toBe(whole.find((line) => line.startsWith(last!)));
    expect(await lastOffset(page)).toBe(5);
});
