/**
 * Cột icon ở mép phải. Dựa trên broker_intelligence `components/WidgetBar.tsx` (`750b1eb`); đã
 * sửa: viết lại bằng Solid, năm trang: danh mục theo dõi, chi tiết mã (1b), cây đối tượng (1c), chỉ
 * báo (1d) và cảnh báo (6a).
 *
 * TradingView gives the whole height to whichever panel the reader picked, and
 * clicking the open one again folds the panel away so the chart gets the width back.
 */
import { For, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import { terminalT, type TerminalKey } from '../i18n';
import { SIDEBAR_PAGES, type SidebarPage } from '../workspace/storage';
import { Icon, type IconName } from './icons';

const PAGES: Record<SidebarPage, { icon: IconName; label: TerminalKey }> = {
    watchlist: { icon: 'list', label: 'widget.watchlist' },
    details: { icon: 'info', label: 'widget.details' },
    objects: { icon: 'layers', label: 'widget.objects' },
    indicators: { icon: 'fx', label: 'widget.indicators' },
    alerts: { icon: 'bell', label: 'widget.alerts' },
};

export interface WidgetBarProps {
    page: SidebarPage;
    collapsed: boolean;
    locale: Locale;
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
            <For each={SIDEBAR_PAGES}>
                {(page) => {
                    const on = () => !props.collapsed && props.page === page;
                    return (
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
