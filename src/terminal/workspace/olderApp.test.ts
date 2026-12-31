import { beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_BACKUP_KEY } from '../../account/announce';
import { backupEntries } from '../../account/backup';
import { FAVOURITES_KEY, toggleFavourite } from '../drawings/favourites';
import { saveTemplate, TEMPLATES_KEY } from '../drawings/templates';
import { DRAFT_PREFIX, saveDraft } from '../indicators/drafts';
import {
    FAVOURITE_INDICATORS_KEY,
    loadFavouriteIndicators,
    pushRecentIndicator,
    RECENT_INDICATORS_KEY,
    toggleFavouriteIndicator,
} from '../indicators/prefs';
import { SHORTCUTS_KEY, saveShortcutOverrides } from '../shortcuts/overrides';
import { loadWatchlists, saveWatchlists, WATCHLISTS_KEY } from './watchlists';

const DRAFT_ID = '00000000-0000-4000-8000-000000000001';
const at = '2026-01-01T00:00:00.000Z';
const draft = {
    version: 1,
    id: DRAFT_ID,
    name: 'A',
    source: 'plot(close)',
    params: {},
    derivedFrom: null,
    published: null,
    createdAt: at,
    updatedAt: at,
} as const;
const chord = { key: 'u', ctrl: true, meta: false, alt: false, shift: false };
const list = (id: string, symbols: unknown) => ({ id, name: id, symbols, sort: null });

const data = new Map<string, string>();
const storage = {
    get length() {
        return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
} as Storage;
beforeEach(() => data.clear());

/** Mỗi kho: lần ghi của trang này, và một giá trị cùng phiên bản mà nó chỉ đọc được một phần. */
const STORES: [key: string, save: () => unknown, partly: Record<string, unknown> | null][] = [
    [
        WATCHLISTS_KEY,
        () => saveWatchlists(loadWatchlists(storage), storage),
        { lists: [list('default', ['FPT']), list('w-1', ['VCB', '<x>'])] },
    ],
    [
        SHORTCUTS_KEY,
        () => saveShortcutOverrides({ undo: chord }, storage),
        { overrides: { undo: chord, warp: chord } },
    ],
    [
        TEMPLATES_KEY,
        () => saveTemplate('A', { color: '#fff' }, storage),
        { templates: [{ id: 'template:b', name: 'B', style: {} }, { id: 'template:c' }] },
    ],
    [FAVOURITES_KEY, () => toggleFavourite([], 'ray', storage), { kinds: ['fib', 'sparkle'] }],
    [
        FAVOURITE_INDICATORS_KEY,
        () => toggleFavouriteIndicator('rsi', storage),
        { ids: ['sma', 'sparkle'] },
    ],
    [RECENT_INDICATORS_KEY, () => pushRecentIndicator('rsi', storage), null],
    [DRAFT_PREFIX + DRAFT_ID, () => saveDraft(draft, storage), null],
];

describe.each(STORES)('%s', (key, save, partly) => {
    it('is not overwritten when a newer version of the app saved it', () => {
        const newer = JSON.stringify({ version: 2, future: true });
        storage.setItem(key, newer);
        save();
        expect(storage.getItem(key)).toBe(newer);
    });

    it.runIf(partly)('is copied first when this version reads only a part of it', () => {
        const old = JSON.stringify({ version: 1, ...partly });
        storage.setItem(key, old);
        save();
        expect(storage.getItem(key)).not.toBe(old);
        const copies = () =>
            backupEntries(storage.getItem(LOCAL_BACKUP_KEY), null).map((e) => [e.key, e.value]);
        expect(copies()).toEqual([[key, old]]);
        // Bản vừa ghi đọc được trọn: lần sau không sao nữa.
        save();
        expect(copies()).toHaveLength(1);
    });
});

it('says which save was refused, and keeps the choice for this page', () => {
    for (const key of [WATCHLISTS_KEY, SHORTCUTS_KEY, FAVOURITE_INDICATORS_KEY])
        storage.setItem(key, '{"version":2}');
    expect(saveWatchlists(loadWatchlists(null), storage)).toBe('newer');
    expect(saveShortcutOverrides({}, storage)).toBe('newer');
    expect(toggleFavourite([], 'ray', storage)).toEqual(['ray']);
    expect(toggleFavouriteIndicator('rsi', storage)).toEqual(['rsi']);
    expect(loadFavouriteIndicators(storage)).toEqual(['rsi']);
});
