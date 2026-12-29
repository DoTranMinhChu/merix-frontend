/**
 * Bộ điều phối đồng bộ giữa `localStorage` và tài khoản: kéo về, đẩy lên, xung đột, đăng nhập lần
 * đầu và đăng xuất. Luật nằm ở `plan.ts`; file này gọi mạng, giữ khoá và ghi kho.
 *
 * Luôn nạp bằng `import()`: nó kéo theo engine biểu đồ.
 *
 * Ba điều giữ dữ liệu không mất và không lẫn tài khoản:
 * - Mỗi lần đọc `merix.sync` rồi ghi lại đều chạy liền một mạch, không có `await` ở giữa. Sau mỗi
 *   lần chờ mạng thì đọc lại, và dừng khi nó không còn là của người này.
 * - Giá trị đổi mà không ai báo (chunk chưa nạp, phiên đã hết) vẫn được nhận ra nhờ `digest`.
 * - Giá trị biến mất mà không ai báo thì tải lại, không coi là lệnh xoá.
 */
import { fetchAdjustments } from '../terminal/data/merixBars';
import {
    browserStorage,
    LEGACY_WATCHLIST_KEY,
    readWatchlists,
} from '../terminal/workspace/watchlists';
import {
    LOCAL_BACKUP_KEY,
    LOCAL_WRITE_EVENT,
    quietly,
    SYNC_EVENT,
    SYNC_META_KEY,
} from './announce';
import * as client from './client';
import type { Result } from './client';
import { dirtyCount, hasDirty, readMeta, type SyncMeta } from './meta';
import {
    diffLists,
    listDigest,
    mergeDrawings,
    planPull,
    type PullPlan,
    type SyncSnapshot,
} from './plan';
import {
    docRefOf,
    isLiveKey,
    storageKeyOf,
    syncedKeys,
    unitId,
    WATCHLISTS_STORAGE_KEY,
    type DocKind,
    type DocRef,
} from './units';

export const PUSH_QUIET_MS = 1500;
export const PUSH_MAX_WAIT_MS = 10_000;
export const PULL_AFTER_HIDDEN_MS = 60_000;
export const RETRY_MS = [5000, 15_000, 60_000] as const;
/** Trình duyệt chặn tổng thân của mọi request `keepalive` đang bay ở khoảng 64 KB. */
export const KEEPALIVE_MAX_BYTES = 60_000;
export const SIGN_OUT_FLUSH_MS = 3000;
const AUTH_RETRY_MS = 500;
const PARALLEL_FETCHES = 4;
const LOCK_NAME = 'merix-sync';
/** Số bản đã gửi mà chưa rõ kết quả được nhớ cho mỗi đơn vị. */
const MAX_SENT = 5;

export interface SyncDeps {
    storage: Storage;
    api: typeof client;
    locks: LockManager | null;
    target: EventTarget;
    setTimer: typeof setTimeout;
    clearTimer: typeof clearTimeout;
    now: () => number;
    /** Trang đã đọc kho rồi: bản mới của khoá không nghe `storage` chỉ áp được khi tải lại. */
    pageConsumed: () => boolean;
}

export type SyncEvent =
    | { type: 'synced' }
    | { type: 'late'; keys: string[] }
    | { type: 'conflict'; keys: string[] }
    | { type: 'tooLarge'; key: string }
    | { type: 'rejected'; key: string; code: string }
    /** Phiên đã hết; đồng bộ chạy lại khi người dùng đăng nhập lại rồi quay về trang này. */
    | { type: 'signedOut' }
    /** Người khác đã đăng nhập trên trình duyệt này: trang phải được tải lại. */
    | { type: 'accountChanged' }
    | { type: 'offline' }
    | { type: 'backupFailed' };

export interface SyncStatus {
    state: 'idle' | 'pending' | 'offline' | 'signedOut';
    dirty: number;
    lastSyncAt: string | null;
}

type Failure = Extract<Result<never>, { ok: false }> & { retryAfter?: number };
type Outcome = 'done' | 'stale' | 'stop';

/** Một request ghi đã chuẩn bị xong. */
interface Job {
    id: string;
    list: boolean;
    remove: boolean;
    /** Khoá để báo cho người dùng. */
    key: string;
    digest: string;
    bytes: number;
    send(keepalive?: boolean): Promise<Result<{ version: number } | null>>;
}

interface Body {
    raw: string;
    version: number;
}

const own = <T>(map: Record<string, T> | undefined, key: string): T | undefined =>
    map && Object.hasOwn(map, key) ? map[key] : undefined;

const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);

function parseJson(raw: string | null): unknown {
    try {
        return JSON.parse(raw ?? 'null');
    } catch {
        return undefined;
    }
}

/**
 * Dấu của nội dung, không phụ thuộc thứ tự khoá: `jsonb` của máy chủ không giữ thứ tự. Khoá không
 * có thì là chuỗi rỗng.
 */
function digest(value: string | null): string {
    if (value === null) return '';
    const parsed = parseJson(value);
    const text =
        parsed === undefined
            ? value
            : JSON.stringify(parsed, (_key, v: unknown) =>
                  isRecord(v)
                      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
                      : v,
              );
    // FNV-1a 32 bit.
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1)
        hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    return `${text.length}-${(hash >>> 0).toString(36)}`;
}

/**
 * Có hình cùng id mà hai bản khác nhau: bản máy chủ sẽ thay bản trên máy.
 *
 * shortcut: không giữ bản gốc của từng hình nên không biết bên nào đã sửa, và hình chỉ sửa ở máy kia
 * (hay chỉ khác mốc giá) cũng tính; cần dấu riêng từng hình trong `merix.sync` nếu báo thừa gây phiền.
 */
function replacesDrawing(serverRaw: string, deviceRaw: string | null): boolean {
    const byId = (raw: string | null) => {
        const doc = parseJson(raw);
        const items = isRecord(doc) && Array.isArray(doc.drawings) ? doc.drawings : [];
        return new Map(items.filter(isRecord).map((d) => [d.id, digest(JSON.stringify(d))]));
    };
    const theirs = byId(serverRaw);
    return [...byId(deviceRaw)].some(([id, seen]) => theirs.has(id) && theirs.get(id) !== seen);
}

function refOf(id: string): DocRef | null {
    const slash = id.indexOf('/');
    const ref = { kind: id.slice(0, slash) as DocKind, key: id.slice(slash + 1) };
    return docRefOf(storageKeyOf(ref)) && ref;
}

const loadMeta = (storage: Storage) => readMeta(storage.getItem(SYNC_META_KEY));

function saveMeta(storage: Storage, meta: SyncMeta): void {
    try {
        storage.setItem(SYNC_META_KEY, JSON.stringify(meta));
    } catch {
        // Kho đầy: thay đổi chưa đánh dấu được sẽ được `digest` nhận ra ở lượt sau.
    }
}

/** Danh mục đang lưu, hay null khi khoá vắng hoặc hỏng: không được hiểu là người dùng đã xoá hết. */
function storedLists(storage: Storage) {
    const { state, source } = readWatchlists(storage.getItem(WATCHLISTS_STORAGE_KEY), null);
    return source === 'stored' ? state : null;
}

/** Đánh dấu `dirty` nếu giá trị của khoá khác lần thấy trước. `announced`: chính ứng dụng báo ghi. */
function note(
    storage: Storage,
    meta: SyncMeta,
    key: string,
    late: ReadonlySet<string>,
    announced = false,
): void {
    if (key === WATCHLISTS_STORAGE_KEY) {
        const state = storedLists(storage);
        if (!state) return;
        const { put, del } = diffLists(state, meta);
        for (const id of put) {
            const at = state.lists.findIndex((l) => l.id === id);
            const { v = 0, sent } = own(meta.lists, id) ?? {};
            meta.lists[id] = { v, digest: listDigest(state.lists[at]!, at), dirty: true, sent };
        }
        for (const id of del) {
            const { v, digest: last, sent } = meta.lists[id]!;
            meta.lists[id] = { v, digest: last, dirty: true, deleted: true, sent };
        }
        return;
    }
    const ref = docRefOf(key);
    if (!ref) return;
    const id = unitId(ref);
    const entry = own(meta.docs, id);
    const value = storage.getItem(key);
    if (value === null && !(announced && entry)) return;
    // Bản trên máy đang chờ thay bằng bản máy chủ: khác nhau là đương nhiên.
    if (!announced && entry?.refetch) return;
    const seen = digest(value);
    if (entry?.digest === seen) return;
    if (late.has(key)) {
        // Trang còn dùng bản cũ và vừa ghi đè bản máy chủ.
        if (entry) entry.refetch = true;
        return;
    }
    const { v = 0, refetch, sent } = entry ?? {};
    meta.docs[id] = { v, digest: seen, dirty: true, refetch, sent };
}

const NOT_LATE: ReadonlySet<string> = new Set();

/** Tìm mọi thay đổi chưa được đánh dấu. */
function scan(storage: Storage, meta: SyncMeta, late: ReadonlySet<string>): void {
    for (const key of syncedKeys(storage)) note(storage, meta, key, late);
    for (const [id, entry] of Object.entries(meta.docs)) {
        const ref = refOf(id);
        // Lệnh xoá thật có `digest` rỗng. Biến mất kiểu khác thì tải lại.
        if (!ref || !entry.digest || storage.getItem(storageKeyOf(ref)) !== null) continue;
        if (entry.v > 0) meta.docs[id] = { v: entry.v, refetch: true };
        else delete meta.docs[id];
    }
}

/** Xoá dữ liệu của tài khoản khỏi máy. `merix.localBackup` là của trình duyệt nên ở lại. */
function wipe(storage: Storage): void {
    // `merix.sync` sau cùng: dừng giữa chừng thì phần còn lại vẫn được biết là của tài khoản nào.
    for (const key of [...syncedKeys(storage), SYNC_META_KEY]) storage.removeItem(key);
}

/** Thêm khoá còn thiếu vào `merix.localBackup`; `false` khi có thứ không giữ được. */
function keepLocal(storage: Storage, values: Record<string, string>, now: number): boolean {
    const raw = storage.getItem(LOCAL_BACKUP_KEY);
    const old = parseJson(raw);
    if (raw !== null && !(isRecord(old) && isRecord(old.keys))) return false;
    const kept = isRecord(old) ? (old.keys as Record<string, string>) : {};
    const missing = Object.entries(values).filter(([key]) => !Object.hasOwn(kept, key));
    const write = (items: [string, string][]) => {
        const backup = {
            version: 1,
            createdAt: new Date(now).toISOString(),
            ...(isRecord(old) && old),
            keys: { ...kept, ...Object.fromEntries(items) },
        };
        try {
            storage.setItem(LOCAL_BACKUP_KEY, JSON.stringify(backup));
            return true;
        } catch {
            return false;
        }
    };
    if (!missing.length || write(missing)) return true;
    const small = missing.filter(([key]) => docRefOf(key)?.kind !== 'drawings');
    if (small.length && small.length < missing.length) write(small);
    return false;
}

function createEngine(userId: number, deps: SyncDeps) {
    // Tách khỏi `deps`: gọi `setTimeout` như phương thức của một đối tượng khác thì trình duyệt ném.
    const { storage, api, locks, target, setTimer, clearTimer, now } = deps;
    /** Ngừng hẳn tới khi tải lại trang. */
    let halted = false;
    /** Phiên đã hết: không gọi mạng cho tới lượt kéo khi trang hiện lại. */
    let expired = false;
    /** Máy chủ nói phiên là của tài khoản khác với trang này. */
    let mismatched = false;
    /** Lượt kéo đầu đã áp xong: từ đây `merix.sync` phải là của người này. */
    let joined = false;
    /** Chủ của `merix.sync` lúc lượt kéo đầu bắt đầu. */
    let owner: number | undefined;
    let needPull = false;
    /** `Retry-After` (giây) của lượt tải dở, nếu máy chủ có nói. */
    let pullAfter: number | undefined;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let burstAt: number | null = null;
    let hiddenAt: number | null = null;
    let tail: Promise<void> = Promise.resolve();
    const late = new Set<string>();

    const emit = (detail: SyncEvent) =>
        target.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail }));
    const sleep = (ms: number) => new Promise<void>((resolve) => setTimer(resolve, ms));
    /** Máy vẫn thuộc người này (hay chưa đổi chủ, khi lượt kéo đầu chưa xong). */
    const ours = () => {
        const id = loadMeta(storage)?.userId;
        return !halted && (id === userId || (!joined && id === owner));
    };
    const mine = () => {
        const meta = loadMeta(storage);
        return meta?.userId === userId ? meta : null;
    };

    function halt(): void {
        halted = true;
        clearTimer(timer);
    }

    function arm(ms: number): void {
        clearTimer(timer);
        if (!halted) timer = setTimer(() => void flush(), ms);
    }

    /** Hẹn đẩy: chờ yên, nhưng không quá mức trần. Đang chờ thử lại thì giữ hẹn đó. */
    function schedule(): void {
        if (failures > 0) return;
        burstAt ??= now();
        arm(Math.min(PUSH_QUIET_MS, Math.max(0, burstAt + PUSH_MAX_WAIT_MS - now())));
    }

    function retryLater(after?: number): void {
        if (halted || expired) return;
        const wait = RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]!;
        failures += 1;
        arm(after ? after * 1000 : wait);
        if (failures === 1) emit({ type: 'offline' });
    }

    /** Sau một 401 không cứu được. Dữ liệu và dấu trong kho giữ nguyên. */
    function refused(r: Failure): void {
        if (halted) return;
        if (r.code === client.ACCOUNT_MISMATCH) {
            mismatched = true;
            halt();
            emit({ type: 'accountChanged' });
        } else if (!expired) {
            expired = true;
            clearTimer(timer);
            emit({ type: 'signedOut' });
        }
    }

    const isTransient = (r: Failure) => r.status === 0 || r.status === 429 || r.status >= 500;

    /** Gọi API; 401 thì thử lại một lần, trừ khi trình duyệt đã sang tài khoản khác. */
    async function call<T>(send: () => Promise<Result<T>>): Promise<Result<T>> {
        const first = await send();
        if (first.ok || first.status !== 401 || first.code === client.ACCOUNT_MISMATCH || !ours())
            return first;
        await sleep(AUTH_RETRY_MS);
        return ours() ? send() : first;
    }

    /** Như `call`, cho câu trả lời phải có thân: 2xx rỗng là lỗi máy chủ. */
    async function fetchData<T>(send: () => Promise<Result<T>>): Promise<Result<T>> {
        const r = await call(send);
        return r.ok && !r.data ? { ok: false, status: 502, code: 'EMPTY' } : r;
    }

    /** Một lượt một lúc giữa các tab; không có Web Locks thì ít nhất trong tab này. */
    async function locked(fn: () => Promise<void>): Promise<void> {
        const safe = async () => {
            try {
                await fn();
            } catch (error) {
                console.warn('account sync failed', error);
                retryLater();
            }
        };
        if (!locks) return (tail = tail.then(safe));
        await locks.request(LOCK_NAME, safe).catch(() => retryLater());
    }

    async function loadBodies(
        refs: DocRef[],
        snap: SyncSnapshot,
        bodies: Map<string, Body | null>,
    ): Promise<void> {
        const queue = [...refs];
        for (const ref of refs) bodies.set(unitId(ref), null);
        const worker = async () => {
            for (let ref = queue.shift(); ref && ours(); ref = queue.shift()) {
                const { kind, key } = ref;
                const r = await fetchData(() => api.getDoc(ref!));
                if (r.ok) {
                    const { body, version } = r.data;
                    bodies.set(unitId(ref), { raw: JSON.stringify(body), version });
                    // Máy chủ có thể đã đổi thêm từ lúc chụp: kế hoạch phải theo bản vừa tải.
                    for (const d of snap.documents)
                        if (d.kind === kind && d.key === key) d.version = version;
                } else if (r.status === 401) {
                    refused(r);
                    queue.length = 0;
                } else if (isTransient(r)) {
                    // Áp phần đã tải được, phần còn lại để lượt sau: gọi tiếp chỉ thêm lỗi.
                    needPull = true;
                    pullAfter = (r as Failure).retryAfter;
                    queue.length = 0;
                }
            }
        };
        await Promise.all(Array.from({ length: PARALLEL_FETCHES }, worker));
    }

    /**
     * Nhận ra trên máy chủ bản của chính máy này: giống bản đang có, hay là bản đã gửi mà không nhận
     * được câu trả lời (trang đóng giữa chừng). Đó không phải xung đột.
     */
    function adopt(meta: SyncMeta, snap: SyncSnapshot, bodies: Map<string, Body | null>): void {
        for (const [id, body] of bodies) {
            const entry = own(meta.docs, id);
            if (!body || !entry?.dirty) continue;
            const theirs = digest(body.raw);
            if (theirs === entry.digest) meta.docs[id] = { v: body.version, digest: theirs };
            else if (entry.sent?.includes(theirs))
                meta.docs[id] = { v: body.version, digest: entry.digest, dirty: true };
        }
        for (const s of snap.watchlists) {
            const entry = own(meta.lists, s.id);
            if (!entry?.dirty || entry.v === s.version) continue;
            const sort = s.sort && { column: s.sort.column, dir: s.sort.dir };
            const theirs = listDigest({ ...s, sort }, s.position);
            if (theirs === entry.digest && !entry.deleted)
                meta.lists[s.id] = { v: s.version, digest: theirs };
            else if (entry.sent?.includes(theirs)) {
                entry.v = s.version;
                delete entry.sent;
            }
        }
    }

    /** Kéo về và áp. `false` khi phải dừng ở đây (đã hẹn thử lại, hay đã ngừng hẳn). */
    async function doPull(): Promise<boolean> {
        if (!joined) owner = loadMeta(storage)?.userId;
        if (!ours()) return (halt(), false);
        needPull = false;
        pullAfter = undefined;
        const r = await fetchData(() => api.fetchSnapshot());
        if (!ours()) return (halt(), false);
        if (!r.ok) {
            needPull = true;
            if (r.status === 401) refused(r);
            else retryLater((r as Failure).retryAfter);
            return false;
        }
        expired = false;
        const snap = r.data;
        const bodies = new Map<string, Body | null>();
        const merges = new Map<string, { local: string | null; value: string | null }>();
        for (;;) {
            // Người dùng có thể đã sửa trong lúc tải: mỗi vòng lập lại kế hoạch từ dữ liệu lúc này,
            // và chỉ áp khi không còn gì phải chờ.
            const before = loadMeta(storage);
            if (before?.userId === userId) {
                scan(storage, before, late);
                adopt(before, snap, bodies);
            }
            const view = {
                get: (k: string) => storage.getItem(k),
                keys: () => syncedKeys(storage),
            };
            const plan = planPull(view, before, snap, userId);
            const removed = new Set(plan.removeKeys);
            const missing = [...plan.fetchDocs, ...plan.conflictDocs].filter(
                (ref) => !bodies.has(unitId(ref)) && !removed.has(storageKeyOf(ref)),
            );
            if (missing.length) {
                await loadBodies(missing, snap, bodies);
                if (!ours()) return (halt(), false);
                if (expired) return false;
                continue;
            }
            let waited = false;
            for (const ref of plan.conflictDocs) {
                const id = unitId(ref);
                const body = bodies.get(id);
                const local = storage.getItem(storageKeyOf(ref));
                const done = merges.get(id);
                if (ref.kind !== 'drawings' || !body || (done && done.local === local)) continue;
                waited = true;
                const value = await mergeDrawings(body.raw, local, fetchAdjustments, storage).catch(
                    () => null,
                );
                merges.set(id, { local, value });
            }
            if (!ours()) return (halt(), false);
            if (waited) continue;
            apply(plan, plan.wipeFirst ? null : before, bodies, merges);
            return true;
        }
    }

    /** Áp kế hoạch, liền một mạch. `before` là `meta` cũ của chính người này, nếu có. */
    function apply(
        plan: PullPlan,
        before: SyncMeta | null,
        bodies: Map<string, Body | null>,
        merges: Map<string, { value: string | null }>,
    ): void {
        const { meta } = plan;
        const conflicts: string[] = [];
        const changed = new Map<string, string | null>();
        const put = (key: string, value: string | null): boolean => {
            const old = storage.getItem(key);
            if (old === value) return true;
            try {
                quietly(() =>
                    value === null ? storage.removeItem(key) : storage.setItem(key, value),
                );
            } catch {
                return false;
            }
            if (!changed.has(key)) changed.set(key, old);
            return true;
        };
        const oldLists = storedLists(storage);

        if (plan.wipeFirst) {
            for (const key of syncedKeys(storage)) put(key, null);
            // Trang đang mở còn danh mục của người trước trong bộ nhớ và bỏ qua khoá bị xoá: phải
            // đưa cho nó một bản rỗng.
            plan.watchlists ??= changed.size ? readWatchlists(null, null).state : null;
        }
        if (plan.backup && !keepLocal(storage, plan.backup, now())) emit({ type: 'backupFailed' });

        const conflicted = new Set(plan.conflictDocs);
        for (const ref of [...plan.fetchDocs, ...plan.conflictDocs]) {
            const id = unitId(ref);
            const key = storageKeyOf(ref);
            const body = bodies.get(id);
            if (plan.removeKeys.includes(key)) continue;
            const conflict = conflicted.has(ref);
            const merging = conflict && ref.kind === 'drawings';
            const value = body && (merging ? merges.get(id)!.value : body.raw);
            const old = storage.getItem(key);
            const same = !!value && digest(old) === digest(value);
            if (!body || !value || !(same || put(key, value))) {
                // Chưa tải được, chưa gộp được hay kho đầy: giữ bản trên máy, lượt kéo sau làm lại.
                if (conflict) meta.docs[id]!.refetch = true;
                continue;
            }
            const last = own(before?.docs, id);
            const overwritten =
                last?.refetch && last.digest && old !== null && digest(old) !== last.digest;
            const lost = merging ? replacesDrawing(body.raw, old) : conflict || overwritten;
            if (!same && lost) conflicts.push(key);
            const seen = digest(value);
            meta.docs[id] = { v: body.version, digest: seen };
            if (seen !== digest(body.raw)) meta.docs[id].dirty = true;
            else if (!same) meta.docs[id].pulled = true;
        }
        for (const key of plan.removeKeys) {
            const lost = plan.conflictDocs.some((ref) => storageKeyOf(ref) === key);
            if (lost && storage.getItem(key) !== null) conflicts.push(key);
            put(key, null);
        }

        if (plan.watchlists && !put(WATCHLISTS_STORAGE_KEY, JSON.stringify(plan.watchlists)))
            meta.lists = before?.lists ?? {};
        else if (plan.watchlists) {
            const next = plan.watchlists;
            const digestIn = (state: typeof oldLists, id: string) => {
                const at = state?.lists.findIndex((l) => l.id === id) ?? -1;
                return at < 0 ? null : listDigest(state!.lists[at]!, at);
            };
            if (plan.conflictLists.some((id) => digestIn(oldLists, id) !== digestIn(next, id)))
                conflicts.push(WATCHLISTS_STORAGE_KEY);
        }

        // Kế hoạch dựng lại mục của đơn vị chưa có trên máy chủ: chuyển sang những gì nó không biết.
        for (const [id, entry] of Object.entries(meta.docs)) {
            if (!entry.dirty) continue;
            const ref = refOf(id);
            entry.digest ??= digest(ref && storage.getItem(storageKeyOf(ref)));
            entry.sent ??= own(before?.docs, id)?.sent;
        }
        for (const [id, entry] of Object.entries(meta.lists)) {
            const last = own(before?.lists, id);
            if (!entry.dirty || !last) continue;
            entry.sent ??= last.sent;
            if (last.error && last.digest === entry.digest) entry.error = last.error;
        }
        saveMeta(storage, meta);
        joined = true;

        if (deps.pageConsumed()) markLate([...changed.keys()]);
        // Ngoài `quietly`: bộ nghe có thể gộp rồi ghi lại, và lần ghi đó phải được đẩy.
        for (const [key, oldValue] of changed) {
            const newValue = storage.getItem(key);
            const init = { key, oldValue, newValue, storageArea: storage };
            target.dispatchEvent(new StorageEvent('storage', init));
        }
        if (conflicts.length) emit({ type: 'conflict', keys: conflicts });
    }

    function markLate(changed: string[]): void {
        const keys = changed.filter(
            (key) => !isLiveKey(key) && key !== LEGACY_WATCHLIST_KEY && !late.has(key),
        );
        for (const key of keys) late.add(key);
        if (keys.length) emit({ type: 'late', keys });
    }

    /** Các đơn vị đang chờ gửi. Đơn vị `refetch` phải kéo về trước. */
    function pending(meta: SyncMeta): { id: string; list: boolean }[] {
        const ids = (map: Record<string, { dirty?: true; refetch?: true; error?: string }>) =>
            Object.keys(map).filter((id) => {
                const { dirty, refetch, error } = map[id]!;
                return dirty && !refetch && !error;
            });
        return [
            ...ids(meta.docs).map((id) => ({ id, list: false })),
            ...ids(meta.lists).map((id) => ({ id, list: true })),
        ];
    }
    const isStuck = (meta: SyncMeta | null) =>
        Object.values(meta?.docs ?? {}).some((e) => e.dirty && e.refetch);

    /** Dựng request từ giá trị lúc này; null khi giá trị đã biến mất: phải kéo về để lấy lại. */
    function prepare(meta: SyncMeta, id: string, list: boolean): Job | null {
        const entry = own<{ v: number; digest?: string }>(list ? meta.lists : meta.docs, id);
        if (!entry) return null;
        const { v } = entry;
        const base = { id, list, remove: false, bytes: 0 };
        const last = entry.digest ?? '';
        if (list) {
            const key = WATCHLISTS_STORAGE_KEY;
            const send = () => api.deleteList(id, v);
            if (meta.lists[id]!.deleted) return { ...base, remove: true, key, digest: last, send };
            const lists = storedLists(storage)?.lists ?? [];
            const position = lists.findIndex((l) => l.id === id);
            if (position < 0) return null;
            const { name, sort, symbols } = lists[position]!;
            const input = { name, position, sort, symbols: [...symbols] };
            return {
                ...base,
                key,
                digest: listDigest(lists[position]!, position),
                bytes: byteLength(JSON.stringify(input)),
                send: (keepalive) => api.putList(id, input, v, keepalive),
            };
        }
        const ref = refOf(id);
        if (!ref) return null;
        const key = storageKeyOf(ref);
        const value = storage.getItem(key);
        if (value === null) {
            // Có `digest` thì không phải lệnh xoá (xem `scan`).
            const send = () => api.deleteDoc(ref, v);
            return last ? null : { ...base, remove: true, key, digest: last, send };
        }
        const invalid: Failure = { ok: false, status: 400, code: 'DOCUMENT_INVALID' };
        return {
            ...base,
            key,
            digest: digest(value),
            bytes: byteLength(value),
            // Thân được ghép thẳng vào JSON của request, nên phải chắc nó là một đối tượng.
            send: (keepalive) =>
                isRecord(parseJson(value))
                    ? api.putDoc(ref, value, v, keepalive)
                    : Promise.resolve(invalid),
        };
    }

    const byteLength = (text: string) => new TextEncoder().encode(text).length;

    /** Ghi lại bản sắp gửi, để nhận ra nó nếu câu trả lời không về. */
    function remember(meta: SyncMeta, job: Job): void {
        if (job.remove) return;
        const entry = (job.list ? meta.lists : meta.docs)[job.id]!;
        entry.sent = [...new Set([...(entry.sent ?? []), job.digest])].slice(-MAX_SENT);
        saveMeta(storage, meta);
    }

    function settle(job: Job, r: Result<{ version: number } | null>): Outcome {
        const meta = mine();
        if (!meta) return (halt(), 'stop');
        // Giá trị có thể đã đổi trong lúc gửi.
        note(storage, meta, job.key, late);
        const map: Record<string, { v: number; digest?: string; dirty?: true; error?: string }> =
            job.list ? meta.lists : meta.docs;
        const entry = own(map, job.id);
        const gone = job.remove && !r.ok && r.status === 404;
        if (!entry) return 'done';
        const unchanged = entry.digest === job.digest;

        if (r.ok || gone) {
            const deleted = job.list && meta.lists[job.id]!.deleted;
            if (job.remove) {
                // Tạo lại trong lúc xoá thì đẩy như mới.
                if (job.list ? deleted : unchanged) delete map[job.id];
                else entry.v = 0;
            } else {
                entry.v = (r as { data: { version: number } }).data.version;
                if (unchanged && !deleted) delete entry.dirty;
                delete entry.error;
                if (!job.list) delete meta.docs[job.id]!.pulled;
            }
            delete (entry as { sent?: string[] }).sent;
            saveMeta(storage, meta);
            return 'done';
        }
        if (r.status === 409) return 'stale';
        if (r.status === 401) return (refused(r), 'stop');
        if (isTransient(r)) return (retryLater((r as Failure).retryAfter), 'stop');

        const tooLarge = !job.list && (r.status === 413 || r.code === 'DOCUMENT_TOO_LARGE');
        if (!unchanged) return 'done';
        entry.error = tooLarge ? 'tooLarge' : 'rejected';
        saveMeta(storage, meta);
        emit(
            tooLarge
                ? { type: 'tooLarge', key: job.key }
                : { type: 'rejected', key: job.key, code: r.code },
        );
        return 'done';
    }

    async function pushAll(): Promise<Outcome> {
        let outcome: Outcome = 'done';
        const start = mine();
        for (const { id, list } of start ? pending(start) : []) {
            const meta = halted ? null : mine();
            if (!meta) return (halt(), 'stop');
            const job = prepare(meta, id, list);
            if (!job) {
                outcome = 'stale';
                continue;
            }
            remember(meta, job);
            const result = settle(
                job,
                job.remove ? await call(job.send) : await fetchData(job.send),
            );
            if (result === 'stop') return 'stop';
            if (result === 'stale') outcome = 'stale';
        }
        return outcome;
    }

    /** Một lượt trong khoá: kéo nếu cần, đẩy, và khi gặp 409 thì kéo rồi đẩy lại đúng một lần. */
    async function round(wantPull: boolean): Promise<void> {
        if (halted || (expired && !wantPull)) return;
        if (joined && !ours()) return halt();
        needPull ||= wantPull || !joined || isStuck(mine());
        for (let attempt = 0; attempt < 2; attempt += 1) {
            if (needPull && !(await doPull())) return;
            const outcome = await pushAll();
            if (outcome === 'stop') return;
            if (outcome === 'done')
                return needPull || isStuck(mine()) ? retryLater(pullAfter) : finish();
            needPull = true;
        }
        retryLater();
    }

    function finish(): void {
        failures = 0;
        const meta = mine();
        if (!meta) return halt();
        if (pending(meta).length) return schedule();
        if (hasDirty(meta)) return;
        meta.lastSyncAt = new Date(now()).toISOString();
        saveMeta(storage, meta);
        emit({ type: 'synced' });
    }

    const isClean = () => {
        const meta = mine();
        return meta !== null && !hasDirty(meta);
    };

    /**
     * Trang đang đóng: gửi ngay trong bộ nghe, không chờ khoá (hàm chờ khoá không kịp chạy). Máy chủ
     * tự chặn phiên bản cũ. Đơn vị không vừa và lệnh xoá ở lại `dirty` cho lần mở sau.
     */
    async function sendNow(): Promise<void> {
        const start = joined && !halted && !expired ? mine() : null;
        let budget = KEEPALIVE_MAX_BYTES;
        const jobs: Promise<Outcome>[] = [];
        for (const { id, list } of start ? pending(start) : []) {
            const job = prepare(start!, id, list);
            if (!job || job.remove || job.bytes > budget) continue;
            budget -= job.bytes;
            remember(start!, job);
            jobs.push(fetchData(() => job.send(true)).then((r) => settle(job, r)));
        }
        // Chỉ tới đây khi trang vẫn sống (bfcache).
        if ((await Promise.all(jobs)).includes('stale')) {
            needPull = true;
            schedule();
        }
    }

    async function flush(opts: { keepalive?: boolean; timeoutMs?: number } = {}): Promise<boolean> {
        if (opts.keepalive) await sendNow();
        else {
            clearTimer(timer);
            burstAt = null;
            const done = locked(() => round(false));
            await (opts.timeoutMs === undefined
                ? done
                : Promise.race([done, sleep(opts.timeoutMs)]));
        }
        return isClean();
    }

    const pull = () => locked(() => round(true));

    async function signOut(): Promise<boolean> {
        await flush({ timeoutMs: SIGN_OUT_FLUSH_MS });
        halt();
        const meta = loadMeta(storage);
        // Chưa kéo về được lần nào: dữ liệu trên máy là của trình duyệt.
        if (!meta) return true;
        if (meta.userId !== userId) return false;
        scan(storage, meta, late);
        if (hasDirty(meta)) return (saveMeta(storage, meta), false);
        wipe(storage);
        return true;
    }

    function onWrite(event: Event): void {
        const key = (event as CustomEvent<string>).detail;
        const ref = docRefOf(key);
        if (!ref && key !== WATCHLISTS_STORAGE_KEY) return;
        const meta = loadMeta(storage);
        if (!meta) return;
        if (meta.userId === userId) {
            note(storage, meta, key, late, true);
            saveMeta(storage, meta);
            if (pending(meta).length || isStuck(meta)) schedule();
        } else if (joined || mismatched) {
            // Trang cũ vừa ghi dữ liệu của người này lên máy đang thuộc tài khoản khác: bỏ bản đó,
            // lượt kéo sau của tài khoản kia tải lại bản của họ.
            storage.removeItem(key);
            const entry = ref && own(meta.docs, unitId(ref));
            if (entry) meta.docs[unitId(ref)] = { v: entry.v, refetch: true };
            saveMeta(storage, meta);
            halt();
        }
    }

    function onStorage(event: Event): void {
        const { key, oldValue, newValue } = event as StorageEvent;
        if ((key !== null && key !== SYNC_META_KEY) || !joined) return;
        if (!mine()) return halt();
        // Tab khác vừa kéo bản mới của khoá mà trang này đã đọc từ trước.
        const [last, next] = [readMeta(oldValue), readMeta(newValue)];
        if (!last || !next || !deps.pageConsumed()) return;
        const pulled = Object.entries(next.docs).filter(
            ([id, e]) => e.pulled && e.v !== own(last.docs, id)?.v,
        );
        markLate(pulled.flatMap(([id]) => refOf(id) ?? []).map(storageKeyOf));
    }

    function onVisibility(): void {
        if (document.visibilityState === 'hidden') hiddenAt = now();
        else if (hiddenAt !== null && (expired || now() - hiddenAt > PULL_AFTER_HIDDEN_MS)) {
            // Phiên đã hết thì thử ngay: có thể người dùng vừa đăng nhập lại ở tab khác.
            hiddenAt = null;
            void pull();
        }
    }
    const onPageHide = () => void flush({ keepalive: true });

    const listeners: [string, (event: Event) => void][] = [
        [LOCAL_WRITE_EVENT, onWrite],
        ['storage', onStorage],
        ['visibilitychange', onVisibility],
        ['pagehide', onPageHide],
    ];

    return {
        async start(): Promise<void> {
            // Nghe trước khi kéo, để lần sửa trong lúc chờ mạng cũng được đánh dấu.
            for (const [name, fn] of listeners) target.addEventListener(name, fn);
            await locked(async () => void (await doPull()));
            if (!joined) return;
            // Tải dở thì chờ rồi kéo tiếp, thay vì gọi lại ngay.
            if (needPull) retryLater(pullAfter);
            else void flush();
        },
        pull,
        flush,
        signOut,
        status(): SyncStatus {
            const meta = mine();
            const dirty = meta ? dirtyCount(meta) : 0;
            const state =
                halted || expired
                    ? 'signedOut'
                    : failures > 0
                      ? 'offline'
                      : dirty > 0
                        ? 'pending'
                        : 'idle';
            return { state, dirty, lastSyncAt: meta?.lastSyncAt ?? null };
        },
        stop(): void {
            halt();
            for (const [name, fn] of listeners) target.removeEventListener(name, fn);
        },
    };
}

let engine: ReturnType<typeof createEngine> | null = null;

/** Bắt đầu đồng bộ cho người đang đăng nhập; xong lượt kéo đầu (không chờ đẩy). Không ném lỗi. */
export async function start(userId: number, deps: Partial<SyncDeps> = {}): Promise<void> {
    stop();
    const storage = deps.storage ?? browserStorage();
    if (!storage) return;
    engine = createEngine(userId, {
        api: client,
        locks: navigator.locks ?? null,
        target: window,
        setTimer: setTimeout,
        clearTimer: clearTimeout,
        now: Date.now,
        pageConsumed: () => true,
        ...deps,
        storage,
    });
    await engine.start();
}

export const pull = async (): Promise<void> => engine?.pull();

/** Đẩy ngay; `true` khi không còn thay đổi nào chờ gửi. */
export const flush = async (opts?: { keepalive?: boolean; timeoutMs?: number }): Promise<boolean> =>
    (await engine?.flush(opts)) ?? false;

/** Đẩy nốt rồi xoá dữ liệu của tài khoản khỏi máy; `false` (giữ nguyên) khi còn thay đổi chưa gửi. */
export const signOut = async (): Promise<boolean> => (await engine?.signOut()) ?? false;

/** Trang mở khi chưa đăng nhập mà còn dữ liệu của tài khoản: xoá, trừ khi còn thay đổi chưa gửi. */
export function cleanupSignedOut(deps: Partial<SyncDeps> = {}): void {
    const storage = deps.storage ?? browserStorage();
    const meta = storage && loadMeta(storage);
    if (!meta) return;
    scan(storage, meta, NOT_LATE);
    if (hasDirty(meta)) saveMeta(storage, meta);
    else wipe(storage);
}

export const status = (): SyncStatus =>
    engine?.status() ?? { state: 'idle', dirty: 0, lastSyncAt: null };

/** Gỡ mọi bộ nghe và hẹn giờ. */
export function stop(): void {
    engine?.stop();
    engine = null;
}
