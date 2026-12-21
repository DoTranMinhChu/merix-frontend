import {
    browserStorage,
    defaultSymbols,
    loadWatchlists,
} from '../../terminal/workspace/watchlists';
import { clientTranslations } from '@core/i18n';

const t = clientTranslations();
const root = document.documentElement;
// Chỉ trang quản trị còn nút đổi giao diện; trang công khai luôn nền tối (thiết kế §2).
const toggles = document.querySelectorAll('[data-theme-toggle]');
if (toggles.length) {
    try {
        root.classList.toggle('light', localStorage.getItem('merix-theme') === 'light');
    } catch {
        /* Defaults remain usable when storage is disabled. */
    }
}
function count() {
    const saved = defaultSymbols(loadWatchlists(browserStorage()));
    document
        .querySelectorAll('[data-watch-count]')
        .forEach((el) => (el.textContent = String(saved.length)));
}
count();
window.addEventListener('merix-watchlist', count);
window.addEventListener('storage', count);
toggles.forEach((button) =>
    button.addEventListener('click', () => {
        const light = root.classList.toggle('light');
        try {
            localStorage.setItem('merix-theme', light ? 'light' : 'dark');
        } catch {}
        button.setAttribute(
            'aria-label',
            light ? t('theme.switchToDark') : t('theme.switchToLight'),
        );
    }),
);
document.addEventListener('keydown', (event) => {
    if (
        event.key === '/' &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement) &&
        !(event.target instanceof HTMLSelectElement)
    ) {
        event.preventDefault();
        document.querySelector<HTMLInputElement>('#global-search')?.focus();
    }
});
