// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_WRITE_EVENT } from '../../account/announce';
import {
    changedDraft,
    copyName,
    deleteDraft,
    DRAFT_PREFIX,
    getDraft,
    loadDrafts,
    MAX_DRAFTS,
    newDraft,
    onDraftsChange,
    readDraft,
    saveDraft,
    splitConflict,
    type Draft,
} from './drafts';

/** Kho trong bộ nhớ; `refuse` ném lỗi như khi hết chỗ. */
function memoryStorage() {
    const data = new Map<string, string>();
    const storage = {
        data,
        refuse: false,
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => {
            if (storage.refuse) throw new DOMException('full', 'QuotaExceededError');
            data.set(k, v);
        },
        removeItem: (k: string) => void data.delete(k),
        clear: () => data.clear(),
        key: (i: number) => [...data.keys()][i] ?? null,
        get length() {
            return data.size;
        },
    };
    return storage;
}

let storage: ReturnType<typeof memoryStorage>;
const draft = (over: Partial<Draft> = {}): Draft => ({
    ...newDraft({ name: 'RSI', source: 'plot(close)' }),
    ...over,
});
const raw = (over: Partial<Draft> = {}) => JSON.stringify(draft(over));

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-30T03:00:00Z'));
    storage = memoryStorage();
});
afterEach(() => vi.useRealTimers());

describe('reading and saving', () => {
    it('round trips a draft', () => {
        const origin = {
            versionId: 3,
            slug: 'rsi_plus',
            version: '1.0.0',
            name: 'R',
            author: 'an',
        };
        const mine = {
            ...newDraft({ name: 'Độ lệch', source: 'plot(close)', derivedFrom: origin }),
            params: { length: 14, fast: true, mode: 'ema' },
            published: { indicatorId: 5, slug: 'do_lech' },
        };
        expect(saveDraft(mine, storage)).toBe('saved');
        expect(getDraft(mine.id, storage)).toEqual(mine);
        expect(storage.data.has(DRAFT_PREFIX + mine.id)).toBe(true);
        expect(deleteDraft(mine.id, storage)).toBe(true);
        expect(getDraft(mine.id, storage)).toBeNull();
        expect(deleteDraft(mine.id, storage)).toBe(false);
    });

    it('stamps every save and lists the latest first', () => {
        const [a, b] = [draft({ name: 'A' }), draft({ name: 'B' })];
        saveDraft(a, storage);
        vi.advanceTimersByTime(1000);
        saveDraft(b, storage);
        expect(loadDrafts(storage).map((d) => d.name)).toEqual(['B', 'A']);
        vi.advanceTimersByTime(1000);
        saveDraft(a, storage);
        expect(loadDrafts(storage).map((d) => d.name)).toEqual(['A', 'B']);
        expect(getDraft(a.id, storage)!.createdAt).toBe(a.createdAt);
    });

    it('drafts of the same time keep the order of the storage', () => {
        for (const name of ['A', 'B', 'C']) saveDraft(draft({ name }), storage);
        expect(loadDrafts(storage).map((d) => d.name)).toEqual(['A', 'B', 'C']);
    });

    it('tells when the stored draft is no longer the one that was opened', () => {
        const mine = draft();
        expect(changedDraft(mine.id, null, storage)).toBeNull();
        saveDraft(mine, storage);
        const { updatedAt } = getDraft(mine.id, storage)!;
        expect(changedDraft(mine.id, updatedAt, storage)).toBeNull();
        vi.advanceTimersByTime(1000);
        saveDraft({ ...mine, source: 'plot(open)' }, storage);
        expect(changedDraft(mine.id, updatedAt, storage)?.source).toBe('plot(open)');
        // Chưa từng lưu mà đã có trong kho: cũng là bản khác.
        expect(changedDraft(mine.id, null, storage)?.source).toBe('plot(open)');
        deleteDraft(mine.id, storage);
        expect(changedDraft(mine.id, updatedAt, storage)).toBeNull();
    });

    it('reads junk as null', () => {
        const good = draft();
        const proto = raw().replace('"params":{}', '"params":{"__proto__":1}');
        expect(proto).toContain('__proto__');
        for (const junk of [
            null,
            '',
            '{',
            'null',
            '[]',
            JSON.stringify([good]),
            raw({ version: 2 as never }),
            raw({ id: 'a.b' }),
            raw({ id: `${good.id}.x` }),
            raw({ name: '  ' }),
            raw({ name: 5 as never }),
            raw({ source: null as never }),
            raw({ params: [] as never }),
            raw({ params: { a: { b: 1 } as never } }),
            raw({ derivedFrom: { versionId: 1 } as never }),
            raw({ published: 'x' as never }),
            raw({ updatedAt: 1 as never }),
            proto,
        ])
            expect(readDraft(junk), String(junk)).toBeNull();
        expect(readDraft(JSON.stringify(good))).toEqual(good);
    });

    it('a draft under a key that is not its own is not listed', () => {
        const [a, b] = [draft(), draft()];
        storage.data.set(DRAFT_PREFIX + a.id, JSON.stringify(b));
        storage.data.set(`${DRAFT_PREFIX}junk`, '{');
        storage.data.set('merix.workspace', '{}');
        expect(getDraft(a.id, storage)).toBeNull();
        expect(getDraft('junk', storage)).toBeNull();
        expect(loadDrafts(storage)).toEqual([]);
        expect(loadDrafts(null)).toEqual([]);
    });

    it('cleans the name: composed letters, no outer spaces, at most 60 characters', () => {
        const mine = draft({ name: ` ${'e\u0302'.repeat(70)} ` });
        saveDraft(mine, storage);
        expect(getDraft(mine.id, storage)!.name).toBe('ê'.repeat(60));
        expect(saveDraft(draft({ name: ' ' }), storage)).toBe('failed');
    });

    it('quota failure reports failed and keeps the old copy', () => {
        const mine = draft();
        saveDraft(mine, storage);
        const seen = vi.fn();
        window.addEventListener(LOCAL_WRITE_EVENT, seen);
        storage.refuse = true;
        expect(saveDraft({ ...mine, source: 'plot(open)' }, storage)).toBe('failed');
        expect(getDraft(mine.id, storage)!.source).toBe('plot(close)');
        expect(saveDraft(mine, null)).toBe('failed');
        expect(seen).not.toHaveBeenCalled();
        window.removeEventListener(LOCAL_WRITE_EVENT, seen);
    });

    it('a save that the sync takes back is a failure and keeps the old copy', () => {
        const [mine, fresh] = [draft(), draft()];
        saveDraft(mine, storage);
        const refuse = vi.fn((e: Event) => storage.removeItem((e as CustomEvent).detail));
        window.addEventListener(LOCAL_WRITE_EVENT, refuse);
        expect(saveDraft(fresh, storage)).toBe('failed');
        expect(saveDraft({ ...mine, source: 'plot(open)' }, storage)).toBe('failed');
        window.removeEventListener(LOCAL_WRITE_EVENT, refuse);
        expect(loadDrafts(storage)).toEqual([mine]);
        expect(refuse).toHaveBeenCalledTimes(2);
    });

    it('the 101st draft is full', () => {
        const all = Array.from({ length: MAX_DRAFTS }, (_, i) => draft({ name: `n${i}` }));
        for (const each of all) expect(saveDraft(each, storage)).toBe('saved');
        expect(saveDraft(draft(), storage)).toBe('full');
        // Nháp đã có thì vẫn lưu được, kể cả khi máy đang giữ quá trần (nháp từ tài khoản về).
        storage.data.set(DRAFT_PREFIX + draft().id, '{');
        const extra = draft();
        storage.data.set(DRAFT_PREFIX + extra.id, JSON.stringify(extra));
        expect(loadDrafts(storage)).toHaveLength(MAX_DRAFTS + 1);
        expect(saveDraft({ ...all[0]!, source: 'plot(open)' }, storage)).toBe('saved');
    });

    it('65,537 bytes is tooLarge', () => {
        // `ệ` là 3 byte UTF-8: 65.536 byte chỉ là 21.846 ký tự.
        const fits = 'ệ'.repeat(21_845) + 'x';
        expect(saveDraft(draft({ source: fits }), storage)).toBe('saved');
        expect(saveDraft(draft({ source: `${fits}x` }), storage)).toBe('tooLarge');
        // Cả tài liệu phải vừa một tài liệu của tài khoản.
        const params = { note: 'x'.repeat(1_000_000) };
        expect(saveDraft(draft({ params }), storage)).toBe('tooLarge');
    });
});

describe('copies', () => {
    it('copyName', () => {
        expect(copyName('RSI', ['RSI'])).toBe('RSI (2)');
        expect(copyName('RSI', ['RSI', 'rsi (2)'])).toBe('RSI (3)');
        expect(copyName('RSI (2)', ['RSI', 'RSI (2)'])).toBe('RSI (3)');
        expect(copyName('RSI', [])).toBe('RSI (2)');
        const long = 'ệ'.repeat(60);
        const copy = copyName(long, [long]);
        expect(copy).toBe(`${'ệ'.repeat(56)} (2)`);
        expect(copyName(long, [long, copy])).toBe(`${'ệ'.repeat(56)} (3)`);
    });

    it('splitConflict returns null for equal sources', () => {
        const mine = draft({ params: { a: 1, b: 2 } });
        const theirs = { ...mine, name: 'Tên khác', params: { b: 2, a: 1 }, updatedAt: 'x' };
        expect(splitConflict(JSON.stringify(theirs), JSON.stringify(mine), [])).toBeNull();
    });

    it('a different source or parameter makes a copy of the device draft', () => {
        const mine = draft({ published: { indicatorId: 1, slug: 'abc' } });
        for (const other of [{ source: 'plot(open)' }, { params: { a: 1 } }]) {
            const theirs = JSON.stringify({ ...mine, ...other });
            const copy = splitConflict(theirs, JSON.stringify(mine), ['RSI'])!;
            expect(copy).toEqual({ ...mine, id: copy.id, name: 'RSI (2)' });
            expect(copy.id).not.toBe(mine.id);
            expect(readDraft(JSON.stringify(copy))).toEqual(copy);
        }
    });

    it('the same content always gets the same id, whoever splits it', () => {
        const mine = draft();
        const split = (over: Partial<Draft>, name = 'RSI') =>
            splitConflict(
                JSON.stringify({ ...mine, source: 'theirs' }),
                JSON.stringify({ ...mine, ...over }),
                [name],
            )!.id;
        expect(split({ updatedAt: 'later' }, 'other')).toBe(split({}));
        expect(split({ source: 'plot(open)' })).not.toBe(split({}));
        expect(split({ params: { a: 1 } })).not.toBe(split({}));
        expect(split({ id: draft().id })).not.toBe(split({}));
    });

    it('a server copy that cannot be read still leaves the device draft a copy', () => {
        expect(splitConflict('{}', raw(), [])).not.toBeNull();
        expect(splitConflict(raw(), '{}', [])).toBeNull();
    });
});

describe('notices', () => {
    it('a write announces its key once', () => {
        const keys: unknown[] = [];
        const listen = (e: Event) => keys.push((e as CustomEvent).detail);
        window.addEventListener(LOCAL_WRITE_EVENT, listen);
        const mine = draft();
        saveDraft(mine, storage);
        expect(keys).toEqual([DRAFT_PREFIX + mine.id]);
        deleteDraft(mine.id, storage);
        deleteDraft(mine.id, storage);
        expect(keys).toEqual([DRAFT_PREFIX + mine.id, DRAFT_PREFIX + mine.id]);
        window.removeEventListener(LOCAL_WRITE_EVENT, listen);
    });

    it('tells about writes here and in other tabs, until stopped', () => {
        const cb = vi.fn();
        const stop = onDraftsChange(cb);
        const mine = draft();
        saveDraft(mine, storage);
        expect(cb.mock.calls).toEqual([[mine.id]]);
        const other = (key: string | null) =>
            window.dispatchEvent(new StorageEvent('storage', { key }));
        other(DRAFT_PREFIX + mine.id);
        other('merix.workspace');
        other(`${DRAFT_PREFIX}junk`);
        other(null);
        expect(cb).toHaveBeenCalledTimes(2);
        stop();
        other(DRAFT_PREFIX + mine.id);
        deleteDraft(mine.id, storage);
        expect(cb).toHaveBeenCalledTimes(2);
    });
});
