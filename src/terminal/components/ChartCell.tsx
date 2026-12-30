/**
 * Một ô của lưới: khung có sẵn chiều cao để `mountChartCell` gắn engine, chú giải, thanh mốc thời
 * gian, nút phóng to, và dòng trạng thái khi ô đang tải, chưa có dữ liệu giá hay lỗi. Dựa trên
 * broker_intelligence `components/ChartPanel.tsx` (`750b1eb`), chỉ phần 1b; phần engine nằm trong
 * `chartCell.ts`. Con trỏ và khoảng thời gian liên kết đi qua `ChartLink`, theo thời gian nến.
 * Phần vẽ: ô đăng ký engine vào store vẽ, bấm lên ô khác thì công cụ sang ô đó trước engine, tẩy xoá
 * hình dưới chỗ bấm, kết quả đo và nút "Xong · Huỷ" của đường nhiều điểm hiện trên ô đang chọn. Ô
 * đang chọn còn có thanh chọn nhanh, ô sửa chữ tại chỗ và bảng thuộc tính (nạp chậm); mỗi ô có menu
 * chuột phải của mình. Hộp cài đặt chỉ báo (nạp chậm) mở trên ô theo tín hiệu cấp trang (PF6).
 * Thanh mốc có nút "Tới ngày" (hộp nạp chậm) và ba công tắc thang giá; nút nổi "Về nến mới nhất"
 * hiện khi khung rời nến mới nhất. Cài đặt biểu đồ của trang áp vào ô khi gắn và mỗi lần đổi.
 * Phát lại theo ô, không lưu: lớp chọn nến và thanh phát lại (nạp chậm) nằm dưới khung biểu đồ.
 *
 * Điện thoại (`phone`): ô đang chọn có nút bút mở bảng công cụ vẽ (ngăn kéo của `Terminal`), dải
 * "đang vẽ" khi cầm công cụ, và bảng thuộc tính là tấm ở đáy màn hình mà Back đóng được.
 */
import { baseTimeframe } from '@merix/market';
import {
    createComputed,
    createEffect,
    createSignal,
    lazy,
    type Accessor,
    on,
    onCleanup,
    onMount,
    Show,
    type JSX,
} from 'solid-js';
import {
    isStrokeKind,
    isVariableAnchorKind,
    type ContextMenuEvent,
    type CrosshairPosition,
    type Rect,
} from '@merix/chart';
import { useTranslations, type Locale } from '@core/i18n';
import { statusText } from '../assetChart';
import {
    mountChartCell,
    shapeKey,
    type CellReadout,
    type CellState,
    type CellStatus,
    type ChartCell as Cell,
} from '../chartCell';
import { bindCellDrawings } from '../drawings/bind';
import type { DrawingDocs } from '../drawings/docs';
import { drawingId, groupId } from '../drawings/ids';
import { terminalT } from '../i18n';
import { MAX_INDICATORS } from '../indicators/instance';
import { indicatorName, placementOf } from '../indicators/resolve';
import { isUserDefId, userHost, userInfo } from '../indicators/user';
import type { DrawingStore } from '../state/drawing';
import { removeWithUndo, type SettingsChannel } from '../state/indicators';
import type { NoticeStore } from '../state/notices';
import { removeComparisonWithUndo, type WorkspaceActions } from '../state/workspace';
import type { ChartLink } from '../workspace/link';
import {
    scaleLocked,
    toggleScaleMode,
    type ChartSettings,
    type ChartSlot,
    type RangeId,
    type SyncState,
} from '../workspace/storage';
import { browserStorage } from '../workspace/watchlists';
import type { ChartMenus } from './drawing/ContextMenu';
import { DonePill } from './drawing/DonePill';
import { DrawingChip } from './drawing/DrawingChip';
import { MeasureReadout } from './drawing/MeasureReadout';
import { onTheme } from '../theme';
import { watchTextEdits } from './drawing/textEdits';
import type { EditorTarget } from './editor/EditorPanel';
import { holdKeys } from './holdKeys';
import { Icon } from './icons';
import { formatTimeframe } from './IntervalEntry';
import { LazyPanel, OnArrive } from './LazyPanel';
import type { ReplayAsk } from './replay/ReplayController';
import { Legend } from './Legend';
import { closeOnBack } from './MoreDrawer';
import { RangeBar } from './RangeBar';
import { isDaily, toolTarget } from './tools/target';
import type { OpenTool } from './tools/types';

/** Bố cục điện thoại: bảng công cụ vẽ nằm ở `Terminal`, nút bút nằm trên ô. */
export interface PhoneDrawing {
    paletteOpen: Accessor<boolean>;
    openPalette(): void;
    /** Tẩy của điện thoại (bật ở bảng công cụ): chạm lên hình là xoá. */
    erasing: Accessor<boolean>;
    stopErasing(): void;
}

export interface CellView {
    read(): { from: number; to: number } | null;
    /** Đặt khoảng sau khi lượt nạp đang chạy của ô xong. */
    show(range: { from: number; to: number }): void;
}

export interface ActiveReading {
    readonly readout: CellReadout;
    /** Con trỏ (của ô này hay ô liên kết) đang ở một nến. */
    readonly hover: boolean;
    readonly unit: 'VND' | 'POINT' | null;
    /** Ô thôi tải: có nến, không có dữ liệu, hay lỗi. */
    readonly settled: boolean;
}

/** Khoảng thời gian của các ô, cho liên kết chia sẻ (đọc khi sao chép, đặt khi mở). */
export interface CellViews {
    /** Khoảng phải đặt cho ô này sau lượt nạp đầu; chỉ trả một lần. */
    take(index: number): { from: number; to: number } | undefined;
    /** Trả hàm gỡ đăng ký. */
    register(index: number, view: CellView): () => void;
}

export interface ChartCellProps {
    views?: CellViews;
    index: number;
    slot: ChartSlot;
    active: boolean;
    /** Nút phóng to hay thu về; không có khi lưới chỉ một ô. */
    zoom?: 'maximize' | 'restore';
    link: ChartLink;
    sync: SyncState;
    locale: Locale;
    actions: WorkspaceActions;
    /** Tài liệu hình vẽ của cả trang; không có thì ô không gắn hình vẽ. */
    docs?: DrawingDocs;
    /** Store vẽ của trang: ô đăng ký engine vào đó, nhận công cụ, tẩy, đo và nút xong. */
    drawing?: DrawingStore;
    /** Thông báo của trang: nút hoàn tác khi xoá mẫu kiểu, bảng thuộc tính không tải được. */
    notices?: Pick<NoticeStore, 'push'>;
    /** Chỉ có ở bố cục điện thoại: nút bút, dải "đang vẽ", bảng thuộc tính dạng tấm. */
    phone?: PhoneDrawing;
    /** Hộp cài đặt chỉ báo của trang; không có thì chú giải không có nút bánh răng. */
    settings?: SettingsChannel;
    /** Ô đã gắn engine theo chỉ số (`ChartGrid.cells`): phím tắt và tự làm mới của trang. */
    cells?: Map<number, Cell>;
    /** Số đọc của ô đang chọn, cho cửa sổ dữ liệu. */
    onReadout?(reading: ActiveReading): void;
    /** Cài đặt biểu đồ của trang (`ws.chartSettings`); thiếu là mặc định của ô. */
    chartSettings?: ChartSettings;
    /** Số lần trang xin mở "Tới ngày" (Alt+G); chỉ ô đang chọn mở hộp. */
    goToDateAsks?: Accessor<number>;
    /** Hộp "Tới ngày" của ô này mở (`true`, kể cả khi chunk còn tải) hay đóng. */
    onGoingTo?(open: boolean): void;
    /** Số lần trang xin phát lại (thanh trên, Alt+Shift+R); ô đang chọn mở lớp chọn nến. */
    replayAsks?: Accessor<number>;
    /** Mở ô tìm mã ở chế độ so sánh cho ô đang chọn (menu chuột phải); đóng thì về `from`. */
    onCompare?(from: HTMLElement): void;
    /** Mở hộp "Cài đặt biểu đồ" của trang. */
    onChartSettings?(): void;
    /** Mở trình soạn công thức; không có thì chú giải không có mục "Sửa công thức". */
    onEdit?(target: EditorTarget): void;
    /** Mở bảng kiểm thử hay cảnh báo; không có thì chú giải và menu chuột phải không có mục ấy. */
    onTool?: OpenTool;
    children?: JSX.Element;
}

// Bảng thuộc tính luôn nạp chậm: chunk riêng, tải lần đầu mở bảng (ngân sách tải của `/asset`).
const DrawingProperties = lazy(() =>
    import('./drawing/DrawingProperties').then((m) => ({ default: m.DrawingProperties })),
);
// Hộp cài đặt chỉ báo cũng vậy: tải lần đầu bấm bánh răng.
const IndicatorSettings = lazy(() =>
    import('./indicators/IndicatorSettings').then((m) => ({ default: m.IndicatorSettings })),
);
// Hộp "Tới ngày" cũng vậy: tải lần đầu bấm nút lịch.
const GoToDate = lazy(() => import('./GoToDate').then((m) => ({ default: m.GoToDate })));
// Phát lại (trạng thái, lớp chọn nến, thanh phát lại) cũng vậy: tải lần đầu phát lại.
const LazyReplayController = lazy(() =>
    import('./replay/ReplayController').then((m) => ({ default: m.ReplayController })),
);
// Kiểu biến đổi nạp lần đầu chọn: `import()` ở đây chứ không ở `chartCell.ts`, để gói trang mã
// không mang helper nạp chậm của Vite.
const loadChartTypes = () => import('../data/chartTypes');
// So sánh mã cũng vậy: nạp lần đầu ô có mã so sánh.
const loadCompare = () => import('../data/compare');
// Menu chuột phải, thanh chọn nhanh và ô sửa chữ chỉ hiện sau một thao tác: chunk riêng, ngoài phần
// nạp ngay. Menu và ô sửa nạp sẵn khi ô gắn xong (`preload`) nên thường dựng đồng bộ; chunk chưa tới
// thì lần bấm được giữ (menu) hay phím gõ bị chặn (ô sửa) tới khi nó tới.
const ContextMenu = lazy(() =>
    import('./drawing/ContextMenu').then((m) => ({ default: m.ContextMenu })),
);
const PriceScaleMenu = lazy(() =>
    import('./settings/PriceScaleMenu').then((m) => ({ default: m.PriceScaleMenu })),
);
const SelectionToolbar = lazy(() =>
    import('./drawing/SelectionToolbar').then((m) => ({ default: m.SelectionToolbar })),
);
const NoteEditor = lazy(() =>
    import('./drawing/NoteEditor').then((m) => ({ default: m.NoteEditor })),
);

const KEYS = ['symbol', 'timeframe', 'seriesType', 'range', 'chartType', 'realPrices'] as const;
/** Trường lồng nhau: so bằng JSON. */
const DEEP_KEYS = ['indicators', 'chartTypeParams', 'scale', 'compare'] as const;
const NO_READOUT: CellReadout = {
    bar: null,
    real: null,
    prevClose: null,
    indicators: [],
    compare: [],
};
/** Cạnh nút bút (px), khớp `.draw-fab` của `phone.css`. */
const PENCIL = 48;
/** Khoảng chừa dưới bảng thuộc tính: `max-height: calc(100% - 76px)` của CSS trừ `top: 36px`. */
const PANEL_BOTTOM = 40;
/** Chiều cao tối thiểu dùng được của bảng thuộc tính và hộp cài đặt: đầu, thẻ, vài dòng (px). */
const PANEL_MIN = 220;

/**
 * Bản chụp thuần: store sửa ô tại chỗ, nên phải giữ giá trị chứ không giữ tham chiếu. Trường lồng
 * nhau chép qua JSON: đọc hết mọi trường con nên hiệu ứng theo dõi cả lần đổi tham số hay màu.
 */
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const snapshot = (slot: ChartSlot): CellState => ({
    symbol: slot.symbol,
    timeframe: slot.timeframe,
    seriesType: slot.seriesType,
    range: slot.range,
    chartType: slot.chartType,
    realPrices: slot.realPrices,
    indicators: clone(slot.indicators),
    chartTypeParams: clone(slot.chartTypeParams),
    scale: clone(slot.scale),
    compare: clone(slot.compare),
});

export function ChartCell(props: ChartCellProps): JSX.Element {
    const t = useTranslations(props.locale);
    const tt = terminalT(props.locale);
    const [status, setStatus] = createSignal<CellStatus>({ kind: 'loading' });
    const [readout, setReadout] = createSignal<CellReadout>(NO_READOUT);
    const [hover, setHover] = createSignal(false);
    // Ô đang hiện khoảng không theo mốc (của ô khác, hay vừa "tới ngày"): thanh mốc không sáng nút
    // nào. Không lưu, `slot.range` giữ nguyên; bấm một mốc thì về `false`.
    const [offPreset, setOffPreset] = createSignal(false);
    // Nút nổi "Về nến mới nhất" và công tắc `A` của thanh mốc; không lưu.
    const [view, setView] = createSignal({ atRealtime: true, autoScaled: true });
    const [goingTo, setGoingTo] = createSignal(false);
    // Alt+G của trang mở hộp ở ô đang chọn.
    createEffect(
        on(
            () => props.goToDateAsks?.(),
            () => props.active && setGoingTo(true),
            { defer: true },
        ),
    );
    // Khung giá chính và bề rộng khung biểu đồ: chú giải và nút phóng to chừa đúng chỗ trục giá.
    // `rects`: mọi khung, theo toạ độ của ô, cho khối chú giải của từng khung con (PF8).
    const [pane, setPane] = createSignal({
        rect: { x: 0, y: 0, width: 0, height: 0 } as Rect,
        width: 0,
        rects: {} as Record<string, Rect>,
        // Chiều cao cả ô: bảng thuộc tính và hộp cài đặt kẹp trong đó.
        height: 0,
        // Đỉnh khung biểu đồ trong ô: nút bút và nút nổi "Về nến mới nhất" đặt theo nó.
        top: 0,
        // Chiều cao khung biểu đồ: lớp chọn nến phát lại phủ đúng khung ấy.
        hostHeight: 0,
    });
    const axisWidth = () => pane().width - pane().rect.x - pane().rect.width;
    // Đáy khối chú giải khung giá (lớp phủ đặt ở đỉnh ô): bảng thuộc tính hình vẽ đặt dưới nó.
    const [legendBottom, setLegendBottom] = createSignal(0);
    let overlay: HTMLDivElement | undefined;
    let host: HTMLDivElement | undefined;
    let section: HTMLElement | undefined;
    let cell: Cell | undefined;
    // Ô đã gắn engine (cho thanh chọn nhanh, ô sửa chữ, menu) và hình chữ đang sửa tại chỗ.
    const [mounted, setMounted] = createSignal<Cell>();
    const [editing, setEditing] = createSignal<string | null>(null);
    createEffect(() => {
        if (!props.active) setEditing(null);
    });
    // Bỏ lần sửa mà ô sửa chưa tới (Esc, chunk hỏng): hình chữ vừa đặt chưa có chữ thì gỡ, như
    // `finish(false)` của ô sửa, kẻo còn lại một hình chữ trống không thấy.
    const dropEdit = () => {
        const id = editing();
        setEditing(null);
        const now = id === null ? undefined : mounted()?.chart.drawings().get(id);
        if (now?.kind === 'text' && !now.text) store?.actions.remove(now.id);
    };
    // Ô sửa chữ đã được hỏi mà chưa tới (chunk đang tải): phím gõ lúc ấy không tới phím tắt của
    // trang hay của engine (Delete xoá hình). Ô sửa tới thì nhận tiêu điểm, phím vào ô như thường;
    // Esc huỷ lần sửa đang chờ.
    createEffect(() => {
        if (editing() === null) return;
        const hold = (e: KeyboardEvent) => {
            if ((e.target as Element | null)?.closest?.('input, textarea')) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            if (e.key === 'Escape') dropEdit();
        };
        window.addEventListener('keydown', hold, true);
        onCleanup(() => window.removeEventListener('keydown', hold, true));
    });
    // Lần bấm phải (hay nhấn giữ) cuối lên vùng vẽ: menu dựng theo nó, kể cả khi chunk tới sau.
    const [menuAsk, setMenuAsk] = createSignal<ContextMenuEvent | null>(null);
    // Chữ thập ngón tay để lại: nút "⋯" cạnh trục giá mở menu vùng trống tại đó (không có
    // chuột phải). Cuộn khuất khỏi khung thì không có nút.
    const [pinned, setPinned] = createSignal<CrosshairPosition | null>(null);
    const chipPin = () => {
        const at = pinned();
        const plot = pane().rect;
        return at && at.x >= plot.x && at.x <= plot.x + plot.width ? at : null;
    };
    const chipStyle = (at: CrosshairPosition): JSX.CSSProperties => ({
        left: `${
            props.slot.scale.side === 'left'
                ? pane().rect.x + 4
                : pane().rect.x + pane().rect.width - 36
        }px`,
        top: `${pane().top + at.y - 12}px`,
    });
    // Menu đã dựng thì tự đóng khi bấm ra ngoài. Chưa dựng (chunk đang tới) thì lần bấm hay lăn sau
    // trong ô huỷ yêu cầu, kẻo menu bật lên muộn ở chỗ người dùng đã bỏ đi.
    let menuUp = false;
    const dropMenu = () => {
        if (!menuUp) setMenuAsk(null);
    };
    let prev = snapshot(props.slot);
    const store = props.drawing;
    // Bảng thuộc tính đang mở mà người dùng chọn hình khác (bấm thường, không phải thêm vào lựa
    // chọn): bảng sang hình ấy, kẻo bảng còn sửa hình cũ trong khi thanh chọn nhanh của hình mới bị
    // giấu sau nó. Bỏ chọn hết thì bảng giữ nguyên.
    createEffect(() => {
        if (!props.active || !store) return;
        const open = store.view.propertiesId;
        const picked = store.view.selectedIds;
        if (open !== null && picked.length > 0 && !picked.includes(open))
            store.actions.openProperties(picked.at(-1)!);
    });
    // Chỗ mở bảng thuộc tính, ghi ngay lúc mở (trước khi thanh chọn nhanh ẩn nút bánh răng); bảng
    // đóng thì tiêu điểm về đó nếu còn thấy, không thì về biểu đồ.
    let opener: HTMLElement | null = null;
    createComputed(
        on(
            () => store?.view.propertiesId ?? null,
            (id, before) => {
                if (id !== null && !before) opener = document.activeElement as HTMLElement | null;
            },
        ),
    );
    // Về chỗ đã mở nếu còn thấy, không thì về biểu đồ (bảng thuộc tính và hộp cài đặt chỉ báo).
    const focusBack = (el: HTMLElement | null) =>
        (el !== document.body && el?.isConnected && !el.closest('[hidden]') ? el : host)?.focus();
    const restoreFocus = () => focusBack(opener);
    // Điện thoại: bảng thuộc tính là tấm ở đáy màn hình, Back đóng nó như ngăn "Thêm".
    const sheet = () => props.phone !== undefined && props.active;
    closeOnBack(
        () => sheet() && (store?.view.propertiesId ?? null) !== null,
        () => store!.actions.openProperties(null),
    );
    // Nút bút ở góc dưới trái của khung giá chính, như BI: tránh nến mới nhất (chỗ hay đặt điểm) và
    // trục giá; chừa 28px đáy khung cho hàng dấu sự kiện (P, C).
    const pencilStyle = (): JSX.CSSProperties => ({
        top: `${pane().top + pane().rect.y + pane().rect.height - PENCIL - 28}px`,
        left: `${pane().rect.x + 12}px`,
    });
    // Bảng nằm dưới khối chú giải khung giá, không che dòng chỉ báo, đáy ở `bottom` (toạ độ ô; mặc
    // định chừa trục thời gian và thanh mốc như CSS). Dưới chú giải không đủ `PANEL_MIN` thì bảng
    // kéo lên đè chú giải; ô thấp hơn cả thế thì bảng dài tới sát đáy ô. Không bao giờ cao 0.
    const panelBox = (bottom = pane().height - PANEL_BOTTOM) => {
        const below = legendBottom() + 8;
        // Ô chưa đo: theo cách cũ, đo từ đỉnh mới của bảng.
        if (pane().height <= 0)
            return { top: `${below}px`, 'max-height': `calc(100% - ${below + PANEL_BOTTOM}px)` };
        const top = bottom - below >= PANEL_MIN ? below : Math.max(8, bottom - PANEL_MIN);
        // Ô dưới 16px (không bố cục nào có): 0 thay vì số âm mà trình duyệt bỏ qua.
        const height = Math.max(0, bottom - top, Math.min(PANEL_MIN, pane().height - top - 8));
        return { top: `${top}px`, 'max-height': `${height}px` };
    };
    const atRight = () => ({ right: `${axisWidth() + 8}px` });
    // Bảng đặt phía ô trống hơn: hình ở nửa phải thì bảng sang trái, kẻo che hình đang sửa. Bên
    // trái thì dừng trên khung con đầu tiên, kẻo che khối chú giải của nó; không đủ chỗ thì sang phải.
    const panelStyle = (id: string): JSX.CSSProperties => {
        const b = mounted()?.chart.drawings().bounds(id);
        if (!b || b.x + b.width / 2 <= (host?.clientWidth ?? 0) / 2)
            return { ...panelBox(), ...atRight() };
        const subTop = Math.min(
            ...Object.entries(pane().rects).flatMap(([at, r]) => (at === 'main' ? [] : [r.y])),
        );
        if (subTop === Infinity) return { ...panelBox(), left: '8px' };
        const bottom = Math.min(pane().height - PANEL_BOTTOM, subTop - 8);
        return bottom - legendBottom() - 8 >= PANEL_MIN
            ? { ...panelBox(bottom), left: '8px' }
            : { ...panelBox(), ...atRight() };
    };
    const indicatorOf = (id: string) => props.slot.indicators.find((each) => each.id === id);
    // Hộp cài đặt chỉ báo của ô này: chỉ khi phiên bản còn trong ô. Phiên bản đi mất (gỡ ở chú
    // giải, cây đối tượng, hay ô bị gỡ khỏi lưới) thì tín hiệu về `null`, kẻo hoàn tác mở lại hộp.
    const settingsHere = () => {
        const target = props.settings?.target() ?? null;
        return target?.slot === props.index && indicatorOf(target.id) ? target : null;
    };
    createEffect(() => {
        const target = props.settings?.target() ?? null;
        if (target?.slot === props.index && !indicatorOf(target.id)) props.settings!.set(null);
    });
    onCleanup(() => {
        if (props.settings?.target()?.slot === props.index) props.settings.set(null);
    });
    closeOnBack(
        () => props.phone !== undefined && settingsHere() !== null,
        () => props.settings!.set(null),
    );
    const openSettings = (id: string, opener: HTMLElement) =>
        props.settings!.set({ slot: props.index, id, opener });
    const removeIndicator = (id: string) => {
        const inst = indicatorOf(id);
        if (!inst) return;
        removeWithUndo(
            props.actions,
            props.notices,
            props.index,
            id,
            indicatorName(inst, props.locale, tt),
            () => props.slot.indicators,
        );
    };
    // Lên bản thư viện mới, giữ chỗ và cài đặt. Hoàn tác đổi lại đúng chỉ báo ấy; đã gỡ thì thôi.
    const upgradeIndicator = (id: string) => {
        const inst = indicatorOf(id);
        if (!inst || !isUserDefId(inst.defId)) return;
        const info = userInfo(inst.defId);
        if (info.state !== 'ready' || !info.newer) return;
        const old = clone(inst);
        const next = props.actions.upgradeIndicator(props.index, id, info.newer.versionId);
        if (!next) return;
        props.notices?.push(
            'indicators.upgraded',
            { name: indicatorName(old, props.locale, tt), version: info.newer.version },
            {
                labelKey: 'toast.undo',
                run: () =>
                    props.actions.setIndicators(
                        props.index,
                        props.slot.indicators.map((each) => (each.id === next.id ? old : each)),
                    ),
            },
        );
    };
    const retryIndicator = (id: string) => {
        // Nến đã đổi thì hỏi lại với nến cũ vẫn lệch: tải lại nến, chỉ báo tự chạy theo.
        if (readout().indicators.find((each) => each.id === id)?.failure === 'barsChanged')
            return void cell?.reload();
        const defId = indicatorOf(id)?.defId;
        if (isUserDefId(defId)) userHost()?.retry(defId);
    };
    // Mục "Khối lượng" của menu chuột phải: bật là đang thấy trên biểu đồ. Đang ẩn thì hiện lại (giữ
    // kiểu đã sửa), đang thấy thì gỡ như chú giải (có hoàn tác), chưa có thì thêm.
    const volumeOf = () => props.slot.indicators.find((each) => each.defId === 'volume');
    const volume = {
        get on() {
            const current = volumeOf();
            return current !== undefined && current.hidden !== true;
        },
        toggle() {
            const current = volumeOf();
            if (current?.hidden)
                props.actions.updateIndicator(props.index, current.id, { hidden: undefined });
            else if (current) removeIndicator(current.id);
            else if (!props.actions.addIndicator(props.index, 'volume').ok)
                props.notices?.push('indicators.limit', { max: MAX_INDICATORS });
        },
    };
    const chartMenus: ChartMenus = {
        goToDate: () => setGoingTo(true),
        compare: props.onCompare && (() => props.onCompare?.(host!)),
        openSettings: props.onChartSettings,
        alert: props.onTool && ((draft) => props.onTool!('alerts', draft)),
    };
    /** Menu trục giá; chọn mục cũng chọn ô này trước, như menu vùng vẽ. */
    const priceScaleMenu = (c: Cell, request: ContextMenuEvent) => {
        const r = host!.getBoundingClientRect();
        return (
            <PriceScaleMenu
                at={{ x: r.left + request.x, y: r.top + request.y }}
                scale={props.slot.scale}
                locked={scaleLocked(props.slot)}
                chart={c.chart}
                locale={props.locale}
                onScale={(patch) => {
                    store!.actions.activateOn(props.index);
                    props.actions.setSlot(props.index, {
                        scale: { ...props.slot.scale, ...patch },
                    });
                }}
                onSettings={(patch) => {
                    store!.actions.activateOn(props.index);
                    props.actions.setChartSettings(patch);
                }}
                onClose={(refocus) => {
                    setMenuAsk(null);
                    if (refocus) host!.focus();
                }}
            />
        );
    };
    // Chỗ đặt mức đầu tiên, ở nến cuối: giá trị của chỉ báo; chưa có thì giá đóng cửa, nhưng chỉ với
    // công thức vẽ trên giá (dao động có thang riêng, giá ép trục của khung).
    const latestOf = (id: string): number | undefined => {
        const now = cell?.readout(null) ?? NO_READOUT;
        const value = now.indicators
            .find((row) => row.id === id)
            ?.values.find((each) => Number.isFinite(each.value))?.value;
        if (typeof value === 'number') return value;
        const inst = indicatorOf(id);
        if (!inst || placementOf({ ...inst, pane: undefined }) !== 'main') return undefined;
        return now.bar?.close;
    };

    onMount(() => {
        const c = mountChartCell(host!, {
            state: prev,
            locale: props.locale,
            drawingId,
            groupId,
            chartTypes: loadChartTypes,
            compare: loadCompare,
            timeframeLabel: (tf) => formatTimeframe(tf, tt, t).short,
        });
        cell = c;
        const drawn = props.docs ? bindCellDrawings(c, props.docs) : null;
        drawn?.setSymbol(prev.symbol);
        const unregister = store && drawn ? store.register(props.index, c, drawn) : undefined;
        // Hình chữ vừa đặt hay được nhấn đúp: hỏi chữ ngay tại hình, khi tài liệu sửa được. Nhấn
        // đúp lên hình khác mở bảng thuộc tính của nó.
        const editable = () => props.active && store!.view.docState === 'ready';
        // Engine đang đặt điểm ở một trong hai lần bấm của cú nhấn đúp: nhấn đúp ấy là để vẽ
        // (xong đường gấp khúc, điểm cuối của một đường), không mở bảng thuộc tính.
        let placingPresses = [false, false];
        const offText = unregister
            ? watchTextEdits(
                  c.chart.drawings(),
                  host!,
                  (id) => editable() && setEditing(id),
                  (id) =>
                      editable() &&
                      !placingPresses.includes(true) &&
                      store!.actions.openProperties(id),
              )
            : undefined;
        // Engine luôn chặn menu của trình duyệt: ô nghe sự kiện ngay khi gắn, không chờ chunk menu.
        const offMenu = unregister
            ? c.chart.subscribeContextMenu((e) => {
                  menuUp = false;
                  setMenuAsk(e);
              })
            : undefined;
        // Nạp trước hỏng thì im lặng: lần mở sau tải lại, `LazyPanel` báo lỗi nếu vẫn hỏng.
        if (unregister) {
            NoteEditor.preload().catch(() => {});
            ContextMenu.preload().catch(() => {});
            PriceScaleMenu.preload().catch(() => {});
        }
        setMounted(c);
        props.cells?.set(props.index, c);

        let gone = false;
        // `goTo` chờ lượt nạp đang chạy (kể cả đặt khung theo mốc) xong, rồi tải lùi tới `from` khi
        // `from` cũ hơn nến đã có; sau đó mới đặt đúng khoảng của liên kết và phát nó một lần.
        const show = (range: { from: number; to: number }) => {
            const symbol = props.slot.symbol;
            const clicks = rangeClicks;
            void c.goTo(range.from, range).then(() => {
                // Ô đã gỡ, đã đổi mã (hoàn tác) hay mốc được bấm trong lúc chờ thì thôi.
                if (gone || props.slot.symbol !== symbol || rangeClicks !== clicks) return;
                setOffPreset(true);
            });
        };
        const offView = props.views?.register(props.index, {
            read: () => c.visibleTimeRange(),
            show,
        });
        onCleanup(() => {
            gone = true;
            offView?.();
        });
        const shared = props.views?.take(props.index);
        if (shared) show(shared);

        // Pha capture của ô, trước engine (lắng nghe trên khung biểu đồ): công cụ sang ô này trước
        // lần bấm, và tẩy xoá hình dưới con trỏ mà engine không bắt đầu kéo nó.
        const onPress = (e: PointerEvent) => {
            dropMenu();
            if (!props.active) {
                if (store) store.actions.activateOn(props.index);
                else props.actions.focusSlot(props.index);
            }
            // Sau khi công cụ đã sang ô này, trước engine.
            placingPresses = [placingPresses[1]!, c.chart.drawings().active() !== null];
            // Chỉ nút chính (chuột trái, ngón tay, bút): chuột phải mở menu ngữ cảnh, không tẩy.
            // Điện thoại theo tẩy của chính nó (bảng công cụ có nút bật tắt và dải "Đang tẩy"):
            // tẩy lưu từ máy tính không xoá hình ở đây (chạm là chọn), lựa chọn đã lưu giữ nguyên.
            const erasing = props.phone ? props.phone.erasing() : store?.view.cursor === 'eraser';
            if (!store || !erasing || e.button !== 0) return;
            if (!host!.contains(e.target as Node)) return;
            // Chỗ bấm chứ không phải chỗ rê: ngón tay không rê (WP-03).
            const r = host!.getBoundingClientRect();
            const id = c.chart
                .drawings()
                .drawingAt(
                    { x: e.clientX - r.left, y: e.clientY - r.top },
                    e.pointerType === 'touch' ? 'touch' : 'mouse',
                );
            // Qua store (kiểm `ready` và khoá, hoàn tác được); không xoá thì lần bấm tới engine.
            if (id === null || !store.actions.remove(id)) return;
            e.preventDefault();
            e.stopPropagation();
            // Lần bấm không tới `document` nữa: tự đóng menu đang mở như một lần bấm ra ngoài.
            document.dispatchEvent(new CustomEvent('merix:menu-open'));
        };
        section!.addEventListener('pointerdown', onPress, true);
        section!.addEventListener('wheel', dropMenu, { capture: true, passive: true });
        const layout = () => {
            const top = host!.offsetTop;
            const rects = c.chart.panes().map(({ id }): [string, Rect] => {
                const r = c.chart.paneRect(id);
                return [id, { ...r, y: r.y + top }];
            });
            setPane({
                rect: c.chart.paneRect('main'),
                width: host!.clientWidth,
                height: section!.clientHeight,
                rects: Object.fromEntries(rects),
                top,
                hostHeight: host!.clientHeight,
            });
        };
        layout();
        // Khung biểu đồ đổi cỡ hay dời chỗ trong ô (dải trên ô hiện, ẩn): đo lại cả đỉnh của nó.
        const hostSize = new ResizeObserver(layout);
        hostSize.observe(host!);
        // Lớp phủ ở đỉnh ô: đáy của nó là đáy khối chú giải khung giá, kể cả khi lùi xuống nhường
        // dải "đang vẽ" (border-box gồm `padding-top`).
        const legendSize = new ResizeObserver(() => setLegendBottom(overlay!.offsetHeight));
        legendSize.observe(overlay!, { box: 'border-box' });
        // Nến chú giải đọc: dưới con trỏ của chính ô, không thì dưới con trỏ liên kết, không thì nến
        // cuối. Giữ thời gian, không giữ chỉ số: tải lùi nối nến cũ vào đầu thì chỉ số đổi.
        let own: number | null = null;
        let linked: number | null = null;
        const refresh = () => {
            const time = own ?? linked;
            // Nến cuối có `time <= mốc` của chính ô: hai mã có thể khác ngày giao dịch. Mỗi lần rê
            // chuột: tìm nhị phân, không chép cả mảng nến.
            const i = time === null ? -1 : c.barIndexAt(time);
            setHover(i >= 0);
            setReadout(c.readout(i < 0 ? null : i));
        };
        // Đang áp dụng con trỏ hay khoảng của ô khác: engine báo lại ngay, và lời báo ấy không
        // được phát đi lần nữa, kẻo hai ô đẩy qua đẩy lại.
        let applying = false;
        const apply = (fn: () => void) => {
            applying = true;
            try {
                fn();
            } finally {
                applying = false;
            }
        };

        const offs = [
            c.chart.subscribeLayoutChange(layout),
            // Lớp chỉ báo báo một lần sau khi kéo thanh chia xong (PF1): một lần ghi.
            c.layer.onHeights((heights) => props.actions.setIndicatorHeights(props.index, heights)),
            // Kết quả của chỉ báo người dùng về từ worker, sau lần vẽ nến.
            c.layer.onAsync(refresh),
            // Màu cột khối lượng ở chú giải theo nền (ô đã đổi nền trước, vì nghe trước).
            onTheme(refresh),
            () => legendSize.disconnect(),
            () => hostSize.disconnect(),
            c.onStatus((s) => {
                setStatus(s);
                refresh();
            }),
            // Mã so sánh tải xong, lỗi, hay vẽ lại theo khung nhìn mới (phần trăm tính từ đầu khung).
            c.onCompareStatus(refresh),
            c.onCrosshair((time) => {
                own = time;
                refresh();
                if (props.sync.crosshair && !applying)
                    props.link.publishCrosshair({ source: props.index, time });
            }),
            props.link.onCrosshair(({ source, time }) => {
                if (source === props.index || !props.sync.crosshair) return;
                apply(() => c.showLinkedCrosshair(time));
                linked = time;
                refresh();
            }),
            c.onVisibleRange(({ from, to }) => {
                if (props.sync.timeRange && !applying)
                    props.link.publishRange({ source: props.index, from, to });
            }),
            // `setVisibleTimeRange` kẹp khoảng nằm ngoài nến của chính ô về nến đầu hay nến cuối.
            props.link.onRange(({ source, from, to }) => {
                if (source === props.index || !props.sync.timeRange) return;
                apply(() => c.setVisibleTimeRange({ from, to }));
                setOffPreset(true);
            }),
            c.onView(setView),
            // Đối tượng engine trả được sửa tại chỗ: chép để tín hiệu thấy lần đổi.
            c.onCrosshairPin((at) => setPinned(at && { ...at })),
        ];
        // Cài đặt biểu đồ dùng chung cho mọi ô; chép qua JSON để theo dõi mọi trường.
        createEffect(() => c.applySettings(clone(props.chartSettings ?? {})));
        // Tắt liên kết con trỏ thì xoá đường con trỏ của ô khác còn để lại.
        createEffect(() => {
            if (props.sync.crosshair) return;
            linked = null;
            c.showLinkedCrosshair(null);
            refresh();
        });
        createEffect(() => {
            const next = snapshot(props.slot);
            const patch: Partial<CellState> = Object.fromEntries([
                ...KEYS.filter((key) => next[key] !== prev[key]).map((key) => [key, next[key]]),
                ...DEEP_KEYS.filter(
                    (key) => JSON.stringify(next[key]) !== JSON.stringify(prev[key]),
                ).map((key) => [key, next[key]]),
            ]);
            // Cùng luật với ô (`shapeKey`): tham số mà kiểu đang vẽ không đọc không đổi nến.
            const reshaped = shapeKey(next) !== shapeKey(prev);
            prev = next;
            if (Object.keys(patch).length === 0) return;
            // Ghi và gỡ hình của mã cũ trước khi ô đổi sang nến mã mới.
            if (patch.symbol !== undefined) drawn?.setSymbol(patch.symbol);
            // Nến khác (ô tự thoát phát lại trong `setState`): thanh phát lại và lớp chọn nến đóng.
            if (patch.symbol !== undefined || patch.timeframe !== undefined || reshaped)
                setReplayAsk(null);
            void c.setState(patch);
            // Chỉ báo được gắn ngay trong `setState`: chú giải đọc lại để có dòng mới.
            refresh();
        });
        onCleanup(() => {
            for (const off of offs) off();
            section!.removeEventListener('pointerdown', onPress, true);
            section!.removeEventListener('wheel', dropMenu, true);
            offText?.();
            offMenu?.();
            unregister?.();
            drawn?.destroy();
            props.cells?.delete(props.index);
            c.destroy();
        });
    });

    // Số lần bấm mốc: "tới ngày" xong mà có lần bấm mốc trong lúc đi thì mốc thắng, thanh vẫn sáng.
    let rangeClicks = 0;
    const onRange = (range: RangeId) => {
        // Áp dụng thẳng (bấm lại mốc đang chọn vẫn đặt lại khung), rồi báo store; hiệu ứng trên
        // không áp dụng lần hai.
        rangeClicks++;
        prev = { ...prev, range };
        setOffPreset(false);
        props.actions.setSlot(props.index, { range });
        return cell?.setState({ range }) ?? Promise.resolve();
    };
    createEffect(() => {
        if (!props.active || !props.onReadout) return;
        const s = status();
        const unit = s.kind === 'ready' ? s.unit : null;
        const settled = s.kind !== 'loading';
        props.onReadout({ readout: readout(), hover: hover(), unit, settled });
    });
    // Tới ngày: thanh mốc thôi sáng, thiếu lịch sử thì báo (ngày viết theo thứ tự ô ngày đọc).
    const goTo = async (time: number) => {
        const clicks = rangeClicks;
        const result = await cell!.goTo(time);
        if (rangeClicks === clicks) setOffPreset(true);
        // Chỉ hộp "Tới ngày" gọi tới đây, và hộp đã nạp `navigation.ts`: import không tải gì thêm.
        const { shortfallNotice } = await import('../data/navigation');
        const notice = shortfallNotice(result, props.locale);
        if (notice) props.notices?.push(notice.key, notice.params);
        return result;
    };
    const closeGoTo = () => setGoingTo(false);
    // Trang nhường phím cho hộp từ lúc xin mở: chữ gõ khi chunk chưa tới không mở ô nhập khung.
    createEffect(() => {
        if (!goingTo()) return;
        props.onGoingTo?.(true);
        onCleanup(() => props.onGoingTo?.(false));
    });
    // Và chữ gõ lúc ấy vào ô ngày khi hộp tới.
    const heldGoTo = holdKeys(
        goingTo,
        () => section?.querySelector('.go-to-date input'),
        closeGoTo,
        props.notices,
    );
    // Điện thoại: Back đóng hộp như đóng tấm, không rời trang.
    closeOnBack(() => props.phone !== undefined && goingTo(), closeGoTo);
    const toggleMaximize = () => props.actions.toggleMaximize(props.index);
    // Kiểu biến đổi không vẽ được thì nói lý do (chữ của terminal; trang mã không gặp trường hợp này).
    const statusLine = () => {
        const s = status();
        return s.kind === 'empty' && s.reason ? tt(`chartType.${s.reason}`) : statusText(t, s);
    };
    const ready = () => {
        const s = status();
        return s.kind === 'ready' ? s : null;
    };

    // Phát lại của ô (không lưu): lớp điều khiển nạp chậm sống khi đang chọn nến hay đang phát.
    // Mỗi lần xin là một đối tượng mới; `null` là thoát (ô vẽ lại đủ nến, chạy lần nạp đã hoãn).
    const [replayAsk, setReplayAsk] = createSignal<ReplayAsk | null>(null);
    const askReplay = (at: number | null) => ready() && setReplayAsk({ at });
    createEffect(
        on(
            () => props.replayAsks?.(),
            () => props.active && askReplay(null),
            { defer: true },
        ),
    );
    createEffect(on(replayAsk, (ask) => ask || cell?.stopReplay(), { defer: true }));
    // A path has no point count to reach; it ends when the reader says so, on
    // the chart it is drawn on (K-80). A brush or highlighter ends on release.
    const finishable = () => {
        const tool = store?.view.tool ?? null;
        return (
            props.active &&
            store?.view.placing === true &&
            tool !== null &&
            isVariableAnchorKind(tool) &&
            !isStrokeKind(tool)
        );
    };
    // Dải "đang vẽ" (điện thoại) hay nút "Xong · Huỷ" ở đỉnh ô: chú giải lùi xuống, như BI.
    const chipShown = () =>
        finishable() ||
        (props.phone !== undefined &&
            props.active &&
            ((store?.view.tool ?? null) !== null || props.phone.erasing()));

    return (
        <section
            ref={(el) => (section = el)}
            class="chart-cell"
            classList={{ active: props.active }}
            data-slot={props.index}
            data-symbol={props.slot.symbol}
            data-active={props.active ? 'true' : 'false'}
            data-ready={ready() ? 'true' : undefined}
            data-cursor={store?.view.cursor}
            aria-label={props.slot.symbol}
            onFocusIn={() => props.actions.focusSlot(props.index)}
        >
            {props.children}
            <div class="chart-host" ref={(el) => (host = el)} />
            <Show
                when={finishable()}
                fallback={
                    <Show when={store && props.active && props.phone}>
                        {(phone) => (
                            <DrawingChip
                                store={store!}
                                t={tt}
                                erasing={phone().erasing()}
                                onStopErasing={() => phone().stopErasing()}
                            />
                        )}
                    </Show>
                }
            >
                <DonePill
                    t={tt}
                    onDone={() => store!.actions.finish()}
                    onCancel={() => store!.actions.cancel()}
                />
            </Show>
            <Show when={store && props.active && props.phone}>
                {(phone) => (
                    <button
                        type="button"
                        class="draw-fab"
                        classList={{ active: store!.view.tool !== null }}
                        style={pencilStyle()}
                        title={tt('toolbar.drawing')}
                        aria-label={tt('toolbar.drawing')}
                        aria-haspopup="dialog"
                        aria-expanded={phone().paletteOpen()}
                        onClick={() => phone().openPalette()}
                    >
                        <Icon name="pencil" size={22} />
                    </button>
                )}
            </Show>
            <Show when={store && mounted() && chipPin()}>
                {(at) => (
                    <button
                        type="button"
                        class="crosshair-actions"
                        style={chipStyle(at())}
                        title={tt('chart.crosshairActions')}
                        aria-label={tt('chart.crosshairActions')}
                        aria-haspopup="menu"
                        onClick={() => {
                            // Cùng đường với bấm phải: chunk menu chưa tới thì yêu cầu được giữ.
                            menuUp = false;
                            const { x, y } = at();
                            setMenuAsk({ x, y, drawingId: null, region: 'plot' });
                        }}
                    >
                        <span aria-hidden="true">⋯</span>
                    </button>
                )}
            </Show>
            <Show when={store && mounted()}>
                {(c) => (
                    <>
                        {/* Mỗi lần mở một khung `LazyPanel` mới: chunk hỏng một lần không khoá
                            vĩnh viễn thanh chọn nhanh, ô sửa hay menu, lần mở sau tải lại. */}
                        <Show when={props.active}>
                            <Show
                                when={editing()}
                                fallback={
                                    <LazyPanel onFail={() => {}} notices={props.notices}>
                                        <SelectionToolbar
                                            store={store!}
                                            cell={c()}
                                            host={host!}
                                            t={tt}
                                            locale={props.locale}
                                        />
                                    </LazyPanel>
                                }
                            >
                                {(id) => (
                                    <LazyPanel onFail={dropEdit} notices={props.notices}>
                                        <NoteEditor
                                            store={store!}
                                            cell={c()}
                                            host={host!}
                                            id={id()}
                                            t={tt}
                                            notices={props.notices}
                                            onDone={() => setEditing(null)}
                                        />
                                    </LazyPanel>
                                )}
                            </Show>
                        </Show>
                        <Show when={menuAsk()} keyed>
                            {(request) => (
                                <LazyPanel onFail={() => setMenuAsk(null)} notices={props.notices}>
                                    <Show
                                        when={request.region === 'priceAxis'}
                                        fallback={
                                            <ContextMenu
                                                store={store!}
                                                slot={props.index}
                                                cell={c()}
                                                host={host!}
                                                t={tt}
                                                locale={props.locale}
                                                volume={volume}
                                                startReplay={askReplay}
                                                replayReady={ready() !== null}
                                                menus={chartMenus}
                                                request={request}
                                                onClose={() => setMenuAsk(null)}
                                            />
                                        }
                                    >
                                        {priceScaleMenu(c(), request)}
                                    </Show>
                                    <OnArrive run={() => (menuUp = true)} />
                                </LazyPanel>
                            )}
                        </Show>
                    </>
                )}
            </Show>
            <Show when={props.active && store?.view.propertiesId}>
                {(id) => (
                    <LazyPanel
                        onFail={() => store!.actions.openProperties(null)}
                        notices={props.notices}
                    >
                        <DrawingProperties
                            store={store!}
                            drawingId={id()}
                            timeframe={baseTimeframe(props.slot.timeframe)}
                            variant={sheet() ? 'sheet' : 'panel'}
                            style={panelStyle(id())}
                            onClose={() => store!.actions.openProperties(null)}
                            restoreFocus={restoreFocus}
                            t={tt}
                            locale={props.locale}
                            storage={browserStorage()}
                            notices={props.notices}
                        />
                    </LazyPanel>
                )}
            </Show>
            {/* Khoá theo lần mở: sang chỉ báo khác là hộp mới, bản chụp cho nút Huỷ chụp lại. */}
            <Show when={settingsHere()} keyed>
                {(target) => (
                    <LazyPanel onFail={() => props.settings!.set(null)} notices={props.notices}>
                        <IndicatorSettings
                            instance={indicatorOf(target.id)!}
                            output={
                                readout().indicators.find((each) => each.id === target.id)?.output
                            }
                            onPatch={(patch) =>
                                props.actions.updateIndicator(props.index, target.id, patch)
                            }
                            latest={latestOf(target.id)}
                            onClose={() => props.settings!.set(null)}
                            variant={props.phone ? 'sheet' : 'panel'}
                            style={{ ...panelBox(), ...atRight() }}
                            restoreFocus={() => focusBack(target.opener)}
                            t={tt}
                            locale={props.locale}
                        />
                    </LazyPanel>
                )}
            </Show>
            <Show when={props.active && store}>
                {(s) => <MeasureReadout measure={s().view.measure} locale={props.locale} />}
            </Show>
            {/* Bấm đúp lên thanh tiêu đề (chú giải) phóng to ô, như BI; nút trong đó thì không. */}
            <div
                ref={(el) => (overlay = el)}
                class="chart-overlay"
                classList={{ 'chip-clear': chipShown() }}
                onDblClick={(e) => {
                    if (props.zoom && !(e.target as Element).closest('button')) toggleMaximize();
                }}
            >
                <Legend
                    readout={readout()}
                    symbol={props.slot.symbol}
                    timeframe={props.slot.timeframe}
                    chartType={props.slot.chartType}
                    unit={ready()?.unit ?? null}
                    locale={props.locale}
                    indicators={props.slot.indicators}
                    paneRects={pane().rects}
                    containerWidth={pane().width}
                    phone={props.phone !== undefined}
                    onToggle={(id) =>
                        props.actions.updateIndicator(props.index, id, {
                            hidden: indicatorOf(id)?.hidden ? undefined : true,
                        })
                    }
                    onRemove={removeIndicator}
                    onCompareToggle={(symbol) =>
                        props.actions.toggleComparisonHidden(props.index, symbol)
                    }
                    notices={props.notices}
                    onCompareRemove={(symbol) =>
                        removeComparisonWithUndo(
                            props.actions,
                            props.notices,
                            props.index,
                            symbol,
                            () => props.slot.compare,
                        )
                    }
                    onSettings={props.settings ? openSettings : undefined}
                    onUpgrade={upgradeIndicator}
                    onRetry={retryIndicator}
                    onEdit={
                        props.onEdit &&
                        ((id) => {
                            const defId = indicatorOf(id)?.defId;
                            if (defId?.startsWith('custom:'))
                                props.onEdit!({
                                    kind: 'draft',
                                    id: defId.slice('custom:'.length),
                                });
                        })
                    }
                    onTest={
                        props.onTool &&
                        ((id) =>
                            props.onTool!('tester', toolTarget(indicatorOf(id)!, props.locale)))
                    }
                    onAlert={
                        props.onTool &&
                        ((id, plotId, name) => {
                            const ref = mounted()?.barsRef();
                            if (!ref) return;
                            const target = toolTarget(indicatorOf(id)!, props.locale);
                            const { defId } = target;
                            props.onTool!('alerts', {
                                kind: 'INDICATOR',
                                symbol: ref.symbol,
                                priceBasis: ref.priceBasis,
                                // Trải ra là đọc getter: bản chụp.
                                target: { ...target },
                                rev: isUserDefId(defId) ? userInfo(defId).rev : 0,
                                plotId,
                                name,
                                daily: isDaily(ref),
                            });
                        })
                    }
                    onMove={(id, delta) => props.actions.moveIndicator(props.index, id, delta)}
                    onPlace={(id, where) => {
                        const inst = indicatorOf(id);
                        if (!inst) return;
                        // Về đúng chỗ của công thức thì xoá trường: Vol MA lại về khung khối lượng.
                        const own = placementOf({ ...inst, pane: undefined });
                        props.actions.updateIndicator(props.index, id, {
                            pane: where === own ? undefined : where,
                        });
                    }}
                />
            </div>
            <Show when={props.zoom}>
                {(zoom) => (
                    <button
                        type="button"
                        class="chart-maximize"
                        style={{ right: `${axisWidth() + 4}px` }}
                        title={tt(`layout.${zoom()}`)}
                        aria-label={tt(`layout.${zoom()}`)}
                        onClick={toggleMaximize}
                    >
                        <span aria-hidden="true">{zoom() === 'restore' ? '⤡' : '⤢'}</span>
                    </button>
                )}
            </Show>
            {/* Ô hẹp không có chỗ cho nút nổi; đang ở nến mới nhất thì không cần. */}
            <Show when={ready() && !view().atRealtime && pane().width >= 320}>
                <button
                    type="button"
                    class="chart-realtime"
                    style={{
                        top: `${pane().top + pane().rect.y + pane().rect.height - 26 - 28}px`,
                        right: `${axisWidth() + 8}px`,
                    }}
                    title={tt('chart.goToRealtime')}
                    aria-label={tt('chart.goToRealtime')}
                    onClick={() => {
                        cell?.toLatest();
                        // Nút biến mất ngay sau đó: tiêu điểm về biểu đồ, không rơi về `body`.
                        host?.focus();
                    }}
                >
                    <Icon name="realtime" />
                </button>
            </Show>
            <Show when={replayAsk() && mounted()}>
                {(c) => (
                    <LazyPanel onFail={() => setReplayAsk(null)} notices={props.notices}>
                        <LazyReplayController
                            cell={c()}
                            ask={replayAsk()!}
                            locale={props.locale}
                            width={pane().width}
                            top={pane().top}
                            height={pane().hostHeight}
                            onClose={() => setReplayAsk(null)}
                            focusChart={() => host?.focus()}
                        />
                    </LazyPanel>
                )}
            </Show>
            <RangeBar
                range={offPreset() ? null : props.slot.range}
                locale={props.locale}
                onRange={onRange}
                scaleMode={props.slot.scale.mode}
                scaleLocked={scaleLocked(props.slot)}
                autoScaled={view().autoScaled}
                onScaleMode={(mode) =>
                    props.actions.setSlot(props.index, toggleScaleMode(props.slot, mode))
                }
                onAutoScale={() => {
                    cell?.chart.setAutoScale('main', true);
                    // Khung giá có thể không đổi (thang báo khi khung đổi): sáng nút ngay.
                    setView((v) => ({ ...v, autoScaled: true }));
                }}
                onGoToDate={() => setGoingTo(true)}
            />
            <Show when={goingTo()}>
                <LazyPanel onFail={closeGoTo} notices={props.notices}>
                    <GoToDate
                        locale={props.locale}
                        onGo={goTo}
                        onClose={closeGoTo}
                        held={heldGoTo}
                    />
                </LazyPanel>
            </Show>
            {/* Vùng thông báo luôn có mặt để trình đọc màn hình nghe được lần đổi; `ready` thì rỗng. */}
            <p class="cell-status" role="status">
                {statusLine()}
            </p>
        </section>
    );
}
