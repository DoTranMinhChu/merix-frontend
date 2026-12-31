/**
 * So hai locale với nhau thay vì với chuỗi cố định, để sửa chữ trong catalog không làm test đỏ:
 * kết quả phải khác nhau, và bản tiếng Anh không còn dấu tiếng Việt.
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
