/**
 * Gắn terminal vào một phần tử bất kỳ: trang mã, và trang lọc mã đặt nó cạnh danh sách kết quả.
 * Trang chứa phải nạp `terminal/styles/index.css`, `core/styles/terminal.css` và cho phần tử một chiều cao.
 */
import { createSignal } from 'solid-js';
import { createComponent, render } from 'solid-js/web';
import { waitForAccount } from '../account/boot';
import { loadShare } from './components/pageLinks';
import { Terminal, type TerminalProps } from './components/Terminal';
import { loadTerminalCatalog } from './i18n';
import type { WantedIndicator } from './indicators/instance';

export interface TerminalHandle {
    /** Đổi mã của ô đang chọn; `onSymbol` cũng được gọi. */
    setSymbol(symbol: string): void;
    /** Thay các chỉ báo hiện tạm. */
    setIndicators(wanted: readonly WantedIndicator[]): void;
    dispose(): void;
}

export function mountTerminal(el: HTMLElement, options: TerminalProps): TerminalHandle {
    // Trước mọi lần chờ hay đọc kho: đồng bộ phải biết trang này còn đợi dữ liệu.
    const account = waitForAccount(800);
    // Bấm lại mã đã đưa vào, sau khi người dùng tự đổi mã trên biểu đồ, vẫn phải đưa biểu đồ về mã ấy.
    const [symbol, setSymbol] = createSignal(options.symbol, { equals: false });
    const [indicators, setIndicators] = createSignal(options.transientIndicators);
    // Catalog không tải được thì vẫn gắn terminal, chữ hiện bằng tiếng Việt.
    const catalog = loadTerminalCatalog(options.locale).catch((error: unknown) =>
        console.error(error),
    );
    // Có trước lần vẽ đầu: người mở liên kết không thấy biểu đồ cũ của mình thoáng qua.
    const share = location.hash.startsWith('#view=') && loadShare();
    let dead = false;
    let dispose = () => {};
    void Promise.all([catalog, account, share]).then(() => {
        if (dead) return;
        dispose = render(
            () =>
                createComponent(Terminal, {
                    ...options,
                    get symbol() {
                        return symbol();
                    },
                    get transientIndicators() {
                        return indicators();
                    },
                }),
            el,
        );
    });
    return {
        setSymbol,
        setIndicators,
        dispose: () => {
            dead = true;
            dispose();
        },
    };
}
