/**
 * Lưới biểu đồ: 1, 2, 3, 4, 6 hay 8 ô. Dựa trên broker_intelligence `components/ChartGrid.tsx`
 * (`750b1eb`), chỉ phần 1b. Đổi bố cục gắn và gỡ ô nhưng không viết lại ô nào, nên về lại bố cục
 * lớn thì mọi ô còn nguyên mã, khung, chỉ báo.
 */
import { createMemo, For, type Accessor, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import type { WorkspaceActions } from '../state/workspace';
import type { LayoutMode } from '../workspace/layout-mode';
import type { ChartLink } from '../workspace/link';
import { visibleSlots, type TerminalWorkspace } from '../workspace/storage';
import { ChartCell } from './ChartCell';

export interface ChartGridProps {
    ws: TerminalWorkspace;
    actions: WorkspaceActions;
    link: ChartLink;
    mode: Accessor<LayoutMode>;
    locale: Locale;
}

export function ChartGrid(props: ChartGridProps): JSX.Element {
    const shown = createMemo(() => visibleSlots(props.ws, props.mode()));
    return (
        <div class={`chart-grid layout-${shown().length > 1 ? props.ws.layout : 'single'}`}>
            {/* Khoá theo chỉ số ô, không theo mã: đổi mã cập nhật ô tại chỗ, không dựng lại engine. */}
            <For each={shown()}>
                {(index) => (
                    <ChartCell
                        index={index}
                        slot={props.ws.slots[index]!}
                        active={props.ws.activeSlot === index}
                        link={props.link}
                        sync={props.ws.sync}
                        locale={props.locale}
                        onFocus={() => props.actions.focusSlot(index)}
                    />
                )}
            </For>
        </div>
    );
}
