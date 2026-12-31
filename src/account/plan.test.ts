import type { Drawing } from '@merix/chart';
import { sessionTime } from '@merix/market';
import { describe, expect, it, vi } from 'vitest';
import { readWatchlists, type NamedWatchlist } from '../terminal/workspace/watchlists';
import type { SyncMeta } from './meta';
import {
    accountHasLists,
    composeWatchlists,
    diffLists,
    listDigest,
    listPositions,
    mergeDrawings,
    mergeList,
    planPull,
    type LocalView,
    type ServerDocMeta,
    type ServerList,
    type SyncSnapshot,
} from './plan';
import type { DocKind } from './units';

const view = (data: Record<string, string> = {}): LocalView => ({
    get: (k) => data[k] ?? null,
    keys: () => Object.keys(data),
});
const doc = (kind: DocKind, version: number, key = 'default'): ServerDocMeta => ({
    kind,
    key,
    version,
    updatedAt: '',
});
const slist = (id: string, position: number, symbols: string[] = [], version = 1): ServerList => ({
    id,
    name: id === 'default' ? '' : id,
    position,
    sort: null,
    symbols,
    version,
    updatedAt: '',
});
const snap = (documents: ServerDocMeta[] = [], watchlists: ServerList[] = []): SyncSnapshot => ({
    documents,
    watchlists,
});
const meta = (docs: SyncMeta['docs'] = {}, lists: SyncMeta['lists'] = {}): SyncMeta => ({
    version: 1,
    userId: 7,
    docs,
    lists,
    lastSyncAt: null,
});
const llist = (id: string, symbols: string[] = []): NamedWatchlist => ({
    id,
    name: id === 'default' ? '' : id,
    symbols,
    sort: null,
});
const stored = (lists: NamedWatchlist[], active = 0, columns: string[] | null = null) =>
    JSON.stringify({ version: 1, lists, active, columns });
const synced = (list: NamedWatchlist, position: number, v = 1) => ({
    v,
    digest: listDigest(list, position),
});

const WS = 'workspace/default';
const DRAFT = '0b0c1d2e-0000-4000-8000-000000000000';
const ref = (kind: DocKind, key = 'default') => ({ kind, key });
const local = view({ 'merix.workspace': '{"a":1}' });

describe('planPull: documents', () => {
    it('unchanged versions do nothing', () => {
        const p = planPull(local, meta({ [WS]: { v: 2 } }), snap([doc('workspace', 2)]), 7);
        expect(p).toMatchObject({
            wipeFirst: false,
            fetchDocs: [],
            conflictDocs: [],
            removeKeys: [],
            pushDocs: [],
            watchlists: null,
            pushLists: [],
            deleteLists: [],
            conflictLists: [],
            backup: null,
        });
        expect(p.meta.docs).toEqual({ [WS]: { v: 2 } });
    });

    it('a newer server doc is fetched when the device copy is clean', () => {
        const p = planPull(local, meta({ [WS]: { v: 2 } }), snap([doc('workspace', 3)]), 7);
        expect(p.fetchDocs).toEqual([ref('workspace')]);
        expect(p.meta.docs[WS]).toEqual({ v: 2 });
    });

    it('a dirty doc with the same version is pushed', () => {
        const m = meta({ [WS]: { v: 2, dirty: true } });
        const p = planPull(local, m, snap([doc('workspace', 2)]), 7);
        expect(p.pushDocs).toEqual([ref('workspace')]);
        expect(p.fetchDocs).toEqual([]);
    });

    it('a too large doc waits for its next change', () => {
        const m = meta({ [WS]: { v: 2, dirty: true, error: 'tooLarge' } });
        expect(planPull(local, m, snap([doc('workspace', 2)]), 7).pushDocs).toEqual([]);
    });

    it('a dirty doc against a newer server version is a conflict', () => {
        const m = meta({ [WS]: { v: 2, dirty: true } });
        const p = planPull(local, m, snap([doc('workspace', 3)]), 7);
        expect(p.conflictDocs).toEqual([ref('workspace')]);
        expect(p.fetchDocs).toEqual([]);
        expect(p.pushDocs).toEqual([]);
    });

    it('refetch forces a fetch', () => {
        const m = meta({ [WS]: { v: 2, refetch: true } });
        const p = planPull(local, m, snap([doc('workspace', 2)]), 7);
        expect(p.fetchDocs).toEqual([ref('workspace')]);
    });

    it('a doc deleted elsewhere is removed unless it is dirty drawings', () => {
        const l = view({
            'merix.workspace': '{}',
            'merix.shortcuts': '{}',
            'merix.drawings.FPT': '{}',
        });
        const m = meta({
            [WS]: { v: 2 },
            'shortcuts/default': { v: 1, dirty: true },
            'drawings/FPT': { v: 4, dirty: true },
        });
        const p = planPull(l, m, snap(), 7);
        expect(p.removeKeys.sort()).toEqual(['merix.shortcuts', 'merix.workspace']);
        expect(p.conflictDocs).toEqual([ref('shortcuts')]);
        expect(p.pushDocs).toEqual([ref('drawings', 'FPT')]);
        expect(p.meta.docs).toEqual({ 'drawings/FPT': { v: 0, dirty: true } });
    });

    it('a new device doc is pushed with version 0', () => {
        const p = planPull(local, meta(), snap(), 7);
        expect(p.pushDocs).toEqual([ref('workspace')]);
        expect(p.meta.docs[WS]).toEqual({ v: 0, dirty: true });
    });

    it('drawings unknown to meta are merged, never overwritten', () => {
        const l = view({ 'merix.drawings.FPT': '{}' });
        const p = planPull(l, meta(), snap([doc('drawings', 3, 'FPT')]), 7);
        expect(p.conflictDocs).toEqual([ref('drawings', 'FPT')]);
        expect(p.fetchDocs).toEqual([]);
    });

    it('a draft deleted on the server but edited here is pushed again', () => {
        const l = view({ [`merix.customIndicators.${DRAFT}`]: '{}' });
        const id = `customIndicators/${DRAFT}`;
        const p = planPull(l, meta({ [id]: { v: 4, dirty: true } }), snap(), 7);
        expect(p.pushDocs).toEqual([ref('customIndicators', DRAFT)]);
        expect(p.removeKeys).toEqual([]);
        expect(p.conflictDocs).toEqual([]);
        expect(p.meta.docs).toEqual({ [id]: { v: 0, dirty: true } });
        // Không sửa gì thì xoá theo.
        const clean = planPull(l, meta({ [id]: { v: 4 } }), snap(), 7);
        expect(clean.removeKeys).toEqual([`merix.customIndicators.${DRAFT}`]);
    });

    it('a draft unknown to meta is a conflict, never overwritten', () => {
        const l = view({ [`merix.customIndicators.${DRAFT}`]: '{}' });
        const p = planPull(l, meta(), snap([doc('customIndicators', 3, DRAFT)]), 7);
        expect(p.conflictDocs).toEqual([ref('customIndicators', DRAFT)]);
        expect(p.fetchDocs).toEqual([]);
    });

    it('server documents that map to no local key are ignored', () => {
        const s = snap([doc('drawings', 1, 'fpt'), doc('workspace', 1, 'other')]);
        expect(planPull(view(), meta(), s, 7).fetchDocs).toEqual([]);
    });
});

describe('planPull: too large and aliasing', () => {
    it('a too large doc that was never pushed is not sent again', () => {
        const big = { v: 0, dirty: true, error: 'tooLarge' } as const;
        const p = planPull(local, meta({ [WS]: big }), snap(), 7);
        expect(p.pushDocs).toEqual([]);
        expect(p.meta.docs[WS]).toEqual(big);
        const gone = planPull(
            view({ 'merix.drawings.FPT': '{}' }),
            meta({ 'drawings/FPT': { ...big, v: 2 } }),
            snap(),
            7,
        );
        expect(gone.pushDocs).toEqual([]);
        expect(gone.meta.docs['drawings/FPT']).toEqual(big);
    });

    it('shares no entry with the input meta', () => {
        const m = meta({ [WS]: { v: 2 } }, { default: synced(llist('default'), 0) });
        const before = structuredClone(m);
        const p = planPull(
            view({ 'merix.workspace': '{}', 'merix.watchlists': stored([llist('default')]) }),
            m,
            snap([doc('workspace', 2)], [slist('default', 0)]),
            7,
        );
        p.meta.docs[WS]!.v = 9;
        p.meta.lists.default!.v = 9;
        expect(m).toEqual(before);
    });
});

describe('planPull: first sign-in', () => {
    it('first sign-in on an empty account pushes everything and writes no backup', () => {
        const l = view({
            'merix.workspace': '{}',
            'merix.drawings.FPT': '{}',
            'merix.watchlists': stored([llist('default', ['FPT']), llist('a')]),
            'merix.lastSymbol': 'FPT',
        });
        const p = planPull(l, null, snap(), 7);
        expect(p.pushDocs).toEqual([ref('workspace'), ref('drawings', 'FPT')]);
        expect(p.pushLists).toEqual(['default', 'a']);
        expect(p.watchlists).toBeNull();
        expect(p.backup).toBeNull();
        expect(p.removeKeys).toEqual([]);
        expect(p.meta.userId).toBe(7);
        expect(p.meta.lists.a).toMatchObject({ v: 0, dirty: true });
    });

    it('first sign-in keeps drafts the account does not have', () => {
        const other = DRAFT.replace('0', '1');
        const l = view({ [`merix.customIndicators.${DRAFT}`]: '{}' });
        const p = planPull(l, null, snap([doc('customIndicators', 2, other)]), 7);
        expect(p.pushDocs).toEqual([ref('customIndicators', DRAFT)]);
        expect(p.fetchDocs).toEqual([ref('customIndicators', other)]);
        expect(p.removeKeys).toEqual([]);
        expect(p.backup).toBeNull();
    });

    it('first sign-in on an account with data takes it and backs up only the replaced units', () => {
        const l = view({ 'merix.workspace': '{"a":1}', 'merix.indicatorSets': '[]' });
        const p = planPull(l, null, snap([doc('workspace', 5)]), 7);
        expect(p.fetchDocs).toEqual([ref('workspace')]);
        expect(p.pushDocs).toEqual([ref('indicatorSets')]);
        expect(p.backup).toEqual({ 'merix.workspace': '{"a":1}' });
        // Tải hỏng thì lượt kéo sau vẫn lấy bản máy chủ.
        expect(p.meta.docs[WS]).toEqual({ v: 0, refetch: true });
        expect(planPull(l, p.meta, snap([doc('workspace', 5)]), 7).fetchDocs).toEqual([
            ref('workspace'),
        ]);
    });

    it('first sign-in with server lists takes all lists and backs up the device lists', () => {
        const raw = stored([llist('default', ['FPT']), llist('mine', ['SSI'])]);
        const p = planPull(
            view({ 'merix.watchlists': raw }),
            null,
            snap([], [slist('default', 0, ['VCB']), slist('a', 1)]),
            7,
        );
        expect(p.watchlists!.lists.map((l) => l.id)).toEqual(['default', 'a']);
        expect(p.pushLists).toEqual([]);
        expect(p.backup).toEqual({ 'merix.watchlists': raw });
        expect(p.meta.lists.a).toEqual(synced(llist('a'), 1));
    });

    it('an empty default list on the server does not count as data', () => {
        expect(accountHasLists([slist('default', 0)])).toBe(false);
        expect(accountHasLists([slist('default', 0, ['FPT'])])).toBe(true);
        expect(accountHasLists([slist('default', 0), slist('a', 1)])).toBe(true);
        const raw = stored([llist('default', ['FPT'])]);
        const p = planPull(
            view({ 'merix.watchlists': raw }),
            null,
            snap([], [slist('default', 0, [], 3)]),
            7,
        );
        expect(p.pushLists).toEqual(['default']);
        expect(p.meta.lists.default).toMatchObject({ v: 3, dirty: true });
        expect(p.watchlists).toBeNull();
        expect(p.backup).toBeNull();
    });

    it('the legacy list is written under the new key before it is pushed', () => {
        const p = planPull(view({ 'merix-watchlist': '["FPT"]' }), null, snap(), 7);
        expect(p.watchlists!.lists[0]!.symbols).toEqual(['FPT']);
        expect(p.pushLists).toEqual(['default']);
    });

    it('backs up both watchlist keys before the account replaces them', () => {
        const l = view({ 'merix.watchlists': '{', 'merix-watchlist': '["FPT"]' });
        const p = planPull(l, null, snap([], [slist('default', 0, ['VCB'])]), 7);
        expect(p.backup).toEqual({ 'merix.watchlists': '{', 'merix-watchlist': '["FPT"]' });
    });

    it('a corrupt watchlist key is backed up before it is overwritten', () => {
        const p = planPull(
            view({ 'merix.watchlists': '{' }),
            meta(),
            snap([], [slist('default', 0, ['VCB'])]),
            7,
        );
        expect(p.watchlists).not.toBeNull();
        expect(p.backup).toEqual({ 'merix.watchlists': '{' });
        expect(planPull(view({ 'merix.watchlists': '{' }), meta(), snap(), 7).backup).toBeNull();
    });

    it("another account's data is wiped, not backed up", () => {
        const l = view({
            'merix.workspace': '{}',
            'merix.watchlists': stored([llist('default', ['FPT'])]),
        });
        const p = planPull(
            l,
            meta({ [WS]: { v: 1, dirty: true } }),
            snap([doc('shortcuts', 1)]),
            8,
        );
        expect(p.wipeFirst).toBe(true);
        expect(p.backup).toBeNull();
        expect(p.pushDocs).toEqual([]);
        expect(p.pushLists).toEqual([]);
        expect(p.fetchDocs).toEqual([ref('shortcuts')]);
        expect(p.meta.userId).toBe(8);
        expect(Object.keys(p.meta.docs)).toEqual(['shortcuts/default']);
    });
});

describe('planPull: watchlists', () => {
    const def = llist('default');

    /** Danh mục `a` đổi ở cả hai bên; `base` là các mã của lần đồng bộ trước. */
    const bothEdited = (mine: string[], theirs: string[], base?: string[]) => {
        const l = llist('a', mine);
        const raw = stored([def, l]);
        const entry = {
            ...synced(l, 1),
            dirty: true as const,
            ...(base && { base: listDigest(llist('a', base), 1) }),
        };
        const p = planPull(
            view({ 'merix.watchlists': raw }),
            meta({}, { default: synced(def, 0), a: entry }),
            snap([], [slist('default', 0), slist('a', 1, theirs, 2)]),
            7,
        );
        expect(p.conflictLists).toEqual(['a']);
        return {
            p,
            raw,
            symbols: (p.watchlists ?? readWatchlists(raw, null).state).lists[1]!.symbols,
        };
    };

    it('a list edited here and there merges both edits and is pushed on the new version', () => {
        const { p, raw, symbols } = bothEdited(
            ['FPT', 'HPG'],
            ['VCB', 'FPT', 'VNM'],
            ['FPT', 'VNM'],
        );
        // HPG thêm ở đây, VCB thêm ở kia, VNM bỏ ở đây.
        expect(symbols).toEqual(['VCB', 'FPT', 'HPG']);
        expect(p.pushLists).toEqual(['a']);
        expect(p.meta.lists.a).toEqual({
            ...synced(llist('a', [...symbols]), 1, 2),
            dirty: true,
            base: listDigest(llist('a', ['VCB', 'FPT', 'VNM']), 1),
        });
        expect(p.backup).toEqual({ 'merix.watchlists': raw });
        expect(p.overruledLists).toEqual([]);
    });

    it('a symbol removed there and untouched here is removed; nothing is left to push', () => {
        const { p, symbols } = bothEdited(['FPT'], ['FPT'], ['FPT', 'VNM']);
        expect(symbols).toEqual(['FPT']);
        expect(p.pushLists).toEqual([]);
        const removedThere = bothEdited(['FPT', 'VNM', 'HPG'], ['FPT'], ['FPT', 'VNM']);
        expect(removedThere.symbols).toEqual(['FPT', 'HPG']);
    });

    it('without the last synced symbols both sides stay', () => {
        const { p, symbols } = bothEdited(['FPT'], ['VCB']);
        expect(symbols).toEqual(['VCB', 'FPT']);
        expect(p.pushLists).toEqual(['a']);
    });

    it('says which merges drop a change of this device', () => {
        const list = (symbols: string[], name = 'a', dir: 'asc' | 'desc' | null = null) => ({
            name,
            symbols,
            sort: dir && { column: 'price', dir },
        });
        const base = list(['A', 'B']);
        const lost = (mine: typeof base, theirs: typeof base) =>
            mergeList(mine, theirs, base).overruled;
        expect(lost(list(['A', 'B', 'C']), list(['A'], 'theirs', 'asc'))).toBe(false);
        expect(lost(list(['C', 'A', 'B']), list(['B', 'A']))).toBe(false);
        expect(lost(list(['A', 'B'], 'mine'), list(['A']))).toBe(true);
        expect(lost(list(['A', 'B'], 'a', 'asc'), list(['A']))).toBe(true);
        expect(lost(list(['B', 'A']), list(['A', 'B', 'C']))).toBe(true);
        const many = Array.from({ length: 100 }, (_, i) => `S${i}`);
        expect(lost(list(['A', 'B', 'C']), list(many))).toBe(true);
    });

    it('a list deleted elsewhere disappears here; a new list here is pushed', () => {
        const gone = llist('a');
        const fresh = llist('b', ['FPT']);
        const p = planPull(
            view({ 'merix.watchlists': stored([def, gone, fresh]) }),
            meta({}, { default: synced(def, 0), a: synced(gone, 1) }),
            snap([], [slist('default', 0)]),
            7,
        );
        expect(p.watchlists!.lists.map((l) => l.id)).toEqual(['default', 'b']);
        expect(p.pushLists).toEqual(['b']);
        expect(Object.keys(p.meta.lists).sort()).toEqual(['b', 'default']);
    });

    it('a list removed here is deleted on the server', () => {
        const a = llist('a');
        const p = planPull(
            view({ 'merix.watchlists': stored([def]) }),
            meta(
                {},
                { default: synced(def, 0), a: { ...synced(a, 1), dirty: true, deleted: true } },
            ),
            snap([], [slist('default', 0), slist('a', 1)]),
            7,
        );
        expect(p.deleteLists).toEqual(['a']);
        expect(p.watchlists).toBeNull();
        expect(p.meta.lists.a).toMatchObject({ deleted: true });
    });

    it('unchanged lists write nothing, and no stored lists push nothing', () => {
        const a = llist('a', ['FPT']);
        const p = planPull(
            view({ 'merix.watchlists': stored([def, a], 1, ['last']) }),
            meta({}, { default: synced(def, 0), a: synced(a, 1) }),
            snap([], [slist('default', 0), slist('a', 1, ['FPT'])]),
            7,
        );
        expect(p.watchlists).toBeNull();
        expect(p.pushLists).toEqual([]);
        expect(planPull(view(), meta(), snap(), 7)).toMatchObject({
            watchlists: null,
            pushLists: [],
        });
    });
});

describe('planPull: more lists than the cap', () => {
    it('cuts only server lists, without deleting them', () => {
        const mine = [llist('default'), ...Array.from({ length: 14 }, (_, i) => llist(`m${i}`))];
        const remote = Array.from({ length: 15 }, (_, i) => slist(`a${i}`, i));
        // Một danh mục đã đồng bộ trước đó nhưng không còn trên máy cũng không được thành lệnh xoá.
        const m = meta({}, { a14: synced(llist('a14'), 14) });
        const p = planPull(view({ 'merix.watchlists': stored(mine) }), m, snap([], remote), 7);
        const ids = p.watchlists!.lists.map((l) => l.id);
        expect(ids).toHaveLength(20);
        for (const list of mine) expect(ids).toContain(list.id);
        expect(ids.filter((id) => id.startsWith('a'))).toHaveLength(5);
        expect(p.pushLists).toHaveLength(15);
        expect(p.deleteLists).toEqual([]);
        expect(Object.values(p.meta.lists).some((e) => e.deleted)).toBe(false);
        expect(diffLists(p.watchlists!, p.meta).del).toEqual([]);
    });
});

describe('composeWatchlists', () => {
    it('keeps the active list by id and the columns', () => {
        const mine = readWatchlists(
            stored([llist('default'), llist('a'), llist('b')], 2, ['last']),
            null,
        ).state;
        const out = composeWatchlists(mine, [
            slist('b', 1),
            slist('c', 1),
            slist('a', 0),
            slist('default', 5),
        ]);
        expect(out.lists.map((l) => l.id)).toEqual(['default', 'a', 'b', 'c']);
        expect(out.lists[out.active]!.id).toBe('b');
        expect(out.columns).toEqual(['last']);
        expect(composeWatchlists(mine, []).active).toBe(0);
    });
});

describe('diffLists', () => {
    it('finds changed, new and removed lists', () => {
        const state = readWatchlists(
            stored([llist('default'), llist('a', ['FPT']), llist('new')]),
            null,
        ).state;
        const m = meta(
            {},
            {
                default: synced(llist('default'), 0),
                a: synced(llist('a'), 1),
                gone: synced(llist('gone'), 2),
                done: { ...synced(llist('done'), 3), dirty: true, deleted: true },
            },
        );
        expect(diffLists(state, m)).toEqual({ put: ['a', 'new'], del: ['gone'] });
    });

    it('removing a list, or a pull that leaves gaps, changes no other list', () => {
        const [def, a, b] = [llist('default'), llist('a'), llist('b')];
        const m = meta({}, { default: synced(def, 0), a: synced(a, 1), b: synced(b, 2) });
        const without = readWatchlists(stored([def, b]), null).state;
        expect(diffLists(without, m)).toEqual({ put: [], del: ['a'] });

        const remote = [slist('default', 0), slist('b', 4), slist('c', 4), slist('d', 9)];
        const p = planPull(view(), meta(), snap([], remote), 7);
        expect(p.meta.lists.d).toEqual(synced(llist('d'), 9));
        expect(diffLists(p.watchlists!, p.meta)).toEqual({ put: [], del: [] });
    });
});

describe('listPositions', () => {
    /** Vị trí mới của các danh mục theo thứ tự `order`, khi `meta` nhớ các vị trí `known`. */
    const positions = (order: string[], known: Record<string, number>) => {
        const state = readWatchlists(stored(order.map((id) => llist(id))), null).state;
        const lists = Object.fromEntries(
            Object.entries(known).map(([id, p]) => [id, synced(llist(id), p)]),
        );
        return listPositions(state.lists, meta({}, lists));
    };
    const known = { default: 0, a: 1, b: 2, c: 3 };

    it.each([
        ['unchanged', ['default', 'a', 'b', 'c'], known, [0, 1, 2, 3]],
        ['never synced', ['default', 'a', 'b'], {}, [0, 1, 2]],
        ['one removed', ['default', 'b', 'c'], known, [0, 2, 3]],
        ['added at the end', ['default', 'b', 'c', 'n'], known, [0, 2, 3, 4]],
        ['added into a gap', ['default', 'n', 'b', 'c'], known, [0, 1, 2, 3]],
        ['added without a gap', ['default', 'a', 'n', 'b'], known, [0, 1, 2, 3]],
        ['first moved to the end', ['default', 'b', 'c', 'a'], known, [0, 2, 3, 4]],
        // Không còn chỗ trước `a`: giữ `c`, đánh số lại hai danh mục sau nó.
        ['last moved to the front', ['default', 'c', 'a', 'b'], known, [0, 3, 4, 5]],
        // Hai máy cùng thêm: máy chủ có hai danh mục cùng vị trí, xếp theo id.
        ['a tie in id order', ['default', 'a', 'b'], { default: 0, a: 1, b: 1 }, [0, 1, 1]],
        ['a tie turned round', ['default', 'b', 'a'], { default: 0, a: 1, b: 1 }, [0, 1, 2]],
        ['position 0 beside default', ['default', 'a'], { default: 0, a: 0 }, [0, 0]],
    ])('%s', (_name, order, before, after) => {
        expect(positions(order, before)).toEqual(after);
    });
});

describe('mergeDrawings', () => {
    const d = (basis: string | null, ...drawings: object[]) =>
        JSON.stringify({ version: 1, symbol: 'FPT', priceBasis: basis, drawings });
    const none = vi.fn(() => Promise.reject(new Error('not needed')));
    const kept = new Map<string, string>();
    const storage = {
        getItem: (k: string) => kept.get(k) ?? null,
        setItem: (k: string, v: string) => void kept.set(k, v),
    };
    const line = (id: string, price: number) => ({
        id,
        kind: 'trendline',
        anchors: [
            { time: sessionTime('2026-01-05'), price },
            { time: sessionTime('2026-01-06'), price },
        ],
    });
    const halved = { from: '2026-01-05', to: '2026-01-09', factor: 0.5 };
    const prices = (raw: string) =>
        (JSON.parse(raw) as { drawings: Drawing[] }).drawings.map((x) => [
            x.id,
            x.anchors[0]!.price,
        ]);

    it('mergeDrawings keeps device-only drawings and the server copy of shared ids', async () => {
        const out = await mergeDrawings(
            d('b', { id: 'x', n: 1 }),
            d('b', { id: 'x', n: 2 }, { id: 'y' }),
            none,
            storage,
        );
        expect(JSON.parse(out).drawings).toEqual([{ id: 'x', n: 1 }, { id: 'y' }]);
    });

    it('rebases device-only drawings to the server price basis', async () => {
        const fetch = vi.fn(async () => ({ symbol: 'FPT', basis: 'new', items: [halved] }));
        const out = await mergeDrawings(
            d('new', line('x', 10)),
            d('old', line('x', 99), line('y', 40)),
            fetch,
            storage,
        );
        expect(fetch.mock.calls).toEqual([['FPT', 'old']]);
        expect(JSON.parse(out).priceBasis).toBe('new');
        expect(prices(out)).toEqual([
            ['x', 10],
            ['y', 20],
        ]);
    });

    it('brings both sides to the current basis when the server copy is behind', async () => {
        const fetch = vi.fn(async (_symbol: string, since: string | null) => ({
            symbol: 'FPT',
            basis: 'new',
            items: since === 'old' ? [halved] : [],
        }));
        const out = await mergeDrawings(
            d('old', line('x', 10)),
            d('new', line('y', 40)),
            fetch,
            storage,
        );
        expect(JSON.parse(out).priceBasis).toBe('new');
        expect(prices(out)).toEqual([
            ['x', 5],
            ['y', 40],
        ]);
    });

    it('keeps the raw copy when rebasing drops an unreadable drawing', async () => {
        const fetch = async () => ({ symbol: 'FPT', basis: 'new', items: [] });
        const unknown = { id: 'z', kind: 'fromTheFuture' };
        const behind = d('old', line('x', 10), unknown);
        const device = d('new', line('y', 40));
        kept.clear();
        await mergeDrawings(behind, device, fetch, storage);
        expect([...kept]).toEqual([['merix.drawingsBackup.FPT', behind]]);

        const stale = d('old', line('y', 40), unknown);
        kept.clear();
        await mergeDrawings(d('new', line('x', 10)), stale, fetch, storage);
        expect([...kept]).toEqual([['merix.drawingsBackup.FPT', stale]]);

        // Không sao lưu được thì không trả bản gộp, để không gì bị ghi đè.
        const full = {
            getItem: () => null,
            setItem: () => {
                throw new Error('quota');
            },
        };
        await expect(mergeDrawings(behind, device, fetch, full)).rejects.toThrow('quota');
    });

    it('fails instead of dropping drawings when the factors cannot be read', async () => {
        await expect(
            mergeDrawings(d('new', line('x', 1)), d('old', line('y', 1)), none, storage),
        ).rejects.toThrow();
    });

    it('mergeDrawings with a corrupt device copy returns the server copy', async () => {
        const remote = d(null, { id: 'x' });
        for (const bad of ['{', 'null', '{"version":2,"drawings":[{"id":"y"}]}', null])
            expect(await mergeDrawings(remote, bad, none, storage)).toBe(remote);
    });
});
