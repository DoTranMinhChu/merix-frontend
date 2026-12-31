import { expect, type APIRequestContext, type Download, type Page } from '@playwright/test';

// Helper chung cho các spec tính năng xem của 1e (project `desktop` và `phone`). Chỉ đọc DOM,
// `localStorage`, tệp tải về và chữ engine vẽ lên canvas (bọc `fillText`, không có hook debug).

export const ready = (page: Page) => page.locator('[data-slot][data-ready="true"]');
export const cell = (page: Page, slot = 0) => page.locator(`[data-slot="${slot}"]`);

let seeds = 0;
/**
 * Ghi các khoá một lần trước lượt tải đầu; reload (cùng thẻ) giữ những gì trang đã ghi. Gọi nhiều
 * lần thì lần sau ghi đè lần trước (`beforeEach` đặt mặc định, ca riêng đặt lại).
 */
export const seed = (page: Page, items: Record<string, string>) =>
    page.addInitScript(
        ({ entries, flag }) => {
            if (sessionStorage.getItem(flag)) return;
            sessionStorage.setItem(flag, '1');
            for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
        },
        { entries: items, flag: `seeded:${++seeds}` },
    );

/** Kho bản 3 một ô; `slot` ghi đè trường của ô. */
export const workspace = (slot: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    JSON.stringify({
        version: 3,
        layout: 'single',
        slots: [{ symbol: 'FPT', range: '6M', indicators: [], ...slot }],
        ...extra,
    });

export async function open(page: Page, path = '/asset/FPT', cells = 1) {
    await page.goto(path);
    await expect(ready(page)).toHaveCount(cells);
}

export async function pickLayout(page: Page, name: string) {
    await page.getByRole('button', { name: 'Lưới biểu đồ' }).click();
    await page.getByRole('menuitemradio', { name }).click();
}

/** Người mới mở ở ngăn dự báo: đưa thanh bên về danh mục theo dõi. */
export async function showWatchlist(page: Page) {
    const button = page.locator('.widget-bar .widget-button').first();
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
}

/** Nút khung nến trên thanh biểu đồ; chữ trên nút là khung đang xem. */
export const intervalButton = (page: Page) =>
    page.locator('.top-bar').getByRole('button', { name: /^(Khung nến|Timeframe): / });

export async function pickInterval(page: Page, name: string) {
    await intervalButton(page).click();
    await page.getByRole('menuitemradio', { name, exact: true }).click();
}

/** Đổi mã của ô đang chọn bằng ô tìm mã. */
export async function searchSymbol(page: Page, symbol: string) {
    await page.locator('.top-bar .symbol-select').click();
    // Thanh trên của trang cũng có ô tìm: lấy ô trong khung tìm mã của terminal.
    const input = page.locator('.symbol-popover').getByRole('combobox');
    await input.fill(symbol);
    await input.press('Enter');
}

/** Kho đã lưu (`merix.workspace`). */
export const stored = (page: Page) =>
    page.evaluate(() => JSON.parse(localStorage.getItem('merix.workspace') ?? 'null')) as Promise<{
        version: number;
        layout: string;
        slots: Record<string, unknown>[];
        chartSettings: Record<string, unknown>;
        panel: { open: boolean; height: number };
    }>;

/** Ngày của nến chú giải đang đọc (`dd/MM/yyyy`): ô `chart-meta` cuối của dòng đầu. */
export const legendDate = (page: Page, slot = 0) =>
    cell(page, slot).locator('.chart-header .chart-meta').last();

/** Ô giá trị của chú giải theo nhãn (`M`, `C`, `T`, `Đ`). */
export const legendField = (page: Page, label: string, slot = 0) =>
    cell(page, slot)
        .locator('.chart-header .field')
        .filter({ has: page.locator('.field-label', { hasText: new RegExp(`^${label}$`) }) })
        .locator('.field-value');

/** Phần trăm đổi của dòng đầu chú giải (ô giá trị không nhãn, có dấu `%`). */
export const legendChange = (page: Page, slot = 0) =>
    cell(page, slot).locator('.chart-header .chart-fields > .field-value');

/** Khung giá chính của ô theo toạ độ trang: khung biểu đồ trừ trục giá (đo ở lề chú giải). */
export async function plot(page: Page, slot = 0) {
    const host = (await cell(page, slot).locator('.chart-host').boundingBox())!;
    const axis = await cell(page, slot)
        .locator('.chart-legend')
        .first()
        .evaluate((el) => parseFloat(getComputedStyle(el).marginRight) || 0);
    return { ...host, width: host.width - axis };
}

/** Rê chuột tới điểm theo tỷ lệ của khung giá chính. */
export async function hover(page: Page, fx: number, fy = 0.4, slot = 0) {
    const box = await plot(page, slot);
    // `contextmenu` chỉ mang điểm ảnh nguyên; ở mốc "Tất cả" một điểm ảnh chứa vài nến.
    await page.mouse.move(Math.round(box.x + box.width * fx), box.y + box.height * fy);
}

/** Kéo khung giá chính sang phải `dx` px (lùi về quá khứ). */
export async function drag(page: Page, dx: number, slot = 0) {
    const box = await plot(page, slot);
    const y = box.y + box.height * 0.5;
    const x = box.x + box.width * 0.3;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y, { steps: 12 });
    await page.mouse.up();
}

/** Giữ chunk `name` tới khi gọi hàm trả về: phím gõ trong lúc ấy chắc chắn tới trước ô nhập. */
export async function holdChunk(page: Page, name: string) {
    let release!: () => void;
    const shut = new Promise<void>((resolve) => (release = resolve));
    await page.route(new RegExp(`/_astro/${name}\\.[\\w-]+\\.js$`), async (route) => {
        await shut;
        await route.continue();
    });
    return release;
}

/** Tiêu điểm lên biểu đồ của ô (phím tắt của trang đọc phím từ đó). */
export const focusChart = (page: Page, slot = 0) => cell(page, slot).locator('.chart-host').focus();

/** Hai khung hình: đủ cho một lần vẽ đã xin và một lần đọc. */
export const frames = (page: Page) =>
    page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );

/** Đọc CSV tải về: dòng, bỏ dòng trống cuối. */
export async function readCsv(download: Download): Promise<string[]> {
    const chunks = await (await download.createReadStream()).toArray();
    return Buffer.concat(chunks)
        .toString('utf8')
        .split('\n')
        .filter((line) => line !== '');
}

/** Xuất CSV các nến đang thấy của ô đang chọn (Alt+X); trả các dòng, kể cả dòng tiêu đề. */
export async function visibleCsv(page: Page, slot = 0): Promise<string[]> {
    await focusChart(page, slot);
    const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.keyboard.press('Alt+X'),
    ]);
    return readCsv(download);
}

/** Giá trị một dòng của cửa sổ dữ liệu (bảng dưới hay tấm điện thoại) theo nhãn. */
export const dataRow = (page: Page, label: string) =>
    page
        .locator('.data-window .data-row')
        .filter({ has: page.locator('.data-label', { hasText: new RegExp(`^${label}$`) }) })
        .locator('.data-value');

/** Nến ngày của API `/api/market` (giá theo `unit`: VND hay điểm). */
export interface ApiBar {
    date: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number | null;
}

/** Mọi nến ngày của mã (cũ trước), lần theo `nextBefore`, và đơn vị giá. */
export async function allBars(
    request: APIRequestContext,
    symbol: string,
): Promise<{ bars: ApiBar[]; unit: string }> {
    const pages: ApiBar[][] = [];
    let before: string | null = null;
    let unit = '';
    for (let n = 0; n < 50; n++) {
        const query: string = before === null ? '' : `&before=${before}`;
        const body = (await (
            await request.get(`/api/market?kind=bars&symbol=${symbol}&limit=2000${query}`)
        ).json()) as { bars: ApiBar[]; nextBefore: string | null; unit: string };
        pages.unshift(body.bars);
        unit = body.unit;
        if (body.nextBefore === null) break;
        before = body.nextBefore;
    }
    return { bars: pages.flat(), unit };
}

/** Mọi ngày phiên của mã (`yyyy-MM-dd`, cũ trước). */
export const allDays = async (request: APIRequestContext, symbol: string) =>
    (await allBars(request, symbol)).bars.map((b) => b.date);

/** `dd/MM/yyyy` (chú giải, cửa sổ dữ liệu) và `yyyy-MM-dd` (API, CSV): đảo thứ tự là đổi qua lại. */
export const flipDate = (date: string) =>
    date
        .split(/[/-]/)
        .reverse()
        .join(date.includes('/') ? '-' : '/');

/** Ngày (`yyyy-MM-dd`) của các nến trong CSV. */
export const csvDates = (lines: string[]) => lines.slice(1).map((line) => line.split(',')[0]!);

/**
 * Chạy trước script của trang: ghi chữ engine vẽ lên từng canvas (lớp `grid` có nhãn trục, lớp
 * `series` có ô giá cuối). Xoá cả canvas thì danh sách của canvas ấy về rỗng, nên danh sách luôn là
 * chữ đang thấy. Toạ độ theo px CSS của canvas.
 */
export function textProbe() {
    type Entry = { text: string; x: number; y: number; align: string };
    const texts = new Map<HTMLCanvasElement, Entry[]>();
    (window as unknown as { __texts: typeof texts }).__texts = texts;
    const proto = CanvasRenderingContext2D.prototype;
    const fill = proto.fillText;
    const clear = proto.clearRect;
    proto.clearRect = function (x, y, w, h) {
        const c = this.canvas;
        if (x <= 0 && y <= 0 && w >= c.clientWidth - 1 && h >= c.clientHeight - 1) texts.set(c, []);
        return clear.call(this, x, y, w, h);
    };
    proto.fillText = function (text, x, y, maxWidth) {
        const m = this.getTransform();
        const dpr = window.devicePixelRatio || 1;
        const list = texts.get(this.canvas) ?? [];
        texts.set(this.canvas, list);
        list.push({
            text,
            x: (m.a * x + m.c * y + m.e) / dpr,
            y: (m.b * x + m.d * y + m.f) / dpr,
            align: this.textAlign,
        });
        return maxWidth === undefined
            ? fill.call(this, text, x, y)
            : fill.call(this, text, x, y, maxWidth);
    };
}

/** Chữ căn trái ở nửa phải lớp `layer` của ô: nhãn trục giá (`grid`) hay ô giá (`series`). */
export function axisTexts(page: Page, layer: 'grid' | 'series', slot = 0) {
    return page.evaluate(
        ({ layer, slot }) => {
            const texts = (
                window as unknown as {
                    __texts: Map<
                        HTMLCanvasElement,
                        { text: string; x: number; y: number; align: string }[]
                    >;
                }
            ).__texts;
            for (const [canvas, list] of texts) {
                if (!canvas.isConnected || canvas.dataset['layer'] !== layer) continue;
                if (canvas.closest('[data-slot]')?.getAttribute('data-slot') !== String(slot))
                    continue;
                const half = canvas.clientWidth / 2;
                return list
                    .filter((e) => e.align === 'left' && e.x > half)
                    .map(({ text, y }) => ({ text, y }));
            }
            return [];
        },
        { layer, slot },
    );
}

/** Nhãn trục giá và toạ độ y (làm tròn), từ trên xuống. */
export async function tickRows(page: Page, slot = 0): Promise<string[]> {
    await frames(page);
    return (await axisTexts(page, 'grid', slot))
        .sort((a, b) => a.y - b.y)
        .map((e) => `${e.text}@${Math.round(e.y)}`);
}

/** Nhãn trục giá khung chính, từ trên xuống. */
export async function priceTicks(page: Page, slot = 0): Promise<string[]> {
    return (await tickRows(page, slot)).map((row) => row.slice(0, row.lastIndexOf('@')));
}

/** `rgb(r, g, b)` hay `#rrggbb` thành ba số. */
export function rgbOf(colour: string): [number, number, number] {
    const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour);
    if (hex) return [1, 2, 3].map((i) => parseInt(hex[i]!, 16)) as [number, number, number];
    const [r, g, b] = colour.match(/\d+/g)!.map(Number);
    return [r!, g!, b!];
}

/** Số điểm ảnh của lớp `layer` trong ô có màu gần `rgb` (mỗi kênh lệch tối đa 12). */
export function colourPixels(
    page: Page,
    rgb: [number, number, number],
    layer: 'grid' | 'series' = 'series',
    slot = 0,
) {
    return page.evaluate(
        ({ rgb, layer, slot }) => {
            const canvas = document.querySelector<HTMLCanvasElement>(
                `[data-slot="${slot}"] canvas[data-layer="${layer}"]`,
            );
            if (!canvas) return 0;
            const data = canvas
                .getContext('2d')!
                .getImageData(0, 0, canvas.width, canvas.height).data;
            let n = 0;
            for (let i = 0; i < data.length; i += 4)
                if (
                    data[i + 3]! > 200 &&
                    Math.abs(data[i]! - rgb[0]) <= 12 &&
                    Math.abs(data[i + 1]! - rgb[1]) <= 12 &&
                    Math.abs(data[i + 2]! - rgb[2]) <= 12
                )
                    n++;
            return n;
        },
        { rgb, layer, slot },
    );
}

/** Số của nhãn trục (`1,234.5`, có thể có `%`). */
export const labelValue = (label: string) => Number(label.replace(/[,%]/g, '').replace('−', '-'));
