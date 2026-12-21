import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawingId, groupId } from './ids';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => vi.unstubAllGlobals());

describe('drawing ids', () => {
    it('uses crypto.randomUUID when it exists', () => {
        const randomUUID = vi.fn(() => '00000000-0000-4000-8000-000000000000');
        vi.stubGlobal('crypto', { randomUUID, getRandomValues: () => {} });
        expect(drawingId()).toBe('d-00000000-0000-4000-8000-000000000000');
        expect(groupId()).toBe('g-00000000-0000-4000-8000-000000000000');
        expect(randomUUID).toHaveBeenCalledTimes(2);
    });

    it('builds a v4 uuid from getRandomValues outside a secure context', () => {
        const real = globalThis.crypto;
        // Trang http không an toàn: không có `randomUUID`.
        vi.stubGlobal('crypto', {
            getRandomValues: <T extends ArrayBufferView>(a: T) => real.getRandomValues(a),
        });
        const ids = Array.from({ length: 50 }, drawingId);
        for (const id of ids) expect(id.slice(2)).toMatch(UUID);
        expect(ids[0]).toMatch(/^d-[0-9a-f-]{36}$/);
        expect(groupId()).toMatch(/^g-[0-9a-f-]{36}$/);
        expect(new Set(ids).size).toBe(ids.length);
    });
});
