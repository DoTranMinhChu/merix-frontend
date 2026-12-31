/**
 * Mẫu biểu đồ (khoá `merix.chartTemplates`): khung, kiểu nến, kiểu biến đổi và tham số, giá thực,
 * thang giá, chỉ báo; không có mã, so sánh hay hình vẽ. Viết lại quanh `IndicatorInstance` theo ý
 * của broker_intelligence `workspace/templates.ts` (`750b1eb`), không chép mẫu dựng sẵn.
 */
import { uuid } from '../ids';
import {
    newInstance,
    readUnknown,
    withUnknown,
    type UnknownIndicator,
} from '../indicators/instance';
import type { SaveResult } from '../indicators/sets';
import { saveDoc, type SaveOutcome } from './saveDoc';
import { DEFAULT_WORKSPACE, readSlot, WORKSPACE_VERSION, type ChartSlot } from './storage';

export const CHART_TEMPLATES_KEY = 'merix.chartTemplates';
export const MAX_CHART_TEMPLATES = 50;
export const MAX_TEMPLATE_NAME = 60;
const TEMPLATE_ID = /^tpl-[A-Za-z0-9-]{1,40}$/;

const FIELDS = [
    'timeframe',
    'seriesType',
    'chartType',
    'chartTypeParams',
    'realPrices',
    'scale',
    'indicators',
] as const;

export type ChartTemplate = {
    readonly id: string;
    readonly name: string;
    /** Chỉ để ghi lại, như của ô. */
    readonly unknownIndicators?: readonly UnknownIndicator[];
} & Pick<ChartSlot, (typeof FIELDS)[number]>;

const cleanName = (name: string) =>
    Array.from(name.normalize('NFC').trim()).slice(0, MAX_TEMPLATE_NAME).join('').trim();
const nameKey = (name: string) => name.toLocaleLowerCase('vi');

/** Phần của ô mà mẫu giữ. */
export const templateFields = (slot: ChartSlot) =>
    Object.fromEntries(FIELDS.map((f) => [f, slot[f]])) as Pick<ChartSlot, (typeof FIELDS)[number]>;

function readTemplate(raw: unknown): ChartTemplate | undefined {
    if (typeof raw !== 'object' || raw === null) return undefined;
    const { id, name, indicators } = raw as Record<string, unknown>;
    if (typeof id !== 'string' || !TEMPLATE_ID.test(id) || typeof name !== 'string')
        return undefined;
    const clean = cleanName(name);
    if (clean === '') return undefined;
    // Trường hỏng về mặc định của ô, như kho; thiếu danh sách chỉ báo là không có chỉ báo.
    const fallback = { ...DEFAULT_WORKSPACE.slots[0]!, indicators: [] };
    return {
        id,
        name: clean,
        ...templateFields(readSlot(raw, fallback, WORKSPACE_VERSION)),
        ...readUnknown(indicators),
    };
}

/** Theo thứ tự lưu. Đọc không bao giờ ghi; mẫu hỏng, id hay tên trùng bị bỏ từng mẫu. */
export function loadChartTemplates(storage: Storage | null): ChartTemplate[] {
    let doc: unknown;
    try {
        doc = JSON.parse(storage?.getItem(CHART_TEMPLATES_KEY) ?? 'null');
    } catch {
        return [];
    }
    return readTemplates(doc);
}

function readTemplates(doc: unknown): ChartTemplate[] {
    const { version, templates } = (doc ?? {}) as { version?: unknown; templates?: unknown };
    if (version !== 1 || !Array.isArray(templates)) return [];
    const out: ChartTemplate[] = [];
    for (const raw of templates) {
        const t = readTemplate(raw);
        if (t === undefined || out.some((each) => clashes(each, t))) continue;
        out.push(t);
        if (out.length === MAX_CHART_TEMPLATES) break;
    }
    return out;
}

const clashes = (a: ChartTemplate, b: ChartTemplate) =>
    a.id === b.id || nameKey(a.name) === nameKey(b.name);

const write = (templates: readonly ChartTemplate[], storage: Storage | null): SaveOutcome =>
    saveDoc(
        storage,
        CHART_TEMPLATES_KEY,
        { version: 1, templates: templates.map(withUnknown) },
        (old) => Array.isArray(old.templates) && readTemplates(old).length === old.templates.length,
    );

/** Trùng tên (không phân biệt hoa thường) thì thay mẫu cũ tại chỗ, giữ id. */
export function saveChartTemplate(
    name: string,
    slot: ChartSlot,
    storage: Storage | null,
): SaveResult {
    const clean = cleanName(name);
    if (clean === '') return 'empty';
    const current = loadChartTemplates(storage);
    const at = current.findIndex((each) => nameKey(each.name) === nameKey(clean));
    if (at < 0 && current.length >= MAX_CHART_TEMPLATES) return 'full';
    const template = {
        id: current[at]?.id ?? `tpl-${uuid()}`,
        name: clean,
        ...templateFields(slot),
    };
    const next = [...current];
    next.splice(at < 0 ? next.length : at, 1, template);
    const outcome = write(next, storage);
    if (outcome !== 'saved') return outcome;
    return at < 0 ? 'saved' : 'replaced';
}

/** Mẫu mà lần lưu tên `name` sẽ thay (cùng tên, không phân biệt hoa thường). */
export const templateNamed = (list: readonly ChartTemplate[], name: string) =>
    list.find((each) => nameKey(each.name) === nameKey(cleanName(name)));

/**
 * Hoàn tác thay mẫu: `old` về lại chỗ của mẫu cùng id. Mẫu ấy đã bị xoá, hay tên của `old` đã thuộc
 * mẫu khác, thì không đè. Ghi không được thì trả danh sách cũ.
 */
export function revertChartTemplate(old: ChartTemplate, storage: Storage | null): ChartTemplate[] {
    const current = loadChartTemplates(storage);
    const at = current.findIndex((each) => each.id === old.id);
    if (at < 0 || current.some((each) => each.id !== old.id && clashes(each, old))) return current;
    const next = current.with(at, old);
    return write(next, storage) === 'saved' ? next : current;
}

/** Ghi không được thì trả danh sách cũ. */
export function deleteChartTemplate(id: string, storage: Storage | null): ChartTemplate[] {
    const current = loadChartTemplates(storage);
    const next = current.filter((each) => each.id !== id);
    return write(next, storage) === 'saved' ? next : current;
}

/** Hoàn tác xoá. Đã có mẫu cùng id hay tên, hay đã đủ 50, thì không đè. */
export function restoreChartTemplate(
    t: ChartTemplate,
    index: number,
    storage: Storage | null,
): ChartTemplate[] {
    const current = loadChartTemplates(storage);
    if (current.length >= MAX_CHART_TEMPLATES || current.some((each) => clashes(each, t)))
        return current;
    const next = [...current];
    next.splice(index, 0, t);
    return write(next, storage) === 'saved' ? next : current;
}

/**
 * Giữ mã, mốc và so sánh của ô. Mọi đối tượng là bản riêng, chỉ báo nhận id mới. Đang so sánh thì ô
 * vẫn ở phần trăm; thang của mẫu là thang trả lại khi gỡ mã cuối.
 */
export function applyChartTemplate(slot: ChartSlot, t: ChartTemplate): ChartSlot {
    const copy = structuredClone(templateFields(t as unknown as ChartSlot));
    const next = {
        ...slot,
        ...copy,
        indicators: copy.indicators.map((each) => ({ ...each, id: newInstance(each.defId).id })),
    };
    if (slot.compare.length === 0) return next;
    return {
        ...next,
        scale: { ...copy.scale, mode: 'percentage' },
        scaleBeforeCompare: copy.scale.mode,
    };
}
