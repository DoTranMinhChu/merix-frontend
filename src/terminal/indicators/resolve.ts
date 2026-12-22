// Dựa trên broker_intelligence `frontend/src/indicators/{resolve,types}.ts`,
// `frontend/src/indicators/volume-profile.ts` (`fits`) và `frontend/src/panes/legend-label.ts`
// (`750b1eb`); đã sửa: chỉ chỉ báo dựng sẵn (bỏ chỉ báo tự viết, chỉ báo ẩn, nguồn là chỉ báo khác,
// marker, khoá pane), cache biên dịch theo `defId`, kiểu theo chỉ số đường thay id đường, tham số
// không hợp khai báo về mặc định, tên tắt kèm tham số định dạng theo locale.
// Không import Solid hay catalog chữ: trang mã cũng dùng file này.
import type { Bar, PlotShape } from '@merix/chart';
import {
    compile,
    controlBounds,
    run,
    type CompileResult,
    type InputDeclaration,
    type ParameterValue,
    type RunOutcome,
} from '@merix/formula';
import type { Locale } from '../../core/i18n';
import type { TerminalT } from '../i18n';
import { formatNumber } from '../i18n/numbers';
import type { IndicatorInstance, LevelStyle } from './instance';
import { SHAPE_FOR } from './plotShape';
import { builtinById, type BuiltinId } from './registry';

export interface ResolvedPlot {
    readonly title: string;
    readonly color: string;
    /** `null`: độ dày mặc định của engine. */
    readonly width: number | null;
    readonly shape: PlotShape | 'line' | 'area';
    /** Theo chỉ số nến; `null` là khoảng trống. */
    readonly values: readonly (number | null)[];
    /** Màu theo nến (SuperTrend), hoặc `null` khi cả đường một màu. */
    readonly colors: readonly (string | null)[] | null;
    /** Vẽ lệch bao nhiêu nến so với nến được tính (Ichimoku). */
    readonly offset: number;
    /** Tắt trong thẻ kiểu: vẫn giữ để hộp cài đặt liệt kê, nhưng không vẽ. */
    readonly hidden: boolean;
}

export interface ResolvedLevel {
    readonly title: string;
    readonly value: number;
    readonly color: string;
    readonly dash: 'solid' | 'dashed' | 'dotted';
}

export interface ResolvedFill {
    /** Tiêu đề trong công thức ("Band", "Cloud"), cho hộp cài đặt. */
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
    /** Công thức báo lỗi khi chạy: không có gì để vẽ. */
    readonly error: boolean;
}

/** Màu dự phòng khi công thức không nêu màu (màu nhấn của MERIX). */
const FALLBACK_COLOR = '#3d8bfd';
/** Màu mức khi công thức hay người dùng không nêu; hộp cài đặt cũng dùng cho mức mới. */
export const LEVEL_COLOR = '#64748B';
const FILL_OPACITY = 0.15;
/** Trường nến mà một input `source` được phép chọn. */
const BAR_FIELDS: ReadonlySet<unknown> = new Set(['open', 'high', 'low', 'close', 'volume']);
const NO_INPUTS: readonly InputDeclaration[] = [];
const EMPTY: Resolved = { plots: [], levels: [], fills: [], error: false };

const compiled = new Map<BuiltinId, CompileResult>();

/** Biên dịch một lần mỗi `defId`; `null` với Khối lượng (engine tự vẽ, không có công thức). */
function compiledOf(defId: BuiltinId): CompileResult | null {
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

export function definitionInputs(defId: BuiltinId): readonly InputDeclaration[] {
    return compiledOf(defId)?.inputs ?? NO_INPUTS;
}

/** Giá trị đã lưu có phải giá trị hộp cài đặt có thể đặt cho input này không (`fits` của BI). */
function fits(input: InputDeclaration, value: ParameterValue): boolean {
    if (input.type.kind === 'series') return BAR_FIELDS.has(value);
    if (input.type.kind === 'bool') return typeof value === 'boolean';
    const { min, max } = controlBounds(input);
    return (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        (input.type.kind !== 'int' || Number.isInteger(value)) &&
        (min === undefined || value >= min) &&
        (max === undefined || value <= max)
    );
}

/** Tham số dùng để tính: giá trị đã lưu nếu hợp khai báo `input`, không thì mặc định. */
export function effectiveParams(inst: IndicatorInstance): Record<string, ParameterValue> {
    const out: Record<string, ParameterValue> = {};
    for (const input of definitionInputs(inst.defId)) {
        const stored = inst.params?.[input.name];
        const value = stored !== undefined && fits(input, stored) ? stored : input.defaultValue;
        if (value !== null) out[input.name] = value;
    }
    return out;
}

/** Khung của phiên bản: người dùng chuyển thì theo đó, không thì theo `overlay` của công thức. */
export function placementOf(inst: IndicatorInstance): 'main' | 'own' {
    const def = builtinById(inst.defId);
    if (def?.source === null) return 'own';
    if (def?.volumeProfile === true) return 'main';
    return inst.pane ?? (compiledOf(inst.defId)?.declaration?.overlay === true ? 'main' : 'own');
}

/** Chạy công thức như BI: gửi cả `time` để nhóm thời gian (Pivots theo tháng) có dữ liệu (PF2). */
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

/** Đường được vẽ, kèm hình của nó; chỉ số trong danh sách này là khoá `plots` của phiên bản. */
const drawn = (out: RunOutcome) =>
    out.plots.flatMap((plot) => {
        const shape = SHAPE_FOR[plot.kind];
        return shape === null ? [] : [{ plot, shape }];
    });

/**
 * Tiêu đề của các mức đã lưu. Trước hết theo giá trị; mức chưa có tên thì lấy tên của mức công
 * thức cùng chỉ số, nếu tên đó chưa được mức nào khớp giá trị (RSI 70 → 80 vẫn là "Overbought",
 * thêm rồi bỏ mức không đặt "Middle" lên 30). Còn lại `''`: hộp cài đặt hiện con số.
 */
function titlesOf(formula: RunOutcome['levels'], stored: readonly LevelStyle[]): string[] {
    const byValue = stored.map(
        (level) => formula.find((each) => each.level === level.value)?.title ?? '',
    );
    return byValue.map((title, i) => {
        const fallback = formula[i]?.title ?? '';
        return title || (byValue.includes(fallback) ? '' : fallback);
    });
}

// Runtime công thức đã coi mọi giá trị không hữu hạn là thiếu; đây chỉ là chốt chặn cuối (PF4).
const gaps = (values: readonly (number | null)[]) =>
    values.map((v) => (v !== null && Number.isFinite(v) ? v : null));

/** Khối lượng và VPVR do engine vẽ thẳng từ nến: không có gì để chạy hay áp kiểu. */
function engineDrawn(defId: BuiltinId): boolean {
    const def = builtinById(defId);
    return def === undefined || def.source === null || def.volumeProfile === true;
}

export function resolveInstance(inst: IndicatorInstance, bars: readonly Bar[]): Resolved {
    if (engineDrawn(inst.defId)) return EMPTY;
    const out = runOf(inst, bars);
    return out === null ? { ...EMPTY, error: true } : styled(inst, out);
}

/** Áp kiểu theo `withStyle` của BI: màu người chọn là màu cả đường, thay màu theo nến. */
function styled(inst: IndicatorInstance, out: RunOutcome): Resolved {
    const plots = drawn(out).map(({ plot, shape }, i): ResolvedPlot => {
        const style = inst.plots?.[String(i)];
        return {
            title: plot.title,
            color: style?.color ?? plot.style.color ?? FALLBACK_COLOR,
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
    const fills = out.fills.map((fill, i): ResolvedFill => {
        const style = inst.fills?.[String(i)];
        return {
            title: fill.title,
            lower: gaps(fill.lower),
            upper: gaps(fill.upper),
            color: style?.color ?? fill.color ?? FALLBACK_COLOR,
            opacity: style?.opacity ?? fill.opacity ?? FILL_OPACITY,
            offset: Math.trunc(fill.offset ?? 0),
        };
    });
    return { plots, levels, fills, error: false };
}

/** Tên tắt kèm tham số ("SMA 20", "Env 20 2,5"); Khối lượng không có tên tắt nên là `''`. */
export function shortLabel(inst: IndicatorInstance, locale: Locale): string {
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

/** Tên cho thông báo và aria-label: tên tắt, không có thì tên trong catalog (PF12). */
export function indicatorName(inst: IndicatorInstance, locale: Locale, t: TerminalT): string {
    return shortLabel(inst, locale) || t(builtinById(inst.defId)!.labelKey);
}

/** Một nến giả: đủ để công thức khai báo đường và mức, không cần dữ liệu thật. */
const SAMPLE: readonly Bar[] = [
    { time: 0, open: 1, high: 1, low: 1, close: 1, volume: 0, isClosed: true },
];

interface Sample {
    readonly key: string;
    /** `null`: engine tự vẽ (Khối lượng, VPVR), hay công thức lỗi. */
    readonly out: RunOutcome | null;
    /** Mức của công thức ở dạng lưu. */
    readonly levels: readonly LevelStyle[];
}

/**
 * Một lần chạy trên nến giả mỗi `defId`, giữ lần gần nhất theo tham số: hộp cài đặt hỏi lại cùng
 * phiên bản mỗi lần sửa kiểu, còn kiểu thì áp lại trên kết quả đã giữ.
 */
const samples = new Map<BuiltinId, Sample>();

function sampleOf(inst: IndicatorInstance): Sample {
    const key = JSON.stringify(effectiveParams(inst));
    const cached = samples.get(inst.defId);
    if (cached?.key === key) return cached;
    const out = engineDrawn(inst.defId) ? null : runOf(inst, SAMPLE);
    const sample: Sample = {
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
    samples.set(inst.defId, sample);
    return sample;
}

/** Kiểu đang áp (đường, màu, độ dày, vùng tô) trên nến giả: hộp cài đặt hiện mà không cần nến thật. */
export function resolveSample(inst: IndicatorInstance): Resolved {
    const { out } = sampleOf(inst);
    return out === null ? EMPTY : styled(inst, out);
}

/** Mức của công thức ở dạng lưu, để hộp cài đặt mở danh sách mức khi người dùng chưa đổi. */
export function defaultLevels(inst: IndicatorInstance): readonly LevelStyle[] {
    return sampleOf(inst).levels;
}

/** Tiêu đề của mức thứ `index` trong hộp cài đặt, theo cùng luật với `resolveInstance`. */
export function levelTitle(inst: IndicatorInstance, index: number): string {
    const sample = sampleOf(inst);
    return titlesOf(sample.out?.levels ?? [], inst.levels ?? sample.levels)[index] ?? '';
}
