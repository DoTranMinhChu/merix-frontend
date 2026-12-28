import os from 'node:os';
import { expect, test } from '@playwright/test';

// Chồng 8 chỉ báo cùng 2 mã so sánh (VNINDEX, HPG) trên `/chart/FPT` mốc "Tất cả" (spec §7.6, kế
// hoạch 1e task 14): trung vị thời gian xử lý mỗi khung hình khi kéo và phóng to phải dưới 16 ms.
// `requestAnimationFrame` chạy đều 60 Hz nên khoảng cách giữa hai khung không nói gì: đo thời gian
// các callback của một khung (engine vẽ trong đó), cộng thời gian các trình nghe `pointermove`,
// `mousemove`, `wheel` (con trỏ → chú giải, PF18) vào khung kế tiếp.

const EIGHT = [
    { id: 'sma:p1', defId: 'sma' },
    { id: 'ema:p2', defId: 'ema', params: { length: 50 } },
    { id: 'bbands:p3', defId: 'bbands' },
    { id: 'ichimoku:p4', defId: 'ichimoku' },
    { id: 'vpvr:p5', defId: 'vpvr' },
    { id: 'rsi:p6', defId: 'rsi' },
    { id: 'macd:p7', defId: 'macd' },
    { id: 'stochastic:p8', defId: 'stochastic' },
];

/** Chạy trước script của trang: bọc rAF và các trình nghe con trỏ, ghi thời gian theo khung. */
function probe() {
    const w = window as unknown as {
        __frames: Map<number, number>;
        __measuring: boolean;
    };
    w.__frames = new Map();
    w.__measuring = false;
    const raf = window.requestAnimationFrame.bind(window);
    const charge = (ts: number, ms: number) => {
        if (w.__measuring) w.__frames.set(ts, (w.__frames.get(ts) ?? 0) + ms);
    };
    window.requestAnimationFrame = (cb) =>
        raf((ts) => {
            const t0 = performance.now();
            try {
                cb(ts);
            } finally {
                charge(ts, performance.now() - t0);
            }
        });
    // Việc của trình nghe con trỏ tính vào khung kế tiếp; khung ấy có thể chỉ có phần này.
    let pending = 0;
    let scheduled = false;
    const chargeInput = (ms: number) => {
        pending += ms;
        if (scheduled) return;
        scheduled = true;
        raf((ts) => {
            charge(ts, pending);
            pending = 0;
            scheduled = false;
        });
    };
    const TIMED = new Set(['pointermove', 'mousemove', 'wheel']);
    const wrapped = new WeakMap<object, EventListener>();
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    const wrap = (listener: EventListenerOrEventListenerObject) => {
        let w = wrapped.get(listener);
        if (!w) {
            w = function (this: unknown, e: Event) {
                const t0 = performance.now();
                try {
                    return typeof listener === 'function'
                        ? listener.call(this, e)
                        : listener.handleEvent(e);
                } finally {
                    chargeInput(performance.now() - t0);
                }
            };
            wrapped.set(listener, w);
        }
        return w;
    };
    EventTarget.prototype.addEventListener = function (type, listener, options) {
        const l = listener && TIMED.has(type) ? wrap(listener) : listener;
        return add.call(this, type, l, options);
    };
    EventTarget.prototype.removeEventListener = function (type, listener, options) {
        const l = (listener && TIMED.has(type) && wrapped.get(listener)) || listener;
        return remove.call(this, type, l, options);
    };
}

const COMPARE = [{ symbol: 'VNINDEX' }, { symbol: 'HPG' }];

test('eight indicators and two comparisons keep the median frame under 16 ms', async ({ page }) => {
    test.setTimeout(180_000);
    await page.addInitScript(probe);
    await page.addInitScript(
        (workspace) => {
            localStorage.setItem('merix.workspace', workspace);
        },
        JSON.stringify({
            version: 3,
            layout: 'single',
            slots: [{ symbol: 'FPT', range: 'ALL', indicators: EIGHT, compare: COMPARE }],
        }),
    );
    let bars = 0;
    let lastPage = false;
    page.on('response', async (res) => {
        // Chỉ đếm nến của FPT; trang của mã so sánh chờ bằng `networkidle` ở dưới.
        if (!res.url().includes('kind=bars') || !res.url().includes('symbol=FPT') || !res.ok())
            return;
        // Thân không đọc được (trang đóng giữa chừng): bỏ qua; thiếu nến thì khẳng định ≥ 4.500 hỏng.
        const body = (await res.json().catch(() => null)) as {
            bars: unknown[];
            nextBefore: string | null;
        } | null;
        if (body === null) return;
        bars += body.bars.length;
        if (body.nextBefore === null) lastPage = true;
    });
    await page.goto('/chart/FPT');
    const cell = page.locator('[data-slot="0"]');
    await expect(cell).toHaveAttribute('data-ready', 'true');
    await expect.poll(() => lastPage, { timeout: 60_000 }).toBe(true);
    expect(bars).toBeGreaterThanOrEqual(4500);
    await expect(cell.locator('.legend-row:not(.compare-row)')).toHaveCount(8);
    // Hai đường so sánh đã có số (đã nạp lịch sử tới nến đầu của FPT).
    for (const { symbol } of COMPARE)
        await expect(
            cell.locator(`.compare-row[data-symbol="${symbol}"] .legend-value`).first(),
        ).not.toHaveText('—');
    // Lớp chỉ báo tính lại khi trang nến cũ về, mã so sánh nạp thêm trang: chờ trang yên.
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1500);

    const host = (await cell.locator('.chart-host').boundingBox())!;
    const x = host.x + host.width / 2;
    const y = host.y + host.height * 0.3;
    await page.mouse.move(x, y);
    await page.evaluate(() => {
        (window as unknown as { __measuring: boolean }).__measuring = true;
    });
    for (let i = 0; i < 20; i++) {
        const dx = i % 2 === 0 ? 300 : -300;
        await page.mouse.move(x - dx / 2, y);
        await page.mouse.down();
        await page.mouse.move(x + dx / 2, y, { steps: 15 });
        await page.mouse.up();
    }
    await page.mouse.move(x, y);
    for (let i = 0; i < 20; i++) {
        await page.mouse.wheel(0, i % 2 === 0 ? -240 : 240);
        await page.waitForTimeout(50);
    }
    await page.waitForTimeout(200);
    const frames = await page.evaluate(() => {
        const w = window as unknown as { __frames: Map<number, number>; __measuring: boolean };
        w.__measuring = false;
        return [...w.__frames.entries()].sort((a, b) => a[0] - b[0]).map(([, ms]) => ms);
    });
    const kept = frames.slice(10).sort((a, b) => a - b);
    const median = kept[Math.floor(kept.length / 2)]!;
    const p95 = kept[Math.min(kept.length - 1, Math.floor(kept.length * 0.95))]!;
    const edge = page.context().browser()!.version();
    const machine = `${os.cpus()[0]!.model} · ${os.cpus().length} luồng · ${(os.totalmem() / 2 ** 30).toFixed(1)} GB · Edge ${edge}`;
    const summary = `trung vị ${median.toFixed(2)} ms · p95 ${p95.toFixed(2)} ms · ${kept.length} khung · ${bars} nến`;
    test.info().annotations.push(
        { type: 'frame-time', description: summary },
        { type: 'machine', description: machine },
    );
    console.log(`eight-indicators ${summary} — ${machine}`);
    // Để người làm xem bằng mắt: chú giải khung con ở đỉnh khung, không đè trục giá. Không commit.
    await cell.screenshot({ path: test.info().outputPath('eight-indicators.png') });
    expect(kept.length).toBeGreaterThan(20);
    expect(median).toBeLessThan(16);
});
