import { describe, expect, it } from 'vitest';
import {
    deleteTemplate,
    loadTemplates,
    saveTemplate,
    TEMPLATES_KEY,
    templateIdFor,
} from './templates';

function memoryStorage() {
    const data = new Map<string, string>();
    return {
        data,
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        removeItem: (k: string) => void data.delete(k),
        clear: () => data.clear(),
        key: () => null,
        length: 0,
    } satisfies Storage & { data: Map<string, string> };
}

describe('drawing templates', () => {
    it('save, load and delete, wrapped in version 1', () => {
        const storage = memoryStorage();
        saveTemplate('  Đỏ 2px ', { color: '#EF4444', lineWidth: 2 }, storage);
        saveTemplate('Xanh', { color: '#22C55E' }, storage);
        expect(JSON.parse(storage.data.get(TEMPLATES_KEY)!)).toEqual({
            version: 1,
            templates: [
                {
                    id: 'template:đỏ 2px',
                    name: 'Đỏ 2px',
                    style: { color: '#EF4444', lineWidth: 2 },
                },
                { id: 'template:xanh', name: 'Xanh', style: { color: '#22C55E' } },
            ],
        });
        // Cùng tên thì thay chứ không chồng.
        saveTemplate('đỏ 2PX', { color: '#000000' }, storage);
        expect(loadTemplates(storage)).toHaveLength(2);
        expect(loadTemplates(storage).map((x) => x.name)).toEqual(['đỏ 2PX', 'Xanh']);
        expect(deleteTemplate(templateIdFor('Xanh'), storage).map((x) => x.name)).toEqual([
            'đỏ 2PX',
        ]);
        expect(loadTemplates(storage)).toHaveLength(1);
        // Tên trống không lưu.
        expect(saveTemplate('  ', { color: '#fff' }, storage)).toHaveLength(1);
    });

    it('version 1 without templates, other versions and a bare BI array are empty', () => {
        const storage = memoryStorage();
        storage.setItem(TEMPLATES_KEY, JSON.stringify({ version: 1 }));
        expect(loadTemplates(storage)).toEqual([]);
        storage.setItem(TEMPLATES_KEY, JSON.stringify({ version: 2, templates: [] }));
        expect(loadTemplates(storage)).toEqual([]);
        storage.setItem(
            TEMPLATES_KEY,
            JSON.stringify([{ id: 'template:a', name: 'A', style: {} }]),
        );
        expect(loadTemplates(storage)).toEqual([]);
        expect(loadTemplates(null)).toEqual([]);
    });

    it('stored values are kept inside what a drawing can take', () => {
        const storage = memoryStorage();
        storage.setItem(
            TEMPLATES_KEY,
            JSON.stringify({
                version: 1,
                templates: [
                    {
                        id: 'template:huge',
                        name: 'Huge',
                        style: { lineWidth: 99, fontSize: 1e6, opacity: 7, lineStyle: 'wavy' },
                    },
                    { id: '', name: 'No id', style: {} },
                    { id: 'template:x', name: 'X', style: 'red' },
                ],
            }),
        );
        expect(loadTemplates(storage)).toEqual([
            {
                id: 'template:huge',
                name: 'Huge',
                style: { lineWidth: 24, fontSize: 48, opacity: 1 },
            },
        ]);
    });

    it('broken JSON reads empty and is not written over until a save', () => {
        const storage = memoryStorage();
        storage.setItem(TEMPLATES_KEY, '{');
        expect(loadTemplates(storage)).toEqual([]);
        expect(storage.data.get(TEMPLATES_KEY)).toBe('{');
        saveTemplate('Mới', { color: '#fff' }, storage);
        expect(JSON.parse(storage.data.get(TEMPLATES_KEY)!).templates).toHaveLength(1);
    });

    it('blocked storage reads empty and saving does not throw', () => {
        const blocked = {
            getItem: () => {
                throw new DOMException('blocked', 'SecurityError');
            },
            setItem: () => {
                throw new DOMException('full', 'QuotaExceededError');
            },
        } as unknown as Storage;
        expect(loadTemplates(blocked)).toEqual([]);
        expect(saveTemplate('A', { color: '#fff' }, blocked).map((x) => x.name)).toEqual(['A']);
    });
});
