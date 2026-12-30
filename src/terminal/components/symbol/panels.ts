/**
 * Nội dung các ngăn của mã: dự báo, phiên gần đây, tin mới, cùng ngành. Thuần chuỗi để máy chủ và
 * trình duyệt dựng bằng cùng một hàm. Mọi chữ từ dữ liệu đều qua `escapeHtml`.
 */
import { escapeHtml as e, stale } from '@core/api/market';
import type { MarketBoard } from '@core/api/marketBoard';
import type { SymbolNews, SymbolOverview } from '@core/api/symbolOverview';
import type { ForecastResponse } from '@core/api/types';
import { localePath, type Translate } from '@core/i18n';
import {
    formatBoardDate,
    formatBoardPrice,
    formatBoardVolume,
    formatSessionDate,
    NO_VALUE,
    shortSectorName,
} from '@core/i18n/format';
import {
    billions,
    netFlow,
    points,
    signClass,
    toneClass,
} from '@modules/workspace/board/boardTable';
import { forecastPanelHtml } from '@modules/workspace/probabilityView';
import { loadErrorHtml } from './facts';

const empty = (text: string) => `<p class="empty">${e(text)}</p>`;

/** Lỗi `FORECAST_NOT_READY`: mã có thật nhưng chưa có dự báo. Có giá hay không thì lý do khác nhau. */
export function forecastHtml(
    t: Translate,
    forecast: ForecastResponse | undefined,
    error: string | undefined,
    about: { overview: SymbolOverview | undefined; stopped: string | null; market: string | null },
): string {
    if (!forecast) {
        if (error !== 'FORECAST_NOT_READY')
            return error === undefined
                ? ''
                : loadErrorHtml(t, error, t('asset.forecastUnavailable'));
        return empty(
            about.stopped || about.overview?.quote === null
                ? `${t('asset.noForecast')} ${t('asset.needsRecentPrice')}`
                : `${t('asset.forecastNotReady')} ${t('asset.notReadyExplanation')}`,
        );
    }
    const old = stale(
        forecast.dataThrough,
        about.market === null ? undefined : Date.parse(about.market),
    );
    return (
        forecastPanelHtml(t, forecast.horizons) +
        (old
            ? `<p>${e(t('asset.staleForecast', formatSessionDate(t.locale, forecast.dataThrough)))}</p>`
            : '')
    );
}

/** Bắt đầu từ phiên TRƯỚC phiên mới nhất: phiên ấy đã nằm ở dãy số và trên biểu đồ. */
export function sessionsHtml(t: Translate, o: SymbolOverview, limit?: number): string {
    const rows = o.sessions.slice(1, limit && limit + 1);
    if (!rows.length) return empty(t('symbol.noSessions'));
    const stock = o.level === 'STOCK';
    const prop = stock && o.sessions.slice(0, 10).some((s) => s.propNetVnd !== null);
    // Mã ít giao dịch: danh sách kéo qua hơn một năm, `04/09` không nói là năm nào.
    const thisYear = o.sessions[0]!.date.slice(0, 4);
    const flow = (v: number | null) => {
        const { text, tone } = netFlow(v);
        return `<td${tone && ` class="${tone}"`}>${text}</td>`;
    };
    const head = stock
        ? [t('symbol.valueHtml'), t('symbol.foreignHtml'), ...(prop ? [t('symbol.propHtml')] : [])]
        : [e(t('symbol.volume'))];
    return (
        `<table class="grid-table" data-table="sessions"><thead><tr><th scope="col" class="l">${e(t('symbol.date'))}</th>` +
        `<th scope="col">${e(t('symbol.close'))}</th><th scope="col">${e(t('symbol.change'))}</th>` +
        head.map((h) => `<th scope="col">${h}</th>`).join('') +
        `</tr></thead><tbody>` +
        rows
            .map((s) => {
                const tone = toneClass(s.tone);
                const full = e(formatSessionDate(t.locale, s.date));
                const date = s.date.startsWith(thisYear)
                    ? e(formatBoardDate(t.locale, s.date))
                    : full;
                return (
                    `<tr><th scope="row" class="l" title="${full}">${date}</th>` +
                    `<td class="${tone}">${formatBoardPrice(s.close, o.level)}</td><td class="${tone}">${points(s.changePct)}</td>` +
                    (stock
                        ? `<td>${e(billions(s.valueVnd))}</td>${flow(s.foreignNetVnd)}${prop ? flow(s.propNetVnd) : ''}`
                        : `<td>${s.volume === null ? NO_VALUE : formatBoardVolume(t.locale, s.volume)}</td>`) +
                    '</tr>'
                );
            })
            .join('') +
        '</tbody></table>'
    );
}

const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
});
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });

/** `14:20 30/12`, giờ Việt Nam; nguồn chỉ cho ngày thì bỏ giờ, khác năm nay thì ghi cả năm. */
function newsTime(t: Translate, item: SymbolNews, now: Date): string {
    const at = item.publishedAt === null ? NaN : Date.parse(item.publishedAt);
    if (Number.isNaN(at)) return '';
    const iso = day.format(at);
    const date =
        iso.slice(0, 4) === day.format(now).slice(0, 4)
            ? formatBoardDate(t.locale, iso)
            : formatSessionDate(t.locale, iso);
    return item.timeKnown ? `${time.format(at)} ${date}` : date;
}

export function newsHtml(t: Translate, o: SymbolOverview, now = new Date()): string {
    // Địa chỉ đến từ nguồn ngoài: chỉ nhận http(s), kẻo `javascript:` chạy trong trang.
    const news = o.news.filter((n) => /^https?:\/\//i.test(n.url));
    if (!news.length) return empty(t('symbol.noNews', o.level === 'STOCK' ? o.symbol : o.name));
    return `<ul class="news">${news
        .map(
            (n) =>
                `<li><a href="${e(n.url)}" target="_blank" rel="noopener noreferrer"><span>${e(n.title)}</span>` +
                `<small>${e([n.source, newsTime(t, n, now)].filter(Boolean).join(' · '))}</small></a></li>`,
        )
        .join('')}</ul>`;
}

/** Các mã cùng ngành, nhiều tiền nhất trước. Bấm dòng là đổi mã ngay trong trang (`data-s`). */
export function peersHtml(
    t: Translate,
    board: MarketBoard,
    symbol: string,
    sector: string,
): string {
    const items = board.items.filter((i) => i.symbol !== symbol);
    if (!items.length) return empty(t('symbol.noPeers'));
    const name = board.sectors.find((s) => s.code === sector)?.name ?? t('symbol.peers');
    return (
        `<table class="grid-table" data-table="peers"><thead><tr><th scope="col" class="l" title="${e(name)}" aria-label="${e(name)}">${e(shortSectorName(name))}</th>` +
        `<th scope="col">${e(t('symbol.today'))}</th><th scope="col">${e(t('symbol.month'))}</th><th scope="col">${t('symbol.valueHtml')}</th></tr></thead><tbody>` +
        items
            .map((i) => {
                const tone = toneClass(i.tone);
                const month = signClass(i.monthPct);
                return (
                    `<tr data-s="${e(i.symbol)}"><th scope="row" class="l"><a class="${tone}" title="${e(i.name)}" href="${localePath(t.locale, `/asset/${encodeURIComponent(i.symbol)}`)}">${e(i.symbol)}</a></th>` +
                    `<td class="${tone}">${points(i.changePct)}</td><td${month && ` class="${month}"`}>${points(i.monthPct)}</td><td>${e(billions(i.valueVnd))}</td></tr>`
                );
            })
            .join('') +
        '</tbody></table>'
    );
}
