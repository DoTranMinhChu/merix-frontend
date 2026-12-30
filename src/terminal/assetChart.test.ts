// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IChart, ILineSeries } from '@merix/chart';
import { aggregateBars, sessionTime } from '@merix/market';
import type { ChartBarDto, ChartBars, ChartEventDto } from '@core/api/types';
import { vi as viCatalog } from '@core/i18n/vi';
import { clearDailyHistory, FIRST_PAGE_SESSIONS, toEngineBars } from './data/merixBars';
import { useTranslations } from '@core/i18n';
import { statusText } from './assetChart';
import { mountChartCell } from './chartCell';

// happy-dom không có canvas thật: bọc `createChart` để cấp canvas giả, khung tay, kích thước cố
// định, và theo dõi `addPriceLine`, `setEvents`, `addLineSeries` (engine không có hàm đọc lại
// đường giá, sự kiện, điểm của đường).
const made = vi.hoisted(() => ({ charts: [] as IChart[] }));
vi.mock('@merix/chart', async (importOriginal) => {
    const real = await importOriginal<typeof import('@merix/chart')>();
    const { fakeEngineOptions } = await import('./fakeChart');
    return {
        ...real,
        createChart: (el: HTMLElement, opts: Parameters<typeof real.createChart>[1]) => {
            const chart = real.createChart(el, { ...opts, ...fakeEngineOptions() });
            vi.spyOn(chart, 'addPriceLine');
            vi.spyOn(chart, 'setEvents');
            // Mỗi đường chỉ báo ghi lại các lần đặt điểm (engine không có hàm đọc lại điểm).
            const addLine = chart.addLineSeries.bind(chart);
            vi.spyOn(chart, 'addLineSeries').mockImplementation((options) => {
                const line = addLine(options);
                vi.spyOn(line, 'setPoints');
                return line;
            });
            made.charts.push(chart);
            return chart;
        },
    };
});

/** `count` phiên liên tiếp (bỏ cuối tuần) từ thứ Hai 02/11/2026, giá theo đồng. */
function dtos(count = 30): ChartBarDto[] {
    const out: ChartBarDto[] = [];
    for (let day = new Date(Date.UTC(2026, 10, 2)); out.length < count;) {
        if (day.getUTCDay() % 6 !== 0) {
            const close = 47000 + out.length * 100;
            out.push({
                date: day.toISOString().slice(0, 10),
                open: close - 50,
                high: close + 200,
                low: close - 200,
                close,
                volume: 1_000_000 + out.length,
                value: null,
                openRaw: close - 50,
                highRaw: close + 200,
                lowRaw: close - 200,
                closeRaw: close,
                ohlcFilled: false,
            });
        }
        day = new Date(day.getTime() + 86_400_000);
    }
    return out;
}

function page(bars: ChartBarDto[], unit: 'VND' | 'POINT' = 'VND'): ChartBars {
    return {
        symbol: 'FPT',
        level: unit === 'VND' ? 'STOCK' : 'MARKET',
        exchange: 'HOSE',
        unit,
        priceBasis: null,
        bars,
        nextBefore: null,
    };
}

let barsPage: ChartBars;
let eventItems: ChartEventDto[];

beforeEach(() => {
    eventItems = [];
    made.charts.length = 0;
    clearDailyHistory();
    // Node 22+ có `localStorage` toàn cục riêng (rỗng khi thiếu --localstorage-file), che mất
    // bản của happy-dom: cấp một kho trong bộ nhớ cho từng test.
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
    });
    barsPage = page(dtos());
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
            const query = new URL(url, 'http://x').searchParams;
            if (query.get('kind') === 'events') return Response.json({ items: eventItems });
            // Như backend: chỉ trả phiên trước `before`, nên trang cũ hơn là rỗng.
            const before = query.get('before');
            return Response.json({
                ...barsPage,
                bars: barsPage.bars.filter((b) => before === null || b.date < before),
            });
        }),
    );
});
afterEach(() => vi.unstubAllGlobals());

/** Một ô và dòng trạng thái của nó. */
function mountCell(el: HTMLElement, opts: { symbol?: string; status?: HTMLElement } = {}) {
    const cell = mountChartCell(el, {
        state: {
            symbol: opts.symbol ?? 'FPT',
            timeframe: '1D',
            seriesType: 'candlestick',
            range: '6M',
            indicators: [],
        },
        locale: 'vi',
    });
    cell.onStatus((status) => {
        if (opts.status) opts.status.textContent = statusText(useTranslations('vi'), status);
    });
    return cell;
}

/**
 * `time` của nến mang từng dấu sự kiện, theo đúng cách `#eventMarkers` của engine chọn: bỏ sự kiện
 * ngoài khoảng nến đang có, còn lại lấy nến đầu tiên có `time >= event.time`.
 */
const markedBars = (chart: IChart) => {
    const bars = chart.bars();
    const events = vi.mocked(chart.setEvents).mock.calls.at(-1)?.[0] ?? [];
    return events
        .filter((e) => e.time >= bars[0]!.time && e.time <= bars[bars.length - 1]!.time)
        .map((e) => bars.find((b) => b.time >= e.time)!.time);
};

describe('một ô biểu đồ', () => {
    it('setState({ timeframe: 1W }) cho nến tuần gộp', async () => {
        const el = document.createElement('div');
        const mounted = mountCell(el);
        await mounted.setState({ timeframe: '1W' });
        const chart = made.charts[0]!;
        expect(chart.bars()).toEqual(aggregateBars(toEngineBars(barsPage), '1W'));
    });

    it('engine từ chối nến (trùng ngày): báo lỗi, không treo ở "đang tải"', async () => {
        const [first] = dtos();
        barsPage = page([first!, first!]);
        const status = document.createElement('p');
        await mountCell(document.createElement('div'), { status }).setState({});
        expect(status.textContent).toBe(viCatalog['error.UNKNOWN']);
    });

    it('không có phiên nào: dòng trạng thái nói chưa có dữ liệu giá', async () => {
        barsPage = page([]);
        const status = document.createElement('p');
        await mountCell(document.createElement('div'), { status }).setState({});
        expect(status.textContent).toBe(viCatalog['chart.noPriceData']);
    });

    it('first page is small', async () => {
        barsPage = { ...page(dtos(600)), nextBefore: '2026-11-02' };
        await mountCell(document.createElement('div')).setState({});
        const bars = vi
            .mocked(fetch)
            .mock.calls.map(([url]) => new URL(String(url), 'http://x').searchParams)
            .filter((q) => q.get('kind') === 'bars');
        expect(Number(bars[0]!.get('limit'))).toBeLessThanOrEqual(FIRST_PAGE_SESSIONS);
    });

    it('tải lần đầu từ mạng: đang tải rồi xoá dòng trạng thái; mã không có thì chưa có dữ liệu', async () => {
        const status = document.createElement('p');
        const mounted = mountCell(document.createElement('div'), {
            status,
        });
        expect(status.textContent).toBe(viCatalog['load.priceShort']);
        await mounted.setState({});
        expect(status.textContent).toBe('');
        expect(made.charts[0]!.bars()).toHaveLength(30);

        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => Response.json({ code: 'NOT_FOUND' }, { status: 404 })),
        );
        const missing = document.createElement('p');
        await mountCell(document.createElement('div'), {
            symbol: 'XXX',
            status: missing,
        }).setState({});
        expect(missing.textContent).toBe(viCatalog['chart.noPriceData']);

        vi.stubGlobal(
            'fetch',
            vi.fn(async () => Response.json({ code: 'TIMEOUT' }, { status: 504 })),
        );
        const failed = document.createElement('p');
        // Mã khác FPT: lịch sử ngày của FPT đã nằm trong bộ nhớ dùng chung từ lần gắn đầu.
        await mountCell(document.createElement('div'), {
            symbol: 'HPG',
            status: failed,
        }).setState({});
        expect(failed.textContent).toBe(viCatalog['error.TIMEOUT']);
        await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(2));
        warn.mockRestore();
    });

    it('sự kiện ở khung tuần/tháng nằm trên nến của kỳ chứa nó, kể cả kỳ đang chạy', async () => {
        // Thứ Tư giữa tuần 16/11, và thứ Năm 10/12 trong tuần, tháng cuối cùng của dữ liệu.
        eventItems = [
            { exDate: '2026-11-18', code: 'DIV', valuePerShare: 2000, ratio: null },
            { exDate: '2026-12-10', code: 'ISS', valuePerShare: null, ratio: 0.1 },
        ];
        const mounted = mountCell(document.createElement('div'));
        const chart = made.charts[0]!;
        await vi.waitFor(() =>
            expect(markedBars(chart)).toEqual([
                sessionTime('2026-11-18'),
                sessionTime('2026-12-10'),
            ]),
        );

        await mounted.setState({ timeframe: '1W' });
        expect(markedBars(chart)).toEqual([sessionTime('2026-11-16'), sessionTime('2026-12-07')]);

        await mounted.setState({ timeframe: '1M' });
        // Nến tháng 11 là nến cũ nhất, bắt đầu từ thứ Hai 02/11; tháng 12 từ thứ Ba 01/12.
        expect(markedBars(chart)).toEqual([sessionTime('2026-11-02'), sessionTime('2026-12-01')]);
    });

    it('trang lịch sử cũ hỏng: bấm vào biểu đồ thì tải lại và xoá dòng lỗi', async () => {
        // Trang mới nhất có 600 phiên, đủ cho trang đầu (FIRST_PAGE_SESSIONS phiên), nên lần
        // tải đầu không xin trang cũ; trang cũ chỉ được xin khi engine tải lùi, và trang ấy hỏng.
        barsPage = { ...page(dtos(600)), nextBefore: '2026-11-02' };
        let older = 0;
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) => {
                const query = new URL(url, 'http://x').searchParams;
                if (query.get('kind') === 'events') return Response.json({ items: [] });
                if (query.get('before') === null) return Response.json(barsPage);
                // Lần đầu xin trang cũ hơn thì hỏng, lần sau thì hết lịch sử.
                if (++older === 1) return Response.json({ code: 'TIMEOUT' }, { status: 504 });
                return Response.json({ ...barsPage, bars: [], nextBefore: null });
            }),
        );
        const el = document.createElement('div');
        const status = document.createElement('p');
        await mountCell(el, { status }).setState({});
        expect(made.charts[0]!.bars()).toHaveLength(499);
        // Kéo về mép trái thì engine mới tải lùi.
        made.charts[0]!.timeScale().setVisibleLogicalRange({ from: 0, to: 100 });
        await vi.waitFor(() => expect(status.textContent).toBe(viCatalog['error.TIMEOUT']));

        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        await vi.waitFor(() => expect(older).toBe(2));
        // Trang thử lại hết lịch sử: engine nhận nốt 100 phiên còn lại trong lịch sử ngày.
        await vi.waitFor(() => expect(made.charts[0]!.bars()).toHaveLength(600));
        expect(status.textContent).toBe('');
    });

    it('lỗi không phải object (null) vẫn ra dòng lỗi, không ném', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => ({
                json: async () => ({}),
                get ok(): boolean {
                    throw null;
                },
            })),
        );
        const status = document.createElement('p');
        await mountCell(document.createElement('div'), {
            status,
        }).setState({});
        expect(status.textContent).toBe(viCatalog['error.UNKNOWN']);
        await vi.waitFor(() => expect(warn).toHaveBeenCalled());
        warn.mockRestore();
    });

    it('tải sự kiện hỏng: biểu đồ vẫn chạy, có cảnh báo trên console', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) =>
                new URL(url, 'http://x').searchParams.get('kind') === 'events'
                    ? Response.json({ code: 'TIMEOUT' }, { status: 504 })
                    : Response.json(barsPage),
            ),
        );
        await mountCell(document.createElement('div')).setState({});
        await vi.waitFor(() => expect(warn).toHaveBeenCalled());
        expect(made.charts[0]!.bars()).toHaveLength(30);
        warn.mockRestore();
    });
});
