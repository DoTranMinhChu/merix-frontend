import { expect, test, type Page } from '@playwright/test';
import { computeVolumeProfile } from '../packages/chart/src/renderer/volume-profile';
import {
    allBars,
    allDays,
    cell,
    csvDates,
    dataRow,
    flipDate,
    hover,
    labelValue,
    legendDate,
    open,
    plot,
    rgbOf,
    seed,
    textProbe,
    tickRows,
    visibleCsv,
    workspace,
} from './chart';

// Phát lại (project `desktop`). Dựa trên broker_intelligence `e2e/replay.e2e.ts` (`750b1eb`); viết
// lại cho MERIX: chỉ số nến đọc ở thanh phát lại, nến con trỏ ở cửa sổ dữ liệu, chú giải và CSV.

const bar = (page: Page) => cell(page).locator('.replay-bar');
const position = (page: Page) =>
    bar(page)
        .getByRole('slider', { name: 'Vị trí phát lại' })
        .evaluate((el) => Number((el as HTMLInputElement).value));

/** Bấm phải lên khung giá chính ở `fx` rồi chọn "Phát lại từ đây". */
async function replayFrom(page: Page, fx: number) {
    const box = await plot(page);
    await page.mouse.click(Math.round(box.x + box.width * fx), box.y + box.height * 0.4, {
        button: 'right',
    });
    await page.getByRole('menuitem', { name: 'Phát lại từ đây' }).click();
    await expect(bar(page)).toBeVisible();
}

/** Mở ô ở mốc "Tất cả" và chờ hết lịch sử (chỉ số nến khi ấy là chỉ số trong cả lịch sử). */
async function openAll(page: Page, indicators: unknown[] = []) {
    let last = false;
    page.on('response', async (res) => {
        if (!res.url().includes('kind=bars') || !res.ok()) return;
        const body = (await res.json().catch(() => null)) as { nextBefore: string | null } | null;
        if (body?.nextBefore === null) last = true;
    });
    await seed(page, { 'merix.workspace': workspace({ range: 'ALL', indicators }) });
    await open(page);
    await expect.poll(() => last, { timeout: 30_000 }).toBe(true);
    await page.waitForLoadState('networkidle');
}

test('replay from the context menu starts on the picked bar', async ({ page, request }) => {
    const days = await allDays(request, 'FPT');
    await openAll(page);
    await page.keyboard.press('Alt+D');
    await expect(page.locator('.data-window')).toBeVisible();
    await hover(page, 0.6);
    const picked = (await dataRow(page, 'Thời gian').textContent())!;
    const index = days.indexOf(flipDate(picked));
    expect(index).toBeGreaterThan(0);
    await replayFrom(page, 0.6);
    // Số nến trên biểu đồ là chỉ số đã chọn cộng 1; tổng là cả lịch sử.
    await expect.poll(() => position(page)).toBe(index + 1);
    await expect(bar(page).locator('.replay-position')).toHaveText(
        `Nến ${(index + 1).toLocaleString('en-US')} trên ${days.length.toLocaleString('en-US')}`,
    );
    expect(csvDates(await visibleCsv(page)).at(-1)).toBe(flipDate(picked));
    // Con trỏ chuột rời biểu đồ: chú giải đọc nến con trỏ phát lại, không phải nến mới nhất.
    await page.mouse.move(5, 5);
    await expect(legendDate(page)).toHaveText(picked);
});

test('ten times speed moves about ten bars a second', async ({ page }) => {
    await seed(page, { 'merix.workspace': workspace({}) });
    await open(page);
    await replayFrom(page, 0.3);
    await bar(page).getByLabel('Tốc độ phát lại').selectOption('10');
    const start = await position(page);
    await bar(page).getByRole('button', { name: 'Chạy' }).click();
    await page.waitForTimeout(1000);
    await bar(page).getByRole('button', { name: 'Tạm dừng' }).click();
    const moved = (await position(page)) - start;
    test.info().annotations.push({ type: 'bars-in-1s-at-10x', description: String(moved) });
    expect(moved).toBeGreaterThanOrEqual(6);
    expect(moved).toBeLessThanOrEqual(14);
});

test('stopping gives back the latest session', async ({ page, request }) => {
    const days = await allDays(request, 'FPT');
    const latest = days.at(-1)!;
    await seed(page, { 'merix.workspace': workspace({}) });
    await open(page);
    await replayFrom(page, 0.4);
    expect(csvDates(await visibleCsv(page)).at(-1)).not.toBe(latest);
    await bar(page).getByRole('button', { name: 'Thoát phát lại' }).click();
    await expect(bar(page)).toHaveCount(0);
    await page.mouse.move(5, 5);
    await expect(legendDate(page)).toHaveText(flipDate(latest));
    await expect.poll(async () => csvDates(await visibleCsv(page)).at(-1)).toBe(latest);
});

test('changing the symbol stops the replay', async ({ page }) => {
    await seed(page, { 'merix.workspace': workspace({}) });
    await open(page);
    await replayFrom(page, 0.4);
    await page.locator('.top-bar .symbol-select').click();
    const input = page.locator('.symbol-popover').getByRole('combobox');
    await input.fill('HPG');
    await input.press('Enter');
    await expect(cell(page)).toHaveAttribute('data-symbol', 'HPG');
    await expect(bar(page)).toHaveCount(0);
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
});

/** Toạ độ y (px CSS) của đường POC tím trên lớp `series`: trung bình các hàng điểm ảnh của nó. */
function pocLineY(page: Page) {
    const [r, g, b] = rgbOf('#D946EF');
    return page.evaluate(
        ({ r, g, b }) => {
            const canvas = document.querySelector<HTMLCanvasElement>(
                '[data-slot="0"] canvas[data-layer="series"]',
            )!;
            const { width, height } = canvas;
            const data = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
            let sum = 0;
            let rows = 0;
            for (let y = 0; y < height; y++) {
                let n = 0;
                for (let x = 0; x < width; x++) {
                    const i = (y * width + x) * 4;
                    const near =
                        data[i + 3]! > 120 &&
                        Math.abs(data[i]! - r) <= 24 &&
                        Math.abs(data[i + 1]! - g) <= 24 &&
                        Math.abs(data[i + 2]! - b) <= 24;
                    if (near) n++;
                }
                // Một đường ngang dài; vài điểm ảnh lẻ (khử răng cưa) không tính.
                if (n > 40) {
                    sum += y;
                    rows++;
                }
            }
            return rows === 0 ? null : (sum / rows + 0.5) / (height / canvas.clientHeight);
        },
        { r, g, b },
    );
}

/** Giá ở toạ độ y theo nhãn trục giá (thang tuyến tính): khớp bình phương nhỏ nhất. */
async function priceAt(page: Page, y: number): Promise<number> {
    const ticks = (await tickRows(page)).map((row) => {
        const at = row.lastIndexOf('@');
        return { price: labelValue(row.slice(0, at)), y: Number(row.slice(at + 1)) };
    });
    expect(ticks.length).toBeGreaterThan(2);
    const n = ticks.length;
    const my = ticks.reduce((s, t) => s + t.y, 0) / n;
    const mp = ticks.reduce((s, t) => s + t.price, 0) / n;
    const slope =
        ticks.reduce((s, t) => s + (t.y - my) * (t.price - mp), 0) /
        ticks.reduce((s, t) => s + (t.y - my) ** 2, 0);
    return mp + slope * (y - my);
}

test('VPVR counts only the bars up to the cursor', async ({ page, request }) => {
    const { bars, unit } = await allBars(request, 'FPT');
    await page.addInitScript(textProbe);
    await openAll(page, [{ id: 'vpvr:p1', defId: 'vpvr' }]);
    await replayFrom(page, 0.2);
    const cursor = (await position(page)) - 1;
    const shown = csvDates(await visibleCsv(page));
    const first = bars.findIndex((b) => b.date === shown[0]);
    expect(first).toBeGreaterThan(0);

    // Nến như engine nhận (`toEngineBars`): giá đơn vị hiển thị, cao/thấp bao thân nến.
    const k = unit === 'VND' ? 1000 : 1;
    const engine = bars.map((b) => ({
        time: 0,
        isClosed: true,
        open: b.open / k,
        high: Math.max(b.high, b.open, b.close) / k,
        low: Math.min(b.low, b.open, b.close) / k,
        close: b.close / k,
        ...(b.volume != null ? { volume: b.volume } : {}),
    }));
    // VPVR lấy nến từ mép trái khung (làm tròn xuống, có thể sớm hơn CSV một nến) tới con trỏ, với
    // 24 hàng, bước 0,01 và vùng giá trị 70% mặc định.
    const expected = [first - 1, first].map((from) => {
        const profile = computeVolumeProfile(engine, {
            from,
            to: cursor,
            rows: 24,
            tick: 0.01,
            valueArea: 0.7,
        })!;
        const row = profile.rows[profile.poc]!;
        return { price: (row.low + row.high) / 2, size: row.high - row.low };
    });

    await expect.poll(() => pocLineY(page)).not.toBeNull();
    const shownPoc = await priceAt(page, (await pocLineY(page))!);
    test.info().annotations.push({
        type: 'vpvr-poc',
        description: `chart ${shownPoc.toFixed(2)}, expected ${expected.map((e) => e.price).join(' or ')}`,
    });
    // Lệch dưới nửa hàng: đúng hàng POC của các nến tới con trỏ.
    expect(expected.some((e) => Math.abs(shownPoc - e.price) < e.size / 2)).toBe(true);
    // Nến cuối đang thấy là nến con trỏ: bên phải con trỏ để trống, không có nến tương lai.
    expect(shown.at(-1)).toBe(bars[cursor]!.date);
});
