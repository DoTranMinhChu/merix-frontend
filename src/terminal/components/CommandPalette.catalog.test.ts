// @vitest-environment happy-dom
/**
 * Trang tiếng Việt không nạp catalog `en` lúc khởi động (`main.ts`): bảng lệnh tự nạp nó. Ca này không
 * dùng bản nạp sẵn của `test-setup.ts`: dựng lại mọi module (nên không có JSX, kẻo dính bản Solid cũ),
 * rồi giữ chunk `en` tới khi ca thả.
 */
import { afterEach, expect, it, vi } from 'vitest';
import type { PaletteDeps } from './CommandPalette';

afterEach(() => {
    vi.doUnmock('../i18n/en');
    vi.doUnmock('../data/symbols');
});

it('a Vietnamese page searches Vietnamese names first, then English ones once the catalog arrives', async () => {
    vi.resetModules();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.doMock('../i18n/en', async () => {
        await gate;
        return vi.importActual('../i18n/en');
    });
    vi.doMock('../data/symbols', () => ({ searchSymbols: async () => [], rememberName: () => {} }));
    const { cleanup, fireEvent, render, screen } = await import('@solidjs/testing-library');
    const { createComponent } = await import('solid-js');
    const { CommandPaletteHost } = await import('./CommandPalette');
    const { DEFAULT_WORKSPACE } = await import('../workspace/storage');
    const deps = {
        locale: 'vi',
        ws: DEFAULT_WORKSPACE,
        actions: {},
        drawing: { actions: { pickTool: () => {} } },
        notices: { push: () => {} },
        storage: null,
        shortcuts: {},
        overrides: {},
        mode: 'desktop',
        onTab: () => {},
        addIndicator: () => ({ ok: true }),
        screenshot: () => {},
        share: () => {},
    } as unknown as PaletteDeps;
    try {
        render(() =>
            createComponent(CommandPaletteHost, {
                deps,
                held: () => ({ text: '', enter: false }),
                onClose: () => {},
            }),
        );
        const input = screen.getByRole<HTMLInputElement>('combobox');
        fireEvent.input(input, { target: { value: 'lưu ảnh' } });
        expect(screen.getByText('Lưu ảnh chụp')).toBeTruthy();
        fireEvent.input(input, { target: { value: 'save a screenshot' } });
        expect(screen.queryByText('Lưu ảnh chụp')).toBeNull();
        release();
        expect(await screen.findByText('Lưu ảnh chụp')).toBeTruthy();
    } finally {
        cleanup();
    }
}, 30_000);
