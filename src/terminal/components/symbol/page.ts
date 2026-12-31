/**
 * Phần của trang mã nằm ngoài terminal, do máy chủ dựng: tiêu đề, dãy số, nút theo dõi và hàng thẻ của
 * điện thoại. Hàm này giữ chúng khớp với ô đang chọn, và gỡ ngăn dựng sẵn khi ngăn thật đã tới.
 */
import { createEffect, createSignal, onCleanup } from 'solid-js';
import { PUBLIC_APP_NAME } from 'astro:env/client';
import { useTranslations } from '@core/i18n';
import { rememberSymbol } from '@modules/workspace/searchBox';
import { terminalT } from '../../i18n';
import { noticeNewer } from '../../state/workspace';
import { isSymbolPage } from '../../workspace/storage';
import { MAX_LIST_SYMBOLS } from '../../workspace/watchlists';
import type { PageContext } from '../Terminal';
import { factsHtml, headingText, loadErrorHtml, pageTitle } from './facts';
import { replaceHtml } from './overview';

export function bindSymbolPage(ctx: PageContext): void {
    const page = document.querySelector<HTMLElement>('.symbol-page');
    if (!page) return;
    const { about } = ctx;
    const t = useTranslations(ctx.locale);
    const $ = <E extends HTMLElement>(selector: string) => page.querySelector<E>(selector)!;
    const listen = (el: HTMLElement, type: 'click' | 'keydown', run: (e: never) => void) => {
        el.addEventListener(type, run as EventListener);
        onCleanup(() => el.removeEventListener(type, run as EventListener));
    };

    const facts = $('.facts-row');
    const group = $('.facts');
    const title = $('h1');
    let shown = '';
    createEffect(() => {
        const o = about.overview.current();
        const error = about.overview.error();
        group.classList.toggle('busy', about.overview.loading());
        group.setAttribute('aria-label', t('symbol.facts', about.symbol()));
        const html =
            error !== undefined
                ? loadErrorHtml(t, error)
                : o &&
                  factsHtml(t, {
                      overview: o,
                      forecast: about.forecast.current(),
                      marketDate: about.marketDate(),
                      stopped: about.stoppedOn(),
                  });
        if (html && html !== shown) replaceHtml(facts, (shown = html), group);
        title.textContent = o ? headingText(o) : about.symbol();
        if (!o) return;
        document.title = `${pageTitle(o)} · ${PUBLIC_APP_NAME}`;
        rememberSymbol(o.symbol);
    });
    listen(facts, 'click', (event: MouseEvent) => {
        if ((event.target as HTMLElement).closest('[data-retry]')) about.reload();
    });

    // Nút theo dõi: danh mục đang mở, cũng là danh mục thẻ "Đang theo dõi" của trang chủ hiện.
    const star = $<HTMLButtonElement>('.watch');
    const { state: lists, actions } = ctx.lists;
    const open = () => lists.lists[lists.active]!;
    const watched = (symbol: string) => open().symbols.includes(symbol);
    createEffect(() => {
        const symbol = about.symbol();
        const on = watched(symbol);
        const o = about.overview.current();
        star.hidden = !on && (o?.level !== 'STOCK' || o.quote === null || !!about.stoppedOn());
        star.setAttribute('aria-pressed', String(on));
        star.title =
            lists.lists.length > 1
                ? t(
                      'symbol.watchIn',
                      symbol,
                      open().name || terminalT(ctx.locale)('watchlist.defaultName'),
                  )
                : t('table.watchAsset', symbol);
    });
    listen(star, 'click', () => {
        const symbol = about.symbol();
        if (watched(symbol)) actions.remove(symbol);
        else if (actions.add(symbol) === 'full')
            ctx.notices.push('watchlist.full', { count: MAX_LIST_SYMBOLS });
        const refused = ctx.lists.notSaved();
        if (refused === 'newer') noticeNewer(ctx.notices);
        else if (refused) ctx.notices.push('watchlist.notSaved');
    });

    // Hàng thẻ của điện thoại.
    const tabs = [...page.querySelectorAll<HTMLButtonElement>('.symbol-tabs [data-view]')];
    const bar = $('.symbol-tabs');
    const usable = () => tabs.filter((tab) => !tab.hidden);
    const viewOf = (tab: HTMLElement) => {
        const view = tab.dataset.view;
        return isSymbolPage(view) ? view : 'chart';
    };
    createEffect(() => {
        const view = about.lacks(ctx.view()) ? 'forecast' : ctx.view();
        page.dataset.tab = view ?? '';
        for (const tab of tabs) {
            tab.hidden = about.lacks(viewOf(tab));
            const on = viewOf(tab) === view;
            tab.setAttribute('aria-selected', String(on));
            // Trang khác đang mở (danh mục theo dõi): thẻ đầu vẫn vào được bằng bàn phím.
            tab.tabIndex = on || (view === null && tab === tabs[0]) ? 0 : -1;
        }
    });
    listen(bar, 'click', (event: MouseEvent) => {
        const tab = (event.target as HTMLElement).closest<HTMLElement>('[data-view]');
        if (tab) ctx.open(viewOf(tab));
    });
    listen(bar, 'keydown', (event: KeyboardEvent) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const list = usable();
        const at = list.indexOf(document.activeElement as HTMLButtonElement);
        const next = list[(at + step + list.length) % list.length]!;
        next.focus();
        ctx.open(viewOf(next));
    });

    // Ngăn máy chủ dựng sẵn giữ chỗ tới khi ngăn thật có nội dung. `ready` đọc sau lượt dựng đầu.
    const [mounted, setMounted] = createSignal(false);
    queueMicrotask(() => setMounted(true));
    createEffect(() => {
        if (mounted() && ctx.panelReady()) page.querySelector('.symbol-aside')?.remove();
    });
}
