/** Render thật hai trang thư viện với backend giả. */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));

import Library from '../../pages/library.astro';
import Indicator from '../../pages/indicator/[slug].astro';
import LineageTrail from './LineageTrail.astro';
import { usePageTranslations } from '@core/i18n/page';
import { clearApiCache } from '@core/api/cache';
import type { ChartBarDto } from '@core/api/types';
import { CATEGORIES } from '../../library/types';
import type { IndicatorCard, IndicatorDetail, VersionRef } from '../../library/types';
import { editorT } from '../../terminal/i18n/editor';
import { categoryName } from './names';

const DIACRITIC = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;
const EVIL = '<img src=x onerror=alert(1)>';

const author = { handle: 'anh', displayName: 'Anh' };
const ref = (slug: string, over: Partial<VersionRef> = {}): VersionRef => ({
    versionId: 3,
    slug,
    name: `Name of ${slug}`,
    version: '1.0.0',
    author,
    authorLocked: false,
    state: 'LISTED',
    ...over,
});
const card = (over: Partial<IndicatorCard> = {}): IndicatorCard => ({
    indicatorId: 1,
    slug: 'rsi_plus',
    name: 'RSI plus',
    summary: 'Short text',
    category: 'MOMENTUM',
    visibility: 'OPEN',
    author,
    latestVersionId: 11,
    latestVersion: '1.1.0',
    publishedAt: '2026-12-20T00:00:00Z',
    useCount: 1,
    likeCount: 0,
    derivedFrom: null,
    signals: [],
    ...over,
});
const detail = (over: Partial<IndicatorDetail> = {}): IndicatorDetail => ({
    card: card(),
    description: 'Line one\nLine two',
    state: 'LISTED',
    selected: {
        versionId: 11,
        version: '1.1.0',
        notes: 'notes',
        publishedAt: '2026-12-20T00:00:00Z',
        visibility: 'OPEN',
        runsOnServer: false,
        signals: [],
        source: 'indicator("x")\nplot(close)',
        inputs: [{ name: 'len', type: { kind: 'int' }, defaultValue: 14, title: 'Length', min: 1 }],
        imports: [],
    },
    versions: [
        {
            versionId: 11,
            version: '1.1.0',
            notes: 'newer',
            publishedAt: '2026-12-20T00:00:00Z',
            visibility: 'OPEN',
            runsOnServer: false,
            signals: [],
        },
        {
            versionId: 10,
            version: '1.0.0',
            notes: '',
            publishedAt: '2026-12-10T00:00:00Z',
            visibility: 'OPEN',
            runsOnServer: false,
            signals: [],
        },
    ],
    lineage: [],
    importedBy: [],
    importedByCount: 0,
    forks: [],
    forkCount: 0,
    ...over,
});

let calls: string[] = [];
let reply: () => Response;
/** Nến FPT cho hình của phần có sẵn; `null` là backend không trả. */
let fpt: ChartBarDto[] | null = null;
/** Bảng giá, nơi trang lấy mã có khối lượng lớn nhất; `null` là backend không trả. */
let board: unknown = null;
function stub(body: unknown, status = 200) {
    calls = [];
    reply = () => Response.json(body, { status });
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
            // Phần bình luận có test riêng (`modules/community/comments.test.ts`).
            if (url.includes('/indicator-social/')) return Response.json({}, { status: 503 });
            // Ngày phiên trên thanh đầu trang: trang nào cũng hỏi, không phải lời gọi của trang này.
            // Giá FPT cho hình của phần có sẵn cũng vậy.
            if (url.endsWith('/market-board'))
                return board ? Response.json(board) : Response.json({}, { status: 503 });
            if (url.includes('/chart/ZZZ/bars')) return Response.json({}, { status: 404 });
            if (/\/chart\/\w+\/bars/.test(url))
                return fpt ? Response.json({ bars: fpt }) : Response.json({}, { status: 503 });
            if (!url.endsWith('/data-status')) calls.push(url.replace('http://backend.test', ''));
            return reply();
        }),
    );
}
afterEach(() => vi.unstubAllGlobals());

async function page(
    Page: Parameters<AstroContainer['renderToString']>[0],
    path: string,
    locale: 'vi' | 'en' = 'vi',
) {
    const container = await AstroContainer.create();
    const request = new Request(`http://localhost${path}`);
    Reflect.set(request, Symbol.for('astro.clientAddress'), '203.0.113.7');
    const res = await container.renderToResponse(Page, {
        request,
        params: { slug: new URL(request.url).pathname.split('/')[2] },
        locals: { theme: 'dark', locale, user: null, profile: null },
    });
    // Container chèn `data-astro-source-*`; bản build không có.
    const html = (await res.text())
        .replace(/\s+data-astro-[\w-]+(="[^"]*")?/g, '')
        .replace(/<bdi>\s+/g, '<bdi>')
        .replace(/\s+<\/bdi>/g, '</bdi>');
    const main = /<main[\s\S]*<\/main>/.exec(html)?.[0] ?? '';
    const shown = main
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return { status: res.status, html, main, shown };
}

const NOINDEX = '<meta name="robots" content="noindex,nofollow">';

describe('/library', () => {
    it('lists cards with author and users', async () => {
        stub({
            items: [card(), card({ slug: 'other', useCount: 1200 })],
            nextCursor: '5:2',
        });
        const { status, html, shown } = await page(Library, '/library');
        expect(status).toBe(200);
        expect(calls).toEqual(['/api/v1/indicators?sort=popular']);
        expect(html).toContain('<h1');
        expect(html).toContain('href="/indicator/rsi_plus"');
        for (const text of ['RSI plus', 'Short text', '@anh', '1,200 người dùng', 'Từ cộng đồng'])
            expect(shown).toContain(text);
        expect(html).toContain('href="/library?sort=popular&#38;after=5%3A2"');
        expect(html).not.toContain(NOINDEX);
        expect(html).toMatch(/href="\/library"[^>]*aria-current="page"/);
    });

    it('the built-in indicators come first and open the chart with themselves on', async () => {
        stub({ items: [card()], nextCursor: null });
        const { main, shown } = await page(Library, '/library');
        const links = [...main.matchAll(/class="tile" href="([^"]*)"/g)].map((m) => m[1]);
        expect(links).toHaveLength(9);
        expect(links[0]).toBe('/asset/FPT#indicator=sma:20,sma:50');
        expect(links).toContain('/asset/FPT#indicator=rsi');
        expect(main.indexOf('class="tile"')).toBeLessThan(main.indexOf('lib-item'));
        expect(shown).toContain('RSI 14 phiên Động lượng Dưới 30 là vừa giảm nhanh');
        // Nhóm là nhóm của trình duyệt chỉ báo trên biểu đồ.
        expect(shown).toContain('Kênh đỉnh đáy 20 phiên Biến động');
        // Chưa lấy được giá: ô vẫn đứng đó, chỉ thiếu hình.
        expect(main).not.toContain('class="pv-price"');
        expect((await page(Library, '/en/library', 'en')).main).toContain('"/en/asset/FPT#');
    });

    it('the pictures are of the busiest symbol, or the one the reader types', async () => {
        const item = (symbol: string, volume: number | null) => ({
            symbol,
            volume,
            name: `Tên ${symbol}`,
        });
        board = {
            tradingDate: '2026-12-31',
            items: [item('HDB', 25), item('SHB', 33), item('VIC', null)],
        };
        clearApiCache();
        stub({ items: [], nextCursor: null });
        const drawnOn = async (path: string) => {
            const { main } = await page(Library, path);
            return {
                main,
                box: /<input id="preview-symbol"[^>]*value="([^"]*)"/.exec(main)![1],
                links: new Set([...main.matchAll(/class="tile" href="([^#]*)#/g)].map((m) => m[1])),
            };
        };
        const usual = await drawnOn('/library');
        expect([usual.box, ...usual.links]).toEqual(['SHB', '/asset/SHB']);
        expect(usual.main).toMatch(/<option value="HDB">\s*Tên HDB/);
        const own = await drawnOn('/library?symbol=vic');
        expect([own.box, ...own.links]).toEqual(['VIC', '/asset/VIC']);
        // Mã không có, hay chữ không phải mã: nói ra, và vẽ mã thường lệ.
        for (const [typed, shown] of [
            ['ZZZ', 'ZZZ'],
            ['<b>', '&lt;B&gt;'],
        ])
            expect(await drawnOn(`/library?symbol=${encodeURIComponent(typed!)}`)).toMatchObject({
                box: 'SHB',
                main: expect.stringContaining(`Không có giá của mã ${shown}.`),
            });
        // Xoá trống là về mã thường lệ.
        const empty = await drawnOn('/library?symbol=');
        expect([empty.box, empty.main.includes('Không có giá')]).toEqual(['SHB', false]);
        board = null;
        clearApiCache();
    });

    it('with prices every built-in indicator has its picture', async () => {
        fpt = Array.from({ length: 250 }, (_, i) => {
            const close = 50_000 + Math.round(8000 * Math.sin(i / 9));
            const raw = { openRaw: null, highRaw: null, lowRaw: null, closeRaw: null };
            const band = { open: close, high: close + 300, low: close - 300, close };
            return {
                date: `d${i}`,
                ...band,
                volume: 1000 + i,
                value: null,
                ...raw,
                ohlcFilled: false,
            };
        });
        stub({ items: [], nextCursor: null });
        const { main } = await page(Library, '/library');
        fpt = null;
        const tiles = main.split('class="tile"').slice(1);
        expect(tiles).toHaveLength(9);
        for (const tile of tiles)
            expect(tile).toMatch(/<svg[^>]*aria-hidden="true"[\s\S]*class="pv-price" d="M\d/);
        expect(main).not.toMatch(/NaN|undefined/);
    });

    it('a search narrows the built-in ones too, and hides them when none fits', async () => {
        const tiles = async (path: string) => {
            stub({ items: [], nextCursor: null });
            const { main, shown } = await page(Library, path);
            expect(/Bấm một chỉ báo để mở|Pick an indicator/.test(shown)).toBe(
                main.includes('class="tile"'),
            );
            return [...main.matchAll(/#indicator=([^"]*)"/g)].map((m) => m[1]);
        };
        expect(await tiles('/library?q=bollinger')).toEqual(['bbands']);
        // Bỏ dấu, và tìm được cả theo tên nhóm.
        expect(await tiles('/library?q=khoi+luong')).toEqual(['volumeMa']);
        // Tên người giao dịch hay gõ, ở cả hai ngôn ngữ.
        const averages = 'sma:20,sma:50';
        for (const path of ['/library', '/en/library']) {
            for (const q of ['sma', 'SMA+20', 'ma20', 'đường+trung+bình+động'])
                expect(await tiles(`${path}?q=${q}`), q).toEqual([averages]);
            expect(await tiles(`${path}?q=ma`)).toContain(averages);
            expect(await tiles(`${path}?q=donchian`)).toEqual(['donchian']);
            expect(await tiles(`${path}?q=volume`)).toEqual(['volumeMa']);
            expect(await tiles(`${path}?q=bollinger+bands`)).toEqual(['bbands']);
        }
        expect(await tiles('/library?category=MOMENTUM')).toEqual(['rsi', 'macd', 'stochastic']);
        expect(await tiles('/library?category=TREND&q=rsi')).toEqual([]);
        expect(await tiles('/library?signal=BUY')).toEqual([]);
        expect(await tiles('/library?after=5%3A2')).toEqual([]);
    });

    it('an empty community says how to share, an empty search says nothing was found', async () => {
        stub({ items: [], nextCursor: null });
        const all = await page(Library, '/library');
        expect(all.shown).toContain('Chưa ai chia sẻ chỉ báo nào.');
        expect(all.shown).not.toContain('Không tìm thấy');
        const none = await page(Library, '/library?q=khongco');
        expect(none.shown).toContain('Không tìm thấy chỉ báo nào.');
        expect(none.shown).not.toContain('Chưa ai chia sẻ');
        // Có ô khớp ở trên thì chỉ nói về phần cộng đồng.
        const some = await page(Library, '/library?q=rsi');
        expect(some.shown).toContain('Chưa có chỉ báo nào của cộng đồng khớp');
        expect(some.shown).not.toContain('Không tìm thấy');
    });

    it('a row names its category and credits the indicator it was made from', async () => {
        const minh = { handle: 'minh', displayName: 'Minh' };
        const locked = ref('base', { authorLocked: true });
        const items = [
            card({ derivedFrom: ref('rsi') }),
            card({ category: 'OTHER' }),
            card({ derivedFrom: ref('rsi', { state: 'REMOVED' }) }),
            card({ author: minh, derivedFrom: locked }),
        ];
        stub({ items, nextCursor: null });
        const { main } = await page(Library, '/library');
        const rows = main.split('<li class="lib-item">').slice(1);
        const text = rows.map((row) => row.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '));
        expect(text[0]).toContain('Động lượng Dựa trên Name of rsi của Anh (@anh)');
        expect(rows[0]!.match(/href="[^"]*"/g)).toHaveLength(3);
        expect(rows[1]).not.toContain('lib-more-facts');
        expect(text[2]).toContain('Dựa trên một chỉ báo đã bị gỡ');
        expect(text[2]).not.toContain('Name of rsi');
        // Tác giả bị khoá không còn trang.
        expect(text[3]).toContain('Name of base của @anh');
        expect(rows[3]).not.toContain('/u/anh');
    });

    it('a hidden formula is said in words', async () => {
        stub({ items: [card(), card({ visibility: 'PROTECTED' })], nextCursor: null });
        const { main } = await page(Library, '/library');
        const [open, hidden] = main.split('<li class="lib-item">').slice(1);
        expect(open).not.toContain('Ẩn công thức');
        expect(open).not.toContain('<svg');
        expect(hidden).toContain('Ẩn công thức');
        // Khoá chỉ để trang trí: chữ bên cạnh đã nói đủ.
        expect(hidden).toMatch(/<svg[^>]*aria-hidden="true"/);
    });

    it('sends the filters and marks searches noindex', async () => {
        stub({ items: [], nextCursor: null });
        const { html, shown } = await page(
            Library,
            '/en/library?q=%20du%20&category=TREND&sort=new&after=1%3A2',
            'en',
        );
        expect(calls).toEqual(['/api/v1/indicators?q=du&category=TREND&sort=new&after=1%3A2']);
        expect(html).toContain(NOINDEX);
        expect(html).toContain('value="du"');
        expect(shown).toContain('No indicators found');
        expect(DIACRITIC.test(shown)).toBe(false);
    });

    it('sorting by likes is a link that keeps the search and category', async () => {
        stub({ items: [card()], nextCursor: '5:2' });
        const { main, shown } = await page(
            Library,
            '/library?q=du&category=TREND&sort=liked&after=1%3A2',
        );
        expect(calls).toEqual(['/api/v1/indicators?q=du&category=TREND&sort=liked&after=1%3A2']);
        const sorts = /<nav[\s\S]*?<\/nav>/.exec(main)![0];
        expect(sorts).toContain('aria-label="Sắp xếp"');
        // Đổi cách xếp thì về trang đầu: `after` của cách xếp cũ không còn nghĩa.
        expect(sorts).toContain('href="/library?q=du&#38;category=TREND&#38;sort=popular"');
        expect(sorts).toContain('href="/library?q=du&#38;category=TREND&#38;sort=new"');
        expect(sorts).toMatch(/sort=liked"[^>]*aria-current="true"[^>]*>\s*Được thích nhiều/);
        expect(sorts.match(/aria-current/g)).toHaveLength(1);
        // Tìm lại thì vẫn xếp như đang xếp.
        expect(main).toMatch(/<input[^>]*type="hidden"[^>]*name="sort"[^>]*value="liked"/);
        expect(main).toContain('sort=liked&#38;after=5%3A2"');
        expect(shown).toContain('Dùng nhiều');
        stub({ items: [card()], nextCursor: null });
        const english = await page(Library, '/en/library', 'en');
        expect(english.main).toContain('href="/en/library?sort=liked"');
        expect(english.shown).toContain('Most liked');
        expect(DIACRITIC.test(english.main)).toBe(false);
    });

    it('the purpose filter keeps the search', async () => {
        stub({ items: [card()], nextCursor: '5:2' });
        const { main, shown } = await page(
            Library,
            '/library?q=du&category=TREND&signal=BUY&sort=new&after=1%3A2',
        );
        expect(calls).toEqual([
            '/api/v1/indicators?q=du&category=TREND&signal=BUY&sort=new&after=1%3A2',
        ]);
        // Mã của backend không hiện ra.
        expect(shown).not.toMatch(/FILTER|COLUMN|BUY|SELL/);
        // Cùng form với ô tìm, nên lọc theo nhãn vẫn giữ chữ đang tìm, loại và cách xếp.
        const form = /<form[\s\S]*?<\/form>/.exec(main)![0];
        expect(form).toMatch(/<select[^>]* name="signal" aria-label="Dùng để"/);
        expect(form).toMatch(/<option value="BUY" selected[^>]*>\s*Chiến lược/);
        expect(form).toContain('value="du"');
        // Đổi cách xếp và sang trang sau thì giữ nhãn.
        expect(main).toContain(
            'href="/library?q=du&#38;category=TREND&#38;signal=BUY&#38;sort=popular"',
        );
        expect(main).toContain('signal=BUY&#38;sort=new&#38;after=5%3A2"');
        const english = await page(Library, '/en/library?signal=FILTER', 'en');
        for (const label of ['Screening', 'Data table', 'Strategy'])
            expect(english.shown).toContain(label);
        expect(DIACRITIC.test(english.shown)).toBe(false);
    });

    it('a purpose that cannot be filtered by is dropped', async () => {
        for (const signal of ['SELL', 'x', 'constructor']) {
            stub({ items: [card()], nextCursor: null });
            await page(Library, `/library?signal=${signal}`);
            expect(calls).toEqual(['/api/v1/indicators?sort=popular']);
        }
    });

    it('a card links to its author', async () => {
        stub({ items: [card()], nextCursor: null });
        const { main, shown } = await page(Library, '/en/library', 'en');
        const item = /<li class="lib-item">[\s\S]*?<\/li>/.exec(main)![0];
        // Không cái nào nằm trong cái nào.
        expect(
            item.match(/<a [^>]*href="[^"]*"/g)?.map((a) => /href="([^"]*)"/.exec(a)![1]),
        ).toEqual(['/en/indicator/rsi_plus', '/en/u/anh']);
        expect(item).not.toMatch(/<a [^>]*>(?:(?!<\/a>)[\s\S])*<a /);
        // Handle luôn đứng cạnh tên: tên thì ai cũng đặt được.
        expect(shown.split(/Anh \(@anh\)/)).toHaveLength(2);
        stub(detail({ lineage: [ref('base')] }));
        const lineage = await page(Indicator, '/indicator/rsi_plus');
        expect(lineage.main).toMatch(/href="\/u\/anh"[^>]*>\s*@anh/);
    });

    it('the indicator page links to its author, and an author without a handle has no link', async () => {
        stub(detail());
        const linked = await page(Indicator, '/en/indicator/rsi_plus', 'en');
        expect(linked.main).toMatch(/<a [^>]*href="\/en\/u\/anh"[^>]*>\s*<bdi>\s*Anh\s*<\/bdi>/);
        for (const handle of ['', null, '../admin']) {
            const nobody = { handle, displayName: 'Anh' } as typeof author;
            stub(detail({ card: card({ author: nobody }) }));
            const one = await page(Indicator, '/indicator/rsi_plus');
            stub({ items: [card({ author: nobody })], nextCursor: null });
            const list = await page(Library, '/library');
            for (const { main, shown } of [one, list]) {
                expect(shown).toContain('Anh');
                expect(main).not.toContain('class="lib-author"');
                expect(shown).not.toContain('(@');
            }
        }
    });

    it('likes and users are both labelled in words', async () => {
        stub({ items: [card({ useCount: 1200, likeCount: 3456 })], nextCursor: null });
        const { shown } = await page(Library, '/library');
        expect(shown).toContain('1,200 người dùng');
        expect(shown).toContain('3,456 lượt thích');
        const english = await page(Library, '/en/library', 'en');
        expect(english.shown).toContain('Likes: 3,456');
    });

    it('drops unknown category and sort values', async () => {
        stub({ items: [], nextCursor: null });
        await page(Library, '/library?category=x&sort=y&q=');
        expect(calls).toEqual(['/api/v1/indicators?sort=popular']);
    });

    it('one character asks for two and does not call the backend', async () => {
        stub({});
        const { status, shown } = await page(Library, '/library?q=a');
        expect(status).toBe(200);
        expect(calls).toEqual([]);
        expect(shown).toContain('ít nhất 2 ký tự');
    });

    it('a backend error is a 503 with a message, not an empty list', async () => {
        stub({ code: 'X' }, 500);
        const { status, shown } = await page(Library, '/library');
        expect(status).toBe(503);
        expect(shown).toContain('500');
        expect(shown).not.toContain('Không tìm thấy');
    });

    it.each(['<html>', '{}'])('an unreadable list is a 503 with a message: %s', async (body) => {
        vi.stubGlobal('fetch', async () => new Response(body));
        const { status, shown } = await page(Library, '/library');
        expect(status).toBe(503);
        expect(shown).toContain('Máy chủ trả về lỗi 503.');
        expect(shown).not.toContain('Không tìm thấy');
    });

    it('page escapes names and descriptions', async () => {
        stub({
            items: [card({ name: EVIL, summary: EVIL, author: { ...author, displayName: EVIL } })],
            nextCursor: null,
        });
        const list = await page(Library, '/library');
        stub(detail({ card: card({ name: EVIL }), description: EVIL }));
        const one = await page(Indicator, '/indicator/rsi_plus');
        for (const { main } of [list, one]) {
            expect(main).toContain('&lt;img src=x onerror=alert(1)&gt;');
            expect(main).not.toContain('<img src=x');
        }
        // Trong `<head>` tên nằm trong thuộc tính: `<` vô hại ở đó, dấu nháy thì không.
        stub(detail({ card: card({ name: `"${EVIL}`, summary: `"${EVIL}` }) }));
        const head = await page(Indicator, '/indicator/rsi_plus');
        expect(head.html).not.toContain(`""<img`);
        expect(head.html).not.toContain(`content=""<`);
        expect(head.html).toMatch(/content="&#34;<img[^"]*"/);
    });
});

// Tên chứa ký tự đảo chiều không được lật phần handle đứng sau nó.
describe('names are isolated', () => {
    const spoof = 'MERIX Official\u202e';
    const by = { handle: 'anh', displayName: spoof };
    const isolated = `<bdi>${spoof}</bdi>`;

    it('on the card, the indicator page and the lineage', async () => {
        const base = ref('rsi', { author: by, name: spoof });
        stub({ items: [card({ author: by })], nextCursor: null });
        const list = await page(Library, '/library');
        expect(list.main.split(isolated)).toHaveLength(2);
        stub(detail({ card: card({ author: by, name: spoof }), lineage: [base] }));
        const one = await page(Indicator, '/indicator/rsi_plus');
        // Tiêu đề, tác giả, tên trong phả hệ.
        expect(one.main.split(isolated)).toHaveLength(4);
        expect(one.shown).toContain('(@anh)');
    });
});

describe('/indicator/[slug]', () => {
    it('an empty title falls back to the name, and kinds are words', async () => {
        const data = detail();
        data.selected.inputs = [
            { name: 'do_dai', type: { kind: 'int' }, defaultValue: 2, title: '  ' },
            { name: 'nguon', type: { kind: 'series' }, defaultValue: 'close' },
        ];
        stub(data);
        const { shown, html } = await page(Indicator, '/indicator/rsi_plus');
        expect(shown).toContain('do_dai Số nguyên');
        expect(shown).toContain('nguon Chuỗi giá');
        expect(html).toMatch(/<pre[^>]*role="region"/);
        expect(html).toContain('<caption class="sr-only">Tham số</caption>');
    });

    it('default values and bounds are words and local numbers, as on the chart', async () => {
        const data = detail();
        data.selected.inputs = [
            { name: 'nguon', type: { kind: 'series' }, defaultValue: 'close' },
            { name: 'bat', type: { kind: 'bool' }, defaultValue: true },
            { name: 'tat', type: { kind: 'bool' }, defaultValue: false },
            {
                name: 'he_so',
                type: { kind: 'number' },
                defaultValue: 0.5,
                min: -1.25,
                max: 1000,
            },
            { name: 'nho', type: { kind: 'number' }, defaultValue: 0.0001 },
            // Chữ của tác giả thì giữ nguyên, dù trùng tên một dãy giá.
            { name: 'nhan', type: { kind: 'string' }, defaultValue: 'close' },
            { name: 'la', type: { kind: 'int' }, defaultValue: null },
        ];
        stub(data);
        const { shown } = await page(Indicator, '/indicator/rsi_plus');
        for (const text of [
            'nguon Chuỗi giá Giá đóng cửa – –',
            'bat Đúng/sai Đúng – –',
            'tat Đúng/sai Sai – –',
            'he_so Số thực 0.5 −1.25 1,000',
            'nho Số thực 0.0001 – –',
            'nhan Chữ close – –',
            'la Số nguyên – – –',
        ])
            expect(shown).toContain(text);
        const english = await page(Indicator, '/en/indicator/rsi_plus', 'en');
        for (const text of ['Closing price', 'Yes/no Yes', 'Yes/no No', '0.5 −1.25 1,000'])
            expect(english.shown).toContain(text);
    });

    it('the category has the name it has on the publish form', async () => {
        stub(detail());
        const { shown } = await page(Indicator, '/indicator/rsi_plus');
        expect(shown).toContain(editorT('vi')('publish.category.MOMENTUM'));
        for (const category of CATEGORIES)
            expect(categoryName(usePageTranslations('vi'), category)).toBe(
                editorT('vi')(`publish.category.${category}`),
            );
    });

    it('keeps a backend 4xx status', async () => {
        stub({ code: 'RATE_LIMITED' }, 429);
        expect((await page(Indicator, '/indicator/rsi_plus')).status).toBe(429);
    });

    it('a search the backend finds too short says so', async () => {
        stub({ code: 'BAD_REQUEST' }, 400);
        const { status, shown } = await page(Library, '/library?q=%25%25');
        expect(status).toBe(400);
        expect(shown).toContain('ít nhất 2 ký tự');
        expect(shown).not.toContain('không hợp lệ');
    });

    it('shows description, parameters, source, versions and the chart links', async () => {
        stub(detail());
        const { status, html, shown } = await page(Indicator, '/indicator/rsi_plus?version=1.1.0');
        expect(status).toBe(200);
        expect(calls).toEqual(['/api/v1/indicators/rsi_plus?version=1.1.0']);
        expect(html).toContain('Line one\nLine two');
        expect(html).toContain('href="/asset/VNINDEX#add=11"');
        expect(html).toContain('href="/asset/VNINDEX#fork=11"');
        expect(html).toContain('href="/indicator/rsi_plus?version=1.0.0"');
        expect(html).toMatch(/<pre[^>]*>indicator\(&quot;x&quot;\)\nplot\(close\)<\/pre>/);
        for (const text of ['Length', 'Số nguyên', '14', 'newer']) expect(shown).toContain(text);
    });

    it('an indicator that screens has its labels and a scan link, of the version shown', async () => {
        const data = detail({ card: card({ signals: [] }) });
        for (const [signals, linked] of [
            [['FILTER'], true],
            [['COLUMN'], true],
            [['BUY', 'SELL'], false],
        ] as const) {
            data.selected.signals = [...signals];
            stub(data);
            const { html } = await page(Indicator, '/indicator/rsi_plus');
            expect(html).toMatch(/class="lib-signal"/);
            expect(html.includes('href="/scan#scan=11"')).toBe(linked);
        }
        data.selected.signals = ['FILTER'];
        stub(data);
        expect((await page(Indicator, '/indicator/rsi_plus')).shown).toContain(
            'Lọc mã bằng chỉ báo này',
        );
        const english = await page(Indicator, '/en/indicator/rsi_plus', 'en');
        expect(english.html).toContain('href="/en/scan#scan=11"');
        expect(DIACRITIC.test(english.shown)).toBe(false);
    });

    it('an indicator that only draws has no scan link', async () => {
        // Nhãn trên thẻ là của bản mới nhất; bản đang xem thì không có gì.
        stub(detail({ card: card({ signals: ['FILTER'] }) }));
        const { html, main } = await page(Indicator, '/indicator/rsi_plus?version=1.1.0');
        expect(html).not.toContain('#scan=');
        expect(main).not.toContain('lib-signal');
        expect(html).toContain('#add=11');
    });

    it('is English on /en and keeps the prefix on its links', async () => {
        stub(detail());
        const { html, shown } = await page(Indicator, '/en/indicator/rsi_plus', 'en');
        expect(html).toContain('href="/en/asset/VNINDEX#add=11"');
        expect(DIACRITIC.test(shown)).toBe(false);
        expect(html).not.toContain('undefined');
    });

    it('a protected page has no source block and no fork link', async () => {
        // Câu trả lời sai: bản ẩn mà vẫn kèm mã, và thẻ (bản mới nhất) thì mở.
        const data = detail({ lineage: [ref('base')] });
        Object.assign(data.selected, {
            visibility: 'PROTECTED',
            runsOnServer: true,
            source: 'bimat_4821 = 0.7391',
        });
        stub(data);
        const { html, main, shown } = await page(Indicator, '/indicator/rsi_plus?version=1.1.0');
        expect(calls).toEqual(['/api/v1/indicators/rsi_plus?version=1.1.0']);
        expect(html).not.toContain('bimat_4821');
        expect(html).not.toContain('0.7391');
        expect(html).not.toContain('#fork=');
        expect(main).not.toContain('ind-source');
        expect(html).toContain('href="/asset/VNINDEX#add=11"');
        for (const text of [
            'Tác giả giữ kín công thức này',
            'chỉ gửi về kết quả.',
            'Gọi trong công thức của bạn',
            'Length',
            'Name of base',
            'newer',
        ])
            expect(shown).toContain(text);
        const head = /<p class="lib-meta">[\s\S]*?<\/p>/.exec(main)![0];
        expect(head).toContain('Ẩn công thức');
        expect(head).not.toContain('Mã nguồn mở');
    });

    it('a version without a level counts as hidden', async () => {
        const data = detail();
        Reflect.deleteProperty(data.selected, 'visibility');
        Reflect.deleteProperty(data.versions[0]!, 'visibility');
        stub(data);
        const { html, shown } = await page(Indicator, '/indicator/rsi_plus');
        expect(html).not.toContain('plot(close)');
        expect(html).not.toContain('#fork=');
        expect(shown).toContain('Tác giả giữ kín công thức này');
        // Ở đầu trang và ở dòng của phiên bản đó.
        expect(shown.split('Ẩn công thức')).toHaveLength(3);
    });

    it('an open version keeps its source when the latest one is hidden', async () => {
        stub(detail({ card: card({ visibility: 'PROTECTED' }) }));
        const { html, main, shown } = await page(Indicator, '/indicator/rsi_plus?version=1.1.0');
        expect(html).toContain('plot(close)');
        expect(html).toContain('#fork=11');
        expect(main).not.toContain('import rsi_plus@');
        expect(shown).not.toContain('Tác giả giữ kín');
        expect(shown).not.toContain('Ẩn công thức');
    });

    it('the import line names the selected version', async () => {
        const data = detail();
        Object.assign(data.selected, {
            versionId: 10,
            version: '1.0.0',
            visibility: 'PROTECTED',
            source: null,
        });
        stub(data);
        const { main } = await page(Indicator, '/indicator/rsi_plus?version=1.0.0');
        expect(main).toMatch(/<pre[^>]*>import rsi_plus@1\.0\.0 as rsi_plus<\/pre>/);
    });

    it('each version shows its level', async () => {
        const data = detail();
        data.versions[0]!.visibility = 'PROTECTED';
        stub(data);
        const { main } = await page(Indicator, '/indicator/rsi_plus');
        const list = /<ul class="ind-versions">[\s\S]*?<\/ul>/.exec(main)![0];
        const [newer, older] = list.split('</li>');
        expect(newer).toContain('Ẩn công thức');
        expect(newer).not.toContain('Mã nguồn mở');
        expect(older).toContain('Mã nguồn mở');
        expect(older).not.toContain('Ẩn công thức');
    });

    it('an open version that calls a hidden one says it runs on the server', async () => {
        const line = 'gọi một chỉ báo ẩn nên được tính trên máy chủ';
        stub(detail());
        expect((await page(Indicator, '/indicator/rsi_plus')).shown).not.toContain(line);
        const data = detail();
        data.selected.runsOnServer = true;
        stub(data);
        const { shown } = await page(Indicator, '/indicator/rsi_plus');
        expect(shown).toContain(line);
        expect(shown).toContain('plot(close)');
    });

    it('an unlisted indicator says so and is noindex', async () => {
        stub(detail({ state: 'UNLISTED' }));
        const { status, html, shown } = await page(Indicator, '/indicator/rsi_plus');
        expect(status).toBe(200);
        expect(shown).toContain('Tác giả đã gỡ khỏi thư viện');
        expect(html).toContain(NOINDEX);
    });

    it('a removed indicator is a 410', async () => {
        stub({ code: 'INDICATOR_REMOVED' }, 404);
        const { status, shown } = await page(Indicator, '/indicator/rsi_plus');
        expect(status).toBe(410);
        expect(shown).toContain('Chỉ báo này đã bị gỡ khỏi MERIX.');
    });

    it('a missing indicator is a 404', async () => {
        stub({ code: 'INDICATOR_NOT_FOUND' }, 404);
        expect((await page(Indicator, '/indicator/khong_co_that')).status).toBe(404);
    });

    it.each(['/indicator/RSI', '/indicator/rsi_plus?version=1.2', '/indicator/a%2Fb'])(
        '%s is a 404 without a backend call',
        async (path) => {
            stub(detail());
            expect((await page(Indicator, path)).status).toBe(404);
            expect(calls).toEqual([]);
        },
    );

    it('a backend error is a 503', async () => {
        stub({ code: 'X' }, 500);
        const { status, shown } = await page(Indicator, '/indicator/rsi_plus');
        expect(status).toBe(503);
        expect(shown).toContain('500');
    });

    it('an unreadable answer is a 503 with a message', async () => {
        vi.stubGlobal('fetch', async () => new Response('<html>'));
        const { status, shown } = await page(Indicator, '/indicator/rsi_plus');
        expect(status).toBe(503);
        expect(shown).toContain('Máy chủ trả về lỗi 503.');
    });
});

describe('lineage', () => {
    const render = async (data: IndicatorDetail) => {
        const container = await AstroContainer.create();
        const html = await container.renderToString(LineageTrail, {
            props: { detail: data },
            locals: { theme: 'dark', locale: 'vi', user: null, profile: null },
        });
        return {
            html,
            shown: html
                .replace(/<[^>]*>/g, ' ')
                .replace(/\s+/g, ' ')
                .trim(),
        };
    };

    it('lineage shows base, imports, importers and forks', async () => {
        const data = detail({
            lineage: [ref('base')],
            importedBy: [ref('user_of_it')],
            importedByCount: 25,
            forks: [ref('forked')],
            forkCount: 1,
        });
        data.selected.imports = [{ ...ref('dep'), alias: 'd', relation: 'EXTEND' }];
        const { html, shown } = await render(data);
        for (const slug of ['base', 'dep', 'user_of_it', 'forked'])
            expect(html).toContain(`href="/indicator/${slug}?version=1.0.0"`);
        for (const text of [
            'Dựa trên',
            'Đang gọi',
            'extend d',
            'Đang được gọi bởi (25)',
            'Các bản sửa (1)',
        ])
            expect(shown).toContain(text);
    });

    it('an empty part is left out, and with all four empty so is the section', async () => {
        const { shown } = await render(detail({ forks: [ref('forked')], forkCount: 1 }));
        expect(shown).toMatch(/^Nguồn gốc Các bản sửa \(1\) Name of forked/);
        expect((await render(detail())).shown).toBe('');
        // Có bản sửa mà không bản nào kể tên được: vẫn nói con số.
        expect((await render(detail({ forkCount: 3 }))).shown).toContain('Các bản sửa (3)');
    });

    it('a removed ancestor shows as removed without its name', async () => {
        const gone = ref('secret_slug', { state: 'REMOVED', name: 'Secret name' });
        const { html, shown } = await render(detail({ lineage: [gone] }));
        expect(shown).toContain('Chỉ báo đã bị gỡ');
        expect(html).not.toContain('secret_slug');
        expect(shown).not.toContain('Secret name');
    });

    // Cả hai trang đó trả 410 và 404: liên kết tới chúng là liên kết hỏng.
    it('an indicator of a locked author is named without links', async () => {
        // Backend gửi handle ở chỗ tên của người bị khoá.
        const author = { handle: 'anh', displayName: 'anh' };
        const base = ref('base', { author, authorLocked: true });
        const { html, shown } = await render(detail({ lineage: [base] }));
        expect(shown).toContain('Name of base 1.0.0 @anh');
        expect(html).not.toContain('<a');
    });
});
