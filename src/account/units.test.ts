import { describe, expect, it } from 'vitest';
import { DOC_KINDS, docRefOf, isLiveKey, storageKeyOf, syncedKeys, unitId } from './units';

describe('units', () => {
    it('drawings keys map to their symbol and back', () => {
        const ref = docRefOf('merix.drawings.FPT');
        expect(ref).toEqual({ kind: 'drawings', key: 'FPT' });
        expect(storageKeyOf(ref!)).toBe('merix.drawings.FPT');
        expect(unitId(ref!)).toBe('drawings/FPT');
        for (const kind of DOC_KINDS.filter((k) => k !== 'drawings' && k !== 'customIndicators')) {
            expect(docRefOf(`merix.${kind}`)).toEqual({ kind, key: 'default' });
            expect(storageKeyOf({ kind, key: 'default' })).toBe(`merix.${kind}`);
        }
        expect(unitId({ kind: 'workspace', key: 'default' })).toBe('workspace/default');
    });

    it('draft keys map to their id and back', () => {
        const id = '0b0c1d2e-0000-4000-8000-000000000000';
        const ref = docRefOf(`merix.customIndicators.${id}`);
        expect(ref).toEqual({ kind: 'customIndicators', key: id });
        expect(storageKeyOf(ref!)).toBe(`merix.customIndicators.${id}`);
        expect(unitId(ref!)).toBe(`customIndicators/${id}`);
        expect(isLiveKey(`merix.customIndicators.${id}`)).toBe(true);
        // Đúng thứ tự CHECK của backend.
        expect(DOC_KINDS.at(-1)).toBe('customIndicators');
        for (const key of ['', '.', '.default', `.${id}.x`, `.${id.toUpperCase()}`])
            expect(docRefOf(`merix.customIndicators${key}`), key).toBeNull();
        expect(docRefOf('merix.editorBuffer')).toBeNull();
    });

    it('backups and device-only keys are not units', () => {
        for (const key of [
            'merix.drawingsBackup.FPT',
            'merix.commandRecents',
            'merix.lastSymbol',
            'merix.watchlists',
            'merix.drawings',
            'merix-theme',
        ])
            expect(docRefOf(key)).toBeNull();
    });

    it('a malformed drawings key is not a unit', () => {
        expect(docRefOf('merix.drawings.fpt')).toBeNull();
        expect(docRefOf('merix.drawings.')).toBeNull();
    });

    it('lists the synced keys and tells which are live', () => {
        const map = new Map(
            ['merix.workspace', 'merix.drawings.FPT', 'merix.lastSymbol'].map((k) => [k, '{}']),
        );
        const storage = {
            length: map.size,
            key: (i: number) => [...map.keys()][i] ?? null,
        } as unknown as Storage;
        expect(syncedKeys(storage).sort()).toEqual([
            'merix-watchlist',
            'merix.drawings.FPT',
            'merix.watchlists',
            'merix.workspace',
        ]);
        expect(isLiveKey('merix.watchlists')).toBe(true);
        expect(isLiveKey('merix.drawings.FPT')).toBe(true);
        expect(isLiveKey('merix.workspace')).toBe(false);
        expect(isLiveKey('merix.drawingsBackup.FPT')).toBe(false);
    });
});
