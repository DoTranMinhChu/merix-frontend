/**
 * Điểm vào của terminal trên `/chart/[symbol]`, nạp bằng `<script src>` của trang chứ không bằng
 * island `client:only`: island chèn script nội tuyến mà CSP `script-src 'self'` chặn.
 */
import { createComponent, render } from 'solid-js/web';
import { DEFAULT_LOCALE, isLocale } from '@core/i18n';
import { Terminal } from './components/Terminal';
import { loadTerminalCatalog } from './i18n';
import { DEFAULT_SYMBOL } from './workspace/storage';

const el = document.getElementById('terminal-root');
if (el) {
    const lang = el.dataset.locale;
    const locale = isLocale(lang) ? lang : DEFAULT_LOCALE;
    const symbol = el.dataset.symbol ?? DEFAULT_SYMBOL;
    // Catalog không tải được thì vẫn gắn terminal, chữ hiện bằng tiếng Việt.
    void loadTerminalCatalog(locale)
        .catch((error: unknown) => console.error(error))
        .then(() => render(() => createComponent(Terminal, { symbol, locale }), el));
}
