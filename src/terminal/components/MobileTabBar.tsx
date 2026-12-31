/**
 * Thanh thẻ của điện thoại. Dựa trên broker_intelligence `components/MobileTabBar.tsx` (`750b1eb`);
 * đã sửa: viết lại bằng Solid; "Theo dõi / Biểu đồ / Chỉ báo / Thêm" (§7.2).
 *
 * Dọc thì nằm ở mép dưới; nằm ngang thì thành cột icon ở mép phải (`phone.css`), vì lúc đó chiều
 * cao mới là thứ biểu đồ thiếu. Mỗi nút luôn giữ `aria-label` vì nằm ngang chỉ còn icon.
 */
import { For, type JSX } from 'solid-js';
import type { TerminalKey, TerminalT } from '../i18n';
import { Icon, type IconName } from './icons';

export const PHONE_TABS = ['watchlist', 'chart', 'indicators', 'more'] as const;
export type PhoneTab = (typeof PHONE_TABS)[number];

const TABS: Record<PhoneTab, { icon: IconName; label: TerminalKey }> = {
    watchlist: { icon: 'list', label: 'phone.tab.watchlist' },
    chart: { icon: 'candlestick', label: 'phone.tab.chart' },
    indicators: { icon: 'fx', label: 'phone.tab.indicators' },
    more: { icon: 'more', label: 'phone.tab.more' },
};

export function MobileTabBar(props: {
    /** `null`: đang mở một trang của mã, chọn ở hàng thẻ của trang. */
    active: PhoneTab | null;
    /** Trang mã đã có thẻ "Biểu đồ" ở hàng trên: ở đây bỏ thẻ đó. */
    pageTabs?: boolean;
    onTab(tab: PhoneTab): void;
    t: TerminalT;
}): JSX.Element {
    return (
        <nav class="mobile-tab-bar" aria-label={props.t('phone.tabs')}>
            <For each={PHONE_TABS.filter((tab) => !(props.pageTabs && tab === 'chart'))}>
                {(tab) => (
                    <button
                        type="button"
                        class="mobile-tab"
                        classList={{ active: tab === props.active }}
                        data-tab={tab}
                        // Một trang chứ không phải nút bật tắt.
                        aria-current={tab === props.active ? 'page' : undefined}
                        aria-label={props.t(TABS[tab].label)}
                        title={props.t(TABS[tab].label)}
                        onClick={() => props.onTab(tab)}
                    >
                        <Icon name={TABS[tab].icon} size={20} />
                        <span class="mobile-tab-label">{props.t(TABS[tab].label)}</span>
                    </button>
                )}
            </For>
        </nav>
    );
}
