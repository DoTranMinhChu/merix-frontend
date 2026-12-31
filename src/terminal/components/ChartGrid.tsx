/**
 * Lưới biểu đồ: 1, 2, 3, 4, 6 hay 8 ô. Đổi bố cục gắn và gỡ ô nhưng không viết lại ô nào, nên về lại
 * bố cục lớn thì mọi ô còn nguyên mã, khung, chỉ báo.
 */
import { createMemo, For, type JSX } from 'solid-js';
import { SLOTS_PER_LAYOUT, visibleSlots } from '../workspace/storage';
import { ChartCell, type ChartPage } from './ChartCell';

export function ChartGrid(props: { page: ChartPage }): JSX.Element {
    const { page } = props;
    const { ws } = page;
    const shown = createMemo(() => visibleSlots(ws, page.mode()));
    // Một ô (bố cục đơn, hay điện thoại vốn chỉ gắn một ô) thì không có gì để phóng to.
    const zoom = (index: number) =>
        page.mode() === 'phone' || SLOTS_PER_LAYOUT[ws.layout] === 1
            ? undefined
            : ws.maximizedSlot === index
              ? 'restore'
              : 'maximize';
    return (
        <div class={`chart-grid layout-${shown().length > 1 ? ws.layout : 'single'}`}>
            {/* Khoá theo chỉ số ô, không theo mã: đổi mã cập nhật ô tại chỗ, không dựng lại engine. */}
            <For each={shown()}>
                {(index) => (
                    <ChartCell
                        index={index}
                        slot={ws.slots[index]!}
                        active={ws.activeSlot === index}
                        zoom={zoom(index)}
                        page={page}
                    />
                )}
            </For>
        </div>
    );
}
