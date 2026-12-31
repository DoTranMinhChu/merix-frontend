/**
 * Dòng bảng giá dựng bằng chuỗi: máy chủ dựng 250 dòng đầu, trình duyệt dựng thêm mã đang theo dõi
 * nằm ngoài 250, cùng một hàm nên hai bên không lệch. Cột và màu ở `home.css` (`.board-table`).
 */
import { chanceClass } from '@core/api/m0';
import { escapeHtml as e } from '@core/api/market';
import type { BoardItem, MarketBoard, SessionTone } from '@core/api/marketBoard';
import { localePath, type Translate } from '@core/i18n';
import {
    formatBoardPct,
    formatBoardPrice,
    formatProbabilityInt,
    shortCompanyName,
    NO_VALUE,
} from '@core/i18n/format';

const fixed = [0, 1].map(
    (digits) =>
        new Intl.NumberFormat('en-US', {
            minimumFractionDigits: digits,
            maximumFractionDigits: digits,
        }),
);

const TONE_CLASS: Record<SessionTone, string> = {
    UP: 'tone-up',
    DOWN: 'tone-down',
    FLAT: 'tone-flat',
    CEILING: 'tone-ceiling',
    FLOOR: 'tone-floor',
};

/** Màu của mã, giá và phần trăm hôm nay. */
export const toneClass = (tone: SessionTone): string => TONE_CLASS[tone];

/** Xanh, đỏ cho các quãng dài và dòng tiền; không có số hay số viết ra (hai số lẻ) là 0 thì không tô. */
export function signClass(value: number | null): string {
    if (value === null || Math.round(Math.abs(value) * 100) === 0) return '';
    return value > 0 ? 'tone-up' : 'tone-down';
}

/** `1.23` là `+1.23%`. */
export const points = (value: number | null): string =>
    value === null ? NO_VALUE : formatBoardPct(value / 100);

/** Đồng → tỷ đồng, một chữ số lẻ (hay `digits`). Có tiền mà làm tròn ra 0 thì viết `<0.1`: chưa thoát HTML. */
export function billions(vnd: number | null, digits: 0 | 1 = 1): string {
    if (vnd === null) return NO_VALUE;
    const least = digits ? 0.1 : 1;
    return vnd > 0 && vnd / 1e9 < least / 2 ? `<${least}` : fixed[digits]!.format(vnd / 1e9);
}

/** Dòng tiền ròng, tỷ đồng có dấu. Dưới 0.05 tỷ viết là `0.0` nên cũng không tô màu. */
export function netFlow(vnd: number | null): { text: string; tone: string } {
    if (vnd === null) return { text: NO_VALUE, tone: '' };
    const tenths = Math.round(vnd / 1e8);
    const text = fixed[1]!.format(Math.abs(tenths) / 10);
    return {
        text: tenths > 0 ? `+${text}` : tenths < 0 ? `\u2212${text}` : text,
        tone: signClass(tenths),
    };
}

/** Ngày của các số khối ngoại khi chúng còn là của phiên trước (khoảng 15:46–22:00), không thì null. */
export const lateForeignDate = ({ foreignDate, tradingDate }: MarketBoard): string | null =>
    foreignDate !== tradingDate ? foreignDate : null;

/** Phần trăm nguyên; không có dự báo thì `–`, không bao giờ 50%. */
export const chance = (probability: number | null): string =>
    probability === null ? NO_VALUE : formatProbabilityInt(probability);

/**
 * Thuộc tính `d` của đường giá trong khung `w`×`h`, toạ độ nguyên và tương đối nên 63 phiên chỉ dài
 * khoảng 200 ký tự. Dưới hai giá thì rỗng.
 */
export function sparkPath(values: number[], w: number, h: number): string {
    if (values.length < 2) return '';
    const lo = Math.min(...values);
    const range = Math.max(...values) - lo;
    const at = (v: number, i: number) => [
        Math.round((i * w) / (values.length - 1)),
        Math.round(range ? h - ((v - lo) / range) * h : h / 2),
    ];
    let [x, y] = at(values[0]!, 0) as [number, number];
    let d = `M${x} ${y}l`;
    values.slice(1).forEach((v, i) => {
        const [nx, ny] = at(v, i + 1) as [number, number];
        d += `${i ? ' ' : ''}${nx - x}${ny < y ? '' : ' '}${ny - y}`;
        [x, y] = [nx, ny];
    });
    return d;
}

/** Khung toạ độ của đường giá; CSS co nó về đúng ô. Rộng 124 để 63 phiên cách đều 2 đơn vị. */
const SPARK = { w: 124, h: 54 };

/** Từ mức này (so với trung bình 20 phiên trước) khối lượng có dấu bùng nổ. */
export const BURST_RATIO = 2;

/**
 * Các số để xếp và lọc trong trình duyệt, ghi ở `data-k` của dòng theo đúng thứ tự này, rồi tới mã
 * ngành. Ô trong bảng đã làm tròn nên không xếp theo chữ được.
 */
export const SORT_KEYS = [
    'changePct',
    'probabilityUp',
    'weekPct',
    'monthPct',
    'valueVnd',
    'volume',
    'foreignNetVnd',
    'volumeRatio',
] as const satisfies readonly (keyof BoardItem)[];

/** Một dòng `<tr>`: sao, mã, tên, giá, hôm nay, khả năng tăng, 1 tuần, 1 tháng, giá trị, khối lượng, khối ngoại, 3 tháng. */
export function rowHtml(item: BoardItem, t: Translate): string {
    const tone = toneClass(item.tone);
    const symbol = e(item.symbol);
    const limit =
        item.tone === 'CEILING'
            ? t('search.atCeiling')
            : item.tone === 'FLOOR'
              ? t('search.atFloor')
              : '';
    const net = netFlow(item.foreignNetVnd);
    const burst =
        (item.volumeRatio ?? 0) >= BURST_RATIO
            ? `<svg class="burst" viewBox="0 0 9 10" role="img"><title>${e(t('board.burst'))}</title><path d="M0 7h2v3H0zM3.5 6h2v4h-2zM7 0h2v10H7z"/></svg>`
            : '';
    // Gọn vì có 250 dòng: `450390000000` ghi là `45039e7`, `Number()` đọc lại đúng.
    const keys = SORT_KEYS.map((k) =>
        String(item[k] === null ? '' : +item[k].toPrecision(6)).replace(
            /0{3,}$/,
            (zeros) => `e${zeros.length}`,
        ),
    );
    const spark = sparkPath(item.spark, SPARK.w, SPARK.h);
    const up = item.probabilityUp;
    const sure = up === null ? 'none' : chanceClass(item.forecastState, up);
    const toned = (value: number | null) => {
        const cls = signClass(value);
        return `<td${cls && ` class="${cls}"`}>${points(value)}</td>`;
    };
    return (
        `<tr data-s="${symbol}" data-k="${keys.join()},${e(item.sector)}">` +
        `<td><button class="star" data-star="${symbol}" aria-pressed="false" title="${e(t('table.watchAsset', item.symbol))}"></button></td>` +
        `<th scope="row"><a class="${tone}" href="${localePath(t.locale, `/asset/${encodeURIComponent(item.symbol)}`)}">${symbol}</a></th>` +
        `<td title="${e(item.name)}">${e(shortCompanyName(item.name))}</td>` +
        `<td class="${tone}">${formatBoardPrice(item.close, 'STOCK')}${limit && `<span class="sr-only"> ${e(limit)}</span>`}</td>` +
        `<td class="${tone}">${points(item.changePct)}</td>` +
        `<td${sure && ` class="${sure}"`}>${chance(up)}</td>` +
        toned(item.weekPct) +
        toned(item.monthPct) +
        `<td>${e(billions(item.valueVnd))}</td>` +
        `<td>${burst}${item.volume === null ? NO_VALUE : fixed[0]!.format(item.volume)}</td>` +
        `<td${net.tone && ` class="${net.tone}"`}>${net.text}</td>` +
        `<td>${spark && `<svg viewBox="0 0 ${SPARK.w} ${SPARK.h}" preserveAspectRatio="none" aria-hidden="true"><path d="${spark}"/></svg>`}</td></tr>`
    );
}
