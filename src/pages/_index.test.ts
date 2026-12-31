/** Trang Thị trường dựng ở máy chủ, với bảng giá đủ, thiếu, trống và lỗi. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearApiCache } from '@core/api/cache';
import { boardItem, marketBoard } from '@modules/workspace/board/fixture';
import { backend, openPage } from './_openPage';
import HomePage from './index.astro';

const index = (symbol: string, date: string) => ({
    symbol,
    name: symbol,
    level: 'MARKET',
    exchange: null,
    prices: [
        { date: '2026-12-25', close: 1500, volume: null },
        { date, close: 1600, volume: null },
    ],
});
const indices = [
    200,
    { items: [index('UPCOMINDEX', '2026-12-30'), index('VNINDEX', '2026-12-28')] },
];
const open = (board: [number, unknown] | null, path = '/', locale: 'vi' | 'en' = 'vi') => {
    backend({
        '/api/v1/market-snapshot': indices as [number, unknown],
        '/api/v1/market-board': board,
    });
    return openPage(HomePage, path, {}, locale);
};
const text = (html: string) =>
    html
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
const row = (html: string, symbol: string) =>
    new RegExp(`<tr[^>]*data-s="${symbol}"`).exec(html)?.[0];

beforeEach(() => {
    clearApiCache();
    // Bảng ghi sẵn là của phiên 30/12/2026: giữ giờ trước phiên sau để nó không thành số liệu cũ.
    vi.useFakeTimers({ now: new Date('2026-12-31T01:30:00Z'), toFake: ['Date'] });
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('trang Thị trường', () => {
    it('readable without a script: both indices, the market figures, the board and the sectors', async () => {
        const { html } = await open([200, marketBoard()]);
        const strip = html.slice(html.indexOf('class="strip"'), html.indexOf('</section>'));
        expect([...strip.matchAll(/\/asset\/(\w+)/g)].map((m) => m[1])).toEqual([
            'VNINDEX',
            'UPCOMINDEX',
        ]);
        // Chỉ số chậm hơn bảng giá ghi phiên của nó.
        expect(text(strip).match(/Phiên/g)).toHaveLength(1);
        expect(text(strip)).toContain('Phiên 28/12');
        expect(text(strip)).toContain('308 mã tăng 345 giảm 178 đứng giá');
        expect(text(strip)).toContain('7,325.5 tỷ Khối ngoại ròng +68.1 tỷ');
        expect(row(html, 'VIC')).toBeDefined();
        expect(html).toMatch(/data-sector="8300"/);
        expect(html).toContain('1 mã giao dịch nhiều nhất');
        expect(html.match(/là số thử nghiệm: mức nền, chưa kiểm chứng/g)).toHaveLength(2); // Một cho mỗi khổ màn hình.
        expect(html).not.toContain('NaN');
    });

    it('dates the foreign figures while they are still of the day before', async () => {
        const same = text((await open([200, marketBoard()])).html);
        expect(same).toContain('Khối ngoại ròng (tỷ)');
        clearApiCache();
        const late = text((await open([200, marketBoard({ foreignDate: '2026-12-29' })])).html);
        expect(late).toContain('Khối ngoại ròng 29/12 (tỷ)');
        expect(late).toContain('Khối ngoại ròng 29/12 +68.1 tỷ');
    });

    it('an old forecast is dated in the head and in the note, and is never a signal', async () => {
        const items = [boardItem({ forecastState: 'SIGNAL', probabilityUp: 0.72 })];
        const fresh = (await open([200, marketBoard({ items })])).html;
        expect(fresh).toMatch(/<table[^>]* data-age="fresh"/);
        expect(text(fresh)).toContain('Dự báo phát trước phiên 30/12/2026.');
        // Từ 09:00 hôm sau mà chưa có lượt phát mới; giá của phiên cũ cũng chưa về.
        for (const tradingDate of ['2026-12-30', '2026-12-29']) {
            clearApiCache();
            vi.setSystemTime(new Date('2026-12-31T02:00:00Z'));
            const { html } = await open([200, marketBoard({ items, tradingDate })]);
            expect(html).toMatch(/<table[^>]* data-age="missed"/);
            expect(text(html)).toContain('Khả năng tăng 1 tuần từ 30/12');
            expect(text(html)).toContain(
                'Hôm nay không phát dự báo. Khả năng tăng đang hiện tính từ giá mở cửa phiên 30/12/2026.',
            );
        }
        // Chỉ số không tải được thì dự báo của sáng nay vẫn là của sáng nay.
        clearApiCache();
        vi.setSystemTime(new Date('2026-12-30T11:00:00Z'));
        backend({ '/api/v1/market-snapshot': null, '/api/v1/market-board': [200, marketBoard()] });
        expect((await openPage(HomePage, '/', {}, 'vi')).html).not.toMatch(
            /data-age="missed"|Hôm nay không/,
        );
    });

    it('shows – for the net foreign figure while the source is still loading', async () => {
        const { market } = marketBoard();
        const loading = marketBoard({ market: { ...market, foreignNetVnd: null } });
        expect(text((await open([200, loading])).html)).toMatch(
            /7,325\.5 tỷ Khối ngoại ròng – [^t]/,
        );
    });

    it('old links open a sector or the watched stocks', async () => {
        const board = marketBoard({
            items: [boardItem(), boardItem({ symbol: 'TCB', sector: '8300' })],
        });
        const bank = (await open([200, board], '/?sector=8300')).html;
        expect(row(bank, 'VIC')).toContain('hidden');
        expect(row(bank, 'TCB')).not.toContain('hidden');
        expect(bank).toContain('1 trong 2 mã giao dịch nhiều nhất');
        const watch = (await open([200, board], '/?view=watchlist')).html;
        expect(watch).toMatch(/data-tab="watch"[^>]*aria-selected="true"/);
        // Không có script thì danh mục không bao giờ hiện: nói vậy thay vì "Đang tải".
        expect(watch).toMatch(/<noscript>Danh mục theo dõi nằm trong trình duyệt này/);
        expect(text(watch)).not.toContain('Đang tải dữ liệu');
    });

    it('a search lists the stocks found that did not trade in the session, as links', async () => {
        const found = [
            { ...index('VIC', '2026-12-30'), level: 'STOCK', name: 'Vingroup' },
            { ...index('VIX', '2026-12-20'), level: 'STOCK', name: 'Chứng khoán <VIX>' },
        ];
        const search = (items: unknown[], board: unknown) => {
            clearApiCache();
            backend({
                '/api/v1/market-snapshot': [200, { items }],
                '/api/v1/market-board': [200, board],
            });
            return openPage(HomePage, '/?search=vi', {}, 'vi');
        };
        const part = (await search(found, marketBoard())).html;
        expect(row(part, 'VIC')).not.toContain('hidden');
        expect(text(part)).toContain('không có giá ở phiên này: VIX Chứng khoán &lt;VIX&gt;');
        expect(part).toMatch(/<a[^>]* href="\/asset\/VIX"/);
        const none = (await search([found[1]], marketBoard({ items: [] }))).html;
        expect(none).toMatch(/<a[^>]* href="\/asset\/VIX"/);
        expect(none).not.toContain('Không có mã');
        expect(text((await search([], marketBoard({ items: [] }))).html)).toContain(
            'Không có mã hay công ty nào khớp.',
        );
    });

    it('writes the session in full on the note, and in the warning about old figures', async () => {
        expect(text((await open([200, marketBoard()])).html)).toContain(
            'Phiên 30/12/2026. Giá: nghìn đồng. Số nhỏ bên phải',
        );
        clearApiCache();
        const old = marketBoard({ tradingDate: '2026-12-10', foreignDate: '2026-12-10' });
        const warning = /<p class="market-note warn"[^>]*>([^<]*)/.exec(
            (await open([200, old])).html,
        );
        expect(warning![1]).toContain('10/12/2026');
    });

    it('says so when there is no session yet, no sector match, or no answer', async () => {
        const none = marketBoard({ tradingDate: null, foreignDate: null, items: [], sectors: [] });
        const empty = text((await open([200, none])).html);
        expect(empty).toContain('Chưa có số liệu phiên nào.');
        expect(empty).not.toContain('0 mã');
        clearApiCache();
        expect(text((await open([200, marketBoard()], '/?sector=1')).html)).toContain(
            'Không có mã nào của ngành này',
        );
        clearApiCache();
        const { status, html } = await open(null);
        expect(status).toBe(200);
        expect(html).toContain('role="alert"');
        expect(html).toContain('/asset/VNINDEX');
        expect(html).not.toContain('board-table');
    });

    it('the English page has English figures and links', async () => {
        const { html } = await open([200, marketBoard()], '/en/', 'en');
        expect(html).toContain('href="/en/asset/VIC"');
        expect(text(html)).toContain('308 up 345 down 178 unchanged');
    });
});
