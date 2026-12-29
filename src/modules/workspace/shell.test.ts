// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';

/** `shell.ts` chạy ngay khi nạp: dựng trang trước, rồi nạp lại. */
async function load(path: string, body: string) {
    history.replaceState(null, '', path);
    document.body.innerHTML = body;
    vi.resetModules();
    await import('./shell');
}

describe('token trên thanh địa chỉ', () => {
    it('bị bỏ khi form đã giữ nó trong trường ẩn', async () => {
        await load('/account/verify?token=abc', '<input type="hidden" name="token" value="abc">');
        expect(location.pathname).toBe('/account/verify');
        expect(location.search).toBe('');
    });

    it('giữ nguyên khi trang không có trường đó', async () => {
        await load('/account/verify?token=abc', '<p></p>');
        expect(location.search).toBe('?token=abc');
    });
});
