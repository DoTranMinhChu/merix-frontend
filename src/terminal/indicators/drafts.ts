/**
 * Mỗi nháp một khoá `merix.customIndicators.<id>`. Không import Solid hay engine: proxy phía máy
 * chủ cũng dùng file này.
 */
import { isRecord, parseJson } from '@core/storage';
import { announceWrite, LOCAL_WRITE_EVENT } from '../../account/announce';
import { uuid } from '../ids';

export const DRAFT_PREFIX = 'merix.customIndicators.';
/** `sessionStorage`: chữ đang gõ mà chưa lưu, không đồng bộ. */
export { EDITOR_BUFFER_KEY } from '../../account/editorBuffer';
/** Chỉ chặn lúc tạo nháp mới; đồng bộ có thể mang về nhiều hơn. */
export const MAX_DRAFTS = 100;
export const DRAFT_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Cùng giá trị với `MAX_SOURCE_BYTES` của `terminal/formula/protocol.ts`. */
const MAX_SOURCE_BYTES = 65_536;
/** Dưới trần 1 MiB mỗi tài liệu của máy chủ. */
const MAX_DOC_BYTES = 1_000_000;
const MAX_NAME = 60;

export interface Draft {
    readonly version: 1;
    readonly id: string;
    /** 1–60 ký tự. */
    readonly name: string;
    readonly source: string;
    readonly params: Readonly<Record<string, number | boolean | string>>;
    readonly derivedFrom: {
        readonly versionId: number;
        readonly slug: string;
        readonly version: string;
        readonly name: string;
        readonly author: string;
    } | null;
    readonly published: { readonly indicatorId: number; readonly slug: string } | null;
    readonly createdAt: string;
    readonly updatedAt: string;
}
export type DraftOrigin = NonNullable<Draft['derivedFrom']>;

// Cắt theo điểm mã, sau khi chuẩn hoá NFC.
const cut = (name: string, max: number) => Array.from(name).slice(0, max).join('').trim();
const cleanName = (name: string) => cut(name.normalize('NFC').trim(), MAX_NAME);

/** `null` hay vắng là không có; thiếu trường hay sai kiểu là hỏng. */
function link<T>(value: unknown, fields: Record<keyof T & string, 'number' | 'string'>) {
    if (value === null || value === undefined) return null;
    if (!isRecord(value)) return undefined;
    const names = Object.keys(fields) as (keyof T & string)[];
    if (names.some((name) => typeof value[name] !== fields[name])) return undefined;
    return Object.fromEntries(names.map((name) => [name, value[name]])) as T;
}

export function readDraft(raw: string | null): Draft | null {
    let doc: unknown;
    try {
        doc = JSON.parse(raw ?? 'null');
    } catch {
        return null;
    }
    if (!isRecord(doc) || doc.version !== 1) return null;
    const { id, name, source, params, createdAt, updatedAt } = doc;
    if (typeof id !== 'string' || !DRAFT_ID.test(id)) return null;
    if (typeof name !== 'string' || typeof source !== 'string') return null;
    if (typeof createdAt !== 'string' || typeof updatedAt !== 'string') return null;
    if (!isRecord(params) || Object.hasOwn(params, '__proto__')) return null;
    if (!Object.values(params).every((v) => ['number', 'boolean', 'string'].includes(typeof v)))
        return null;
    const clean = cleanName(name);
    const derivedFrom = link<DraftOrigin>(doc.derivedFrom, {
        versionId: 'number',
        slug: 'string',
        version: 'string',
        name: 'string',
        author: 'string',
    });
    const published = link<NonNullable<Draft['published']>>(doc.published, {
        indicatorId: 'number',
        slug: 'string',
    });
    if (clean === '' || derivedFrom === undefined || published === undefined) return null;
    return {
        version: 1,
        id,
        name: clean,
        source,
        params: params as Draft['params'],
        derivedFrom,
        published,
        createdAt,
        updatedAt,
    };
}

export function getDraft(id: string, storage: Storage | null): Draft | null {
    try {
        const draft = readDraft(storage?.getItem(DRAFT_PREFIX + id) ?? null);
        return draft?.id === id ? draft : null;
    } catch {
        return null;
    }
}

/** Mới sửa trước. Khoá hỏng bị bỏ qua, và ở yên trong kho. */
export function loadDrafts(storage: Storage | null): Draft[] {
    const drafts: Draft[] = [];
    try {
        for (let i = 0; i < (storage?.length ?? 0); i += 1) {
            const key = storage!.key(i);
            const draft =
                key?.startsWith(DRAFT_PREFIX) && getDraft(key.slice(DRAFT_PREFIX.length), storage);
            if (draft) drafts.push(draft);
        }
    } catch {
        // `localStorage` bị chặn: như không có nháp nào.
    }
    return drafts.sort((a, b) => +(a.updatedAt < b.updatedAt) - +(a.updatedAt > b.updatedAt));
}

/**
 * Bản đang lưu khi nó khác bản đã mở (`openedAt` là `updatedAt` lúc mở; `null`: chưa từng lưu), tức
 * nơi khác vừa đổi nó. Không thì `null`.
 */
export function changedDraft(
    id: string,
    openedAt: string | null,
    storage: Storage | null,
): Draft | null {
    const stored = getDraft(id, storage);
    return stored?.updatedAt === openedAt ? null : stored;
}

const byteLength = (text: string) => new TextEncoder().encode(text).length;

/** Ghi đè mà không so: người gọi giữ nháp trong bộ nhớ phải hỏi `changedDraft` trước. */
export function saveDraft(
    draft: Draft,
    storage: Storage | null,
): 'saved' | 'full' | 'tooLarge' | 'failed' {
    const stamped = { ...draft, updatedAt: new Date().toISOString() };
    const clean = readDraft(JSON.stringify(stamped));
    if (!clean) return 'failed';
    const json = JSON.stringify(clean);
    if (byteLength(clean.source) > MAX_SOURCE_BYTES || byteLength(json) > MAX_DOC_BYTES)
        return 'tooLarge';
    const key = DRAFT_PREFIX + clean.id;
    try {
        if (!storage) return 'failed';
        const old = storage.getItem(key);
        const stored = parseJson(old);
        if (isRecord(stored) && Number(stored.version) > draft.version) return 'failed';
        if (old === null && loadDrafts(storage).length >= MAX_DRAFTS) return 'full';
        storage.setItem(key, json);
        announceWrite(key);
        const now = storage.getItem(key);
        if (now === json) return 'saved';
        // `markEdit` (`account/sync.ts`) vừa xoá bản không ghi được chủ. Trả lại bản cũ, không báo
        // vì với đồng bộ nó chưa hề đổi.
        if (now === null && old !== null) storage.setItem(key, old);
        return 'failed';
    } catch {
        return 'failed';
    }
}

/** `false` khi không có nháp đó, hay kho không cho xoá. */
export function deleteDraft(id: string, storage: Storage | null): boolean {
    const key = DRAFT_PREFIX + id;
    try {
        if (!storage || storage.getItem(key) === null) return false;
        storage.removeItem(key);
        announceWrite(key);
        return true;
    } catch {
        return false;
    }
}

export function newDraft(init: {
    name: string;
    source: string;
    derivedFrom?: DraftOrigin | null;
}): Draft {
    const now = new Date().toISOString();
    return {
        version: 1,
        id: uuid(),
        name: cleanName(init.name),
        source: init.source,
        params: {},
        derivedFrom: init.derivedFrom ?? null,
        published: null,
        createdAt: now,
        updatedAt: now,
    };
}

/** Tên không trùng `taken`, không phân biệt hoa thường. */
export function copyName(name: string, taken: readonly string[]): string {
    const keyOf = (text: string) => cleanName(text).toLocaleLowerCase('vi');
    const used = new Set(taken.map(keyOf));
    const base = cleanName(name).replace(/ \(\d+\)$/, '');
    for (let n = 2; ; n += 1) {
        const suffix = ` (${n})`;
        const next = cut(base, MAX_NAME - suffix.length) + suffix;
        if (!used.has(keyOf(next))) return next;
    }
}

const contentOf = ({ source, params }: Draft) =>
    JSON.stringify([source, Object.entries(params).sort(([a], [b]) => (a < b ? -1 : 1))]);

/**
 * UUID v8 suy từ chữ bằng FNV-1a. Trùng id không mất gì vì người gọi so nội dung (`splitConflict`).
 */
function idFrom(text: string): string {
    const h = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b]
        .map((seed) => {
            let hash = seed;
            for (let i = 0; i < text.length; i += 1)
                hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
            return (hash >>> 0).toString(16).padStart(8, '0');
        })
        .join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20)}`;
}

/**
 * Bản trên máy thành nháp mới, bản máy chủ giữ id cũ. `null` khi hai bản giống nhau hay bản trên
 * máy không đọc được.
 * Id mới suy từ id cũ và nội dung, nên tách lại ở tab hay máy khác không đẻ thêm bản. Id ấy đang
 * giữ nội dung khác thì gọi lại với bản đang có làm `remoteRaw`, bản vừa tách làm `localRaw`.
 */
export function splitConflict(
    remoteRaw: string,
    localRaw: string,
    taken: readonly string[],
): Draft | null {
    const [theirs, mine] = [readDraft(remoteRaw), readDraft(localRaw)];
    if (!mine || (theirs && contentOf(theirs) === contentOf(mine))) return null;
    const id = idFrom(mine.id + contentOf(mine));
    return { ...mine, id, name: copyName(mine.name, taken) };
}

/** Báo id của nháp vừa được ghi hay xoá, kể cả từ tab khác hay do đồng bộ. */
export function onDraftsChange(cb: (id: string) => void): () => void {
    const tell = (key: string | null) => {
        const id = key?.startsWith(DRAFT_PREFIX) ? key.slice(DRAFT_PREFIX.length) : '';
        if (DRAFT_ID.test(id)) cb(id);
    };
    const onWrite = (event: Event) => tell((event as CustomEvent<string>).detail);
    const onStorage = (event: Event) => tell((event as StorageEvent).key);
    globalThis.addEventListener(LOCAL_WRITE_EVENT, onWrite);
    globalThis.addEventListener('storage', onStorage);
    return () => {
        globalThis.removeEventListener(LOCAL_WRITE_EVENT, onWrite);
        globalThis.removeEventListener('storage', onStorage);
    };
}
