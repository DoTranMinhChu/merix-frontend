/**
 * Đổi nền sáng, tối. Lựa chọn nằm ở `localStorage['merix.theme']` và cookie `merix_theme`: máy chủ
 * đọc cookie để dựng đúng nền ngay lần vẽ đầu (CSP cấm script nhúng). Ai vẽ bằng màu tính sẵn
 * (biểu đồ) thì nghe sự kiện `merix:theme` trên `document`.
 */
import { clientTranslations } from '@core/i18n';

export type Theme = 'light' | 'dark';
export const THEME_KEY = 'merix.theme';
export const THEME_COOKIE = 'merix_theme';
/** Khoá của nút đổi nền cũ ở trang quản trị: đọc một lần khi chưa có khoá mới. */
const OLD_KEY = 'merix-theme';

export const parseTheme = (value: string | null | undefined): Theme =>
    value === 'light' ? 'light' : 'dark';

export const currentTheme = (): Theme => parseTheme(document.documentElement.dataset.theme);

function show(theme: Theme): void {
    const root = document.documentElement;
    const changed = currentTheme() !== theme;
    root.dataset.theme = theme;
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${THEME_COOKIE}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    const t = clientTranslations();
    document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
        const name = t(theme === 'light' ? 'theme.dark' : 'theme.light');
        button.setAttribute('aria-label', name);
        button.setAttribute('title', name);
    });
    if (!changed) return;
    document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', getComputedStyle(root).getPropertyValue('--color-panel').trim());
    document.dispatchEvent(new CustomEvent<Theme>('merix:theme', { detail: theme }));
}

export function setTheme(theme: Theme): void {
    try {
        localStorage.setItem(THEME_KEY, theme);
    } catch {
        /* Kho bị chặn: cookie vẫn giữ lựa chọn. */
    }
    show(theme);
}

/** Lựa chọn trên máy này thắng cookie (cookie hết hạn, hay tab khác vừa đổi). */
function restore(): void {
    let saved: string | null = null;
    try {
        saved = localStorage.getItem(THEME_KEY) ?? localStorage.getItem(OLD_KEY);
    } catch {
        /* Kho bị chặn: giữ nền máy chủ đã dựng. */
    }
    if (saved !== null) show(parseTheme(saved));
}

export function startTheme(): void {
    restore();
    window.addEventListener('storage', (event) => {
        if (event.key === THEME_KEY) restore();
    });
    // Trang lấy lại từ bộ nhớ của trình duyệt (nút Quay lại) có thể đã lỡ một lần đổi nền.
    window.addEventListener('pageshow', (event) => {
        if (event.persisted) restore();
    });
    document.addEventListener('click', (event) => {
        if ((event.target as Element | null)?.closest?.('[data-theme-toggle]'))
            setTheme(currentTheme() === 'light' ? 'dark' : 'light');
    });
}
