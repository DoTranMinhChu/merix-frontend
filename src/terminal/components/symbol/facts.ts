/**
 * Dãy số trên biểu đồ: những gì biểu đồ và ngăn dự báo chưa nói. Thuần chuỗi, máy chủ dựng lần đầu
 * và trình duyệt dựng lại khi đổi mã bằng cùng một hàm. Tệp này nằm trong lượt tải đầu: giữ nhỏ.
 */
import { ageOf, chanceClass, weekOf, type M0Forecasts } from '@core/api/m0';
import { escapeHtml as e } from '@core/api/market';
import type { SymbolOverview } from '@core/api/symbolOverview';
import { errorMessage, type Translate } from '@core/i18n';
import {
    formatBoardChange,
    formatBoardDate,
    formatBoardPct,
    formatBoardPrice,
    formatSessionDate,
    NO_VALUE,
} from '@core/i18n/format';
import { billions, chance, netFlow, toneClass } from '@modules/workspace/board/boardTable';

export interface FactsInput {
    overview: SymbolOverview;
    forecast?: M0Forecasts | null | undefined;
    marketDate: string | null;
    stopped: string | null;
}

/** Ngăn không có gì để nói về loại mã này: chỉ số và ngành không có mã cùng ngành, chỉ số không có tin. */
export const lacks = (level: string | undefined, page: string | null): boolean =>
    (page === 'peers' && level !== undefined && level !== 'STOCK') ||
    (page === 'news' && level === 'MARKET');

/**
 * Phiên đầu tiên của một mã: máy chủ lấy chính giá đóng cửa làm tham chiếu, nên tham chiếu và mức thay đổi
 * không phải số có thật.
 */
const debut = (o: SymbolOverview): boolean => o.sessions.length < 2;

/** `FPT, Công ty Cổ phần FPT, 44.60, −1.76%`; chỉ số không nhắc mã vì tên đã là nó. */
export function headingText(o: SymbolOverview): string {
    const { quote: q } = o;
    return [
        ...(o.level === 'STOCK' ? [o.symbol] : []),
        o.name,
        ...(q ? [formatBoardPrice(q.close, o.level)] : []),
        ...(q && !debut(o) ? [formatBoardPct(q.changePct / 100)] : []),
    ].join(', ');
}

export const pageTitle = (o: SymbolOverview): string => `${o.symbol} — ${o.name}`;

export function factsHtml(t: Translate, { overview: o, ...x }: FactsInput): string {
    const q = o.quote;
    if (!q) return `<p>${e(t('asset.noPrice'))}</p>`;
    const price = (v: number) => formatBoardPrice(v, o.level);
    const first = debut(o);
    const item = (name: string, label: string, value: string, cls = '', title = '') =>
        `<div class="f-${name}"><dt${title && ` title="${e(title)}"`}>${label}</dt><dd${cls && ` class="${cls}"`}>${value}</dd></div>`;
    const limit =
        q.tone === 'CEILING'
            ? t('search.atCeiling')
            : q.tone === 'FLOOR'
              ? t('search.atFloor')
              : '';
    const groups: string[][] = [
        [
            // Chỉ hiện khi biểu đồ, nơi vẫn nói giá, không ở trên màn hình (`symbol.css`).
            `<div class="f-now${first ? '' : ` ${toneClass(q.tone)}`}"><dt>${e(o.symbol)}</dt><dd>${price(q.close)}${first ? '' : ` ${formatBoardPct(q.changePct / 100)}`}</dd></div>`,
            ...(x.marketDate && q.tradingDate < x.marketDate && !x.stopped
                ? [
                      item(
                          'session',
                          e(t('symbol.session')),
                          formatSessionDate(t.locale, q.tradingDate),
                      ),
                  ]
                : []),
            item(
                'change',
                e(t('symbol.change')),
                first
                    ? NO_VALUE
                    : formatBoardChange(q.close - q.reference, o.level) +
                          (limit && `<span class="sr-only"> ${e(limit)}</span>`),
                first ? '' : toneClass(q.tone),
            ),
            item(
                'ref',
                e(t('priceBar.ref')),
                first ? NO_VALUE : price(q.reference),
                first ? '' : 'tone-flat',
            ),
            ...(q.ceiling === null
                ? []
                : [item('ceil', e(t('priceBar.ceil')), price(q.ceiling), 'tone-ceiling')]),
            ...(q.floor === null
                ? []
                : [item('floor', e(t('priceBar.floor')), price(q.floor), 'tone-floor')]),
        ],
    ];
    if (o.level === 'STOCK') {
        const net = netFlow(q.foreignNetVnd);
        const unit = e(t('symbol.billion'));
        // Số khối ngoại về muộn hơn giá: của phiên khác thì nhãn nói ngày của nó.
        const late =
            q.foreignDate && q.foreignDate !== q.tradingDate
                ? formatBoardDate(t.locale, q.foreignDate)
                : null;
        const label = late ? t('symbol.foreignOn', t('symbol.foreign'), late) : t('symbol.foreign');
        // Màn hẹp: ngày thay chỗ chữ "ròng", kẻo số tràn mép phải.
        const short = late ? t('symbol.foreignShortOn', late) : t('symbol.foreignShort');
        groups.push([
            item(
                'value',
                e(t('symbol.value')),
                q.valueVnd === null ? NO_VALUE : `${e(billions(q.valueVnd))} ${unit}`,
            ),
            item(
                'foreign',
                `<span class="wide">${e(label)}</span><span class="narrow">${e(short)}</span>`,
                q.foreignNetVnd === null
                    ? net.text
                    : `<span class="${net.tone}">${net.text}</span> ${unit}`,
                '',
                t('symbol.foreignNote'),
            ),
        ]);
    }
    const week = x.forecast && weekOf(x.forecast);
    const fresh = !!x.forecast && ageOf(x.forecast.staleFrom) === 'fresh';
    groups.push([
        item('year', e(t('symbol.year')), `${price(q.yearLow)} – ${price(q.yearHigh)}`),
        ...(week && week.up !== null
            ? [
                  item(
                      'up',
                      e(
                          !fresh
                              ? t(
                                    'symbol.upWeekOld',
                                    formatBoardDate(t.locale, x.forecast!.forecastSession),
                                )
                              : week.state === 'NOT_VALIDATED'
                                ? t('symbol.upWeekTrial')
                                : t('symbol.upWeek'),
                      ),
                      chance(week.up),
                      fresh ? chanceClass(week.state, week.up) : '',
                  ),
              ]
            : []),
    ]);
    return (
        groups.map((g) => `<dl>${g.join('')}</dl>`).join('') +
        (x.stopped
            ? `<p>${e(t('asset.stoppedTrading', formatSessionDate(t.locale, x.stopped)))}</p>`
            : '')
    );
}

/** Tải không được: một câu và nút thử lại (`data-retry`), dùng chung cho dãy số và các ngăn. */
export const loadErrorHtml = (t: Translate, code: string, lead = ''): string =>
    `<p class="load-error" role="alert">${e(lead)} ${e(errorMessage(t, { code }))} <button type="button" class="btn btn-text" data-retry>${e(t('load.retry'))}</button></p>`;
