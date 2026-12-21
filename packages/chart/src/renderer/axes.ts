import type { BarSeriesStore } from '../data/series-store.js';
import type { PriceScale } from '../scales/price-scale.js';
import type { TimeScale } from '../scales/time-scale.js';
import type { EpochMs, Rect } from '../types.js';
import { CHART_FONT } from './font.js';

/** Minimum horizontal distance between time labels, in CSS pixels. */
export const MIN_TIME_LABEL_SPACING = 72;

/** Minimum vertical distance between price labels, in CSS pixels. */
export const MIN_PRICE_LABEL_SPACING = 50;

/**
 * The same, in a pane under the prices. An indicator pane is short, and at
 * fifty pixels apart an RSI showed one label or none (K-41, IND-11).
 */
export const PANE_PRICE_LABEL_SPACING = 28;

/** Labels a price axis shows however short its pane, so it can still be read. */
export const MIN_PRICE_TICKS = 3;

export interface PriceTickOptions {
    /** Closest two labels may sit, in CSS pixels. Default `MIN_PRICE_LABEL_SPACING`. */
    readonly minSpacing?: number;
    /** Fewest labels to aim for, room permitting. Default `MIN_PRICE_TICKS`. */
    readonly minTicks?: number;
}

const ONE_DAY_MS = 86_400_000;

/**
 * Bars carry UTC timestamps; labels are read by a human in an exchange's
 * session. HOSE runs UTC+7, so an unqualified UTC label writes the 09:00 open
 * as 02:00 — correct, and useless. Callers pass the exchange's zone.
 */
export const DEFAULT_TIME_ZONE = 'UTC';

/**
 * How significant a bar's timestamp is: the largest calendar boundary it
 * crosses relative to the bar before it.
 *
 * A higher weight wins a contested patch of axis, so a year or a month gets its
 * label even where a day beside it would also fit — the way TradingView's axis
 * reads "2024 · Feb · 12 · 19 · Mar" rather than eight dates in a row.
 */
export const TIME_WEIGHTS = {
    minute: 10,
    /** On a quarter hour. */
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
    /** How significant the boundary is — see `TIME_WEIGHTS`. */
    readonly weight?: number;
    /** Drawn heavier: a year boundary, the coarsest thing the axis can say. */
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
    // TradingView draws no tick marks; the grid already says where a label is.
    tickLength: 0,
    labelPadding: 8,
};

/**
 * Time labels for the visible window.
 *
 * Labels come from timestamps that actually exist in the store, never from
 * walking wall-clock time at a fixed interval. Walking the clock would place a
 * label on a Saturday, inside Tết, or in the middle of a trading halt — all
 * routine in this market — and the label would point at horizontal space no bar
 * occupies.
 *
 * The axis is cut into fixed slots of `stride` bars, counted from the first bar
 * in the store, and each slot offers its most significant bar — a month's first
 * session over the days around it. Slots are anchored to the data rather than to
 * the viewport, so panning never reshuffles which bars carry labels; and when
 * two neighbouring picks land closer than the minimum spacing, the less
 * significant one gives way. Thinning stays by index, so the gap between labels
 * stays even across a calendar gap instead of bunching either side of it.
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

    // One slot either side of the window: a slot straddling the edge still has
    // its pick decided by every bar in it, not only the half on screen.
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
            // Strictly greater: a tie keeps the slot's first bar, which is what
            // makes an unremarkable stretch fall back to an even stride.
            if (weight > bestWeight) {
                best = index;
                bestWeight = weight;
            }
        }
        if (best !== -1) picks.push({ index: best, weight: bestWeight });
    }

    // Neighbours that crowd each other: the more significant keeps its label.
    // Local by construction — a conflict only ever involves adjacent slots — so
    // resolving it cannot ripple across the axis while the reader pans.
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

/**
 * Whether the bars in view are less than a day apart.
 *
 * Read from the data rather than passed in: the chart is never told its
 * timeframe, and the spacing of the bars is the timeframe.
 */
function isIntraday(store: BarSeriesStore, first: number, last: number): boolean {
    const a = store.at(first);
    const b = store.at(Math.min(last, first + 1));
    if (a === undefined || b === undefined || b.time === a.time) {
        // A single bar in view says nothing about spacing; ask the whole store.
        const head = store.at(0);
        const next = store.at(1);
        if (head === undefined || next === undefined) return false;
        return next.time - head.time < ONE_DAY_MS;
    }
    return b.time - a.time < ONE_DAY_MS;
}

/** A bar's calendar fields, in the exchange's zone. */
interface CalendarFields {
    readonly year: number;
    readonly month: number;
    readonly day: number;
    readonly hour: number;
    readonly minute: number;
}

type Calendar = (time: EpochMs) => CalendarFields;

/** Per zone: every timestamp already split up. */
const calendars = new Map<string, Calendar>();

/** Enough for several long histories; cleared rather than evicted, which is simpler and rare. */
const CALENDAR_CACHE_LIMIT = 200_000;

/**
 * Splits a timestamp into fields in one zone.
 *
 * Cached per timestamp: `formatToParts` is the slow part of drawing the axis,
 * and the same bars are asked about on every frame of a pan.
 */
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
        // "24" is how some engines still spell midnight even under h23.
        if (fields.hour === 24) fields.hour = 0;

        if (cache.size >= CALENDAR_CACHE_LIMIT) cache.clear();
        cache.set(time, fields);
        return fields;
    };

    calendars.set(timeZone, split);
    return split;
}

/** The largest boundary bar `index` crosses relative to the bar before it. */
function weightAt(
    store: BarSeriesStore,
    index: number,
    calendar: Calendar,
    intraday: boolean,
): number {
    const bar = store.at(index);
    if (bar === undefined) return -1;
    const previous = index > 0 ? store.at(index - 1) : undefined;

    // The first bar in the store: on an intraday chart it reads as its time
    // of day; on a daily or longer one as its month, or its year in January —
    // where the history starts is a boundary, and a lone "4" at the far left
    // named nothing a reader could place.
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

/** What a label says, by how significant its bar is: "2024", "Feb", "14" or "09:15". */
function labelFormatter(
    locale: string,
    timeZone: string,
): (time: EpochMs, weight: number) => string {
    const year = new Intl.DateTimeFormat(locale, { year: 'numeric', timeZone });
    const month = new Intl.DateTimeFormat(locale, { month: 'short', timeZone });
    const day = new Intl.DateTimeFormat(locale, { day: 'numeric', timeZone });
    const clock = new Intl.DateTimeFormat(locale, {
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

/**
 * Price labels on a 1-2-2.5-5 progression, at least `MIN_PRICE_TICKS` of
 * them where the pane has the room.
 *
 * The tick budget is derived from the **plot height**, not the pane height, so
 * the axis margins do not quietly push labels closer together than the minimum
 * spacing allows.
 */
export function priceTicks(
    priceScale: PriceScale,
    rect: Rect,
    locale: string,
    /** Fixed decimals, or null to let the step decide. */
    precision: number | null = null,
    /**
     * "100M" rather than "100,000,000" — for a volume axis, where the
     * magnitude is the information and nine digits do not fit the gutter.
     */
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
    // Never ask for more labels than fit, however many the floor wants.
    const wanted = Math.min(minTicks, Math.max(1, Math.floor(plotHeight / (spacing / 2))));

    const mode = priceScale.mode();
    const relabelled = mode === 'percentage' || mode === 'indexed';
    // A relabelled axis is ticked in the numbers it prints — round per cents,
    // round index points — and each is mapped back to the price it sits at.
    // Converting round prices instead printed 9.07%, 5.82%, 4.19% (K-39).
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

    // Halves and quarters of a per cent read as noise; 2.5 is kept off a
    // percentage axis so every label stays a multiple of a half.
    const ladder = mode === 'percentage' ? STEPS_125 : STEPS_1_2_25_5;
    let step = niceStep(span / maxTicks, ladder);
    // Too few at that step for a short pane: the largest step that gives the floor.
    if (Math.floor(span / step) < wanted) step = niceStepDown(span / wanted, ladder);

    // Intl rejects more than 20 fraction digits, and a repeatedly zoomed price
    // axis can drive the step below 1e-20. The exception would escape through
    // the render pass into the animation frame.
    // A relabelled axis gets its own decimals: the instrument's precision is
    // about its price, and two decimals of per cent on a stock quoted in
    // thousands is noise.
    const decimals = relabelled
        ? 2
        : (precision ??
          Math.min(20, Math.max(0, -Math.floor(Math.log10(step)) + (isQuarter(step) ? 1 : 0))));

    const formatter = compact
        ? new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
        : new Intl.NumberFormat(locale, {
              minimumFractionDigits: decimals,
              maximumFractionDigits: decimals,
          });

    const firstValue = Math.ceil(low / step) * step;
    const ticks: PriceTick[] = [];

    for (let i = 0; ; i += 1) {
        // Compute from the index rather than accumulating, so a decimal step does
        // not drift after a dozen additions.
        const shown = snap(firstValue + i * step);
        if (shown > high + step * 1e-9) break;

        const value = relabelled ? fromLabel(shown) : shown;
        if (value !== null) {
            const y = rect.y + priceScale.priceToY(value);
            if (y >= rect.y - 1e-6 && y <= rect.y + rect.height + 1e-6) {
                // The mode decides what is printed; the price decides where. A
                // percentage axis is the same candles relabelled, which is what stops
                // the chart jumping when a reader switches to it.
                ticks.push({
                    value,
                    y,
                    // A negative zero prints as "-0.00%".
                    label: formatter.format(shown === 0 ? 0 : shown) + suffixFor(priceScale),
                });
            }
        }

        if (i > 1_000) break; // defensive: never spin on a pathological step
    }

    return ticks;
}

/** What a percentage axis puts after its numbers, and nothing otherwise. */
function suffixFor(priceScale: PriceScale): string {
    return priceScale.mode() === 'percentage' ? '%' : '';
}

/** The step ladders, as multiples of a power of ten. */
const STEPS_1_2_25_5 = [1, 2, 2.5, 5, 10] as const;
const STEPS_125 = [1, 2, 5, 10] as const;

/** Whether a step is 2.5 times a power of ten, which needs one more decimal to print. */
function isQuarter(step: number): boolean {
    const magnitude = 10 ** Math.floor(Math.log10(step));
    return Math.abs(step / magnitude - 2.5) < 1e-9;
}

/**
 * Round the raw interval up to the nearest step on the ladder: 1, 2, 2.5 or
 * 5 times a power of ten. 2.5 lets a 0–100 oscillator read 25 · 50 · 75
 * rather than a lone 50 (K-41).
 */
function niceStep(raw: number, ladder: readonly number[] = STEPS_1_2_25_5): number {
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    const normalized = raw / magnitude;
    const nice = ladder.find((candidate) => normalized <= candidate + 1e-9) ?? 10;
    return nice * magnitude;
}

/** Round down instead: the largest ladder step that still fits `raw`. */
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

    // Centred in the strip when there are no tick marks to hang from, which is
    // how TradingView sets it; hung below the marks when a caller asks for them.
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
        // A year is the coarsest boundary the axis can name, so it is the one
        // drawn heavier — the reader's anchor when scanning a long history.
        ctx.font = tick.bold === true ? `bold ${style.font}` : style.font;
        // A label the edge would cut ("háng 5" for "Tháng 5") reads as a
        // different word: it is left out rather than drawn in half.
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
