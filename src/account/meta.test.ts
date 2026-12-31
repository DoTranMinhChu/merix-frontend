import { describe, expect, it } from 'vitest';
import { dirtyCount, emptyMeta, hasDirty, readMeta, type SyncMeta } from './meta';

const meta: SyncMeta = {
    version: 1,
    userId: 7,
    docs: {
        'workspace/default': { v: 2 },
        'drawings/FPT': { v: 0, dirty: true },
        'shortcuts/default': { v: 1, refetch: true, error: 'tooLarge' },
    },
    lists: {
        default: { v: 1, digest: 'd' },
        constructor: { v: 1, digest: 'x', dirty: true as const, deleted: true as const },
    },
    lastSyncAt: '2026-12-29T00:00:00Z',
};

describe('meta', () => {
    it('round trip', () => {
        expect(readMeta(JSON.stringify(meta))).toEqual(meta);
        expect(readMeta(JSON.stringify(emptyMeta(3)))).toEqual(emptyMeta(3));
    });

    it('hostile meta reads as null', () => {
        const bad = (extra: object) => JSON.stringify({ ...meta, ...extra });
        for (const raw of [
            null,
            '{',
            '[]',
            'null',
            bad({ version: 2 }),
            bad({ userId: '7' }),
            bad({ docs: [] }),
            bad({ lists: null }),
            bad({ lastSyncAt: 5 }),
            bad({ docs: { 'workspace/default': { v: -1 } } }),
            bad({ docs: { 'workspace/default': { v: 1, dirty: 'yes' } } }),
            bad({ lists: { a: { v: 1 } } }),
            bad({}).replace('"workspace/default"', '"__proto__"'),
            bad({}).replace('"default":', '"__proto__":'),
        ])
            expect(readMeta(raw), String(raw)).toBeNull();
    });

    it('keeps the marks of the sync engine', () => {
        const marked: SyncMeta = {
            ...meta,
            docs: {
                'workspace/default': {
                    v: 2,
                    digest: 'd',
                    sent: ['s'],
                    error: 'rejected',
                    dirty: true,
                },
                'shortcuts/default': { v: 2, digest: 'd', pulled: true },
                'drawings/FPT': { v: 2, error: 'held', unfit: { v: 3, size: 9 } },
            },
            lists: { 'w-1': { v: 0, digest: 'd', sent: ['s'], error: 'rejected', dirty: true } },
        };
        expect(readMeta(JSON.stringify(marked))).toEqual(marked);
        const bad = (docs: object, lists: object) =>
            readMeta(JSON.stringify({ ...meta, docs, lists }));
        expect(bad({ 'workspace/default': { v: 1, sent: 'x' } }, {})).toBeNull();
        expect(bad({ 'workspace/default': { v: 1, digest: 5 } }, {})).toBeNull();
        for (const unfit of [null, 3, { v: 1 }, { v: 1, size: 'x' }])
            expect(bad({ 'workspace/default': { v: 1, unfit } }, {})).toBeNull();
        expect(bad({}, { a: { v: 1, digest: 'd', error: 'other' } })).toBeNull();
        expect(bad({}, { a: { v: 1, digest: 'd', base: 5 } })).toBeNull();
    });

    it('browser values not copied yet count as unsent and are checked on read', () => {
        const owed = { ...emptyMeta(1), unsaved: { 'merix.workspace': 'd' } };
        expect(readMeta(JSON.stringify(owed))).toEqual(owed);
        expect(dirtyCount(owed)).toBe(1);
        for (const unsaved of [[], 'x', { a: 1 }])
            expect(readMeta(JSON.stringify({ ...owed, unsaved }))).toBeNull();
    });

    it('dirty count', () => {
        expect(dirtyCount(meta)).toBe(2);
        expect(hasDirty(meta)).toBe(true);
        expect(hasDirty(emptyMeta(1))).toBe(false);
    });
});
