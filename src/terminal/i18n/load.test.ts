import { describe, expect, it, vi } from 'vitest';

// Chunk `en` không tải được (mất mạng, trang vừa có bản mới).
vi.mock('./en', () => {
    throw new Error('chunk failed');
});

describe('loadTerminalCatalog', () => {
    it('a failed English chunk rejects, and the terminal falls back to Vietnamese', async () => {
        // `setupFiles` đã nạp `en` thật: nạp lại module để `import('./en')` đi qua bản mock.
        vi.resetModules();
        const { loadTerminalCatalog, terminalT, vi: viCatalog } = await import('./index');
        await expect(loadTerminalCatalog('en')).rejects.toThrow();
        expect(terminalT('en')('toolbar.layout')).toBe(viCatalog['toolbar.layout']);
        // `vi` có sẵn: không tải gì.
        await expect(loadTerminalCatalog('vi')).resolves.toBeUndefined();
    });
});
