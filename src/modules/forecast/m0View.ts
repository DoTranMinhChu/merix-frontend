/**
 * Ngăn dự báo của trang mã và câu dưới bảng giá, từ dự báo phát trước giờ mở cửa. Thuần chuỗi để máy chủ
 * và trình duyệt dựng bằng cùng một hàm. Mọi số cũ đều kèm ngày của nó và không còn là tín hiệu.
 */
import { ageOf, chanceClass } from '@core/api/m0';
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
export function parts({ up, flat }: Pick<M0Forecast, 'up' | 'flat'>): number[] {
    const rise = parseInt(formatProbabilityInt(up));
    const still = Math.min(100 - rise, parseInt(formatProbabilityInt(flat)));
    return [rise, still, 100 - rise - still];
}

type Shown = Pick<M0Forecast, 'state' | 'up'>;
/**
 * Các số đang hiện đáng tin tới đâu. `mixed`: có cả số đã kiểm chứng lẫn số chưa, số chưa thì mang dấu
 * `*` (CSS, `[data-mixed]`). Dự báo đã cũ (`expired`) thì không số nào còn là tín hiệu.
 */
function trustOf(cells: readonly Shown[], fresh: boolean): 'base' | 'mixed' | 'expired' | null {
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
export function forecastPanelHtml(locale: Locale, f: M0Forecasts, now = Date.now()): string {
    const m = m0T(locale);
    const main = f.items
        .filter((i) => i.target === 'T2')
        .sort((a, b) => a.horizonSessions - b.horizonSessions);
    // Kỳ dài hơn chỉ khác dòng chính ở đúng khoảng trống ấy, nên không lặp lại ba dòng.
    const side = f.items.filter((i) => i.target === 'T1' && i.horizonSessions === 1);
    const all = [...main, ...side];
    const age = ageOf(f.staleFrom, now);
    const fresh = age === 'fresh';
    // Lý do là của cả mã: máy chủ có số cho mọi ô hoặc không ô nào.
    const reason = all.find((i) => i.abstainReason)?.abstainReason;
    const session = f.forecastSession;
    if (reason) {
        const why = m(`abstain.${reason}`);
        const said = {
            fresh: () => m('none', why),
            missed: () => m('missed'),
            old: () => m('none.old', formatSessionDate(locale, session), why),
        };
        return `<p class="empty">${e(said[age]())}</p>`;
    }

    const time = formatDateTime(locale, f.issuedAt)!.slice(0, 5);
    const long = formatSessionDate(locale, session);
    const trust = trustOf(all, fresh);
    /** VN-Index không có kết quả đi ngang: không để một cột toàn 0%. */
    const flat = all.some((i) => i.flat);
    // Luật 70% chỉ áp vào mục tiêu chính.
    const classOf = (i: M0Forecast) => chanceClass(i.state, i.target === 'T2' ? i.up : 0);
    const row = (i: M0Forecast) => {
        const cls = fresh ? classOf(i) : '';
        const range =
            fresh && i.low !== null && i.high !== null
                ? `<small>${parseInt(formatProbabilityInt(i.low))}–${formatProbabilityInt(i.high)}</small> `
                : '';
        const [up, still, down] = parts(i).map((n) => `${n}%`);
        const until = i.targetDateProjected ? 'horizon.expected' : 'horizon.until';
        return (
            `<tr><th scope="row" class="l" title="${e(m(until, i.horizonSessions, formatSessionDate(locale, i.targetDate)))}">${e(m(`horizon.${i.horizonSessions as 1 | 5 | 21}`))}</th>` +
            `<td${cls && ` class="${cls}"`}>${range}${up}</td>${flat ? `<td>${still}</td>` : ''}<td>${down}</td></tr>`
        );
    };
    const span = flat ? 4 : 3;
    const group = (label: string, rows: readonly M0Forecast[], note = '') =>
        rows.length
            ? `<tbody><tr class="group"><th scope="rowgroup" colspan="${span}" class="l">${e(label)}</th></tr>${rows.map(row).join('')}${note && `<tr class="group"><td colspan="${span}" class="l">${e(note)}</td></tr>`}</tbody>`
            : '';

    const failed =
        trust === 'base' && all.find((i) => i.evidence?.stage0 === 'NOT_PASSED')?.evidence;
    const notes = [
        ...(trust === 'mixed'
            ? [e(m('mixed'))]
            : trust
              ? [`<b>${e(m('trial'))}</b> ${e(m(trust))}`]
              : []),
        ...(trust === 'base' && flat ? [e(m('low'))] : []),
        ...(failed ? [e(m('notPassed', failed.period.replace('-', '–')))] : []),
        ...(fresh ? legend(m, all.map(classOf)).map(e) : []),
        ...(fresh && all.some((i) => i.low !== null) ? [e(m('range'))] : []),
    ];
    const passed = side.find((i) => i.state === 'SIGNAL' || i.state === 'NO_SIGNAL');
    const gap = [
        m(passed ? 'from.gapOnly' : 'from.gap'),
        // shortcut: câu này mang số đo của VN-Index, ô duy nhất đã đạt; thêm ô đạt thì số phải đến từ API.
        ...(passed?.evidence && parts(passed)[0]! >= 70
            ? [m('from.high', passed.evidence.period.replace('-', '–'))]
            : []),
    ].join(' ');
    const lead = fresh
        ? e(m('issued', time, long))
        : `<b>${e(m(age === 'missed' ? 'missed' : 'old'))}</b> ${e(m('issued.old', time, long))}`;
    return (
        `<p>${lead}</p>` +
        `<table class="grid-table" data-table="forecast"${trust === 'mixed' ? ' data-mixed' : ''}><thead><tr><th scope="col" class="l">${e(m('head.within'))}</th>` +
        `<th scope="col">${m('head.upHtml')}</th>${flat ? `<th scope="col">${e(m('head.flat'))}</th>` : ''}<th scope="col">${e(m('head.down'))}</th></tr></thead>` +
        group(m('from.open', formatBoardDate(locale, session)), main) +
        group(m('from.close', formatBoardDate(locale, f.originSession)), side, gap) +
        '</table>' +
        (notes.length ? `<p>${notes.join(' ')}</p>` : '')
    );
}

export interface BoardForecast {
    /** Khác `fresh` thì tiêu đề cột nói tính từ phiên nào. `null` khi chưa có lượt phát nào. */
    age: M0Age | null;
    /** Câu nói cột khả năng tăng là gì, một lần cho cả bảng. */
    note: string;
    /** Điện thoại không có tiêu đề cột nên câu nói cả con số nằm ở đâu. */
    phoneNote: string;
}

export function boardForecast(locale: Locale, board: MarketBoard, now = Date.now()): BoardForecast {
    const m = m0T(locale);
    const given = board.items.filter((i) => i.probabilityUp !== null);
    const age = board.staleFrom ? ageOf(board.staleFrom, now) : null;
    if (!age || !given.length) {
        const note = board.items.length ? m('board.none') : '';
        return { age, note, phoneNote: note };
    }
    const old = age !== 'fresh';
    const date = formatSessionDate(locale, board.forecastSession!);
    const about = [
        // Trạng thái là của cả kỳ hạn, nên mọi mã có số đều cùng đã hay cùng chưa kiểm chứng.
        ...(given[0]!.forecastState === 'NOT_VALIDATED'
            ? [m('board.trial')]
            : old
              ? [m('board.expired')]
              : []),
        ...(old
            ? []
            : legend(
                  m,
                  given.map((i) => chanceClass(i.forecastState, i.probabilityUp)),
              )),
    ];
    const say = (...lead: string[]) => [...lead, ...about].join(' ');
    return old
        ? {
              age,
              note: say(m(age), m('board.old', date)),
              phoneNote: say(m(age), m('board.phoneOld', date)),
          }
        : {
              age,
              note: say(m('board.issued', date)),
              phoneNote: say(m('board.phone'), m('board.issued', date)),
          };
}
