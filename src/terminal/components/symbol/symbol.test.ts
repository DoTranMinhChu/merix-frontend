// @vitest-environment happy-dom
import { createEffect, createRoot, createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { M0Forecasts } from '@core/api/m0';
import { useTranslations } from '@core/i18n';
import { ABSTAIN, forecasts, NO_SIGNAL, SIGNAL } from '@modules/forecast/fixture';
import { factsHtml, headingText } from './facts';
import { INDEX, STOCK } from './fixture';
import { createLoader, createSymbolAbout, stoppedOn } from './overview';
import { forecastHtml, newsHtml, peersHtml, sessionsHtml } from './panels';

const t = useTranslations('vi');
const text = (html: string) =>
    html
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
const facts = (overview = STOCK, over = {}) =>
    factsHtml(t, { overview, marketDate: '2026-12-30', stopped: null, ...over });

describe('dãy số', () => {
    it('cổ phiếu: thay đổi, tham chiếu, trần, sàn, giá trị, khối ngoại, 52 tuần', () => {
        expect(text(facts())).toBe(
            'FPT 44.60 −1.76% Thay đổi −0.80 Tham chiếu 45.40 Trần 48.55 Sàn 42.25 Giá trị 171.9 tỷ ' +
                'Khối ngoại ròng Ngoại ròng −7.0 tỷ 52 tuần 43.06 – 95.28',
        );
        expect(headingText(STOCK)).toBe('FPT, Công ty Cổ phần FPT, 44.60, −1.76%');
    });
    it('chỉ số: không trần, sàn, khối ngoại, giá trị; giữ đơn vị điểm; tiêu đề không nhắc mã', () => {
        expect(text(facts(INDEX))).toBe(
            'VNINDEX 1,574.46 +0.28% Thay đổi +4.46 Tham chiếu 1,570.00 52 tuần 1,100.50 – 1,700.00',
        );
        expect(headingText(INDEX)).toBe('VN-Index, 1,574.46, +0.28%');
    });
    it('khối ngoại của phiên trước thì nhãn nói ngày của nó', () => {
        const quote = { ...STOCK.quote!, foreignDate: '2026-12-29' };
        expect(text(facts({ ...STOCK, quote }))).toContain('Khối ngoại ròng (29/12)');
    });
    it('giá trần có chữ cho người đọc màn hình, không chỉ có màu', () => {
        const quote = { ...STOCK.quote!, tone: 'CEILING' as const };
        expect(facts({ ...STOCK, quote })).toContain('<span class="sr-only"> giá trần</span>');
    });
    it('giá cũ hơn phiên của thị trường: nói phiên nào; đã thôi giao dịch: nói giá cuối ngày nào', () => {
        expect(text(facts(STOCK, { marketDate: '2026-12-31' }))).toContain(
            '−1.76% Phiên 30/12/2026',
        );
        const stopped = stoppedOn(STOCK, '2027-06-01');
        expect(stopped).toBe('2026-12-30');
        const shown = text(facts(STOCK, { marketDate: '2027-06-01', stopped }));
        expect(shown).toContain('Giá gần nhất: ngày 30/12/2026. Mã này không còn giao dịch');
        expect(shown).not.toContain('Phiên');
        // Không biết phiên của thị trường thì không kết luận.
        expect(stoppedOn(STOCK, null)).toBeNull();
    });
    it('con số chưa có căn cứ thì nhãn nói là thử nghiệm', () => {
        vi.useFakeTimers({ now: new Date('2026-12-30T12:00:00Z'), toFake: ['Date'] });
        const trial = { forecast: forecasts() };
        expect(text(facts(STOCK, trial))).toMatch(/Tăng 1 tuần tới \(thử nghiệm\) 47%$/);
        expect(
            text(
                factsHtml(useTranslations('en'), {
                    overview: STOCK,
                    marketDate: null,
                    stopped: null,
                    ...trial,
                }),
            ),
        ).toMatch(/Up within 1 week \(experimental\) 47%$/);
        expect(facts(STOCK, { forecast: forecasts(NO_SIGNAL) })).toMatch(
            /Tăng 1 tuần tới<\/dt><dd class="ok">49%/,
        );
        expect(facts(STOCK, { forecast: forecasts(SIGNAL) })).toMatch(
            /Tăng 1 tuần tới<\/dt><dd class="sig hot">72%/,
        );
        expect(facts(STOCK, { forecast: forecasts(ABSTAIN) })).not.toContain('f-up');
        // Sáng hôm sau, đã mở cửa mà chưa có lượt phát mới: số cũ kèm ngày của nó, không còn là tín hiệu.
        vi.setSystemTime(new Date('2026-12-31T03:00:00Z'));
        expect(facts(STOCK, { forecast: forecasts(SIGNAL) })).toMatch(
            /Tăng 1 tuần từ 30\/12 \(thử nghiệm\)<\/dt><dd>72%/,
        );
        vi.useRealTimers();
    });
    it('phiên đầu tiên của một mã: không có tham chiếu và mức thay đổi nào để nói', () => {
        const quote = {
            ...STOCK.quote!,
            reference: 44600,
            ceiling: null,
            floor: null,
            tone: 'FLAT' as const,
            changePct: 0,
        };
        const first = { ...STOCK, quote, sessions: STOCK.sessions.slice(0, 1) };
        expect(text(facts(first))).toMatch(/^FPT 44\.60 Thay đổi – Tham chiếu – Giá trị/);
        expect(headingText(first)).toBe('FPT, Công ty Cổ phần FPT, 44.60');
    });
    it('chưa có giá nào', () => {
        expect(text(facts({ ...STOCK, quote: null }))).toBe('Mã này không có dữ liệu giá.');
    });
});

describe('các ngăn', () => {
    it('phiên gần đây bắt đầu từ phiên trước phiên mới nhất; cột tự doanh chỉ khi có số', () => {
        const html = sessionsHtml(t, STOCK);
        expect(html.match(/<tr><th/g)).toHaveLength(3);
        expect(text(html)).not.toContain('30/12');
        expect(text(html)).toContain('29/12 45.40 +1.34% 164.2 +11.9');
        expect(text(html)).not.toContain('Tự doanh');
        const sessions = STOCK.sessions.map((s, i) => ({ ...s, propNetVnd: i ? 0 : -2e9 }));
        expect(text(sessionsHtml(t, { ...STOCK, sessions }))).toContain('Tự doanh');
    });
    it('phiên khác năm với phiên mới nhất thì viết đủ ngày', () => {
        const [last, ...rest] = STOCK.sessions;
        const sessions = [last!, rest[0]!, { ...rest[1]!, date: '2025-09-04' }];
        const html = text(sessionsHtml(t, { ...STOCK, sessions }));
        expect(html).toContain(' 29/12 ');
        expect(html).toContain(' 04/09/2025 ');
    });
    it('chỉ số: khối lượng thay cho giá trị và khối ngoại', () => {
        expect(text(sessionsHtml(t, INDEX))).toContain('Ngày Đóng cửa Thay đổi Khối lượng');
    });
    it('tin: chữ được thoát, chỉ địa chỉ http(s), giờ Việt Nam', () => {
        const html = newsHtml(t, STOCK, new Date('2026-12-31T00:00:00Z'));
        expect(html).toContain('FPT &lt;ký&gt; hợp đồng');
        expect(html).toContain('cafef.vn · 14:20 30/12<');
        expect(html).toContain('rel="noopener noreferrer"');
        expect(html).not.toContain('javascript:');
        expect(newsHtml(t, STOCK, new Date('2027-01-02T00:00:00Z'))).toContain('30/12/2026<');
        expect(text(newsHtml(t, INDEX))).toBe(
            'Chưa có tin nào gắn với VN-Index trong 12 tháng qua.',
        );
    });
    it('cùng ngành: bỏ chính mã đang xem', () => {
        const item = { symbol: 'CMG', name: 'CMC', tone: 'UP', changePct: 1, monthPct: -2 };
        const board = {
            sectors: [{ code: '9500', name: 'Công nghệ Thông tin' }],
            items: [item, STOCK],
        };
        const html = peersHtml(t, board as never, 'FPT', '9500');
        expect(html).toContain('href="/asset/CMG"');
        expect(html).not.toContain('/asset/FPT');
        // Tên ngắn như ở trang Thị trường; tên đủ còn ở `title` và tên đọc lên.
        expect(html).toContain(
            'title="Công nghệ Thông tin" aria-label="Công nghệ Thông tin">Công nghệ</th>',
        );
        expect(text(peersHtml(t, { ...board, items: [STOCK] } as never, 'FPT', '9500'))).toContain(
            'Không có mã cùng ngành',
        );
    });
    it('chưa có dự báo: lý do khác nhau khi mã còn giá, và lỗi mạng không bao giờ là "không có dự báo"', () => {
        const show = (error: string, stopped: string | null = null, overview = STOCK) =>
            text(forecastHtml(t, undefined, error, { overview, stopped }));
        expect(show('FORECAST_NOT_READY')).toMatch(/^Chưa có dự báo cho mã này\. Dự báo được phát/);
        expect(show('FORECAST_NOT_READY', null, INDEX)).toMatch(/^Chưa có dự báo cho mã này\./);
        expect(show('FORECAST_NOT_READY', null, { ...INDEX, symbol: 'UPCOMINDEX' })).toBe(
            'MERIX chỉ dự báo cho từng cổ phiếu và cho VN-Index.',
        );
        expect(show('FORECAST_NOT_READY', '2022-05-31')).toBe(
            'Không có dự báo cho mã này: mã không có giá ở các phiên gần đây.',
        );
        expect(show('BACKEND_UNREACHABLE')).toMatch(/^Không lấy được dự báo\. .* Thử lại$/);
    });
});

describe('trang để mở qua lượt phát sáng', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });
    const at = (time: string) => vi.setSystemTime(new Date(time));
    /** Mở trang với dự báo của phiên 30/12, máy chủ trả `latest`. */
    function setup(
        opened: string,
        latest: () => unknown,
        forecast: M0Forecasts | null = forecasts(SIGNAL),
    ) {
        vi.useFakeTimers({ toFake: ['Date'] });
        at(opened);
        const fetched = vi.fn(async () => {
            const body = latest();
            return Response.json(body ?? { code: 'FORECAST_NOT_READY' }, {
                status: body ? 200 : 404,
            });
        });
        vi.stubGlobal('fetch', fetched);
        const seed = { overview: STOCK, forecast, marketDate: '2026-12-30' };
        /** Dãy số mỗi lần nó được vẽ lại, như `page.ts` làm. */
        const drawn: string[] = [];
        const about = createRoot(() => {
            const about = createSymbolAbout(
                () => 'FPT',
                { overview: () => true, forecast: () => true },
                seed,
            );
            createEffect(() => drawn.push(facts(STOCK, { forecast: about.forecast.current() })));
            return about;
        });
        const check = async (time: string) => {
            at(time);
            about.checkForecast();
            await new Promise((r) => setTimeout(r));
        };
        return { about, fetched, check, drawn };
    }
    it('mở lúc 08:30, phát lúc 08:41: có dự báo mới ở lượt hỏi kế tiếp, rồi thôi hỏi', async () => {
        const next = forecasts(SIGNAL, {
            originSession: '2026-12-30',
            forecastSession: '2026-12-31',
            staleFrom: '2027-01-04T02:00:00Z',
        });
        const { about, fetched, check } = setup('2026-12-31T01:30:00Z', () => next);
        await check('2026-12-31T01:35:00Z');
        expect(fetched).not.toHaveBeenCalled();
        await check('2026-12-31T01:50:00Z');
        expect(about.forecast.data()?.forecastSession).toBe('2026-12-31');
        await check('2026-12-31T03:00:00Z');
        expect(fetched).toHaveBeenCalledOnce();
    });
    it('mở từ hôm qua, 09:05 chưa phát: số cũ được vẽ lại kèm ngày, hỏi năm phút một lần', async () => {
        const { about, fetched, check } = setup('2026-12-30T10:00:00Z', () => forecasts(SIGNAL));
        const before = about.forecast.data();
        await check('2026-12-31T02:05:00Z');
        expect(about.forecast.data()).not.toBe(before);
        expect(facts(STOCK, { forecast: about.forecast.data() })).toContain('1 tuần từ 30/12');
        await check('2026-12-31T02:07:00Z');
        expect(fetched).toHaveBeenCalledOnce();
        await check('2026-12-31T02:10:00Z');
        expect(fetched).toHaveBeenCalledTimes(2);
        await check('2027-01-02T03:00:00Z');
        expect(fetched).toHaveBeenCalledTimes(2);
    });
    it('máy chủ hỏng lúc 09:00: số cũ vẫn thôi là tín hiệu và có ngày', async () => {
        const { check, drawn } = setup('2026-12-31T01:30:00Z', () => null);
        expect(drawn.at(-1)).toContain('class="sig hot"');
        await check('2026-12-31T02:00:00Z');
        expect(drawn.at(-1)).toContain('1 tuần từ 30/12');
        expect(drawn.at(-1)).not.toContain('sig hot');
    });
    it('cuối tuần: tuổi vẫn được tính lại, không hỏi máy chủ', async () => {
        const { fetched, check, drawn } = setup(
            '2027-01-01T03:00:00Z',
            () => null,
            forecasts(SIGNAL, { staleFrom: '2027-01-01T02:00:00Z' }),
        );
        await check('2027-01-01T03:01:00Z');
        const before = drawn.length;
        await check('2027-01-02T03:00:00Z');
        expect(drawn).toHaveLength(before + 1);
        expect(fetched).not.toHaveBeenCalled();
    });
    it('mở trước lượt phát đầu tiên: hỏi trong giờ phát tới khi có', async () => {
        let latest: unknown = null;
        const { about, fetched, check } = setup('2027-01-04T01:30:00Z', () => latest, null);
        await check('2027-01-04T01:35:00Z');
        expect(fetched).toHaveBeenCalledOnce(); // Lượt tải khi mở trang.
        await check('2027-01-04T01:40:00Z');
        expect(fetched).toHaveBeenCalledTimes(2);
        latest = forecasts(SIGNAL, { staleFrom: '2027-01-05T02:00:00Z' });
        await check('2027-01-04T01:45:00Z');
        expect(about.forecast.data()).toBeDefined();
        await check('2027-01-04T01:50:00Z');
        expect(fetched).toHaveBeenCalledTimes(3);
    });
});

describe('createLoader', () => {
    afterEach(() => vi.unstubAllGlobals());
    /** Backend trả lời theo lệnh của ca. */
    function setup(seed?: { key: string; value: string }) {
        const asked: { key: string; answer(ok: boolean): Promise<void> }[] = [];
        vi.stubGlobal('fetch', (url: string) => {
            const key = new URL(url, 'http://x').searchParams.get('symbol')!;
            return new Promise((resolve) =>
                asked.push({
                    key,
                    answer: async (ok) => {
                        resolve(
                            ok
                                ? Response.json({ of: key })
                                : Response.json({ code: 'TIMEOUT' }, { status: 504 }),
                        );
                        await new Promise((r) => setTimeout(r));
                    },
                }),
            );
        });
        return createRoot(() => {
            const [key, setKey] = createSignal<string | null>('FPT');
            const loader = createLoader<unknown>(key, (symbol) => ({ symbol }), seed);
            return { asked, setKey, loader };
        });
    }
    it('câu trả lời muộn của mã cũ không thay mã mới; trong lúc tải vẫn giữ bản cũ để làm mờ', async () => {
        const { asked, setKey, loader } = setup({ key: 'FPT', value: 'seed' });
        expect(asked).toHaveLength(0);
        setKey('VCB');
        setKey('HPG');
        expect(asked.map((a) => a.key)).toEqual(['VCB', 'HPG']);
        expect([loader.loading(), loader.data(), loader.current()]).toEqual([
            true,
            'seed',
            undefined,
        ]);
        await asked[1]!.answer(true);
        await asked[0]!.answer(true);
        expect(loader.current()).toEqual({ of: 'HPG' });
        expect(loader.loading()).toBe(false);
    });
    it('hỏng thì báo lỗi, thử lại thì tải lại; nạp lại nền mà hỏng thì giữ số đang có', async () => {
        const { asked, loader } = setup();
        await asked[0]!.answer(false);
        expect([loader.error(), loader.loading()]).toEqual(['TIMEOUT', false]);
        loader.reload();
        expect([loader.error(), loader.loading()]).toEqual([undefined, true]);
        await asked[1]!.answer(true);
        loader.reload();
        await asked[2]!.answer(false);
        expect([loader.error(), loader.current()]).toEqual([undefined, { of: 'FPT' }]);
    });
});
