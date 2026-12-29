/**
 * What a formula produces, as it leaves the runtime.
 *
 * This is the one shape every run produces, and for a protected indicator it
 * is the only thing that reaches a browser. Values are dense and aligned to
 * the range that was evaluated, rather than `{time, value}` pairs: roughly
 * half the payload, and the range plus the timeframe reconstructs every
 * timestamp, so there is no alignment to get wrong.
 */

export const PLOT_KINDS = [
    'line',
    'stepLine',
    'histogram',
    'columns',
    'area',
    'dots',
    'cross',
    'candles',
    /** Computed and available in the data window, but not drawn. */
    'none',
] as const;

export type PlotKind = (typeof PLOT_KINDS)[number];

export const LINE_STYLES = ['solid', 'dashed', 'dotted'] as const;

export type OutputLineStyle = (typeof LINE_STYLES)[number];

export const SHAPE_STYLES = [
    'arrowUp',
    'arrowDown',
    'triangleUp',
    'triangleDown',
    'circle',
    'square',
    'diamond',
    'flag',
    'cross',
    'xCross',
    'labelUp',
    'labelDown',
] as const;

export type ShapeStyle = (typeof SHAPE_STYLES)[number];

export const SHAPE_LOCATIONS = ['aboveBar', 'belowBar', 'atPrice', 'top', 'bottom'] as const;

export type ShapeLocation = (typeof SHAPE_LOCATIONS)[number];

export const SHAPE_SIZES = ['tiny', 'small', 'normal', 'large'] as const;

export type ShapeSize = (typeof SHAPE_SIZES)[number];

/** The main price pane. A formula naming no pane draws over the price. */
export const MAIN_PANE = 'main';

export interface PlotStyle {
    readonly color: string | null;
    readonly width: number | null;
    readonly opacity: number | null;
    readonly lineStyle: OutputLineStyle | null;
    /** Where a histogram, column or area plot fills from. */
    readonly baseline: number | null;
    /** Shift the plot horizontally by n bars. */
    readonly offset: number | null;
    /** Extend the last value as a horizontal line to the right edge. */
    readonly trackPrice: boolean;
}

export interface PlotOutput {
    /** Stable within one result, derived from the title. */
    readonly plotId: string;
    readonly title: string;
    readonly kind: PlotKind;
    readonly pane: string;
    /** Dense and index-aligned. `null` is a gap, never a zero. */
    readonly values: readonly (number | null)[];
    readonly style: PlotStyle;
    /**
     * A colour per bar, or null when the plot has one colour.
     *
     * Null rather than an array of the plot's own colour: a renderer that can
     * tell the difference does not allocate per bar for every plot, and most
     * plots are one colour. A null *inside* the array is a bar the formula
     * could not decide about, which keeps the plot's own colour.
     */
    readonly colors: readonly (string | null)[] | null;
}

/** A horizontal reference line — RSI's 30 and 70. */
export interface LevelOutput {
    readonly level: number;
    readonly title: string;
    readonly pane: string;
    readonly style: PlotStyle;
}

/**
 * A band between two series.
 *
 * Carries the bounds rather than naming two plots, because a fill between two
 * levels, between two plots and between two arbitrary series are then one
 * thing — and because resolving a plot by name at render time is a lookup that
 * can fail after the author renames a plot.
 */
export interface FillOutput {
    readonly title: string;
    readonly pane: string;
    readonly lower: readonly (number | null)[];
    readonly upper: readonly (number | null)[];
    readonly color: string | null;
    readonly opacity: number | null;
    /** Shift the band by n bars, as a plot's `offset` (Ichimoku's cloud ahead of price). */
    readonly offset?: number;
}

/**
 * A marker at a bar.
 *
 * Sparse on purpose: a signal that fires twenty times in five years must not
 * ship 1,250 nulls. Indices rather than timestamps, because the runtime is
 * given bars without times — the API maps index to time where a client needs
 * one, which keeps the language free of a clock.
 */
export interface ShapePoint {
    readonly index: number;
    readonly price: number | null;
    readonly text: string | null;
}

export interface ShapeOutput {
    readonly title: string;
    readonly shape: ShapeStyle;
    readonly location: ShapeLocation;
    readonly size: ShapeSize;
    readonly color: string | null;
    readonly pane: string;
    readonly points: readonly ShapePoint[];
}

export const COLUMN_FORMATS = ['number', 'price', 'percent', 'text', 'date', 'boolean'] as const;

export type ColumnFormat = (typeof COLUMN_FORMATS)[number];

export const COLUMN_SCALES = ['none', 'sequential', 'diverging'] as const;

export type ColumnScale = (typeof COLUMN_SCALES)[number];

/** One column of a research table, dense like a plot. */
export interface ColumnOutput {
    /** Stable across a re-run, so a reader's sort and width stay put. */
    readonly columnId: string;
    readonly name: string;
    readonly format: ColumnFormat;
    readonly decimals: number | null;
    readonly colorScale: ColumnScale;
    readonly align: 'left' | 'right';
    readonly values: readonly (number | null)[];
}

/** Everything one run produced, grouped by what a renderer does with it. */
export interface FormulaOutput {
    readonly plots: readonly PlotOutput[];
    readonly levels: readonly LevelOutput[];
    readonly fills: readonly FillOutput[];
    readonly shapes: readonly ShapeOutput[];
    /**
     * Which bars the scan's condition held on, or null when none was declared.
     *
     * Null rather than an empty array: a missing filter is not "nothing
     * matched", it is a formula that was never asked the question.
     */
    readonly filter: readonly boolean[] | null;
    /**
     * Where a strategy is in and out of the market, or null.
     *
     * Null rather than an array of false, for the same reason as `filter`: a
     * formula with no `buy` is not a strategy that never enters, it is not a
     * strategy.
     */
    readonly buy: readonly boolean[] | null;
    readonly sell: readonly boolean[] | null;
    readonly columns: readonly ColumnOutput[];
}

const COLUMN_FORMAT_SET = new Set<string>(COLUMN_FORMATS);
const COLUMN_SCALE_SET = new Set<string>(COLUMN_SCALES);

export function asColumnFormat(value: string | null): ColumnFormat {
    return value !== null && COLUMN_FORMAT_SET.has(value) ? (value as ColumnFormat) : 'number';
}

export function asColumnScale(value: string | null): ColumnScale {
    return value !== null && COLUMN_SCALE_SET.has(value) ? (value as ColumnScale) : 'none';
}

const PLOT_KIND_SET = new Set<string>(PLOT_KINDS);
const LINE_STYLE_SET = new Set<string>(LINE_STYLES);
const SHAPE_STYLE_SET = new Set<string>(SHAPE_STYLES);
const SHAPE_LOCATION_SET = new Set<string>(SHAPE_LOCATIONS);
const SHAPE_SIZE_SET = new Set<string>(SHAPE_SIZES);

/**
 * Read a style name a formula supplied, falling back rather than failing.
 *
 * A misspelled style is a drawn plot with the default look, not a run that
 * produced nothing. The checker reports the misspelling; by the time the
 * runtime sees it, refusing to draw would punish the reader for the author's
 * typo.
 */
export function asPlotKind(value: string | null): PlotKind {
    return value !== null && PLOT_KIND_SET.has(value) ? (value as PlotKind) : 'line';
}

export function asLineStyle(value: string | null): OutputLineStyle | null {
    return value !== null && LINE_STYLE_SET.has(value) ? (value as OutputLineStyle) : null;
}

export function asShapeStyle(value: string | null): ShapeStyle {
    return value !== null && SHAPE_STYLE_SET.has(value) ? (value as ShapeStyle) : 'circle';
}

export function asShapeLocation(value: string | null): ShapeLocation {
    return value !== null && SHAPE_LOCATION_SET.has(value) ? (value as ShapeLocation) : 'aboveBar';
}

export function asShapeSize(value: string | null): ShapeSize {
    return value !== null && SHAPE_SIZE_SET.has(value) ? (value as ShapeSize) : 'normal';
}

/**
 * Stable ids for a run's plots, from their titles.
 *
 * Used by a client to keep a plot's colour override attached to the right plot
 * across a re-run. Two plots with the same title get `-2`, `-3` and so on, so
 * the id stays unique without the author having to think about it.
 *
 * Thời gian tỉ lệ với số đường, dù chúng trùng tên hay tên rất dài: ngân sách không đo việc
 * này. Id được nhớ theo phần gốc và phần số chứ không cả chuỗi, vì V8 băm chuỗi trên 16 kB
 * chỉ theo độ dài, nên một `Set` chứa nghìn id dài như thế thành một danh sách.
 */
export class PlotIds {
    readonly #groups = new Map<string, IdGroup>();
    readonly #titles = new Map<string, () => string>();

    from(title: string): string {
        let next = this.#titles.get(title);
        if (next === undefined) {
            next = this.#idsOf(title);
            this.#titles.set(title, next);
        }
        return next();
    }

    #group(stem: string): IdGroup {
        let group = this.#groups.get(stem);
        if (group === undefined) {
            group = { numbers: new Set(), next: 2 };
            this.#groups.set(stem, group);
        }
        return group;
    }

    #idsOf(title: string): () => string {
        const base =
            title
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '') || 'plot';
        // `a-2` có thể là tên tác giả đặt, hay là số 2 của `a`: hai cách phải gặp nhau ở một chỗ.
        const dash = base.lastIndexOf('-');
        const number =
            /^[0-9]+$/.test(base.slice(dash + 1)) && dash > 0 ? base.slice(dash + 1) : '';
        const home = this.#group(number === '' ? base : base.slice(0, dash));
        const own = this.#group(base);

        return () => {
            if (!home.numbers.has(number)) {
                home.numbers.add(number);
                return base;
            }
            while (own.numbers.has(String(own.next))) own.next += 1;
            own.numbers.add(String(own.next));
            return `${base}-${own.next}`;
        };
    }
}

/** Các id chung một gốc: phần số của mỗi id đã phát, `''` là chính gốc đó. */
interface IdGroup {
    readonly numbers: Set<string>;
    /** Mọi số từ 2 tới trước số này đều đã phát. */
    next: number;
}
