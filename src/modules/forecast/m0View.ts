/**
 * Ngăn dự báo của trang mã và câu dưới bảng giá, từ dự báo phát trước giờ mở cửa. Thuần chuỗi để máy chủ
 * và trình duyệt dựng bằng cùng một hàm. Mọi số cũ đều kèm ngày của nó và không còn là tín hiệu.
 */
import { ageOf, chanceClass, openedToday, sessionOf } from '@core/api/m0';
import type { M0Age, M0Forecast, M0Forecasts } from '@core/api/m0';
import { escapeHtml as e } from '@core/api/market';
import type { MarketBoard } from '@core/api/marketBoard';
import type { Locale } from '@core/i18n';
import {
    formatBoardDate,
    formatDateTime,
    formatProbabilityInt,
    formatSessionDate,
    NO_VALUE,
} from '@core/i18n/format';
import { m0T } from '@core/i18n/m0';

/** Ba phần viết ra cộng lại đúng 100, và phần tăng luôn là con số mà bảng giá viết. */
export function parts({ up, flat }: Pick<M0Forecast, 'up' | 'flat'>): number[] | null {
    if (up === null || flat === null) return null;
    const rise = parseInt(formatProbabilityInt(up));
    const still = Math.min(100 - rise, parseInt(formatProbabilityInt(flat)));
    return [rise, still, 100 - rise - still];
}

type Shown = Pick<M0Forecast, 'state' | 'up'>;
/**
 * Các số đang hiện đáng tin tới đâu. `mixed`: có cả số đã kiểm chứng lẫn số chưa, số chưa thì mang dấu
 * `*` (CSS, `[data-mixed]`). Dự báo đã cũ (`expired`) thì không số nào còn là tín hiệu.
 */
export function trustOf(
    cells: readonly Shown[],
    fresh: boolean,
): 'base' | 'mixed' | 'expired' | null {
    const trials = cells.filter((c) => c.state === 'NOT_VALIDATED').length;
    if (trials && trials === cells.length) return 'base';
    return !fresh ? 'expired' : trials ? 'mixed' : null;
}

/** Nghĩa của màu và nền, chỉ nói thứ đang có trên màn hình. */
const legend = (m: ReturnType<typeof m0T>, classes: readonly string[]): string[] => [
    ...(classes.some((c) => c.startsWith('sig')) ? [m('signal')] : []),
    ...(classes.includes('sig hot') ? [m('hot')] : []),
    ...(classes.includes('ok') ? [m('noSignal')] : []),
];

/** Ngăn dự báo: ba kỳ tính từ giá mở cửa, rồi một dòng phụ so với giá đóng cửa của phiên trước. */
export function forecastPanelHtml(
    locale: Locale,
    f: M0Forecasts,
    marketDate: string | null,
    now = Date.now(),
): string {
    const m = m0T(locale);
    const main = f.items
        .filter((i) => i.target === 'T2')
        .sort((a, b) => a.horizonSessions - b.horizonSessions);
    // Kỳ dài hơn chỉ khác dòng chính ở đúng khoảng trống ấy, nên không lặp lại ba dòng.
    const side = f.items.filter((i) => i.target === 'T1' && i.horizonSessions === 1);
    const all = [...main, ...side];
    const given = all.filter((i) => parts(i));
    const refused = all.filter((i) => !parts(i));
    const age: M0Age = ageOf(f, marketDate, now);
    const fresh = age === 'fresh';
    const reasons = [...new Set(refused.map((i) => m(`abstain.${i.abstainReason!}`)))].join('; ');
    if (!given.length)
        return `<p class="empty">${e(age === 'missed' ? m('missed') : m('none', reasons))}</p>`;

    const session = sessionOf(f);
    const time = formatDateTime(locale, f.issuedAt)!.slice(0, 5);
    const long = formatSessionDate(locale, session);
    const trust = trustOf(given, fresh);
    // Luật 70% chỉ áp vào mục tiêu chính.
    const classOf = (i: M0Forecast) => chanceClass(i.state, i.target === 'T2' ? i.up : 0);
    const row = (i: M0Forecast) => {
        const split = parts(i);
        const cls = !split ? 'none' : fresh ? classOf(i) : '';
        const range =
            fresh && split && i.low !== null && i.high !== null
                ? `<small>${parseInt(formatProbabilityInt(i.low))}–${formatProbabilityInt(i.high)}</small> `
                : '';
        const [up, ...rest] = split ? split.map((n) => `${n}%`) : [NO_VALUE, NO_VALUE, NO_VALUE];
        return (
            `<tr><th scope="row" class="l" title="${e(m('horizon.until', i.horizonSessions, formatSessionDate(locale, i.targetDate)))}">${e(m(`horizon.${i.horizonSessions as 1 | 5 | 21}`))}</th>` +
            `<td${cls && ` class="${cls}"`}>${range}${up}</td>${rest.map((n) => `<td>${n}</td>`).join('')}</tr>`
        );
    };
    const group = (label: string, rows: readonly M0Forecast[], note = '') =>
        rows.length
            ? `<tbody><tr class="group"><th scope="rowgroup" colspan="4" class="l">${e(label)}</th></tr>${rows.map(row).join('')}${note && `<tr class="group"><td colspan="4" class="l">${e(note)}</td></tr>`}</tbody>`
            : '';

    const failed =
        trust === 'base' && given.find((i) => i.evidence?.stage0 === 'NOT_PASSED')?.evidence;
    const notes = [
        ...(trust === 'mixed'
            ? [e(m('mixed'))]
            : trust
              ? [`<b>${e(m('trial'))}</b> ${e(m(trust))}`]
              : []),
        ...(failed ? [e(m('notPassed', failed.period.replace('-', '–')))] : []),
        ...(fresh ? legend(m, given.map(classOf)).map(e) : []),
        ...(fresh && given.some((i) => i.low !== null) ? [e(m('range'))] : []),
    ];
    const lead = fresh
        ? e(m('issued', time, long))
        : `<b>${e(m(age === 'missed' ? 'missed' : 'old'))}</b> ${e(m('issued.old', time, long))}`;
    return (
        `<p>${lead}</p>` +
        `<table class="grid-table" data-table="forecast"${trust === 'mixed' ? ' data-mixed' : ''}><thead><tr><th scope="col" class="l">${e(m('head.within'))}</th>` +
        `<th scope="col">${m('head.upHtml')}</th><th scope="col">${e(m('head.flat'))}</th><th scope="col">${e(m('head.down'))}</th></tr></thead>` +
        group(m('from.open', formatBoardDate(locale, session)), main) +
        group(m('from.close', formatBoardDate(locale, f.originSession)), side, m('from.gap')) +
        '</table>' +
        (refused.length ? `<p>${e(m('refused', reasons))}</p>` : '') +
        (notes.length ? `<p>${notes.join(' ')}</p>` : '')
    );
}

/**
 * Tuổi của cột khả năng tăng. `sessions` là các phiên của chỉ số: hợp đồng chỉ cho phiên gốc, nên phải biết
 * phiên nào đứng ngay trước `tradingDate`. `null` khi chưa có lượt phát nào.
 */
export function boardAge(
    { tradingDate, forecastOriginSession: origin }: MarketBoard,
    sessions: readonly string[],
    now = Date.now(),
): M0Age | null {
    if (!origin || !tradingDate) return null;
    const before = sessions.reduce((a, b) => (b < tradingDate && b > a ? b : a), '') || tradingDate;
    const today = openedToday(now);
    if (today && origin < (today > tradingDate ? tradingDate : before)) return 'missed';
    return origin < before ? 'old' : 'fresh';
}

export interface BoardForecast {
    /** Dự báo không còn là của tuần tới: tiêu đề cột nói tính từ phiên nào. */
    old: boolean;
    mixed: boolean;
    /** Câu nói cột khả năng tăng là gì, một lần cho cả bảng. */
    note: string;
    /** Điện thoại không có tiêu đề cột nên câu nói cả con số nằm ở đâu. */
    phoneNote: string;
}

export function boardForecast(
    locale: Locale,
    board: MarketBoard,
    sessions: readonly string[],
    now = Date.now(),
): BoardForecast {
    const m = m0T(locale);
    const given = board.items.flatMap((i) =>
        i.probabilityUp === null || i.forecastState === null
            ? []
            : [{ state: i.forecastState, up: i.probabilityUp }],
    );
    const age = boardAge(board, sessions, now);
    if (!age || !given.length) {
        const note = board.items.length ? m('board.none') : '';
        return { old: false, mixed: false, note, phoneNote: note };
    }
    const old = age !== 'fresh';
    const date = formatSessionDate(locale, board.forecastOriginSession!);
    const trust = trustOf(given, !old);
    const say = (where: string) =>
        [
            ...(age === 'missed' ? [m('missed')] : old ? [m('old')] : []),
            where,
            trust === 'mixed'
                ? m('mixed')
                : trust && m(trust === 'base' ? 'board.trial' : 'board.expired'),
            ...(old
                ? []
                : legend(
                      m,
                      given.map((c) => chanceClass(c.state, c.up)),
                  )),
        ]
            .filter(Boolean)
            .join(' ');
    return {
        old,
        mixed: trust === 'mixed',
        note: say(old ? m('board.old', date) : ''),
        phoneNote: say(old ? m('board.phoneOld', date) : m('board.phone')),
    };
}
