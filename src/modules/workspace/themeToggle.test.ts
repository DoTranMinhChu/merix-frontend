// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseTheme, setTheme, startTheme } from './themeToggle';

/** Node có `localStorage` riêng che bản của happy-dom, nên dựng một kho nhỏ. */
const kept = new Map<string, string>();
vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    clear: () => kept.clear(),
});

const root = document.documentElement;
const seen: string[] = [];
document.addEventListener('merix:theme', (e) => seen.push((e as CustomEvent<string>).detail));

beforeEach(() => {
    root.lang = 'vi';
    root.dataset.theme = 'dark';
    document.body.innerHTML = '<button data-theme-toggle><svg></svg></button>';
    localStorage.clear();
    seen.length = 0;
});
afterEach(() => vi.restoreAllMocks());

describe('đổi nền', () => {
    // Đứng đầu: mỗi lần `startTheme` gắn thêm một bộ nghe bấm vào cùng `document`.
    it('lựa chọn đã lưu thắng cookie; bấm nút thì đảo nền', () => {
        localStorage.setItem('merix.theme', 'light');
        startTheme();
        expect(root.dataset.theme).toBe('light');
        document.querySelector('button')!.click();
        expect(root.dataset.theme).toBe('dark');
        expect(localStorage.getItem('merix.theme')).toBe('dark');
        expect(seen).toEqual(['light', 'dark']);
    });

    it('ghi thuộc tính, localStorage, cookie, tên của nút và bắn sự kiện', () => {
        setTheme('light');
        expect(root.dataset.theme).toBe('light');
        expect(localStorage.getItem('merix.theme')).toBe('light');
        expect(document.cookie).toContain('merix_theme=light');
        const button = document.querySelector('button')!;
        expect(button.getAttribute('aria-label')).toBe('Nền tối');
        expect(button.title).toBe('Nền tối');
        expect(button.querySelector('svg')).not.toBeNull();
        expect(seen).toEqual(['light']);
        // Đặt lại đúng nền đang có thì biểu đồ không phải vẽ lại.
        setTheme('light');
        expect(seen).toEqual(['light']);
    });

    it('giá trị lạ về tối', () => {
        for (const odd of ['LIGHT', '', 'x', null, undefined]) expect(parseTheme(odd)).toBe('dark');
        root.dataset.theme = 'light';
        localStorage.setItem('merix.theme', 'hồng');
        startTheme();
        expect(root.dataset.theme).toBe('dark');
        expect(document.cookie).toContain('merix_theme=dark');
    });

    it('chưa có khoá mới thì lấy lựa chọn cũ của trang quản trị, và không xoá nó', () => {
        localStorage.setItem('merix-theme', 'light');
        startTheme();
        expect(root.dataset.theme).toBe('light');
        expect(localStorage.getItem('merix-theme')).toBe('light');
    });

    it('chưa lưu gì thì giữ nền máy chủ đã dựng', () => {
        root.dataset.theme = 'light';
        startTheme();
        expect(root.dataset.theme).toBe('light');
        expect(seen).toEqual([]);
    });

    it('kho bị chặn thì vẫn đổi được', () => {
        vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
            throw new Error('blocked');
        });
        setTheme('light');
        expect(root.dataset.theme).toBe('light');
        expect(document.cookie).toContain('merix_theme=light');
    });
});
