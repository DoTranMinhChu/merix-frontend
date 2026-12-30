/** Script của mọi trang: đổi nền, ô tìm mã, nút quay lại, chỗ cuộn, và nạp phần tài khoản. */
import { accountReady } from '../../account/boot';
import { bindSearch } from './searchBox';
import { startTheme } from './themeToggle';

startTheme();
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
const search = document.querySelector<HTMLFormElement>('form.search');
if (search) bindSearch(search);
document.querySelector('[data-back]')?.addEventListener('click', (event) => {
    // Vào thẳng từ nơi khác (thư, máy tìm kiếm) hay mở trong thẻ mới thì không có trang trước:
    // theo liên kết về trang Thị trường.
    if (history.length < 2 || !document.referrer.startsWith(location.origin + '/')) return;
    event.preventDefault();
    history.back();
});
// Trang xác minh và đặt lại mật khẩu: form đã giữ token trong trường ẩn, nên bỏ nó khỏi thanh địa
// chỉ và lịch sử. Nằm ở đây vì một script riêng nhỏ sẽ bị Astro nhúng nội tuyến, CSP chặn.
if (location.search.includes('token=') && document.querySelector('input[name="token"]'))
    history.replaceState(history.state, '', location.pathname);
// Trang không cuộn nữa nên phím cuộn bấm lúc chưa focus vào đâu sẽ rơi mất: đưa focus vào khung
// cuộn chính, trình duyệt cuộn tiếp ngay trong cú bấm đó. Trang `fixed` đánh dấu khung chính của
// nó bằng `data-main-pane` (và `tabindex`); không đánh dấu thì phím giữ nguyên nghĩa cũ.
const SCROLL_KEYS = ['PageDown', 'PageUp', ' ', 'Home', 'End', 'ArrowDown', 'ArrowUp'];
document.addEventListener('keydown', (event) => {
    if (
        event.target !== document.body ||
        !SCROLL_KEYS.includes(event.key) ||
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey
    )
        return;
    const pane = document.querySelector<HTMLElement>(
        '[data-main-pane], body[data-frame="page"] > main',
    );
    if (!pane) return;
    // Người xem không hề chọn khung này, nên không vẽ vành quanh cả trang.
    pane.style.outlineStyle = 'none';
    pane.addEventListener('blur', () => (pane.style.outlineStyle = ''), { once: true });
    pane.focus({ preventScroll: true });
});
// Trình duyệt chỉ nhớ chỗ cuộn của cả trang, mà ở đây `main` mới cuộn: tự nhớ trong mục lịch sử.
const main = document.querySelector<HTMLElement>('body[data-frame="page"] > main');
if (main) {
    const top: unknown = history.state?.mainTop;
    if (typeof top === 'number') main.scrollTop = top;
    window.addEventListener('pagehide', () =>
        history.replaceState({ ...history.state, mainTop: main.scrollTop }, ''),
    );
}
