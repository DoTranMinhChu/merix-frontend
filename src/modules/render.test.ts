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

import BoardTable from './workspace/board/BoardTable.astro';
import MarketStrip from './workspace/board/MarketStrip.astro';
import { stateFromUrl } from './workspace/board/boardState';
import { marketBoard } from './workspace/board/fixture';
import JobTable from './admin/JobTable.astro';
import PublicLayout from '../layouts/PublicLayout.astro';
import AdminLayout from '../layouts/AdminLayout.astro';
import Missing from '../pages/404.astro';
import Broken from '../pages/500.astro';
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

/** Mỗi mục: tên, component, props. */
const CASES = [
    ['MarketStrip', MarketStrip, { board: marketBoard(), indices: [MARKET_BAR] }],
    [
        'BoardTable',
        BoardTable,
        {
            board: marketBoard({ items: [] }),
            state: stateFromUrl(new URLSearchParams()),
            forecast: { old: true, mixed: true, note: '', phoneNote: '' },
        },
    ],
    ['JobTable', JobTable, { jobs: [jobRun()] }],
    [
        'PublicLayout',
        PublicLayout,
        { title: 'FPT', dataThrough: '2026-01-15', active: 'watchlist' },
    ],
    ['AdminLayout', AdminLayout, { title: 'FPT' }],
    ['404', Missing, {}],
    ['500', Broken, {}],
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
        expect(html).toMatch(/<time[^>]*title="Phiên 15\/01\/2026"[^>]*>\s*15\/01\/2026\s*</);
        expect(html).toMatch(/<html[^>]*data-theme="dark"/);
        expect(html).toContain('data-frame="page"');
        // Chân trang nằm trong khung cuộn duy nhất, có mục mà thanh dưới của điện thoại không có:
        // từ mọi trang, mở mục tài khoản ở thanh dưới là tới nó.
        expect(html).toMatch(/<footer class="foot"[\s\S]*href="\/methodology"[\s\S]*<\/footer>/);
        expect(html).toMatch(/<footer class="foot"[\s\S]*<\/footer>[\s\S]*<\/main>/);
        expect(html).not.toContain('app-sidebar');
        expect(html).toMatch(/<button[^>]*aria-label="Nền sáng"[^>]*data-theme-toggle/);
        expect(html).toMatch(/<a class="account"[^>]*title="Đăng nhập"/);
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

describe('bảng job, trong HTML thật', () => {
    it('cảnh báo của job SUCCEEDED có mã lỗi vẫn hiện ra', async () => {
        // ADR-026: job đi hết 1.754 mã với 1.433 mã lỗi vẫn kết thúc `SUCCEEDED`.
        const holiday = jobRun({
            jobType: 'PUBLISH_M0',
            stats: { published: 0, reason: 'NO_SESSION_TODAY' },
        });
        expect(await render(JobTable, { jobs: [holiday] }, 'vi')).toContain(
            'Hôm nay không có phiên',
        );
        const html = await render(JobTable, { jobs: [jobRun()] }, 'en');
        expect(text(html)).toContain('1,433');
    });
});
