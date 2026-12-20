/**
 * Biểu đồ nến tạm của trang mã (bản thiết kế §5.3 mục 2), cố ý làm mỏng.
 *
 * Chủ dự án (20/12) sẽ thay nó bằng engine `@broker/chart` của `broker_intelligence`. Phần còn
 * lại của trang chỉ nói chuyện với biểu đồ qua hai hàm: `toChartBars` (đổi `PricePoint` sang
 * `ChartBar`, hình dạng `Bar` của engine) và `mountPriceChart`. Thay engine là thay thân hai hàm
 * đó; nút chọn khoảng, thanh giá và lịch sử không đọc gì bên trong biểu đồ.
 *
 * Không có crosshair, phóng to hay công cụ vẽ: engine mới sẽ mang chúng tới.
 */
import type { PricePoint } from '../../core/api/market';
import { escapeHtml as e } from '../../core/api/market';
import { priceTone, type BoardQuote } from '../../core/api/board';
import type { AssetLevel } from '../../core/api/types';
import { clientTranslations, type Translate } from '../../core/i18n';
import { formatBoardDate, formatBoardPrice, formatBoardVolume } from '../../core/i18n/format';

/** `Bar` của `@broker/chart` (`time` là epoch ms UTC), cộng cờ `partial` cho phiên thiếu mở/cao/thấp. */
export interface ChartBar {
    readonly time: number;
    readonly open: number;
    readonly high: number;
    readonly low: number;
    readonly close: number;
    readonly volume?: number;
    readonly isClosed: true;
    readonly partial: boolean;
}

export interface Candle {
    /** Tâm cây nến. */
    x: number;
    /** Bề rộng thân nến. */
    w: number;
    yOpen: number | null;
    yHigh: number | null;
    yLow: number | null;
    yClose: number;
    up: boolean;
    partial: boolean;
    point: PricePoint;
}

/** Số dương hữu hạn hoặc `null` (giá, khối lượng): nguồn đôi khi trả 0 hay số hỏng cho phiên thiếu dữ liệu. */
export const positiveOrNull = (v: number | null | undefined): number | null =>
    v != null && Number.isFinite(v) && v > 0 ? v : null;

const usable = (points: readonly PricePoint[]) =>
    points.filter((p) => positiveOrNull(p.close) !== null);

/**
 * Toạ độ nến trong khung `width` × `height` (chỉ phần giá; cột khối lượng do người vẽ tự đặt).
 * Bỏ phiên có giá đóng cửa hỏng; dưới hai phiên thì `null`. Khoảng giá lấy từ cao/thấp, phiên
 * thiếu thì từ giá đóng cửa, nên phiên thiếu không bao giờ kéo trục về 0.
 */
export function candleGeometry(
    points: readonly PricePoint[],
    width: number,
    height: number,
): { candles: Candle[]; min: number; max: number; volMax: number; partialCount: number } | null {
    const rows = usable(points);
    if (rows.length < 2) return null;
    let lo = Infinity;
    let hi = -Infinity;
    let volMax = 0;
    for (const p of rows) {
        hi = Math.max(hi, p.close, positiveOrNull(p.high) ?? p.close);
        lo = Math.min(lo, p.close, positiveOrNull(p.low) ?? p.close);
        volMax = Math.max(volMax, positiveOrNull(p.volume) ?? 0);
    }
    const pad = (hi - lo) * 0.05 || hi * 0.01;
    const min = lo - pad;
    const max = hi + pad;
    const y = (v: number | null) => (v === null ? null : ((max - v) / (max - min)) * height);
    const cw = width / rows.length;
    let partialCount = 0;
    const candles = rows.map((p, i): Candle => {
        const open = positiveOrNull(p.open);
        const partial =
            open === null || positiveOrNull(p.high) === null || positiveOrNull(p.low) === null;
        if (partial) partialCount++;
        const before = open ?? rows[i - 1]?.close ?? p.close;
        return {
            x: i * cw + cw / 2,
            w: cw * 0.7,
            yOpen: y(open),
            yHigh: y(positiveOrNull(p.high)),
            yLow: y(positiveOrNull(p.low)),
            yClose: y(p.close)!,
            up: p.close >= before,
            partial,
            point: p,
        };
    });
    return { candles, min, max, volMax, partialCount };
}

const W = 800;
const PRICE_H = 300;
const VOL_H = 60;
const H = PRICE_H + VOL_H + 10;
const f2 = (v: number) => v.toFixed(2);

/**
 * Toàn bộ thân biểu đồ dưới dạng chuỗi HTML: nến kèm cột khối lượng, đường tham chiếu nét đứt,
 * nhãn giá cuối ở trục phải, vạch xám cho phiên thiếu kèm một dòng ghi chú, và dòng hiện phiên
 * khi di chuột. `limits` là trần/sàn của thanh giá (`boardQuote`), để nhãn giá cuối cùng màu với
 * thanh giá. SVG giãn theo khung (`preserveAspectRatio="none"`); chữ trục nằm ngoài SVG để
 * không bị kéo méo.
 */
export function candleChartSvg(
    t: Translate,
    points: readonly PricePoint[],
    ref: number | null,
    level: AssetLevel,
    limits: BoardQuote['limits'],
): string {
    const g = candleGeometry(points, W, PRICE_H);
    if (!g) return `<p class="mute cw-empty">${e(t('chart.needTwoSessionsLong'))}</p>`;
    const { candles, min, max, volMax } = g;
    const y = (v: number) => ((max - v) / (max - min)) * PRICE_H;
    let s = '';
    for (let k = 0; k <= 4; k++) {
        const gy = f2((PRICE_H * k) / 4);
        s += `<line class="grid" x1="0" x2="${W}" y1="${gy}" y2="${gy}"/>`;
    }
    if (positiveOrNull(ref) !== null && ref! >= min && ref! <= max) {
        const ry = f2(y(ref!));
        s += `<line class="ref" x1="0" x2="${W}" y1="${ry}" y2="${ry}" stroke-dasharray="4 4"/>`;
    }
    for (const c of candles) {
        const tone = c.partial ? 'mute' : c.up ? 'up' : 'down';
        const left = f2(c.x - c.w / 2);
        if (c.partial) {
            s += `<line class="tick-partial" x1="${left}" x2="${f2(c.x + c.w / 2)}" y1="${f2(c.yClose)}" y2="${f2(c.yClose)}"/>`;
        } else {
            const top = Math.min(c.yOpen!, c.yClose);
            const body = Math.max(1, Math.abs(c.yOpen! - c.yClose));
            s += `<g class="${tone}"><line x1="${f2(c.x)}" x2="${f2(c.x)}" y1="${f2(c.yHigh!)}" y2="${f2(c.yLow!)}"/><rect x="${left}" y="${f2(top)}" width="${f2(c.w)}" height="${f2(body)}"/></g>`;
        }
        const vh = volMax > 0 ? ((positiveOrNull(c.point.volume) ?? 0) / volMax) * VOL_H : 0;
        s += `<rect class="vol" x="${left}" y="${f2(H - vh)}" width="${f2(c.w)}" height="${f2(vh)}" data-tone="${tone}"/>`;
    }
    const pct = (v: number) => `${((v / H) * 100).toFixed(2)}%`;
    const axis = [0, 1, 2, 3, 4]
        .map((k) => {
            const v = max - ((max - min) * k) / 4;
            return `<span style="top:${pct(y(v))}">${e(formatBoardPrice(v, level))}</span>`;
        })
        .join('');
    const first = candles[0].point;
    const last = candles.at(-1)!.point;
    const lastTone = positiveOrNull(ref) === null ? 'ref' : priceTone(last.close, ref!, limits);
    const n = candles.length;
    const dates = [0, 0.25, 0.5, 0.75, 1]
        .map(
            (q) =>
                `<span>${e(formatBoardDate(t.locale, candles[Math.round(q * (n - 1))].point.date))}</span>`,
        )
        .join('');
    const label = t(
        'candles.ariaLabel',
        n,
        formatBoardDate(t.locale, first.date),
        formatBoardDate(t.locale, last.date),
        formatBoardPrice(first.close, level),
        formatBoardPrice(last.close, level),
    );
    const note = g.partialCount
        ? `<p class="mute cw-note">${e(t('candles.partialNote', g.partialCount))}</p>`
        : '';
    return (
        `<div class="cw"><div class="cw-plot" role="img" aria-label="${e(label)}">` +
        `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${s}</svg></div>` +
        `<div class="axis num">${axis}<span class="last" data-tone="${lastTone}" style="top:${pct(y(last.close))}">${e(formatBoardPrice(last.close, level))}</span></div></div>` +
        `<div class="dates num">${dates}</div>${note}` +
        `<p class="mute cw-hover" data-hover>${e(t('chart.hoverHint'))}</p>`
    );
}

/** Bộ chuyển sang hình dạng `Bar` của engine. Phiên thiếu mở/cao/thấp lấy giá đóng cửa cho cả ba. */
export function toChartBars(points: readonly PricePoint[]): ChartBar[] {
    return usable(points).map((p) => {
        const partial =
            positiveOrNull(p.open) === null ||
            positiveOrNull(p.high) === null ||
            positiveOrNull(p.low) === null;
        const volume = positiveOrNull(p.volume) ?? undefined;
        return {
            time: Date.parse(p.date),
            open: partial ? p.close : p.open!,
            high: partial ? p.close : p.high!,
            low: partial ? p.close : p.low!,
            close: p.close,
            ...(volume === undefined ? {} : { volume }),
            isClosed: true,
            partial,
        };
    });
}

/** Chiều ngược của `toChartBars`, chỉ để renderer tạm này vẽ lại từ `ChartBar`. */
function toPoints(bars: readonly ChartBar[]): PricePoint[] {
    return bars.map((b) => ({
        date: new Date(b.time).toISOString().slice(0, 10),
        open: b.partial ? null : b.open,
        high: b.partial ? null : b.high,
        low: b.partial ? null : b.low,
        close: b.close,
        volume: b.volume ?? null,
    }));
}

/**
 * Ranh giới thay được: gắn biểu đồ vào `el`. Di chuột chỉ hiện ngày, giá đóng cửa và khối lượng
 * của phiên dưới con trỏ.
 */
export function mountPriceChart(
    el: HTMLElement,
    bars: readonly ChartBar[],
    opts: { ref: number | null; level: AssetLevel; limits: BoardQuote['limits'] },
): { update(bars: readonly ChartBar[]): void; destroy(): void } {
    const t = clientTranslations();
    let shown: PricePoint[] = [];
    const update = (next: readonly ChartBar[]) => {
        shown = toPoints(next);
        el.innerHTML = candleChartSvg(t, shown, opts.ref, opts.level, opts.limits);
    };
    const move = (event: PointerEvent) => {
        const plot = el.querySelector('svg');
        const out = el.querySelector('[data-hover]');
        if (!plot || !out || !shown.length) return;
        const box = plot.getBoundingClientRect();
        const i = Math.floor(((event.clientX - box.left) / box.width) * shown.length);
        const p = shown[Math.min(shown.length - 1, Math.max(0, i))];
        out.textContent = t(
            'chart.pointLabel',
            formatBoardDate(t.locale, p.date),
            formatBoardPrice(p.close, opts.level),
            formatBoardVolume(t.locale, p.volume),
        );
    };
    const leave = () => {
        const out = el.querySelector('[data-hover]');
        if (out) out.textContent = t('chart.hoverHint');
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    update(bars);
    return {
        update,
        destroy() {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerleave', leave);
            el.innerHTML = '';
        },
    };
}

/**
 * Thống kê của 63 phiên cuối (bản thiết kế §5.3 mục 6). Cao/thấp bỏ giá trị null; phiên thiếu
 * cao/thấp vẫn góp giá đóng cửa, vì đó cũng là một mức giá đã khớp. Khối lượng trung bình tính
 * trên 20 phiên cuối, bỏ phiên không có khối lượng; không còn phiên nào thì `null`, không phải 0.
 */
export function priceStats(points: readonly PricePoint[]): {
    high: number;
    low: number;
    change: number | null;
    avgVolume: number | null;
    up: number;
    down: number;
} | null {
    const rows = usable(points).slice(-63);
    if (!rows.length) return null;
    let up = 0;
    let down = 0;
    for (let i = 1; i < rows.length; i++) {
        if (rows[i].close > rows[i - 1].close) up++;
        else if (rows[i].close < rows[i - 1].close) down++;
    }
    const vols = rows
        .slice(-20)
        .map((p) => p.volume)
        .filter((v): v is number => v !== null && Number.isFinite(v));
    return {
        high: Math.max(...rows.map((p) => Math.max(p.close, positiveOrNull(p.high) ?? p.close))),
        low: Math.min(...rows.map((p) => Math.min(p.close, positiveOrNull(p.low) ?? p.close))),
        change: rows.length > 1 ? rows.at(-1)!.close / rows[0].close - 1 : null,
        avgVolume: vols.length ? vols.reduce((a, b) => a + b, 0) / vols.length : null,
        up,
        down,
    };
}
