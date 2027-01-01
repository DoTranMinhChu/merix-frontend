/** Ngăn dự báo và câu dưới bảng giá: con số nói đúng việc của nó, ở mọi trạng thái và mọi tuổi. */
import { describe, expect, it } from 'vitest';
import { awaited, type M0Forecast, type M0State } from '@core/api/m0';
import { formatProbabilityInt } from '@core/i18n/format';
import { m0Catalog } from '@core/i18n/m0';
import { boardItem, marketBoard } from '../workspace/board/fixture';
import { ABSTAIN, cell, forecasts, NO_SIGNAL, SIGNAL } from './fixture';
import { boardForecast, forecastPanelHtml, parts } from './m0View';

/** 10:00 ngày 30/12/2026, thứ Tư, giờ Việt Nam: thị trường đang mở. */
const NOW = Date.parse('2026-12-30T03:00:00Z');
const text = (html: string) =>
    html
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
const panel = (f = forecasts(), now = NOW) => forecastPanelHtml('vi', f, now);
/** Lớp của các ô khả năng tăng, theo thứ tự dòng. */
const classes = (html: string) =>
    [...html.matchAll(/<\/th><td(?: class="([^"]*)")?>/g)].map((m) => m[1] ?? '');

it('three parts add up to one hundred', () => {
    for (let up = 0; up <= 1; up += 0.0137)
        for (let flat = 0; flat <= 1 - up; flat += 0.0213) {
            const split = parts({ up, flat });
            expect(split.reduce((a, b) => a + b)).toBe(100);
            expect(Math.min(...split)).toBeGreaterThanOrEqual(0);
            // Phần tăng là con số mà bảng giá viết.
            expect(`${split[0]}%`).toBe(formatProbabilityInt(up));
        }
    expect(text(panel(forecasts({ up: 0.475, flat: 0.065 })))).toContain('1 tuần 48% 7% 45%');
});

it('an unvalidated cell never shows a signal', () => {
    // Cả khi backend lỡ gửi khoảng tin cậy hay một mức nền từ 70%.
    const html = panel(forecasts({ up: 0.8, flat: 0.1, low: null, high: null }));
    expect(classes(html)).toEqual(['', '', '', '']);
    expect(text(html)).toContain('Thử nghiệm. Mức nền, chưa kiểm chứng: tỉ lệ tăng trung bình');
    expect(html.match(/hử nghiệm/g)).toHaveLength(1);
    expect(html).not.toMatch(/<small>|màu xanh|data-mixed/);
    const failed = {
        evidence: {
            stage0: 'NOT_PASSED',
            deltaBrier: -0.001,
            ciLow: -0.003,
            ciHigh: 0.001,
            period: '2015-2024',
        },
    };
    expect(text(panel(forecasts(failed)))).toContain('Khi chấm trên số liệu 2015–2024, mô hình');
});

it("yesterday's forecast is not shown as today's", () => {
    const fresh = text(panel());
    expect(fresh).toMatch(/^Phát lúc 08:41, trước phiên 30\/12\/2026\. Trong/);

    // 10:00 ngày 31/12 mà chưa có lượt phát của 31/12.
    const next = NOW + 24 * 3_600_000;
    const missed = panel(forecasts(SIGNAL), next);
    expect(text(missed)).toMatch(
        /^Hôm nay không phát dự báo\. Số dưới đây phát lúc 08:41, trước phiên 30\/12\/2026\./,
    );
    expect(classes(missed)).toEqual(['', '', '', '']);
    expect(text(missed)).toContain('Thử nghiệm. Dự báo đã cũ nên không còn được coi là tín hiệu.');
    expect(missed).not.toContain('<small>');

    // Trước 09:00 thì lượt của hôm nay còn có thể tới. Sau ngày ấy thì hôm nay không có gì đáng lẽ phải phát.
    expect(text(panel(undefined, Date.parse('2026-12-31T01:59:00Z')))).toMatch(/^Phát lúc/);
    expect(text(panel(undefined, Date.parse('2026-12-31T16:59:00Z')))).toMatch(/^Hôm nay/);
    const after = text(panel(undefined, Date.parse('2026-12-31T17:00:00Z')));
    expect(after).toMatch(/^Chưa có dự báo mới hơn\. Số dưới đây phát lúc 08:41/);
});

it('on a holiday the last forecast is still the newest one', () => {
    // Dự báo của 31/12; 1/1 nghỉ lễ rồi cuối tuần, nên phiên kế tiếp là thứ Hai 4/1.
    const f = forecasts(SIGNAL, { staleFrom: '2027-01-04T02:00:00Z' });
    for (const at of ['2027-01-01T01:00:00Z', '2027-01-01T03:00:00Z', '2027-01-02T05:00:00Z']) {
        expect(text(panel(f, Date.parse(at)))).toMatch(/^Phát lúc/);
        expect(classes(panel(f, Date.parse(at)))[0]).toBe('sig hot');
    }
    expect(text(panel(f, Date.parse('2027-01-04T02:00:00Z')))).toMatch(/^Hôm nay không phát/);
});

it('an open page asks for a newer forecast from 08:40 of the next session, never on a weekend', () => {
    const stale = '2026-12-31T02:00:00Z';
    const at = (time: string) => awaited(stale, Date.parse(time));
    expect(at('2026-12-31T01:39:00Z')).toBe(false);
    expect(at('2026-12-31T01:40:00Z')).toBe(true);
    expect(at('2026-12-31T09:00:00Z')).toBe(true);
    // 23:59 thứ Sáu và 00:00 thứ Bảy, giờ Việt Nam.
    expect(at('2027-01-01T16:59:00Z')).toBe(true);
    expect(at('2027-01-01T17:00:00Z')).toBe(false);
    // Chưa có lượt phát nào: chỉ trong giờ phát của ngày thường.
    const first = (time: string) => awaited(null, Date.parse(time));
    expect(['01:39', '01:40', '01:59', '02:00'].map((t) => first(`2027-01-04T${t}:00Z`))).toEqual([
        false,
        true,
        true,
        false,
    ]);
    expect(first('2027-01-03T01:45:00Z')).toBe(false);
});

it('T1 explains the overnight gap', () => {
    const html = panel();
    const [main, side] = html.split('<tbody>').slice(1).map(text);
    expect(main).toBe(
        'Từ giá mở cửa phiên 30/12 tới giá đóng cửa 1 phiên 47% 8% 45% 1 tuần 47% 8% 45% 1 tháng 47% 8% 45%',
    );
    expect(side).toMatch(
        /^So với giá đóng cửa phiên 29\/12 1 phiên 47% 8% 45% Gồm cả khoảng trống qua đêm, không mua kịp sau khi phiên mở\./,
    );
});

it('a passed T1 says where its edge is, and that high figures were too high', () => {
    const evidence = {
        stage0: 'PASSED',
        deltaBrier: 0.0075,
        ciLow: 0.0044,
        ciHigh: 0.0106,
        period: '2015-2024',
    };
    const said = (up: number) =>
        text(
            panel(
                forecasts((i) =>
                    i.target === 'T1' ? { ...SIGNAL, up, flat: 0, down: 1 - up, evidence } : {},
                ),
            ),
        );
    expect(said(0.74)).toContain('Chỗ đoán tốt hơn mức nền đến từ khoảng trống qua đêm');
    expect(said(0.74)).not.toContain('Gồm cả khoảng trống');
    expect(said(0.74)).toContain('trong 2015–2024, VN-Index chỉ tăng khoảng 61% số lần như vậy.');
    expect(said(0.69)).not.toContain('61% số lần');
});

it('a forecast above 70% is highlighted only in a passed cell', () => {
    const only =
        (at: M0Forecast['target'], over: Partial<M0Forecast>) =>
        (i: M0Forecast): Partial<M0Forecast> =>
            i.target === at ? over : {};
    expect(classes(panel(forecasts(only('T2', SIGNAL))))).toEqual([
        'sig hot',
        'sig hot',
        'sig hot',
        '',
    ]);
    // Đã kiểm chứng nhưng không khác mức nền; dưới 70%; và số so với giá đóng cửa.
    expect(classes(panel(forecasts(only('T2', { ...NO_SIGNAL, up: 0.75, flat: 0 }))))[0]).toBe(
        'ok',
    );
    expect(classes(panel(forecasts(only('T2', { ...SIGNAL, up: 0.69 }))))[0]).toBe('sig');
    expect(classes(panel(forecasts(only('T1', SIGNAL))))[3]).toBe('sig');
    expect(text(panel(forecasts(only('T1', SIGNAL))))).not.toContain('từ 70%');
    // Số viết ra là 70% thì được tô, dù số gốc nhỏ hơn một chút.
    expect(classes(panel(forecasts(only('T2', { ...SIGNAL, up: 0.696 }))))[0]).toBe('sig hot');
});

it('validated and unvalidated cells on one page can be told apart', () => {
    const html = panel(forecasts((i) => (i.horizonSessions === 5 ? SIGNAL : {})));
    expect(html).toContain('data-mixed');
    expect(classes(html)).toEqual(['', 'sig hot', '', '']);
    expect(text(html)).toContain('Số có dấu * là số thử nghiệm: mức nền');
    expect(text(html)).toContain('1 tuần 61–80% 72% 5% 23%');
    expect(html.match(/hử nghiệm/g)).toHaveLength(1);
});

it('explains only what is on the screen', () => {
    const said = (over: Partial<M0Forecast>) => text(panel(forecasts(over)));
    expect(said({})).not.toMatch(/xanh dương|tô|khoảng chứa/);
    expect(said({ ...SIGNAL, up: 0.61 })).not.toMatch(/tô/);
    expect(said({ ...SIGNAL, low: null, high: null })).not.toContain('khoảng chứa');
    expect(said(NO_SIGNAL)).not.toContain('xanh dương');
});

it('the index has no flat outcome, so no column of zeros and no word about standing still', () => {
    const html = panel(forecasts({ up: 0.55, flat: 0, down: 0.45 }));
    expect(text(html)).toContain('1 tuần 55% 45%');
    expect(html).not.toMatch(/Đi ngang|đứng yên|colspan="4"/);
    expect(text(panel())).toContain('Số thấp thường chỉ vì giá mã này hay đứng yên.');
});

it('an estimated last day is said to be expected', () => {
    expect(panel()).toContain('title="5 phiên, dự kiến tới 06/01/2027"');
    expect(panel(forecasts({ targetDateProjected: false }))).toContain(
        'title="5 phiên, tới 06/01/2027"',
    );
});

it('a refused forecast says why and leaves no number', () => {
    expect(text(panel(forecasts(ABSTAIN)))).toBe(
        'Không có dự báo cho mã này: mã chưa đủ 250 phiên giá.',
    );
    // Lý do của phiên cũ không được đọc như của hôm nay.
    expect(text(panel(forecasts(ABSTAIN), Date.parse('2027-01-01T03:00:00Z')))).toBe(
        'Chưa có dự báo mới hơn. Phiên 30/12/2026: không có dự báo cho mã này vì mã chưa đủ 250 phiên giá.',
    );
});

it('every state has vi and en', () => {
    const { vi, en } = m0Catalog;
    expect(Object.keys(en).sort()).toEqual(Object.keys(vi).sort());
    const said = (v: unknown) => (typeof v === 'function' ? String(v(1, 'x')) : String(v));
    for (const v of Object.values(en)) expect(said(v)).not.toMatch(/[À-ỹđĐ]/);
    // Chữ của trang không có thuật ngữ nội bộ.
    for (const v of [...Object.values(vi), ...Object.values(en)])
        expect(said(v)).not.toMatch(/\b(M0|B2|T1|T2|baseline|Brier|horizon|abstain)\b/i);
    for (const over of [{}, SIGNAL, NO_SIGNAL, ABSTAIN])
        for (const locale of ['vi', 'en'] as const) {
            const html = text(forecastPanelHtml(locale, forecasts(over), NOW));
            expect(html.length).toBeGreaterThan(40);
            expect(html).not.toMatch(/undefined|null|\bm0\./);
        }
});

describe('câu dưới bảng giá', () => {
    const board = (
        states: [M0State | null, number | null][],
        staleFrom: string | null = '2026-12-31T02:00:00Z',
    ) =>
        marketBoard({
            staleFrom,
            items: states.map(([forecastState, probabilityUp]) =>
                boardItem({ forecastState, probabilityUp }),
            ),
        });
    const say = (b: ReturnType<typeof board>, at = '2026-12-30T10:00:00Z') =>
        boardForecast('vi', b, Date.parse(at));
    const TRIAL: [M0State, number] = ['NOT_VALIDATED', 0.47];

    it('all unvalidated: one sentence, no mark beside the numbers', () => {
        const { age, note, phoneNote } = say(board([TRIAL, TRIAL, [null, null]]));
        expect(age).toBe('fresh');
        expect(note).toMatch(
            /^Dự báo phát trước phiên 30\/12\/2026\. Đây là số thử nghiệm: mức nền, chưa kiểm chứng/,
        );
        expect(phoneNote).toBe(`Số nhỏ bên phải là khả năng tăng 1 tuần tới. ${note}`);
    });

    it('validated: nothing is called a trial, and only what is shown is explained', () => {
        const lead = 'Dự báo phát trước phiên 30/12/2026. ';
        expect(say(board([['NO_SIGNAL', 0.72]])).note).toBe(
            `${lead}Số không tô màu thì không khác mức nền rõ rệt.`,
        );
        expect(say(board([['SIGNAL', 0.3]])).note).toBe(
            `${lead}Số xanh dương cao hoặc thấp hơn mức nền rõ rệt, nhưng vẫn có thể sai.`,
        );
        expect(say(board([['SIGNAL', 0.696]])).note).toContain('Số tô nền là từ 70%.');
    });

    it('no publication, or none for these stocks', () => {
        const none = { note: 'Chưa có dự báo cho các mã này.' };
        expect(say(board([[null, null]], null))).toMatchObject({ age: null, ...none });
        const refused = board([['ABSTAIN', null]]);
        expect(say(refused)).toMatchObject({ age: 'fresh', ...none });
        // Không mã nào có số thì trang vẫn phải biết dự báo đã cũ.
        expect(say(refused, '2026-12-31T02:00:00Z')).toMatchObject({ age: 'missed', ...none });
        expect(say(marketBoard({ items: [] })).note).toBe('');
    });

    it('from 09:00 of the next session the figures are old, whatever prices have arrived', () => {
        const b = board([['SIGNAL', 0.72]]);
        // Cả đêm và trước giờ mở cửa: chưa thể có dự báo mới hơn.
        expect(say(b, '2026-12-31T01:59:00Z').age).toBe('fresh');
        const missed = say(b, '2026-12-31T02:00:00Z');
        expect(missed.age).toBe('missed');
        expect(missed.note).toBe(
            'Hôm nay không phát dự báo. Khả năng tăng đang hiện tính từ giá mở cửa phiên 30/12/2026. ' +
                'Đây là số thử nghiệm: dự báo đã cũ nên không còn được coi là tín hiệu.',
        );
        expect(missed.phoneNote).toContain('khả năng tăng 1 tuần từ giá mở cửa phiên 30/12/2026.');
        expect(say(b, '2027-01-01T03:00:00Z').note).toMatch(/^Chưa có dự báo mới hơn\. Khả năng/);
    });
});

it('the same week everywhere: the row of the page is the figure of the board', () => {
    const f = forecasts((i) => (i.target === 'T2' && i.horizonSessions === 5 ? { up: 0.505 } : {}));
    expect(cell('T2', 5).horizonSessions).toBe(5);
    expect(text(panel(f))).toContain(`1 tuần ${formatProbabilityInt(0.505)}`);
});
