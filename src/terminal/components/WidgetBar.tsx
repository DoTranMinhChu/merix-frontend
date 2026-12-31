import { For, Show, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import { terminalT, type TerminalKey } from '../i18n';
import { SIDEBAR_PAGES, SYMBOL_PAGES, type SidebarPage } from '../workspace/storage';
import { Icon, type IconName } from './icons';

const PAGES: Record<(typeof SIDEBAR_PAGES)[number], { icon: IconName; label: TerminalKey }> = {
    watchlist: { icon: 'list', label: 'widget.watchlist' },
    objects: { icon: 'layers', label: 'widget.objects' },
    alerts: { icon: 'alarm', label: 'widget.alerts' },
    forecast: { icon: 'trend', label: 'widget.forecast' },
    news: { icon: 'news', label: 'widget.news' },
    peers: { icon: 'tiles', label: 'widget.peers' },
};

export interface WidgetBarProps {
    page: SidebarPage;
    collapsed: boolean;
    locale: Locale;
    lacks(page: SidebarPage): boolean;
    /**
     * Hỏi lại đúng trang đang mở thì thu gọn thanh bên. `button` là nút được bấm: chạm trên iPad
     * không đặt tiêu điểm lên nút, nên người gọi giữ nó để trả tiêu điểm về.
     */
    onPage(page: SidebarPage, button: HTMLButtonElement): void;
}

export function WidgetBar(props: WidgetBarProps): JSX.Element {
    const tt = terminalT(props.locale);
    return (
        <nav class="widget-bar" aria-label={tt('sidebar.title')}>
            <For each={SIDEBAR_PAGES.filter((p) => !props.lacks(p))}>
                {(page) => {
                    const on = () => !props.collapsed && props.page === page;
                    return (
                        <>
                            <Show when={page === SYMBOL_PAGES[0]}>
                                <hr />
                            </Show>
                            <button
                                type="button"
                                class="widget-button"
                                classList={{ active: on() }}
                                aria-pressed={on()}
                                title={tt(on() ? 'sidebar.collapse' : PAGES[page].label)}
                                aria-label={tt(PAGES[page].label)}
                                onClick={(event) => props.onPage(page, event.currentTarget)}
                            >
                                <Icon name={PAGES[page].icon} size={20} />
                            </button>
                        </>
                    );
                }}
            </For>
        </nav>
    );
}
