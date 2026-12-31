/** Ngăn dự báo và câu dưới bảng giá: con số nói đúng việc của nó, ở mọi trạng thái và mọi tuổi. */
import { describe, expect, it } from 'vitest';
import type { M0Forecast, M0State } from '@core/api/m0';
import { formatProbabilityInt } from '@core/i18n/format';
import { m0Catalog } from '@core/i18n/m0';
import { boardItem, marketBoard } from '../workspace/board/fixture';
import { ABSTAIN, cell, forecasts, NO_SIGNAL, SIGNAL } from './fixture';
import { boardForecast, forecastPanelHtml, parts } from './m0View';

/** 10:00 ngày 30/12/2026, thứ Tư, giờ Việt Nam: thị trường đang mở. */
const NOW = Date.parse('2026-12-30T03:00:00Z');
const DAY = '2026-12-29';
const text = (html: string) =>
    html
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
const panel = (f = forecasts(), now = NOW, marketDate: string | null = DAY) =>
    forecastPanelHtml('vi', f, marketDate, now);
/** Lớp của các ô khả năng tăng, theo thứ tự dòng. */
const classes = (html: string) =>
    [...html.matchAll(/<\/th><td(?: class="([^"]*)")?>/g)].map((m) => m[1] ?? '');

it('three parts add up to one hundred', () => {
    for (let up = 0; up <= 1; up += 0.0137)
        for (let flat = 0; flat <= 1 - up; flat += 0.0213) {
            const split = parts({ up, flat })!;
            expect(split.reduce((a, b) => a + b)).toBe(100);
            expect(Math.min(...split)).toBeGreaterThanOrEqual(0);
            // Phần tăng là con số mà bảng giá viết.
            expect(`${split[0]}%`).toBe(formatProbabilityInt(up));
        }
    expect(parts({ up: null, flat: null })).toBeNull();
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
    const missed = panel(forecasts(SIGNAL), next, '2026-12-30');
    expect(text(missed)).toMatch(
        /^Hôm nay không phát dự báo\. Số dưới đây phát lúc 08:41, trước phiên 30\/12\/2026\./,
    );
    expect(classes(missed)).toEqual(['', '', '', '']);
    expect(text(missed)).toContain('Thử nghiệm. Dự báo đã cũ nên không còn được coi là tín hiệu.');
    expect(missed).not.toContain('<small>');

    // Trước 09:00, hay cuối tuần: chưa thể nói là hôm nay không phát.
    const early = Date.parse('2026-12-31T01:59:00Z');
    expect(text(panel(undefined, early, '2026-12-30'))).toMatch(/^Phát lúc/);
    const sunday = Date.parse('2027-01-03T05:00:00Z');
    expect(text(panel(undefined, sunday, '2026-12-30'))).toMatch(/^Phát lúc/);
    // Thị trường đã có phiên mới hơn phiên của dự báo.
    expect(text(panel(undefined, sunday, '2026-12-31'))).toMatch(/^Chưa có dự báo mới hơn\. Số/);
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
});

it('validated and unvalidated cells on one page can be told apart', () => {
    const html = panel(forecasts((i) => (i.horizonSessions === 5 ? SIGNAL : {})));
    expect(html).toContain('data-mixed');
    expect(classes(html)).toEqual(['', 'sig hot', '', '']);
    expect(text(html)).toContain('Số có dấu * là số thử nghiệm: mức nền');
    expect(text(html)).toContain('1 tuần 61–80% 72% 5% 23%');
    expect(html.match(/hử nghiệm/g)).toHaveLength(1);
    // Một ô không có dự báo không làm bảng thành lẫn lộn.
    expect(panel(forecasts((i) => (i.horizonSessions === 21 ? ABSTAIN : {})))).not.toContain(
        'data-mixed',
    );
});

it('a refused forecast says why and leaves no number', () => {
    expect(text(panel(forecasts(ABSTAIN)))).toBe(
        'Không có dự báo cho mã này: mã chưa đủ 250 phiên giá.',
    );
    const some = panel(forecasts((i) => (i.horizonSessions === 21 ? ABSTAIN : {})));
    expect(text(some)).toContain('1 tháng – – –');
    expect(text(some)).toContain('Ô “–” chưa có dự báo: mã chưa đủ 250 phiên giá.');
    expect(text(some)).not.toMatch(/NaN|null|undefined/);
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
            const html = text(forecastPanelHtml(locale, forecasts(over), DAY, NOW));
            expect(html.length).toBeGreaterThan(40);
            expect(html).not.toMatch(/undefined|null|\bm0\./);
        }
});

describe('câu dưới bảng giá', () => {
    const SESSIONS = ['2026-12-25', '2026-12-28', '2026-12-29', '2026-12-30'];
    const board = (
        states: [M0State | null, number | null][],
        origin: string | null = '2026-12-29',
        tradingDate = '2026-12-30',
    ) =>
        marketBoard({
            tradingDate,
            forecastOriginSession: origin,
            items: states.map(([forecastState, probabilityUp]) =>
                boardItem({ forecastState, probabilityUp }),
            ),
        });
    const say = (b: ReturnType<typeof board>, at = '2026-12-30T10:00:00Z') =>
        boardForecast('vi', b, SESSIONS, Date.parse(at));
    const TRIAL: [M0State, number] = ['NOT_VALIDATED', 0.47];

    it('all unvalidated: one sentence, no mark beside the numbers', () => {
        const { note, phoneNote, ...flags } = say(board([TRIAL, TRIAL, [null, null]]));
        expect(flags).toEqual({ old: false, mixed: false });
        expect(note).toMatch(/^Khả năng tăng là số thử nghiệm: mức nền, chưa kiểm chứng/);
        expect(phoneNote).toBe(`Số nhỏ bên phải là khả năng tăng 1 tuần tới. ${note}`);
    });

    it('mixed: the unvalidated ones are marked; all validated: nothing is called a trial', () => {
        const mixed = say(board([TRIAL, ['SIGNAL', 0.72]]));
        expect(mixed.mixed).toBe(true);
        expect(mixed.note).toMatch(/^Số có dấu \* là số thử nghiệm.*màu xanh dương.*từ 70%\.$/);
        const passed = say(board([['NO_SIGNAL', 0.72]]));
        expect(passed.mixed).toBe(false);
        expect(passed.note).toBe('Số đã kiểm chứng mà không tô màu thì không khác mức nền rõ rệt.');
    });

    it('no publication, or none for these stocks', () => {
        for (const b of [board([[null, null]], null), board([['ABSTAIN', null]])])
            expect(say(b)).toMatchObject({ old: false, note: 'Chưa có dự báo cho các mã này.' });
        expect(say(marketBoard({ items: [] })).note).toBe('');
    });

    it('counts sessions, not days, to call a forecast old', () => {
        const age = (origin: string, tradingDate: string, at: string) =>
            say(board([TRIAL], origin, tradingDate), at);
        // Sáng thứ Hai 28/12 trước giờ mở cửa và sau khi có giá: gốc là thứ Sáu.
        expect(age('2026-12-25', '2026-12-25', '2026-12-28T01:45:00Z').old).toBe(false);
        expect(age('2026-12-25', '2026-12-28', '2026-12-28T10:00:00Z').old).toBe(false);
        // Phiên 28 nằm giữa gốc và phiên của bảng.
        const old = age('2026-12-25', '2026-12-29', '2026-12-29T01:45:00Z');
        expect(old.old).toBe(true);
        expect(old.note).toMatch(
            /^Chưa có dự báo mới hơn\. Khả năng tăng đang hiện tính từ phiên 25\/12\/2026\./,
        );
        expect(old.phoneNote).toContain('khả năng tăng 1 tuần sau 25/12/2026.');
        // Gốc không có trong lịch đã tải: cũ hơn cả lịch ấy.
        expect(age('2026-11-02', '2026-12-29', '2026-12-29T01:45:00Z').old).toBe(true);
    });

    it('after 09:00 without a publication of today says so', () => {
        const at = (origin: string, tradingDate: string, time: string) =>
            say(board([['SIGNAL', 0.72]], origin, tradingDate), time);
        const morning = '2026-12-30T03:00:00Z';
        // Giá mới nhất còn là của hôm qua: gốc phải là hôm qua.
        expect(at('2026-12-29', '2026-12-29', morning).old).toBe(false);
        const missed = at('2026-12-28', '2026-12-29', morning);
        expect(missed.note).toBe(
            'Hôm nay không phát dự báo. Khả năng tăng đang hiện tính từ phiên 28/12/2026. ' +
                'Đây là số thử nghiệm: dự báo đã cũ nên không còn được coi là tín hiệu.',
        );
        // Trước giờ mở cửa thì lượt của hôm nay còn có thể tới.
        expect(at('2026-12-28', '2026-12-29', '2026-12-30T01:30:00Z').old).toBe(false);
        // Chiều, bảng đã có giá hôm nay.
        expect(at('2026-12-28', '2026-12-30', '2026-12-30T10:00:00Z').note).toMatch(/^Hôm nay/);
    });
});

it('the same week everywhere: the row of the page is the figure of the board', () => {
    const f = forecasts((i) => (i.target === 'T2' && i.horizonSessions === 5 ? { up: 0.505 } : {}));
    expect(cell('T2', 5).horizonSessions).toBe(5);
    expect(text(panel(f))).toContain(`1 tuần ${formatProbabilityInt(0.505)}`);
});
