// Mọi thứ công thức của người lạ đưa ra trang đều đi qua đây, ngay trong worker. Chữ, màu và số
// lấy từ công thức là dữ liệu không tin được: biểu đồ và chú giải chỉ nhận bản đã lọc.
import type { Diagnostic, FormulaOutput, PlotStyle } from '@merix/formula';
import type { SafeOutput } from './protocol';

const MAX_PLOTS = 16;
const MAX_LEVELS = 20;
const MAX_FILLS = 16;
const MAX_SHAPES = 8;
const MAX_SHAPE_POINTS = 2_000;
const MAX_COLUMNS = 16;
/** Trần điểm vẽ của một lần chạy; không dãy nào dài hơn được. */
export const MAX_POINTS = 500_000;
export const MAX_TITLE = 60;
const MAX_SHAPE_TEXT = 40;
const MAX_MESSAGE = 200;
const MAX_NUMBER = 1e15;
/** Hộp cài đặt chỉ cho chọn tới 4; dày hơn mức này là để che biểu đồ. */
const MAX_WIDTH = 10;
/** Nơi hiển thị gọi `toFixed`, và nó ném lỗi khi quá 100. */
const MAX_DECIMALS = 10;

/** Điều khiển, đảo chiều, vô hình, nửa cặp thay thế, chữ nổi trống. */
const HIDDEN = /[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/gu;
const COLOR = /^(?:#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})|[a-z]{3,20})$/;

/** Một dòng chữ nhìn thấy được, tối đa `max` ký tự. */
export function cleanText(raw: string, max: number): string {
    // Cắt thô trước: lọc nguyên một chuỗi 60 kB cho từng dấu trong 16.000 dấu là đủ treo.
    const text = raw
        .slice(0, max * 4)
        .replace(/[\t\n\r\p{Z}]+/gu, ' ')
        .replace(HIDDEN, '');
    return [...text].slice(0, max).join('').trim();
}

/** Lỗi thì nêu tên ký tự ẩn thay vì bỏ nó: đó có thể chính là ký tự sai. */
const spelled = (raw: string) =>
    raw
        .slice(0, MAX_MESSAGE)
        .replace(
            HIDDEN,
            (char) => `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`,
        )
        .slice(0, MAX_MESSAGE);

export const safeDiagnostic = (d: Diagnostic): Diagnostic => ({
    code: d.code,
    severity: d.severity,
    message: spelled(d.message),
    ...(d.name === undefined ? {} : { name: spelled(d.name) }),
    start: d.start,
    end: d.end,
});

export const cleanNumber = (value: unknown): number | null =>
    typeof value === 'number' && Math.abs(value) <= MAX_NUMBER ? value : null;

const cleanColor = (value: unknown): string | null =>
    typeof value === 'string' && COLOR.test(value[0] === '#' ? value.toLowerCase() : value)
        ? value
        : null;

function clamp(value: unknown, min: number, max: number): number | null {
    const number = cleanNumber(value);
    return number === null ? null : Math.min(max, Math.max(min, number));
}

const cleanStyle = (style: PlotStyle): PlotStyle => ({
    color: cleanColor(style.color),
    width: clamp(style.width, 1, MAX_WIDTH),
    opacity: clamp(style.opacity, 0, 1),
    lineStyle: style.lineStyle,
    baseline: cleanNumber(style.baseline),
    offset: cleanNumber(style.offset),
    trackPrice: style.trackPrice,
});

/** Id ngắn mà vẫn khác nhau sau khi cắt. */
function shortIds(): (id: string) => string {
    const taken = new Set<string>();
    return (id) => {
        const base = cleanText(id, MAX_TITLE);
        let unique = base;
        for (let n = 2; taken.has(unique); n += 1) unique = `${base}-${n}`;
        taken.add(unique);
        return unique;
    };
}

export function sanitise(out: FormulaOutput): SafeOutput {
    let truncated = false;
    const first = <T>(items: readonly T[], max: number): readonly T[] => {
        if (items.length > max) truncated = true;
        return items.slice(0, max);
    };
    /** Dãy đặc dài đúng `length`: lỗ hổng và phần thiếu thành `clean(undefined)`. */
    const dense = <T>(
        values: readonly unknown[],
        length: number,
        clean: (v: unknown) => T,
    ): T[] => {
        if (length > MAX_POINTS) truncated = true;
        return Array.from({ length: Math.min(length, MAX_POINTS) }, (_, i) => clean(values[i]));
    };
    const numbers = (values: readonly unknown[], length = values.length) =>
        dense(values, length, cleanNumber);
    const flags = (values: readonly boolean[] | null) =>
        values && dense(values, values.length, (v) => v === true);
    const title = (raw: string) => cleanText(raw, MAX_TITLE);
    const plotId = shortIds();
    const columnId = shortIds();

    const safe = {
        plots: first(out.plots, MAX_PLOTS).map((plot) => ({
            plotId: plotId(plot.plotId),
            title: title(plot.title),
            kind: plot.kind,
            pane: title(plot.pane),
            values: numbers(plot.values),
            style: cleanStyle(plot.style),
            colors: plot.colors && dense(plot.colors, plot.values.length, cleanColor),
        })),
        // Mức không đặt được vào thang giá thì không có gì để vẽ, kể cả một khoảng trống.
        levels: first(
            out.levels.filter((level) => cleanNumber(level.level) !== null),
            MAX_LEVELS,
        ).map((level) => ({
            level: level.level,
            title: title(level.title),
            pane: title(level.pane),
            style: cleanStyle(level.style),
        })),
        fills: first(out.fills, MAX_FILLS).map((fill) => {
            const length = Math.max(fill.lower.length, fill.upper.length);
            const offset = cleanNumber(fill.offset);
            return {
                title: title(fill.title),
                pane: title(fill.pane),
                lower: numbers(fill.lower, length),
                upper: numbers(fill.upper, length),
                color: cleanColor(fill.color),
                opacity: clamp(fill.opacity, 0, 1),
                ...(offset === null ? {} : { offset }),
            };
        }),
        shapes: first(out.shapes, MAX_SHAPES).map((shape) => {
            if (shape.points.length > MAX_SHAPE_POINTS) truncated = true;
            return {
                title: title(shape.title),
                shape: shape.shape,
                location: shape.location,
                size: shape.size,
                color: cleanColor(shape.color),
                pane: title(shape.pane),
                points: shape.points
                    .slice(-MAX_SHAPE_POINTS)
                    .filter(({ index }) => Number.isSafeInteger(index) && index >= 0)
                    .map(({ index, price, text }) => ({
                        index,
                        price: cleanNumber(price),
                        text: text === null ? null : cleanText(text, MAX_SHAPE_TEXT),
                    })),
            };
        }),
        filter: flags(out.filter),
        buy: flags(out.buy),
        sell: flags(out.sell),
        columns: first(out.columns, MAX_COLUMNS).map((column) => ({
            columnId: columnId(column.columnId),
            name: title(column.name),
            format: column.format,
            decimals: clamp(column.decimals, 0, MAX_DECIMALS),
            colorScale: column.colorScale,
            align: column.align,
            values: numbers(column.values),
        })),
    };
    return { ...safe, truncated };
}
