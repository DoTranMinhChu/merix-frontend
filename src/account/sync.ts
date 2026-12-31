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
 *
 * Kho có thể đầy ở bất cứ lần ghi nào: dấu chủ được ghi trước dữ liệu, và bản máy chủ không vừa thì
 * bản trên máy ở lại, kèm sự kiện.
 */
import { dropForeignBackups, keepLocal } from '@core/localBackup';
import { isRecord, parseJson, writeAll } from '@core/storage';
import { fetchAdjustments } from '../terminal/data/merixBars';
import { DRAFT_PREFIX, loadDrafts, readDraft, splitConflict } from '../terminal/indicators/drafts';
import { keepChosenPage, WORKSPACE_VERSION } from '../terminal/workspace/storage';
import {
    browserStorage,
    LEGACY_WATCHLIST_KEY,
    readWatchlists,
} from '../terminal/workspace/watchlists';
import { LOCAL_WRITE_EVENT, quietly, SYNC_EVENT, SYNC_META_KEY } from './announce';
import * as client from './client';
import type { Result } from './client';
import { clearEditorBuffer } from './editorBuffer';
import { bringBack, forgetMissing, moveOut, readKept, refOf, unsentKeys } from './kept';
import { dropExpiredKept, keptKeyOf } from './keptAge';
import {
    browserKeys,
    digest,
    dirtyCount,
    emptyMeta,
    hasDirty,
    hasRoom,
    own,
    readMeta,
    type DocEntry,
    type ListEntry,
    type SyncMeta,
} from './meta';
import {
    baseOf,
    diffLists,
    isDrawingsDoc,
    listDigest,
    listPositions,
    mergeDrawings,
    planPull,
    type PullPlan,
    type SyncSnapshot,
} from './plan';
import {
    docRefOf,
    isLiveKey,
    isMany,
    storageKeyOf,
    syncedKeys,
    unitId,
    WATCHLISTS_STORAGE_KEY,
    type DocRef,
} from './units';

export const PUSH_QUIET_MS = 1500;
export const PUSH_MAX_WAIT_MS = 10_000;
export const PULL_AFTER_HIDDEN_MS = 60_000;
export const RETRY_MS = [5000, 15_000, 60_000] as const;
/** Trần của `Retry-After`: hẹn giờ quá 2^31 ms thì trình duyệt chạy ngay. */
const MAX_RETRY_AFTER_S = 3600;
/** Trình duyệt chặn tổng thân của mọi request `keepalive` đang bay ở khoảng 64 KB. */
export const KEEPALIVE_MAX_BYTES = 60_000;
export const SIGN_OUT_FLUSH_MS = 3000;
const AUTH_RETRY_MS = 500;
const PARALLEL_FETCHES = 4;
/**
 * Backend cho 300 request mỗi phút cho mỗi địa chỉ, kể cả request của biểu đồ: một lượt kéo tải tối đa
 * chừng này tài liệu, phần còn lại để lượt sau một phút.
 *
 * shortcut: đếm theo từng trang, nên mở liền vài trang lúc mới đăng nhập vẫn chạm trần và gặp 429 (khi
 * đó chờ `Retry-After`); cần mốc chung trong kho nếu tài khoản cỡ này thành thường gặp.
 */
const PULL_BATCH = 100;
const PULL_PAUSE_MS = 60_000;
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
    /** Bản mới của các khoá này chỉ hiện sau khi tải lại trang. */
    | { type: 'late'; keys: string[] }
    /** Trang chưa tải lại vừa ghi lên các khoá đó: lần ghi ở lại máy, không được đẩy. */
    | { type: 'lateEdit'; keys: string[] }
    /** Lần ghi vừa rồi bị bỏ vì trang còn hiện dữ liệu của tài khoản khác: phải tải lại trang. */
    | { type: 'dropped'; keys: string[] }
    /** Bản máy chủ đã thay một thay đổi của máy này. Nháp chỉ báo thì thường cả hai bản cùng ở lại. */
    | { type: 'conflict'; keys: string[] }
    /** Không đủ chỗ cho bản máy chủ của các khoá này; không khoá nào: chưa đồng bộ được gì. */
    | { type: 'storageFull'; keys: string[] }
    /** Bản máy chủ do phiên bản ứng dụng mới hơn ghi: cả hai bên giữ nguyên tới khi trang được cập nhật. */
    | { type: 'newerVersion'; keys: string[] }
    | { type: 'tooLarge'; key: string }
    | { type: 'rejected'; key: string; code: string }
    /** Phiên đã hết; đồng bộ chạy lại khi người dùng đăng nhập lại rồi quay về trang này. */
    | { type: 'signedOut' }
    /** Người khác đã đăng nhập trên trình duyệt này: trang phải được tải lại. */
    | { type: 'accountChanged' }
    | { type: 'offline' }
    /** Không sao lưu được các khoá này nên bản máy chủ chưa thay chúng: chúng ở lại máy, chưa đồng bộ. */
    | { type: 'backupFailed'; keys: string[] };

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
    ids?: string[];
    bytes: number;
    send(keepalive?: boolean): Promise<Result<{ version: number } | null>>;
}

interface Body {
    raw: string;
    version: number;
}

/** Các hình của một tài liệu, theo `digest` của id: `merix.sync` không phải giữ id dài. */
function drawingsIn(raw: string | null): Map<string, string> {
    const doc = parseJson(raw);
    const items = isRecord(doc) && Array.isArray(doc.drawings) ? doc.drawings : [];
    return new Map(
        items.filter(isRecord).map((d) => [digest(String(d.id)), digest(JSON.stringify(d))]),
    );
}
const idsOf = (ref: DocRef | null, raw: string | null): string[] | undefined =>
    ref?.kind === 'drawings' ? [...drawingsIn(raw).keys()] : undefined;

/**
 * Gộp với bản máy chủ làm mất một thay đổi về hình, ở máy này hay ở máy kia: hình cùng id mà hai bản
 * khác nhau, hay hình có trong `base` (các id của lần đồng bộ trước) đã xoá ở một bên mà quay lại.
 *
 * shortcut: không giữ bản gốc của từng hình nên không biết bên nào đã sửa, và hình chỉ sửa ở máy kia
 * (hay chỉ khác mốc giá) cũng tính; cần dấu riêng từng hình trong `merix.sync` nếu báo thừa gây phiền.
 */
function losesDrawing(
    serverRaw: string | null,
    deviceRaw: string | null,
    base: string[] = [],
): boolean {
    const [theirs, mine] = [drawingsIn(serverRaw), drawingsIn(deviceRaw)];
    return (
        [...theirs].some(([id, seen]) => mine.has(id) && mine.get(id) !== seen) ||
        base.some((id) => theirs.has(id) !== mine.has(id))
    );
}

/** Phần của nháp chỉ báo mà khác nhau thì không tách thành hai nháp (xem `splitConflict`). */
function labelOf(raw: string | null): string {
    const { name, derivedFrom, published } = readDraft(raw) ?? {};
    return digest(JSON.stringify({ name, derivedFrom, published }));
}

/**
 * Nháp của máy chủ, kèm liên kết tới chỉ báo đã đăng khi chỉ bản trên máy có: máy kia chưa biết nó. Đó là
 * bản thứ ba nên mang giờ sau cả hai bản kia, để trình soạn đang mở một trong hai nhận ra (`changedDraft`).
 */
function withPublished(serverRaw: string, raw: string | null): string {
    const [theirs, mine] = [readDraft(serverRaw), readDraft(raw)];
    if (!mine?.published || !theirs || theirs.published) return serverRaw;
    const { published } = mine;
    // Giờ không đọc được thì tính là 0.
    const times = [theirs, mine].map((d) => Date.parse(d.updatedAt) || 0);
    const updatedAt = new Date(Math.max(...times) + 1).toISOString();
    return JSON.stringify({ ...JSON.parse(serverRaw), published, updatedAt });
}

/**
 * Bản trên máy của một nháp sắp bị bản máy chủ thay, dưới dạng nháp mới (`[khoá, giá trị]`). null khi
 * không có gì phải giữ: hai bản cùng nội dung, hay nội dung đó đã nằm ở một bản tách từ trước (lần
 * trước bị ngắt giữa chừng, tab khác hay máy khác vừa tách xong).
 */
function draftCopy(storage: Storage, serverRaw: string, raw: string): [string, string] | null {
    const id = readDraft(raw)?.id;
    const names = loadDrafts(storage).flatMap((d) => (d.id === id ? [] : [d.name]));
    names.push(readDraft(serverRaw)?.name ?? '');
    for (let [other, mine] = [serverRaw, raw]; ;) {
        const copy = splitConflict(other, mine, names);
        if (!copy) return null;
        const there = storage.getItem(DRAFT_PREFIX + copy.id);
        mine = JSON.stringify(copy);
        if (there === null) return [DRAFT_PREFIX + copy.id, mine];
        // Người dùng đã sửa bản tách lần trước: nó cũng phải được để yên.
        other = there;
    }
}

function versionOf(raw: string | null): number {
    const doc = parseJson(raw);
    return isRecord(doc) && typeof doc.version === 'number' ? doc.version : 0;
}
/**
 * Bản máy chủ do ứng dụng mới hơn ghi: bản này đọc không được, và lần ghi kế tiếp sẽ phá nó. Mọi loại
 * trừ bố cục đang ở phiên bản 1; loại nào lên phiên bản mà quên sửa ở đây thì bản trên máy vẫn cho biết.
 */
const isNewer = (ref: DocRef, serverRaw: string, deviceRaw: string | null): boolean =>
    versionOf(serverRaw) >
    Math.max(ref.kind === 'workspace' ? WORKSPACE_VERSION : 1, versionOf(deviceRaw));

/**
 * Dấu hỏng mà còn đọc ra chủ thì vẫn là dữ liệu của người đó, chưa rõ đã đồng bộ tới đâu. Dấu ngắn
 * `{ userId, edited }` (ghi khi gần hết chỗ, xem `markEdit`) thì chỉ các khoá trong `edited` là của
 * người đó, còn lại là của trình duyệt.
 */
function loadMeta(storage: Storage): SyncMeta | null {
    const raw = storage.getItem(SYNC_META_KEY);
    const meta = readMeta(raw);
    if (meta || raw === null) return meta;
    const userId = Number(/"userId":\s*(\d{1,15})\b/.exec(raw)?.[1] ?? NaN);
    if (Number.isNaN(userId)) return null;
    const short = parseJson(raw);
    const edited = isRecord(short) && Array.isArray(short.edited) ? short.edited : null;
    const { unsaved } = claim(storage, userId);
    for (const key of Object.keys(unsaved!))
        if (!edited || edited.includes(key)) unsaved![key] = '';
    return { ...emptyMeta(userId), unsaved };
}

/**
 * `false` khi kho đầy. Khi chỉ đánh dấu thay đổi thì bỏ qua được: `digest` nhận ra nó ở lượt sau.
 */
function saveMeta(storage: Storage, meta: SyncMeta): boolean {
    try {
        storage.setItem(SYNC_META_KEY, JSON.stringify(meta));
        return true;
    } catch {
        return false;
    }
}

/** Dấu chủ đầu tiên: mọi thứ đang có là của trình duyệt. */
function claim(storage: Storage, userId: number): SyncMeta {
    const values = [...valuesIn(storage)].map(([key, value]) => [key, digest(value)]);
    return { ...emptyMeta(userId), unsaved: Object.fromEntries(values) };
}

/** Danh mục đang lưu, hay null khi khoá vắng hoặc hỏng: không được hiểu là người dùng đã xoá hết. */
function storedLists(storage: Storage) {
    const { state, source } = readWatchlists(storage.getItem(WATCHLISTS_STORAGE_KEY), null);
    return source === 'stored' ? state : null;
}

/**
 * Đánh dấu `dirty` nếu giá trị của khoá khác lần thấy trước. `announced`: chính ứng dụng báo ghi.
 * `true` khi trang còn dùng bản cũ (khoá trong `late`) vừa ghi đè bản máy chủ lần đầu.
 */
function note(
    storage: Storage,
    meta: SyncMeta,
    key: string,
    late: ReadonlySet<string>,
    announced = false,
): boolean {
    // Lượt kéo sau mới xét khoá này; `digest` trong `unsaved` cho biết nó đã bị sửa.
    if (own(meta.unsaved, key) !== undefined) return false;
    if (key === WATCHLISTS_STORAGE_KEY) {
        const state = storedLists(storage);
        if (!state) return false;
        const { put, del } = diffLists(state, meta);
        const positions = listPositions(state.lists, meta);
        for (const id of put) {
            const at = state.lists.findIndex((l) => l.id === id);
            const last = own(meta.lists, id);
            const digest = listDigest(state.lists[at]!, positions[at]!);
            const next: ListEntry = { v: last?.v ?? 0, digest, dirty: true, base: baseOf(last) };
            meta.lists[id] = { ...next, sent: last?.sent };
        }
        for (const id of del) {
            const { v, digest, sent } = meta.lists[id]!;
            const next: ListEntry = { v, digest, dirty: true, base: baseOf(meta.lists[id]) };
            meta.lists[id] = { ...next, deleted: true, sent };
        }
        return false;
    }
    const ref = docRefOf(key);
    if (!ref) return false;
    const id = unitId(ref);
    const entry = own(meta.docs, id);
    const isLate = late.has(key);
    const value = storage.getItem(key);
    if (value === null && !(announced && entry)) return false;
    const seen = digest(value);
    if (entry?.digest === seen) return false;
    const { v = 0, sent, ids, unfit } = entry ?? {};
    // Bản ghi từ dữ liệu cũ thì không đẩy, nhưng là việc của người dùng: giữ lại và tính là chưa gửi.
    const held = isLate || entry?.error === 'held';
    const refetch = held || entry?.refetch;
    const error = held ? 'held' : undefined;
    meta.docs[id] = { v, digest: seen, dirty: true, refetch, error, sent, ids, unfit };
    return isLate && !(entry?.dirty && entry.error === 'held');
}

const NOT_LATE: ReadonlySet<string> = new Set();

/** Tìm mọi thay đổi chưa được đánh dấu. Trả các khoá mà `note` trả `true`. */
function scan(storage: Storage, meta: SyncMeta, late: ReadonlySet<string>): string[] {
    const lateEdits = syncedKeys(storage).filter((key) => note(storage, meta, key, late));
    forgetMissing(storage, meta);
    return lateEdits;
}

/** Mọi giá trị đồng bộ được đang có trên máy. */
const valuesIn = (storage: Storage): Map<string, string> =>
    new Map(
        syncedKeys(storage).flatMap((key): [string, string][] => {
            const value = storage.getItem(key);
            return value === null ? [] : [[key, value]];
        }),
    );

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
    /** Dữ liệu của tài khoản khác có trên máy lúc trang mở: có thể có việc họ chưa gửi. */
    let foreign = new Map<string, string>();
    /** Tài khoản đầy: tài liệu duy nhất được thử lại ở lần mở trang này; undefined khi chưa chọn. */
    let probe: string | null | undefined;
    /** Các tài liệu đã bị từ chối vì tài khoản đầy: người dùng biết rồi. */
    const noRoom = new Set<string>();
    let needPull = false;
    /** `Retry-After` (giây) của lượt tải dở, nếu máy chủ có nói. */
    let pullAfter: number | undefined;
    /** Số tài liệu lượt kéo này đã hỏi, và nó đã dừng ở `PULL_BATCH` (không phải vì lỗi). */
    let asked = 0;
    let paused = false;
    /**
     * Các bản đã tải mà phải để yên, và vì sao: các lượt bộ đồng bộ tự hẹn không tải lại chúng.
     *
     * shortcut: chỗ vừa trống giữa các lượt đó chỉ được dùng ở lần `pull()` sau (mở trang, quay về thẻ).
     */
    const leftOut = new Map<string, { v: number; why: 'full' | 'newer' | 'unbacked' }>();
    /** Các bản hình đã tải mà chưa gộp được: lượt sau gộp lại từ đây, không tải lại. */
    const unmerged = new Map<string, Body>();
    /** Kho không còn chỗ cho dấu của lượt kéo vừa rồi: dấu cũ nói gì cũng không đáng để tự hẹn làm lại. */
    let unmarked = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let burstAt: number | null = null;
    let hiddenAt: number | null = null;
    let tail: Promise<void> = Promise.resolve();
    const late = new Set<string>();
    /** Khoá mà trang này còn giữ dữ liệu của tài khoản trước trong bộ nhớ. */
    const strange = new Set<string>();
    /** Lượt kéo sau cùng để lại phần chưa theo kịp máy chủ (kho đầy, phiên bản mới hơn). */
    let behind = false;
    /** Các khoá mà việc đang cất của người này chưa trả lại được (kho đầy). */
    let unrestored: string[] = [];
    /** Việc vừa được trả lại, theo khoá: chỉ có trên máy này cho tới khi đẩy xong. */
    const restored = new Map<string, string>();
    /** Đã đăng xuất và dọn máy: các giá trị ngay trước lúc dọn và ngay sau đó. */
    let signedOut: { had: Map<string, string>; left: Map<string, string> } | null = null;
    /** Trang đang đóng: phần còn lại của trần `keepalive`; null khi trang còn sống. */
    let leaving: number | null = null;
    /** Các bản đang bay trong lúc trang đóng, để không gửi hai lần. */
    const flying = new Set<string>();

    const emit = (detail: SyncEvent) =>
        target.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail }));
    const reported = new Map<string, string>();
    /** Báo một tình trạng kéo dài: chỉ khi nó khác lần báo trước. Mặc định thì không khoá nào là ổn. */
    function report(
        type: 'storageFull' | 'newerVersion' | 'backupFailed',
        found: string[],
        fine = !found.length,
    ): void {
        const keys = [...new Set(found)].sort();
        const state = fine ? 'fine' : keys.join();
        if ((reported.get(type) ?? 'fine') === state) return;
        reported.set(type, state);
        if (!fine) emit({ type, keys });
    }
    const reportLateEdits = (keys: string[]) => {
        if (keys.length) emit({ type: 'lateEdit', keys });
    };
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

    /** Hẹn đẩy: chờ yên, nhưng không quá mức trần. Đang chờ thử lại hay kéo tiếp thì giữ hẹn đó. */
    function schedule(): void {
        if (failures > 0 || paused) return;
        burstAt ??= now();
        arm(Math.min(PUSH_QUIET_MS, Math.max(0, burstAt + PUSH_MAX_WAIT_MS - now())));
    }

    function retryLater(after?: number): void {
        if (halted || expired) return;
        const wait = RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]!;
        failures += 1;
        arm(after ? Math.min(after, MAX_RETRY_AFTER_S) * 1000 : wait);
        if (failures === 1) emit({ type: 'offline' });
    }

    /** Lượt kéo còn dở: hẹn lượt tiếp. Dừng để nhường chỗ thì không phải là lỗi, không báo gì. */
    function pullOn(): void {
        if (!paused) return retryLater(pullAfter);
        failures = 0;
        arm(PULL_PAUSE_MS);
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
                if (asked >= PULL_BATCH) {
                    needPull = paused = true;
                    queue.length = 0;
                    return;
                }
                asked += 1;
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
                    paused = false;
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
            const base = { v: body.version, digest: entry.digest, ids: idsOf(refOf(id), body.raw) };
            if (theirs === entry.digest) meta.docs[id] = base;
            else if (entry.sent?.includes(theirs)) meta.docs[id] = { ...base, dirty: true };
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
                entry.base = theirs;
                delete entry.sent;
            }
        }
    }

    /**
     * Kho vừa đổi ngoài kế hoạch kéo về: báo cho trang này. `theirs`: các giá trị bị bỏ không phải của
     * người này, nên trang không được ghi lại chúng.
     */
    function tell(had: Map<string, string>, theirs: boolean): void {
        const has = valuesIn(storage);
        const changed = [...new Set([...had.keys(), ...has.keys()])].filter(
            (key) => had.get(key) !== has.get(key),
        );
        if (deps.pageConsumed()) {
            // Hình bị bỏ khỏi bộ nhớ khi khoá bị xoá; trình soạn thì còn giữ chữ của nháp đang mở.
            if (theirs)
                for (const key of changed) if (docRefOf(key)?.kind !== 'drawings') strange.add(key);
            markLate(changed);
        }
        for (const key of changed) {
            if (!theirs) arrived(key);
            announce(key, had.get(key) ?? null);
        }
    }

    /** Bản của chính người này vừa vào khoá; trang nhận nó qua sự kiện `storage` nếu là nháp. */
    function arrived(key: string): void {
        if (docRefOf(key)?.kind === 'customIndicators') strange.delete(key);
    }

    /** Ngoài `quietly`: bộ nghe có thể gộp rồi ghi lại, và lần ghi đó phải được đẩy. */
    function announce(key: string, oldValue: string | null): void {
        const init = { key, oldValue, newValue: storage.getItem(key), storageArea: storage };
        target.dispatchEvent(new StorageEvent('storage', init));
    }

    /**
     * Dấu hỏng không rõ chủ: không biết là việc của ai, nên các giá trị (trừ `except`) sang bản sao
     * thay vì đi lên tài khoản của người đang đăng nhập. `false`: không sao lưu được, để yên tất cả.
     */
    function disown(except?: string): boolean {
        const had = valuesIn(storage);
        const older = [...had].filter(([key]) => key !== except);
        const failed = keepLocal(storage, older, now());
        report('backupFailed', [...failed]);
        if (failed.size) return false;
        for (const [key] of older) storage.removeItem(key);
        storage.removeItem(SYNC_META_KEY);
        tell(had, true);
        return true;
    }

    /**
     * Đưa trình duyệt về tay người này, liền một mạch: dọn phần của tài khoản trước (việc chưa gửi của
     * họ được cất dưới tên họ), ghi dấu chủ đầy đủ, rồi trả lại việc đang cất của chính người này.
     * `false` khi không làm được: không gì của người này được ghi vào kho.
     */
    function enter(): boolean {
        const refuse = () => {
            behind = true;
            report('storageFull', [], false);
            return false;
        };
        let meta = loadMeta(storage);
        if (meta && meta.userId !== userId) {
            const had = valuesIn(storage);
            scan(storage, meta, NOT_LATE);
            const moving = [...unsentKeys(storage, meta)].filter((key) => had.has(key));
            const stuck = moveOut(storage, meta, now());
            tell(had, true);
            // Có thể một khách đã làm việc trên đó sau khi phiên của người kia hết: không phân biệt được
            // ai viết, nên cất cho người kia và nói rằng các khoá này không còn ở đây.
            const moved = moving.filter((key) => !stuck.includes(key));
            if (moved.length) emit({ type: 'dropped', keys: moved });
            if (stuck.length) return refuse();
            meta = null;
        } else if (!meta && storage.getItem(SYNC_META_KEY) !== null && !disown()) {
            behind = true;
            return false;
        }
        // Dấu ngắn chưa đủ: nó coi mọi khoá khác là của trình duyệt.
        if (!readMeta(storage.getItem(SYNC_META_KEY))) {
            if (!meta) dropForeignBackups(storage, userId);
            meta ??= claim(storage, userId);
            if (!saveMeta(storage, meta)) return refuse();
        }
        restore(meta!);
        return true;
    }

    function restore(meta: SyncMeta): void {
        if (storage.getItem(keptKeyOf(userId)) === null) return void (unrestored = []);
        const lateEdits = scan(storage, meta, late);
        const had = valuesIn(storage);
        const { stuck, conflicts } = bringBack(storage, meta, now());
        unrestored = stuck;
        for (const [key, value] of valuesIn(storage))
            if (had.get(key) !== value) restored.set(key, value);
        saveMeta(storage, meta);
        reportLateEdits(lateEdits);
        tell(had, false);
        if (conflicts.length) emit({ type: 'conflict', keys: conflicts });
    }

    /** Kéo về và áp. `false` khi phải dừng ở đây (đã hẹn thử lại, hay đã ngừng hẳn). */
    async function doPull(): Promise<boolean> {
        if (!joined) owner = loadMeta(storage)?.userId;
        if (!ours()) return (halt(), false);
        // Việc đang cất về trước khi trang đọc kho, không chờ mạng. Máy đang thuộc người khác, hay chưa
        // rõ của ai, thì chờ máy chủ xác nhận người đăng nhập đã.
        const known = storage.getItem(SYNC_META_KEY) === null || owner === userId || joined;
        if (known && storage.getItem(keptKeyOf(userId)) !== null) enter();
        needPull = paused = false;
        asked = 0;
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
        for (const d of snap.documents) {
            const body = unmerged.get(unitId(d));
            if (body?.version === d.version) bodies.set(unitId(d), body);
        }
        unmerged.clear();
        const merges = new Map<string, { local: string | null; value: string | null }>();
        for (;;) {
            // Người dùng có thể đã sửa trong lúc tải: mỗi vòng lập lại kế hoạch từ dữ liệu lúc này,
            // và chỉ áp khi không còn gì phải chờ.
            if (!enter()) return false;
            const before = loadMeta(storage)!;
            scan(storage, before, late);
            adopt(before, snap, bodies);
            const view = {
                get: (k: string) => storage.getItem(k),
                keys: () => syncedKeys(storage),
            };
            const plan = planPull(view, before, snap, userId);
            const removed = new Set(plan.removeKeys);
            // Bản máy này đã sửa trước: chưa tải được chúng thì lượt nào cũng phải kéo lại. Rồi tới bố cục
            // và cài đặt; nháp sau cùng, như khi ghi (`apply`).
            const rank = ({ kind }: DocRef) =>
                kind === 'customIndicators' ? 2 : kind === 'drawings' ? 1 : 0;
            const fetching = [...plan.fetchDocs].sort((a, b) => rank(a) - rank(b));
            const wanted = [...plan.conflictDocs, ...fetching].filter(
                (ref) => !removed.has(storageKeyOf(ref)),
            );
            const unfitOf = (ref: DocRef) => own(plan.meta.docs, unitId(ref))?.unfit;
            const growth = (ref: DocRef, size: number) =>
                Math.max(0, size - (storage.getItem(storageKeyOf(ref))?.length ?? 0));
            /** Chỗ mà các bản đã tải và sắp tải cần thêm. */
            let needed = 0;
            for (const ref of wanted) {
                const body = bodies.get(unitId(ref));
                if (body) needed += growth(ref, Math.max(body.raw.length, unfitOf(ref)?.size ?? 0));
            }
            /** Bản này đã biết là phải để yên, hay không vừa mà vẫn chưa có chỗ cho nó cùng các bản trên. */
            const skipped = (ref: DocRef) => {
                const unfit = unfitOf(ref);
                const same = snap.documents.find((d) => d.kind === ref.kind && d.key === ref.key);
                if (same && same.version === leftOut.get(unitId(ref))?.v) return true;
                if (!unfit || same?.version !== unfit.v) return false;
                const total = needed + growth(ref, unfit.size);
                if (!hasRoom(storage, total)) return true;
                needed = total;
                return false;
            };
            const missing = wanted.filter((ref) => !bodies.has(unitId(ref)) && !skipped(ref));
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
                if (value === null) unmerged.set(id, body);
            }
            if (!ours()) return (halt(), false);
            if (waited) continue;
            apply(plan, before, bodies, merges);
            return true;
        }
    }

    /** Áp kế hoạch, liền một mạch. `before` là `meta` của người này mà kế hoạch dựa vào. */
    function apply(
        plan: PullPlan,
        before: SyncMeta,
        bodies: Map<string, Body | null>,
        merges: Map<string, { value: string | null }>,
    ): void {
        const { meta } = plan;
        const conflicts: string[] = [];
        const held = {
            full: [...unrestored],
            newer: [] as string[],
            unbacked: [] as string[],
        };
        const { full, newer, unbacked } = held;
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
            if (value !== null) arrived(key);
            return true;
        };
        const oldLists = storedLists(storage);
        // Phần còn y nguyên từ trước khi đăng nhập là của trình duyệt, còn lại là của người này.
        const browser = new Set(browserKeys((key) => storage.getItem(key), before));
        const backUp = (values: [string, string][]) => {
            const [older, mine] = [true, false].map((is) =>
                values.filter(([key]) => browser.has(key) === is),
            );
            const failed = keepLocal(storage, older!, now());
            return new Set([...failed, ...keepLocal(storage, mine!, now(), userId)]);
        };

        for (const key of plan.removeKeys) {
            const lost = plan.conflictDocs.some((ref) => storageKeyOf(ref) === key);
            const old = storage.getItem(key);
            if (lost && old !== null) {
                if (backUp([[key, old]]).size) {
                    unbacked.push(key);
                    const id = unitId(docRefOf(key)!);
                    const { v } = own(before.docs, id)!;
                    const held = { dirty: true, refetch: true, error: 'held' } as const;
                    meta.docs[id] = { v, digest: digest(old), ...held };
                    continue;
                }
                conflicts.push(key);
            }
            put(key, null);
        }
        // Máy khác đã xoá cả tài liệu hình hay nháp mà máy này còn sửa: nó quay lại máy chủ.
        for (const ref of plan.pushDocs) {
            const last = isMany(ref.kind) && own(before.docs, unitId(ref));
            if (!last || !last.v || meta.docs[unitId(ref)]!.v) continue;
            const key = storageKeyOf(ref);
            const lost =
                ref.kind !== 'drawings' || losesDrawing(null, storage.getItem(key), last.ids);
            if (lost) conflicts.push(key);
        }

        // Giá trị có trước tài khoản chỉ bị thay khi người dùng đã có bản sao của nó.
        const owed = before.unsaved;
        const unsaved: Record<string, string> = {};
        const keepUnsaved = (key: string) =>
            (unsaved[key] = own(owed, key) ?? digest(storage.getItem(key)));
        const bodyOf = (key: string) => {
            const ref = docRefOf(key);
            return ref && bodies.get(unitId(ref));
        };
        const replaced = Object.entries(plan.backup ?? {}).filter(([key, value]) => {
            const body = bodyOf(key);
            return docRefOf(key)
                ? body && digest(body.raw) !== digest(value)
                : plan.watchlists !== null;
        });
        const failed = backUp(replaced);

        const conflicted = new Set(plan.conflictDocs);
        /** Bản vừa kéo về mà máy chủ còn giữ y nguyên: bỏ ra được khi kho không còn chỗ. */
        const droppable: { ref: DocRef; key: string; size: number }[] = [];
        // Nháp chỉ báo sau cùng: 100 nháp có thể lớn hơn cả kho, không được chiếm chỗ của bố cục hay hình.
        // Trong đó bản kéo về trước bản xung đột, để lần tách thấy các bản tách mà máy khác đã đẩy lên.
        const draftsLast = (a: DocRef, b: DocRef) =>
            +(a.kind === 'customIndicators') - +(b.kind === 'customIndicators');
        const incoming = [...plan.fetchDocs, ...plan.conflictDocs].sort(draftsLast);
        for (const ref of incoming) {
            const id = unitId(ref);
            const key = storageKeyOf(ref);
            const body = bodies.get(id);
            if (plan.removeKeys.includes(key)) continue;
            const conflict = conflicted.has(ref);
            const merging = conflict && ref.kind === 'drawings';
            const splitting = conflict && ref.kind === 'customIndicators';
            const old = storage.getItem(key);
            const last = own(before?.docs, id);
            const wasThere = own(plan.backup ?? {}, key) !== undefined;
            /** Để yên cả hai bên tới lượt kéo sau. `null`: chưa tải được. */
            const hold = (why: keyof typeof held | null, unfit?: DocEntry['unfit']) => {
                if (why) held[why].push(key);
                if (why && body) leftOut.set(id, { v: body.version, why });
                if (wasThere) return (delete meta.docs[id], keepUnsaved(key));
                const { v, dirty } = meta.docs[id] ?? { v: 0 };
                const seen = old === null ? undefined : digest(old);
                meta.docs[id] = { v, dirty, digest: seen, refetch: true, error: 'held', unfit };
            };
            // Không tải lại (`skipped`).
            if (!bodies.has(id)) {
                hold(leftOut.get(id)?.why ?? 'full', meta.docs[id]?.unfit);
                continue;
            }
            const value =
                body &&
                (merging
                    ? merges.get(id)!.value
                    : splitting
                      ? withPublished(body.raw, old)
                      : ref.kind === 'workspace'
                        ? keepChosenPage(body.raw, old)
                        : body.raw);
            if (!body || !value) {
                // Chưa tải được hay chưa gộp được: giữ bản trên máy, lượt kéo sau làm lại.
                if (wasThere) hold(null);
                else if (conflict) meta.docs[id]!.refetch = true;
                continue;
            }
            if (isNewer(ref, body.raw, old)) {
                hold('newer');
                continue;
            }
            // Bản trên máy bị thay cả bộ: loại không gộp hay tách, hoặc hình hay nháp không đọc được.
            const whole =
                old !== null &&
                conflict &&
                (merging
                    ? !(isDrawingsDoc(body.raw) && isDrawingsDoc(old))
                    : !splitting || !readDraft(old));
            const same = digest(old) === digest(value);
            if (failed.has(key) || (whole && !same && backUp([[key, old]]).size)) {
                hold('unbacked');
                continue;
            }
            // Bản tách được ghi trước khi bản máy chủ đè lên: ngắt giữa chừng thì lần sau gặp lại đúng nó.
            const copy =
                splitting && !same && !whole && old !== null
                    ? draftCopy(storage, body.raw, old)
                    : null;
            if ((copy && !put(...copy)) || (!same && !put(key, value))) {
                if (copy) {
                    put(copy[0], null);
                    changed.delete(copy[0]);
                }
                const size = [key, value, ...(copy ?? [])].join('').length;
                hold('full', { v: body.version, size });
                continue;
            }
            if (copy) {
                const at = unitId(docRefOf(copy[0])!);
                const { v = 0, refetch } = own(meta.docs, at) ?? {};
                meta.docs[at] = { v, digest: digest(copy[1]), dirty: true, refetch };
            }
            const lost =
                whole ||
                (merging
                    ? losesDrawing(body.raw, old, last?.ids)
                    : splitting
                      ? copy !== null || labelOf(old) !== labelOf(value)
                      : conflict);
            if (!same && lost) conflicts.push(key);
            const seen = digest(value);
            meta.docs[id] = { v: body.version, digest: seen, ids: idsOf(ref, body.raw) };
            if (seen !== digest(body.raw)) meta.docs[id].dirty = true;
            else if (!same) {
                meta.docs[id].pulled = true;
                droppable.push({ ref, key, size: key.length + value.length });
            }
        }

        const listKeys = [WATCHLISTS_STORAGE_KEY, LEGACY_WATCHLIST_KEY];
        const listsUnbacked = listKeys.some((key) => failed.has(key));
        // Trang đang mở còn danh mục của người trước trong bộ nhớ và bỏ qua khoá bị xoá: phải đưa cho
        // nó một bản rỗng.
        if (strange.has(WATCHLISTS_STORAGE_KEY))
            plan.watchlists ??= readWatchlists(null, null).state;
        if (
            plan.watchlists &&
            (listsUnbacked || !put(WATCHLISTS_STORAGE_KEY, JSON.stringify(plan.watchlists)))
        ) {
            (listsUnbacked ? unbacked : full).push(WATCHLISTS_STORAGE_KEY);
            // Đọc được danh mục mà chưa sao được thì đó là xung đột: dấu cũ của chúng vẫn đúng.
            const wasThere = (key: string) =>
                own(owed, key) !== undefined || (failed.has(key) && !oldLists);
            const fresh = listKeys.some(wasThere);
            meta.lists = fresh ? {} : (before?.lists ?? {});
            // Đẩy danh mục xung đột chỉ gặp lại 409: để yên tới khi nó đổi hay tới lượt kéo sau.
            for (const id of plan.conflictLists)
                if (own(meta.lists, id)) meta.lists[id]!.error = 'rejected';
            for (const key of listKeys)
                if (fresh && storage.getItem(key) !== null) keepUnsaved(key);
        } else if (plan.watchlists) {
            // Trang nhận bản này qua sự kiện `storage`, thay cho danh mục của người trước.
            strange.delete(WATCHLISTS_STORAGE_KEY);
            if (plan.overruledLists.length) conflicts.push(WATCHLISTS_STORAGE_KEY);
        }

        // Kế hoạch dựng lại mục của đơn vị chưa có trên máy chủ: chuyển sang những gì nó không biết.
        for (const [id, entry] of Object.entries(meta.docs)) {
            if (!entry.dirty) continue;
            const ref = refOf(id);
            entry.digest ??= digest(ref && storage.getItem(storageKeyOf(ref)));
            const last = own(before?.docs, id);
            entry.sent ??= last?.sent;
            entry.ids ??= last?.ids;
        }
        for (const [id, entry] of Object.entries(meta.lists)) {
            const last = own(before?.lists, id);
            if (!entry.dirty || !last) continue;
            entry.sent ??= last.sent;
            if (last.error && last.digest === entry.digest) entry.error = last.error;
        }
        if (Object.keys(unsaved).length) meta.unsaved = unsaved;
        // Không còn chỗ cho dấu sau cùng: bỏ bớt bản vừa kéo về, nháp chỉ báo trước, rồi lớn trước.
        droppable.sort((a, b) => draftsLast(a.ref, b.ref) || a.size - b.size);
        let marked = saveMeta(storage, meta);
        // Hết thứ để bỏ thì dấu trước đó vẫn đúng chủ, và `digest` nhận ra phần còn lại.
        for (let drop = droppable.pop(); drop && !marked; drop = droppable.pop()) {
            put(drop.key, null);
            full.push(drop.key);
            const id = unitId(drop.ref);
            const { v } = meta.docs[id]!;
            const unfit = { v, size: drop.size };
            meta.docs[id] = { v, refetch: true, error: 'held', unfit };
            leftOut.set(id, { v, why: 'full' });
            marked = saveMeta(storage, meta);
        }
        joined = true;
        unmarked = !marked;
        behind = unmarked || full.length + newer.length > 0;

        if (deps.pageConsumed()) markLate([...changed.keys()]);
        for (const [key, oldValue] of changed) announce(key, oldValue);
        if (conflicts.length) emit({ type: 'conflict', keys: conflicts });
        report('storageFull', full, marked && !full.length);
        report('newerVersion', newer);
        report('backupFailed', unbacked);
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
                return dirty && !refetch && (!error || (error === 'full' && id === probe));
            });
        return [
            ...ids(meta.docs).map((id) => ({ id, list: false })),
            ...ids(meta.lists).map((id) => ({ id, list: true })),
        ];
    }
    const isStuck = (meta: SyncMeta | null) =>
        Object.values(meta?.docs ?? {}).some((e) => e.dirty && e.refetch && !e.error);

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
            const at = lists.findIndex((l) => l.id === id);
            if (at < 0) return null;
            const position = listPositions(lists, meta)[at]!;
            const { name, sort, symbols } = lists[at]!;
            const input = { name, position, sort, symbols: [...symbols] };
            return {
                ...base,
                key,
                digest: listDigest(lists[at]!, position),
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
            ids: idsOf(ref, value),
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
        // Giá trị có thể đã đổi trong lúc gửi. Báo sau khi đã lưu dấu.
        if (note(storage, meta, job.key, late)) queueMicrotask(() => reportLateEdits([job.key]));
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
                const { version } = (r as { data: { version: number } }).data;
                // Câu trả lời tới muộn: máy này đã biết một bản mới hơn.
                if (version < entry.v) return (saveMeta(storage, meta), 'done');
                entry.v = version;
                if (unchanged && !deleted) delete entry.dirty;
                if (entry.error !== 'held') delete entry.error;
                if (job.list) (entry as ListEntry).base = entry.dirty && job.digest;
                else {
                    delete meta.docs[job.id]!.pulled;
                    meta.docs[job.id]!.ids = job.ids;
                }
            }
            delete (entry as { sent?: string[] }).sent;
            // Tài khoản vừa có chỗ: gửi nốt các bản còn lại.
            if (!job.list && (job.remove || noRoom.has(job.id))) {
                for (const e of Object.values(meta.docs)) if (e.error === 'full') delete e.error;
                noRoom.clear();
            }
            saveMeta(storage, meta);
            return 'done';
        }
        if (r.status === 409) return 'stale';
        if (r.status === 401) return (refused(r), 'stop');
        if (isTransient(r)) return (retryLater((r as Failure).retryAfter), 'stop');

        // Cả tài khoản đầy, không phải tài liệu này quá cỡ: gửi tiếp tài liệu nào cũng vậy.
        if (!job.list && r.code === 'STORAGE_FULL') {
            const known = noRoom.has(job.id);
            probe = null;
            noRoom.add(job.id);
            for (const { id, list } of pending(meta)) {
                // Lệnh xoá vẫn đi; bản vừa đổi trong lúc gửi thì được thử một lần nữa.
                if (list || !meta.docs[id]!.digest || (id === job.id && !unchanged)) continue;
                meta.docs[id]!.error = 'full';
                noRoom.add(id);
            }
            saveMeta(storage, meta);
            if (!known) emit({ type: 'rejected', key: job.key, code: r.code });
            return 'done';
        }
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
        if (start && probe === undefined) {
            for (const [id, e] of Object.entries(start.docs))
                if (e.error === 'full') noRoom.add(id);
            // Bản nhỏ nhất dễ vừa nhất.
            const size = (id: string) => {
                const ref = refOf(id);
                return (ref && storage.getItem(storageKeyOf(ref))?.length) ?? Infinity;
            };
            probe = [...noRoom].sort((a, b) => size(a) - size(b))[0] ?? null;
        }
        for (const { id, list } of start ? pending(start) : []) {
            const meta = halted ? null : mine();
            if (!meta) return (halt(), 'stop');
            // Tài khoản vừa đầy ở một lần gửi trước trong lượt này.
            if (!list && own(meta.docs, id)?.error === 'full' && id !== probe) continue;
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
        if (wantPull) {
            paused = false;
            leftOut.clear();
        }
        /** Lượt kéo sau cùng còn dở: dừng ở `PULL_BATCH`, hay có bản tạm thời chưa tải được. */
        let unfinished = false;
        for (let attempt = 0; attempt < 2; attempt += 1) {
            if (needPull && !(await doPull())) return;
            unfinished = needPull;
            const outcome = await pushAll();
            if (outcome === 'stop') return;
            if (outcome === 'done')
                return needPull || (!unmarked && isStuck(mine())) ? pullOn() : finish();
            needPull = true;
        }
        // Tải xong cả rồi thì chờ lần sửa hay lần `pull()` sau: lượt nào cũng gặp lại đúng chỗ này.
        if (unmarked && !unfinished) failures = 0;
        else retryLater(pullAfter);
    }

    function finish(): void {
        failures = 0;
        const meta = mine();
        if (!meta) return halt();
        if (pending(meta).length) return schedule();
        if (behind || hasDirty(meta)) return;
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
        let budget = leaving ?? KEEPALIVE_MAX_BYTES;
        const jobs: Promise<Outcome>[] = [];
        for (const { id, list } of start ? pending(start) : []) {
            const job = prepare(start!, id, list);
            const sending = `${id} ${job?.digest}`;
            if (!job || job.remove || job.bytes > budget || flying.has(sending)) continue;
            budget -= job.bytes;
            flying.add(sending);
            remember(start!, job);
            jobs.push(
                fetchData(() => job.send(true)).then((r) => {
                    flying.delete(sending);
                    return settle(job, r);
                }),
            );
        }
        if (leaving !== null) leaving = budget;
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
        const clean = wipe();
        if (clean) clearEditorBuffer();
        return clean;
    }

    /** Dọn dữ liệu của người này khỏi máy. `false` khi còn việc chưa gửi của họ. */
    function wipe(): boolean {
        const meta = loadMeta(storage);
        const nothingKept = () => storage.getItem(keptKeyOf(userId)) === null;
        // Máy đang thuộc người khác: không đụng tới, và trên đó không có gì của người này ngoài phần cất.
        if (meta && meta.userId !== userId) return nothingKept();
        const had = valuesIn(storage);
        let stuck: string[] = [];
        if (meta) {
            const lateEdits = scan(storage, meta, late);
            stuck = moveOut(storage, meta, now());
            reportLateEdits(lateEdits);
            if (stuck.length) emit({ type: 'storageFull', keys: stuck });
        } else if (storage.getItem(SYNC_META_KEY) !== null) disown();
        // Không có dấu là chưa kéo về được lần nào: dữ liệu trên máy là của trình duyệt.
        const clean = storage.getItem(SYNC_META_KEY) === null;
        if (clean) signedOut = { had, left: valuesIn(storage) };
        return clean && nothingKept();
    }

    /** Lần ghi của trang sau khi đã đăng xuất: không giá trị nào của tài khoản được quay lại máy. */
    function writeSignedOut(key: string, { had, left }: NonNullable<typeof signedOut>): void {
        if (left.has(key)) return;
        const value = storage.getItem(key);
        storage.removeItem(key);
        // Trang ghi nốt bản trong bộ nhớ của nó thì không có gì để báo.
        if (digest(value) !== digest(had.get(key) ?? null)) emit({ type: 'dropped', keys: [key] });
    }

    /**
     * Lần ghi khi máy chưa có dấu chủ đầy đủ: chưa kéo được lần nào, hay đã đăng xuất ở tab khác. Gần
     * hết chỗ thì chỉ ghi chủ và các khoá họ đã sửa; đến thế cũng không được thì không giữ lần ghi:
     * giá trị không rõ chủ sẽ thuộc về người đăng nhập kế tiếp.
     */
    function markEdit(key: string): void {
        const value = storage.getItem(key);
        if (value === null) return;
        const first = loadMeta(storage) === null;
        const lost = first && storage.getItem(SYNC_META_KEY) !== null && !disown(key);
        if (first && !lost) dropForeignBackups(storage, userId);
        const meta = loadMeta(storage) ?? claim(storage, userId);
        meta.unsaved![key] = '';
        const edited = Object.keys(meta.unsaved!).filter((k) => meta.unsaved![k] === '');
        const short: [string, string] = [SYNC_META_KEY, JSON.stringify({ userId, edited })];
        if (!lost && (saveMeta(storage, meta) || writeAll(storage, [short, [key, value]]))) return;
        storage.removeItem(key);
        emit({ type: 'storageFull', keys: [key] });
    }

    function onWrite(event: Event): void {
        const key = (event as CustomEvent<string>).detail;
        const ref = docRefOf(key);
        if (!ref && key !== WATCHLISTS_STORAGE_KEY) return;
        const meta = loadMeta(storage);
        /** Bỏ bản vừa ghi; lượt kéo sau tải lại bản của chủ máy. */
        const discard = () => {
            const emitDropped = () => emit({ type: 'dropped', keys: [key] });
            const theirs = meta?.userId === userId ? undefined : foreign.get(key);
            if (theirs !== undefined && writeAll(storage, [[key, theirs]])) return emitDropped();
            storage.removeItem(key);
            const entry = ref && own(meta?.docs, unitId(ref));
            if (entry) meta!.docs[unitId(ref)] = { v: entry.v, refetch: true };
            if (meta?.unsaved) delete meta.unsaved[key];
            if (meta) saveMeta(storage, meta);
            emitDropped();
        };
        // Lần ghi này gồm cả dữ liệu của tài khoản trước: phải tải lại trang rồi mới sửa được.
        if (!meta && signedOut) writeSignedOut(key, signedOut);
        else if (strange.has(key)) discard();
        else if (!meta || (meta.userId === userId && !readMeta(storage.getItem(SYNC_META_KEY))))
            markEdit(key);
        else if (meta.userId === userId) {
            // Trang còn dùng bản cũ vừa đè lên việc mới được trả lại mà chưa kịp gửi.
            const over = late.has(key) ? restored.get(key) : undefined;
            const entry = ref && own(meta.docs, unitId(ref));
            if (over !== undefined && entry?.dirty && entry.digest === digest(over))
                keepLocal(storage, [[key, over]], now(), userId);
            const lateEdit = note(storage, meta, key, late, true);
            saveMeta(storage, meta);
            if (lateEdit) reportLateEdits([key]);
            // Trang đang đóng thì không còn lúc nào khác: hẹn giờ không kịp chạy.
            if (leaving !== null) void sendNow();
            else if (pending(meta).length || isStuck(meta)) schedule();
        } else {
            // Máy đang thuộc tài khoản khác: trang cũ còn mở, hay trang mới chưa kéo về được lần nào.
            discard();
            if (joined || mismatched) halt();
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
    /** Bộ nghe khác của `pagehide` (hình vẽ) có thể ghi sau bộ nghe này: `onWrite` gửi luôn bản đó. */
    function onPageHide(): void {
        leaving = KEEPALIVE_MAX_BYTES;
        void flush({ keepalive: true });
    }
    const onPageShow = () => void (leaving = null);

    const listeners: [string, (event: Event) => void][] = [
        [LOCAL_WRITE_EVENT, onWrite],
        ['storage', onStorage],
        ['visibilitychange', onVisibility],
        ['pagehide', onPageHide],
        ['pageshow', onPageShow],
    ];

    return {
        async start(): Promise<void> {
            // Nghe trước khi kéo, để lần sửa trong lúc chờ mạng cũng được đánh dấu.
            for (const [name, fn] of listeners) target.addEventListener(name, fn);
            dropExpiredKept(storage, now(), userId);
            if ((loadMeta(storage)?.userId ?? userId) !== userId) foreign = valuesIn(storage);
            await locked(async () => void (await doPull()));
            if (!joined) return;
            // Tải dở thì chờ rồi kéo tiếp, thay vì gọi lại ngay.
            if (needPull) pullOn();
            else void flush();
        },
        pull,
        flush,
        signOut,
        status(): SyncStatus {
            // Sau khi đăng xuất thì đếm phần đang cất.
            const meta = mine() ?? readKept(storage, userId)?.meta;
            const dirty = meta ? dirtyCount(meta) : 0;
            const state =
                halted || expired
                    ? 'signedOut'
                    : failures > 0
                      ? 'offline'
                      : dirty > 0 || behind || paused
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

/**
 * Đẩy nốt rồi dọn dữ liệu của tài khoản khỏi máy. `false` khi còn thay đổi chưa gửi: chúng được cất
 * dưới tên chủ và trở lại ở lần `start` kế tiếp của người đó.
 */
export const signOut = async (): Promise<boolean> => (await engine?.signOut()) ?? false;

/** Trang mở khi chưa đăng nhập mà còn dữ liệu của tài khoản: xoá, trừ khi còn thay đổi chưa gửi. */
export function cleanupSignedOut(deps: Partial<SyncDeps> = {}): void {
    const storage = deps.storage ?? browserStorage();
    if (!storage) return;
    const at = (deps.now ?? Date.now)();
    dropExpiredKept(storage, at);
    const meta = loadMeta(storage);
    if (!meta) return;
    scan(storage, meta, NOT_LATE);
    if (unsentKeys(storage, meta).size) saveMeta(storage, meta);
    else moveOut(storage, meta, at);
}

export const status = (): SyncStatus =>
    engine?.status() ?? { state: 'idle', dirty: 0, lastSyncAt: null };

/** Gỡ mọi bộ nghe và hẹn giờ. */
export function stop(): void {
    engine?.stop();
    engine = null;
}
