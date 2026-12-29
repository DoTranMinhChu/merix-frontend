import { describe, expect, it } from 'vitest';
import { readWatchlists, type NamedWatchlist } from '../terminal/workspace/watchlists';
import type { SyncMeta } from './meta';
import {
    accountHasLists,
    composeWatchlists,
    diffLists,
    listDigest,
    mergeDrawings,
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

    it('server documents that map to no local key are ignored', () => {
        const s = snap([doc('drawings', 1, 'fpt'), doc('workspace', 1, 'other')]);
        expect(planPull(view(), meta(), s, 7).fetchDocs).toEqual([]);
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

    it('a list edited here and there resolves to the server copy', () => {
        const mine = llist('a', ['FPT']);
        const p = planPull(
            view({ 'merix.watchlists': stored([def, mine]) }),
            meta({}, { default: synced(def, 0), a: { ...synced(mine, 1), dirty: true } }),
            snap([], [slist('default', 0), slist('a', 1, ['VCB'], 2)]),
            7,
        );
        expect(p.conflictLists).toEqual(['a']);
        expect(p.watchlists!.lists[1]!.symbols).toEqual(['VCB']);
        expect(p.pushLists).toEqual([]);
        expect(p.meta.lists.a).toEqual(synced(llist('a', ['VCB']), 1, 2));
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
});

describe('mergeDrawings', () => {
    const d = (basis: string | null, ...drawings: { id: string; n?: number }[]) =>
        JSON.stringify({ version: 1, symbol: 'FPT', priceBasis: basis, drawings });

    it('mergeDrawings keeps device-only drawings and the server copy of shared ids', () => {
        const out = mergeDrawings(
            d('b', { id: 'x', n: 1 }),
            d('b', { id: 'x', n: 2 }, { id: 'y' }),
        );
        expect(JSON.parse(out).drawings).toEqual([{ id: 'x', n: 1 }, { id: 'y' }]);
    });

    it('mergeDrawings with different price bases keeps the server copy', () => {
        const remote = d('b', { id: 'x' });
        expect(mergeDrawings(remote, d('c', { id: 'y' }))).toBe(remote);
    });

    it('mergeDrawings with a corrupt device copy returns the server copy', () => {
        const remote = d(null, { id: 'x' });
        for (const bad of ['{', 'null', '{"version":2,"drawings":[{"id":"y"}]}', null])
            expect(mergeDrawings(remote, bad)).toBe(remote);
    });
});
