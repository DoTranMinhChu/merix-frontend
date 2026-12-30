/**
 * Hai bảng "Tăng mạnh nhất" / "Giảm mạnh nhất" của một sàn. Thuần chuỗi: trang chủ dựng lần đầu ở
 * máy chủ, `dashboard.ts` dựng lại khi người dùng đổi sàn — cùng một hàm nên hai bên không lệch.
 */
import { escapeHtml as e, type MarketBreadth, type Mover } from '../../core/api/market';
import { exchangeLabel, priceLimits, priceTone } from '../../core/api/board';
import type { Translate } from '../../core/i18n';
import { formatBoardPct, formatBoardPrice, formatBoardVolume } from '../../core/i18n/format';

/**
 * Các sàn của nút chọn, theo thứ tự backend trả; sàn không còn cổ phiếu thì backend không trả. Chưa
 * có số liệu nào thì giữ một thẻ HOSE để khung có chỗ nói lý do.
 */
export const moverExchanges = (breadth: MarketBreadth): string[] =>
    breadth.items.length ? breadth.items.map((i) => i.exchange) : ['HSX'];

function rowHtml(t: Translate, m: Mover, exchange: string): string {
    // Backend không trả giá tham chiếu; suy ngược từ % thay đổi để tô trần/sàn như bảng giá.
    const ref = m.close / (1 + m.changePct / 100);
    const tone = priceTone(m.close, ref, priceLimits(ref, exchange));
    return (
        `<tr><th scope="row" class="tick ${tone}"><a href="/asset/${encodeURIComponent(m.symbol)}">${e(m.symbol)}</a></th>` +
        `<td class="num ${tone}">${formatBoardPrice(m.close, 'STOCK')}</td>` +
        `<td class="num ${tone}">${formatBoardPct(m.changePct / 100)}</td>` +
        `<td class="num">${e(formatBoardVolume(t.locale, m.volume))}</td></tr>`
    );
}

function tableHtml(t: Translate, caption: string, rows: readonly Mover[], exchange: string) {
    const body = rows.length
        ? rows.map((m) => rowHtml(t, m, exchange)).join('')
        : `<tr><td colspan="4" class="l mute">${e(t('breadth.empty'))}</td></tr>`;
    return (
        `<table><caption>${e(caption)}</caption><thead><tr>` +
        `<th scope="col">${e(t('board.code'))}</th><th scope="col">${e(t('board.price'))}</th>` +
        `<th scope="col">${e(t('board.pct'))}</th><th scope="col">${e(t('board.volume'))}</th>` +
        `</tr></thead><tbody>${body}</tbody></table>`
    );
}

/**
 * Nội dung khung top tăng/giảm cho `exchange`. Sàn vắng mặt cho hai bảng có một dòng chữ; tải lỗi
 * (`error`) thì chỉ một dòng báo lỗi.
 */
export function moversHtml(
    t: Translate,
    breadth: MarketBreadth,
    exchange: string,
    error?: string,
): string {
    if (error) return `<p class="mute">${e(error)}</p>`;
    const item = breadth.items.find((i) => i.exchange === exchange);
    const name = exchangeLabel(exchange);
    return (
        tableHtml(t, t('movers.gainers', name), item?.gainers ?? [], exchange) +
        tableHtml(t, t('movers.losers', name), item?.losers ?? [], exchange)
    );
}
