// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';

/** `shell.ts` chạy ngay khi nạp: dựng trang trước, rồi nạp lại. */
async function load(path: string, body: string) {
    history.replaceState(null, '', path);
    document.body.innerHTML = body;
    vi.resetModules();
    await import('./shell');
}

describe('thanh thẻ', () => {
    it('cuộn để thẻ đang mở nằm giữa', async () => {
        const rect = vi
            .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
            .mockImplementation(function (this: HTMLElement) {
                return { left: this.tagName === 'A' ? 400 : 10 } as DOMRect;
            });
        await load('/', '<nav class="tabs-top"><a aria-current="page">d</a></nav>');
        // happy-dom không dàn trang: bề rộng bằng 0, nên còn lại đúng khoảng cách hai mép.
        expect(document.querySelector('.tabs-top')?.scrollLeft).toBe(390);
        rect.mockRestore();
    });
});

describe('phần cộng đồng', () => {
    const startBell = vi.fn();
    const bindSocial = vi.fn();
    vi.doMock('../../community/bell', () => ({ startBell }));
    vi.doMock('../../community/social', () => ({ bindSocial }));

    it('chỉ nạp khi trang có chuông hay có nút', async () => {
        await load('/', '<p></p>');
        await new Promise((ok) => setTimeout(ok, 20));
        expect(startBell).not.toHaveBeenCalled();
        expect(bindSocial).not.toHaveBeenCalled();
        await load('/', '<a data-bell="x"></a><button data-social></button>');
        await vi.waitFor(() => expect(bindSocial).toHaveBeenCalledExactlyOnceWith(document));
        await vi.waitFor(() =>
            expect(startBell).toHaveBeenCalledExactlyOnceWith(document.querySelector('a')),
        );
    });

    it('không nạp được phần nút thì trang nói ra', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        bindSocial.mockImplementationOnce(() => {
            throw new TypeError('chunk');
        });
        await load('/', '<button data-social disabled></button><p data-social-failed hidden></p>');
        await vi.waitFor(() =>
            expect(document.querySelector<HTMLElement>('[data-social-failed]')!.hidden).toBe(false),
        );
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });
});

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
