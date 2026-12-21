/**
 * Thanh công cụ biểu đồ của trang mã (`CandleChart.astro`): nhóm nút một lựa chọn (khung, kiểu,
 * mốc), menu chỉ báo nhanh, và trạng thái bận khi tải toàn bộ lịch sử.
 */
import type { AssetChartState } from '../../terminal/assetChart';
import type { QuickId } from '../../terminal/indicators/quick';

/** Gắn sự kiện cho thanh công cụ trong `root`; trả hàm gỡ mọi sự kiện đã gắn. */
export function wireChartToolbar(
    root: HTMLElement,
    chart: { setState(s: Partial<AssetChartState>): Promise<void> },
    state: AssetChartState,
): () => void {
    const wiring = new AbortController();
    const on = { signal: wiring.signal };

    // Nhóm nút một lựa chọn: bấm hay mũi tên trái/phải (vòng quanh) như nút chọn sàn.
    for (const group of root.querySelectorAll<HTMLElement>('[data-chart]')) {
        const key = group.dataset.chart as 'timeframe' | 'seriesType' | 'range';
        const buttons = [...group.querySelectorAll<HTMLButtonElement>('button')];
        const select = (button: HTMLButtonElement) => {
            for (const b of buttons) b.setAttribute('aria-pressed', String(b === button));
            const done = chart.setState({ [key]: button.dataset.value });
            // Tải toàn bộ lịch sử có thể lâu: khoá nhóm mốc cho tới khi xong để không chồng lệnh.
            if (key !== 'range' || button.dataset.value !== 'ALL') return;
            group.setAttribute('aria-busy', 'true');
            for (const b of buttons) b.disabled = true;
            void done.finally(() => {
                group.removeAttribute('aria-busy');
                for (const b of buttons) b.disabled = false;
            });
        };
        buttons.forEach((button, i) => {
            button.setAttribute('aria-pressed', String(button.dataset.value === state[key]));
            button.addEventListener('click', () => select(button), on);
            button.addEventListener(
                'keydown',
                (event) => {
                    const step =
                        event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
                    if (!step) return;
                    event.preventDefault();
                    const next = buttons[(i + step + buttons.length) % buttons.length]!;
                    next.focus();
                    select(next);
                },
                on,
            );
        });
    }

    const boxes = [...root.querySelectorAll<HTMLInputElement>('input[data-quick]')];
    for (const box of boxes) {
        box.checked = state.quick.includes(box.dataset.quick as QuickId);
        box.addEventListener(
            'change',
            () =>
                void chart.setState({
                    quick: boxes.filter((b) => b.checked).map((b) => b.dataset.quick as QuickId),
                }),
            on,
        );
    }

    // Menu chỉ báo là `<details>`: trình duyệt không tự đóng nó bằng Esc hay khi bấm ra ngoài.
    for (const menu of root.querySelectorAll<HTMLDetailsElement>('details.ctb-menu')) {
        menu.addEventListener(
            'keydown',
            (event) => {
                if (event.key !== 'Escape' || !menu.open) return;
                event.preventDefault();
                event.stopPropagation();
                menu.open = false;
                menu.querySelector('summary')?.focus();
            },
            on,
        );
        document.addEventListener(
            'pointerdown',
            (event) => {
                if (menu.open && !menu.contains(event.target as Node)) menu.open = false;
            },
            on,
        );
    }

    return () => wiring.abort();
}
