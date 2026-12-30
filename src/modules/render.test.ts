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

import ForecastBoard from './workspace/ForecastBoard.astro';
import BoardRows from './workspace/BoardRows.astro';
import Breadth from './workspace/Breadth.astro';
import IndexStrip from './workspace/IndexStrip.astro';
import PriceBar from './workspace/PriceBar.astro';
import CandleChart from './workspace/CandleChart.astro';
import JobTable from './admin/JobTable.astro';
import PublicLayout from '../layouts/PublicLayout.astro';
import AdminLayout from '../layouts/AdminLayout.astro';
import type { HorizonForecast } from '@core/api/types';
import type { MarketAsset, MarketBreadth } from '@core/api/market';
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
    return container.renderToString(Component, {
        props,
        locals: { theme: 'dark', locale, user: null, profile: null },
    });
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
    ['CandleChart', CandleChart, { symbol: 'FPT' }],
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
            { title: 'FPT', dataThrough: '2026-01-15', active: 'library' },
            'vi',
        );
        expect(html).toContain('id="global-search"');
        // Một lần ở thanh đầu trang, một lần ở thanh dưới của điện thoại; mỗi lúc chỉ một cái hiện.
        expect((html.match(/href="\/library"[^>]*aria-current="page"/g) ?? []).length).toBe(2);
        expect((html.match(/aria-current=/g) ?? []).length).toBe(2);
        for (const href of ['/', '/scan', '/methodology']) expect(html).toContain(`href="${href}"`);
        expect(html).toContain('id="main-content"');
        expect(html).toContain('id="app-toast"');
        expect(html).toContain('Phiên 15/01/2026');
        expect(html).toMatch(/<html[^>]*data-theme="dark"/);
        expect(html).toContain('data-frame="page"');
        // Chân trang nằm trong khung cuộn duy nhất, có mục mà thanh dưới của điện thoại không có:
        // từ mọi trang, mở mục tài khoản ở thanh dưới là tới nó.
        expect(html).toMatch(/<footer class="foot"[\s\S]*href="\/methodology"[\s\S]*<\/footer>/);
        expect(html).toMatch(/<footer class="foot"[\s\S]*<\/footer>[\s\S]*<\/main>/);
        expect(html).not.toContain('app-sidebar');
        expect(html).toMatch(/data-theme-toggle[^>]*>\s*Nền sáng\s*</);
        expect(html).not.toContain('href="/admin"');
    });

    it('khung cố định không có chân trang; bản tiếng Anh giữ người xem ở /en', async () => {
        const html = await render(
            PublicLayout,
            { title: 'FPT', dataThrough: '2026-01-15', active: 'market', frame: 'fixed' },
            'en',
        );
        expect(html).toContain('data-frame="fixed"');
        expect(html).not.toContain('<footer');
        expect(html).toContain('href="/en/scan"');
        expect(html).toContain('Session 01/15/2026');
    });
});

describe('khung biểu đồ giá', () => {
    it('máy chủ không vẽ: khung trống, thanh công cụ có aria-pressed, chú thích đọc màn hình', async () => {
        const html = await render(CandleChart, { symbol: 'FPT' }, 'vi');
        expect(html).not.toContain('<svg');
        expect(html).toMatch(
            /<div id="candle-body"[^>]*aria-labelledby="candle-caption"[^>]*><\/div>/,
        );
        expect(html).toMatch(/data-value="1D"[^>]*aria-pressed="true"/);
        expect(html).toMatch(/data-value="6M"[^>]*aria-pressed="true"/);
        expect((html.match(/data-quick=/g) ?? []).length).toBe(7);
        // Máy chủ chưa có nến: chú thích nói đang tải, client viết lại khi nến về.
        const caption = /id="candle-caption"[^>]*>([^<]+)</.exec(html)?.[1] ?? '';
        expect(caption.trim()).toBe('Đang tải giá…');
        expect(text(html)).toContain('Khối lượng');
        expect(text(html)).not.toContain('Vol');
    });

    it('liên kết "Mở biểu đồ đầy đủ" theo ngôn ngữ', async () => {
        expect(await render(CandleChart, { symbol: 'FPT' }, 'vi')).toMatch(
            /<a class="chip ctb-full" href="\/chart\/FPT"[^>]*>\s*Mở biểu đồ đầy đủ\s*<\/a>/,
        );
        expect(await render(CandleChart, { symbol: 'FPT' }, 'en')).toMatch(
            /<a class="chip ctb-full" href="\/en\/chart\/FPT"[^>]*>\s*Open full chart\s*<\/a>/,
        );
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
        // Bảng theo dõi chỉ tải cổ phiếu, nên chỉ số không có nút "Theo dõi".
        expect(html).not.toContain('id="asset-watch"');
    });
    it('cổ phiếu HOSE: giá theo nghìn đồng, trần làm tròn xuống theo bước giá', async () => {
        const shown = text(await render(PriceBar, STOCK_BAR, 'vi'));
        expect(shown).toContain('47.05');
        expect(shown).toContain('51.00');
        expect(shown).toContain('44.45');
        expect(shown).toContain('HOSE');
        expect(shown).toContain('−0.70');
        expect(shown).toContain('−1.47%');
        expect(await render(PriceBar, STOCK_BAR, 'vi')).toContain('id="asset-watch"');
    });
});

describe('bảng job, trong HTML thật', () => {
    it('cảnh báo của job SUCCEEDED có mã lỗi vẫn hiện ra', async () => {
        // ADR-026: job đi hết 1.754 mã với 1.433 mã lỗi vẫn kết thúc `SUCCEEDED`.
        const html = await render(JobTable, { jobs: [jobRun()] }, 'en');
        expect(text(html)).toContain('1,433');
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
    it('tải độ rộng lỗi thì một dòng báo lỗi, không nói "chưa có số liệu phiên"', async () => {
        const failed = { breadth: { items: [], refreshedAt: null }, error: 'Hết thời gian chờ.' };
        const vi = text(await render(Breadth, failed, 'vi'));
        expect(vi).toContain('Hết thời gian chờ.');
        expect(vi).not.toContain('Chưa có số liệu phiên');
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
