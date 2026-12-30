/**
 * Điểm vào của trang mã `/asset/[symbol]`, nạp bằng `<script src>` của trang chứ không bằng island
 * `client:only`: island chèn script nội tuyến mà CSP `script-src 'self'` chặn.
 */
import { DEFAULT_LOCALE, isLocale } from '@core/i18n';
import type { SymbolSeed } from './components/symbol/overview';
import { bindSymbolPage } from './components/symbol/page';
import { mountTerminal } from './mount';
import { DEFAULT_SYMBOL } from './workspace/storage';

const el = document.getElementById('terminal-root');
if (el) {
    const lang = el.dataset.locale;
    mountTerminal(el, {
        symbol: el.dataset.symbol ?? DEFAULT_SYMBOL,
        locale: isLocale(lang) ? lang : DEFAULT_LOCALE,
        page: bindSymbolPage,
        ...(el.dataset.seed && { seed: JSON.parse(el.dataset.seed) as SymbolSeed }),
    });
}
