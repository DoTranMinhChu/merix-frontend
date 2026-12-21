/**
 * Gốc của terminal `/chart/[symbol]`: đọc không gian làm việc đã lưu, đưa mã trên URL vào ô đang
 * chọn, rồi dựng lưới ô và thanh bên phải. Kho trình duyệt hỏng hay bị chặn thì chạy trong bộ nhớ.
 */
import { createSignal, onCleanup, Show, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import { createWorkspaceStore } from '../state/workspace';
import { currentLayoutMode, watchLayoutMode } from '../workspace/layout-mode';
import { ChartLink } from '../workspace/link';
import { LAST_SYMBOL_KEY, openSymbol, readWorkspace, WORKSPACE_KEY } from '../workspace/storage';
import { browserStorage } from '../workspace/watchlists';
import { ChartGrid } from './ChartGrid';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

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
    const [mode, setMode] = createSignal(currentLayoutMode());
    onCleanup(watchLayoutMode(setMode));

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
                {(el) => <TopBar ws={ws} actions={actions} locale={props.locale} root={el()} />}
            </Show>
            <div class="terminal-body">
                <ChartGrid
                    ws={ws}
                    actions={actions}
                    link={link}
                    mode={mode}
                    locale={props.locale}
                />
                <Sidebar
                    ws={ws}
                    actions={actions}
                    locale={props.locale}
                    mode={mode}
                    storage={storage}
                />
            </div>
        </div>
    );
}
