// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';

/** `shell.ts` chạy ngay khi nạp: dựng trang trước, rồi nạp lại. */
async function load(path: string, body: string) {
    history.replaceState(null, '', path);
    document.body.innerHTML = body;
    vi.resetModules();
    await import('./shell');
}

describe('chỗ cuộn của main', () => {
    it('nhớ trong mục lịch sử khi rời trang, đặt lại khi quay về', async () => {
        document.body.dataset.frame = 'page';
        await load('/library', '<main></main>');
        document.querySelector('main')!.scrollTop = 420;
        window.dispatchEvent(new Event('pagehide'));
        expect(history.state).toEqual({ mainTop: 420 });

        document.body.innerHTML = '<main></main>';
        vi.resetModules();
        await import('./shell');
        expect(document.querySelector('main')!.scrollTop).toBe(420);
        delete document.body.dataset.frame;
    });
});

describe('phím cuộn khi chưa focus vào đâu', () => {
    const press = (key: string, init: KeyboardEventInit = {}, at: Element = document.body) =>
        at.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }));

    it('đưa focus vào main, không vẽ vành; phím khác và phím kèm Ctrl thì không', async () => {
        document.body.dataset.frame = 'page';
        await load('/library', '<main tabindex="-1"></main><button></button>');
        const main = document.querySelector('main')!;
        press('PageDown', { ctrlKey: true });
        press('a');
        press('PageDown', {}, document.querySelector('button')!);
        expect(document.activeElement).toBe(document.body);
        press('PageDown');
        expect(document.activeElement).toBe(main);
        expect(main.style.outlineStyle).toBe('none');
        main.blur();
        expect(main.style.outlineStyle).toBe('');
        delete document.body.dataset.frame;
    });

    it('trang cố định: chỉ khi có khung được đánh dấu', async () => {
        document.body.dataset.frame = 'fixed';
        await load('/', '<main tabindex="-1"><div tabindex="0"></div></main>');
        const pane = document.querySelector('div')!;
        press(' ');
        expect(document.activeElement).toBe(document.body);
        pane.dataset.mainPane = '';
        press(' ');
        expect(document.activeElement).toBe(pane);
        delete document.body.dataset.frame;
    });
});

describe('nút quay lại', () => {
    it('có trang trước thì lùi; thẻ mới thì theo liên kết', async () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        const length = vi.spyOn(history, 'length', 'get').mockReturnValue(2);
        vi.spyOn(document, 'referrer', 'get').mockReturnValue(location.origin + '/');
        await load('/chart/FPT', '<a data-back href="#x"></a>');
        const click = () =>
            document
                .querySelector('a')!
                .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        expect(click()).toBe(false);
        expect(back).toHaveBeenCalledOnce();
        length.mockReturnValue(1);
        expect(click()).toBe(true);
        expect(back).toHaveBeenCalledOnce();
        vi.restoreAllMocks();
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
