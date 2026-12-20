/**
 * Render thật các component `.astro`, ở **cả hai locale**.
 *
 * # Khoảng trống mà test này lấp
 *
 * Trước nó, không một test nào render một file `.astro`. Mọi phép kiểm về template đều là phép
 * quét **mã nguồn**: "file có chứa chuỗi `set:html={evidenceCellHtml(`". Phép quét ấy bắt được
 * một kiểu lỗi duy nhất — có gọi hay không gọi — và mù với mọi kiểu còn lại:
 *
 * - truyền sai `t` (hoặc quên truyền), vì chuỗi nguồn vẫn khớp;
 * - một khoá catalog gõ sai, vì `t` trả `undefined` và `undefined` không làm template vỡ;
 * - locale không chảy tới component, nên bản tiếng Anh render ra tiếng Việt.
 *
 * Cả ba đều **chạy được**. Chúng chỉ hiện ra khi có người mở trang ở locale thứ hai, và đó là
 * người dùng chứ không phải CI.
 *
 * # Vì sao đối chiếu hai locale thay vì so với chuỗi cố định
 *
 * Khẳng định "HTML chứa `Kỳ hạn`" sẽ đỏ mỗi lần ai đó sửa một chữ trong catalog — một test như
 * thế dạy người ta sửa test, không dạy sửa lỗi. Ở đây phép khẳng định là về **quan hệ**: cùng
 * một dữ liệu, hai locale phải cho ra hai kết quả **khác nhau**, và bản tiếng Anh **không được
 * còn dấu tiếng Việt**. Nó đúng với mọi lần sửa chữ, và sai đúng vào lúc i18n hỏng.
 */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { describe, expect, it } from 'vitest';

import ForecastTable from './forecast/ForecastTable.astro';
import ValidationBanner from './forecast/ValidationBanner.astro';
import ForecastBoard from './workspace/ForecastBoard.astro';
import BoardRows from './workspace/BoardRows.astro';
import Breadth from './workspace/Breadth.astro';
import IndexStrip from './workspace/IndexStrip.astro';
import PriceChart from './workspace/PriceChart.astro';
import PriceBar from './workspace/PriceBar.astro';
import CandleChart from './workspace/CandleChart.astro';
import JobTable from './admin/JobTable.astro';
import PublicLayout from '../layouts/PublicLayout.astro';
import AdminLayout from '../layouts/AdminLayout.astro';
import type { HorizonForecast } from '@core/api/types';
import type { MarketAsset, MarketBreadth, MarketSeries } from '@core/api/market';
import type { JobRun } from '@core/api/admin';

const DIACRITIC =
    /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴĐ]/;

/** Chữ người dùng đọc, bỏ thẻ và thuộc tính kỹ thuật. */
const text = (html: string) =>
    html
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

async function render(
    Component: Parameters<AstroContainer['renderToString']>[0],
    props: Record<string, unknown>,
    locale: 'vi' | 'en',
): Promise<string> {
    const container = await AstroContainer.create();
    return container.renderToString(Component, { props, locals: { locale } });
}

function horizon(over: Partial<HorizonForecast> = {}): HorizonForecast {
    return {
        horizonSessions: 21,
        targetDefinition: 'LOG_RETURN_ABSOLUTE_TOTAL_RETURN',
        asOf: '2026-01-15T02:00:00Z',
        dataThrough: '2026-01-15',
        modelVersion: 'equal_ensemble.fs1',
        validationStatus: 'VALIDATED_PROSPECTIVE',
        predictionStatus: 'LIVE',
        probabilityUp: 0.62,
        probabilityNotUp: 0.38,
        targetDate: '2026-02-16',
        abstainReason: null,
        evidence: null,
        ...over,
    } as HorizonForecast;
}

function asset(over: Partial<MarketAsset> = {}): MarketAsset {
    return {
        assetId: 1,
        symbol: 'FPT',
        name: 'FPT Corporation',
        exchange: 'HOSE',
        level: 'STOCK',
        prices: [
            { date: '2026-01-15', open: null, high: null, low: null, close: 100, volume: 1000 },
        ],
        forecast: null,
        ...over,
    } as MarketAsset;
}

function jobRun(over: Partial<JobRun> = {}): JobRun {
    return {
        jobRunId: 7,
        jobType: 'INGEST_PRICE',
        status: 'SUCCEEDED',
        requestedAt: '2026-01-15T02:00:00Z',
        startedAt: '2026-01-15T02:00:01Z',
        finishedAt: '2026-01-15T02:00:31Z',
        attempts: 1,
        stats: { symbols: 1754, failed: 1433, inserted: 321 },
        lastError: null,
        ...over,
    } as JobRun;
}

/**
 * Chuỗi giá **đủ dài để vẽ được biểu đồ**.
 *
 * Hai phiên là ngưỡng: dưới ngưỡng `chartGeometry` trả `null` và component đi vào nhánh rỗng —
 * nhánh ấy không chạm `<svg>`, nên một fixture thiếu dữ liệu sẽ để toàn bộ nhãn của biểu đồ
 * **không được kiểm**. Đây đúng là chỗ một lần smoke test trên dữ liệu rỗng đã bỏ sót.
 */
function series(): MarketSeries {
    return {
        symbol: 'VNINDEX',
        level: 'MARKET',
        currency: 'VND',
        prices: [
            {
                date: '2026-01-14',
                open: null,
                high: null,
                low: null,
                close: 1200,
                volume: 1_000_000,
            },
            {
                date: '2026-01-15',
                open: null,
                high: null,
                low: null,
                close: 1215,
                volume: 1_100_000,
            },
            { date: '2026-01-16', open: null, high: null, low: null, close: 1230, volume: 900_000 },
        ],
    } as MarketSeries;
}

/** Thanh giá của một cổ phiếu HOSE: tham chiếu 47.750đ, giá cuối 47.050đ (đơn vị lưu: đồng). */
const STOCK_BAR = {
    symbol: 'FPT',
    name: 'FPT Corporation',
    level: 'STOCK',
    exchange: 'HSX',
    prices: [
        { date: '2026-12-17', open: 47800, high: 48400, low: 47650, close: 47750, volume: 7018800 },
        { date: '2026-12-18', open: 48000, high: 48350, low: 47050, close: 47050, volume: 8097600 },
    ],
};

/** Thanh giá của một chỉ số: không sàn, không trần, không chia 1.000. */
const MARKET_BAR = {
    symbol: 'VNINDEX',
    name: 'VN-Index',
    level: 'MARKET',
    exchange: null,
    prices: [
        { date: '2026-12-17', open: null, high: null, low: null, close: 1648.63, volume: null },
        { date: '2026-12-18', open: null, high: null, low: null, close: 1643.33, volume: null },
    ],
};

/** Độ rộng thị trường của `merix_dev` ngày 18/12, chỉ sàn HOSE. */
const BREADTH: MarketBreadth = {
    refreshedAt: '2026-12-18T09:00:00Z',
    items: [
        {
            exchange: 'HSX',
            tradingDate: '2026-12-18',
            prevTradingDate: '2026-12-17',
            advancers: 127,
            decliners: 199,
            unchanged: 46,
            gainers: [],
            losers: [],
        },
    ],
};

/** Chỉ số có dòng dự báo bị từ chối: xác suất `null`, không bao giờ được thành 50%. */
const INDEX_REFUSED = asset({
    symbol: 'VNINDEX',
    name: 'VN-Index',
    level: 'MARKET',
    exchange: null,
    prices: MARKET_BAR.prices,
    forecast: {
        targetDefinition: 'LOG_RETURN_ABSOLUTE_TOTAL_RETURN',
        probabilityUp: null,
        probabilityNotUp: null,
        predictionStatus: 'ABSTAINED',
        validationStatus: 'NOT_VALIDATED',
        abstainReason: 'TARGET_SESSION_UNKNOWN',
        dataThrough: '2026-12-18',
        asOf: '2026-12-18T02:00:00Z',
        modelVersion: 'stub',
        evidence: null,
    },
});

/** Mỗi mục: tên, component, props. */
const CASES = [
    ['PriceBar', PriceBar, STOCK_BAR],
    ['CandleChart', CandleChart, { prices: STOCK_BAR.prices, level: 'STOCK', ref: 47750 }],
    ['ForecastTable', ForecastTable, { horizons: [horizon()] }],
    [
        'ForecastBoard',
        ForecastBoard,
        {
            forecasts: [
                horizon({
                    horizonSessions: 5,
                    predictionStatus: 'ABSTAINED',
                    probabilityUp: null,
                    probabilityNotUp: null,
                    abstainReason: 'TARGET_SESSION_UNKNOWN',
                }),
                horizon({
                    horizonSessions: 5,
                    targetDefinition: 'LOG_RETURN_RELATIVE_TO_SECTOR',
                    validationStatus: 'NOT_VALIDATED',
                    probabilityUp: 0.524,
                    probabilityNotUp: 0.476,
                }),
            ],
        },
    ],
    ['PriceChart', PriceChart, { series: series(), symbol: 'VNINDEX' }],
    [
        'ValidationBanner',
        ValidationBanner,
        { status: 'NOT_VALIDATED', modelVersion: 'equal_ensemble.fs1' },
    ],
    ['BoardRows', BoardRows, { items: [asset()] }],
    ['Breadth', Breadth, { breadth: BREADTH }],
    ['IndexStrip', IndexStrip, { items: [INDEX_REFUSED] }],
    ['JobTable', JobTable, { jobs: [jobRun()] }],
    [
        'PublicLayout',
        PublicLayout,
        { title: 'FPT', dataThrough: '2026-01-15', active: 'watchlist' },
    ],
    ['AdminLayout', AdminLayout, { title: 'FPT' }],
] as const;

describe('component .astro render được, ở cả hai locale', () => {
    for (const [name, Component, props] of CASES) {
        it(`${name}: bản tiếng Anh không còn dấu tiếng Việt`, async () => {
            const html = await render(Component, props, 'en');
            const shown = text(html);

            expect(shown.length, `${name} render ra rỗng`).toBeGreaterThan(10);
            expect(
                DIACRITIC.test(shown),
                `${name} render ở locale \`en\` nhưng vẫn có chữ tiếng Việt:\n${shown.slice(0, 400)}`,
            ).toBe(false);
        });

        it(`${name}: hai locale cho ra hai kết quả khác nhau`, async () => {
            const [vi, en] = await Promise.all([
                render(Component, props, 'vi'),
                render(Component, props, 'en'),
            ]);

            // Khác nhau nghĩa là locale THẬT SỰ chảy tới component. Giống hệt nhau nghĩa là
            // `Astro.locals.locale` không tới nơi, hoặc component bỏ qua nó.
            expect(
                text(vi),
                `${name} render giống hệt nhau ở hai locale — locale không tới component`,
            ).not.toBe(text(en));
        });

        it(`${name}: không có khoá dịch nào trả \`undefined\``, async () => {
            for (const locale of ['vi', 'en'] as const) {
                const html = await render(Component, props, locale);
                // `t('khoa.sai')` trả `undefined`, và Astro in nó ra nguyên văn.
                expect(html, `${name} (${locale}) có một khoá catalog không tồn tại`).not.toContain(
                    'undefined',
                );
            }
        });
    }
});

describe('khung trang công khai', () => {
    it('thanh trên có ô tìm kiếm, tab đang mở và ngày dữ liệu; không còn thanh bên', async () => {
        const html = await render(
            PublicLayout,
            { title: 'FPT', dataThrough: '2026-01-15', active: 'watchlist' },
            'vi',
        );
        expect(html).toContain('id="global-search"');
        expect(html).toMatch(/href="\/\?view=watchlist"[^>]*aria-current="page"/);
        expect((html.match(/aria-current=/g) ?? []).length).toBe(1);
        expect(html).toContain('id="main-content"');
        expect(html).toContain('id="app-toast"');
        expect(html).toContain('data-watch-count');
        expect(html).toContain('2026');
        expect(html).not.toContain('app-sidebar');
        expect(html).not.toContain('data-theme-toggle');
        expect(html).not.toContain('href="/admin"');
    });
});

describe('thanh giá', () => {
    it('chỉ số: không có trần/sàn, giá giữ nguyên đơn vị điểm', async () => {
        const html = await render(PriceBar, MARKET_BAR, 'vi');
        const shown = text(html);
        expect(shown).toContain('1,643.33');
        expect(shown).not.toContain('Trần');
        expect(shown).not.toContain('Sàn');
        expect(html).not.toMatch(/class="[^"]*\b(ceil|floor)\b/);
        expect(shown).not.toContain('NaN');
    });
    it('cổ phiếu HOSE: giá theo nghìn đồng, trần làm tròn xuống theo bước giá', async () => {
        const shown = text(await render(PriceBar, STOCK_BAR, 'vi'));
        expect(shown).toContain('47.05');
        expect(shown).toContain('51.00');
        expect(shown).toContain('44.45');
        expect(shown).toContain('HOSE');
        expect(shown).toContain('−0.70');
        expect(shown).toContain('−1.47%');
    });
});

describe('bằng chứng đi cùng con số, trong HTML thật', () => {
    /**
     * Ràng buộc §10 của bản thiết kế, kiểm trên HTML đã render chứ không trên mã nguồn.
     *
     * Một dòng chưa đo được bằng chứng phải **nói ra** điều đó, không để ô trống: ô trống đọc
     * giống hệt "không có vấn đề gì".
     */
    it('kỳ hạn chưa có bằng chứng thì nói là chưa đo', async () => {
        const html = await render(ForecastTable, { horizons: [horizon()] }, 'vi');
        expect(text(html)).toContain('Chưa đo');
    });

    /**
     * Biểu đồ phải **thực sự vẽ** trong fixture này.
     *
     * Không có phép kiểm này, một ngày nào đó `series()` mất một phiên và cả ba test ở trên vẫn
     * xanh — vì nhánh rỗng cũng không có dấu tiếng Việt. Một test xanh vì nó không đi qua chỗ
     * cần kiểm là một test nói dối.
     */
    it('fixture của PriceChart thật sự vẽ được svg', async () => {
        const html = await render(PriceChart, { series: series(), symbol: 'VNINDEX' }, 'en');
        expect(html).toContain('<svg');
        expect(html).toContain('<title>');
    });

    it('cảnh báo của job SUCCEEDED có mã lỗi vẫn hiện ra', async () => {
        // ADR-026: job đi hết 1.754 mã với 1.433 mã lỗi vẫn kết thúc `SUCCEEDED`.
        const html = await render(JobTable, { jobs: [jobRun()] }, 'en');
        expect(text(html)).toContain('1433');
    });
});

describe('trang chủ: độ rộng thị trường và dải chỉ số', () => {
    it('độ rộng rỗng là một dòng chữ, ở cả hai locale', async () => {
        const empty = { breadth: { items: [], refreshedAt: null } };
        const vi = text(await render(Breadth, empty, 'vi'));
        expect(vi).toContain('Chưa có số liệu phiên');
        expect(vi).not.toContain('NaN');
        expect(text(await render(Breadth, empty, 'en'))).toContain('No session data yet');
    });
    it('độ rộng một sàn: ba con số và ngày phiên', async () => {
        for (const locale of ['vi', 'en'] as const) {
            const html = await render(Breadth, { breadth: BREADTH }, locale);
            for (const n of ['127', '199', '46']) expect(text(html)).toContain(n);
            expect(html).toContain('role="img"');
        }
        expect(text(await render(Breadth, { breadth: BREADTH }, 'vi'))).toContain('18/12');
    });
    it('khung chỉ số là liên kết tới trang mã; xác suất null là "—", không bao giờ 50%', async () => {
        for (const locale of ['vi', 'en'] as const) {
            const html = await render(IndexStrip, { items: [INDEX_REFUSED] }, locale);
            expect(html).toMatch(/<a[^>]*href="\/asset\/VNINDEX"/);
            expect(text(html)).toContain('—');
            expect(text(html)).not.toMatch(/50\s*%/);
            expect(text(html)).toContain('1,643.33');
        }
    });
});
