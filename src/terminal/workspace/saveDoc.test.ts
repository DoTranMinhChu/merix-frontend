// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_BACKUP_KEY, LOCAL_WRITE_EVENT, SYNC_META_KEY } from '../../account/announce';
import { backupEntries } from '../../account/backup';
import { saveDoc } from './saveDoc';

const KEY = 'merix.workspace';
const save = (readable = true) =>
    saveDoc(storage, KEY, { version: 2, layout: 'two' }, () => readable);
const backups = (userId: number | null = null) =>
    backupEntries(storage.getItem(LOCAL_BACKUP_KEY), userId);

const data = new Map<string, string>();
const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
} as Storage;
beforeEach(() => data.clear());

describe('saveDoc', () => {
    it('writes and announces', () => {
        const heard = vi.fn();
        addEventListener(LOCAL_WRITE_EVENT, heard);
        expect(save()).toBe('saved');
        removeEventListener(LOCAL_WRITE_EVENT, heard);
        expect(storage.getItem(KEY)).toBe('{"version":2,"layout":"two"}');
        expect(heard).toHaveBeenCalledTimes(1);
        expect(backups()).toEqual([]);
    });

    it('leaves a newer version alone', () => {
        const newer = '{"version":3,"layout":"nine"}';
        storage.setItem(KEY, newer);
        expect(save(false)).toBe('newer');
        expect(storage.getItem(KEY)).toBe(newer);
        expect(storage.getItem(LOCAL_BACKUP_KEY)).toBeNull();
    });

    it('keeps one copy of a value it cannot read, then overwrites it', () => {
        for (const raw of ['{broken', '[]', '{"version":"x"}']) {
            data.clear();
            storage.setItem(KEY, raw);
            expect(save(false)).toBe('saved');
            expect(save()).toBe('saved');
            expect(backups()).toMatchObject([{ key: KEY, value: raw }]);
        }
    });

    it('the copy belongs to the signed-in account', () => {
        storage.setItem(SYNC_META_KEY, '{"version":1,"userId":7}');
        storage.setItem(KEY, '{broken');
        save();
        expect(backups(7)).toHaveLength(1);
        expect(backups(8)).toEqual([]);
        expect(backups()).toEqual([]);
    });

    it('does not overwrite what it could not copy', () => {
        // Bản sao đang có không đọc được thì không ai được đè nó.
        storage.setItem(LOCAL_BACKUP_KEY, 'not json');
        storage.setItem(KEY, '{broken');
        expect(save()).toBe('failed');
        expect(storage.getItem(KEY)).toBe('{broken');
    });
});
