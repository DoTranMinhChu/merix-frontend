// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IChart, ILineSeries } from '@merix/chart';
import { aggregateBars, sessionTime } from '@merix/market';
import type { ChartBarDto, ChartBars, ChartEventDto } from '@core/api/types';
import { vi as viCatalog } from '@core/i18n/vi';
import { clearDailyHistory, FIRST_PAGE_SESSIONS, toEngineBars } from './data/merixBars';
import { mountAssetChart, readAssetChartState } from './assetChart';

// happy-dom không có canvas thật: bọc `createChart` để cấp canvas giả, khung tay, kích thước cố
// định, và theo dõi `addPriceLine`, `setEvents`, `addLineSeries` (engine không có hàm đọc lại
// đường giá, sự kiện, điểm của đường).
const made = vi.hoisted(() => ({ charts: [] as IChart[] }));
vi.mock('@merix/chart', async (importOriginal) => {
    const real = await importOriginal<typeof import('@merix/chart')>();
    const ctx = () =>
        new Proxy({} as Record<string, unknown>, {
            get(target, prop) {
                if (typeof prop === 'symbol' || prop === 'then') return undefined;
                if (prop in target) return target[prop];
                if (prop === 'measureText') return (text: string) => ({ width: text.length * 7 });
                return () => {};
            },
            set(target, prop, value) {
                if (typeof prop === 'string') target[prop] = value;
                return true;
            },
        }) as unknown as CanvasRenderingContext2D;
    return {
        ...real,
        createChart: (el: HTMLElement, opts: Parameters<typeof real.createChart>[1]) => {
            const chart = real.createChart(el, {
                ...opts,
                autoSize: false,
                width: 800,
                height: 500,
                requestFrame: () => 0,
                cancelFrame: () => {},
                contextFactory: ctx,
            });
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

const stockOpts = {
    symbol: 'FPT',
    level: 'STOCK' as const,
    locale: 'vi' as const,
    limits: { ceil: 51050, floor: 44450 },
    ref: 47750,
};

const priceLines = (chart: IChart) =>
    vi.mocked(chart.addPriceLine).mock.calls.map(([options]) => options);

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

describe('readAssetChartState', () => {
    const defaults = {
        timeframe: '1D',
        seriesType: 'candlestick',
        range: '6M',
        quick: ['volume', 'ma20'],
    };

    it('null, JSON hỏng: mặc định', () => {
        expect(readAssetChartState(null)).toEqual(defaults);
        expect(readAssetChartState('not json')).toEqual(defaults);
    });

    it('giá trị lạ trở về mặc định, giá trị đúng được giữ', () => {
        expect(readAssetChartState('{"timeframe":"5m"}').timeframe).toBe('1D');
        expect(
            readAssetChartState('{"timeframe":"1M","range":"ALL","quick":["rsi14","x","rsi14"]}'),
        ).toEqual({ ...defaults, timeframe: '1M', range: 'ALL', quick: ['rsi14'] });
    });
});

describe('mountAssetChart', () => {
    it('cổ phiếu: 30 nến, đường tham chiếu, trần, sàn theo nghìn đồng, có volume pane', async () => {
        const el = document.createElement('div');
        await mountAssetChart(el, stockOpts).setState({});
        const chart = made.charts[0]!;
        expect(chart.bars()).toHaveLength(30);
        expect(chart.bars()[0]!.close).toBe(47);
        expect(chart.panes().map((p) => p.id)).toContain('volume');
        expect(priceLines(chart)).toEqual([
            expect.objectContaining({ price: 47.75, color: '#f2b705' }),
            expect.objectContaining({ price: 51.05, color: '#c77dff' }),
            expect.objectContaining({ price: 44.45, color: '#22c7e5' }),
        ]);
    });

    it('quick ma50 draws an SMA 50', async () => {
        barsPage = page(dtos(60));
        localStorage.setItem('merix.assetChart', JSON.stringify({ quick: ['ma50'] }));
        const mounted = mountAssetChart(document.createElement('div'), stockOpts);
        await mounted.setState({});
        const chart = made.charts[0]!;
        const lines = vi.mocked(chart.addLineSeries);
        const at = lines.mock.calls.findIndex(([options]) => options?.style?.color === '#A78BFA');
        expect(lines.mock.calls[at]![0]).toMatchObject({ paneId: 'main' });
        const line = lines.mock.results[at]!.value as ILineSeries;
        const points = vi.mocked(line.setPoints).mock.calls.at(-1)![0];
        // Giá 47 + 0,1·i nghìn đồng: SMA 50 bắt đầu ở nến thứ 50, bằng 47 + 0,1·24,5.
        expect(points[48]!.value).toBeNull();
        expect(points[49]!.value).toBeCloseTo(49.45);
        expect(chart.panes().map((p) => p.id)).toEqual(['main']);

        // Bật Khối lượng từ thanh công cụ: thêm khung, SMA 50 không dựng lại.
        lines.mockClear();
        await mounted.setState({ quick: ['ma50', 'volume'] });
        expect(lines).not.toHaveBeenCalled();
        expect(chart.panes().map((p) => p.id)).toEqual(['main', 'volume']);
    });

    it('setState({ timeframe: 1W }) cho nến tuần gộp và lưu trạng thái', async () => {
        const el = document.createElement('div');
        const mounted = mountAssetChart(el, stockOpts);
        await mounted.setState({ timeframe: '1W' });
        const chart = made.charts[0]!;
        expect(chart.bars()).toEqual(aggregateBars(toEngineBars(barsPage), '1W'));
        expect(JSON.parse(localStorage.getItem('merix.assetChart')!)).toMatchObject({
            timeframe: '1W',
        });
    });

    it('bấm lại mốc đang chọn vẫn đặt lại khung (mốc là một thao tác)', async () => {
        const mounted = mountAssetChart(document.createElement('div'), stockOpts);
        await mounted.setState({});
        const apply = vi.spyOn(made.charts[0]!, 'applyRangePreset');
        await mounted.setState({ range: '6M' });
        expect(apply).toHaveBeenCalledWith('6M');
    });

    it('chỉ số: chỉ đường tham chiếu, giữ đơn vị điểm, không trần và sàn', async () => {
        barsPage = page(dtos(), 'POINT');
        const el = document.createElement('div');
        await mountAssetChart(el, {
            symbol: 'VNINDEX',
            level: 'MARKET',
            locale: 'en',
            limits: null,
            ref: 1648.63,
        }).setState({});
        const chart = made.charts[0]!;
        expect(chart.bars()[0]!.close).toBe(47000);
        expect(chart.panes().map((p) => p.id)).toContain('volume');
        expect(priceLines(chart)).toEqual([
            expect.objectContaining({ price: 1648.63, color: '#f2b705' }),
        ]);
    });

    it('engine từ chối nến (trùng ngày): báo lỗi, không treo ở "đang tải"', async () => {
        const [first] = dtos();
        barsPage = page([first!, first!]);
        const status = document.createElement('p');
        await mountAssetChart(document.createElement('div'), { ...stockOpts, status }).setState({});
        expect(status.textContent).toBe(viCatalog['error.UNKNOWN']);
    });

    it('không có phiên nào: dòng trạng thái nói chưa có dữ liệu giá', async () => {
        barsPage = page([]);
        const status = document.createElement('p');
        await mountAssetChart(document.createElement('div'), { ...stockOpts, status }).setState({});
        expect(status.textContent).toBe(viCatalog['chart.noPriceData']);
    });

    it('chú thích đọc màn hình theo khoảng nến đã tải', async () => {
        const caption = document.createElement('p');
        await mountAssetChart(document.createElement('div'), { ...stockOpts, caption }).setState(
            {},
        );
        expect(caption.textContent).toBe(
            viCatalog['chart.captionLoaded']('02/11/2026', '11/12/2026'),
        );
    });

    it('caption follows an empty and an error state', async () => {
        barsPage = page([]);
        const caption = document.createElement('p');
        caption.textContent = viCatalog['load.priceShort'];
        await mountAssetChart(document.createElement('div'), { ...stockOpts, caption }).setState(
            {},
        );
        expect(caption.textContent).toBe(viCatalog['chart.noPriceData']);

        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => Response.json({ code: 'TIMEOUT' }, { status: 504 })),
        );
        const failed = document.createElement('p');
        failed.textContent = viCatalog['load.priceShort'];
        await mountAssetChart(document.createElement('div'), {
            ...stockOpts,
            symbol: 'HPG',
            caption: failed,
        }).setState({});
        expect(failed.textContent).toBe(viCatalog['error.TIMEOUT']);
        await vi.waitFor(() => expect(warn).toHaveBeenCalled());
        warn.mockRestore();
    });

    it('first page is small', async () => {
        barsPage = { ...page(dtos(600)), nextBefore: '2026-11-02' };
        await mountAssetChart(document.createElement('div'), stockOpts).setState({});
        const bars = vi
            .mocked(fetch)
            .mock.calls.map(([url]) => new URL(String(url), 'http://x').searchParams)
            .filter((q) => q.get('kind') === 'bars');
        expect(Number(bars[0]!.get('limit'))).toBeLessThanOrEqual(FIRST_PAGE_SESSIONS);
    });

    it('tải lần đầu từ mạng: đang tải rồi xoá dòng trạng thái; mã không có thì chưa có dữ liệu', async () => {
        const status = document.createElement('p');
        const mounted = mountAssetChart(document.createElement('div'), {
            ...stockOpts,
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
        await mountAssetChart(document.createElement('div'), {
            ...stockOpts,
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
        await mountAssetChart(document.createElement('div'), {
            ...stockOpts,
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
        const mounted = mountAssetChart(document.createElement('div'), stockOpts);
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
        await mountAssetChart(el, { ...stockOpts, status }).setState({});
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
        await mountAssetChart(document.createElement('div'), {
            ...stockOpts,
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
        await mountAssetChart(document.createElement('div'), stockOpts).setState({});
        await vi.waitFor(() => expect(warn).toHaveBeenCalled());
        expect(made.charts[0]!.bars()).toHaveLength(30);
        warn.mockRestore();
    });
});
