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

const MAIN_INDICES = ['VNINDEX', 'HNXINDEX', 'UPCOMINDEX'];

/** Thứ tự dải chỉ số: ba sàn theo thứ tự quen thuộc, chỉ số khác theo sau, giữ thứ tự API (A–Z). */
export function indexOrder<T extends { symbol: string }>(items: readonly T[]): T[] {
    const rank = (s: string) => {
        const i = MAIN_INDICES.indexOf(s.toUpperCase());
        return i < 0 ? MAIN_INDICES.length : i;
    };
    return [...items].sort((a, b) => rank(a.symbol) - rank(b.symbol));
}

/**
 * Bỏ chỉ số đã ngừng (HNX-Index sau 23/12/2026): giá trị cuối nằm ngoài năm phiên mới nhất. Chậm
 * vài phiên, hay chưa có giá, thì giữ: có thể chỉ là nạp dữ liệu hỏng, mất VN-Index còn tệ hơn.
 */
export function currentIndices<T extends Pick<MarketAsset, 'prices'>>(items: readonly T[]): T[] {
    const sessions = [...new Set(items.flatMap((a) => a.prices.map((p) => p.date)))].sort();
    const oldest = sessions.at(-5) ?? '';
    return items.filter((a) => !a.prices.length || a.prices.at(-1)!.date >= oldest);
}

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

/** Một dòng bảng giá: mã (màu theo `boardQuote`), [tên], tham chiếu … ô xác suất gọn. */
function quoteRow(t: Translate, a: MarketAsset, withName: boolean): string {
    const q = boardQuote(a);
    const tone = q.tone ?? '';
    return (
        `<th scope="row" class="tick ${tone}"><a href="/asset/${encodeURIComponent(a.symbol)}">${e(a.symbol)}</a></th>` +
        (withName
            ? `<td class="l mute name-cell"><span title="${e(a.name)}">${e(a.name)}</span></td>`
            : '') +
        `<td class="num ref">${formatBoardPrice(q.ref, a.level)}</td>` +
        `<td class="num ${tone}"><b>${formatBoardPrice(q.price, a.level)}</b></td>` +
        `<td class="num ${tone}">${formatBoardChange(q.change, a.level)}</td>` +
        `<td class="num ${tone}">${formatBoardPct(q.changePct)}</td>` +
        `<td class="num">${e(formatBoardVolume(t.locale, q.volume))}</td>` +
        `<td class="l spark-cell">${sparkSvg(a.prices.map((p) => p.close))}</td>` +
        `<td class="l">${compactProbabilityHtml(t, a.forecast)}</td>`
    );
}

/**
 * Thân bảng theo dõi. `saved` là số mã trong danh sách lưu: chưa lưu mã nào thì một dòng hướng
 * dẫn; đã lưu mà backend không trả dòng nào thì nói thẳng là không có số liệu.
 */
export function watchRowsHtml(t: Translate, items: readonly MarketAsset[], saved: number): string {
    if (!items.length) {
        const msg = saved ? t('watchBoard.noData') : t('watchBoard.empty');
        return `<tr><td colspan="8" class="l mute">${e(msg)}</td></tr>`;
    }
    return items.map((a) => `<tr>${quoteRow(t, a, false)}</tr>`).join('');
}

/**
 * Thân bảng giá trang chủ: thêm cột sao ở đầu và cột tên sau mã. Sao luôn vẽ rỗng; `dashboard.ts`
 * tô lại theo danh sách lưu trên trình duyệt. Danh sách rỗng là một dòng chữ `empty`.
 */
export function boardRowsHtml(t: Translate, items: readonly MarketAsset[], empty: string): string {
    if (!items.length) return `<tr><td colspan="10" class="l mute">${e(empty)}</td></tr>`;
    return items
        .map(
            (a) =>
                `<tr><td><button type="button" class="star-button" data-star="${e(a.symbol)}" aria-label="${e(t('table.watchAsset', a.symbol))}" aria-pressed="false">☆</button></td>${quoteRow(t, a, true)}</tr>`,
        )
        .join('');
}
