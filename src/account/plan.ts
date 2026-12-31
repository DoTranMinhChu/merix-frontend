/**
 * Kế hoạch kéo về, thuần: so bản chụp của máy chủ với `meta` và dữ liệu trên máy. Không ghi gì;
 * bộ điều phối áp kế hoạch.
 */
import { readDrawings } from '@merix/chart';
import type { fetchAdjustments as FetchAdjustments } from '../terminal/data/merixBars';
import { keepBackup } from '../terminal/drawings/docs';
import { rebaseDrawings, toSegments } from '../terminal/drawings/rebase';
import type { WatchlistSort } from '../terminal/watchlist/sort';
import {
    DEFAULT_LIST_ID,
    LEGACY_WATCHLIST_KEY,
    MAX_LIST_SYMBOLS,
    MAX_LISTS,
    readWatchlists,
    type NamedWatchlist,
    type WatchlistState,
} from '../terminal/workspace/watchlists';
import {
    browserKeys,
    emptyMeta,
    own,
    parseJson,
    type DocEntry,
    type ListEntry,
    type SyncMeta,
} from './meta';
import {
    WATCHLISTS_STORAGE_KEY,
    docRefOf,
    isMany,
    storageKeyOf,
    unitId,
    type DocKind,
    type DocRef,
} from './units';

export interface ServerList {
    id: string;
    name: string;
    position: number;
    sort: WatchlistSort | null;
    symbols: string[];
    version: number;
    updatedAt: string;
}
export interface ServerDocMeta {
    kind: DocKind;
    key: string;
    version: number;
    updatedAt: string;
}
export interface SyncSnapshot {
    watchlists: ServerList[];
    documents: ServerDocMeta[];
}
export interface LocalView {
    get(key: string): string | null;
    keys(): string[];
}
export interface PullPlan {
    wipeFirst: boolean; // meta.userId khác người đang đăng nhập
    fetchDocs: DocRef[]; // tải body rồi ghi vào máy
    /** Máy dirty, máy chủ đã đổi hay đã xoá (đã xoá thì khoá cũng nằm ở `removeKeys`). */
    conflictDocs: DocRef[];
    removeKeys: string[]; // khoá xoá khỏi máy
    pushDocs: DocRef[]; // đánh dấu dirty để đẩy
    watchlists: WatchlistState | null; // null = không đổi trên máy
    pushLists: string[];
    deleteLists: string[];
    /** Hai bên cùng đổi. Danh mục còn ở cả hai bên thì được gộp, và nằm cả ở `pushLists` khi cần đẩy. */
    conflictLists: string[];
    /** Phần của `conflictLists` mà bản sau khi gộp thiếu một thay đổi của máy này. */
    overruledLists: string[];
    /** Giá trị trên máy mà người dùng phải có bản sao trước khi nó bị thay. */
    backup: Record<string, string> | null;
    meta: SyncMeta; // meta sau khi áp kế hoạch (chưa tính body vừa tải)
}

export const listDigest = (list: NamedWatchlist, position: number): string =>
    JSON.stringify([list.name, position, list.sort, list.symbols]);

/**
 * Mục của danh mục có thay đổi chưa đẩy. `base` là `listDigest` của phiên bản `v`: `digest` lúc đó đã
 * theo giá trị mới trên máy, mà gộp ba bên cần bản gốc chung.
 */
export type EditedList = ListEntry & { base?: string };

export const baseOf = (entry: EditedList | undefined): string | undefined =>
    entry?.dirty ? entry.base : entry?.v ? entry.digest : undefined;

type ListContent = Pick<NamedWatchlist, 'name' | 'sort' | 'symbols'>;

/** Ngược của `listDigest`. */
function contentOf(digest: string | undefined): ListContent | null {
    const d = parseJson(digest ?? null);
    return Array.isArray(d) && Array.isArray(d[3])
        ? { name: d[0], sort: d[2], symbols: d[3] }
        : null;
}

/**
 * Gộp ba bên các mã như một tập: mã thêm ở một bên thì ở lại, mã có trong `base` mà một bên đã bỏ thì
 * bỏ. Không có `base` thì không phân biệt được đã bỏ hay chưa từng có, nên lấy hợp. Tên, cách sắp và
 * thứ tự theo máy chủ; `overruled` khi điều đó, hay trần số mã, làm mất một thay đổi của máy này.
 */
export function mergeList(
    mine: ListContent,
    theirs: ListContent,
    base: ListContent | null,
): { symbols: string[]; overruled: boolean } {
    const [here, there, before] = [mine, theirs, base].map((l) => new Set(l?.symbols)) as [
        Set<string>,
        Set<string>,
        Set<string>,
    ];
    const symbols = [
        ...theirs.symbols.filter((s) => here.has(s) || !before.has(s)),
        ...mine.symbols.filter((s) => !there.has(s) && !before.has(s)),
    ];
    const sortOf = ({ sort }: ListContent) => sort && `${sort.column} ${sort.dir}`;
    const merged = new Set(symbols);
    /** Thứ tự các mã chung của hai tập khác nhau. */
    const reordered = (a: Set<string>, b: Set<string>) =>
        [...a].filter((s) => b.has(s)).join() !== [...b].filter((s) => a.has(s)).join();
    const overruled =
        symbols.length > MAX_LIST_SYMBOLS ||
        (mine.name !== theirs.name && mine.name !== base?.name) ||
        (sortOf(mine) !== sortOf(theirs) && (!base || sortOf(mine) !== sortOf(base))) ||
        (reordered(here, merged) && (!base || reordered(here, before)));
    return { symbols, overruled };
}

/**
 * Vị trí của từng danh mục để thứ tự `lists` giữ được mà đổi ít danh mục nhất: vị trí trong `meta`
 * được giữ khi còn theo thứ tự (vị trí, id) như `composeWatchlists` xếp, chỗ hở không sao. Danh mục
 * mặc định luôn đứng đầu nên vị trí của nó không tính.
 */
export function listPositions(
    lists: readonly NamedWatchlist[],
    meta: Pick<SyncMeta, 'lists'>,
): number[] {
    const known = lists.map((l) => {
        // Vị trí nằm sẵn trong `digest` (xem `listDigest`).
        const seen = parseJson(own(meta.lists, l.id)?.digest ?? null) as [string, number] | null;
        return typeof seen?.[1] === 'number' ? seen[1] : undefined;
    });
    /** `j` đứng ngay sau `i` trong các danh mục giữ chỗ: giữa chúng có đủ chỗ cho phần phải dời. */
    const follows = (i: number, j: number) => {
        const [from, to] = [i === 0 ? 0 : known[i]!, known[j]!];
        const between = j - i - 1;
        if (between > 0) return to - from > between;
        return to > from || (to === from && (i === 0 || lists[i]!.id < lists[j]!.id));
    };
    // Dãy giữ chỗ dài nhất, neo ở danh mục mặc định.
    const best = lists.map(() => ({ length: 0, prev: 0 }));
    let last = 0;
    for (let j = 1; j < lists.length; j += 1) {
        if (known[j] === undefined) continue;
        for (let i = 0; i < j; i += 1)
            if ((i === 0 || best[i]!.length > 0) && follows(i, j)) {
                if (best[i]!.length + 1 > best[j]!.length)
                    best[j] = { length: best[i]!.length + 1, prev: i };
            }
        if (best[j]!.length > best[last]!.length) last = j;
    }
    const kept = new Set<number>();
    for (; last > 0; last = best[last]!.prev) kept.add(last);
    const out: number[] = [];
    lists.forEach((_list, i) => {
        if (i === 0) out.push(known[0] ?? 0);
        else out.push(kept.has(i) ? known[i]! : (i === 1 ? 0 : out[i - 1]!) + 1);
    });
    return out;
}

export const accountHasLists = (server: readonly ServerList[]): boolean =>
    server.some((l) => l.id !== DEFAULT_LIST_ID || l.symbols.length > 0);

export function diffLists(state: WatchlistState, meta: SyncMeta): { put: string[]; del: string[] } {
    const positions = listPositions(state.lists, meta);
    const put = state.lists
        .filter((list, i) => {
            const entry = own(meta.lists, list.id);
            return !entry || entry.deleted || entry.digest !== listDigest(list, positions[i]!);
        })
        .map((l) => l.id);
    const ids = new Set(state.lists.map((l) => l.id));
    const del = Object.entries(meta.lists)
        .filter(([id, entry]) => !entry.deleted && !ids.has(id))
        .map(([id]) => id);
    return { put, del };
}

export function composeWatchlists(
    local: WatchlistState,
    server: readonly ServerList[],
): WatchlistState {
    const rank = (l: ServerList) => (l.id === DEFAULT_LIST_ID ? 0 : 1);
    const lists = [...server]
        .sort((a, b) => rank(a) - rank(b) || a.position - b.position || (a.id < b.id ? -1 : 1))
        .map(({ id, name, symbols, sort }) => ({ id, name, symbols, sort }));
    // Qua bộ đọc chung để dữ liệu máy chủ được chuẩn hoá như dữ liệu trên máy.
    const raw = JSON.stringify({ version: 1, lists, active: 0, columns: local.columns });
    const { state } = readWatchlists(raw, null);
    const activeId = local.lists[local.active]?.id;
    return {
        ...state,
        active: Math.max(
            0,
            state.lists.findIndex((l) => l.id === activeId),
        ),
    };
}

interface DrawingsBody {
    version: 1;
    symbol: string;
    priceBasis?: string | null;
    drawings: unknown[];
}

function parseDrawings(raw: string | null): DrawingsBody | null {
    try {
        const d = JSON.parse(raw ?? 'null') as DrawingsBody | null;
        return d?.version === 1 && Array.isArray(d.drawings) ? d : null;
    } catch {
        return null;
    }
}

export const isDrawingsDoc = (raw: string | null): boolean => parseDrawings(raw) !== null;

const drawingId = (d: unknown): string | null => {
    const id = (d as { id?: unknown } | null)?.id;
    return typeof id === 'string' ? id : null;
};

/**
 * Bản máy chủ cộng các hình chỉ có trên máy. Hai bản khác `priceBasis` thì tính lại giá neo trước khi
 * gộp; không lấy được hệ số thì ném lỗi, để người gọi giữ nguyên bản trên máy và thử lại.
 *
 * Tính lại thì phần không đọc được bị bỏ: chuỗi gốc được giữ ở `storage` như `drawings/docs.ts` làm.
 */
export async function mergeDrawings(
    remoteRaw: string,
    localRaw: string | null,
    fetchAdjustments: typeof FetchAdjustments,
    storage: Pick<Storage, 'getItem' | 'setItem'>,
): Promise<string> {
    const remote = parseDrawings(remoteRaw);
    const local = parseDrawings(localRaw);
    if (!remote || !local || localRaw === null) return remoteRaw;
    const ids = new Set(remote.drawings.map(drawingId));
    const extra = local.drawings.filter((d) => {
        const id = drawingId(d);
        return id !== null && !ids.has(id);
    });
    if (!extra.length) return remoteRaw;

    let basis = remote.priceBasis ?? null;
    let base = remote.drawings;
    let mine = extra;
    if ((local.priceBasis ?? null) !== basis) {
        // API chỉ tính lại từ một mốc tới mốc hiện hành.
        const rebased = (
            drawings: unknown[],
            { items }: Awaited<ReturnType<typeof FetchAdjustments>>,
            raw: string,
        ) => {
            const read = readDrawings(drawings);
            // shortcut: mỗi mã chỉ giữ một bản sao, nên cả hai bên cùng có phần lạ thì chỉ giữ bản
            // máy chủ; cần khoá sao lưu thứ hai nếu gặp ca này thật.
            if (read.dropped > 0) keepBackup(storage, remote.symbol, raw);
            return rebaseDrawings(read.drawings, toSegments(items));
        };
        const device = await fetchAdjustments(remote.symbol, local.priceBasis ?? null);
        if (device.basis !== basis) {
            // Bản máy chủ cũng cũ hơn mốc hiện hành: đưa cả hai về đó. Làm trước bản trên máy để
            // bản sao duy nhất dành cho bản máy chủ.
            const server = await fetchAdjustments(remote.symbol, basis);
            if (server.basis !== device.basis) throw new Error('Price basis changed while merging');
            base = rebased(base, server, remoteRaw);
            basis = device.basis;
        }
        mine = rebased(extra, device, localRaw);
    }
    return JSON.stringify({ ...remote, priceBasis: basis, drawings: [...base, ...mine] });
}

/** `fresh`: khoá phải theo luật của lần đăng nhập đầu (giá trị trên máy có trước tài khoản). */
type Fresh = (key: string) => boolean;

function planDocs(local: LocalView, plan: PullPlan, snap: SyncSnapshot, fresh: Fresh) {
    const before = plan.meta.docs;
    const after: Record<string, DocEntry> = {};
    const refs = new Map<string, DocRef>();
    const server = new Map<string, number>();
    const add = (ref: DocRef) => refs.set(unitId(ref), ref);

    for (const key of local.keys()) {
        const ref = docRefOf(key);
        if (ref) add(ref);
    }
    for (const { kind, key, version } of snap.documents) {
        const ref = docRefOf(storageKeyOf({ kind, key }));
        // Tài liệu không ứng với khoá nào trên máy (kind hay key lạ) thì bỏ qua.
        if (!ref || ref.kind !== kind || ref.key !== key) continue;
        add(ref);
        server.set(unitId(ref), version);
    }
    for (const id of Object.keys(before)) {
        const slash = id.indexOf('/');
        const ref = docRefOf(
            storageKeyOf({ kind: id.slice(0, slash) as DocKind, key: id.slice(slash + 1) }),
        );
        if (ref && unitId(ref) === id) add(ref);
    }

    for (const [id, ref] of refs) {
        const storageKey = storageKeyOf(ref);
        const value = local.get(storageKey);
        let entry = own(before, id);
        // Mỗi lượt kéo xét lại từ đầu bản đang bị giữ.
        if (entry?.error === 'held') entry = { ...entry, error: undefined };
        const version = server.get(id);
        const keepsMine = isMany(ref.kind);
        // Quá cỡ thì giữ cờ và không đẩy, tới khi giá trị trên máy đổi (bộ điều phối xoá cờ).
        const pushNew = () => {
            const error = entry?.error;
            after[id] = { v: 0, dirty: true, ...(error && { error }) };
            if (!error) plan.pushDocs.push(ref);
        };

        if (version === undefined) {
            if (entry && entry.v > 0) {
                if (entry.dirty && keepsMine) {
                    if (value !== null) pushNew();
                    continue;
                }
                if (entry.dirty) plan.conflictDocs.push(ref);
                plan.removeKeys.push(storageKey);
            } else if (value !== null) pushNew();
        } else if (fresh(storageKey)) {
            if (value !== null) (plan.backup ??= {})[storageKey] = value;
            // `refetch`: nếu lần tải này hỏng, lượt kéo sau vẫn lấy bản máy chủ.
            after[id] = { v: 0, refetch: true };
            plan.fetchDocs.push(ref);
        } else if (!entry) {
            // Hình hay nháp có trên máy mà `meta` chưa biết thì gộp hay tách, không ghi đè.
            if (keepsMine && value !== null) {
                after[id] = { v: 0, dirty: true };
                plan.conflictDocs.push(ref);
            } else plan.fetchDocs.push(ref);
        } else {
            after[id] = { ...entry };
            if (entry.v === version && !entry.refetch) {
                if (entry.dirty && !entry.error) plan.pushDocs.push(ref);
            } else (entry.dirty ? plan.conflictDocs : plan.fetchDocs).push(ref);
        }
    }
    plan.meta.docs = after;
}

function planLists(local: LocalView, plan: PullPlan, snap: SyncSnapshot, fresh: Fresh) {
    const first = fresh(WATCHLISTS_STORAGE_KEY) || fresh(LEGACY_WATCHLIST_KEY);
    const raw = local.get(WATCHLISTS_STORAGE_KEY);
    const legacy = local.get(LEGACY_WATCHLIST_KEY);
    const { state, source } = readWatchlists(raw, legacy);
    const before = plan.meta.lists;
    const at = listPositions(state.lists, plan.meta);
    // Chưa lưu gì (hay hỏng) thì máy không có danh mục nào, không phải có một danh mục rỗng.
    const mine = new Map(
        source === 'default' ? [] : state.lists.map((l, i) => [l.id, { ...l, position: at[i]! }]),
    );
    const theirs = new Map(snap.watchlists.map((l) => [l.id, l]));
    const takeAll = first && accountHasLists(snap.watchlists);
    const backUp = (key: string, value: string | null) => {
        if (value !== null) (plan.backup ??= {})[key] = value;
    };
    if (takeAll) {
        backUp(WATCHLISTS_STORAGE_KEY, raw);
        backUp(LEGACY_WATCHLIST_KEY, legacy);
    }

    const kept: ServerList[] = [];
    const push = new Set<string>();
    const taken = new Set<string>();
    const keep = (l: NamedWatchlist & { position: number }) =>
        kept.push({ ...l, symbols: [...l.symbols], version: 0, updatedAt: '' });
    const take = (s: ServerList) => {
        kept.push(s);
        taken.add(s.id);
    };
    const after: SyncMeta['lists'] = {};

    for (const id of new Set([...theirs.keys(), ...mine.keys(), ...Object.keys(before)])) {
        const s = theirs.get(id);
        const l = mine.get(id);
        const entry = own(before, id);
        if (takeAll) {
            if (s) take(s);
        } else if (first) {
            // Tài khoản trống: đẩy mọi danh mục của máy, đè lên `default` rỗng nếu đã có.
            if (l) {
                keep(l);
                push.add(id);
                after[id] = { v: s?.version ?? 0, digest: '', dirty: true };
            } else if (s) take(s);
        } else if (s) {
            if (entry && entry.v === s.version) {
                after[id] = { ...entry };
                if (entry.dirty && entry.deleted && !l) plan.deleteLists.push(id);
                else if (!l) take(s);
                else {
                    keep(entry.dirty ? l : { ...l, position: s.position });
                    if (entry.dirty) push.add(id);
                }
            } else if (!entry?.dirty) take(s);
            else {
                plan.conflictLists.push(id);
                const merged = l && !entry.deleted && mergeList(l, s, contentOf(baseOf(entry)));
                if (!merged || merged.overruled) plan.overruledLists.push(id);
                if (l) backUp(WATCHLISTS_STORAGE_KEY, raw);
                if (!merged || merged.symbols.join() === s.symbols.join()) take(s);
                else {
                    keep({ ...s, symbols: merged.symbols });
                    push.add(id);
                    const base = listDigest(s, s.position);
                    after[id] = { v: s.version, digest: '', dirty: true, base } as EditedList;
                }
            }
        } else if (entry && entry.v > 0) {
            if (entry.dirty && !entry.deleted) {
                plan.conflictLists.push(id);
                plan.overruledLists.push(id);
                if (l) backUp(WATCHLISTS_STORAGE_KEY, raw);
            }
        } else if (l && !entry?.deleted) {
            keep(l);
            push.add(id);
            after[id] = { v: 0, digest: '', dirty: true };
        }
    }

    // Quá trần thì chỉ cắt danh mục chỉ có trên máy chủ (chúng vẫn nằm ở đó): máy không bao giờ có
    // quá MAX_LISTS danh mục của chính nó.
    const rank = (l: ServerList) => (l.id === DEFAULT_LIST_ID ? 0 : mine.has(l.id) ? 1 : 2);
    const fits = [...kept]
        .sort((a, b) => rank(a) - rank(b) || a.position - b.position)
        .slice(0, MAX_LISTS);
    const next = composeWatchlists(state, fits);
    // Danh mục bị cắt không được có mục trong `meta`, kẻo `diffLists` coi là đã xoá.
    const shown = new Set(next.lists.map((l) => l.id));
    for (const l of kept) if (!shown.has(l.id)) delete after[l.id];
    const placed = new Map(kept.map((l) => [l.id, l.position]));
    next.lists.forEach((list, i) => {
        const digest = listDigest(list, placed.get(list.id) ?? i);
        if (push.has(list.id)) {
            after[list.id] = { ...after[list.id]!, digest };
            delete after[list.id]!.deleted;
            plan.pushLists.push(list.id);
        } else if (taken.has(list.id)) {
            after[list.id] = { v: theirs.get(list.id)!.version, digest };
        }
    });
    plan.meta.lists = after;
    // Khoá cũ thì luôn ghi sang khoá mới, để lượt đẩy đọc được.
    if (source === 'legacy' || JSON.stringify(next) !== JSON.stringify(state))
        plan.watchlists = next;
    // Khoá mới hỏng sắp bị ghi đè: giữ lại chuỗi gốc.
    if (plan.watchlists && source !== 'stored') backUp(WATCHLISTS_STORAGE_KEY, raw);
}

export function planPull(
    local: LocalView,
    meta: SyncMeta | null,
    snap: SyncSnapshot,
    userId: number,
): PullPlan {
    const wipeFirst = meta !== null && meta.userId !== userId;
    const first = meta === null || wipeFirst;
    const plan: PullPlan = {
        wipeFirst,
        fetchDocs: [],
        conflictDocs: [],
        removeKeys: [],
        pushDocs: [],
        watchlists: null,
        pushLists: [],
        deleteLists: [],
        conflictLists: [],
        overruledLists: [],
        backup: null,
        meta: first ? emptyMeta(userId) : { ...meta },
    };
    // Dữ liệu của tài khoản khác sẽ bị xoá: coi như máy chỉ còn phần của trình duyệt.
    const left = new Set(wipeFirst ? browserKeys(local.get, meta) : []);
    const view: LocalView = wipeFirst
        ? { get: (key) => (left.has(key) ? local.get(key) : null), keys: () => [...left] }
        : local;
    const fresh = (key: string) => first || own(meta.unsaved, key) !== undefined;
    delete plan.meta.unsaved;
    planDocs(view, plan, snap, fresh);
    planLists(view, plan, snap, fresh);
    return plan;
}
