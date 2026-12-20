/**
 * Dòng bảng giá dựng bằng chuỗi (chạy được ở trình duyệt): bảng theo dõi của trang mã. Mọi cột
 * tính từ `prices` (8 phiên) mà snapshot đã trả: giá là phiên cuối, tham chiếu là phiên áp cuối.
 */
import { escapeHtml as e, type MarketAsset } from '../../core/api/market';
import { boardQuote } from '../../core/api/board';
import type { Translate } from '../../core/i18n';
import {
    formatBoardChange,
    formatBoardPct,
    formatBoardPrice,
    formatBoardVolume,
} from '../../core/i18n/format';
import { compactProbabilityHtml } from './probabilityView';

/** Biểu đồ nhỏ của giá đóng cửa; dưới hai phiên thì "—". Màu theo phiên cuối so với phiên đầu. */
export function sparkSvg(values: readonly number[]): string {
    const v = values.filter((x) => Number.isFinite(x) && x > 0);
    if (v.length < 2) return '<span class="mute">—</span>';
    const lo = Math.min(...v);
    const range = Math.max(...v) - lo || 1;
    const pts = v
        .map(
            (x, i) =>
                `${((i * 90) / (v.length - 1)).toFixed(1)},${(2 + ((lo + range - x) / range) * 18).toFixed(1)}`,
        )
        .join(' ');
    const tone = v.at(-1)! > v[0] ? 'up' : v.at(-1)! < v[0] ? 'down' : 'ref';
    return `<svg class="spark ${tone}" viewBox="0 0 90 22" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`;
}

/** Thân bảng theo dõi. Danh sách rỗng là một dòng hướng dẫn. */
export function watchRowsHtml(t: Translate, items: readonly MarketAsset[]): string {
    if (!items.length) {
        return `<tr><td colspan="8" class="l mute">${e(t('watchBoard.empty'))}</td></tr>`;
    }
    return items
        .map((a) => {
            const q = boardQuote(a);
            const tone = q.tone ?? '';
            return (
                `<tr><th scope="row" class="tick ${tone}"><a href="/asset/${encodeURIComponent(a.symbol)}">${e(a.symbol)}</a></th>` +
                `<td class="num ref">${formatBoardPrice(q.ref, a.level)}</td>` +
                `<td class="num ${tone}"><b>${formatBoardPrice(q.price, a.level)}</b></td>` +
                `<td class="num ${tone}">${formatBoardChange(q.change, a.level)}</td>` +
                `<td class="num ${tone}">${formatBoardPct(q.changePct)}</td>` +
                `<td class="num">${e(formatBoardVolume(t.locale, q.volume))}</td>` +
                `<td class="l spark-cell">${sparkSvg(a.prices.map((p) => p.close))}</td>` +
                `<td class="l">${compactProbabilityHtml(t, a.forecast)}</td></tr>`
            );
        })
        .join('');
}
