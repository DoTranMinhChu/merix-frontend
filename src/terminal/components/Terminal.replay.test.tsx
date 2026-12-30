// @vitest-environment happy-dom
/**
 * Phát lại cùng tự làm mới, mẫu biểu đồ, phím tắt và so sánh, qua `Terminal` với ô thật
 * (`chartCell.ts`) trên engine thật vẽ vào canvas giả.
 *
 * Tách khỏi `Terminal.test` vì file ấy giả `../chartCell` cho mọi ca, mà các luật ở đây nằm trong
 * chính ô (hoãn nạp lại, thoát phát lại trong `setState`): ô giả không chạy qua chúng.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import type { ChartBarDto } from '@core/api/types';
import type { CellStatus, ChartCell } from '../chartCell';
import { clearDailyHistory } from '../data/merixBars';
import { sessions } from '../fakeChart';
import { encodeView } from '../workspace/share';
import {
    DEFAULT_WORKSPACE,
    WORKSPACE_KEY,
    type ChartSlot,
    type LayoutId,
    type TerminalWorkspace,
} from '../workspace/storage';
import { saveChartTemplate } from '../workspace/templates';
import { fakeMarket } from './symbol/fixture';
import { Terminal } from './Terminal';

// happy-dom không có canvas thật: engine vẽ vào canvas giả, kích thước cố định, khung hình tay.
vi.mock('@merix/chart', async (importOriginal) => {
    const real = await importOriginal<typeof import('@merix/chart')>();
    const { fakeEngineOptions } = await import('../fakeChart');
    return {
        ...real,
        createChart: (el: HTMLElement, opts: Parameters<typeof real.createChart>[1]) =>
            real.createChart(el, { ...opts, ...fakeEngineOptions() }),
    };
});

/** Ô thật đã gắn, kèm khung của nó để tìm theo chỉ số ô. */
const mounted = vi.hoisted(() => [] as { el: HTMLElement; cell: ChartCell }[]);
vi.mock('../chartCell', async (importOriginal) => {
    const real = await importOriginal<typeof import('../chartCell')>();
    return {
        ...real,
        mountChartCell: (...args: Parameters<typeof real.mountChartCell>) => {
            const cell = real.mountChartCell(...args);
            mounted.push({ el: args[0], cell });
            return cell;
        },
    };
});

beforeAll(async () => {
    await Promise.all([
        import('./replay/ReplayController'),
        import('../data/chartTypes'),
        import('../data/compare'),
        import('./ChartTemplateMenu'),
    ]);
}, 30_000);

let data: Record<string, ChartBarDto[]>;
/** `refreshedAt` mà trạng thái dữ liệu trả. */
let stamp: string;
/** Lượt hỏi định kỳ của tự làm mới (5 phút): test gọi tay. */
let freshnessTicks: (() => void)[];
let stored: Map<string, string>;

/** Như backend: các phiên trước `before`, lấy `limit` phiên mới nhất, kèm con trỏ trang sau. */
function bars(query: URLSearchParams): Response {
    const symbol = query.get('symbol')!;
    const all = data[symbol];
    if (!all) return Response.json({ code: 'NOT_FOUND' }, { status: 404 });
    const before = query.get('before');
    const older = all.filter((b) => before === null || b.date < before);
    const page = older.slice(-Number(query.get('limit')));
    return Response.json({
        symbol,
        level: 'STOCK',
        exchange: 'HOSE',
        unit: 'VND',
        priceBasis: null,
        bars: page,
        nextBefore: page.length < older.length ? page[0]!.date : null,
    });
}

const barCalls = (symbol: string) =>
    vi.mocked(fetch).mock.calls.filter(([url]) => {
        const query = new URL(String(url), 'http://x').searchParams;
        return query.get('kind') === 'bars' && query.get('symbol') === symbol;
    }).length;

beforeEach(() => {
    mounted.length = 0;
    clearDailyHistory();
    data = {
        // Giá đóng cửa tăng 10 đồng mỗi phiên.
        FPT: sessions('2026-01-01', '2026-12-18', 100_000, 10),
        HPG: sessions('2026-01-01', '2026-12-18', 20_000, 10),
    };
    stamp = 'r1';
    freshnessTicks = [];
    stored = new Map();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => stored.get(k) ?? null,
        setItem: (k: string, v: string) => void stored.set(k, v),
    });
    vi.stubGlobal('matchMedia', (query: string) => ({
        matches: false,
        media: query,
        addEventListener() {},
        removeEventListener() {},
    }));
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
            const { pathname, searchParams } = new URL(String(url), 'http://x');
            if (pathname === '/api/market' && searchParams.get('kind') === 'bars')
                return bars(searchParams);
            if (pathname === '/api/market' && searchParams.get('kind') === 'status')
                return Response.json({ latestTradingDate: null, refreshedAt: stamp });
            return fakeMarket(url);
        }),
    );
    // Giữ lượt hỏi 5 phút của tự làm mới để gọi tay; hẹn giờ khác chạy như thường.
    const setInterval = globalThis.setInterval;
    vi.spyOn(globalThis, 'setInterval').mockImplementation(((
        fn: () => void,
        ms?: number,
        ...rest: unknown[]
    ) => {
        if (ms === 300_000) return void freshnessTicks.push(fn);
        return setInterval(fn, ms, ...rest);
    }) as typeof globalThis.setInterval);
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

/** Không gian làm việc với mã của các ô, `patch` cho ô đầu và `rest` cho phần còn lại. */
const workspace = (
    symbols: string[],
    layout: LayoutId,
    patch: Partial<ChartSlot> = {},
    rest: Partial<TerminalWorkspace> = {},
): TerminalWorkspace => ({
    ...DEFAULT_WORKSPACE,
    layout,
    ...rest,
    slots: DEFAULT_WORKSPACE.slots.map((slot, i) => ({
        ...slot,
        symbol: symbols[i] ?? slot.symbol,
        indicators: [],
        ...(i === 0 ? patch : {}),
    })),
});
const store = (...args: Parameters<typeof workspace>) =>
    stored.set(WORKSPACE_KEY, JSON.stringify(workspace(...args)));

/** Ô thật đang gắn ở chỉ số `slot`. */
const cellOf = (slot: number) =>
    mounted.find(({ el }) => el.isConnected && el.closest(`[data-slot="${slot}"]`))!.cell;
const ready = (slot: number) =>
    vi.waitFor(() =>
        expect(document.querySelector(`[data-slot="${slot}"]`)?.getAttribute('data-ready')).toBe(
            'true',
        ),
    );
const replayBar = () => screen.queryByRole('group', { name: 'Phát lại' });
/** Alt+Shift+R mở lớp chọn nến trên ô đang chọn, Enter phát lại từ nến giữa khung. */
async function startReplay() {
    fireEvent.keyDown(document.body, { key: 'R', code: 'KeyR', altKey: true, shiftKey: true });
    const picker = await screen.findByRole('slider', { name: 'Chọn nến để bắt đầu phát lại' });
    fireEvent.keyDown(picker, { key: 'Enter' });
    await vi.waitFor(() => expect(replayBar()).not.toBeNull());
    expect(cellOf(0).isReplaying()).toBe(true);
}
const alt = (key: string, code: string) =>
    fireEvent.keyDown(document.body, { key, code, altKey: true });
/** Lượt hỏi trạng thái dữ liệu thấy `refreshedAt` mới. */
function newData(next: string) {
    stamp = next;
    for (const tick of freshnessTicks) tick();
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
/** Ghi lại các trạng thái tải của ô từ giờ (bỏ lần gọi ngay khi đăng ký). */
function statuses(cell: ChartCell): CellStatus['kind'][] {
    const seen: CellStatus['kind'][] = [];
    cell.onStatus((s) => seen.push(s.kind));
    seen.length = 0;
    return seen;
}
/** Số tuần (từ thứ Hai) có phiên. */
const weeks = (list: ChartBarDto[]) =>
    new Set(
        list.map(({ date }) => {
            const day = new Date(`${date}T00:00:00Z`);
            return day.getTime() - ((day.getUTCDay() + 6) % 7) * 86_400_000;
        }),
    ).size;

describe('Terminal replay with real cells', () => {
    it('refresh skips a replaying cell and reloads it once at stop', async () => {
        store(['FPT', 'HPG'], 'two');
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await ready(0);
        await ready(1);
        await startReplay();
        const fpt = cellOf(0);
        const hpg = cellOf(1);
        const cursor = fpt.chart.barCount();
        expect(cursor).toBeLessThan(data.FPT!.length);
        const calls = { FPT: barCalls('FPT'), HPG: barCalls('HPG') };

        // Hai lần nạp dữ liệu mới trong lúc phát lại, mỗi lần thêm một phiên.
        data.FPT!.push(...sessions('2026-12-21', '2026-12-21', 200_000));
        data.HPG!.push(...sessions('2026-12-21', '2026-12-21', 30_000));
        newData('r2');
        await vi.waitFor(() => expect(barCalls('HPG')).toBe(calls.HPG + 1));
        await vi.waitFor(() => expect(hpg.chart.barCount()).toBe(data.HPG!.length));
        data.FPT!.push(...sessions('2026-12-22', '2026-12-22', 200_000));
        newData('r3');
        await vi.waitFor(() => expect(barCalls('HPG')).toBe(calls.HPG + 2));
        await settle();

        // Ô đang phát lại không nạp gì, vẫn đứng ở con trỏ.
        expect(barCalls('FPT')).toBe(calls.FPT);
        expect(fpt.isReplaying()).toBe(true);
        expect(fpt.chart.barCount()).toBe(cursor);
        expect(replayBar()).not.toBeNull();

        fireEvent.click(screen.getByRole('button', { name: 'Thoát phát lại' }));
        expect(replayBar()).toBeNull();
        expect(fpt.isReplaying()).toBe(false);
        await vi.waitFor(() => expect(fpt.chart.barCount()).toBe(data.FPT!.length));
        await settle();
        // Đúng một lần nạp cho cả hai lần làm mới, và có cả hai phiên mới.
        expect(barCalls('FPT')).toBe(calls.FPT + 1);
        expect(fpt.chart.bars().at(-1)!.close).toBe(data.FPT!.at(-1)!.close / 1000);
    });

    it('template on a replaying cell stops replay', async () => {
        saveChartTemplate(
            'Tuần HA',
            {
                ...DEFAULT_WORKSPACE.slots[0]!,
                timeframe: '1W',
                chartType: 'heikinAshi',
                indicators: [],
            },
            localStorage,
        );
        store(['FPT'], 'single');
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await ready(0);
        await startReplay();
        const fpt = cellOf(0);
        const kinds = statuses(fpt);
        const attach = vi.spyOn(fpt.chart, 'setDataSource');

        // Menu mẫu nạp chậm.
        fireEvent.click(await screen.findByRole('button', { name: 'Mẫu biểu đồ' }));
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Tuần HA' }));
        expect(fpt.isReplaying()).toBe(false);
        await vi.waitFor(() => expect(replayBar()).toBeNull());
        await vi.waitFor(() => expect(kinds.at(-1)).toBe('ready'));
        await settle();
        // Một lượt nạp nến tuần Heikin Ashi; nguồn tải lùi của nến ngày cũ không được gắn lại.
        expect(kinds.filter((k) => k === 'loading')).toHaveLength(1);
        expect(fpt.chart.barCount()).toBe(weeks(data.FPT!));
        expect(attach.mock.calls.every(([source]) => source === null)).toBe(true);
    });

    it('alt+2 on a replaying cell stops replay', async () => {
        store(['FPT'], 'single');
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await ready(0);
        await startReplay();
        const fpt = cellOf(0);
        const kinds = statuses(fpt);
        const attach = vi.spyOn(fpt.chart, 'setDataSource');

        alt('2', 'Digit2');
        expect(fpt.isReplaying()).toBe(false);
        await vi.waitFor(() => expect(replayBar()).toBeNull());
        await vi.waitFor(() => expect(kinds.at(-1)).toBe('ready'));
        await settle();
        expect(kinds.filter((k) => k === 'loading')).toHaveLength(1);
        expect(fpt.chart.barCount()).toBe(weeks(data.FPT!));
        // Chỉ nguồn của khung tuần được gắn, không có nguồn ngày của lúc phát lại.
        const frames = attach.mock.calls.flatMap(([source, base]) =>
            source === null ? [] : [base?.timeframe],
        );
        expect(frames).toEqual(['1W']);
    });

    it('a timeframe synced from another cell stops replay', async () => {
        store(['FPT', 'HPG'], 'two', {}, { sync: { ...DEFAULT_WORKSPACE.sync, timeframe: true } });
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await ready(0);
        await ready(1);
        await startReplay();
        const fpt = cellOf(0);
        const kinds = statuses(fpt);

        // Ô kia thành ô đang chọn: ô đang phát lại vẫn phát.
        fireEvent.focusIn(document.querySelector('[data-slot="1"]')!);
        expect(fpt.isReplaying()).toBe(true);
        expect(replayBar()).not.toBeNull();
        // Alt+2 đổi khung của ô kia; đồng bộ khung đưa ô đang phát lại sang tuần theo.
        alt('2', 'Digit2');
        expect(fpt.isReplaying()).toBe(false);
        await vi.waitFor(() => expect(replayBar()).toBeNull());
        await vi.waitFor(() => expect(kinds.at(-1)).toBe('ready'));
        await settle();
        expect(kinds.filter((k) => k === 'loading')).toHaveLength(1);
        expect(fpt.chart.barCount()).toBe(weeks(data.FPT!));
    });

    it('a pasted link that changes only the chart type stops replay', async () => {
        store(['FPT'], 'single');
        history.replaceState(null, '', '/asset/FPT');
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await ready(0);
        await startReplay();
        const fpt = cellOf(0);
        const kinds = statuses(fpt);

        const { link } = encodeView(
            workspace(['FPT'], 'single', { chartType: 'heikinAshi' }),
            null,
        );
        // Như trình duyệt khi chỉ đổi hash.
        history.replaceState(null, '', `/asset/FPT${link}`);
        fireEvent(window, new HashChangeEvent('hashchange'));
        await vi.waitFor(() => expect(fpt.isReplaying()).toBe(false));
        await vi.waitFor(() => expect(replayBar()).toBeNull());
        await vi.waitFor(() => expect(kinds.at(-1)).toBe('ready'));
        await settle();
        // Cùng ô, cùng mã và khung, chỉ đổi kiểu nến: một lượt nạp Heikin Ashi.
        expect(cellOf(0)).toBe(fpt);
        expect(JSON.parse(stored.get(WORKSPACE_KEY)!).slots[0]).toMatchObject({
            symbol: 'FPT',
            timeframe: '1D',
            chartType: 'heikinAshi',
        });
        expect(kinds.filter((k) => k === 'loading')).toHaveLength(1);
        expect(fpt.chart.barCount()).toBe(data.FPT!.length);
        history.replaceState(null, '', '/');
    });

    it('a pasted link that changes only a parameter the chart type does not read keeps replaying', async () => {
        store(['FPT'], 'single');
        history.replaceState(null, '', '/asset/FPT');
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await ready(0);
        await startReplay();
        const fpt = cellOf(0);
        const kinds = statuses(fpt);

        // Hộp Renko khác trên biểu đồ nến thường: không có gì để vẽ lại.
        const { link } = encodeView(
            workspace(['FPT'], 'single', {
                chartTypeParams: {
                    ...DEFAULT_WORKSPACE.slots[0]!.chartTypeParams,
                    renkoBox: { kind: 'fixed', value: 3 },
                },
            }),
            null,
        );
        history.replaceState(null, '', `/asset/FPT${link}`);
        fireEvent(window, new HashChangeEvent('hashchange'));
        await settle();
        expect(fpt.isReplaying()).toBe(true);
        expect(replayBar()).not.toBeNull();
        expect(kinds).toEqual([]);
        history.replaceState(null, '', '/');
    });

    it('alt+l on a replaying cell keeps replaying', async () => {
        store(['FPT'], 'single');
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await ready(0);
        await startReplay();
        const fpt = cellOf(0);
        const cursor = fpt.chart.barCount();
        const kinds = statuses(fpt);

        alt('l', 'KeyL');
        await vi.waitFor(() => expect(fpt.chart.priceScaleMode()).toBe('logarithmic'));
        alt('p', 'KeyP');
        await vi.waitFor(() => expect(fpt.chart.priceScaleMode()).toBe('percentage'));
        await settle();
        expect(fpt.isReplaying()).toBe(true);
        expect(fpt.chart.barCount()).toBe(cursor);
        expect(replayBar()).not.toBeNull();
        expect(kinds).toEqual([]);
    });

    it('removing the last comparison mid-replay brings back the scale chosen before it', async () => {
        store(['FPT'], 'single', {
            compare: [{ symbol: 'HPG' }],
            scale: { ...DEFAULT_WORKSPACE.slots[0]!.scale, mode: 'percentage' },
            scaleBeforeCompare: 'logarithmic',
        });
        render(() => <Terminal symbol="FPT" locale="vi" />);
        await ready(0);
        await startReplay();
        const fpt = cellOf(0);
        expect(fpt.chart.priceScaleMode()).toBe('percentage');

        fireEvent.click(await screen.findByRole('button', { name: 'Bỏ so sánh HPG' }));
        await vi.waitFor(() => expect(fpt.chart.priceScaleMode()).toBe('logarithmic'));
        expect(fpt.isReplaying()).toBe(true);
        expect(replayBar()).not.toBeNull();
    });
});
