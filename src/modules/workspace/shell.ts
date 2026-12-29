import {
    browserStorage,
    defaultSymbols,
    loadWatchlists,
    LAST_SYMBOL_KEY,
    SYMBOL_PATTERN,
} from '../../terminal/workspace/watchlists';
import { clientTranslations, localePath } from '@core/i18n';
import { accountReady } from '../../account/boot';

const t = clientTranslations();
void accountReady();
// Phần cộng đồng chỉ nạp khi trang có chuông (người đã đăng nhập) hay có nút của nó.
const bell = document.querySelector<HTMLAnchorElement>('a[data-bell]');
if (bell) import('../../community/bell').then((m) => m.startBell(bell), console.warn);
if (document.querySelector('[data-social]'))
    import('../../community/social')
        .then((m) => m.bindSocial(document))
        .catch((error: unknown) => {
            console.warn(error);
            // Các nút vẫn đang khoá: `PublicLayout` có sẵn câu nói vì sao.
            document.querySelector('[data-social-failed]')?.removeAttribute('hidden');
        });
// Thẻ "Biểu đồ" mở lại mã xem gần nhất; khoá thiếu hay hỏng thì giữ VNINDEX của máy chủ.
const chartNav = document.querySelector<HTMLAnchorElement>('a[data-nav="chart"]');
try {
    const last = localStorage.getItem(LAST_SYMBOL_KEY);
    if (chartNav && last && SYMBOL_PATTERN.test(last))
        chartNav.href = localePath(t.locale, '/chart/' + last);
} catch {
    /* Kho bị chặn: giữ liên kết mặc định. */
}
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
// Dưới 1180 px các thẻ là một hàng cuộn ngang: đưa thẻ đang mở vào giữa.
const tabs = document.querySelector<HTMLElement>('.tabs-top');
const current = tabs?.querySelector<HTMLElement>('[aria-current="page"]');
if (tabs && current)
    tabs.scrollLeft +=
        current.getBoundingClientRect().left -
        tabs.getBoundingClientRect().left -
        (tabs.clientWidth - current.offsetWidth) / 2;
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
// Trang xác minh và đặt lại mật khẩu: form đã giữ token trong trường ẩn, nên bỏ nó khỏi thanh địa
// chỉ và lịch sử. Nằm ở đây vì một script riêng nhỏ sẽ bị Astro nhúng nội tuyến, CSP chặn.
if (location.search.includes('token=') && document.querySelector('input[name="token"]'))
    history.replaceState(history.state, '', location.pathname);
