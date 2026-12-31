// Dựa trên broker_intelligence `frontend/src/workspace/storage.ts` (`IndicatorOverride`,
// `readOverrides`, `readStyle`) và `frontend/src/indicators/instance.ts` (`newInstance`) (`750b1eb`);
// đã sửa: một `IndicatorInstance` phẳng thay cặp id và override, bỏ `bindings`, `scale`,
// `precision`, `name`, `period`, `color` cũ và kiểu vẽ; thêm giới hạn 12 phiên bản mỗi ô và một
// Khối lượng, một VPVR mỗi ô.
// Đọc kho không biên dịch công thức: tham số chỉ được kiểm kiểu thô ở đây, còn có hợp khai báo
// `input` hay không thì `effectiveParams` (resolve.ts) quyết khi tính.
import { uuid } from '../ids';
import type { BuiltinId } from './registry';
import { isDefId, isUserDefId, type DefId } from './user';

export interface PlotStyle {
    readonly color?: string;
    /** Số nguyên 1–4. */
    readonly width?: number;
    readonly hidden?: true;
}
export interface LevelStyle {
    readonly value: number;
    readonly color?: string;
    readonly dash?: 'dashed' | 'dotted';
    readonly hidden?: true;
}
export interface FillStyle {
    readonly color?: string;
    /** 0–1. */
    readonly opacity?: number;
}

/** Một chỉ báo trên một ô. Chỉ lưu phần người dùng đổi; trường thiếu theo công thức. */
export interface IndicatorInstance {
    /** `${defId}:${hậu tố}`, hậu tố /^[A-Za-z0-9-]{1,40}$/ (uuid khi thêm mới). */
    readonly id: string;
    readonly defId: DefId;
    /** Theo tên `input` của công thức. */
    readonly params?: Readonly<Record<string, number | boolean | string>>;
    readonly hidden?: true;
    /** Người dùng chuyển; thiếu là theo công thức. */
    readonly pane?: 'main' | 'own';
    /** Tỉ lệ chiều cao khung con, 0,05–0,9. */
    readonly height?: number;
    /**
     * Khoá của chỉ báo dựng sẵn là chỉ số đường "0".."15"; của người dùng là "<lần thứ>:<tên>" theo
     * tên trong công thức (`styleKeys` ở resolve.ts).
     */
    readonly plots?: Readonly<Record<string, PlotStyle>>;
    /** Có thì thay hẳn mức của công thức; tối đa 20. */
    readonly levels?: readonly LevelStyle[];
    /** Khoá như của `plots`. */
    readonly fills?: Readonly<Record<string, FillStyle>>;
    /** Chỉ Khối lượng và VPVR (`COLOUR_KEYS`): engine vẽ chúng thẳng từ nến, không qua đường vẽ. */
    readonly colors?: Readonly<Record<string, string>>;
}

/** Chỉ báo mà trang chứa biểu đồ muốn cho xem: cái nào, với tham số nào. */
export type WantedIndicator = Pick<IndicatorInstance, 'defId' | 'params'>;

/** Khoá màu cho phép theo công thức. */
export const COLOUR_KEYS = {
    volume: ['up', 'down'],
    vpvr: ['up', 'down', 'poc', 'valueArea'],
} as const satisfies Partial<Record<BuiltinId, readonly string[]>>;

export type ColouredId = keyof typeof COLOUR_KEYS;

export const isColoured = (id: DefId): id is ColouredId => Object.hasOwn(COLOUR_KEYS, id);

export const MAX_INDICATORS = 12;
export const ONE_PER_CHART: readonly DefId[] = ['volume', 'vpvr'];

/** Gán `undefined` là xoá trường (nút "Về mặc định"). */
export type IndicatorPatch = {
    [K in Exclude<keyof IndicatorInstance, 'id' | 'defId'>]?: IndicatorInstance[K] | undefined;
};

export type AddOutcome =
    | { ok: true; list: IndicatorInstance[]; added: IndicatorInstance }
    | { ok: false; reason: 'limit' | 'once' };

/** Số mức tối đa của một phiên bản; hộp cài đặt dùng chung để nút "Thêm mức" khớp với kho. */
export const MAX_LEVELS = 20;
export const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;
/** Dạng chung của mọi `defId`; khác dạng này là mục hỏng, không phải chỉ báo của bản khác. */
const DEF_ID = /^[A-Za-z][\w:-]*$/;
const ID_SUFFIX = /^[A-Za-z0-9-]{1,40}$/;
/**
 * Tên `input` là định danh của công thức. Ngôn ngữ không giới hạn độ dài, nên ở đây cũng không: tên
 * bị bỏ là người dùng mất giá trị đã đặt sau khi tải lại. `__proto__` thì công thức không khai được,
 * và gán khoá này là đổi nguyên mẫu thay vì ghi.
 */
const PARAM_NAME = /^(?!__proto__$)[A-Za-z_][A-Za-z0-9_]*$/;
/** Tối đa 16 đường mỗi công thức; tên đã qua hộp cát dài tối đa 60 ký tự (`sanitise.ts`). */
const STYLE_INDEX = /^(?:\d|1[0-5])$/;
const STYLE_TITLE = /^(?:[1-9]|1[0-6]):.{0,60}$/su;
/** Trần của một tham số chữ, tính như `maxLength` của ô nhập. */
export const MAX_PARAM_TEXT = 200;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Bỏ mọi trường `undefined`; còn rỗng thì `undefined`. */
function defined<T extends object>(value: { [K in keyof T]?: T[K] | undefined }): T | undefined {
    const kept = Object.entries(value).filter(([, v]) => v !== undefined);
    return kept.length > 0 ? (Object.fromEntries(kept) as T) : undefined;
}

const colour = (v: unknown) => (typeof v === 'string' && HEX_COLOUR.test(v) ? v : undefined);
const inRange = (v: unknown, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined;
const yes = (v: unknown) => (v === true ? (true as const) : undefined);

/** Bảng khoá đường hay vùng tô → kiểu; mỗi mục xét riêng, mục hỏng chỉ mất chính nó. */
function readStyles<T extends object>(
    defId: DefId,
    value: unknown,
    read: (entry: Record<string, unknown>) => T | undefined,
): Record<string, T> | undefined {
    if (!isRecord(value)) return undefined;
    const keys = isUserDefId(defId) ? STYLE_TITLE : STYLE_INDEX;
    const kept = Object.entries(value).flatMap(([key, entry]) => {
        const style = keys.test(key) && isRecord(entry) ? read(entry) : undefined;
        return style === undefined ? [] : [[key, style] as const];
    });
    return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

function readColours(defId: DefId, value: unknown): IndicatorInstance['colors'] {
    if (!isRecord(value)) return undefined;
    const keys: readonly string[] = isColoured(defId) ? COLOUR_KEYS[defId] : [];
    const kept = keys.flatMap((key) =>
        colour(value[key]) === undefined ? [] : [[key, value[key] as string] as const],
    );
    return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

function readParams(value: unknown): IndicatorInstance['params'] {
    if (!isRecord(value)) return undefined;
    const kept = Object.entries(value).filter(
        (entry): entry is [string, number | boolean | string] => {
            const [name, v] = entry;
            return (
                PARAM_NAME.test(name) &&
                ((typeof v === 'number' && Number.isFinite(v)) ||
                    typeof v === 'boolean' ||
                    (typeof v === 'string' && v.length <= MAX_PARAM_TEXT))
            );
        },
    );
    return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

/**
 * `[]` lưu trong kho là người dùng đã xoá hết mức. Danh sách có mục mà không mục nào hợp thì coi như
 * không có, để mức của công thức hiện lại thay vì biến mất.
 */
function readLevels(value: unknown): readonly LevelStyle[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const kept = value.slice(0, MAX_LEVELS).flatMap((entry): LevelStyle[] => {
        if (!isRecord(entry)) return [];
        const level = inRange(entry['value'], -1e12, 1e12);
        if (level === undefined) return [];
        const dash = entry['dash'];
        return [
            defined<LevelStyle>({
                value: level,
                color: colour(entry['color']),
                dash: dash === 'dashed' || dash === 'dotted' ? dash : undefined,
                hidden: yes(entry['hidden']),
            })!,
        ];
    });
    return value.length > 0 && kept.length === 0 ? undefined : kept;
}

function readInstance(raw: unknown): IndicatorInstance | undefined {
    if (!isRecord(raw)) return undefined;
    const { id, defId } = raw;
    if (!isDefId(defId) || typeof id !== 'string') return undefined;
    if (!id.startsWith(`${defId}:`) || !ID_SUFFIX.test(id.slice(defId.length + 1)))
        return undefined;
    const pane = raw['pane'];
    return defined<IndicatorInstance>({
        id,
        defId,
        params: readParams(raw['params']),
        hidden: yes(raw['hidden']),
        pane: pane === 'main' || pane === 'own' ? pane : undefined,
        height: inRange(raw['height'], 0.05, 0.9),
        plots: readStyles(defId, raw['plots'], (entry) =>
            defined<PlotStyle>({
                color: colour(entry['color']),
                width: Number.isInteger(entry['width']) ? inRange(entry['width'], 1, 4) : undefined,
                hidden: yes(entry['hidden']),
            }),
        ),
        colors: readColours(defId, raw['colors']),
        levels: readLevels(raw['levels']),
        fills: readStyles(defId, raw['fills'], (entry) =>
            defined<FillStyle>({
                color: colour(entry['color']),
                opacity: inRange(entry['opacity'], 0, 1),
            }),
        ),
    });
}

/**
 * Danh sách chỉ báo của một ô từ kho. Mục hỏng, `defId` lạ hay id trùng (giữ cái đầu) bị bỏ từng
 * mục; cuối cùng áp `fitList` để kho không bao giờ cho hai Khối lượng hay quá 12 phiên bản (PF13).
 */
export function readIndicators(raw: unknown): IndicatorInstance[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: IndicatorInstance[] = [];
    for (const entry of raw) {
        const inst = readInstance(entry);
        if (inst === undefined || seen.has(inst.id)) continue;
        seen.add(inst.id);
        out.push(inst);
    }
    return fitList(out);
}

/** Mục có `defId` mà bản này không biết, kèm chỗ của nó trong danh sách gốc. */
export interface UnknownIndicator {
    readonly at: number;
    readonly entry: unknown;
}

/** Các mục `readIndicators` bỏ vì `defId` lạ, để lần ghi sau trả lại (`withUnknown`). */
export function readUnknown(raw: unknown): { unknownIndicators?: readonly UnknownIndicator[] } {
    if (!Array.isArray(raw)) return {};
    const found = raw.flatMap((entry: unknown, at) =>
        isRecord(entry) && DEF_ID.test(String(entry['defId'])) && !isDefId(entry['defId'])
            ? [{ at, entry }]
            : [],
    );
    return found.length > 0 ? { unknownIndicators: found } : {};
}

/** Dạng để ghi: các mục lạ về lại chỗ cũ trong `indicators`. */
export function withUnknown<
    T extends {
        readonly indicators: readonly IndicatorInstance[];
        readonly unknownIndicators?: readonly UnknownIndicator[] | undefined;
    },
>({ unknownIndicators = [], ...rest }: T) {
    const indicators: unknown[] = [...rest.indicators];
    for (const { at, entry } of unknownIndicators) indicators.splice(at, 0, entry);
    return { ...rest, indicators };
}

export function newInstance(defId: DefId): IndicatorInstance {
    return { id: `${defId}:${uuid()}`, defId };
}

/**
 * Cùng chỉ báo thư viện ở phiên bản khác: id mới, giữ tham số, kiểu và khung. Tham số bản mới không
 * còn vẫn nằm trong kho; `effectiveParams` không đưa nó vào công thức.
 */
export function upgradeInstance(inst: IndicatorInstance, versionId: number): IndicatorInstance {
    return { ...inst, ...newInstance(`lib:${versionId}`) };
}

/** Có ít nhất một giá trị khác `undefined` ở đâu đó bên trong (`{ '0': { hidden: undefined } }` thì không). */
const hasValue = (v: unknown): boolean =>
    typeof v === 'object' && v !== null ? Object.values(v).some(hasValue) : v !== undefined;

/**
 * Áp bản vá rồi đọc lại bằng chính bộ đọc kho: giá trị ngoài miền (màu không phải `#rrggbb`, độ
 * dày ngoài 1–4, độ mờ ngoài 0–1, mức không hữu hạn hay quá `±1e12`, quá 20 mức) bị bỏ như lần tải
 * sau sẽ bỏ, nên store và kho luôn khớp nhau. `undefined` là xoá trường; một trường mà bản vá có giá
 * trị nhưng bộ đọc bỏ trọn (vd. `height: 3`) thì giữ giá trị cũ, không xoá.
 */
export function patchInstance(inst: IndicatorInstance, patch: IndicatorPatch): IndicatorInstance {
    const next = readInstance({ ...inst, ...patch });
    if (next === undefined) return inst;
    const rejected = (Object.keys(patch) as (keyof IndicatorPatch)[]).filter(
        (key) => !(key in next) && key in inst && hasValue(patch[key]),
    );
    return rejected.length === 0
        ? next
        : { ...next, ...Object.fromEntries(rejected.map((key) => [key, inst[key]])) };
}

/** Lý do không thêm được `defId` vào danh sách, hoặc `null` nếu được. */
function refusal(list: readonly IndicatorInstance[], defId: DefId): 'limit' | 'once' | null {
    if (ONE_PER_CHART.includes(defId) && list.some((each) => each.defId === defId)) return 'once';
    return list.length >= MAX_INDICATORS ? 'limit' : null;
}

export function addInstance(list: readonly IndicatorInstance[], defId: DefId): AddOutcome {
    const reason = refusal(list, defId);
    if (reason !== null) return { ok: false, reason };
    const added = newInstance(defId);
    return { ok: true, list: [...list, added], added };
}

/**
 * Hoàn tác gỡ: chèn lại ở vị trí cũ (kẹp trong độ dài). Id đã có, hay giờ thêm sẽ bị từ chối
 * (đủ 12, hoặc đã thêm lại Khối lượng), thì danh sách giữ nguyên.
 */
export function restoreInstance(
    list: readonly IndicatorInstance[],
    removed: IndicatorInstance,
    at: number,
): IndicatorInstance[] {
    if (list.some((each) => each.id === removed.id) || refusal(list, removed.defId) !== null) {
        return [...list];
    }
    const index = Math.min(Math.max(0, Math.trunc(at)), list.length);
    return [...list.slice(0, index), removed, ...list.slice(index)];
}

/** Bỏ phần vượt `ONE_PER_CHART` và `MAX_INDICATORS`, giữ thứ tự (cùng luật với `addInstance`). */
export function fitList(list: readonly IndicatorInstance[]): IndicatorInstance[] {
    const out: IndicatorInstance[] = [];
    for (const inst of list) if (refusal(out, inst.defId) === null) out.push(inst);
    return out;
}
