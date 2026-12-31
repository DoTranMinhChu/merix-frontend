// Công thức của người dùng (`UserDefId`) không biên dịch hay chạy ở đây: mọi điều biết về nó đọc từ
// `userInfo`, kết quả thì `layer.ts` nhận từ worker rồi đưa qua `styled`.
// Không import Solid hay catalog chữ: gói nhẹ của trang mã cũng dùng file này.
import type { Bar, PlotShape } from '@merix/chart';
import {
    compile,
    controlBounds,
    run,
    type CompileResult,
    type FormulaOutput,
    type InputDeclaration,
    type ParameterValue,
    type RunOutcome,
} from '@merix/formula';
import type { Locale } from '../../core/i18n';
import type { TerminalT } from '../i18n';
import { formatNumber } from '../i18n/numbers';
import { defaultColour } from '../theme';
import type { IndicatorInstance, LevelStyle } from './instance';
import { SHAPE_FOR } from './plotShape';
import { builtinById, type BuiltinId } from './registry';
import { isUserDefId, userInfo, type DefId } from './user';

export interface ResolvedPlot {
    /** Khoá kiểu của đường trong `IndicatorInstance.plots` (xem `styleKeys`). */
    readonly key: string;
    /** Id của đường trong kết quả của công thức, cho cảnh báo. */
    readonly plotId: string;
    readonly title: string;
    readonly color: string;
    /** `null`: độ dày mặc định của engine. */
    readonly width: number | null;
    readonly shape: PlotShape | 'line' | 'area';
    /** Theo chỉ số nến; `null` là khoảng trống. */
    readonly values: readonly (number | null)[];
    /** Màu theo nến, hoặc `null` khi cả đường một màu. */
    readonly colors: readonly (string | null)[] | null;
    /** Vẽ lệch bao nhiêu nến so với nến được tính. */
    readonly offset: number;
    /** Vẫn giữ để hộp cài đặt liệt kê, nhưng không vẽ. */
    readonly hidden: boolean;
}

export interface ResolvedLevel {
    readonly title: string;
    readonly value: number;
    readonly color: string;
    readonly dash: 'solid' | 'dashed' | 'dotted';
}

export interface ResolvedFill {
    /** Khoá kiểu của vùng tô trong `IndicatorInstance.fills`. */
    readonly key: string;
    /** Tiêu đề trong công thức. */
    readonly title: string;
    readonly lower: readonly (number | null)[];
    readonly upper: readonly (number | null)[];
    readonly color: string;
    readonly opacity: number;
    readonly offset: number;
}

export interface Resolved {
    readonly plots: readonly ResolvedPlot[];
    readonly levels: readonly ResolvedLevel[];
    readonly fills: readonly ResolvedFill[];
    /** Dấu của `plotShape`, nguyên như công thức đưa ra. */
    readonly shapes: FormulaOutput['shapes'];
    /** Công thức báo lỗi khi chạy: không có gì để vẽ. */
    readonly error: boolean;
}

/** Màu mức khi công thức hay người dùng không nêu; hộp cài đặt cũng dùng cho mức mới. */
export const LEVEL_COLOR = '#64748B';
const FILL_OPACITY = 0.15;
/** Trường nến mà một input `source` được phép chọn. */
const BAR_FIELDS: ReadonlySet<unknown> = new Set(['open', 'high', 'low', 'close', 'volume']);
const NO_INPUTS: readonly InputDeclaration[] = [];
export const EMPTY: Resolved = { plots: [], levels: [], fills: [], shapes: [], error: false };

/** `null` khi đang tải, hỏng, hay là dựng sẵn. */
function readyInfo(defId: DefId) {
    const info = isUserDefId(defId) ? userInfo(defId) : null;
    return info?.state === 'ready' ? info : null;
}

const compiled = new Map<BuiltinId, CompileResult>();

/**
 * Biên dịch một lần mỗi `defId`; `null` với Khối lượng (không có công thức) và chỉ báo của người
 * dùng (chỉ biên dịch trong worker).
 */
function compiledOf(defId: DefId): CompileResult | null {
    if (isUserDefId(defId)) return null;
    const source = builtinById(defId)?.source;
    if (source == null) return null;
    let result = compiled.get(defId);
    if (result === undefined) {
        result = compile(source);
        // Danh mục cố định trong mã: biên dịch lỗi là lỗi lập trình, không phải lỗi người dùng.
        if (result.program === null)
            throw new Error(`Built-in indicator ${defId} does not compile`);
        compiled.set(defId, result);
    }
    return result;
}

export function definitionInputs(defId: DefId): readonly InputDeclaration[] {
    return (readyInfo(defId) ?? compiledOf(defId))?.inputs ?? NO_INPUTS;
}

/** Hộp cài đặt có thể đặt ra giá trị này cho input này không. */
function fits(input: InputDeclaration, value: ParameterValue): boolean {
    if (input.type.kind === 'series') return BAR_FIELDS.has(value);
    if (input.type.kind === 'bool') return typeof value === 'boolean';
    if (input.type.kind === 'string') return typeof value === 'string';
    const { min, max } = controlBounds(input);
    return (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        (input.type.kind !== 'int' || Number.isInteger(value)) &&
        (min === undefined || value >= min) &&
        (max === undefined || value <= max)
    );
}

/** Giá trị đã lưu nếu hợp khai báo `input`, không thì mặc định. */
export function effectiveParams(inst: IndicatorInstance): Record<string, ParameterValue> {
    const out: Record<string, ParameterValue> = {};
    for (const input of definitionInputs(inst.defId)) {
        const stored = inst.params?.[input.name];
        const value = stored !== undefined && fits(input, stored) ? stored : input.defaultValue;
        if (value !== null) out[input.name] = value;
    }
    return out;
}

/**
 * Người dùng chuyển thì theo đó, không thì theo `overlay` của công thức. Chỉ báo người dùng chưa
 * chạy được nằm tạm ở khung giá, không mở khung trống.
 */
export function placementOf(inst: IndicatorInstance): 'main' | 'own' {
    if (isUserDefId(inst.defId)) {
        const info = readyInfo(inst.defId);
        return info === null ? 'main' : (inst.pane ?? (info.overlay ? 'main' : 'own'));
    }
    const def = builtinById(inst.defId);
    if (def?.source === null) return 'own';
    if (def?.volumeProfile === true) return 'main';
    return inst.pane ?? (compiledOf(inst.defId)?.declaration?.overlay === true ? 'main' : 'own');
}

/** Gửi cả `time` để nhóm thời gian (Pivots theo tháng) có dữ liệu. */
function runOf(inst: IndicatorInstance, bars: readonly Bar[]): RunOutcome | null {
    const program = compiledOf(inst.defId)?.program;
    if (program == null) return null;
    const out = run(program, {
        bars: {
            open: bars.map((b) => b.open),
            high: bars.map((b) => b.high),
            low: bars.map((b) => b.low),
            close: bars.map((b) => b.close),
            volume: bars.map((b) => b.volume ?? 0),
            time: bars.map((b) => b.time),
        },
        params: effectiveParams(inst),
    });
    return out.diagnostics.some((d) => d.severity === 'error') ? null : out;
}

/**
 * Khoá kiểu đã lưu. Chỉ báo dựng sẵn theo vị trí ("0", "1"); của người dùng theo tên và lần thứ mấy
 * của tên ấy ("1:Nhanh", "2:Nhanh"), vì nhánh `if` không chạy thì vị trí dồn lên.
 * Không dùng `plotId` của engine: nó đánh số chung mọi tên cùng phần a-z0-9, nên bỏ đường "Đỏ" là
 * đổi id của đường "Đà".
 */
function styleKeys(defId: DefId, items: readonly { readonly title: string }[]): string[] {
    if (!isUserDefId(defId)) return items.map((_, i) => String(i));
    const seen = new Map<string, number>();
    return items.map(({ title }) => {
        const nth = (seen.get(title) ?? 0) + 1;
        seen.set(title, nth);
        return `${nth}:${title}`;
    });
}

/** Đường được vẽ, kèm hình của nó. */
const drawn = (out: FormulaOutput) =>
    out.plots.flatMap((plot) => {
        const shape = SHAPE_FOR[plot.kind];
        return shape === null ? [] : [{ plot, shape }];
    });

/**
 * Khớp theo giá trị trước; mức chưa có tên thì lấy tên của mức công thức cùng chỉ số, nếu tên đó
 * chưa được mức nào khớp. Còn lại `''`: hộp cài đặt hiện con số.
 */
function titlesOf(formula: FormulaOutput['levels'], stored: readonly LevelStyle[]): string[] {
    const byValue = stored.map(
        (level) => formula.find((each) => each.level === level.value)?.title ?? '',
    );
    return byValue.map((title, i) => {
        const fallback = formula[i]?.title ?? '';
        return title || (byValue.includes(fallback) ? '' : fallback);
    });
}

// Runtime công thức đã coi giá trị không hữu hạn là thiếu; đây là chốt chặn cuối.
const gaps = (values: readonly (number | null)[]) =>
    values.map((v) => (v !== null && Number.isFinite(v) ? v : null));

/** Khối lượng và VPVR do engine vẽ thẳng từ nến, chỉ báo của người dùng chạy trong worker. */
function runsElsewhere(defId: DefId): boolean {
    const def = builtinById(defId);
    return def === undefined || def.source === null || def.volumeProfile === true;
}

/** Tính ngay, chỉ cho chỉ báo dựng sẵn. */
export function resolveInstance(inst: IndicatorInstance, bars: readonly Bar[]): Resolved {
    if (runsElsewhere(inst.defId)) return EMPTY;
    const out = runOf(inst, bars);
    return out === null ? { ...EMPTY, error: true } : styled(inst, out);
}

/** Màu người chọn là màu cả đường, thay màu theo nến. */
export function styled(inst: IndicatorInstance, out: FormulaOutput): Resolved {
    const lines = drawn(out);
    const plotKeys = styleKeys(
        inst.defId,
        lines.map(({ plot }) => plot),
    );
    const plots = lines.map(({ plot, shape }, i): ResolvedPlot => {
        const key = plotKeys[i]!;
        const style = inst.plots?.[key];
        return {
            key,
            plotId: plot.plotId,
            title: plot.title,
            color: style?.color ?? plot.style.color ?? defaultColour(),
            width: style?.width ?? plot.style.width,
            shape,
            values: gaps(plot.values),
            colors: style?.color === undefined ? plot.colors : null,
            offset: Math.trunc(plot.style.offset ?? 0),
            hidden: style?.hidden === true,
        };
    });
    const titles = titlesOf(out.levels, inst.levels ?? []);
    const levels =
        inst.levels === undefined
            ? out.levels.map((level): ResolvedLevel => ({
                  title: level.title,
                  value: level.level,
                  color: level.style.color ?? LEVEL_COLOR,
                  dash: level.style.lineStyle ?? 'solid',
              }))
            : inst.levels.flatMap((level, i): ResolvedLevel[] =>
                  level.hidden === true
                      ? []
                      : [
                            {
                                title: titles[i]!,
                                value: level.value,
                                color: level.color ?? LEVEL_COLOR,
                                dash: level.dash ?? 'solid',
                            },
                        ],
              );
    const fillKeys = styleKeys(inst.defId, out.fills);
    const fills = out.fills.map((fill, i): ResolvedFill => {
        const key = fillKeys[i]!;
        const style = inst.fills?.[key];
        return {
            key,
            title: fill.title,
            lower: gaps(fill.lower),
            upper: gaps(fill.upper),
            color: style?.color ?? fill.color ?? defaultColour(),
            opacity: style?.opacity ?? fill.opacity ?? FILL_OPACITY,
            offset: Math.trunc(fill.offset ?? 0),
        };
    });
    return { plots, levels, fills, shapes: out.shapes, error: false };
}

/** Tên tắt kèm tham số ("Env 20 2,5"). Khối lượng, và chỉ báo người dùng chưa biết tên, là `''`. */
export function shortLabel(inst: IndicatorInstance, locale: Locale): string {
    if (isUserDefId(inst.defId)) return userInfo(inst.defId).name ?? '';
    const def = builtinById(inst.defId);
    if (def === undefined || def.short === '') return '';
    const params = effectiveParams(inst);
    const args = (def.argsInShort ?? []).flatMap((name) => {
        const value = params[name];
        if (value === undefined) return [];
        return [typeof value === 'number' ? formatNumber(value, locale) : String(value)];
    });
    return [def.short, ...args].join(' ');
}

/** Tên tắt, không có thì tên trong catalog. */
export function indicatorName(inst: IndicatorInstance, locale: Locale, t: TerminalT): string {
    const short = shortLabel(inst, locale);
    if (short !== '') return short;
    if (!isUserDefId(inst.defId)) return t(builtinById(inst.defId)!.labelKey);
    const loading = userInfo(inst.defId).state === 'loading';
    return t(loading ? 'indicator.user.loading' : 'indicator.user.unnamed');
}

/** Một nến giả: đủ để công thức khai báo đường và mức, không cần dữ liệu thật. */
const SAMPLE: readonly Bar[] = [
    { time: 0, open: 1, high: 1, low: 1, close: 1, volume: 0, isClosed: true },
];

interface Sample {
    readonly key: string;
    /** `null`: engine tự vẽ, công thức lỗi, hay chỉ báo người dùng chưa tải. */
    readonly out: FormulaOutput | null;
    /** Mức của công thức ở dạng lưu. */
    readonly levels: readonly LevelStyle[];
}

/**
 * Giữ lần chạy gần nhất theo tham số: hộp cài đặt hỏi lại cùng phiên bản mỗi lần sửa kiểu, còn kiểu
 * thì áp lại trên kết quả đã giữ.
 */
const samples = new Map<BuiltinId, Sample>();

/**
 * Kết quả chạy thật (`IndicatorReading.output`), thay cho mẫu: mẫu chạy trên một nến với tham số
 * mặc định nên thiếu các đường, mức của nhánh `if` khác.
 */
export type RealOutput = FormulaOutput | null | undefined;

function sampleOf(inst: IndicatorInstance, real?: RealOutput): Sample {
    if (real) return sampleFrom('', real);
    // Host đã chạy sẵn và thay cả mẫu khi công thức đổi: không giữ ở đây.
    if (isUserDefId(inst.defId)) return sampleFrom('', readyInfo(inst.defId)?.sample ?? null);
    const key = JSON.stringify(effectiveParams(inst));
    const cached = samples.get(inst.defId);
    if (cached?.key === key) return cached;
    const sample = sampleFrom(key, runsElsewhere(inst.defId) ? null : runOf(inst, SAMPLE));
    samples.set(inst.defId, sample);
    return sample;
}

function sampleFrom(key: string, out: FormulaOutput | null): Sample {
    return {
        key,
        out,
        levels: (out?.levels ?? []).map(({ level, style }): LevelStyle => ({
            value: level,
            ...(style.color === null ? {} : { color: style.color }),
            ...(style.lineStyle === 'dashed' || style.lineStyle === 'dotted'
                ? { dash: style.lineStyle }
                : {}),
        })),
    };
}

/** Kiểu đang áp trên nến giả: hộp cài đặt hiện mà không cần nến thật. */
export function resolveSample(inst: IndicatorInstance, real?: RealOutput): Resolved {
    const { out } = sampleOf(inst, real);
    return out === null ? EMPTY : styled(inst, out);
}

/** Mức của công thức ở dạng lưu, khi người dùng chưa đổi. */
export function defaultLevels(inst: IndicatorInstance, real?: RealOutput): readonly LevelStyle[] {
    return sampleOf(inst, real).levels;
}

/** Theo cùng luật với `resolveInstance`. */
export function levelTitle(inst: IndicatorInstance, index: number, real?: RealOutput): string {
    const sample = sampleOf(inst, real);
    return titlesOf(sample.out?.levels ?? [], inst.levels ?? sample.levels)[index] ?? '';
}
