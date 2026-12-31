import { expect, test, type Locator } from '@playwright/test';
import {
    allDays,
    cell,
    csvDates,
    dataRow,
    tickRows,
    drag,
    focusChart,
    holdChunk,
    hover,
    labelValue,
    legendChange,
    legendDate,
    legendField,
    open,
    plot,
    priceTicks,
    seed,
    stored,
    textProbe,
    visibleCsv,
    workspace,
    intervalButton,
} from './chart';
import { horizontalOverflow } from './overflow';

// Đi lại trên biểu đồ, thang giá và khung tuỳ chỉnh (project `desktop`). Dựa trên broker_intelligence
// `e2e/chart-navigation.e2e.ts` (`750b1eb`); viết lại cho MERIX: đọc DOM, CSV nến đang thấy và chữ
// engine vẽ lên canvas, không có hook debug.

test.beforeEach(async ({ page }) => {
    await page.addInitScript(textProbe);
    await seed(page, { 'merix.workspace': workspace({}) });
});

test('Alt+G pages back to 02/01/2015', async ({ page }) => {
    await open(page);
    // Nghe sau khi trang đã sẵn sàng: trang lùi nào cũng là do Alt+G xin, không phải lượt tải đầu.
    const before: string[] = [];
    page.on('request', (r) => {
        if (r.url().includes('kind=bars') && r.url().includes('before=')) before.push(r.url());
    });
    await focusChart(page);
    await page.keyboard.press('Alt+G');
    const dialog = page.getByRole('dialog', { name: 'Tới ngày' });
    await dialog.getByRole('textbox').fill('02/01/2015');
    await dialog.getByRole('button', { name: 'Tới ngày' }).click();
    await expect(dialog).toHaveCount(0);
    expect(before.length).toBeGreaterThan(0);
    // Nến giữa khung giá chính. 01–04/01/2015 là nghỉ Tết dương lịch, không có phiên 02/01/2015:
    // giữa khung là phiên liền trước, 31/12/2014 (cả ở cửa sổ dữ liệu lẫn chú giải).
    await page.keyboard.press('Alt+D');
    await expect(page.locator('.data-window')).toBeVisible();
    await hover(page, 0.5);
    await expect(dataRow(page, 'Thời gian')).toHaveText('31/12/2014');
    await expect(legendDate(page)).toHaveText('31/12/2014');
});

test('a date typed right after Alt+G, before the chunk arrives, is all kept', async ({ page }) => {
    const release = await holdChunk(page, 'GoToDate');
    await open(page);
    await focusChart(page);
    await page.keyboard.press('Alt+G');
    await page.keyboard.type('02/01/2015');
    const dialog = page.getByRole('dialog', { name: 'Tới ngày' });
    await expect(dialog).toHaveCount(0);
    release();
    await expect(dialog.getByRole('textbox')).toHaveValue('02/01/2015');
});

test('End reaches the latest bar and Home the first', async ({ page, request }) => {
    const latest = (
        (await (await request.get('/api/market?kind=bars&symbol=FPT&limit=1')).json()) as {
            bars: { date: string }[];
        }
    ).bars.at(-1)!.date;
    const first = (await allDays(request, 'FPT'))[0];
    await open(page);
    await focusChart(page);
    await page.keyboard.press('Home');
    await expect.poll(async () => csvDates(await visibleCsv(page))[0]).toBe(first);
    await focusChart(page);
    await page.keyboard.press('End');
    await expect.poll(async () => csvDates(await visibleCsv(page)).at(-1)).toBe(latest);
});

test('"Về nến mới nhất" shows after a drag and takes the chart back', async ({ page }) => {
    await open(page);
    const back = cell(page).getByRole('button', { name: 'Về nến mới nhất' });
    await expect(back).toHaveCount(0);
    await drag(page, 400);
    await expect(back).toBeVisible();
    await back.click();
    await expect(back).toHaveCount(0);
});

test('% and log change the axis and survive a reload', async ({ page }) => {
    await seed(page, { 'merix.workspace': workspace({ range: 'ALL' }) });
    await open(page);
    const bar = cell(page).locator('.range-bar');
    await expect.poll(() => priceTicks(page)).not.toEqual([]);
    const linear = await tickRows(page);
    expect(linear.some((label) => label.includes('%'))).toBe(false);

    await bar.getByRole('button', { name: 'Thang phần trăm' }).click();
    await expect.poll(async () => (await priceTicks(page)).some((l) => l.endsWith('%'))).toBe(true);
    await page.reload();
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
    await expect(bar.getByRole('button', { name: 'Thang phần trăm' })).toHaveAttribute(
        'aria-pressed',
        'true',
    );
    await expect.poll(async () => (await priceTicks(page)).some((l) => l.endsWith('%'))).toBe(true);

    await bar.getByRole('button', { name: 'Thang logarit' }).click();
    await expect
        .poll(async () => {
            const ticks = await priceTicks(page);
            return ticks.length > 0 && !ticks.some((l) => l.endsWith('%'));
        })
        .toBe(true);
    // FPT từ 2006: thang log đặt nhãn (chữ hay chỗ) khác thang tuyến tính trên cùng khoảng nhìn.
    await expect.poll(() => tickRows(page)).not.toEqual(linear);
    expect((await stored(page)).slots[0]!['scale']).toMatchObject({ mode: 'logarithmic' });
    await page.reload();
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
    await expect(bar.getByRole('button', { name: 'Thang logarit' })).toHaveAttribute(
        'aria-pressed',
        'true',
    );
    await expect.poll(() => tickRows(page)).not.toEqual(linear);
});

test('the price axis menu inverts the scale', async ({ page }) => {
    await open(page);
    await expect.poll(async () => (await priceTicks(page)).length).toBeGreaterThan(2);
    const values = async () => (await priceTicks(page)).map(labelValue);
    const down = await values();
    // Không đảo: giá giảm dần từ trên xuống.
    expect(down[0]!).toBeGreaterThan(down.at(-1)!);
    const host = (await cell(page).locator('.chart-host').boundingBox())!;
    await page.mouse.click(host.x + host.width - 20, host.y + host.height * 0.4, {
        button: 'right',
    });
    const menu = page.getByRole('menu', { name: 'Thang giá' });
    await menu.getByRole('menuitemcheckbox', { name: 'Đảo thang giá' }).click();
    await expect
        .poll(async () => {
            const up = await values();
            return up.length > 2 && up[0]! < up.at(-1)!;
        })
        .toBe(true);
    expect((await stored(page)).slots[0]!['scale']).toMatchObject({ inverted: true });
});

test('a 3M timeframe from "Khung khác" draws quarters and survives a reload', async ({ page }) => {
    await open(page);
    await intervalButton(page).click();
    await page.getByRole('menuitem', { name: 'Khung khác, ví dụ 3D, 2W hay 6M' }).click();
    const entry = page.getByRole('textbox', { name: 'Đổi khung thời gian' });
    await entry.fill('3M');
    await entry.press('Enter');
    const quarters = async () => {
        const dates = csvDates(await visibleCsv(page));
        // Mỗi nến một quý: tháng bắt đầu là 1, 4, 7 hay 10, hai nến liền nhau cách đúng 3 tháng.
        const months = dates.map((d) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1);
        return (
            dates.length > 2 &&
            months.every((m) => m % 3 === 0) &&
            months.slice(1).every((m, i) => m - months[i]! === 3)
        );
    };
    await expect.poll(quarters).toBe(true);
    expect((await stored(page)).slots[0]!['timeframe']).toBe('3M');
    await page.reload();
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
    await expect.poll(quarters).toBe(true);
});

test('the scale switches stay in view in the narrow cells of an eight grid at 1280 px', async ({
    page,
}) => {
    // Ô chừng 220 px, hẹp hơn cả thanh dưới: mốc cuộn ngang (thanh cuộn ẩn) nhưng %, log và "A"
    // luôn thấy, cuộn tới đầu nào cũng vậy.
    await page.setViewportSize({ width: 1280, height: 800 });
    await seed(page, {
        'merix.workspace': JSON.stringify({ version: 3, layout: 'eight' }),
    });
    await open(page, '/asset/FPT', 8);
    for (let slot = 0; slot < 8; slot++) {
        const bar = cell(page, slot).locator('.range-bar');
        await expect(bar).toBeVisible();
        for (const end of ['start', 'end'] as const) {
            const cut = await bar.evaluate((el, at) => {
                el.scrollLeft = at === 'start' ? 0 : el.scrollWidth;
                const b = el.getBoundingClientRect();
                const s = el.querySelector('.range-scale')!.getBoundingClientRect();
                return s.left < b.left - 0.5 || s.right > b.right + 0.5;
            }, end);
            expect(cut, `slot ${slot}, scrolled to the ${end}`).toBe(false);
        }
    }
    // Tab qua từng mốc tới nút lịch: mốc có tiêu điểm cuộn ra hẳn, không nằm dưới công tắc.
    const bar = cell(page, 0).locator('.range-bar');
    await bar.evaluate((el) => (el.scrollLeft = 0));
    const stops = bar.locator('.range-preset');
    await stops.first().focus();
    const count = await stops.count();
    for (let i = 1; i < count; i++) {
        await page.keyboard.press('Tab');
        await expect(stops.nth(i)).toBeFocused();
        const covered = await stops.nth(i).evaluate((el) => {
            const scale = el.closest('.range-bar')!.querySelector('.range-scale')!;
            return el.getBoundingClientRect().right > scale.getBoundingClientRect().left + 0.5;
        });
        expect(covered, `stop ${i} of ${count - 1}`).toBe(false);
    }
});

test('the full legend date fits the narrow cells of an eight grid', async ({ page }) => {
    // Máy tính bảng dọc: lưới tám hai cột, khung giá mỗi ô vừa trên 360 px (`NARROW_PANE`), ô hẹp
    // nhất còn hiện ngày ở dòng đầu.
    await page.setViewportSize({ width: 980, height: 1180 });
    await seed(page, {
        'merix.workspace': JSON.stringify({ version: 3, layout: 'eight' }),
    });
    await open(page, '/asset/FPT', 8);
    for (let slot = 0; slot < 8; slot++) {
        const header = cell(page, slot).locator('.chart-header');
        await expect(header.locator('.chart-symbol')).toBeVisible();
        const width = (await plot(page, slot)).width;
        expect(width).toBeGreaterThan(360);
        expect(width).toBeLessThan(420);
        await expect(legendDate(page, slot)).toHaveText(/^\d{2}\/\d{2}\/\d{4}$/);
        expect(await horizontalOverflow(page, `[data-slot="${slot}"] .chart-legend`)).toEqual([]);
        // Ngày đủ năm không thêm hàng: nó cùng hàng với mã, M C T Đ và % đổi không xuống quá hàng
        // thứ hai. "Đóng cửa gốc" (chỉ khi giá đã điều chỉnh) được xuống hàng ba, có ngày hay không.
        const top = async (locator: Locator) => (await locator.boundingBox())!.y;
        const first = await top(header.locator('.chart-symbol'));
        expect(Math.abs((await top(legendDate(page, slot))) - first)).toBeLessThan(2);
        expect((await top(legendField(page, 'Đ', slot))) - first).toBeLessThan(24);
        expect((await top(legendChange(page, slot))) - first).toBeLessThan(24);
    }
});
