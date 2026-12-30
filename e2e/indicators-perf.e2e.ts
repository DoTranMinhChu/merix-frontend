import os from 'node:os';
import { expect, type Page } from '@playwright/test';
import { forgetAccounts, newAccount, test } from './account';
import { seed, workspace } from './chart';
import {
    draftItem,
    hasNumber,
    offsetFormula,
    publishByApi,
    publishHidden,
    uniqueSlug,
} from './formulas';

// Chồng 8 chỉ báo cùng 2 mã so sánh (VNINDEX, HPG) trên `/chart/FPT` mốc "Tất cả" (spec §7.6, kế
// hoạch 1e task 14): trung vị thời gian xử lý mỗi khung hình khi kéo và phóng to phải dưới 16 ms.
// `requestAnimationFrame` chạy đều 60 Hz nên khoảng cách giữa hai khung không nói gì: đo thời gian
// các callback của một khung (engine vẽ trong đó), cộng thời gian các trình nghe `pointermove`,
// `mousemove`, `wheel` (con trỏ → chú giải, PF18) vào khung kế tiếp.
//
// Cùng phép đo cho 8 chỉ báo do người dùng viết, và khung biểu đồ đầu tiên khi có một chỉ báo của thư
// viện (kế hoạch 3a task 12). Chỉ báo ẩn thì tính ở máy chủ: từ khung đầu tiên tới khi có số, chưa đệm
// và đã đệm, rồi 8 ô mỗi ô một cái (kế hoạch 4a task 11).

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

/** Tám công thức khác nhau, mỗi cái vài đường: chạy trong worker, vẽ như chỉ báo có sẵn. */
const DRAFTS = Array.from({ length: 8 }, (_, i) => ({
    id: `${i + 1}`.repeat(8) + '-0000-4000-8000-000000000000',
    name: `Nháp ${i + 1}`,
    source:
        `indicator("D${i}", overlay = ${i < 5})\n` +
        `fast = ema(close, ${5 + i})\nslow = sma(close, ${20 + 10 * i})\n` +
        (i < 5 ? 'plot(fast)\nplot(slow)\n' : 'plot(fast - slow)\nplot(stdev(close, 20))\n'),
}));

test.afterAll(forgetAccounts);

test('eight indicators and two comparisons keep the median frame under 16 ms', async ({ page }) => {
    await measure(page, 'eight-indicators', { indicators: EIGHT, compare: COMPARE });
});

test('eight formulas of the user keep the median frame under 16 ms', async ({ page }) => {
    await seed(page, Object.assign({}, ...DRAFTS.map((d) => draftItem(d.id, d.name, d.source))));
    const indicators = DRAFTS.map(({ id }) => ({ id: `custom:${id}:a`, defId: `custom:${id}` }));
    await measure(page, 'eight-user-formulas', { indicators, compare: [] }, async () => {
        for (const { name } of DRAFTS) await hasNumber(page, name);
    });
});

test('one indicator of the library keeps the first chart frame under 1.5 s', async ({ device }) => {
    test.setTimeout(90_000);
    const slug = uniqueSlug();
    const name = `Khung ${slug}`;
    const { versionId } = await publishByApi(await newAccount(), offsetFormula(0, slug), {
        slug,
        name,
    });
    const defId = `lib:${versionId}`;
    // Lượt đầu làm nóng server và Edge, không tính.
    for (const [label, indicators] of [
        ['warm-up', []],
        ['without', []],
        ['with one library indicator', [{ id: `${defId}:a`, defId }]],
    ] as const) {
        const page = await device();
        await seed(page, { 'merix.workspace': workspace({ indicators }) });
        await page.goto('/chart/FPT');
        const first = () =>
            page.evaluate(
                () => performance.getEntriesByName('merix:first-chart-frame')[0]?.startTime ?? null,
            );
        await expect.poll(first, { timeout: 15_000 }).not.toBeNull();
        const startTime = (await first())!;
        if (indicators.length > 0) await hasNumber(page, name);
        const summary = `${label}: ${startTime.toFixed(0)} ms`;
        test.info().annotations.push({ type: 'first-chart-frame', description: summary });
        console.log(`first-chart-frame ${summary}`);
        if (label !== 'warm-up') expect(startTime, label).toBeLessThan(1500);
    }
});

/** Chạy trước script của trang: ghi lúc chú giải của từng ô có số đầu tiên. */
function numberProbe() {
    const at: Record<string, number> = {};
    (window as unknown as { __numbers: typeof at }).__numbers = at;
    const look = () => {
        for (const cell of document.querySelectorAll<HTMLElement>('[data-slot]')) {
            const slot = cell.dataset['slot']!;
            const text = cell.querySelector('.legend-row .legend-value')?.textContent ?? '';
            if (!(slot in at) && /\d/.test(text)) at[slot] = performance.now();
        }
        requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
}

/** Mở `/chart/<mã>` với các ô ấy; trả lúc có khung biểu đồ đầu tiên và lúc mỗi ô có số. */
async function openHidden(page: Page, layout: string, slots: { symbol: string; defId: string }[]) {
    const refused: number[] = [];
    page.on('response', (res) => {
        if (/\/api\/library\/run\/\d+$/.test(res.url()) && !res.ok()) refused.push(res.status());
    });
    await page.addInitScript(numberProbe);
    await seed(page, {
        'merix.workspace': workspace(
            {},
            {
                layout,
                slots: slots.map(({ symbol, defId }) => ({
                    symbol,
                    range: '6M',
                    indicators: [{ id: `${defId}:a`, defId }],
                })),
            },
        ),
    });
    await page.goto(`/chart/${slots[0]!.symbol}`);
    const numbers = () =>
        page.evaluate(() =>
            Object.values((window as unknown as { __numbers: Record<string, number> }).__numbers),
        );
    await expect.poll(async () => (await numbers()).length, { timeout: 30_000 }).toBe(slots.length);
    const firstFrame = await page.evaluate(
        () => performance.getEntriesByName('merix:first-chart-frame')[0]!.startTime,
    );
    return { firstFrame, shown: Math.max(...(await numbers())), refused };
}

const report = (type: string, description: string) => {
    test.info().annotations.push({ type, description });
    console.log(`${type} ${description}`);
};
const middle = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!;

test('a hidden indicator shows soon after the first frame, sooner once its result is kept', async ({
    device,
}) => {
    test.setTimeout(120_000);
    const slug = uniqueSlug();
    const { versionId } = await publishHidden(await newAccount(), offsetFormula(0, slug), {
        slug,
        name: slug,
    });
    const measure = async (symbol: string) => {
        const page = await device();
        const found = await openHidden(page, 'single', [{ symbol, defId: `lib:${versionId}` }]);
        await page.context().close();
        expect(found.refused).toEqual([]);
        return { frame: found.firstFrame, wait: Math.max(0, found.shown - found.firstFrame) };
    };
    // Làm nóng server và Edge, không tính.
    await measure('VNM');
    // Máy chủ giữ kết quả theo mã: lần đầu của mỗi mã phải tính, lần sau thì không.
    const [fresh, kept] = [[], []] as { frame: number; wait: number }[][];
    for (const symbol of ['FPT', 'HPG', 'VCB']) {
        fresh!.push(await measure(symbol));
        kept!.push(await measure(symbol));
    }
    const ms = (list: number[]) =>
        `${middle(list).toFixed(0)} ms (${list.map((n) => n.toFixed(0)).join(', ')})`;
    const frames = [...fresh!, ...kept!].map(({ frame }) => frame);
    const waits = [fresh!, kept!].map((list) => list.map(({ wait }) => wait));
    report('hidden-first-frame', ms(frames));
    report('hidden-after-frame', `chưa đệm ${ms(waits[0]!)} · đã đệm ${ms(waits[1]!)}`);
    expect(middle(frames)).toBeLessThan(1500);
    expect(middle(waits[0]!)).toBeLessThan(1000);
    expect(middle(waits[1]!)).toBeLessThan(300);
});

test('eight cells with a hidden indicator each are complete within 4 s', async ({ device }) => {
    test.setTimeout(120_000);
    const author = await newAccount();
    const slots: { symbol: string; defId: string }[] = [];
    for (const symbol of ['FPT', 'HPG', 'VCB', 'VNM', 'MWG', 'SSI', 'VIC', 'VNINDEX']) {
        const slug = uniqueSlug();
        const { versionId } = await publishHidden(author, offsetFormula(slots.length, slug), {
            slug,
            name: slug,
        });
        slots.push({ symbol, defId: `lib:${versionId}` });
    }
    const page = await device();
    const { shown, refused } = await openHidden(page, 'eight', slots);
    report('eight-hidden-cells', `${shown.toFixed(0)} ms`);
    // Không lần nào chạm hạn mức hay bị từ chối.
    expect(refused).toEqual([]);
    await expect(page.locator('.legend-error')).toHaveCount(0);
    expect(shown).toBeLessThan(4000);
});

/** Đo trung vị thời gian mỗi khung khi kéo và phóng to cả lịch sử của FPT. */
async function measure(
    page: Page,
    label: string,
    slot: { indicators: { id: string }[]; compare: { symbol: string }[] },
    settled = async () => {},
): Promise<void> {
    test.setTimeout(180_000);
    await page.addInitScript(probe);
    await seed(page, { 'merix.workspace': workspace({ range: 'ALL', ...slot }) });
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
    await expect(cell.locator('.legend-row:not(.compare-row)')).toHaveCount(slot.indicators.length);
    await settled();
    // Đường so sánh đã có số (đã nạp lịch sử tới nến đầu của FPT).
    for (const { symbol } of slot.compare)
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
    console.log(`${label} ${summary} — ${machine}`);
    // Để người làm xem bằng mắt: chú giải khung con ở đỉnh khung, không đè trục giá. Không commit.
    await cell.screenshot({ path: test.info().outputPath(`${label}.png`) });
    expect(kept.length).toBeGreaterThan(20);
    expect(median).toBeLessThan(16);
}
