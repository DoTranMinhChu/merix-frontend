import { uuid } from '../ids';
import { saveDoc, type SaveOutcome } from '../workspace/saveDoc';
import {
    fitList,
    newInstance,
    readIndicators,
    readUnknown,
    withUnknown,
    type IndicatorInstance,
    type UnknownIndicator,
} from './instance';

export const SETS_KEY = 'merix.indicatorSets';
export const MAX_SETS = 50;
export const MAX_SET_NAME = 60;

export interface IndicatorSet {
    readonly id: string;
    readonly name: string;
    readonly indicators: readonly IndicatorInstance[];
    /** Chỉ để ghi lại, như của ô biểu đồ. */
    readonly unknownIndicators?: readonly UnknownIndicator[];
}

export type SaveResult = SaveOutcome | 'replaced' | 'empty' | 'full';

const SET_ID = /^set-[A-Za-z0-9-]{1,40}$/;

// NFC để tên gõ dựng sẵn và tên dán dạng dấu rời là một. Cắt theo điểm mã nên không tách đôi một
// emoji.
const cleanName = (name: string) =>
    Array.from(name.normalize('NFC').trim()).slice(0, MAX_SET_NAME).join('').trim();
/** Trùng tên không phân biệt hoa thường. */
const nameKey = (name: string) => name.toLocaleLowerCase('vi');
const byName = (a: IndicatorSet, b: IndicatorSet) => a.name.localeCompare(b.name, 'vi');

function readSet(raw: unknown): IndicatorSet | undefined {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
    const { id, name, indicators } = raw as Record<string, unknown>;
    if (typeof id !== 'string' || !SET_ID.test(id) || typeof name !== 'string') return undefined;
    const clean = cleanName(name);
    const list = readIndicators(indicators);
    // Bộ không tên hay không còn chỉ báo nào thì bỏ.
    return clean === '' || list.length === 0
        ? undefined
        : { id, name: clean, indicators: list, ...readUnknown(indicators) };
}

/**
 * Xếp theo tên. Kho thiếu, hỏng, phiên bản lạ hay ném lỗi thì `[]`; đọc không ghi. Bộ hỏng, id hay
 * tên trùng bị bỏ từng bộ.
 */
export function loadIndicatorSets(storage: Storage | null): IndicatorSet[] {
    let doc: unknown;
    try {
        doc = JSON.parse(storage?.getItem(SETS_KEY) ?? 'null');
    } catch {
        return [];
    }
    return readSets(doc);
}

function readSets(doc: unknown): IndicatorSet[] {
    const { version, sets } = (doc ?? {}) as { version?: unknown; sets?: unknown };
    if (version !== 1 || !Array.isArray(sets)) return [];
    const ids = new Set<string>();
    const names = new Set<string>();
    const out: IndicatorSet[] = [];
    for (const raw of sets) {
        const set = readSet(raw);
        if (set === undefined || ids.has(set.id) || names.has(nameKey(set.name))) continue;
        ids.add(set.id);
        names.add(nameKey(set.name));
        out.push(set);
        if (out.length === MAX_SETS) break;
    }
    return out.sort(byName);
}

const write = (sets: readonly IndicatorSet[], storage: Storage | null): SaveOutcome =>
    saveDoc(
        storage,
        SETS_KEY,
        { version: 1, sets: sets.map(withUnknown) },
        (old) => Array.isArray(old.sets) && readSets(old).length === old.sets.length,
    );

/** Trùng tên thì thay bộ cũ. */
export function saveIndicatorSet(
    name: string,
    indicators: readonly IndicatorInstance[],
    storage: Storage | null,
): { sets: IndicatorSet[]; result: SaveResult } {
    const current = loadIndicatorSets(storage);
    const clean = cleanName(name);
    if (clean === '' || indicators.length === 0) return { sets: current, result: 'empty' };
    const same = current.find((set) => nameKey(set.name) === nameKey(clean));
    if (same === undefined && current.length >= MAX_SETS) return { sets: current, result: 'full' };
    const set: IndicatorSet = {
        id: same?.id ?? `set-${uuid()}`,
        name: clean,
        indicators: fitList(indicators),
    };
    const next = [...current.filter((each) => each !== same), set].sort(byName);
    const outcome = write(next, storage);
    if (outcome !== 'saved') return { sets: current, result: outcome };
    // Đọc lại bản vừa ghi: `indicators` có thể là proxy của store workspace, đổi theo biểu đồ sau
    // này.
    return { sets: loadIndicatorSets(storage), result: same === undefined ? 'saved' : 'replaced' };
}

/**
 * Ghi lại đúng `set`. Đã có bộ cùng id hay cùng tên (vừa lưu trong lúc chờ) thì `taken`, không đè.
 */
export function restoreIndicatorSet(
    set: IndicatorSet,
    storage: Storage | null,
): { sets: IndicatorSet[]; result: 'restored' | 'taken' | 'full' | 'newer' | 'failed' } {
    const current = loadIndicatorSets(storage);
    if (current.some((each) => each.id === set.id || nameKey(each.name) === nameKey(set.name)))
        return { sets: current, result: 'taken' };
    if (current.length >= MAX_SETS) return { sets: current, result: 'full' };
    const outcome = write([...current, set].sort(byName), storage);
    if (outcome !== 'saved') return { sets: current, result: outcome };
    return { sets: loadIndicatorSets(storage), result: 'restored' };
}

/** Ghi không được thì trả danh sách cũ. */
export function deleteIndicatorSet(id: string, storage: Storage | null): IndicatorSet[] {
    const current = loadIndicatorSets(storage);
    const next = current.filter((set) => set.id !== id);
    if (next.length === current.length || write(next, storage) !== 'saved') return current;
    return next;
}

/** Mỗi phiên bản nhận id mới để áp hai lần không trùng id, rồi qua `fitList`. */
export function instancesOf(set: IndicatorSet): IndicatorInstance[] {
    return fitList(set.indicators.map((inst) => ({ ...inst, id: newInstance(inst.defId).id })));
}
