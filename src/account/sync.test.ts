// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    changedDraft,
    DRAFT_PREFIX,
    loadDrafts,
    splitConflict,
    type Draft,
} from '../terminal/indicators/drafts';
import type { NamedWatchlist } from '../terminal/workspace/watchlists';
import {
    LOCAL_BACKUP_KEY,
    LOCAL_WRITE_EVENT,
    RECENT_KEY,
    SYNC_EVENT,
    SYNC_META_KEY,
} from './announce';
import { backupEntries, type BackupEntry } from './backup';
import type { ListInput, Result } from './client';
import { ALERT_FORM_KEY, claimEditorBuffer, EDITOR_BUFFER_KEY } from './editorBuffer';
import { dropExpiredKept, KEPT_MAX_AGE_MS, keptKeyOf } from './keptAge';
import { digest, emptyMeta, readMeta, type SyncMeta } from './meta';
import { listDigest } from './plan';
import * as sync from './sync';
import { unitId, type DocKind, type DocRef } from './units';

const { fetchAdjustments } = vi.hoisted(() => ({ fetchAdjustments: vi.fn() }));
vi.mock('../terminal/data/merixBars', () => ({ fetchAdjustments }));

const WS = 'merix.workspace';
const LISTS = 'merix.watchlists';
const FPT = 'merix.drawings.FPT';
const ME = 7;

/** Kho trong bộ nhớ; `refuse` ném lỗi như khi hết chỗ. */
class MemoryStorage implements Storage {
    data = new Map<string, string>();
    refuse: (key: string, value: string) => boolean = () => false;
    get length() {
        return this.data.size;
    }
    key(i: number) {
        return [...this.data.keys()][i] ?? null;
    }
    getItem(k: string) {
        return this.data.get(k) ?? null;
    }
    setItem(k: string, v: string) {
        if (this.refuse(k, v)) throw new DOMException('full', 'QuotaExceededError');
        this.data.set(k, v);
    }
    removeItem(k: string) {
        this.data.delete(k);
    }
    clear() {
        this.data.clear();
    }
}

type Fail = Extract<Result<never>, { ok: false }> & { retryAfter?: number };
const fail = (status: number, code = 'X', extra = {}): Fail => ({
    ok: false,
    status,
    code,
    ...extra,
});
const CONFLICT = fail(409, 'VERSION_CONFLICT');

/** Như `jsonb`: thứ tự khoá không giữ nguyên. */
const jsonb = (v: unknown): unknown =>
    Array.isArray(v)
        ? v.map(jsonb)
        : typeof v === 'object' && v !== null
          ? Object.fromEntries(
                Object.entries(v)
                    .sort(([a], [b]) => (a < b ? 1 : -1))
                    .map(([k, e]) => [k, jsonb(e)]),
            )
          : v;

/** Máy chủ trong bộ nhớ, đúng luật phiên bản của backend. */
class Server {
    docs = new Map<string, { ref: DocRef; body: unknown; version: number }>();
    lists = new Map<string, ListInput & { version: number }>();
    calls: string[] = [];
    /** Lỗi trả trước khi ghi gì; theo tên lời gọi. */
    before: (call: string) => Fail | null = () => null;
    /** Chạy sau khi máy chủ đã ghi, trước khi câu trả lời tới nơi. */
    after: (call: string) => Promise<unknown> | void = () => {};

    set(kind: DocKind, body: unknown, version = 1, key = 'default') {
        this.docs.set(`${kind}/${key}`, { ref: { kind, key }, body: jsonb(body), version });
    }
    setList(id: string, position: number, symbols: string[], version = 1) {
        const name = id === 'default' ? '' : id;
        this.lists.set(id, { name, position, sort: null, symbols, version });
    }
    private async run<T>(call: string, act: () => Result<T>): Promise<Result<T>> {
        this.calls.push(call);
        const out = this.before(call) ?? act();
        // Chụp kết quả ngay lúc máy chủ xử lý, dù câu trả lời tới muộn.
        const frozen = structuredClone(out);
        await this.after(call);
        return frozen;
    }
    api = {
        fetchSnapshot: () =>
            this.run('sync', () => ({
                ok: true,
                data: {
                    watchlists: [...this.lists].map(([id, l]) => ({ ...l, id, updatedAt: '' })),
                    documents: [...this.docs.values()].map(({ ref, version }) => ({
                        ...ref,
                        version,
                        updatedAt: '',
                    })),
                },
            })),
        getDoc: (ref: DocRef) =>
            this.run(`get ${unitId(ref)}`, () => {
                const d = this.docs.get(unitId(ref));
                return d
                    ? { ok: true, data: { body: d.body, version: d.version } }
                    : fail(404, 'NOT_FOUND');
            }),
        putDoc: (ref: DocRef, raw: string, version: number, keepalive?: boolean) =>
            this.run(`put ${unitId(ref)}@${version}${keepalive ? ' keepalive' : ''}`, () => {
                if ((this.docs.get(unitId(ref))?.version ?? 0) !== version) return CONFLICT;
                this.set(ref.kind, JSON.parse(raw), version + 1, ref.key);
                return { ok: true, data: { version: version + 1 } };
            }),
        deleteDoc: (ref: DocRef, version: number) =>
            this.run(`delete ${unitId(ref)}@${version}`, () => {
                const d = this.docs.get(unitId(ref));
                if (!d) return fail(404, 'NOT_FOUND');
                if (d.version !== version) return CONFLICT;
                this.docs.delete(unitId(ref));
                return { ok: true, data: null };
            }),
        putList: (id: string, list: ListInput, version: number, keepalive?: boolean) =>
            this.run(`put list ${id}@${version}${keepalive ? ' keepalive' : ''}`, () => {
                if ((this.lists.get(id)?.version ?? 0) !== version) return CONFLICT;
                const { name, position, sort, symbols } = list;
                this.lists.set(id, { name, position, sort, symbols, version: version + 1 });
                return { ok: true, data: { version: version + 1 } };
            }),
        deleteList: (id: string, version: number) =>
            this.run(`delete list ${id}@${version}`, () => {
                const l = this.lists.get(id);
                if (!l) return fail(404, 'NOT_FOUND');
                if (l.version !== version) return CONFLICT;
                this.lists.delete(id);
                return { ok: true, data: null };
            }),
    };
    writes = () => this.calls.filter((c) => c.startsWith('put') || c.startsWith('delete'));
}

/** Web Locks tuần tự. */
const serialLocks = () => {
    let tail: Promise<unknown> = Promise.resolve();
    return {
        request: (_name: string, fn: () => Promise<unknown>) => (tail = tail.then(fn)),
    } as unknown as LockManager;
};

let storage: MemoryStorage;
let server: Server;
let locks: LockManager;
let events: sync.SyncEvent[];
let consumed: boolean;

const deps = (extra: Partial<sync.SyncDeps> = {}): Partial<sync.SyncDeps> => ({
    storage,
    api: server.api as unknown as sync.SyncDeps['api'],
    locks,
    pageConsumed: () => consumed,
    ...extra,
});
const start = (userId = ME, extra: Partial<sync.SyncDeps> = {}) => sync.start(userId, deps(extra));
const meta = () => readMeta(storage.getItem(SYNC_META_KEY))!;
const putMeta = (m: Partial<SyncMeta>) =>
    storage.setItem(SYNC_META_KEY, JSON.stringify({ ...emptyMeta(ME), ...m }));
const edit = (key: string, value: unknown, target: EventTarget = window) => {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(value));
    target.dispatchEvent(new CustomEvent(LOCAL_WRITE_EVENT, { detail: key }));
};
const local = (key: string) => JSON.parse(storage.getItem(key) ?? 'null');
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const list = (id: string, symbols: string[] = []): NamedWatchlist => ({
    id,
    name: id === 'default' ? '' : id,
    symbols,
    sort: null,
});
const lists = (...items: NamedWatchlist[]) => ({
    version: 1,
    lists: items,
    active: 0,
    columns: null,
});
const line = (id: string, price = 1) => ({
    id,
    kind: 'horizontal',
    anchors: [{ time: 0, price }],
});
const drawings = (items: unknown[], priceBasis: string | null = null) => ({
    version: 1,
    symbol: 'FPT',
    priceBasis,
    updatedAt: '',
    drawings: items,
});
const ids = (key: string) => local(key).drawings.map((d: { id: string }) => d.id);
const types = () => events.map((e) => e.type);
const until = () => {
    let open!: () => void;
    const promise = new Promise<void>((r) => (open = r));
    return { promise, open };
};
const onEvent = (e: Event) => events.push((e as CustomEvent<sync.SyncEvent>).detail);
const setVisibility = (state: 'hidden' | 'visible') => {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
};

/** Một lần mở trang trước đã đồng bộ xong `{ old: 1 }`; sau đó máy chủ có bản mới. */
const visitedBefore = async (next: unknown) => {
    server.set('workspace', { old: 1 });
    await start();
    await tick();
    sync.stop();
    events.length = 0;
    server.calls.length = 0;
    server.set('workspace', next, 2);
};

/** Kho có trần tổng số ký tự, như `localStorage` thật. */
const quota = (max: number) => {
    storage.refuse = (key, value) => {
        let used = key.length + value.length;
        for (const [k, v] of storage.data) if (k !== key) used += k.length + v.length;
        return used > max;
    };
};
const roomy = () => (storage.refuse = () => false);
/** Tài khoản lớn hơn kho: một bố cục và 30 mã có hình. */
const bigAccount = (owner: string) => {
    server.set('workspace', { owner }, 3);
    for (let i = 0; i < 30; i += 1) {
        const pad = 'x'.repeat(i < 20 ? 400 : 20);
        server.set('drawings', { ...drawings([line(`${owner}-${i}`)]), pad }, 1, `S${i}`);
    }
};
/** Các khoá đồng bộ đang có trên máy. */
const stored = () =>
    [...storage.data.keys()].filter((k) => k === WS || k === LISTS || k.startsWith('merix.draw'));
const backups = () => (local(LOCAL_BACKUP_KEY)?.entries ?? []) as BackupEntry[];
/** Việc chưa gửi đang cất cho một tài khoản, theo khoá. */
const kept = (userId = ME): Record<string, unknown> =>
    Object.fromEntries(
        Object.entries(local(keptKeyOf(userId))?.values ?? {}).map(([key, value]) => [
            key,
            JSON.parse(value as string),
        ]),
    );
const only = (type: sync.SyncEvent['type']) => events.filter((e) => e.type === type);
/** Mở lại trang cho một tài khoản, với máy chủ của tài khoản đó. */
const reopen = async (userId: number, its = new Server()) => {
    sync.stop();
    server = its;
    locks = serialLocks();
    events.length = 0;
    await start(userId);
    await tick(20_000);
    return its;
};

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-29T03:00:00Z'));
    storage = new MemoryStorage();
    server = new Server();
    locks = serialLocks();
    events = [];
    consumed = false;
    fetchAdjustments.mockReset();
    window.addEventListener(SYNC_EVENT, onEvent);
});
afterEach(() => {
    sync.stop();
    window.removeEventListener(SYNC_EVENT, onEvent);
    vi.useRealTimers();
});

describe('pull', () => {
    it('start applies server data, fires storage events and writes meta', async () => {
        server.set('workspace', { a: 1, b: 2 }, 3);
        server.set('drawings', drawings([line('d1')]), 2, 'FPT');
        server.setList('default', 0, ['FPT']);
        const seen: StorageEvent[] = [];
        const listen = (e: Event) => seen.push(e as StorageEvent);
        window.addEventListener('storage', listen);
        await start();
        window.removeEventListener('storage', listen);

        expect(local(WS)).toEqual({ a: 1, b: 2 });
        expect(ids(FPT)).toEqual(['d1']);
        expect(local(LISTS).lists[0].symbols).toEqual(['FPT']);
        expect(seen.map((e) => e.key).sort()).toEqual([FPT, LISTS, WS].sort());
        expect(seen.find((e) => e.key === WS)).toMatchObject({
            oldValue: null,
            newValue: storage.getItem(WS),
        });
        expect(meta()).toMatchObject({
            userId: ME,
            docs: { 'workspace/default': { v: 3 }, 'drawings/FPT': { v: 2 } },
            lists: { default: { v: 1 } },
        });
        await tick();
        expect(meta().lastSyncAt).toBe('2026-12-29T03:00:00.000Z');
        expect(sync.status()).toEqual({
            state: 'idle',
            dirty: 0,
            lastSyncAt: '2026-12-29T03:00:00.000Z',
        });
        expect(types()).toEqual(['synced']);
    });

    it('writes made by sync do not trigger a push', async () => {
        server.set('workspace', { a: 1 });
        server.setList('default', 0, ['FPT']);
        await start();
        await tick(60_000);
        expect(server.writes()).toEqual([]);
    });

    it('a storage listener that writes during the pull is still pushed', async () => {
        // `drawings/docs.ts` có thể gộp rồi ghi lại ngay trong bộ nghe `storage`.
        server.set('drawings', drawings([line('d1')]), 1, 'FPT');
        const listen = (e: Event) => {
            if ((e as StorageEvent).key === FPT) edit(FPT, drawings([line('d1'), line('d2')]));
        };
        window.addEventListener('storage', listen, { once: true });
        await start();
        await tick(1500);
        expect(server.docs.get('drawings/FPT')).toMatchObject({ version: 2 });
    });

    it('pulls again when the tab returns after more than 60 s', async () => {
        await start();
        await tick();
        server.set('workspace', { a: 9 });
        setVisibility('hidden');
        await tick(30_000);
        setVisibility('visible');
        await tick();
        expect(storage.getItem(WS)).toBeNull();
        setVisibility('hidden');
        await tick(60_001);
        setVisibility('visible');
        await tick();
        expect(local(WS)).toEqual({ a: 9 });
    });

    it('loads at most four documents at once', async () => {
        let open = 0;
        let peak = 0;
        for (const s of ['A', 'B', 'C', 'D', 'E', 'F']) server.set('drawings', {}, 1, s);
        server.after = async (call) => {
            if (!call.startsWith('get')) return;
            peak = Math.max(peak, (open += 1));
            await Promise.resolve();
            await Promise.resolve();
            open -= 1;
        };
        await start();
        expect(peak).toBe(4);
        expect(Object.keys(meta().docs)).toHaveLength(6);
    });

    it('a failed document download is retried and the device copy stays', async () => {
        await visitedBefore({ a: 2 });
        let down = true;
        server.before = (c) => (down && c.startsWith('get') ? fail(503) : null);
        await start();
        expect(local(WS)).toEqual({ old: 1 });
        down = false;
        await tick(5000);
        expect(local(WS)).toEqual({ a: 2 });
        expect(meta().docs['workspace/default']).toMatchObject({ v: 2 });
    });

    it('a 429 while downloading keeps what arrived, stops asking and waits retryAfter', async () => {
        const symbols = Array.from({ length: 12 }, (_, i) => `S${i}`);
        for (const s of symbols) server.set('drawings', { s }, 1, s);
        const gets = () => server.calls.filter((c) => c.startsWith('get')).length;
        let limited = true;
        server.before = (c) =>
            limited && c.startsWith('get') && gets() > 5
                ? fail(429, 'RATE_LIMITED', { retryAfter: 30 })
                : null;
        await start();
        await tick(29_999);
        expect(gets()).toBeLessThan(10);
        const kept = () => symbols.filter((s) => storage.getItem(`merix.drawings.${s}`)).length;
        expect(kept()).toBe(5);
        limited = false;
        await tick(1);
        expect(kept()).toBe(12);
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
    });

    it('a large first pull asks for 100 documents a minute, the layout first', async () => {
        for (let i = 0; i < 230; i += 1) server.set('drawings', { i }, 1, `S${i}`);
        server.set('workspace', { a: 1 });
        const gets = () => server.calls.filter((c) => c.startsWith('get')).length;
        await start();
        expect(gets()).toBe(100);
        expect(local(WS)).toEqual({ a: 1 });
        expect(stored()).toHaveLength(100);
        // Chưa nhận hết, nhưng không phải mất mạng.
        expect(sync.status().state).toBe('pending');
        // Lần sửa trong lúc chờ không làm lượt sau tới sớm.
        edit(WS, { a: 2 });
        await tick(59_999);
        expect(gets()).toBe(100);
        await tick(1);
        expect(gets()).toBe(200);
        expect(server.docs.get('workspace/default')).toMatchObject({ body: { a: 2 } });
        await tick(60_000);
        expect(gets()).toBe(231);
        expect(stored()).toHaveLength(231);
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
        expect(types()).toEqual(['synced']);
    });

    it('drafts come after the drawings, so that they never take their room', async () => {
        const idOf = (i: number) => `0b0c1d2e-0000-4000-8000-${String(i).padStart(12, '0')}`;
        for (let i = 0; i < 60; i += 1) {
            const id = idOf(i);
            server.set('customIndicators', { version: 1, id }, 1, id);
            server.set('drawings', { i }, 1, `S${i}`);
        }
        server.set('workspace', { a: 1 });
        await start();
        expect(local(WS)).toEqual({ a: 1 });
        expect(stored().filter((key) => key.startsWith('merix.drawings.'))).toHaveLength(60);
        const drafts = () => [...storage.data.keys()].filter((k) => k.startsWith(DRAFT_PREFIX));
        expect(drafts()).toHaveLength(39);
        await tick(60_000);
        expect(drafts()).toHaveLength(60);
    });

    it('one document without room does not keep the others away', async () => {
        for (let i = 0; i < 150; i += 1) server.set('drawings', { i }, 1, `S${i}`);
        server.set('drawings', { pad: 'x'.repeat(50_000) }, 1, 'S0');
        quota(45_000);
        await start();
        await tick(600_000);
        expect(stored()).toHaveLength(149);
        expect(server.calls.filter((c) => c.startsWith('get'))).toHaveLength(150);
        expect(only('storageFull')).toEqual([{ type: 'storageFull', keys: ['merix.drawings.S0'] }]);
    });

    it('documents of a newer version are not downloaded every minute', async () => {
        for (let i = 0; i < 230; i += 1) server.set('drawings', { version: 99, i }, 1, `S${i}`);
        await start();
        await tick(600_000);
        expect(server.calls.filter((c) => c.startsWith('get'))).toHaveLength(230);
        expect(only('newerVersion').at(-1)).toMatchObject({ keys: { length: 230 } });
        expect(only('storageFull')).toEqual([]);
        // Quay về thẻ thì xét lại từ đầu.
        await sync.pull();
        expect(server.calls.filter((c) => c.startsWith('get'))).toHaveLength(330);
    });

    it('a server that turns some downloads away does not make it start over with newer versions', async () => {
        for (let i = 0; i < 230; i += 1) server.set('drawings', { version: 99, i }, 1, `S${i}`);
        for (let i = 0; i < 60; i += 1) server.set('drawings', { i }, 1, `Z${i}`);
        let n = 0;
        const limited = () => (n += 1) % 60 === 0;
        server.before = (c) =>
            c.startsWith('get') && limited() ? fail(429, 'RATE', { retryAfter: 30 }) : null;
        await start();
        await tick(1_800_000);
        expect(stored()).toHaveLength(60);
        expect(server.calls.filter((c) => c.startsWith('get')).length).toBeLessThan(300);
    });

    it('drawings that cannot be merged now are kept, not downloaded again, and wait for nobody', async () => {
        fetchAdjustments.mockRejectedValue(new Error('down'));
        putMeta({});
        for (let i = 0; i < 120; i += 1) {
            server.set('drawings', drawings([line(`t${i}`)], '2026-01-01'), 1, `S${i}`);
            storage.setItem(
                `merix.drawings.S${i}`,
                JSON.stringify(drawings([line(`m${i}`)], '2025-01-01')),
            );
        }
        for (let i = 0; i < 50; i += 1) server.set('drawings', { i }, 1, `Z${i}`);
        const gets = () => server.calls.filter((c) => c.startsWith('get'));
        await start();
        await tick(1_200_000);
        expect(stored()).toHaveLength(170);
        expect(gets()).toHaveLength(170);
        // Máy khác đổi một mã trong lúc chờ: bản mới đó thì phải tải.
        server.set('drawings', drawings([line('t0'), line('later')], '2026-01-01'), 2, 'S0');
        fetchAdjustments.mockResolvedValue({ basis: '2026-01-01', items: [] });
        await tick(120_000);
        expect(gets()).toHaveLength(171);
        expect(ids('merix.drawings.S0')).toEqual(['t0', 'later', 'm0']);
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
    });

    it('a storage without room is asked to take each document once', async () => {
        for (let i = 0; i < 260; i += 1)
            server.set('drawings', drawings([line(`d${i}`)]), 1, `S${i}`);
        // Mã cuối có hình trên máy mà tài khoản chưa biết: phải gộp, nên phải được tải trong lượt đầu.
        putMeta({});
        storage.setItem('merix.drawings.S259', JSON.stringify(drawings([line('mine')])));
        storage.refuse = (key) => key.startsWith('merix.drawings.');
        await start();
        await tick(600_000);
        const gets = server.calls.filter((c) => c.startsWith('get'));
        expect(gets).toHaveLength(260);
        expect(new Set(gets).size).toBe(260);
        expect(gets.slice(0, 100)).toContain('get drawings/S259');
        expect(sync.status().state).toBe('pending');
        // Mỗi lượt có thêm tên; thông báo đang hiện gộp chúng lại.
        expect(types()).toEqual(['storageFull', 'storageFull', 'storageFull']);
        expect(ids('merix.drawings.S259')).toEqual(['mine']);
    });

    it('a storage too full for the marks too is not a reason to send and pull for ever', async () => {
        storage.setItem(FPT, JSON.stringify(drawings([line('d1')])));
        await start();
        await tick();
        server.set('drawings', drawings([line('d1'), line('theirs')]), 2, 'FPT');
        edit(FPT, drawings([line('d1'), line('mine')]));
        quota(0);
        await tick(600_000);
        const calls = server.calls.length;
        await tick(3_600_000);
        expect(server.calls).toHaveLength(calls);
        expect(sync.status()).toMatchObject({ state: 'pending', dirty: 1 });
        roomy();
        await sync.pull();
        expect(ids(FPT)).toEqual(['d1', 'theirs', 'mine']);
        await tick();
        expect(server.docs.get('drawings/FPT')!.version).toBe(3);
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
    });

    it('in such a storage a download that failed for now is still tried again', async () => {
        storage.setItem(FPT, JSON.stringify(drawings([line('d1')])));
        await start();
        await tick();
        server.set('drawings', drawings([line('d1'), line('theirs')]), 2, 'FPT');
        server.set('drawings', drawings([line('v1')]), 1, 'VNM');
        let down = true;
        server.before = (c) => (down && c === 'get drawings/VNM' ? fail(429, 'RATE') : null);
        edit(FPT, drawings([line('d1'), line('mine')]));
        quota(0);
        await tick(60_000);
        down = false;
        const failed = server.calls.length;
        await tick(600_000);
        const calls = server.calls.slice(failed);
        expect(calls.filter((c) => c === 'get drawings/VNM')).toHaveLength(1);
        await tick(3_600_000);
        expect(server.calls).toHaveLength(failed + calls.length);
    });

    it('an empty 2xx answer counts as a server error, not as data', async () => {
        await visitedBefore({ a: 2 });
        const empty = async () => ({ ok: true, data: null }) as never;
        const api = { ...server.api, getDoc: empty } as unknown as sync.SyncDeps['api'];
        await start(ME, { api });
        expect(local(WS)).toEqual({ old: 1 });
        expect(sync.status().state).toBe('offline');
    });

    it('a write that lands while the pull is downloading is not overwritten', async () => {
        storage.setItem(FPT, JSON.stringify(drawings([line('d1')])));
        server.set('drawings', drawings([line('d1')]), 1, 'FPT');
        await start();
        await tick();
        server.set('drawings', drawings([line('d1'), line('d2')]), 2, 'FPT');
        const gate = until();
        server.after = (c) => (c.startsWith('get') ? gate.promise : undefined);
        const pulling = sync.pull();
        await tick();
        edit(FPT, drawings([line('d1'), line('d3')]));
        gate.open();
        await pulling;
        expect(ids(FPT).sort()).toEqual(['d1', 'd2', 'd3']);
        expect(server.docs.get('drawings/FPT')).toMatchObject({ version: 3 });
    });

    it('storage without room for a server document keeps the device copy and retries', async () => {
        await visitedBefore({ a: 2 });
        storage.refuse = (key) => key === WS;
        await start();
        expect(local(WS)).toEqual({ old: 1 });
        storage.refuse = () => false;
        await sync.pull();
        expect(local(WS)).toEqual({ a: 2 });
    });

    it('a value that vanished without an announcement is restored, never deleted', async () => {
        server.set('workspace', { a: 1 });
        server.setList('default', 0, []);
        server.setList('w-1', 1, ['FPT']);
        await start();
        await tick();
        storage.removeItem(WS);
        storage.removeItem(LISTS);
        await sync.pull();
        await tick(20_000);
        expect(server.writes()).toEqual([]);
        expect(local(WS)).toEqual({ a: 1 });
        expect(local(LISTS).lists).toHaveLength(2);
    });

    it('an unsent value that vanished is restored too, without a DELETE or a busy loop', async () => {
        server.set('workspace', { a: 1 });
        server.setList('w-1', 1, ['FPT']);
        await start();
        await tick();
        edit(WS, { a: 2 });
        edit(LISTS, lists(list('default'), list('w-1', ['FPT', 'VNM'])));
        storage.removeItem(WS);
        storage.removeItem(LISTS);
        server.calls.length = 0;
        await tick(300_000);
        expect(server.calls.filter((c) => c.startsWith('delete'))).toEqual([]);
        expect(server.calls.filter((c) => c === 'sync')).toHaveLength(1);
        expect(local(WS)).toEqual({ a: 1 });
        expect(local(LISTS).lists[1].symbols).toEqual(['FPT']);
        expect(sync.status().dirty).toBe(0);
    });

    // `boot.ts` làm vậy khi chính người này đăng nhập lại ở thẻ khác.
    it('stopped by a clean-up elsewhere, then started again in place: the waiting edit goes', async () => {
        server.set('workspace', { a: 1 });
        await start();
        await tick();
        const old = storage.getItem(SYNC_META_KEY);
        sync.cleanupSignedOut({ storage });
        window.dispatchEvent(
            new StorageEvent('storage', { key: SYNC_META_KEY, oldValue: old, newValue: null }),
        );
        expect(sync.status().state).toBe('signedOut');
        edit('merix.shortcuts', { b: 2 });
        await tick(60_000);
        expect(server.writes()).toEqual([]);
        await start();
        await tick();
        expect(server.docs.get('shortcuts/default')).toMatchObject({ body: { b: 2 } });
        expect(local(WS)).toEqual({ a: 1 });
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
    });

    it('another tab of the same user joining first does not stop this one', async () => {
        server.set('workspace', { a: 1 });
        const gate = until();
        server.after = () => gate.promise;
        const starting = start(ME, { locks: null });
        await tick();
        putMeta({});
        gate.open();
        await starting;
        await tick();
        expect(local(WS)).toEqual({ a: 1 });
        expect(sync.status().state).toBe('idle');
    });

    it('an edit made while sync was not running is found and pushed', async () => {
        server.set('workspace', { a: 1 });
        await start();
        await tick();
        sync.stop();
        storage.setItem(WS, '{"a":2}'); // phiên hết hạn hay chunk đồng bộ chưa nạp: không ai nghe
        await start();
        await tick();
        expect(server.docs.get('workspace/default')).toMatchObject({ version: 2, body: { a: 2 } });
    });
});

describe('push', () => {
    it('a local write is pushed once after 1.5 s of quiet', async () => {
        await start();
        await tick();
        for (const a of [1, 2, 3]) {
            edit(WS, { a });
            await tick(500);
        }
        await tick(999);
        expect(server.writes()).toEqual([]);
        expect(sync.status()).toMatchObject({ state: 'pending', dirty: 1 });
        await tick(1);
        expect(server.writes()).toEqual(['put workspace/default@0']);
        expect(server.docs.get('workspace/default')?.body).toEqual({ a: 3 });
        expect(meta().docs['workspace/default']).toMatchObject({ v: 1 });
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
    });

    it('steady writing is pushed at least every 10 s', async () => {
        await start();
        await tick();
        for (let a = 0; a < 11; a += 1) {
            edit(WS, { a });
            await tick(1000);
        }
        expect(server.writes()).toHaveLength(1);
    });

    it('announced keys that are not synced are ignored', async () => {
        await start();
        await tick();
        for (const key of ['merix.indicatorRecents', 'merix.lastSymbol', 'merix-watchlist', 'x'])
            edit(key, { version: 1 });
        await tick(20_000);
        expect(server.writes()).toEqual([]);
        expect(sync.status().dirty).toBe(0);
    });

    it('writing the same content again does not push', async () => {
        server.set('workspace', { a: 1, b: 2 });
        await start();
        await tick();
        edit(WS, { b: 2, a: 1 });
        await tick(20_000);
        expect(server.writes()).toEqual([]);
    });

    it('a write during an in-flight push keeps the unit dirty and pushes again', async () => {
        await start();
        await tick();
        const gate = until();
        server.after = () => gate.promise;
        edit(WS, { a: 1 });
        await tick(1500);
        edit(WS, { a: 2 });
        gate.open();
        await tick();
        expect(meta().docs['workspace/default']).toMatchObject({ v: 1, dirty: true });
        await tick(1500);
        expect(server.writes()).toEqual(['put workspace/default@0', 'put workspace/default@1']);
        expect(server.docs.get('workspace/default')?.body).toEqual({ a: 2 });
        expect(sync.status().dirty).toBe(0);
    });

    it('a 409 pulls and resolves: server wins for workspace, drawings merge and push', async () => {
        server.set('workspace', { a: 1 });
        server.set('drawings', drawings([line('d1')]), 1, 'FPT');
        await start();
        await tick();
        server.set('workspace', { a: 'other' }, 2);
        server.set('drawings', drawings([line('d1'), line('d2')]), 2, 'FPT');
        edit(WS, { a: 'mine' });
        edit(FPT, drawings([line('d1'), line('d3')]));
        await tick(1500);
        expect(local(WS)).toEqual({ a: 'other' });
        expect(ids(FPT)).toEqual(['d1', 'd2', 'd3']);
        expect(server.docs.get('drawings/FPT')).toMatchObject({ version: 3 });
        expect(server.docs.get('workspace/default')).toMatchObject({ version: 2 });
        expect(events.filter((e) => e.type === 'conflict')).toEqual([
            { type: 'conflict', keys: [WS] },
        ]);
        expect(sync.status().dirty).toBe(0);
        expect(backups()).toMatchObject([{ key: WS, value: '{"a":"mine"}', owner: ME }]);
    });

    it('a workspace that cannot be copied first is not replaced, nor removed', async () => {
        for (const version of [2, null]) {
            storage.clear();
            server.set('workspace', { a: 1 });
            await reopen(ME, server);
            if (version) server.set('workspace', { a: 'other' }, version);
            else server.docs.clear();
            storage.refuse = (key) => key === LOCAL_BACKUP_KEY;
            edit(WS, { a: 'mine' });
            await tick(120_000);
            expect(local(WS)).toEqual({ a: 'mine' });
            expect(only('backupFailed')).toEqual([{ type: 'backupFailed', keys: [WS] }]);
            expect(sync.status()).toMatchObject({ state: 'pending', dirty: 1 });
            roomy();
            await sync.pull();
            expect(local(WS)).toEqual(version && { a: 'other' });
            expect(backups()).toMatchObject([{ key: WS, value: '{"a":"mine"}' }]);
            expect(only('conflict')).toEqual([{ type: 'conflict', keys: [WS] }]);
            expect(sync.status().dirty).toBe(0);
        }
    });

    it('an older workspace of another device keeps the watch list chosen here, and is pushed upgraded', async () => {
        const doc = (version: number, layout: string) => ({
            version,
            layout,
            sidebar: { collapsed: false, width: 354, page: 'watchlist' },
        });
        server.set('workspace', doc(4, 'single'));
        await start();
        await tick();
        server.set('workspace', doc(3, 'quad'), 2);
        edit(WS, doc(4, 'two'));
        await tick(1500);
        expect(local(WS)).toMatchObject(doc(4, 'quad'));
        await tick(1500);
        expect(server.docs.get('workspace/default')).toMatchObject({
            version: 3,
            body: doc(4, 'quad'),
        });
        expect(sync.status().dirty).toBe(0);
    });

    it('a merge that cannot be computed keeps the device copy and the dirty flag', async () => {
        server.set('drawings', drawings([line('d1')], 'T1'), 1, 'FPT');
        await start();
        await tick();
        server.set('drawings', drawings([line('d2')], 'T2'), 2, 'FPT');
        fetchAdjustments.mockRejectedValue(new Error('down'));
        edit(FPT, drawings([line('d1'), line('d3')], 'T1'));
        await tick(1500);
        expect(ids(FPT)).toEqual(['d1', 'd3']);
        expect(meta().docs['drawings/FPT']).toMatchObject({ dirty: true });
        expect(server.docs.get('drawings/FPT')).toMatchObject({ version: 2 });

        fetchAdjustments.mockResolvedValue({ basis: 'T2', items: [] });
        await tick(5000);
        expect(ids(FPT)).toEqual(['d2', 'd1', 'd3']);
        expect(server.docs.get('drawings/FPT')).toMatchObject({ version: 3 });
    });

    it('two flushes in parallel run one after the other under the lock and never send a stale version', async () => {
        await start();
        await tick();
        edit(WS, { a: 1 });
        const first = sync.flush();
        edit(WS, { a: 2 });
        const second = sync.flush();
        expect(await Promise.all([first, second])).toEqual([true, true]);
        expect(server.writes()).toEqual(['put workspace/default@0']);
        edit(WS, { a: 3 });
        await Promise.all([sync.flush(), sync.flush()]);
        expect(server.writes()).toEqual(['put workspace/default@0', 'put workspace/default@1']);
    });

    it('runs one round at a time even without Web Locks', async () => {
        await start(ME, { locks: null });
        await tick();
        edit(WS, { a: 1 });
        await Promise.all([sync.flush(), sync.flush()]);
        expect(server.writes()).toEqual(['put workspace/default@0']);
    });

    it('a 401 retries once then stops and keeps changes dirty', async () => {
        await start();
        await tick();
        server.before = () => fail(401, 'UNAUTHORIZED');
        edit(WS, { a: 1 });
        await tick(1500);
        expect(server.writes()).toHaveLength(1);
        await tick(500);
        expect(server.writes()).toHaveLength(2);
        expect(types().at(-1)).toBe('signedOut');
        await tick(300_000);
        expect(server.writes()).toHaveLength(2);
        expect(sync.status()).toMatchObject({ state: 'signedOut', dirty: 1 });
        // Sửa tiếp sau khi hết phiên vẫn được đánh dấu.
        edit('merix.shortcuts', { version: 1 });
        expect(sync.status().dirty).toBe(2);
        window.dispatchEvent(new Event('pagehide'));
        await tick(20_000);
        expect(server.writes()).toHaveLength(2);
    });

    it('a 401 clears nothing, and sync resumes when the user returns signed in again', async () => {
        server.set('workspace', { a: 1 });
        await start();
        await tick();
        const back = async () => {
            setVisibility('hidden');
            await tick(1000);
            setVisibility('visible');
            await tick(1000);
        };
        const before = new Map(storage.data);
        server.before = () => fail(401, 'UNAUTHORIZED');
        const pulling = sync.pull();
        await tick(500);
        await pulling;
        expect(storage.data).toEqual(before);

        edit(WS, { a: 2 });
        await back();
        expect(local(WS)).toEqual({ a: 2 });
        expect(meta().docs['workspace/default']).toMatchObject({ v: 1, dirty: true });
        expect(types().filter((t) => t === 'signedOut')).toHaveLength(1);

        server.before = () => null;
        await back();
        expect(server.docs.get('workspace/default')).toMatchObject({ version: 2, body: { a: 2 } });
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
        // Hẹn đẩy chạy lại bình thường.
        edit(WS, { a: 3 });
        await tick(1500);
        expect(server.docs.get('workspace/default')?.version).toBe(3);
    });

    it('a 401 in the middle of a download applies nothing', async () => {
        await visitedBefore({ a: 2 });
        const before = new Map(storage.data);
        server.set('drawings', drawings([line('d1')]), 1, 'FPT');
        server.before = (c) => (c.startsWith('get workspace') ? fail(401, 'UNAUTHORIZED') : null);
        const starting = start();
        await tick(500);
        await starting;
        expect(storage.data).toEqual(before);
    });

    it('a lock request that fails is retried', async () => {
        let broken = false;
        const working = locks;
        const flaky = {
            request: (name: string, fn: () => Promise<unknown>) =>
                broken
                    ? Promise.reject(new DOMException('gone', 'InvalidStateError'))
                    : working.request(name, fn),
        } as unknown as LockManager;
        await start(ME, { locks: flaky });
        await tick();
        broken = true;
        edit(WS, { a: 1 });
        await tick(1500);
        expect(server.writes()).toEqual([]);
        expect(sync.status()).toMatchObject({ state: 'offline', dirty: 1 });
        broken = false;
        await tick(5000);
        expect(server.docs.has('workspace/default')).toBe(true);
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
    });

    it('a local change of a drawing that the server copy replaces is reported', async () => {
        server.set('drawings', drawings([line('d1', 1), line('d2', 1)]), 1, 'FPT');
        await start();
        await tick();
        server.set('drawings', drawings([line('d1', 5), line('d2', 1)]), 2, 'FPT');
        edit(FPT, drawings([line('d1', 9), line('d2', 1), line('d3', 1)]));
        await tick(1500);
        expect(local(FPT).drawings[0].anchors[0].price).toBe(5);
        expect(ids(FPT)).toEqual(['d1', 'd2', 'd3']);
        expect(events).toContainEqual({ type: 'conflict', keys: [FPT] });
    });

    it('a drawing deleted here that the server copy brings back is reported', async () => {
        const [d1, d2, d3] = [line('d1'), line('d2'), line('d3')];
        server.set('drawings', drawings([d1, d2]), 1, 'FPT');
        await start();
        await tick();
        server.set('drawings', drawings([d1, d2, d3]), 2, 'FPT');
        edit(FPT, drawings([d1]));
        await tick(1500);
        expect(ids(FPT)).toEqual(['d1', 'd2', 'd3']);
        expect(only('conflict')).toEqual([{ type: 'conflict', keys: [FPT] }]);

        // Bản vừa đẩy cũng là gốc để so; hình chỉ thêm ở hai bên thì không phải xung đột.
        edit(FPT, drawings([d1, d2, d3, line('d4')]));
        await tick(1500);
        events.length = 0;
        server.set('drawings', drawings([d1, d2, d3, line('d4'), line('d6')]), 4, 'FPT');
        edit(FPT, drawings([d1, d2, d3, line('d4'), line('d5')]));
        await tick(1500);
        expect(types()).not.toContain('conflict');
        server.set('drawings', drawings([d1, d2, d3, line('d4')]), 6, 'FPT');
        edit(FPT, null);
        await tick(1500);
        expect(ids(FPT)).toEqual(['d1', 'd2', 'd3', 'd4']);
        expect(only('conflict')).toEqual([{ type: 'conflict', keys: [FPT] }]);
    });

    it('a drawing deleted on another device does not come back silently', async () => {
        server.set('drawings', drawings([line('d1'), line('d2')]), 1, 'FPT');
        await start();
        await tick();
        server.set('drawings', drawings([line('d2')]), 2, 'FPT');
        edit(FPT, drawings([line('d1'), line('d2'), line('d5')]));
        await tick(5000);
        expect(only('conflict')).toEqual([{ type: 'conflict', keys: [FPT] }]);

        // Kể cả khi máy kia đã xoá cả tài liệu.
        events.length = 0;
        server.docs.delete('drawings/FPT');
        edit(FPT, drawings([line('d2'), line('d5'), line('d6')]));
        await tick(5000);
        expect(only('conflict')).toEqual([{ type: 'conflict', keys: [FPT] }]);
        await tick(60_000);
        expect(only('conflict')).toHaveLength(1);

        // Hình mới vẽ ở máy này, máy chủ chưa từng có, thì không phải xung đột.
        events.length = 0;
        server.set('drawings', drawings([line('d2'), line('d5'), line('d6')]), 9, 'FPT');
        edit(FPT, drawings([line('d2'), line('d5'), line('d6'), line('d7')]));
        await tick(5000);
        expect(ids(FPT)).toEqual(['d2', 'd5', 'd6', 'd7']);
        expect(only('conflict')).toEqual([]);
    });

    it('a server drawing document that cannot be read replaces the device copy only after a backup', async () => {
        const mine = drawings([line('d1'), line('new')]);
        const seed = async () => {
            server.set('drawings', drawings([line('d1')]), 1, 'FPT');
            await start();
            await tick();
            server.set('drawings', { broken: 1 }, 2, 'FPT');
            edit(FPT, mine);
            await tick(1500);
        };
        await seed();
        expect(local(FPT)).toEqual({ broken: 1 });
        expect(backups()).toMatchObject([{ key: FPT, value: JSON.stringify(mine) }]);
        expect(only('conflict')).toEqual([{ type: 'conflict', keys: [FPT] }]);

        sync.stop();
        storage.clear();
        events.length = 0;
        storage.refuse = (key) => key === LOCAL_BACKUP_KEY;
        await seed();
        await tick(300_000);
        expect(local(FPT)).toEqual(mine);
        expect(only('backupFailed')).toEqual([{ type: 'backupFailed', keys: [FPT] }]);
        expect(sync.status()).toMatchObject({ state: 'pending', dirty: 1 });
        expect(server.docs.get('drawings/FPT')?.version).toBe(2);
    });

    it('a server copy from a newer client leaves both sides untouched until it can be read', async () => {
        server.set('drawings', drawings([line('d1')]), 1, 'FPT');
        server.set('workspace', { version: 4 });
        await start();
        await tick();
        events.length = 0;
        server.calls.length = 0;
        const newer = { version: 2, symbol: 'FPT', shapes: [] };
        server.set('drawings', newer, 2, 'FPT');
        server.set('workspace', { version: 5 }, 2);
        server.set('shortcuts', { version: 2 }, 1);
        edit(FPT, drawings([line('d1'), line('new')]));
        await tick(300_000);
        await sync.pull();
        expect(ids(FPT)).toEqual(['d1', 'new']);
        expect(local(WS)).toEqual({ version: 4 });
        expect(storage.getItem('merix.shortcuts')).toBeNull();
        expect(events).toEqual([
            { type: 'newerVersion', keys: ['merix.shortcuts', FPT, WS].sort() },
        ]);
        // Sửa tiếp thì ở lại máy, kể cả với bản trên máy vốn chưa đổi.
        edit(WS, { version: 4, mine: 1 });
        edit(FPT, drawings([line('d1'), line('new'), line('new2')]));
        const sent = server.writes().length;
        await tick(300_000);
        expect(server.writes()).toHaveLength(sent);
        expect(server.docs.get('drawings/FPT')).toMatchObject({ version: 2, body: newer });
        expect(server.docs.get('workspace/default')).toMatchObject({ version: 2 });
        expect(sync.status()).toMatchObject({ state: 'pending', dirty: 2 });
        expect(await sync.signOut()).toBe(false);

        server.set('drawings', drawings([line('d1'), line('d7')]), 3, 'FPT');
        await reopen(ME, server);
        expect(ids(FPT)).toEqual(['d1', 'd7', 'new', 'new2']);
        expect(server.docs.get('drawings/FPT')?.version).toBe(4);
    });

    it('an answer older than what the device already knows changes nothing', async () => {
        server.set('workspace', { a: 1 }, 5);
        await start();
        await tick();
        const gate = until();
        server.after = (c) => (c.includes('keepalive') ? gate.promise : undefined);
        edit(WS, { a: 2 });
        const leaving = sync.flush({ keepalive: true });
        await tick(1500); // 409, rồi nhận ra bản 6 là của chính máy này
        edit(WS, { a: 3 });
        await tick(1500);
        expect(meta().docs['workspace/default']).toMatchObject({ v: 7 });
        edit(WS, { a: 2 });
        gate.open();
        await leaving;
        expect(meta().docs['workspace/default']).toMatchObject({ v: 7, dirty: true });
        await tick(1500);
        expect(server.docs.get('workspace/default')).toMatchObject({ version: 8, body: { a: 2 } });
        expect(types()).not.toContain('conflict');
    });

    it('a single 401 is recovered by the retry', async () => {
        let first = true;
        server.before = () => (first ? ((first = false), fail(401)) : null);
        server.set('workspace', { a: 1 });
        const started = start();
        await tick(500);
        await started;
        expect(local(WS)).toEqual({ a: 1 });
    });

    it('DOCUMENT_TOO_LARGE marks the unit and waits for the next change', async () => {
        await start();
        await tick();
        server.before = (c) => (c.startsWith('put') ? fail(400, 'DOCUMENT_TOO_LARGE') : null);
        edit(WS, { a: 1 });
        await tick(300_000);
        expect(server.writes()).toHaveLength(1);
        expect(meta().docs['workspace/default']).toMatchObject({ dirty: true, error: 'tooLarge' });
        expect(events).toContainEqual({ type: 'tooLarge', key: WS });
        await sync.pull();
        expect(server.writes()).toHaveLength(1);
        server.before = () => null;
        edit(WS, { a: 2 });
        await tick(1500);
        expect(meta().docs['workspace/default']).toMatchObject({ v: 1 });
        expect(sync.status().dirty).toBe(0);
    });

    it('an account that is full is not told that one document is too large', async () => {
        await start();
        await tick();
        server.before = (c) => (c.startsWith('put') ? fail(413, 'STORAGE_FULL') : null);
        edit(WS, { a: 1 });
        await tick(20_000);
        expect(only('tooLarge')).toEqual([]);
        expect(only('rejected')).toEqual([{ type: 'rejected', key: WS, code: 'STORAGE_FULL' }]);
        expect(local(WS)).toEqual({ a: 1 });
        expect(sync.status()).toMatchObject({ state: 'pending', dirty: 1 });
        server.before = () => null;
        edit(WS, { a: 2 });
        await tick(1500);
        expect(server.docs.get('workspace/default')?.body).toEqual({ a: 2 });
    });

    it('a full account is asked once, then one document per start until there is room', async () => {
        await start();
        await tick();
        let isFull = true;
        const full = (c: string) =>
            isFull && c.startsWith('put') && !c.startsWith('put list')
                ? fail(413, 'STORAGE_FULL')
                : null;
        server.before = full;
        edit(FPT, drawings([line('d1')]));
        edit(WS, { pad: 'x'.repeat(500) });
        edit('merix.shortcuts', { a: 1 });
        edit(LISTS, lists(list('default', ['FPT'])));
        await tick(120_000);
        const docPuts = () =>
            server.writes().filter((c) => c.startsWith('put') && !c.startsWith('put list'));
        expect(docPuts()).toHaveLength(1);
        expect(only('rejected')).toEqual([{ type: 'rejected', key: FPT, code: 'STORAGE_FULL' }]);
        // Trần chỉ tính tài liệu, danh mục vẫn đi lên.
        expect(server.lists.get('default')?.symbols).toEqual(['FPT']);
        expect(sync.status()).toMatchObject({ state: 'pending', dirty: 3 });

        // Trang mới, tài khoản vẫn đầy: đúng một lần thử, bản nhỏ nhất, và không báo lại.
        await reopen(ME, server);
        await tick(120_000);
        expect(docPuts().slice(1)).toEqual(['put shortcuts/default@0']);
        expect(only('rejected')).toEqual([]);

        // Có chỗ rồi thì lần thử đó thông, và mọi bản còn lại đi theo.
        isFull = false;
        await reopen(ME, server);
        expect([...server.docs.keys()].sort()).toEqual([
            'drawings/FPT',
            'shortcuts/default',
            'workspace/default',
        ]);
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
    });

    it('deleting a document lets the others try again at once', async () => {
        server.set('shortcuts', { a: 1 });
        await start();
        await tick();
        server.before = (c) =>
            c.startsWith('put') && server.docs.has('shortcuts/default')
                ? fail(413, 'STORAGE_FULL')
                : null;
        edit(WS, { a: 1 });
        await tick(5000);
        expect(server.docs.has('workspace/default')).toBe(false);
        edit('merix.shortcuts', null);
        await tick(10_000);
        expect(server.docs.get('workspace/default')?.body).toEqual({ a: 1 });
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
    });

    it('any other 4xx marks the unit rejected until its value changes', async () => {
        await start();
        await tick();
        server.before = (c) => (c.includes('list w-1') ? fail(400, 'TOO_MANY_LISTS') : null);
        edit(LISTS, lists(list('default'), list('w-1', ['FPT'])));
        edit(WS, { a: 1 });
        await tick(300_000);
        await sync.pull();
        // Đơn vị bị từ chối không chặn các đơn vị khác, và không được gửi lại.
        expect(server.writes().filter((c) => c.includes('w-1'))).toHaveLength(1);
        expect(server.docs.has('workspace/default')).toBe(true);
        expect(events).toContainEqual({ type: 'rejected', key: LISTS, code: 'TOO_MANY_LISTS' });
        expect(meta().lists['w-1']).toMatchObject({ dirty: true, error: 'rejected' });
        expect(local(LISTS).lists).toHaveLength(2);
        server.before = () => null;
        edit(LISTS, lists(list('default'), list('w-1', ['VNM'])));
        await tick(1500);
        expect(server.lists.get('w-1')?.symbols).toEqual(['VNM']);
    });

    it('a stored value that is not a JSON object is rejected without a request', async () => {
        await start();
        await tick();
        edit(WS, [1]);
        await tick(1500);
        expect(server.writes()).toEqual([]);
        expect(meta().docs['workspace/default']).toMatchObject({ dirty: true, error: 'rejected' });
    });

    it('network errors back off 5, 15, 60 s', async () => {
        await start();
        await tick();
        server.before = () => fail(0, 'NETWORK');
        edit(WS, { a: 1 });
        await tick(1500);
        for (const wait of [5000, 15_000, 60_000, 60_000]) {
            const sent = server.writes().length;
            await tick(wait - 1);
            expect(server.writes()).toHaveLength(sent);
            await tick(1);
            expect(server.writes()).toHaveLength(sent + 1);
        }
        expect(sync.status().state).toBe('offline');
        expect(types().filter((t) => t === 'offline')).toHaveLength(1);
        server.before = () => null;
        await tick(60_000);
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
    });

    it('a 429 backs off like a network error and honours retryAfter', async () => {
        await start();
        await tick();
        server.before = () => fail(429, 'RATE_LIMITED', { retryAfter: 40 });
        edit(WS, { a: 1 });
        await tick(1500);
        expect(meta().docs['workspace/default']).not.toHaveProperty('error');
        server.before = () => null;
        await tick(39_999);
        expect(server.writes()).toHaveLength(1);
        await tick(1);
        expect(server.docs.has('workspace/default')).toBe(true);
        expect(types()).not.toContain('rejected');
    });

    it('waits at most one hour, whatever retryAfter says', async () => {
        await start();
        await tick();
        // Quá 2^31 ms thì hẹn giờ của trình duyệt chạy ngay.
        server.before = () => fail(429, 'RATE_LIMITED', { retryAfter: 3_000_000 });
        edit(WS, { a: 1 });
        await tick(1500);
        server.before = () => null;
        await tick(3_599_999);
        expect(server.writes()).toHaveLength(1);
        await tick(1);
        expect(server.docs.has('workspace/default')).toBe(true);
    });

    it('an announced removal deletes the document, and a 404 answer means done', async () => {
        server.set('workspace', { a: 1 });
        server.set('shortcuts', { a: 1 });
        await start();
        await tick();
        server.docs.delete('shortcuts/default');
        edit(WS, null);
        edit('merix.shortcuts', null);
        await tick(1500);
        expect(server.writes().sort()).toEqual([
            'delete shortcuts/default@1',
            'delete workspace/default@1',
        ]);
        expect(meta().docs).toEqual({});
        expect(sync.status().dirty).toBe(0);
    });

    it('a push whose answer was lost is recognised, and the edit after it survives', async () => {
        server.set('workspace', { a: 1 });
        await start();
        await tick();
        // Máy chủ đã ghi { a: 2 } nhưng trang đóng trước khi nhận câu trả lời.
        server.after = (c) => (c.startsWith('put') ? new Promise(() => {}) : undefined);
        edit(WS, { a: 2 });
        await tick(1500);
        sync.stop();
        server.after = () => {};
        locks = serialLocks();
        edit(WS, { a: 3 });
        await start();
        await tick();
        expect(local(WS)).toEqual({ a: 3 });
        expect(server.docs.get('workspace/default')).toMatchObject({ version: 3, body: { a: 3 } });
        expect(types()).not.toContain('conflict');
    });

    it('a server copy equal to the device copy is adopted without a conflict', async () => {
        server.set('workspace', { a: 1 });
        await start();
        await tick();
        consumed = true;
        server.set('workspace', { a: 2, b: 1 }, 2);
        edit(WS, { b: 1, a: 2 });
        await tick(1500);
        expect(meta().docs['workspace/default']).toMatchObject({ v: 2 });
        expect(server.docs.get('workspace/default')?.version).toBe(2);
        expect(sync.status().dirty).toBe(0);
        expect(types()).not.toContain('conflict');
        expect(types()).not.toContain('late');
    });

    it('watchlist edits push only the changed list; a removed list is deleted', async () => {
        server.setList('default', 0, ['FPT']);
        server.setList('w-1', 1, ['VNM']);
        server.setList('w-2', 2, ['VCB']);
        await start();
        await tick();
        edit(LISTS, lists(list('default', ['FPT']), list('w-1', ['VNM', 'HPG'])));
        await tick(1500);
        expect(server.writes().sort()).toEqual(['delete list w-2@1', 'put list w-1@1']);
        expect(server.lists.get('w-1')?.symbols).toEqual(['VNM', 'HPG']);
        expect(Object.keys(meta().lists)).toEqual(['default', 'w-1']);
        expect(sync.status().dirty).toBe(0);
    });

    it('deleting, adding or moving a list pushes only the lists that must move', async () => {
        const ids = ['default', 'w-1', 'w-2', 'w-3'];
        ids.forEach((id, i) => server.setList(id, i, []));
        await start();
        await tick();
        const save = async (...order: string[]) => {
            server.calls.length = 0;
            edit(LISTS, lists(...order.map((id) => list(id))));
            await tick(1500);
            return server.writes().sort();
        };
        expect(await save('default', 'w-2', 'w-3')).toEqual(['delete list w-1@1']);
        expect(await save('default', 'w-2', 'w-3', 'w-4')).toEqual(['put list w-4@0']);
        expect(await save('default', 'w-3', 'w-4', 'w-2')).toEqual(['put list w-2@1']);
        expect(sync.status().dirty).toBe(0);
        // Máy khác thấy đúng thứ tự đó, và không đẩy lại gì.
        storage.clear();
        await reopen(ME, server);
        expect(local(LISTS).lists.map((l: NamedWatchlist) => l.id)).toEqual([
            'default',
            'w-3',
            'w-4',
            'w-2',
        ]);
        expect(server.writes()).toEqual(['put list w-2@1']);
    });

    it('a list changed on two devices is merged; its own lost push is no conflict', async () => {
        server.setList('default', 0, ['FPT']);
        await start();
        await tick();
        const mine = list('default', ['FPT', 'VNM']);
        edit(LISTS, lists(mine));
        const m = meta();
        m.lists.default!.sent = [listDigest(mine, 0)];
        storage.setItem(SYNC_META_KEY, JSON.stringify(m));
        server.setList('default', 0, ['FPT', 'VNM'], 2); // lượt đẩy cũ đã tới nơi
        edit(LISTS, lists(list('default', ['FPT', 'VNM', 'HPG'])));
        await tick(1500);
        expect(server.lists.get('default')).toMatchObject({
            version: 3,
            symbols: ['FPT', 'VNM', 'HPG'],
        });
        expect(types()).not.toContain('conflict');

        // Kia bỏ VNM và thêm VCB; đây bỏ HPG và thêm SSI, qua hai lần sửa.
        server.setList('default', 0, ['FPT', 'HPG', 'VCB'], 4);
        const before = lists(list('default', ['FPT', 'VNM', 'SSI']));
        edit(LISTS, lists(list('default', ['FPT', 'VNM'])));
        edit(LISTS, before);
        await tick(1500);
        expect(local(LISTS).lists[0].symbols).toEqual(['FPT', 'VCB', 'SSI']);
        expect(server.lists.get('default')).toMatchObject({
            version: 5,
            symbols: ['FPT', 'VCB', 'SSI'],
        });
        expect(types()).not.toContain('conflict');
        expect(backups()).toMatchObject([{ key: LISTS, value: JSON.stringify(before), owner: ME }]);
        expect(meta().lists.default).toEqual({
            v: 5,
            digest: listDigest(list('default', ['FPT', 'VCB', 'SSI']), 0),
        });
    });

    it('a list edited while its push is on the way merges against what was pushed', async () => {
        server.setList('default', 0, ['FPT']);
        await start();
        await tick();
        const gate = until();
        server.after = (call) => (call === 'put list default@1' ? gate.promise : undefined);
        edit(LISTS, lists(list('default', ['FPT', 'VNM'])));
        await tick(1500);
        edit(LISTS, lists(list('default', ['FPT', 'HPG'])));
        server.setList('default', 0, ['FPT', 'VNM', 'VCB'], 3);
        gate.open();
        await tick(20_000);
        // VNM đã có ở lần đẩy trước rồi bị bỏ ở đây: không được sống lại.
        expect(server.lists.get('default')?.symbols).toEqual(['FPT', 'VCB', 'HPG']);
        expect(sync.status().dirty).toBe(0);
    });

    it('a renamed list that was changed elsewhere takes the server name, with a notice', async () => {
        server.setList('w-1', 1, ['FPT']);
        await start();
        await tick();
        server.setList('w-1', 1, ['FPT', 'VCB'], 2);
        const mine = lists(list('default'), { ...list('w-1', ['FPT']), name: 'Mine' });
        edit(LISTS, mine);
        await tick(1500);
        expect(local(LISTS).lists[1]).toMatchObject({ name: 'w-1', symbols: ['FPT', 'VCB'] });
        expect(only('conflict')).toEqual([{ type: 'conflict', keys: [LISTS] }]);
        expect(backups()).toMatchObject([{ key: LISTS, value: JSON.stringify(mine) }]);
    });

    it('lists that cannot be copied first stay, still as unsent work of this account', async () => {
        server.setList('default', 0, ['FPT']);
        await start();
        await tick();
        server.setList('default', 0, ['VCB'], 2);
        storage.refuse = (key) => key === LOCAL_BACKUP_KEY;
        edit(LISTS, lists(list('default', ['FPT', 'HPG'])));
        await tick(300_000);
        expect(local(LISTS).lists[0].symbols).toEqual(['FPT', 'HPG']);
        expect(only('backupFailed')).toEqual([{ type: 'backupFailed', keys: [LISTS] }]);
        expect(meta().unsaved).toBeUndefined();
        expect(sync.status().dirty).toBe(1);
        roomy();
        await sync.pull();
        await tick(1500);
        expect(server.lists.get('default')?.symbols).toEqual(['VCB', 'HPG']);
    });
});

describe('page hide', () => {
    it('sends small units at once with keepalive and leaves large ones for the next visit', async () => {
        await start();
        await tick();
        edit(WS, { a: 1 });
        edit(FPT, { ...drawings([]), pad: 'x'.repeat(70_000) });
        window.dispatchEvent(new Event('pagehide'));
        // Gửi ngay trong bộ nghe: trang đang đóng nên không chờ được khoá.
        expect(server.writes()).toEqual(['put workspace/default@0 keepalive']);
        expect(meta().docs['drawings/FPT']).toMatchObject({ dirty: true });
        await tick();
        expect(meta().docs['workspace/default']).not.toHaveProperty('dirty');

        sync.stop();
        await start();
        await tick();
        expect(server.docs.has('drawings/FPT')).toBe(true);
        expect(sync.status().dirty).toBe(0);
    });

    it('a write announced after pagehide goes out at once, and only that one', async () => {
        await start();
        await tick();
        edit(WS, { a: 'ệ'.repeat(15_000) });
        window.dispatchEvent(new Event('pagehide'));
        // `drawings/bind.ts` ghi trong bộ nghe `pagehide` của nó, chạy sau bộ nghe của đồng bộ.
        edit(FPT, drawings([line('d1')]));
        // Trần của trình duyệt tính chung mọi request còn đang bay: 45.000 byte nữa thì không vừa.
        edit('merix.shortcuts', { a: 'ệ'.repeat(15_000) });
        expect(server.writes()).toEqual([
            'put workspace/default@0 keepalive',
            'put drawings/FPT@0 keepalive',
        ]);
        await tick();
        expect(sync.status().dirty).toBe(1);

        // Trang sống lại từ bfcache: về nhịp đẩy thường.
        window.dispatchEvent(new Event('pageshow'));
        edit(FPT, drawings([line('d1'), line('d2')]));
        expect(server.writes()).toHaveLength(2);
        await tick(1500);
        expect(server.writes().slice(2).sort()).toEqual([
            'put drawings/FPT@1',
            'put shortcuts/default@0',
        ]);
    });

    it('an empty 2xx answer keeps the unit dirty', async () => {
        const putDoc = async () => ({ ok: true, data: null }) as never;
        const api = { ...server.api, putDoc } as unknown as sync.SyncDeps['api'];
        await start(ME, { api });
        await tick();
        edit(WS, { a: 1 });
        expect(await sync.flush({ keepalive: true })).toBe(false);
        expect(meta().docs['workspace/default']).toMatchObject({ v: 0, dirty: true });
        expect(sync.status().state).toBe('offline');
    });

    it('keeps the total of all keepalive bodies under the limit, counted in bytes', async () => {
        await start();
        await tick();
        // 15.000 chữ "ệ" là 45.000 byte: từng cái vừa, hai cái thì không.
        edit(WS, { a: 'ệ'.repeat(15_000) });
        edit('merix.shortcuts', { a: 'ệ'.repeat(15_000) });
        window.dispatchEvent(new Event('pagehide'));
        expect(server.writes()).toHaveLength(1);
        expect(sync.status().dirty).toBe(2);
    });
});

describe('first sign-in', () => {
    it('adds to an existing backup, never overwrites an entry and skips identical values', async () => {
        storage.setItem(WS, '{"mine":1}');
        storage.setItem('merix.shortcuts', '{"mine":2}');
        server.set('workspace', { a: 1 });
        server.set('shortcuts', { a: 2 });
        const old = [
            { key: WS, value: 'older', savedAt: 'then' },
            { key: 'merix.shortcuts', value: '{"mine":2}', savedAt: 'then' },
        ];
        storage.setItem(LOCAL_BACKUP_KEY, JSON.stringify({ version: 1, entries: old }));
        await start();
        expect(local(LOCAL_BACKUP_KEY)).toEqual({
            version: 1,
            entries: [
                ...old,
                { key: WS, value: '{"mine":1}', savedAt: '2026-12-29T03:00:00.000Z' },
            ],
        });
        expect(local(WS)).toEqual({ a: 1 });
    });

    it('work done while signed out is backed up at every later sign-in', async () => {
        const rounds = ['first', 'second', 'third'];
        server.set('drawings', drawings([line('srv')]), 1, 'FPT');
        server.setList('default', 0, ['FPT']);
        for (const name of rounds) {
            storage.setItem(FPT, JSON.stringify(drawings([line(name)])));
            storage.setItem(LISTS, JSON.stringify(lists(list('default', [name.toUpperCase()]))));
            await start();
            await tick();
            expect(ids(FPT)).toEqual(['srv']);
            expect(await sync.signOut()).toBe(true);
        }
        for (const key of [FPT, LISTS])
            expect(backups().filter((e) => e.key === key)).toHaveLength(3);
    });

    it('a value equal to the server copy needs no backup', async () => {
        storage.setItem(WS, '{"b":1,"a":1}');
        server.set('workspace', { a: 1, b: 1 });
        await start();
        await tick();
        expect(storage.getItem(LOCAL_BACKUP_KEY)).toBeNull();
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
    });

    it('an unreadable existing backup is left alone, reported, and nothing is replaced', async () => {
        storage.setItem(WS, '{"mine":1}');
        storage.setItem(LOCAL_BACKUP_KEY, '{');
        server.set('workspace', { a: 1 });
        await start();
        expect(storage.getItem(LOCAL_BACKUP_KEY)).toBe('{');
        expect(events).toContainEqual({ type: 'backupFailed', keys: [WS] });
        expect(local(WS)).toEqual({ mine: 1 });
    });

    it('unsent work under corrupt marks is backed up before the server copy replaces it', async () => {
        server.set('workspace', { a: 1 });
        for (const [marks, owner] of [
            ['{bad', undefined],
            ['{"version":9,"userId":7}', ME],
        ] as const) {
            storage.clear();
            storage.setItem(WS, '{"mine":"unsent"}');
            storage.setItem(SYNC_META_KEY, marks);
            await reopen(ME, server);
            expect(local(WS)).toEqual({ a: 1 });
            expect(backups()).toMatchObject([{ key: WS, value: '{"mine":"unsent"}' }]);
            expect(backups()[0]!.owner).toBe(owner);
        }
    });

    it('data under marks that name nobody goes to the backup, not into the account', async () => {
        storage.setItem(WS, '{"whose":1}');
        storage.setItem(SYNC_META_KEY, '{bad');
        consumed = true;
        await start();
        await tick(20_000);
        expect(server.docs.size).toBe(0);
        expect(storage.getItem(WS)).toBeNull();
        expect(backups()).toMatchObject([{ key: WS, value: '{"whose":1}' }]);
        expect(backups()[0]!.owner).toBeUndefined();
        // Trang còn giữ dữ liệu đó trong bộ nhớ.
        edit(WS, { whose: 1, edited: 1 });
        expect(only('dropped')).toEqual([{ type: 'dropped', keys: [WS] }]);
        expect(storage.getItem(WS)).toBeNull();
    });

    it('such data stays untouched, and nothing is synced, while it cannot be backed up', async () => {
        storage.setItem(WS, '{"whose":1}');
        storage.setItem(SYNC_META_KEY, '{bad');
        storage.refuse = (key) => key === LOCAL_BACKUP_KEY;
        await start();
        await tick(20_000);
        expect(server.docs.size).toBe(0);
        expect(local(WS)).toEqual({ whose: 1 });
        expect(only('backupFailed')).toEqual([{ type: 'backupFailed', keys: [WS] }]);
        roomy();
        await sync.pull();
        expect(storage.getItem(WS)).toBeNull();
        expect(backups()).toHaveLength(1);
        expect(meta().userId).toBe(ME);
    });

    it('an edit made over such data before the first pull is the user’s, the rest is not', async () => {
        storage.setItem(WS, '{"whose":1}');
        storage.setItem(SYNC_META_KEY, '{bad');
        server.before = () => fail(0, 'NETWORK');
        await start();
        edit(FPT, drawings([line('mine')]));
        server.before = () => null;
        await tick(20_000);
        expect([...server.docs.keys()]).toEqual(['drawings/FPT']);
        expect(backups()).toMatchObject([{ key: WS, value: '{"whose":1}' }]);
    });

    it('pushes what the account does not have', async () => {
        storage.setItem(WS, '{"mine":1}');
        storage.setItem(LISTS, JSON.stringify(lists(list('default', ['FPT']))));
        await start();
        await tick();
        expect(server.docs.get('workspace/default')?.body).toEqual({ mine: 1 });
        expect(server.lists.get('default')?.symbols).toEqual(['FPT']);
        expect(storage.getItem(LOCAL_BACKUP_KEY)).toBeNull();
    });

    /** Lần đăng nhập đầu mà hình và danh mục không sao lưu được. */
    const withoutRoomForBackup = async () => {
        const mine = {
            [FPT]: JSON.stringify(drawings([line('d1')])),
            [LISTS]: JSON.stringify(lists(list('default', ['MINE']), list('w-1', ['MINE']))),
        };
        storage.setItem(WS, '{"mine":1}');
        for (const [key, value] of Object.entries(mine)) storage.setItem(key, value);
        server.set('workspace', { a: 1 });
        server.set('drawings', drawings([line('d2')]), 1, 'FPT');
        server.setList('default', 0, ['SRV']);
        storage.refuse = (key, value) =>
            key === LOCAL_BACKUP_KEY && (value.includes('d1') || value.includes('MINE'));
        await start();
        await tick(300_000);
        return mine;
    };

    it('a value whose backup does not fit stays on the device, unsynced and reported', async () => {
        const mine = await withoutRoomForBackup();
        expect(backups()).toMatchObject([{ key: WS, value: '{"mine":1}' }]);
        expect(local(WS)).toEqual({ a: 1 });
        for (const [key, value] of Object.entries(mine)) expect(storage.getItem(key)).toBe(value);
        expect(server.writes()).toEqual([]);
        expect(only('backupFailed')).toEqual([{ type: 'backupFailed', keys: [FPT, LISTS] }]);
        expect(types()).not.toContain('synced');
        expect(sync.status()).toMatchObject({ state: 'pending', dirty: 2 });

        // Báo một lần, thử lại ở mỗi lượt kéo, và xong khi có chỗ.
        await sync.pull();
        expect(only('backupFailed')).toHaveLength(1);
        roomy();
        await sync.pull();
        expect(ids(FPT)).toEqual(['d2']);
        expect(local(LISTS).lists).toEqual([list('default', ['SRV'])]);
        for (const [key, value] of Object.entries(mine))
            expect(backups()).toContainEqual(expect.objectContaining({ key, value }));
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
    });

    it('such a value is still the browser’s own after sign-out, unless it was edited', async () => {
        const mine = await withoutRoomForBackup();
        const data = new Map(storage.data);
        expect(await sync.signOut()).toBe(true);
        expect(stored().sort()).toEqual([FPT, LISTS].sort());
        for (const [key, value] of Object.entries(mine)) expect(storage.getItem(key)).toBe(value);
        expect(storage.getItem(SYNC_META_KEY)).toBeNull();

        for (const [key, value] of [
            [FPT, drawings([line('d1'), line('d9')])],
            [LISTS, lists(list('default', ['VNM']))],
        ] as const) {
            storage.data = new Map(data);
            sync.stop();
            await start();
            edit(key, value);
            await tick(20_000);
            expect(server.writes()).toEqual([]);
            expect(await sync.signOut()).toBe(false);
            expect(storage.getItem(key)).toBeNull();
            expect(kept()[key]).toEqual(value);
            await start();
            // Trở lại máy, hay đã sang bản sao nếu bản sao của nó vừa.
            const copies = backups().map((e) => e.value);
            expect([storage.getItem(key), ...copies]).toContain(JSON.stringify(value));
        }
    });
});

describe('full storage', () => {
    const OTHER = 8;

    it('an account larger than the storage never lands under the mark of another one', async () => {
        storage.setItem(WS, '{"owner":"A"}');
        const synced = { v: 3, digest: digest('{"owner":"A"}') };
        putMeta({ userId: OTHER, docs: { 'workspace/default': synced } });
        bigAccount('B');
        quota(6000);
        await start();
        await tick(20_000);
        expect(meta().userId).toBe(ME);
        const missing = [...server.docs.values()]
            .map(({ ref }) => (ref.kind === 'drawings' ? `merix.drawings.${ref.key}` : WS))
            .filter((key) => storage.getItem(key) === null);
        expect(missing.length).toBeGreaterThan(0);
        expect(missing.length).toBeLessThan(31);
        expect(only('storageFull')).toEqual([
            { type: 'storageFull', keys: expect.arrayContaining(missing) },
        ]);
        expect(types()).not.toContain('synced');
        expect(sync.status()).toMatchObject({ state: 'pending', dirty: 0 });

        // Trang vẫn dùng được, và khi A quay lại thì không có gì của B đi lên.
        const here = stored().find((k) => k.startsWith('merix.drawings.'))!;
        edit(here, { version: 1 });
        expect(local(here)).toEqual({ version: 1 });
        roomy();
        const a = new Server();
        a.set('workspace', { owner: 'A' }, 3);
        await reopen(OTHER, a);
        expect(a.writes()).toEqual([]);
        expect(a.docs.get('workspace/default')).toMatchObject({ body: { owner: 'A' } });
        expect(stored()).toEqual([WS]);
    });

    it('signing out of such an account leaves nothing for the next one', async () => {
        bigAccount('A');
        quota(6000);
        await start(OTHER);
        await tick(5000);
        expect(await sync.signOut()).toBe(true);
        expect(storage.data.size).toBe(0);
        const b = await reopen(ME);
        expect(b.writes()).toEqual([]);
    });

    it.each([200, 400, 900, 1500])(
        'the final mark that does not fit (over %i) drops pulled documents until it does',
        async (max) => {
            bigAccount('B');
            storage.setItem('merix.shortcuts', '{"mine":1}');
            storage.refuse = (key, value) => key === SYNC_META_KEY && value.length > max;
            await start();
            await tick(300_000);
            expect(meta().userId).toBe(ME);
            // Mọi thứ còn trên máy đều có dấu đúng; phần bỏ ra vẫn ở máy chủ.
            for (const key of stored()) expect(local(key)).toBeTruthy();
            expect(server.calls.filter((c) => c.startsWith('delete'))).toEqual([]);
            expect(server.writes().every((c) => c.includes('shortcuts'))).toBe(true);
            expect(local('merix.shortcuts')).toEqual({ mine: 1 });
            expect(types()).toContain('storageFull');

            roomy();
            await sync.pull();
            await tick(20_000);
            expect(stored()).toHaveLength(31);
            expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
            expect(server.writes().every((c) => c.includes('shortcuts'))).toBe(true);
        },
    );

    it('without room for any mark nothing is applied, and the old data is gone', async () => {
        storage.setItem(WS, '{"owner":"A"}');
        putMeta({ userId: OTHER, docs: { 'workspace/default': { v: 3 } } });
        server.set('workspace', { owner: 'B' });
        storage.refuse = (key) => key === SYNC_META_KEY;
        await start();
        expect(storage.getItem(SYNC_META_KEY)).toBeNull();
        expect(storage.getItem(WS)).toBeNull();
        expect(only('storageFull')).toEqual([{ type: 'storageFull', keys: [] }]);
        expect(sync.status().state).toBe('pending');

        // Không ghi được chủ của nó thì không giữ: nếu không, người đăng nhập kế tiếp sẽ nhận nó.
        events.length = 0;
        edit(WS, { b: 2 });
        expect(storage.getItem(WS)).toBeNull();
        expect(events).toEqual([{ type: 'storageFull', keys: [WS] }]);
        roomy();
        expect((await reopen(OTHER)).docs.size).toBe(0);
    });

    it('an edit takes the room of its own value for the mark that names its owner', async () => {
        storage.setItem('merix.shortcuts', '{"browser":1}');
        storage.setItem('merix.commandRecents', 'x'.repeat(900));
        const value = { owner: 'A', pad: 'y'.repeat(200) };
        storage.setItem(WS, JSON.stringify({ owner: '-', pad: 'z'.repeat(400) }));
        const used = [...storage.data].reduce((n, [k, v]) => n + k.length + v.length, 0);
        server.before = () => fail(0, 'NETWORK');
        await start(OTHER);
        // Bản mới nhỏ hơn 200 ký tự; phần trống không đủ cho dấu đầy đủ, chỉ đủ cho dấu ngắn.
        quota(used - 200 + 70);
        edit(WS, value);
        expect(local(WS)).toEqual(value);
        expect(readMeta(storage.getItem(SYNC_META_KEY))).toBeNull();
        const saved = new Map(storage.data);
        roomy();

        // Người khác đăng nhập: chỉ phần có từ trước của trình duyệt theo luật lần đầu.
        const theirs = new Server();
        theirs.set('shortcuts', { b: 1 });
        await reopen(ME, theirs);
        expect([...theirs.docs.keys()]).toEqual(['shortcuts/default']);
        expect(backups()).toMatchObject([{ key: 'merix.shortcuts', value: '{"browser":1}' }]);
        // Và chính người đó về lại thì việc của họ được gửi.
        expect((await reopen(OTHER)).docs.get('workspace/default')?.body).toEqual(value);

        storage.data = saved;
        const mine = await reopen(OTHER);
        expect(mine.docs.get('workspace/default')?.body).toEqual(value);
    });

    it('an edit whose mark did not fit is still reported when the server copy replaces it', async () => {
        server.set('workspace', { a: 1 });
        storage.refuse = (key) => key === WS;
        await start();
        await tick();
        storage.refuse = (key) => key === SYNC_META_KEY;
        edit(WS, { mine: 1 });
        roomy();
        await sync.pull();
        expect(local(WS)).toEqual({ a: 1 });
        expect(only('conflict')).toEqual([{ type: 'conflict', keys: [WS] }]);

        // Bản biến mất đang chờ tải lại thì cũng vậy.
        storage.removeItem(WS);
        server.before = (c) => (c.startsWith('get') ? fail(503) : null);
        await sync.pull();
        expect(meta().docs['workspace/default']).toEqual({ v: 1, refetch: true });
        storage.setItem(WS, '{"mine":2}');
        events.length = 0;
        server.before = () => null;
        await sync.pull();
        expect(local(WS)).toEqual({ a: 1 });
        expect(only('conflict')).toHaveLength(1);
    });

    it('an edit that leaves room for the owner only is still not the next account’s', async () => {
        storage.setItem('merix.shortcuts', '{"browser":1}');
        storage.refuse = (key, value) => key === SYNC_META_KEY && value.length > 80;
        await start();
        edit(WS, { b: 1 });
        edit(FPT, drawings([]));
        edit(WS, { b: 2 });
        const saved = new Map(storage.data);
        expect(await sync.signOut()).toBe(false);
        expect(stored()).toEqual([]);
        roomy();
        const signedOut = new Map(storage.data);
        for (const data of [saved, signedOut]) {
            storage.data = new Map(data);
            const theirs = await reopen(OTHER);
            expect([...theirs.docs.keys()]).toEqual(['shortcuts/default']);
            storage.data = new Map(data);
            const mine = await reopen(ME);
            expect(mine.docs.get('workspace/default')?.body).toEqual({ b: 2 });
            expect(mine.docs.has('drawings/FPT')).toBe(true);
        }
    });

    it('a final mark that never fits is reported even when nothing can be dropped', async () => {
        storage.setItem(WS, JSON.stringify({ mine: 1 }));
        storage.refuse = (key, value) => key === SYNC_META_KEY && value.length > 120;
        await start();
        await tick(300_000);
        expect(only('storageFull')).toEqual([{ type: 'storageFull', keys: [] }]);
        expect(types()).not.toContain('synced');
        expect(sync.status().state).toBe('pending');
        roomy();
        await sync.pull();
        expect(server.docs.get('workspace/default')?.body).toEqual({ mine: 1 });
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
    });

    it('a mark that finds room later joins as usual', async () => {
        storage.setItem(WS, '{"mine":1}');
        server.set('workspace', { a: 1 });
        storage.refuse = (key) => key === SYNC_META_KEY;
        await start();
        expect(local(WS)).toEqual({ mine: 1 });
        roomy();
        await sync.pull();
        expect(local(WS)).toEqual({ a: 1 });
        expect(backups()).toMatchObject([{ key: WS, value: '{"mine":1}' }]);
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
    });

    it('a list or an edited document that cannot be replaced is reported without a busy loop', async () => {
        server.set('workspace', { a: 1 });
        server.setList('default', 0, ['FPT']);
        await start();
        await tick();
        events.length = 0;
        server.set('workspace', { a: 2 }, 2);
        server.setList('default', 0, ['VNM'], 2);
        storage.refuse = (key) => key === WS || key === LISTS;
        storage.data.set(WS, '{"mine":1}');
        storage.data.set(LISTS, JSON.stringify(lists(list('default', ['MINE']))));
        for (const detail of [WS, LISTS])
            window.dispatchEvent(new CustomEvent(LOCAL_WRITE_EVENT, { detail }));
        await tick(300_000);
        expect(events).toEqual([{ type: 'storageFull', keys: [LISTS, WS] }]);
        expect(server.calls.filter((c) => c === 'sync').length).toBeLessThan(4);
        expect(local(WS)).toEqual({ mine: 1 });
        expect(sync.status()).toMatchObject({ state: 'pending', dirty: 2 });
        expect(server.docs.get('workspace/default')).toMatchObject({ version: 2 });
        roomy();
        await sync.pull();
        expect(local(WS)).toEqual({ a: 2 });
        // FPT đã bị bỏ ở cả hai bên.
        expect(local(LISTS).lists[0].symbols).toEqual(['VNM', 'MINE']);
    });
});

describe('late data', () => {
    it('late non-live data emits late and suppresses its next push', async () => {
        await visitedBefore({ a: 1 });
        server.set('drawings', drawings([line('d1')]), 1, 'FPT');
        consumed = true;
        await start();
        await tick();
        expect(events).toContainEqual({ type: 'late', keys: [WS] });
        expect(types()).not.toContain('conflict');
        edit(WS, { old: 2 });
        await tick(20_000);
        expect(server.writes()).toEqual([]);
        expect(meta().docs['workspace/default']).toMatchObject({ v: 2, refetch: true });

        // Lần tải trang sau: bản máy chủ về lại, và người dùng được báo.
        sync.stop();
        consumed = false;
        await start();
        expect(local(WS)).toEqual({ a: 1 });
        expect(events).toContainEqual({ type: 'conflict', keys: [WS] });
        expect(server.writes()).toEqual([]);
    });

    it('an edit over late data counts as unsent work: reported, and sign-out is not clean', async () => {
        await visitedBefore({ a: 1 });
        server.set('shortcuts', { a: 1 }, 1);
        consumed = true;
        await start();
        await tick();
        edit(WS, { mine: 1 });
        edit(WS, { mine: 2 });
        await tick();
        expect(only('lateEdit')).toEqual([{ type: 'lateEdit', keys: [WS] }]);
        expect(sync.status()).toMatchObject({ state: 'pending', dirty: 1 });
        await tick(300_000);
        expect(server.writes()).toEqual([]);
        // Ghi mà không ai báo thì được nhận ra ở lúc đăng xuất.
        storage.setItem('merix.shortcuts', '{"mine":3}');
        expect(await sync.signOut()).toBe(false);
        expect(only('lateEdit').at(-1)).toEqual({ type: 'lateEdit', keys: ['merix.shortcuts'] });
        expect(kept()).toEqual({ [WS]: { mine: 2 }, 'merix.shortcuts': { mine: 3 } });
        expect(sync.status().dirty).toBe(2);
    });

    it('an edit over a late removal is unsent work too', async () => {
        await visitedBefore({ a: 1 });
        server.docs.delete('workspace/default');
        consumed = true;
        await start();
        await tick();
        expect(events).toContainEqual({ type: 'late', keys: [WS] });
        edit(WS, { mine: 1 });
        await tick(20_000);
        expect(server.writes()).toEqual([]);
        expect(only('lateEdit')).toHaveLength(1);
        expect(await sync.signOut()).toBe(false);
        expect(kept()).toEqual({ [WS]: { mine: 1 } });
    });

    it('data pulled by another tab is late in this one', async () => {
        server.set('workspace', { a: 1 });
        await start();
        await tick();
        consumed = true;
        const oldValue = storage.getItem(SYNC_META_KEY);
        const m = meta();
        m.docs['workspace/default'] = { v: 2, digest: 'other', pulled: true };
        const newValue = JSON.stringify(m);
        storage.setItem(WS, '{"a":2}');
        storage.setItem(SYNC_META_KEY, newValue);
        window.dispatchEvent(
            new StorageEvent('storage', { key: SYNC_META_KEY, oldValue, newValue }),
        );
        expect(events).toContainEqual({ type: 'late', keys: [WS] });
        edit(WS, { a: 'stale' });
        await tick(20_000);
        expect(server.writes()).toEqual([]);
    });
});

describe('sign-out', () => {
    /** A có một thay đổi ở mỗi loại mà chưa gửi được, rồi đăng xuất. */
    const signOutWithWork = async () => {
        server.set('workspace', { a: 1 });
        server.set('shortcuts', { a: 1 });
        server.set('indicatorSets', { a: 1 });
        server.set('drawings', drawings([line('d1'), line('d2')]), 1, 'FPT');
        server.setList('default', 0, ['FPT']);
        server.setList('w-1', 1, ['VNM']);
        server.setList('w-2', 2, ['HPG']);
        await start();
        await tick();
        events.length = 0;
        server.before = () => fail(0, 'NETWORK');
        edit(WS, { a: 2 });
        edit('merix.shortcuts', null);
        edit(FPT, drawings([line('d2'), line('d3')]));
        edit(LISTS, lists(list('default', ['FPT', 'SSI']), list('w-2', ['HPG'])));
        const out = await sync.signOut();
        server.before = () => null;
        return out;
    };
    it('the next person does not see the symbols looked at', async () => {
        await start();
        storage.setItem(RECENT_KEY, '["FPT"]');
        await sync.signOut();
        expect(storage.getItem(RECENT_KEY)).toBeNull();

        await start();
        storage.setItem(RECENT_KEY, '["FPT"]');
        await start(8);
        expect(storage.getItem(RECENT_KEY)).toBeNull();
    });

    const expectSent = (theirs = server) => {
        expect(theirs.docs.get('workspace/default')?.body).toEqual({ a: 2 });
        expect(theirs.docs.has('shortcuts/default')).toBe(false);
        const { drawings: items } = theirs.docs.get('drawings/FPT')!.body as { drawings: [] };
        expect(items.map((d: { id: string }) => d.id).sort()).toEqual(['d2', 'd3']);
        expect(theirs.lists.get('default')?.symbols).toEqual(['FPT', 'SSI']);
        expect([...theirs.lists.keys()].sort()).toEqual(['default', 'w-2']);
        expect(storage.getItem(keptKeyOf(ME))).toBeNull();
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
    };

    it('unsent work is kept under its owner’s name, and the browser is clean', async () => {
        storage.setItem('merix.lastSymbol', 'FPT');
        expect(await signOutWithWork()).toBe(false);
        expect([...storage.data.keys()].sort()).toEqual(['merix.lastSymbol', keptKeyOf(ME)].sort());
        expect(sync.status()).toMatchObject({ state: 'signedOut', dirty: 5 });
        expect(types()).not.toContain('storageFull');
    });

    it('kept work is restored and pushed when its owner comes back, or stays', async () => {
        await signOutWithWork();
        // "Ở lại" tải lại trang khi vẫn còn đăng nhập: đúng như một lần `start` nữa.
        await reopen(ME, server);
        expectSent();
        expect(local('merix.indicatorSets')).toEqual({ a: 1 });
        expect(types()).not.toContain('conflict');
        expect(storage.getItem(LOCAL_BACKUP_KEY)).toBeNull();
    });

    it('kept work is on the page before the network answers', async () => {
        await signOutWithWork();
        const its = new Server();
        its.before = () => fail(0, 'NETWORK');
        await reopen(ME, its);
        expect(local(WS)).toEqual({ a: 2 });
        expect(ids(FPT)).toEqual(['d2', 'd3']);
        expect(sync.status().dirty).toBe(5);
    });

    it('kept work meets newer versions under the usual conflict rules', async () => {
        await signOutWithWork();
        server.set('workspace', { a: 'newer' }, 2);
        server.set('drawings', drawings([line('d1'), line('d2'), line('d4')]), 2, 'FPT');
        await reopen(ME, server);
        expect(local(WS)).toEqual({ a: 'newer' });
        expect(ids(FPT).sort()).toEqual(['d1', 'd2', 'd3', 'd4']);
        expect(only('conflict')).toEqual([{ type: 'conflict', keys: [WS, FPT] }]);
    });

    it('people who use the browser in between neither get nor lose anything', async () => {
        await signOutWithWork();
        // Một khách làm việc khi không ai đăng nhập.
        sync.stop();
        const guest = {
            [FPT]: JSON.stringify(drawings([line('guest')])),
            [LISTS]: JSON.stringify(lists(list('default', ['GUEST']))),
        };
        for (const [key, value] of Object.entries(guest)) storage.setItem(key, value);
        sync.cleanupSignedOut(deps());
        for (const [key, value] of Object.entries(guest)) expect(storage.getItem(key)).toBe(value);
        const a = server;
        const data = new Map(storage.data);

        // A về: việc của A đi lên, việc của khách sang bản sao mà không ai bị giấu.
        await reopen(ME, a);
        expectSent(a);
        for (const [key, value] of Object.entries(guest)) {
            const copy = backups().find((e) => e.key === key);
            expect(copy).toMatchObject({ value });
            expect(copy!.owner).toBeUndefined();
        }

        // Hoặc B đăng nhập trước: không đụng tới phần cất của A.
        storage.data = data;
        const mine = storage.getItem(keptKeyOf(ME));
        const b = await reopen(8);
        expect([...b.docs.keys()]).toEqual(['drawings/FPT']);
        expect(JSON.stringify([...b.docs.values()])).toContain('guest');
        expect(b.lists.get('default')?.symbols).toEqual(['GUEST']);
        expect(storage.getItem(keptKeyOf(ME))).toBe(mine);
        expect(await sync.signOut()).toBe(true);
        expect([...storage.data.keys()]).toEqual([keptKeyOf(ME)]);
    });

    it('an edit made before the kept copy came back wins, and the copy goes to its owner’s backup', async () => {
        await signOutWithWork();
        sync.stop();
        const gate = until();
        locks = { request: (_n: string, fn: () => unknown) => gate.promise.then(fn) } as never;
        const starting = start();
        edit(WS, { a: 3 });
        gate.open();
        await starting;
        await tick(20_000);
        // Máy chủ đã có bản khác từ trước, nên theo luật của giá trị chưa rõ gốc: bản sao rồi thay.
        expect(only('conflict')[0]).toEqual({ type: 'conflict', keys: [WS] });
        const copies = backups().filter((e) => e.key === WS);
        expect(copies.map((e) => [e.value, e.owner])).toEqual([
            ['{"a":2}', ME],
            ['{"a":3}', ME],
        ]);
        expect(storage.getItem(keptKeyOf(ME))).toBeNull();
    });

    it('a page that read the storage earlier cannot silently overwrite restored work', async () => {
        await signOutWithWork();
        sync.stop();
        consumed = true;
        const its = new Server();
        its.before = () => fail(0, 'NETWORK');
        server = its;
        await start();
        expect(only('late')).toEqual([{ type: 'late', keys: expect.arrayContaining([WS]) }]);
        edit(WS, { stale: 1 });
        expect(only('lateEdit')).toEqual([{ type: 'lateEdit', keys: [WS] }]);
        expect(backups()).toMatchObject([{ key: WS, value: '{"a":2}', owner: ME }]);
    });

    it('nearly full storage moves what fits, says so, and loses nothing', async () => {
        server.set('workspace', { clean: 'c'.repeat(300) });
        await start();
        await tick();
        events.length = 0;
        server.before = () => fail(0, 'NETWORK');
        const small = drawings([line('small')]);
        const big = { pad: '"'.repeat(700) };
        edit(FPT, small);
        edit('merix.shortcuts', big);
        const used = [...storage.data].reduce((n, [k, v]) => n + k.length + v.length, 0);
        // Chép vào khoá đang cất thì mỗi dấu nháy tốn thêm hai ký tự: bản lớn không vừa.
        quota(used + 100);
        expect(await sync.signOut()).toBe(false);
        expect(only('storageFull')).toEqual([{ type: 'storageFull', keys: ['merix.shortcuts'] }]);
        expect(local('merix.shortcuts')).toEqual(big);
        expect(storage.getItem(WS)).toBeNull();
        expect(kept()).toEqual({ [FPT]: small });
        expect(meta()).toMatchObject({
            userId: ME,
            docs: { 'shortcuts/default': { dirty: true } },
        });
        // Trang sau khi đăng xuất không động tới phần còn lại, và chủ của nó lấy lại được cả hai.
        sync.stop();
        sync.cleanupSignedOut(deps());
        roomy();
        server.before = () => null;
        await reopen(ME, server);
        expect(server.docs.get('shortcuts/default')?.body).toEqual(big);
        expect(server.docs.has('drawings/FPT')).toBe(true);
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
    });

    it('after such a sign-out, work on the emptied keys does not wipe the server copies', async () => {
        server.set('workspace', { a: 1 });
        server.setList('default', 0, ['FPT']);
        server.setList('w-1', 1, ['VNM']);
        await start();
        await tick();
        server.before = () => fail(0, 'NETWORK');
        edit('merix.shortcuts', { mine: 1 });
        storage.refuse = (key) => key === keptKeyOf(ME);
        expect(await sync.signOut()).toBe(false);
        expect(stored()).toEqual([]);
        await reopen(ME, server);
        edit(WS, { fresh: 1 });
        edit(LISTS, lists(list('default', ['HPG'])));
        server.before = () => null;
        await tick(120_000);
        expect(server.docs.get('workspace/default')?.body).toEqual({ a: 1 });
        expect(server.docs.get('shortcuts/default')?.body).toEqual({ mine: 1 });
        expect([...server.lists].map(([id, l]) => [id, l.symbols])).toEqual([
            ['default', ['FPT', 'HPG']],
            ['w-1', ['VNM']],
        ]);
        expect(only('conflict')).toEqual([{ type: 'conflict', keys: [WS] }]);
    });

    it('kept work that does not fit back waits, and sign-out still says it is there', async () => {
        await signOutWithWork();
        storage.refuse = (key, value) => key === WS && value === '{"a":2}';
        await reopen(ME, server);
        expect(Object.keys(kept())).toEqual([WS]);
        expect(server.docs.get('workspace/default')?.body).toEqual({ a: 1 });
        expect(only('storageFull')).toEqual([{ type: 'storageFull', keys: [WS] }]);
        expect(sync.status().state).toBe('pending');
        expect(await sync.signOut()).toBe(false);
        roomy();
        await reopen(ME, server);
        expectSent();
    });

    it('newer unsent work of the same key moves the older kept copy to its owner’s backup', async () => {
        await signOutWithWork();
        storage.refuse = (key, value) => key === WS && value === '{"a":2}';
        await reopen(ME, server);
        server.before = () => fail(0, 'NETWORK');
        edit(WS, { a: 9 });
        expect(await sync.signOut()).toBe(false);
        expect(kept()).toEqual({ [WS]: { a: 9 } });
        // Bản cũ vẫn nằm trong phần cất, để người đăng nhập ở giữa không làm mất nó.
        roomy();
        const mine = server;
        mine.before = () => null;
        await reopen(8);
        await reopen(ME, mine);
        expect(mine.docs.get('workspace/default')?.body).toEqual({ a: 9 });
        expect(backups()).toMatchObject([{ key: WS, value: '{"a":2}', owner: ME }]);
        expect(only('conflict')).toEqual([{ type: 'conflict', keys: [WS] }]);
        expect(local(WS)).toEqual({ a: 9 });
        expect(storage.getItem(keptKeyOf(ME))).toBeNull();
    });

    it('kept work that nobody claims is removed after 90 days, but never from its owner', async () => {
        await signOutWithWork();
        const data = new Map(storage.data);
        sync.stop();
        vi.setSystemTime(Date.now() + KEPT_MAX_AGE_MS);
        sync.cleanupSignedOut(deps());
        expect(storage.getItem(keptKeyOf(ME))).not.toBeNull();
        vi.setSystemTime(Date.now() + 1);
        sync.cleanupSignedOut(deps());
        expect(storage.getItem(keptKeyOf(ME))).toBeNull();
        storage.data = new Map(data);
        await start(8);
        expect(storage.getItem(keptKeyOf(ME))).toBeNull();
        storage.data = new Map(data);
        await reopen(ME, server);
        expectSent();
    });

    it('a damaged kept copy goes to its owner’s backup', async () => {
        storage.setItem(keptKeyOf(ME), '{"version":1,');
        await start();
        expect(storage.getItem(keptKeyOf(ME))).toBeNull();
        expect(backups()).toMatchObject([
            { key: keptKeyOf(ME), value: '{"version":1,', owner: ME },
        ]);
    });

    it('kept keys expire without the engine, damaged ones too', () => {
        const [cut, undated] = [keptKeyOf(1), keptKeyOf(2)];
        storage.setItem(cut, '{"version":1,');
        storage.setItem(undated, '{"savedAt":"?","values":{"merix.workspace":"{}"}}');
        // Chủ của bản cắt cụt đang mở trang thì để engine xử lý.
        expect(dropExpiredKept(storage, Date.now(), 1)).toBe(true);
        expect(storage.getItem(cut)).not.toBeNull();
        expect(dropExpiredKept(storage, Date.now())).toBe(true);
        expect(storage.getItem(cut)).toBeNull();
        expect(local(undated)).toEqual({
            savedAt: '2026-12-29T03:00:00.000Z',
            values: { [WS]: '{}' },
        });
        expect(dropExpiredKept(storage, Date.now() + KEPT_MAX_AGE_MS)).toBe(true);
        expect(dropExpiredKept(storage, Date.now() + KEPT_MAX_AGE_MS + 1)).toBe(false);
        expect(storage.data.size).toBe(0);
    });

    it('a browser killed at any moment of the restore loses neither side', async () => {
        const down = () => fail(0, 'NETWORK');
        const account = () => {
            const s = new Server();
            s.set('drawings', drawings([line('d1')]), 1, 'FPT');
            return s;
        };
        server = account();
        await start();
        await tick();
        server.before = down;
        edit(FPT, drawings([line('d1'), line('mine')]));
        await sync.signOut();
        storage.setItem(FPT, JSON.stringify(drawings([line('guest')])));

        const states: Map<string, string>[] = [];
        for (const name of ['setItem', 'removeItem'] as const) {
            const real = storage[name].bind(storage) as (k: string, v: string) => void;
            storage[name] = (k: string, v?: string) => {
                real(k, v!);
                states.push(new Map(storage.data));
            };
        }
        await reopen(ME, server);
        expect(states.length).toBeGreaterThan(4);
        // Người mở trang kế tiếp là chính chủ, hoặc một người khác rồi mới tới chủ.
        for (const between of [false, true])
            for (const [i, state] of states.entries()) {
                const step = `step ${i}, someone else first: ${between}`;
                storage = new MemoryStorage();
                storage.data = new Map(state);
                if (between) {
                    const b = await reopen(ME + 1);
                    expect(JSON.stringify([...b.docs.values()]), step).not.toContain('"mine"');
                    await sync.signOut();
                }
                const a = await reopen(ME, account());
                const sent = JSON.stringify(a.docs.get('drawings/FPT')!.body);
                expect(sent, step).toContain('"mine"');
                expect(sent, step).not.toContain('guest');
                if (between) continue;
                const open = backupEntries(storage.getItem(LOCAL_BACKUP_KEY), null);
                expect(JSON.stringify(open), step).toContain('guest');
            }
    });

    it('signOut gives up after 3 s and does not wipe later', async () => {
        await start();
        await tick();
        const gate = until();
        server.after = () => gate.promise;
        edit(WS, { a: 1 });
        const out = sync.signOut();
        await tick(3000);
        expect(await out).toBe(false);
        gate.open();
        await tick(60_000);
        expect(kept()).toEqual({ [WS]: { a: 1 } });
        // Lần gửi đó đã tới nơi mà không ai nghe câu trả lời: nhận ra nó, không báo xung đột.
        await reopen(ME, server);
        expect(server.docs.get('workspace/default')).toMatchObject({ body: { a: 1 }, version: 1 });
        expect(types()).toEqual(['synced']);
    });

    it('signOut wipes account keys and keeps the local backup', async () => {
        storage.setItem(WS, '{"mine":1}');
        storage.setItem('merix-theme', 'dark');
        server.set('workspace', { a: 1 });
        server.set('drawings', drawings([line('d1')]), 1, 'FPT');
        server.setList('default', 0, ['FPT']);
        await start();
        expect(await sync.signOut()).toBe(true);
        expect([...storage.data.keys()].sort()).toEqual([LOCAL_BACKUP_KEY, 'merix-theme'].sort());
    });

    it('signOut before the first pull ever worked leaves the browser data alone', async () => {
        storage.setItem(WS, '{"mine":1}');
        server.before = () => fail(0, 'NETWORK');
        await start();
        expect(await sync.signOut()).toBe(true);
        expect(local(WS)).toEqual({ mine: 1 });
    });

    it('cleanupSignedOut wipes clean leftovers and keeps dirty ones', async () => {
        server.set('workspace', { a: 1 });
        await start();
        await tick();
        sync.stop();
        const saved = new Map(storage.data);

        sync.cleanupSignedOut(deps());
        expect(storage.data.size).toBe(0);

        // Sửa khi không có đồng bộ chạy cũng là thay đổi chưa gửi.
        storage.data = new Map(saved).set(WS, '{"a":2}');
        sync.cleanupSignedOut(deps());
        expect(local(WS)).toEqual({ a: 2 });
        expect(meta().docs['workspace/default']).toMatchObject({ v: 1, dirty: true });

        // Không có `merix.sync`: dữ liệu là của trình duyệt.
        storage.data = new Map([[WS, '{"a":1}']]);
        sync.cleanupSignedOut(deps());
        expect(storage.data.size).toBe(1);
    });

    it('meta removed in another tab stops syncing', async () => {
        await start();
        await tick();
        storage.clear();
        window.dispatchEvent(new StorageEvent('storage', { key: SYNC_META_KEY, newValue: null }));
        const sent = server.calls.length;
        storage.setItem('merix.shortcuts', '{"browser":1}');
        edit(WS, { a: 1 });
        await tick(300_000);
        await sync.pull();
        await sync.flush();
        expect(server.calls).toHaveLength(sent);
        expect(sync.status().state).toBe('signedOut');

        // Lần sửa của trang cũ vẫn là của tài khoản cũ, không đi lên tài khoản kế tiếp; dữ liệu có
        // sẵn của trình duyệt thì được coi như ở lần đăng nhập đầu.
        const saved = new Map(storage.data);
        const next = await reopen(8);
        expect([...next.docs.keys()]).toEqual(['shortcuts/default']);
        storage.data = saved;
        expect((await reopen(ME)).docs.get('workspace/default')?.body).toEqual({ a: 1 });
    });

    it('an edit before the first pull ever worked belongs to the account', async () => {
        storage.setItem(WS, '{"browser":1}');
        server.before = () => fail(0, 'NETWORK');
        await start();
        edit(FPT, drawings([line('d1')]));
        edit(LISTS, lists(list('default', ['FPT'])));
        expect(sync.status().dirty).toBeGreaterThan(0);
        expect(await sync.signOut()).toBe(false);
        expect(stored()).toEqual([WS]);
        const next = await reopen(8);
        expect([...next.docs.keys()]).toEqual(['workspace/default']);
        expect([...next.lists.values()].flatMap((l) => l.symbols)).toEqual([]);
        expect(await sync.signOut()).toBe(true);
        storage.setItem(WS, '{"browser":1}');
        const own = await reopen(ME);
        expect([...own.docs.keys()].sort()).toEqual(['drawings/FPT', 'workspace/default']);
        expect(own.lists.get('default')?.symbols).toEqual(['FPT']);
    });

    it('a write of the page after a clean sign-out does not bring account data back', async () => {
        server.set('workspace', { a: 1 });
        await start();
        await tick();
        expect(await sync.signOut()).toBe(true);
        events.length = 0;
        edit(WS, { a: 1 });
        edit('merix.lastSymbol', 'FPT');
        expect([...storage.data.keys()]).toEqual(['merix.lastSymbol']);
        expect(events).toEqual([]);

        // Một lần sửa thật thì phải nói là nó không được giữ.
        edit(FPT, drawings([line('just drawn')]));
        edit(WS, { a: 2 });
        expect([...storage.data.keys()]).toEqual(['merix.lastSymbol']);
        expect(events).toEqual([
            { type: 'dropped', keys: [FPT] },
            { type: 'dropped', keys: [WS] },
        ]);
    });
});

describe('indicator drafts', () => {
    const idOf = (n: number) => `0b0c1d2e-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const keyOf = (n: number) => DRAFT_PREFIX + idOf(n);
    const X = keyOf(1);
    const draft = (n: number, source: string, over: Partial<Draft> = {}): Draft => ({
        version: 1,
        id: idOf(n),
        name: `N${n}`,
        source,
        params: {},
        derivedFrom: null,
        published: null,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        ...over,
    });
    const put = (n: number, source: string, version = 1, over: Partial<Draft> = {}, its = server) =>
        its.set('customIndicators', draft(n, source, over), version, idOf(n));
    const here = () =>
        loadDrafts(storage)
            .map((d) => `${d.name}: ${d.source}`)
            .sort();
    const there = (its = server) =>
        [...its.docs.values()]
            .filter((d) => d.ref.kind === 'customIndicators')
            .map((d) => d.body as Draft)
            .map((d) => `${d.name}: ${d.source}`)
            .sort();
    /** X đã đồng bộ, rồi đổi cả ở đây (`mine`) lẫn trên máy chủ (`theirs`). */
    const clash = async (mine: Partial<Draft> = {}, theirs: Partial<Draft> = {}) => {
        put(1, 'base');
        await start();
        await tick();
        events.length = 0;
        put(1, 'theirs', 2, theirs);
        edit(X, draft(1, 'mine', mine));
    };
    const both = ['N1 (2): mine', 'N1: theirs'];

    it('conflict keeps both drafts', async () => {
        const seen: (string | null)[] = [];
        const listen = (e: Event) => seen.push((e as StorageEvent).key);
        await clash();
        window.addEventListener('storage', listen);
        await tick(1500);
        window.removeEventListener('storage', listen);
        expect(here()).toEqual(both);
        expect(there()).toEqual(both);
        expect(local(X).source).toBe('theirs');
        expect(only('conflict')).toEqual([{ type: 'conflict', keys: [X] }]);
        // Danh sách nháp đang mở thấy cả hai.
        const copy = loadDrafts(storage).find((d) => d.id !== idOf(1))!;
        expect(seen.sort()).toEqual([X, DRAFT_PREFIX + copy.id].sort());
        expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
        expect(storage.getItem(LOCAL_BACKUP_KEY)).toBeNull();

        const writes = server.writes().length;
        await sync.pull();
        await tick(20_000);
        expect(server.writes()).toHaveLength(writes);
    });

    it('parameters count as content, a name alone does not', async () => {
        await clash({ source: 'same', params: { n: 2 } }, { source: 'same', params: { n: 1 } });
        await tick(1500);
        expect(local(X).params).toEqual({ n: 1 });
        expect(there()).toEqual(['N1 (2): same', 'N1: same']);
    });

    it('a rename against another rename keeps one draft and says so', async () => {
        await clash({ source: 'same', name: 'mine' }, { source: 'same', name: 'theirs' });
        await tick(1500);
        expect(here()).toEqual(['theirs: same']);
        expect(there()).toEqual(['theirs: same']);
        expect(only('conflict')).toEqual([{ type: 'conflict', keys: [X] }]);
    });

    describe('published here, changed on another device', () => {
        const published = { indicatorId: 5, slug: 'rsi_plus' };

        it.each([
            ['renamed', { source: 'same', name: 'Renamed' }, ['Renamed: same'], true],
            ['saved again', { source: 'same', updatedAt: 'b' }, ['N1: same'], false],
            ['edited', { source: 'theirs' }, ['N1 (2): same', 'N1: theirs'], true],
        ])('%s: the link to the published indicator stays', async (_how, theirs, all, told) => {
            await clash({ source: 'same', published }, theirs);
            await tick(20_000);
            expect(here()).toEqual(all);
            expect(there()).toEqual(all);
            expect(local(X).published).toEqual(published);
            expect(server.docs.get(`customIndicators/${idOf(1)}`)!.body).toMatchObject({
                published,
            });
            expect(types().includes('conflict')).toBe(told);
            expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
        });

        it.each([
            ['before', '2026-12-20T00:00:00.000Z', '2026-12-25T00:00:00.001Z'],
            ['after', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.001Z'],
        ])(
            'published %s the other edit: an editor open on either device sees the change',
            async (_when, mine, stamped) => {
                const theirs = '2026-12-25T00:00:00.000Z';
                await clash({ published, updatedAt: mine }, { updatedAt: theirs });
                await tick(20_000);
                expect(server.docs.get(`customIndicators/${idOf(1)}`)!.body).toEqual(local(X));
                const now = { source: 'theirs', published, updatedAt: stamped };
                for (const opened of [mine, theirs])
                    expect(changedDraft(idOf(1), opened, storage)).toMatchObject(now);
            },
        );

        it('a link the account already has wins', async () => {
            const other = { indicatorId: 6, slug: 'other' };
            await clash({ source: 'same', published }, { source: 'same', published: other });
            await tick(20_000);
            expect(local(X).published).toEqual(other);
            expect(only('conflict')).toHaveLength(1);
        });
    });

    it('the same content saved on two devices is no conflict', async () => {
        await clash({ source: 'same', updatedAt: 'a' }, { source: 'same', updatedAt: 'b' });
        await tick(1500);
        expect(here()).toEqual(['N1: same']);
        expect(types()).not.toContain('conflict');
    });

    it('a draft deleted elsewhere but edited here comes back, and says so', async () => {
        await clash();
        server.docs.clear();
        await sync.pull();
        await tick(20_000);
        expect(there()).toEqual(['N1: mine']);
        expect(only('conflict')).toEqual([{ type: 'conflict', keys: [X] }]);
    });

    it('a draft deleted here but edited elsewhere comes back, and says so', async () => {
        await clash();
        edit(X, null);
        await tick(1500);
        expect(here()).toEqual(['N1: theirs']);
        expect(there()).toEqual(['N1: theirs']);
        expect(only('conflict')).toEqual([{ type: 'conflict', keys: [X] }]);
    });

    it('a device draft that cannot be read is replaced only after a backup', async () => {
        await clash();
        edit(X, { ...draft(1, 'mine'), params: [] });
        await tick(1500);
        expect(here()).toEqual(['N1: theirs']);
        expect(backups()).toMatchObject([{ key: X, owner: ME }]);
        expect(backups()[0]!.value).toContain('mine');
        expect(only('conflict')).toEqual([{ type: 'conflict', keys: [X] }]);
    });

    it('a copy the user went on editing is never overwritten by the next split', async () => {
        await clash();
        await tick(1500);
        const copy = loadDrafts(storage).find((d) => d.id !== idOf(1))!;
        edit(DRAFT_PREFIX + copy.id, { ...copy, source: 'edited copy' });
        await tick(1500);
        put(1, 'theirs again', 9);
        edit(X, draft(1, 'mine'));
        await tick(1500);
        const all = ['N1 (2): edited copy', 'N1 (3): mine', 'N1: theirs again'];
        expect(here()).toEqual(all);
        expect(there()).toEqual(all);
    });

    describe('without room', () => {
        const long = (c: string) => c.repeat(2000);
        const used = () => [...storage.data].reduce((n, [k, v]) => n + k.length + v.length, 0);
        const settles = async () => {
            roomy();
            await sync.pull();
            await tick(120_000);
            const all = [`N1 (2): ${long('m')}`, `N1: ${long('t')}`];
            expect(here()).toEqual(all);
            expect(there()).toEqual(all);
            expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
        };

        it('for the copy: the device draft stays as it is, unsent and reported', async () => {
            await clash({ source: long('m') }, { source: long('t') });
            quota(used() + 500);
            await tick(1500);
            expect(here()).toEqual([`N1: ${long('m')}`]);
            expect(there()).toEqual([`N1: ${long('t')}`]);
            expect(only('storageFull')).toEqual([{ type: 'storageFull', keys: [X] }]);
            expect(sync.status()).toMatchObject({ state: 'pending', dirty: 1 });
            const calls = server.calls.length;
            await tick(120_000);
            expect(server.calls).toHaveLength(calls);
            await settles();
        });

        it('for the server copy: the split is undone', async () => {
            await clash({ source: long('m') }, { source: long('t').repeat(3) });
            quota(used() + 3000);
            const seen = vi.fn();
            window.addEventListener('storage', seen);
            await tick(1500);
            window.removeEventListener('storage', seen);
            expect(seen).not.toHaveBeenCalled();
            expect(here()).toEqual([`N1: ${long('m')}`]);
            expect(there()).toEqual([`N1: ${long('t').repeat(3)}`]);
            expect(only('storageFull')).toEqual([{ type: 'storageFull', keys: [X] }]);
            // Đăng xuất rồi về vẫn còn nguyên.
            expect(await sync.signOut()).toBe(false);
            put(1, long('t'), 3);
            roomy();
            await reopen(ME, server);
            await settles();
        });

        it('for the final mark: both drafts are known again at the next start', async () => {
            await clash();
            storage.refuse = (key, value) => key === SYNC_META_KEY && value.length > 330;
            await tick(1500);
            expect(here()).toEqual(both);
            roomy();
            await reopen(ME, server);
            expect(here()).toEqual(both);
            expect(there()).toEqual(both);
        });

        it('what does not fit is downloaded again only for a new version or when there is room', async () => {
            const gets = () => server.calls.filter((c) => c.startsWith('get')).length;
            /** Mở lại trang rồi quay về thẻ vài lần: số lần tải. */
            const visits = async () => {
                await reopen(ME, server);
                const before = gets();
                for (let i = 0; i < 3; i += 1) {
                    await sync.pull();
                    await tick(60_000);
                }
                return gets() - before;
            };
            for (let n = 1; n <= 20; n += 1) put(n, long('d'));
            quota(20_000);
            await start();
            await tick(60_000);
            const fits = here().length;
            expect(fits).toBeLessThan(15);
            server.calls.length = 0;
            expect(await visits()).toBe(0);
            expect(gets()).toBe(0);
            expect(only('storageFull')).toHaveLength(1);
            expect(sync.status().state).toBe('pending');

            // Có chỗ cho đúng một nháp.
            quota(20_000 + long('d').length + 700);
            await sync.pull();
            await tick(60_000);
            expect(here()).toHaveLength(fits + 1);
            expect(gets()).toBeLessThanOrEqual(2);

            // Bản mới trên máy chủ nhỏ hơn nhiều, và giờ thì vừa.
            const missing = [...server.docs.values()].find(
                (d) => storage.getItem(DRAFT_PREFIX + d.ref.key) === null,
            )!;
            const n = Number((missing.body as Draft).name.slice(1));
            put(n, 'short', 2);
            await sync.pull();
            await tick(60_000);
            expect(local(keyOf(n)).source).toBe('short');

            roomy();
            await sync.pull();
            await tick(60_000);
            expect(here()).toHaveLength(20);
            expect(sync.status()).toMatchObject({ state: 'idle', dirty: 0 });
        });

        it('a clash that does not fit is not downloaded again, not even after more edits here', async () => {
            await clash({ source: long('m') }, { source: long('t') });
            quota(used() + 500);
            await tick(1500);
            server.calls.length = 0;
            edit(X, draft(1, long('n')));
            await sync.pull();
            await tick(60_000);
            expect(server.calls).toEqual(['sync']);
            expect(here()).toEqual([`N1: ${long('n')}`]);
            roomy();
            await sync.pull();
            await tick(60_000);
            expect(there()).toEqual([`N1 (2): ${long('n')}`, `N1: ${long('t')}`]);
        });

        it('for all drafts of the account: the rest comes first, nothing is sent or deleted', async () => {
            for (let n = 1; n <= 20; n += 1) put(n, long('d'));
            server.set('workspace', { a: long('w').repeat(3) });
            server.set('drawings', drawings([line('d1')]), 1, 'FPT');
            quota(20_000);
            await start();
            await tick(120_000);
            expect(local(WS)).toEqual({ a: long('w').repeat(3) });
            expect(ids(FPT)).toEqual(['d1']);
            const fits = here().length;
            expect(fits).toBeGreaterThan(3);
            expect(fits).toBeLessThan(20);
            const told = only('storageFull').flatMap((e) => ('keys' in e ? e.keys : []));
            expect(told).toHaveLength(20 - fits);
            expect(server.writes()).toEqual([]);
            expect(await sync.signOut()).toBe(true);
            expect(server.docs.size).toBe(22);
        });
    });

    describe('in a pull of more than 100 documents', () => {
        const gets = () => server.calls.filter((c) => c.startsWith('get'));
        /** `n` mã có hình và nháp X đổi ở cả hai nơi, trên một máy chưa biết tài khoản này có gì. */
        const large = (n: number) => {
            sync.stop();
            storage = new MemoryStorage();
            server = new Server();
            locks = serialLocks();
            events.length = 0;
            putMeta({});
            for (let i = 0; i < n; i += 1)
                server.set('drawings', drawings([line(`d${i}`)]), 1, `S${i}`);
            put(1, 'theirs');
            storage.setItem(X, JSON.stringify(draft(1, 'mine')));
        };

        it.each([
            [150, 12_000],
            [250, 30_000],
            [90, 9000],
        ])('a clash and %i drawings in a storage of %i stop asking', async (n, room) => {
            large(n);
            quota(room);
            await start();
            await tick(600_000);
            expect(gets()[0]).toBe(`get customIndicators/${idOf(1)}`);
            expect(gets()).toHaveLength(n + 1);
            const calls = server.calls.length;
            await tick(3_600_000);
            expect(server.calls).toHaveLength(calls);
            roomy();
            for (let i = 0; i < 3; i += 1) {
                await sync.pull();
                await tick(300_000);
            }
            expect(here()).toEqual(both);
            expect(there()).toEqual(both);
            expect(stored()).toHaveLength(n);
        });

        it('random sizes: always stops, and has everything once there is room', async () => {
            let seed = 20261230;
            const rnd = (n: number) => {
                seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
                return (seed >>> 12) % n;
            };
            for (let run = 0; run < 12; run += 1) {
                const n = 90 + rnd(200);
                large(n);
                for (let i = 0; i < n; i += 1)
                    if (rnd(12) === 0)
                        server.set('drawings', { i, pad: 'x'.repeat(3000) }, 1, `S${i}`);
                const drafts = 2 + rnd(40);
                for (let i = 2; i <= drafts; i += 1) put(i, 'd'.repeat(rnd(400)));
                quota(6000 + rnd(50_000));
                void start();
                // Máy khác vẫn sửa trong lúc các lượt nối nhau.
                for (let i = 0; i < 4; i += 1) {
                    await tick(40_000);
                    server.set('drawings', drawings([line(`new${i}`)]), 100 + i, `S${rnd(n)}`);
                }
                await tick(900_000);
                const calls = server.calls.length;
                await tick(3_600_000);
                expect(server.calls.length - calls, `run ${run}`).toBe(0);
                roomy();
                for (let i = 0; i < 5; i += 1) {
                    await sync.pull();
                    await tick(300_000);
                }
                expect(stored(), `run ${run}`).toHaveLength(n);
                expect(here(), `run ${run}`).toEqual(there());
                expect(here(), `run ${run}`).toHaveLength(drafts + 1);
                expect(here(), `run ${run}`).toEqual(expect.arrayContaining(both));
                expect(sync.status(), `run ${run}`).toMatchObject({ state: 'idle', dirty: 0 });
            }
        }, 60_000);
    });

    it('a browser killed at any moment of a split ends with exactly the two drafts', async () => {
        await clash();
        const [device, account] = [new Map(storage.data), server.docs];
        const states: Map<string, string>[] = [];
        for (const name of ['setItem', 'removeItem'] as const) {
            const real = storage[name].bind(storage) as (k: string, v: string) => void;
            storage[name] = (k: string, v?: string) => {
                real(k, v!);
                states.push(new Map(storage.data));
            };
        }
        await sync.flush();
        expect(states.length).toBeGreaterThan(3);
        expect(device.size).toBeGreaterThan(0);
        for (const [i, state] of states.entries()) {
            storage = new MemoryStorage();
            storage.data = new Map(state);
            const its = new Server();
            // Trình duyệt sập trước khi gửi được gì, hay sau khi máy chủ đã nhận bản tách.
            its.docs = new Map(account);
            await reopen(ME, its);
            expect(here(), `step ${i}`).toEqual(both);
            expect(there(), `step ${i}`).toEqual(both);
        }
    });

    describe('on two sides at once', () => {
        /** Một tab hay một máy nữa: bản thứ hai của module, với kho và cửa sổ riêng nếu cần. */
        const second = async (its: MemoryStorage) => {
            vi.resetModules();
            const other = await import('./sync');
            const target = new EventTarget();
            await other.start(
                ME,
                deps({ storage: its, target, locks: null, pageConsumed: () => false }),
            );
            return other;
        };

        it('two tabs without a lock make one copy', async () => {
            await clash();
            const gate = until();
            server.after = (c) => (c === 'sync' ? gate.promise : undefined);
            const other = second(storage);
            const pulling = sync.pull();
            await tick(1500);
            gate.open();
            await Promise.all([pulling, other]);
            await tick(120_000);
            (await other).stop();
            expect(here()).toEqual(both);
            expect(there()).toEqual(both);
        });

        it.each([
            ['the same edit', 'mine', ['mine', 'theirs']],
            ['different edits', 'other', ['mine', 'other', 'theirs']],
        ])('two devices with %s settle without endless copies', async (_name, source, all) => {
            const sources = (names: string[]) => names.map((n) => n.split(': ')[1]).sort();
            await clash();
            const [first, device] = [storage, new MemoryStorage()];
            device.data = new Map(storage.data);
            device.setItem(X, JSON.stringify(draft(1, source, { updatedAt: 'later' })));
            const other = await second(device);
            await tick(120_000);
            for (let round = 0; round < 3; round += 1) {
                await Promise.all([sync.pull(), other.pull()]);
                await tick(120_000);
            }
            const writes = server.writes().length;
            await Promise.all([sync.pull(), other.pull()]);
            await tick(120_000);
            other.stop();
            expect(server.writes()).toHaveLength(writes);
            for (const its of [device, first]) {
                storage = its;
                expect(here()).toEqual(there());
            }
            expect(sources(there())).toEqual(all);
        });
    });

    it('unsent drafts wait for their owner after sign-out and meet newer ones as two drafts', async () => {
        await clash();
        edit(keyOf(2), draft(2, 'new'));
        server.before = () => fail(0, 'NETWORK');
        expect(await sync.signOut()).toBe(false);
        expect(here()).toEqual([]);
        expect(Object.keys(kept()).sort()).toEqual([X, keyOf(2)]);
        const mine = server;
        mine.before = () => null;
        const b = await reopen(8);
        expect(there(b)).toEqual([]);
        await sync.signOut();
        await reopen(ME, mine);
        expect(here()).toEqual([...both, 'N2: new']);
        expect(there(mine)).toEqual([...both, 'N2: new']);
    });

    it('a copy that another device already made and changed is left alone', async () => {
        await clash();
        const { id } = splitConflict(JSON.stringify(draft(1, 'theirs')), storage.getItem(X)!, [])!;
        server.set('customIndicators', draft(1, 'changed there', { id, name: 'Other' }), 5, id);
        await tick(1500);
        const all = ['N1 (2): mine', 'N1: theirs', 'Other: changed there'];
        expect(here()).toEqual(all);
        expect(there()).toEqual(all);
    });

    it('a page that still shows a draft of the last account cannot save it into the next one', async () => {
        put(1, 'private');
        put(3, 'on both accounts');
        await start();
        await tick();
        edit(X, draft(1, 'private too'));
        sync.stop();
        consumed = true;
        const b = new Server();
        put(3, 'on both accounts', 1, {}, b);
        await reopen(8, b);
        expect(here()).toEqual(['N3: on both accounts']);
        edit(X, draft(1, 'private, saved again'));
        await tick(20_000);
        expect(there(b)).toEqual(['N3: on both accounts']);
        expect(here()).toEqual(['N3: on both accounts']);
        expect(only('dropped').at(-1)).toEqual({ type: 'dropped', keys: [X] });
        // Nháp của chính người này thì vẫn lưu được.
        edit(keyOf(2), draft(2, 'mine'));
        edit(keyOf(3), draft(3, 'mine too'));
        await tick(20_000);
        expect(there(b)).toEqual(['N2: mine', 'N3: mine too']);
    });

    describe('text not saved yet', () => {
        const typed = '{"source":"typing"}';
        const buffer = () => sessionStorage.getItem(EDITOR_BUFFER_KEY);
        beforeEach(() => sessionStorage.clear());
        afterEach(() => sessionStorage.clear());
        /** Mở một trang trong thẻ này, theo thứ tự của `boot.ts`; trả chữ trình soạn đọc được. */
        const open = async (userId: number | null, its?: Server) => {
            sync.stop();
            claimEditorBuffer(userId);
            if (userId === null) sync.cleanupSignedOut(deps());
            else await reopen(userId, its);
            return buffer();
        };
        const tabValues = () =>
            Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i)!).map(
                (key) => [key, sessionStorage.getItem(key)!] as const,
            );
        const edited = () => {
            sessionStorage.setItem(EDITOR_BUFFER_KEY, typed);
            edit(X, draft(1, 'not sent'));
        };

        it('sign-out clears it in its own tab', async () => {
            await open(ME);
            sessionStorage.setItem(EDITOR_BUFFER_KEY, typed);
            sessionStorage.setItem(ALERT_FORM_KEY, typed);
            expect(await sync.signOut()).toBe(true);
            expect(JSON.stringify(tabValues())).not.toContain('typing');
        });

        it('a second tab does not show it after the sign-out, and never gives it to the next account', async () => {
            await open(ME);
            sessionStorage.setItem(EDITOR_BUFFER_KEY, typed);
            const secondTab = tabValues();
            expect(await sync.signOut()).toBe(true);
            for (const [key, value] of secondTab) sessionStorage.setItem(key, value);

            // Khách lưu thứ trình soạn đang hiện: nháp đó sẽ lên tài khoản đăng nhập kế tiếp.
            const shown = await open(null);
            if (shown !== null) edit(keyOf(2), draft(2, shown));
            expect(shown).toBeNull();
            const b = new Server();
            expect(await open(8, b)).toBeNull();
            expect(there(b)).toEqual([]);
            expect(await open(ME)).toBe(typed);
        });

        it('a sign-out with unsent work leaves it to the user who stays, and to nobody else', async () => {
            await open(ME);
            server.before = () => fail(0, 'NETWORK');
            edited();
            expect(await sync.signOut()).toBe(false);
            expect(await open(ME)).toBe(typed);
            expect(await open(null)).toBeNull();
            expect(await open(8)).toBeNull();
            expect(await open(ME)).toBe(typed);
        });

        it('an expired session shows it to its owner only', async () => {
            await open(ME);
            edited();
            expect(await open(null)).toBeNull();
            expect(await open(ME)).toBe(typed);
            expect(await open(8)).toBeNull();
        });

        it('typed before signing in stays', async () => {
            await open(null);
            sessionStorage.setItem(EDITOR_BUFFER_KEY, typed);
            expect(await open(ME)).toBe(typed);
        });
    });
});

describe('two accounts on one browser', () => {
    const OTHER = 8;
    /** Tab khác đăng nhập tài khoản khác: xoá sạch rồi ghi dữ liệu của nó. */
    const switchAccount = () => {
        storage.clear();
        storage.setItem(WS, '{"b":1}');
        storage.setItem(
            SYNC_META_KEY,
            JSON.stringify({ ...emptyMeta(OTHER), docs: { 'workspace/default': { v: 5 } } }),
        );
        return new Map(storage.data);
    };

    it('wipes the other account without a backup and pushes nothing of it', async () => {
        storage.setItem(WS, '{"theirs":1}');
        storage.setItem(FPT, JSON.stringify(drawings([line('d1')])));
        storage.setItem(LISTS, JSON.stringify(lists(list('default', ['FPT']))));
        const v = { v: 1, dirty: true as const };
        putMeta({ userId: OTHER, docs: { 'workspace/default': v, 'drawings/FPT': v } });
        consumed = true;
        const seen: (string | null)[] = [];
        const listen = (e: Event) => seen.push((e as StorageEvent).key);
        window.addEventListener('storage', listen);
        await start();
        await tick(20_000);
        window.removeEventListener('storage', listen);
        expect(storage.getItem(WS)).toBeNull();
        expect(storage.getItem(FPT)).toBeNull();
        expect(storage.getItem(LOCAL_BACKUP_KEY)).toBeNull();
        expect(meta().userId).toBe(ME);
        expect(server.docs.size).toBe(0);
        expect([...server.lists.values()].flatMap((l) => l.symbols)).toEqual([]);
        // Trang đang giữ dữ liệu cũ trong bộ nhớ phải bỏ nó: danh mục và hình qua sự kiện, còn lại
        // qua thông báo tải lại.
        expect(seen).toEqual(expect.arrayContaining([LISTS, FPT]));
        expect(local(LISTS).lists).toEqual([list('default')]);
        expect(events).toContainEqual({ type: 'late', keys: [WS] });

        // Phiên của người kia hết giữa chừng: việc chưa gửi của họ được cất, chờ họ về. Trong đó có thể
        // có việc của một khách dùng máy sau đó, nên phải nói là nó không còn ở đây.
        expect(only('dropped')).toEqual([
            { type: 'dropped', keys: expect.arrayContaining([WS, FPT, LISTS]) },
        ]);
        expect(kept(OTHER)).toMatchObject({ [WS]: { theirs: 1 }, [LISTS]: {} });
        const theirs = new Server();
        theirs.set('workspace', { theirs: 0 });
        consumed = false;
        await reopen(OTHER, theirs);
        expect(theirs.docs.get('workspace/default')?.body).toEqual({ theirs: 1 });
        expect(theirs.lists.get('default')?.symbols).toEqual(['FPT']);
    });

    it('unsent work of the other account that cannot be moved stops the sync, not the work', async () => {
        storage.setItem(WS, '{"theirs":1}');
        putMeta({ userId: OTHER, docs: { 'workspace/default': { v: 1, dirty: true } } });
        server.set('shortcuts', { mine: 1 });
        storage.refuse = (key) => key === keptKeyOf(OTHER);
        await start();
        await tick(20_000);
        expect(local(WS)).toEqual({ theirs: 1 });
        expect(meta().userId).toBe(OTHER);
        expect(stored()).toEqual([WS]);
        expect(only('storageFull')).toEqual([{ type: 'storageFull', keys: [] }]);
        roomy();
        await sync.pull();
        expect(kept(OTHER)).toEqual({ [WS]: { theirs: 1 } });
        expect(local('merix.shortcuts')).toEqual({ mine: 1 });
    });

    it('account work in the backup is seen by its owner only, and leaves with the next account', async () => {
        storage.setItem('merix.shortcuts', '{"browser":1}');
        server.set('drawings', drawings([line('srv')]), 1, 'FPT');
        server.set('shortcuts', { a: 1 });
        server.before = () => fail(0, 'NETWORK');
        await start();
        edit(FPT, drawings([line('private')]));
        server.before = () => null;
        await tick(20_000);
        const seenBy = (userId: number | null) =>
            backupEntries(storage.getItem(LOCAL_BACKUP_KEY), userId).map((e) => e.key);
        expect(backups().map((e) => [e.key, e.owner])).toEqual([
            ['merix.shortcuts', undefined],
            [FPT, ME],
        ]);
        expect(seenBy(ME)).toEqual(['merix.shortcuts', FPT]);
        expect(seenBy(OTHER)).toEqual(['merix.shortcuts']);
        expect(seenBy(null)).toEqual(['merix.shortcuts']);
        expect(await sync.signOut()).toBe(true);
        await reopen(ME, server);
        expect(seenBy(ME)).toHaveLength(2);
        await reopen(OTHER);
        expect(backups().map((e) => e.key)).toEqual(['merix.shortcuts']);
    });

    it.each([false, true])(
        'a page that still shows the wiped account cannot write it into the new one (server copy: %s)',
        async (has) => {
            storage.setItem(WS, '{"theirs":1}');
            putMeta({ userId: OTHER, docs: { 'workspace/default': { v: 1 } } });
            if (has) server.set('workspace', { mine: 1 });
            consumed = true;
            await start();
            await tick();
            events.length = 0;
            edit(WS, { theirs: 1, edited: 1 });
            expect(storage.getItem(WS)).toBeNull();
            expect(events).toEqual([{ type: 'dropped', keys: [WS] }]);
            await tick(20_000);
            expect(server.writes().filter((c) => c.includes('workspace'))).toEqual([]);
            consumed = false;
            await reopen(ME, server);
            expect(local(WS)).toEqual(has ? { mine: 1 } : null);
            expect(server.docs.size).toBe(has ? 1 : 0);
        },
    );

    it('lists of the wiped account that the page could not be rid of are not written back', async () => {
        const theirs = lists(list('default', ['THEIRS']));
        storage.setItem(LISTS, JSON.stringify(theirs));
        putMeta({ userId: OTHER });
        consumed = true;
        // Không ghi được bản rỗng thì trang vẫn giữ danh mục cũ trong bộ nhớ.
        storage.refuse = (key) => key === LISTS;
        await start();
        roomy();
        events.length = 0;
        edit(LISTS, theirs);
        expect(storage.getItem(LISTS)).toBeNull();
        expect(only('dropped')).toEqual([{ type: 'dropped', keys: [LISTS] }]);
        await sync.pull();
        edit(LISTS, lists(list('default', ['MINE'])));
        await tick(1500);
        expect(server.lists.get('default')?.symbols).toEqual(['MINE']);
    });

    it('an edit over the data of another account before the first pull is dropped with a notice', async () => {
        storage.setItem(WS, '{"theirs":1}');
        putMeta({ userId: OTHER, docs: { 'workspace/default': { v: 3 } } });
        server.before = () => fail(0, 'NETWORK');
        await start();
        edit(WS, { theirs: 1, edited: 1 });
        expect(only('dropped')).toEqual([{ type: 'dropped', keys: [WS] }]);
        // Bản của người kia trở lại: đó có thể là việc họ chưa gửi được.
        expect(local(WS)).toEqual({ theirs: 1 });
        const theirs = new Server();
        theirs.set('workspace', { theirs: 0 }, 3);
        await reopen(OTHER, theirs);
        expect(theirs.docs.get('workspace/default')?.body).toEqual({ theirs: 1 });
    });

    it('corrupt marks that still name another account wipe its data', async () => {
        storage.setItem(WS, '{"theirs":1}');
        storage.setItem(SYNC_META_KEY, '{"version":9,"userId":8}');
        await start();
        await tick(20_000);
        expect(storage.getItem(WS)).toBeNull();
        expect(storage.getItem(LOCAL_BACKUP_KEY)).toBeNull();
        expect(server.docs.size).toBe(0);
    });

    it('does not wipe anything before the server has answered', async () => {
        storage.setItem(WS, '{"theirs":1}');
        putMeta({ userId: OTHER });
        server.before = () => fail(0, 'NETWORK');
        await start();
        expect(local(WS)).toEqual({ theirs: 1 });
    });

    it('a user change while a pull is in flight applies nothing', async () => {
        server.set('workspace', { a: 1 });
        await start();
        await tick();
        server.set('workspace', { a: 2 }, 2);
        for (const at of ['sync', 'get']) {
            sync.stop();
            storage.clear();
            locks = serialLocks();
            server.after = () => {};
            await start();
            server.set('workspace', { a: at }, server.docs.get('workspace/default')!.version + 1);
            const gate = until();
            server.after = (c) => (c.startsWith(at) ? gate.promise : undefined);
            const pulling = sync.pull();
            await tick();
            const theirs = switchAccount();
            gate.open();
            await pulling;
            await tick(300_000);
            expect(storage.data).toEqual(theirs);
        }
        expect(server.writes()).toEqual([]);
    });

    it('a user change during the first pull is not wiped by the old page', async () => {
        const gate = until();
        server.after = () => gate.promise;
        const starting = start();
        await tick();
        const theirs = switchAccount();
        gate.open();
        await starting;
        await tick(300_000);
        expect(storage.data).toEqual(theirs);
    });

    it('a user change while a push is in flight sends nothing more and leaves the new data', async () => {
        await start();
        await tick();
        const gate = until();
        server.after = () => gate.promise;
        edit(WS, { a: 1 });
        edit(FPT, drawings([line('d1')]));
        await tick(1500);
        expect(server.writes()).toHaveLength(1);
        const theirs = switchAccount();
        gate.open();
        await tick(300_000);
        expect(server.writes()).toHaveLength(1);
        expect(storage.data).toEqual(theirs);
    });

    it('a user change during the 401 pause cancels the retry', async () => {
        await start();
        await tick();
        server.before = () => fail(401);
        edit(WS, { a: 1 });
        await tick(1500);
        switchAccount();
        server.before = () => null;
        await tick(300_000);
        expect(server.writes()).toHaveLength(1);
        expect(server.docs.size).toBe(0);
    });

    /** B vừa đăng nhập ở tab khác, chưa kéo xong: cookie là của B, dữ liệu trên máy còn của A. */
    const signInElsewhere = () => (server.before = () => fail(401, 'ACCOUNT_MISMATCH'));
    /** Trang không còn gọi mạng nữa, dù người dùng làm gì. */
    const expectSilent = async () => {
        const sent = server.calls.length;
        edit('merix.shortcuts', { version: 1 });
        setVisibility('hidden');
        await tick(300_000);
        setVisibility('visible');
        await sync.pull();
        await sync.flush();
        window.dispatchEvent(new Event('pagehide'));
        await tick(300_000);
        expect(server.calls).toHaveLength(sent);
        expect(types().filter((t) => t === 'accountChanged')).toHaveLength(1);
        expect(types()).not.toContain('signedOut');
    };

    it('a push refused because another user signed in stops the page and keeps the data', async () => {
        await start();
        await tick();
        signInElsewhere();
        edit(WS, { a: 1 });
        await tick(20_000);
        // Không thử lại như 401 thường.
        expect(server.writes()).toHaveLength(1);
        expect(local(WS)).toEqual({ a: 1 });
        expect(meta().docs['workspace/default']).toMatchObject({ v: 0, dirty: true });
        await expectSilent();
        expect(server.docs.size).toBe(0);
    });

    it.each(['sync', 'get'])(
        'a pull refused because another user signed in (at %s) changes nothing',
        async (at) => {
            server.set('workspace', { a: 1 });
            server.set('drawings', drawings([line('d1')]), 1, 'FPT');
            await start();
            await tick();
            server.set('workspace', { b: 1 }, 2);
            const before = new Map(storage.data);
            server.before = (c) => (c.startsWith(at) ? fail(401, 'ACCOUNT_MISMATCH') : null);
            await sync.pull();
            await tick(20_000);
            expect(storage.data).toEqual(before);
            await expectSilent();
        },
    );

    it('a slow page of the old account neither wipes nor pollutes the new one', async () => {
        const theirs = switchAccount();
        signInElsewhere();
        await start();
        expect(storage.data).toEqual(theirs);
        edit(WS, { a: 'old account' });
        expect(storage.data).toEqual(theirs);
        edit(FPT, drawings([line('old account')]));
        expect(storage.data).toEqual(theirs);
    });

    it('page hide sends nothing once the browser belongs to another account', async () => {
        await start();
        await tick();
        edit(WS, { a: 1 });
        switchAccount();
        window.dispatchEvent(new Event('pagehide'));
        expect(server.writes()).toEqual([]);
    });

    it('a page of the old account cannot leave its data in the new account', async () => {
        await start();
        await tick();
        switchAccount();
        edit(WS, { a: 'old account' });
        edit(FPT, drawings([line('d1')]));
        edit(LISTS, lists(list('default', ['FPT'])));
        edit('merix.lastSymbol', 'FPT');
        for (const key of [WS, FPT, LISTS]) expect(storage.getItem(key)).toBeNull();
        // Khoá không đồng bộ là của trình duyệt.
        expect(local('merix.lastSymbol')).toBe('FPT');
        expect(meta()).toMatchObject({
            userId: OTHER,
            docs: { 'workspace/default': { v: 5, refetch: true } },
        });
    });
});
