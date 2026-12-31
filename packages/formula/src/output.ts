export const PLOT_KINDS = [
    'line',
    'stepLine',
    'histogram',
    'columns',
    'area',
    'dots',
    'cross',
    'candles',
    /** Có trong bảng dữ liệu nhưng không vẽ. */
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

/** Khung giá chính; công thức không nêu khung nào thì vẽ ở đây. */
export const MAIN_PANE = 'main';

export interface PlotStyle {
    readonly color: string | null;
    readonly width: number | null;
    readonly opacity: number | null;
    readonly lineStyle: OutputLineStyle | null;
    /** Mức mà `histogram`, `columns`, `area` tô từ đó. */
    readonly baseline: number | null;
    /** Dịch ngang ngần này nến. */
    readonly offset: number | null;
    /** Kéo giá trị cuối thành đường ngang tới mép phải. */
    readonly trackPrice: boolean;
}

export interface PlotOutput {
    /** Không trùng trong một kết quả; lấy từ tiêu đề. */
    readonly plotId: string;
    readonly title: string;
    readonly kind: PlotKind;
    readonly pane: string;
    /** Mỗi nến một ô; `null` là khoảng trống. */
    readonly values: readonly (number | null)[];
    readonly style: PlotStyle;
    /** `null` khi cả đường một màu. Ô `null` trong mảng thì dùng màu của đường. */
    readonly colors: readonly (string | null)[] | null;
}

export interface LevelOutput {
    readonly level: number;
    readonly title: string;
    readonly pane: string;
    readonly style: PlotStyle;
}

export interface FillOutput {
    readonly title: string;
    readonly pane: string;
    readonly lower: readonly (number | null)[];
    readonly upper: readonly (number | null)[];
    readonly color: string | null;
    readonly opacity: number | null;
    /** Dịch ngang ngần này nến, như `offset` của đường. */
    readonly offset?: number;
}

/** Chỉ có các nến có dấu. `index` là số thứ tự nến. */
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

export const COLUMN_ALIGNS = ['left', 'right'] as const;

/** Mỗi nến một ô. */
export interface ColumnOutput {
    /** Giữ nguyên giữa các lần chạy. */
    readonly columnId: string;
    readonly name: string;
    readonly format: ColumnFormat;
    readonly decimals: number | null;
    readonly colorScale: ColumnScale;
    readonly align: (typeof COLUMN_ALIGNS)[number];
    readonly values: readonly (number | null)[];
}

export interface FormulaOutput {
    readonly plots: readonly PlotOutput[];
    readonly levels: readonly LevelOutput[];
    readonly fills: readonly FillOutput[];
    readonly shapes: readonly ShapeOutput[];
    /** `null` khi công thức không có `filter()`. */
    readonly filter: readonly boolean[] | null;
    /** `null` khi công thức không có `buy()`, `sell()`. */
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

/** Tên không hợp lệ thì dùng mặc định: chữ viết thẳng đã bị báo lỗi lúc biên dịch. */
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
 * Id lấy từ tiêu đề; trùng thì thêm `-2`, `-3`.
 *
 * Nhớ theo phần gốc và phần số chứ không cả chuỗi: V8 băm chuỗi trên 16 kB chỉ theo độ dài, nên một
 * `Set` chứa nghìn id dài như thế thành một danh sách.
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
