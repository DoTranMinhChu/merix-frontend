import type { BarSeriesStore } from '../data/series-store.js';
import type { PriceScale } from '../scales/price-scale.js';
import type { TimeScale } from '../scales/time-scale.js';
import type { EpochMs, Rect } from '../types.js';
import { CHART_FONT } from './font.js';
import { dateFormat, numberFormat } from './intl.js';

/** Px. */
export const MIN_TIME_LABEL_SPACING = 72;

/** Px. */
export const MIN_PRICE_LABEL_SPACING = 50;

/** Px, cho các khung dưới khung giá, vốn thấp hơn. */
export const PANE_PRICE_LABEL_SPACING = 28;

/** Số nhãn tối thiểu, dù khung thấp. */
export const MIN_PRICE_TICKS = 3;

export interface PriceTickOptions {
    /** Px. Mặc định `MIN_PRICE_LABEL_SPACING`. */
    readonly minSpacing?: number;
    /** Mặc định `MIN_PRICE_TICKS`. */
    readonly minTicks?: number;
}

const ONE_DAY_MS = 86_400_000;

/** Dùng khi host không đưa múi giờ của sàn. */
export const DEFAULT_TIME_ZONE = 'UTC';

/**
 * Trọng số của nến: ranh giới lịch lớn nhất giữa nó và nến trước. Chỗ chật thì trọng số cao được
 * giữ nhãn.
 */
export const TIME_WEIGHTS = {
    minute: 10,
    /** Đúng khắc 15 phút. */
    quarterHour: 20,
    hour: 30,
    day: 50,
    month: 60,
    year: 70,
} as const;

export interface TimeTick {
    readonly x: number;
    readonly label: string;
    readonly time: EpochMs;
    readonly index: number;
    readonly weight?: number;
    /** Cho ranh giới năm. */
    readonly bold?: boolean;
}

export interface PriceTick {
    readonly y: number;
    readonly label: string;
    readonly value: number;
}

export interface AxisStyle {
    readonly textColor: string;
    readonly lineColor: string;
    readonly font: string;
    readonly tickLength: number;
    readonly labelPadding: number;
}

export const DEFAULT_AXIS_STYLE: AxisStyle = {
    textColor: '#B2B5BE',
    lineColor: '#2A2E39',
    font: CHART_FONT,
    // Lưới đã chỉ vị trí nên không cần vạch.
    tickLength: 0,
    labelPadding: 8,
};

/**
 * Nhãn chỉ lấy từ thời điểm có nến thật. Trục chia thành các ô `stride` nến tính từ nến đầu của kho
 * (không theo khung nhìn, nên cuộn không đổi nến nào có nhãn); mỗi ô đưa ra nến có trọng số cao
 * nhất.
 */
export function timeTicks(
    store: BarSeriesStore,
    timeScale: TimeScale,
    rect: Rect,
    locale: string,
    timeZone = DEFAULT_TIME_ZONE,
): TimeTick[] {
    if (store.length === 0 || rect.width <= 0) return [];

    const visible = timeScale.visibleLogicalRange();
    const first = Math.max(0, Math.ceil(visible.from));
    const last = Math.min(store.length - 1, Math.floor(visible.to));
    if (last < first) return [];

    const spacing = timeScale.barSpacing();
    if (spacing <= 0) return [];

    const stride = Math.max(1, Math.ceil(MIN_TIME_LABEL_SPACING / spacing));
    const calendar = calendarFor(timeZone);
    const text = labelFormatter(locale, timeZone);
    const intraday = isIntraday(store, first, last);

    // Lấy thêm một ô mỗi bên, để ô nằm trên mép được quyết theo mọi nến của nó.
    const firstSlot = Math.max(0, Math.floor(first / stride) - 1);
    const lastSlot = Math.floor(last / stride) + 1;

    const picks: { index: number; weight: number }[] = [];
    for (let slot = firstSlot; slot <= lastSlot; slot += 1) {
        const from = slot * stride;
        const to = Math.min(store.length - 1, from + stride - 1);
        let best = -1;
        let bestWeight = -1;
        for (let index = from; index <= to; index += 1) {
            const weight = weightAt(store, index, calendar, intraday);
            // Lớn hơn hẳn: bằng nhau thì giữ nến đầu ô, để các nhãn cách đều.
            if (weight > bestWeight) {
                best = index;
                bestWeight = weight;
            }
        }
        if (best !== -1) picks.push({ index: best, weight: bestWeight });
    }

    // Hai nhãn quá gần thì bỏ nhãn nhẹ hơn. Chỉ xảy ra giữa hai ô kề nên không lan khắp trục.
    const minGap = MIN_TIME_LABEL_SPACING / spacing;
    const kept: { index: number; weight: number }[] = [];
    for (const pick of picks) {
        const previous = kept[kept.length - 1];
        if (previous === undefined || pick.index - previous.index >= minGap - 1e-9) {
            kept.push(pick);
        } else if (pick.weight > previous.weight) {
            kept[kept.length - 1] = pick;
        }
    }

    const ticks: TimeTick[] = [];
    for (const { index, weight } of kept) {
        const bar = store.at(index);
        if (bar === undefined) continue;

        const x = rect.x + timeScale.indexToX(index);
        if (x < rect.x || x > rect.x + rect.width) continue;

        ticks.push({
            index,
            time: bar.time,
            x,
            label: text(bar.time, weight),
            weight,
            bold: weight >= TIME_WEIGHTS.year,
        });
    }

    return ticks;
}

/** Suy từ khoảng cách nến, vì biểu đồ không được cho biết khung thời gian. */
function isIntraday(store: BarSeriesStore, first: number, last: number): boolean {
    const a = store.at(first);
    const b = store.at(Math.min(last, first + 1));
    if (a === undefined || b === undefined || b.time === a.time) {
        // Chỉ một nến trong khung nhìn thì hỏi cả kho.
        const head = store.at(0);
        const next = store.at(1);
        if (head === undefined || next === undefined) return false;
        return next.time - head.time < ONE_DAY_MS;
    }
    return b.time - a.time < ONE_DAY_MS;
}

interface CalendarFields {
    readonly year: number;
    readonly month: number;
    readonly day: number;
    readonly hour: number;
    readonly minute: number;
}

type Calendar = (time: EpochMs) => CalendarFields;

/** Theo múi giờ. */
const calendars = new Map<string, Calendar>();

/** Đầy thì xoá hết. */
const CALENDAR_CACHE_LIMIT = 200_000;

/** Nhớ theo thời điểm: `formatToParts` chậm mà cuộn hỏi lại cùng các nến ở mỗi khung hình. */
function calendarFor(timeZone: string): Calendar {
    const existing = calendars.get(timeZone);
    if (existing !== undefined) return existing;

    const format = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        hourCycle: 'h23',
    });
    const cache = new Map<number, CalendarFields>();

    const split: Calendar = (time) => {
        const hit = cache.get(time);
        if (hit !== undefined) return hit;

        const fields = { year: 0, month: 0, day: 0, hour: 0, minute: 0 };
        for (const part of format.formatToParts(time)) {
            if (part.type in fields) fields[part.type as keyof typeof fields] = Number(part.value);
        }
        // Một số trình duyệt trả "24" cho nửa đêm kể cả với h23.
        if (fields.hour === 24) fields.hour = 0;

        if (cache.size >= CALENDAR_CACHE_LIMIT) cache.clear();
        cache.set(time, fields);
        return fields;
    };

    calendars.set(timeZone, split);
    return split;
}

/** Ranh giới lịch lớn nhất giữa nến `index` và nến trước nó. */
function weightAt(
    store: BarSeriesStore,
    index: number,
    calendar: Calendar,
    intraday: boolean,
): number {
    const bar = store.at(index);
    if (bar === undefined) return -1;
    const previous = index > 0 ? store.at(index - 1) : undefined;

    // Nến đầu của kho được coi là một ranh giới, để mép trái có tên tháng hay năm.
    if (previous === undefined) {
        if (intraday) return TIME_WEIGHTS.minute;
        return calendar(bar.time).month === 1 ? TIME_WEIGHTS.year : TIME_WEIGHTS.month;
    }

    const now = calendar(bar.time);
    const before = calendar(previous.time);
    if (now.year !== before.year) return TIME_WEIGHTS.year;
    if (now.month !== before.month) return TIME_WEIGHTS.month;
    if (now.day !== before.day) return TIME_WEIGHTS.day;
    if (now.hour !== before.hour) return TIME_WEIGHTS.hour;
    if (now.minute % 15 === 0) return TIME_WEIGHTS.quarterHour;
    return TIME_WEIGHTS.minute;
}

/** Theo trọng số: "2024", "Feb", "14" hay "09:15". */
function labelFormatter(
    locale: string,
    timeZone: string,
): (time: EpochMs, weight: number) => string {
    const year = dateFormat(locale, { year: 'numeric', timeZone });
    const month = dateFormat(locale, { month: 'short', timeZone });
    const day = dateFormat(locale, { day: 'numeric', timeZone });
    const clock = dateFormat(locale, {
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        timeZone,
    });

    return (time, weight) => {
        if (weight >= TIME_WEIGHTS.year) return year.format(time);
        if (weight >= TIME_WEIGHTS.month) return month.format(time);
        if (weight >= TIME_WEIGHTS.day) return day.format(time);
        return clock.format(time);
    };
}

/** Số nhãn tính theo chiều cao vùng vẽ, không theo chiều cao khung, kẻo lề ép các nhãn sát nhau. */
export function priceTicks(
    priceScale: PriceScale,
    rect: Rect,
    locale: string,
    /** Null: theo bước. */
    precision: number | null = null,
    /** Viết gọn: "100M" thay cho "100,000,000". */
    compact = false,
    options: PriceTickOptions = {},
): PriceTick[] {
    if (rect.height <= 0) return [];

    const range = priceScale.visibleRange();
    if (!(range.max - range.min > 0)) return [];

    const plotHeight = Math.abs(priceScale.priceToY(range.min) - priceScale.priceToY(range.max));
    if (plotHeight <= 0) return [];

    const spacing = options.minSpacing ?? MIN_PRICE_LABEL_SPACING;
    const minTicks = options.minTicks ?? MIN_PRICE_TICKS;
    const maxTicks = Math.max(1, Math.floor(plotHeight / spacing));
    // Không đòi nhiều nhãn hơn chỗ có.
    const wanted = Math.min(minTicks, Math.max(1, Math.floor(plotHeight / (spacing / 2))));

    const mode = priceScale.mode();
    const relabelled = mode === 'percentage' || mode === 'indexed';
    // Trục phần trăm hay chỉ số chia theo số nó in rồi đổi ngược về giá, để số in tròn.
    const toLabel = (price: number): number | null => priceScale.labelFor(price);
    const fromLabel = (label: number): number | null => {
        const baseline = priceScale.baseline();
        if (baseline === null || baseline === 0) return null;
        return mode === 'indexed' ? (label / 100) * baseline : (1 + label / 100) * baseline;
    };

    let low = range.min;
    let high = range.max;
    if (relabelled) {
        const a = toLabel(range.min);
        const b = toLabel(range.max);
        if (a === null || b === null) return [];
        low = Math.min(a, b);
        high = Math.max(a, b);
    }
    const span = high - low;
    if (!(span > 0)) return [];

    // Trục phần trăm bỏ bước 2.5, để mọi nhãn là bội của một nửa.
    const ladder = mode === 'percentage' ? STEPS_125 : STEPS_1_2_25_5;
    let step = niceStep(span / maxTicks, ladder);
    // Quá ít nhãn: lấy bước lớn nhất cho đủ số tối thiểu.
    if (Math.floor(span / step) < wanted) step = niceStepDown(span / wanted, ladder);

    // Intl ném lỗi khi quá 20 chữ số thập phân, mà phóng nhiều lần có thể đẩy bước xuống dưới
    // 1e-20. Trục đổi nhãn dùng số chữ số riêng, không theo độ chính xác của giá.
    const decimals = relabelled
        ? 2
        : (precision ??
          Math.min(20, Math.max(0, -Math.floor(Math.log10(step)) + (isQuarter(step) ? 1 : 0))));

    const formatter = compact
        ? numberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
        : numberFormat(locale, {
              minimumFractionDigits: decimals,
              maximumFractionDigits: decimals,
          });

    const firstValue = Math.ceil(low / step) * step;
    const ticks: PriceTick[] = [];

    for (let i = 0; ; i += 1) {
        // Tính từ chỉ số thay vì cộng dồn, để không trôi số lẻ.
        const shown = snap(firstValue + i * step);
        if (shown > high + step * 1e-9) break;

        const value = relabelled ? fromLabel(shown) : shown;
        if (value !== null) {
            const y = rect.y + priceScale.priceToY(value);
            if (y >= rect.y - 1e-6 && y <= rect.y + rect.height + 1e-6) {
                // Kiểu thang chỉ đổi chữ in ra, vị trí vẫn theo giá.
                ticks.push({
                    value,
                    y,
                    // Âm không in ra thành "-0.00%".
                    label: formatter.format(shown === 0 ? 0 : shown) + suffixFor(priceScale),
                });
            }
        }

        if (i > 1_000) break; // Chặn vòng lặp vô hạn khi bước bất thường.
    }

    return ticks;
}

/** "%" cho trục phần trăm, rỗng cho trục khác. */
function suffixFor(priceScale: PriceScale): string {
    return priceScale.mode() === 'percentage' ? '%' : '';
}

/** Bội của luỹ thừa 10. */
const STEPS_1_2_25_5 = [1, 2, 2.5, 5, 10] as const;
const STEPS_125 = [1, 2, 5, 10] as const;

/** Bước 2.5 cần thêm một chữ số thập phân. */
function isQuarter(step: number): boolean {
    const magnitude = 10 ** Math.floor(Math.log10(step));
    return Math.abs(step / magnitude - 2.5) < 1e-9;
}

/** Làm tròn lên bước gần nhất trong `ladder`. */
function niceStep(raw: number, ladder: readonly number[] = STEPS_1_2_25_5): number {
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    const normalized = raw / magnitude;
    const nice = ladder.find((candidate) => normalized <= candidate + 1e-9) ?? 10;
    return nice * magnitude;
}

/** Làm tròn xuống: bước lớn nhất không quá `raw`. */
function niceStepDown(raw: number, ladder: readonly number[] = STEPS_1_2_25_5): number {
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    const normalized = raw / magnitude;
    const nice = [...ladder].reverse().find((candidate) => candidate <= normalized + 1e-9) ?? 1;
    return nice * magnitude;
}

function snap(value: number): number {
    return Number(value.toPrecision(12));
}

export function drawTimeAxis(
    ctx: CanvasRenderingContext2D,
    ticks: readonly TimeTick[],
    rect: Rect,
    style: AxisStyle,
): void {
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();

    ctx.strokeStyle = style.lineColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rect.x, Math.round(rect.y) + 0.5);
    ctx.lineTo(rect.x + rect.width, Math.round(rect.y) + 0.5);
    ctx.stroke();

    ctx.fillStyle = style.textColor;
    ctx.textAlign = 'center';

    // Không có vạch thì chữ ở giữa dải, có vạch thì treo dưới vạch.
    const ticked = style.tickLength > 0;
    ctx.textBaseline = ticked ? 'top' : 'middle';
    const textY = ticked ? rect.y + style.tickLength + 2 : rect.y + rect.height / 2;

    for (const tick of ticks) {
        if (ticked) {
            ctx.beginPath();
            ctx.moveTo(Math.round(tick.x) + 0.5, rect.y);
            ctx.lineTo(Math.round(tick.x) + 0.5, rect.y + style.tickLength);
            ctx.stroke();
        }
        // Năm in đậm.
        ctx.font = tick.bold === true ? `bold ${style.font}` : style.font;
        // Nhãn bị mép cắt thì bỏ hẳn, kẻo đọc thành chữ khác.
        const half = ctx.measureText(tick.label).width / 2;
        if (tick.x - half < rect.x || tick.x + half > rect.x + rect.width) continue;
        ctx.fillText(tick.label, tick.x, textY);
    }

    ctx.restore();
}

export function drawPriceAxis(
    ctx: CanvasRenderingContext2D,
    ticks: readonly PriceTick[],
    rect: Rect,
    style: AxisStyle,
): void {
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();

    ctx.strokeStyle = style.lineColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(rect.x) + 0.5, rect.y);
    ctx.lineTo(Math.round(rect.x) + 0.5, rect.y + rect.height);
    ctx.stroke();

    ctx.fillStyle = style.textColor;
    ctx.font = style.font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    for (const tick of ticks) {
        if (style.tickLength > 0) {
            ctx.beginPath();
            ctx.moveTo(rect.x, Math.round(tick.y) + 0.5);
            ctx.lineTo(rect.x + style.tickLength, Math.round(tick.y) + 0.5);
            ctx.stroke();
        }
        ctx.fillText(tick.label, rect.x + style.tickLength + style.labelPadding, tick.y);
    }

    ctx.restore();
}
