/**
 * Lưới biểu đồ: 1, 2, 3, 4, 6 hay 8 ô. Dựa trên broker_intelligence `components/ChartGrid.tsx`
 * (`750b1eb`), chỉ phần 1b. Đổi bố cục gắn và gỡ ô nhưng không viết lại ô nào, nên về lại bố cục
 * lớn thì mọi ô còn nguyên mã, khung, chỉ báo.
 */
import { createMemo, For, type Accessor, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import type { ChartCell as Cell } from '../chartCell';
import type { DrawingDocs } from '../drawings/docs';
import type { DrawingStore } from '../state/drawing';
import type { SettingsChannel } from '../state/indicators';
import type { NoticeStore } from '../state/notices';
import type { WorkspaceActions } from '../state/workspace';
import type { LayoutMode } from '../workspace/layout-mode';
import type { ChartLink } from '../workspace/link';
import { SLOTS_PER_LAYOUT, visibleSlots, type TerminalWorkspace } from '../workspace/storage';
import { ChartCell, type ActiveReading, type CellViews, type PhoneDrawing } from './ChartCell';
import type { EditorTarget } from './editor/EditorPanel';
import type { OpenTool } from './tools/types';

export interface ChartGridProps {
    views?: CellViews;
    ws: TerminalWorkspace;
    actions: WorkspaceActions;
    link: ChartLink;
    mode: Accessor<LayoutMode>;
    locale: Locale;
    docs?: DrawingDocs;
    drawing?: DrawingStore;
    /** Thông báo của trang (nút hoàn tác khi xoá mẫu kiểu trong bảng thuộc tính). */
    notices?: Pick<NoticeStore, 'push'>;
    /** Bố cục điện thoại: nút bút và bảng thuộc tính dạng tấm trên ô đang chọn. */
    phone?: PhoneDrawing;
    /** Hộp cài đặt chỉ báo đang mở của trang (PF6). */
    settings?: SettingsChannel;
    /** Ô đã gắn engine theo chỉ số, cho phím tắt và tự làm mới của trang. */
    cells?: Map<number, Cell>;
    /** Số đọc của ô đang chọn (cửa sổ dữ liệu). */
    onReadout?(reading: ActiveReading): void;
    /** Số lần trang xin mở "Tới ngày" cho ô đang chọn (Alt+G). */
    goToDateAsks?: Accessor<number>;
    /** Hộp "Tới ngày" của một ô mở (`true`) hay đóng: phím tắt của trang nhường hộp. */
    onGoingTo?(open: boolean): void;
    /** Số lần trang xin phát lại cho ô đang chọn (thanh trên, Alt+Shift+R). */
    replayAsks?: Accessor<number>;
    /** Menu chuột phải: so sánh ở ô đang chọn, và hộp cài đặt biểu đồ. */
    onCompare?(from: HTMLElement): void;
    onChartSettings?(): void;
    /** Mở trình soạn công thức (mục "Sửa công thức" của chú giải). */
    onEdit?(target: EditorTarget): void;
    /** Mở bảng kiểm thử hay cảnh báo (chú giải, menu chuột phải). */
    onTool?: OpenTool;
}

export function ChartGrid(props: ChartGridProps): JSX.Element {
    const shown = createMemo(() => visibleSlots(props.ws, props.mode()));
    // Một ô (bố cục đơn, hay điện thoại vốn chỉ gắn một ô) thì không có gì để phóng to.
    const zoom = (index: number) =>
        props.mode() === 'phone' || SLOTS_PER_LAYOUT[props.ws.layout] === 1
            ? undefined
            : props.ws.maximizedSlot === index
              ? 'restore'
              : 'maximize';
    return (
        <div class={`chart-grid layout-${shown().length > 1 ? props.ws.layout : 'single'}`}>
            {/* Khoá theo chỉ số ô, không theo mã: đổi mã cập nhật ô tại chỗ, không dựng lại engine. */}
            <For each={shown()}>
                {(index) => (
                    <ChartCell
                        index={index}
                        slot={props.ws.slots[index]!}
                        active={props.ws.activeSlot === index}
                        zoom={zoom(index)}
                        link={props.link}
                        sync={props.ws.sync}
                        locale={props.locale}
                        actions={props.actions}
                        docs={props.docs}
                        drawing={props.drawing}
                        notices={props.notices}
                        phone={props.phone}
                        settings={props.settings}
                        views={props.views}
                        chartSettings={props.ws.chartSettings}
                        cells={props.cells}
                        onReadout={props.onReadout}
                        goToDateAsks={props.goToDateAsks}
                        onGoingTo={props.onGoingTo}
                        replayAsks={props.replayAsks}
                        onCompare={props.onCompare}
                        onChartSettings={props.onChartSettings}
                        onEdit={props.onEdit}
                        onTool={props.onTool}
                    />
                )}
            </For>
        </div>
    );
}
