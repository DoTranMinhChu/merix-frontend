/**
 * Gốc của terminal `/chart/[symbol]`: đọc không gian làm việc đã lưu, đưa mã trên URL vào ô đang
 * chọn, rồi dựng lưới ô và thanh bên phải. Kho trình duyệt hỏng hay bị chặn thì chạy trong bộ nhớ.
 *
 * Điện thoại: thanh trên rút gọn, một engine (ô đang chọn), thanh thẻ "Theo dõi / Biểu đồ / Thêm".
 * Trang "Theo dõi" chính là thanh bên ở dạng ngăn kéo, phủ toàn màn hình (`phone.css`): thẻ đang
 * mở suy ra từ trạng thái thanh bên và ngăn "Thêm", không lưu riêng.
 */
import { createSignal, For, onCleanup, Show, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import { fetchAdjustments } from '../data/merixBars';
import { createDrawingDocs } from '../drawings/docs';
import { terminalT } from '../i18n';
import { createNotices } from '../state/notices';
import { createQuoteStore } from '../state/watchlists';
import { createWorkspaceStore } from '../state/workspace';
import { currentLayoutMode, watchLayoutMode } from '../workspace/layout-mode';
import { ChartLink } from '../workspace/link';
import { LAST_SYMBOL_KEY, openSymbol, readWorkspace, WORKSPACE_KEY } from '../workspace/storage';
import { browserStorage } from '../workspace/watchlists';
import { ChartGrid } from './ChartGrid';
import { MobileTabBar, type PhoneTab } from './MobileTabBar';
import { MoreDrawer } from './MoreDrawer';
import { Sidebar } from './Sidebar';
import { SymbolInfo } from './SymbolInfo';
import { FullscreenButton, LayoutMenu, SeriesTypeMenu, TopBar, UiScaleMenu } from './TopBar';

export function Terminal(props: { symbol: string; locale: Locale }): JSX.Element {
    let storage = browserStorage();
    let raw: string | null = null;
    try {
        raw = storage?.getItem(WORKSPACE_KEY) ?? null;
    } catch {
        storage = null;
    }
    // `openSymbol` thử mẫu mã trên chuỗi thô: phải viết hoa trước.
    const symbol = props.symbol.trim().toUpperCase();
    const { ws, actions } = createWorkspaceStore({
        initial: openSymbol(readWorkspace(raw), symbol),
        storage,
        locale: props.locale,
    });
    try {
        // Mở thẳng một URL cũng là "mã mở gần nhất" cho mục "Biểu đồ" trên thanh điều hướng.
        storage?.setItem(LAST_SYMBOL_KEY, ws.slots[ws.activeSlot]!.symbol);
    } catch {
        /* Không lưu được thì liên kết về mặc định. */
    }
    const link = new ChartLink();
    const notices = createNotices();
    // Một bộ tài liệu hình vẽ cho cả trang: mọi ô cùng mã dùng chung một tài liệu.
    const docs = createDrawingDocs({ storage, fetchAdjustments, notify: notices.push });
    onCleanup(() => docs.dispose());
    const [mode, setMode] = createSignal(currentLayoutMode());
    // --- Điện thoại: thẻ đang mở, ngăn "Thêm" và giá cho phần chi tiết mã trong ngăn.
    const [more, setMore] = createSignal(false);
    onCleanup(
        watchLayoutMode((next) => {
            setMode(next);
            // Rời bố cục điện thoại thì ngăn "Thêm" đóng theo, không tự mở lại khi quay về.
            if (next !== 'phone') setMore(false);
        }),
    );
    const tt = terminalT(props.locale);
    const active = () => ws.slots[ws.activeSlot]!.symbol;

    const tab = (): PhoneTab => (more() ? 'more' : ws.sidebar.collapsed ? 'chart' : 'watchlist');
    const onTab = (next: PhoneTab) => {
        setMore(next === 'more');
        // Như ngăn kéo máy tính bảng: mở đóng trang "Theo dõi" không được lưu.
        actions.setSidebar(
            next === 'watchlist' ? { page: 'watchlist', collapsed: false } : { collapsed: true },
            false,
        );
    };
    const quotes = createQuoteStore();
    quotes.watch(() => [active()], more);

    // Thanh trên cần chính phần tử `.terminal` (toàn màn hình): dựng nó sau khi phần tử có.
    const [root, setRoot] = createSignal<HTMLElement>();

    return (
        <div
            ref={setRoot}
            class="terminal"
            data-layout={mode()}
            style={{ '--ui-scale': String(ws.uiScale) }}
        >
            <Show when={root()}>
                {(el) => (
                    <TopBar
                        ws={ws}
                        actions={actions}
                        locale={props.locale}
                        root={el()}
                        phone={mode() === 'phone'}
                    />
                )}
            </Show>
            <div class="terminal-body">
                <ChartGrid
                    ws={ws}
                    actions={actions}
                    link={link}
                    mode={mode}
                    locale={props.locale}
                    docs={docs}
                />
                <Sidebar
                    ws={ws}
                    actions={actions}
                    locale={props.locale}
                    mode={mode}
                    storage={storage}
                />
            </div>
            <Show when={mode() === 'phone'}>
                <MoreDrawer
                    open={more()}
                    t={tt}
                    onClose={() => {
                        setMore(false);
                        root()
                            ?.querySelector<HTMLElement>('.mobile-tab-bar [data-tab="more"]')
                            ?.focus();
                    }}
                >
                    <SymbolInfo
                        symbol={active()}
                        quote={quotes.quote(active())}
                        locale={props.locale}
                    />
                    <SeriesTypeMenu ws={ws} actions={actions} locale={props.locale} labelled />
                    <LayoutMenu ws={ws} actions={actions} locale={props.locale} labelled />
                    <UiScaleMenu ws={ws} actions={actions} locale={props.locale} labelled />
                    <FullscreenButton root={root()!} locale={props.locale} labelled />
                </MoreDrawer>
                <MobileTabBar active={tab()} onTab={onTab} t={tt} />
            </Show>
            {/* Vùng đọc to luôn có mặt, như của danh mục: câu báo gắn cùng lúc với vùng thì trình đọc
                màn hình có thể bỏ qua. */}
            <div class="terminal-notices" role="status" aria-atomic="false">
                <For each={notices.list()}>{(n) => <p>{tt(n.key, n.params)}</p>}</For>
            </div>
        </div>
    );
}
