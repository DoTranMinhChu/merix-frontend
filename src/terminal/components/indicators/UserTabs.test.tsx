// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import type { IndicatorCard, IndicatorPage } from '../../../library/types';
import { recordUse, searchLibrary, type LibResult } from '../../../library/client';
import { terminalT } from '../../i18n';
import { DRAFT_PREFIX, newDraft, saveDraft } from '../../indicators/drafts';
import { addInstance, type IndicatorInstance } from '../../indicators/instance';
import { IndicatorBrowser, type IndicatorBrowserProps } from './IndicatorBrowser';

vi.mock('../../../library/client', () => ({ searchLibrary: vi.fn(), recordUse: vi.fn() }));
const search = vi.mocked(searchLibrary);

const card = (n: number, patch: Partial<IndicatorCard> = {}): IndicatorCard => ({
    indicatorId: n,
    slug: `slug_${n}`,
    name: `Chỉ báo ${n}`,
    summary: '',
    category: 'TREND',
    visibility: 'OPEN',
    author: { handle: 'an', displayName: 'An' },
    latestVersionId: n * 10,
    latestVersion: '1.0.0',
    publishedAt: '2026-12-01T00:00:00Z',
    useCount: 1234,
    likeCount: 0,
    derivedFrom: null,
    ...patch,
});
const page = (
    items: IndicatorCard[],
    nextCursor: string | null = null,
): LibResult<IndicatorPage> => ({ ok: true, data: { items, nextCursor } });
const OFFLINE: LibResult<IndicatorPage> = { ok: false, status: 0, code: 'NETWORK' };

const data = new Map<string, string>();
const storage: Storage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
    clear: () => data.clear(),
    key: (i) => [...data.keys()][i] ?? null,
    get length() {
        return data.size;
    },
};

beforeEach(() => {
    vi.useFakeTimers();
    storage.clear();
    search.mockReset().mockResolvedValue(page([]));
    vi.mocked(recordUse).mockReset();
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

function setup(patch: Partial<IndicatorBrowserProps> = {}) {
    const [list, setList] = createSignal<readonly IndicatorInstance[]>([]);
    const onEdit = vi.fn();
    const onClose = vi.fn();
    const push = vi.fn(() => 1);
    render(() => (
        <IndicatorBrowser
            variant="dialog"
            indicators={list()}
            onAdd={(defId) => {
                const outcome = addInstance(list(), defId);
                if (outcome.ok) setList(outcome.list);
                return outcome;
            }}
            // `undefined` trong `patch` không đè được prop đứng trước nó.
            onEdit={'onEdit' in patch ? patch.onEdit : onEdit}
            onApplySet={vi.fn()}
            onClose={onClose}
            storage={storage}
            notices={{ push }}
            t={terminalT('vi')}
            locale="vi"
            {...patch}
        />
    ));
    return { list, onEdit, onClose, push };
}

const draft = (name: string) => {
    const made = newDraft({ name, source: 'indicator("x")' });
    expect(saveDraft(made, storage)).toBe('saved');
    return made;
};
const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const input = () => screen.getByRole('combobox') as HTMLInputElement;
const type = (text: string) => fireEvent.input(input(), { target: { value: text } });
const names = () =>
    [...document.querySelectorAll('.search-option .search-label')].map((el) => el.textContent);
const choose = (name: string) =>
    fireEvent.click(
        [...document.querySelectorAll('[role=option]')].find((el) =>
            el.textContent!.includes(name),
        )!,
    );
/** Cho `ms` trôi qua cùng mọi lời hứa đang chờ. */
const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

describe('own drafts', () => {
    it('drafts list, add, edit and delete in two presses', async () => {
        const slow = draft('Đường chậm');
        await pass(5);
        const fast = draft('Đường nhanh');
        const { list, onEdit, onClose } = setup();
        tab('Của tôi');
        expect(names()).toEqual(['Đường nhanh', 'Đường chậm']);
        type('cham');
        expect(names()).toEqual(['Đường chậm']);
        type('');

        choose('Đường nhanh');
        expect(list().map((each) => each.defId)).toEqual([`custom:${fast.id}`]);
        expect(document.querySelector('.search-mark')!.textContent).toBe('✓ Đã thêm');

        // Hộp thoại chặn trang: mở trình soạn thì đóng hộp.
        fireEvent.click(button('Sửa công thức Đường chậm'));
        expect(onEdit).toHaveBeenLastCalledWith({ kind: 'draft', id: slow.id });
        expect(onClose).toHaveBeenCalledTimes(1);
        fireEvent.click(button('Công thức mới'));
        expect(onEdit).toHaveBeenLastCalledWith({ kind: 'new' });

        const gone = button('Xoá bản nháp Đường chậm');
        gone.focus();
        fireEvent.click(gone);
        expect(names()).toHaveLength(2);
        expect(button('Bấm lần nữa để xoá Đường chậm')).toBe(gone);
        // Rời nút là thôi xoá.
        input().focus();
        expect(button('Xoá bản nháp Đường chậm')).toBe(gone);
        gone.focus();
        fireEvent.click(gone);
        await pass(600);
        fireEvent.click(gone);
        await pass();
        expect(names()).toEqual(['Đường nhanh']);
        expect(storage.getItem(DRAFT_PREFIX + slow.id)).toBeNull();
        // Nút vừa bấm không còn: tiêu điểm vẫn ở trong hộp, kẻo Esc và Tab mất tác dụng.
        expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    });

    it('a double click, a double tap or a held Enter does not delete', async () => {
        draft('A');
        setup();
        tab('Của tôi');
        const trash = button('Xoá bản nháp A');
        trash.focus();
        // Bấm đúp chậm theo cài đặt của máy: trình duyệt vẫn đếm là lần thứ hai.
        fireEvent.click(trash, { detail: 1 });
        await pass(600);
        fireEvent.click(trash, { detail: 2 });
        expect(names()).toEqual(['A']);
        input().focus();
        // Chạm đúp: có máy không đếm, chỉ biết là quá sát nhau.
        trash.focus();
        fireEvent.click(trash);
        await pass(200);
        fireEvent.click(trash);
        expect(names()).toEqual(['A']);
        // Giữ Enter: phím lặp bị chặn nên trình duyệt không tạo cú bấm nào nữa.
        expect(fireEvent.keyDown(trash, { key: 'Enter' })).toBe(true);
        expect(fireEvent.keyDown(trash, { key: 'Enter', repeat: true })).toBe(false);
        await pass(600);
        fireEvent.click(trash);
        expect(names()).toEqual([]);
    });

    it('follows drafts saved elsewhere, and says when there are none', () => {
        setup();
        tab('Của tôi');
        expect(screen.getByText('Bạn chưa có bản nháp nào.')).toBeTruthy();
        draft('Mới lưu');
        expect(names()).toEqual(['Mới lưu']);
        type('zzz');
        expect(document.querySelector('.search-empty')!.textContent).toBe(
            'Không có bản nháp nào khớp.',
        );
    });

    it('Tab reaches the row buttons and stays in the dialog', () => {
        draft('A');
        setup();
        tab('Của tôi');
        const last = button('Xoá bản nháp A');
        last.focus();
        fireEvent.keyDown(last, { key: 'Tab' });
        expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Của tôi' }));
        fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true });
        expect(document.activeElement).toBe(last);
    });

    it('no editor, no buttons that lead nowhere', () => {
        draft('A');
        setup({ onEdit: undefined });
        tab('Của tôi');
        expect(screen.queryByRole('button', { name: /Công thức mới|Sửa công thức/ })).toBeNull();
    });
});

describe('library', () => {
    it('library search waits, needs two characters and drops stale answers', async () => {
        setup();
        await pass(1000);
        // Chưa mở thẻ thì không gọi mạng.
        expect(search).not.toHaveBeenCalled();
        search.mockResolvedValueOnce(page([card(1)]));
        tab('Thư viện');
        await pass();
        expect(search).toHaveBeenCalledTimes(1);
        expect(names()).toEqual(['Chỉ báo 1']);

        type('r');
        await pass(1000);
        expect(search).toHaveBeenCalledTimes(1);
        expect(names()).toEqual([]);
        // Người nhìn và người nghe cùng biết vì sao chưa có gì.
        for (const box of ['.search-empty', '[role=status].sr-only'])
            expect(document.querySelector(box)!.textContent).toBe('Nhập ít nhất 2 ký tự để tìm.');

        let slow!: (value: LibResult<IndicatorPage>) => void;
        search.mockReturnValueOnce(new Promise((resolve) => (slow = resolve)));
        type('rs');
        await pass(299);
        expect(search).toHaveBeenCalledTimes(1);
        // Kết quả của chữ cũ không nằm lại: Enter lúc này không thêm nhầm.
        expect(names()).toEqual([]);
        await pass(1);
        expect(search).toHaveBeenLastCalledWith({ q: 'rs', after: '' });

        search.mockResolvedValueOnce(page([card(3)]));
        type('rsi');
        await pass(300);
        expect(names()).toEqual(['Chỉ báo 3']);
        slow(page([card(2)]));
        await pass();
        expect(names()).toEqual(['Chỉ báo 3']);
    });

    it('adding from the library pins the version and records the use', async () => {
        search.mockResolvedValue(page([card(4)]));
        const { list, onEdit, onClose } = setup();
        tab('Thư viện');
        await pass();
        const row = document.querySelector('.search-option')!;
        expect(row.textContent).toContain('của @an');
        expect(row.textContent).toContain('1.234 người dùng');
        const link = screen.getByRole('link', { name: 'Mở trang chỉ báo Chỉ báo 4' });
        expect(link.getAttribute('href')).toBe('/indicator/slug_4');

        choose('Chỉ báo 4');
        expect(list().map((each) => each.defId)).toEqual(['lib:40']);
        expect(recordUse).toHaveBeenCalledExactlyOnceWith(40);

        fireEvent.click(button('Tạo bản sửa Chỉ báo 4'));
        expect(onEdit).toHaveBeenCalledWith({ kind: 'fork', versionId: 40 });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('a full chart adds nothing and records nothing', async () => {
        search.mockResolvedValue(page([card(4)]));
        const { push } = setup({ onAdd: () => ({ ok: false, reason: 'limit' }) });
        tab('Thư viện');
        await pass();
        choose('Chỉ báo 4');
        expect(push).toHaveBeenCalledWith('indicators.limit', { max: 12 });
        expect(recordUse).not.toHaveBeenCalled();
    });

    it('a hidden indicator says it is not usable yet and cannot be added or forked', async () => {
        search.mockResolvedValue(page([card(5, { visibility: 'PROTECTED' }), card(6)]));
        const { list } = setup();
        tab('Thư viện');
        await pass();
        expect(
            screen.getAllByRole('option').map((each) => each.getAttribute('aria-disabled')),
        ).toEqual(['true', null]);
        expect(document.querySelector('[role=option]')!.textContent).toContain(
            'Công thức ẩn, chưa dùng được trên biểu đồ.',
        );
        choose('Chỉ báo 5');
        fireEvent.keyDown(input(), { key: 'Enter' });
        expect(list()).toEqual([]);
        expect(recordUse).not.toHaveBeenCalled();
        expect(screen.queryByRole('button', { name: 'Tạo bản sửa Chỉ báo 5' })).toBeNull();
        expect(screen.getByRole('link', { name: /Chỉ báo 5/ })).toBeTruthy();
    });

    it('loads more after the last one, without repeats', async () => {
        search.mockResolvedValueOnce(page([card(1), card(2)], 'c1'));
        setup();
        tab('Thư viện');
        await pass();
        search.mockResolvedValueOnce(page([card(2), card(3)]));
        fireEvent.click(button('Tải thêm'));
        // Bấm lần hai trong lúc chờ: không gọi thêm.
        fireEvent.click(button('Tải thêm'));
        await pass();
        expect(search).toHaveBeenCalledTimes(2);
        expect(search).toHaveBeenLastCalledWith({ q: '', after: 'c1' });
        expect(names()).toEqual(['Chỉ báo 1', 'Chỉ báo 2', 'Chỉ báo 3']);
        expect(screen.queryByRole('button', { name: 'Tải thêm' })).toBeNull();
    });

    it('a failed search offers retry', async () => {
        search.mockResolvedValueOnce(OFFLINE);
        setup();
        tab('Thư viện');
        await pass();
        expect(screen.getByRole('alert').textContent).toContain('Chưa tải được thư viện.');
        search.mockResolvedValueOnce(page([card(1)], 'c1'));
        fireEvent.click(button('Thử lại'));
        await pass();
        expect(screen.queryByRole('alert')).toBeNull();
        expect(names()).toEqual(['Chỉ báo 1']);

        // Trang sau hỏng: các dòng đã có ở lại, thử lại đúng trang ấy.
        search.mockResolvedValueOnce(OFFLINE);
        fireEvent.click(button('Tải thêm'));
        await pass();
        expect(names()).toEqual(['Chỉ báo 1']);
        search.mockResolvedValueOnce(page([card(2)]));
        fireEvent.click(button('Thử lại'));
        await pass();
        expect(search).toHaveBeenLastCalledWith({ q: '', after: 'c1' });
        expect(names()).toEqual(['Chỉ báo 1', 'Chỉ báo 2']);
    });

    it('names render as text', async () => {
        const evil = '<img src=x onerror=alert(1)>';
        draft(evil);
        search.mockResolvedValue(
            page([
                card(1, { name: evil, slug: '../x', author: { handle: evil, displayName: '' } }),
            ]),
        );
        setup();
        tab('Của tôi');
        expect(names()).toEqual([evil]);
        tab('Thư viện');
        await pass();
        expect(names()).toEqual([evil]);
        expect(document.querySelector('img')).toBeNull();
        expect(screen.getByRole('link').getAttribute('href')).toBe('/indicator/..%2Fx');
    });

    it('speaks English', async () => {
        search.mockResolvedValue(page([card(1, { name: 'RSI', useCount: 1 })]));
        setup({ locale: 'en' });
        tab('Library');
        await pass();
        expect(document.querySelector('[role=option]')!.textContent).toContain('by @an · 1 user');
        expect(screen.getByRole('link').getAttribute('href')).toBe('/en/indicator/slug_1');
    });
});
