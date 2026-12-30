/**
 * Cột icon ở mép phải. Dựa trên broker_intelligence `components/WidgetBar.tsx` (`750b1eb`); đã
 * sửa: viết lại bằng Solid; bốn trang của biểu đồ (danh mục theo dõi, cây đối tượng, chỉ báo, cảnh
 * báo), một vạch, rồi các trang của mã đang xem (dự báo, tin mới, cùng ngành).
 *
 * TradingView gives the whole height to whichever panel the reader picked, and
 * clicking the open one again folds the panel away so the chart gets the width back.
 */
import { For, Show, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import { terminalT, type TerminalKey } from '../i18n';
import { SIDEBAR_PAGES, SYMBOL_PAGES, type SidebarPage } from '../workspace/storage';
import { Icon, type IconName } from './icons';

const PAGES: Record<(typeof SIDEBAR_PAGES)[number], { icon: IconName; label: TerminalKey }> = {
    watchlist: { icon: 'list', label: 'widget.watchlist' },
    objects: { icon: 'layers', label: 'widget.objects' },
    indicators: { icon: 'fx', label: 'widget.indicators' },
    alerts: { icon: 'bell', label: 'widget.alerts' },
    forecast: { icon: 'percent', label: 'widget.forecast' },
    news: { icon: 'news', label: 'widget.news' },
    peers: { icon: 'tiles', label: 'widget.peers' },
};

export interface WidgetBarProps {
    page: SidebarPage;
    collapsed: boolean;
    locale: Locale;
    /** Mã đang xem là chỉ số: không có trang "Cùng ngành". */
    noPeers: boolean;
    /**
     * Mở trang này; hỏi lại đúng trang đang mở thì thu gọn thanh bên. `button` là nút được bấm:
     * chạm trên iPad không đặt tiêu điểm lên nút, nên người gọi giữ nó để trả tiêu điểm về.
     */
    onPage(page: SidebarPage, button: HTMLButtonElement): void;
    onToggle(button: HTMLButtonElement): void;
}

export function WidgetBar(props: WidgetBarProps): JSX.Element {
    const tt = terminalT(props.locale);
    return (
        <nav class="widget-bar" aria-label={tt('sidebar.title')}>
            <For each={SIDEBAR_PAGES.filter((p) => p !== 'peers' || !props.noPeers)}>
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
                                title={tt(PAGES[page].label)}
                                aria-label={tt(PAGES[page].label)}
                                onClick={(event) => props.onPage(page, event.currentTarget)}
                            >
                                <Icon name={PAGES[page].icon} size={20} />
                            </button>
                        </>
                    );
                }}
            </For>
            <span class="widget-spacer" />
            <button
                type="button"
                class="widget-button"
                title={tt(props.collapsed ? 'sidebar.expand' : 'sidebar.collapse')}
                aria-label={tt(props.collapsed ? 'sidebar.expand' : 'sidebar.collapse')}
                aria-expanded={!props.collapsed}
                onClick={(event) => props.onToggle(event.currentTarget)}
            >
                <Icon name={props.collapsed ? 'chevronLeft' : 'chevronRight'} />
            </button>
        </nav>
    );
}
