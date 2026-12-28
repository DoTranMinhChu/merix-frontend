/**
 * Store vẽ của cả trang. Dựa trên broker_intelligence `frontend/src/App.tsx` (`750b1eb`:
 * `refreshFromEngine`, `drawingTools`, các lệnh phím của phần vẽ, thông báo xoá hết); đã sửa: viết
 * lại thành store Solid cho lưới nhiều ô thay vì một biểu đồ.
 *
 * - Mọi thao tác chạy trên engine của ô đang chọn (`activeSlot`). `view` đọc lại từ ô đó mỗi khi nó
 *   báo đổi, dồn lại bằng `queueMicrotask`.
 * - Công cụ đang cầm chỉ bật trên ô đang chọn; ô khác `cancel()`. Engine bỏ công cụ sau một hình
 *   (không giữ chế độ vẽ) thì `view.tool` về null theo.
 * - Nam châm, giữ chế độ vẽ và kiểu con trỏ áp cho mọi ô và lưu trong không gian làm việc.
 * - Tài liệu của ô chưa `ready` (đang tải, đang tính lại giá, hỏng) thì ô bị khoá: engine tắt tương
 *   tác (con trỏ và phím không đụng hình) và mọi action sửa hình của store không làm gì.
 * - Mọi thay đổi hình từ giao diện (tẩy, menu, bảng thuộc tính, cây đối tượng) phải đi qua `actions`
 *   của store, nơi kiểm `ready`; gọi thẳng `IDrawings` thì engine không chặn API.
 * - Bảng nhớ tạm là của cả trang: chép ở ô này, dán ở ô khác được.
 */
import { batch, createComputed, on, onCleanup } from 'solid-js';
import { createStore } from 'solid-js/store';
import type {
    Drawing,
    DrawingKind,
    DrawingPatch,
    FibLevel,
    IDrawings,
    Measurement,
} from '@merix/chart';
import type { ChartCell } from '../chartCell';
import type { CellDrawings, CellDrawingState } from '../drawings/bind';
import { signature } from '../drawings/docs';
import { loadFavourites, toggleFavourite } from '../drawings/favourites';
import { toolEntry } from '../drawings/groups';
import type { CursorMode } from '../workspace/storage';
import type { NoticeStore } from './notices';
import type { createWorkspaceStore } from './workspace';

type WorkspaceStore = ReturnType<typeof createWorkspaceStore>;

/** Lệnh vẽ mà phím tắt gửi tới (`actions.run`). */
export type DrawingCommand =
    | 'undo'
    | 'redo'
    | 'copy'
    | 'paste'
    | 'bringToFront'
    | 'sendToBack'
    | 'toggleMagnet'
    | 'toggleStay'
    | { tool: DrawingKind };

export interface DrawingView {
    readonly tool: DrawingKind | null;
    readonly cursor: CursorMode;
    readonly magnet: boolean;
    readonly stay: boolean;
    readonly canUndo: boolean;
    readonly canRedo: boolean;
    /** Có hình trên khung này và mọi hình đều khoá (không có hình thì không sáng). */
    readonly allLocked: boolean;
    readonly allHidden: boolean;
    /** Mọi hình của mã trên ô đang chọn (kể cả khung khác), hình vẽ trên cùng trước. */
    readonly objects: readonly Drawing[];
    readonly selectedIds: readonly string[];
    /** Trạng thái tài liệu của ô đang chọn; khác `ready` thì giao diện khoá nút vẽ. */
    readonly docState: CellDrawingState;
    readonly measure: Measurement | null;
    /** Engine của ô đang chọn đang cầm công cụ (đang đặt điểm). */
    readonly placing: boolean;
    readonly favourites: readonly DrawingKind[];
    /** Công cụ dùng gần nhất của mỗi nhóm (`ToolGroup.id`), cho nút nhóm trên thanh công cụ. */
    readonly lastInGroup: Record<string, DrawingKind>;
    readonly clipboardSize: number;
    /**
     * Hình đang mở bảng thuộc tính (nút bánh răng, mục "Thuộc tính" của menu, nhấn đúp); null là
     * đóng. Tự về null khi hình mất khỏi ô (xoá, đổi mã) hay khi chọn ô khác.
     */
    readonly propertiesId: string | null;
}

export interface DrawingActions {
    pickTool(kind: DrawingKind | null): void;
    setCursor(mode: CursorMode): void;
    toggleMagnet(): void;
    toggleStay(): void;
    undo(): void;
    redo(): void;
    /** false khi không có hình nào được chọn. */
    copy(): boolean;
    /** false khi bảng nhớ tạm trống. */
    paste(): boolean;
    deleteSelected(): void;
    /** Nhân bản hình `id` (chọn nó trước), hay hình đang chọn; engine nhân bản một hình mỗi lần. */
    duplicate(id?: string): void;
    clearAll(): void;
    toggleLockAll(): void;
    toggleHideAll(): void;
    toggleFavourite(kind: DrawingKind): void;
    select(id: string, mode: 'replace' | 'toggle' | 'range'): void;
    /** Chọn đúng các hình này, bỏ các hình khác (dải Shift của cây đối tượng, theo thứ tự hiển thị). */
    selectMany(ids: readonly string[]): void;
    update(id: string, patch: DrawingPatch): void;
    /** Sửa nhiều hình (cả nhóm) trong một bước hoàn tác. */
    updateMany(ids: readonly string[], patch: DrawingPatch): void;
    setLevels(id: string, levels: readonly FibLevel[] | null): void;
    /** false khi ô đang chọn bị khoá hay hình bị khoá (tẩy để sự kiện đi tiếp tới engine). */
    remove(id: string): boolean;
    bringToFront(id: string): void;
    sendToBack(id: string): void;
    group(ids: readonly string[]): void;
    ungroup(id: string): void;
    /** Tên trống thì bỏ tên. */
    rename(id: string, name: string): void;
    /** Xong đường nhiều điểm; chưa đủ điểm thì báo `drawing.needTwoPoints` và trả false. */
    finish(): boolean;
    /** Bỏ công cụ và hình đang vẽ dở trên mọi ô. */
    cancel(): void;
    /** Chọn ô và chuyển công cụ sang đó ngay (gọi ở `pointerdown` pha capture). */
    activateOn(slot: number): void;
    /** true khi đã làm gì đó (để `preventDefault`). */
    run(command: DrawingCommand): boolean;
    /** Mở bảng thuộc tính của hình `id`, hay đóng với null (bảng nạp chậm đọc `view.propertiesId`). */
    openProperties(id: string | null): void;
    /** Làm sáng một hình trên ô đang chọn mà không chọn nó (hàng dưới con trỏ của cây đối tượng). */
    highlight(id: string | null): void;
}

export interface DrawingStore {
    readonly view: DrawingView;
    readonly actions: DrawingActions;
    /** Gắn engine và tài liệu của một ô; trả hàm gỡ. */
    register(slot: number, cell: ChartCell, binding: CellDrawings): () => void;
}

interface Entry {
    readonly cell: ChartCell;
    readonly binding: CellDrawings;
    readonly drawings: IDrawings;
}

const ready = (e: Entry) => e.binding.state() === 'ready';
const every = (d: IDrawings, test: (x: Drawing) => boolean) => {
    const here = d.here();
    return here.length > 0 && here.every(test);
};

export function createDrawingStore(deps: {
    workspace: WorkspaceStore;
    storage: Storage | null;
    notices: Pick<NoticeStore, 'push' | 'dismiss'>;
}): DrawingStore {
    const { ws, actions: wsActions } = deps.workspace;
    const cells = new Map<number, Entry>();
    let clipboard: readonly Drawing[] = [];

    // Kiểu ghi được bên trong; ra ngoài chỉ là `DrawingView` chỉ đọc.
    const [view, setView] = createStore<{ -readonly [K in keyof DrawingView]: DrawingView[K] }>({
        tool: null,
        get cursor() {
            return ws.tools.cursor;
        },
        get magnet() {
            return ws.tools.magnet;
        },
        get stay() {
            return ws.tools.stay;
        },
        canUndo: false,
        canRedo: false,
        allLocked: false,
        allHidden: false,
        objects: [],
        selectedIds: [],
        docState: 'idle',
        measure: null,
        placing: false,
        favourites: loadFavourites(deps.storage),
        lastInGroup: {},
        clipboardSize: 0,
        propertiesId: null,
    });

    const entry = () => cells.get(ws.activeSlot);

    let queued = false;
    function refresh(): void {
        queued = false;
        const d = entry()?.drawings;
        const engineTool = d?.active() ?? null;
        const objects = d ? [...d.all()].reverse() : [];
        batch(() => {
            // Engine đã bỏ công cụ (vẽ xong một hình, ô bị khoá): thanh công cụ bỏ theo.
            if (view.tool !== null && engineTool === null) setView('tool', null);
            // Hình của bảng thuộc tính đã mất (bị xoá, ô đổi mã): bảng đóng.
            if (!objects.some((x) => x.id === view.propertiesId)) setView('propertiesId', null);
            setView({
                canUndo: d?.canUndo() ?? false,
                canRedo: d?.canRedo() ?? false,
                allLocked: d ? every(d, (x) => x.locked) : false,
                allHidden: d ? every(d, (x) => !x.visible) : false,
                objects,
                selectedIds: [...(d?.selectedIds() ?? [])],
                docState: entry()?.binding.state() ?? 'idle',
                placing: engineTool !== null,
            });
        });
    }
    const schedule = () => {
        if (queued) return;
        queued = true;
        queueMicrotask(refresh);
    };

    /** Công cụ chỉ cầm trên ô đang chọn khi tài liệu của nó `ready`. */
    function applyTool(): void {
        for (const [slot, e] of cells) {
            const want = slot === ws.activeSlot && ready(e) ? view.tool : null;
            if (want === null) {
                if (e.drawings.active() !== null) e.drawings.cancel();
            } else if (e.drawings.active() !== want) e.drawings.activate(want);
        }
    }

    const applyCursor = (e: Entry) =>
        // Tẩy không có chữ thập riêng: con trỏ mũi tên, ô tự xoá hình dưới con trỏ.
        e.cell.chart.setCrosshairStyle({
            mode: ws.tools.cursor === 'eraser' ? 'arrow' : ws.tools.cursor,
        });

    let measureOff: (() => void) | undefined;
    /** Engine đang làm sáng một hình cho cây đối tượng. */
    let lit: IDrawings | undefined;
    function follow(): void {
        // Bảng thuộc tính và hình đang sáng thuộc về ô đang chọn: sang ô khác thì đóng, tắt.
        setView('propertiesId', null);
        lit?.highlight(null);
        lit = undefined;
        applyTool();
        measureOff?.();
        measureOff = entry()?.cell.chart.subscribeMeasure((m) => setView('measure', m));
        if (!measureOff) setView('measure', null);
        schedule();
    }
    createComputed(on(() => ws.activeSlot, follow));
    onCleanup(() => measureOff?.());

    /** Engine của ô đang chọn nếu sửa được; không thì huỷ thao tác dở của ô và trả null. */
    function editable(): IDrawings | null {
        const e = entry();
        if (e && ready(e)) return e.drawings;
        e?.drawings.cancel();
        return null;
    }
    function edit(fn: (d: IDrawings) => void): boolean {
        const d = editable();
        if (!d) return false;
        fn(d);
        schedule();
        return true;
    }
    const selected = () => entry()?.drawings.selectedId() ?? null;

    const actions: DrawingActions = {
        pickTool(kind) {
            if (kind !== null && !editable()) return;
            const group = kind === null ? undefined : toolEntry(kind)?.group.id;
            batch(() => {
                setView('tool', kind);
                if (group !== undefined) setView('lastInGroup', group, kind!);
            });
            applyTool();
            schedule();
        },
        setCursor(mode) {
            wsActions.setTools({ cursor: mode });
            for (const e of cells.values()) applyCursor(e);
        },
        toggleMagnet() {
            wsActions.setTools({ magnet: !ws.tools.magnet });
            for (const e of cells.values()) e.drawings.setMagnet(ws.tools.magnet);
        },
        toggleStay() {
            wsActions.setTools({ stay: !ws.tools.stay });
            for (const e of cells.values()) e.drawings.setStayInDrawingMode(ws.tools.stay);
        },
        undo: () => void edit((d) => d.undo()),
        redo: () => void edit((d) => d.redo()),
        copy() {
            const list = editable()?.copySelected() ?? [];
            if (list.length === 0) return false;
            // Giữ trong trang chứ không vào bộ nhớ tạm của hệ thống: hình vẽ không phải chữ.
            clipboard = list;
            setView('clipboardSize', list.length);
            return true;
        },
        paste: () => clipboard.length > 0 && edit((d) => d.paste(clipboard)),
        deleteSelected: () => void edit((d) => d.deleteSelected()),
        duplicate: (id) =>
            void edit((d) => {
                if (id !== undefined) d.select(id);
                d.duplicate();
            }),
        clearAll() {
            const d = editable();
            const count = d?.here().length ?? 0;
            if (!d || count === 0) return;
            d.clear();
            schedule();
            const after = signature(d.all());
            // Lần xoá vẫn là thay đổi sau cùng của ô: chưa vẽ thêm, chưa hoàn tác, lịch sử còn. Có gì
            // vẽ thêm thì hoàn tác sẽ lấy mất cái đó chứ không đem lại hình đã xoá.
            const last = () => d.canUndo() && signature(d.all()) === after;
            // Như BI: hình đổi sau lần xoá thì nút thành thừa, tắt thông báo luôn. Chọn hay rê
            // chuột không đổi hình nên không tắt. Thông báo tắt (hết giờ, bấm) thì thôi theo dõi.
            let off = () => {};
            // Hoàn tác thay cho hỏi lại (K-92), trên đúng ô vừa xoá dù ô đang chọn đã đổi.
            const id = deps.notices.push(
                count === 1 ? 'drawing.clearedOne' : 'drawing.cleared',
                count === 1 ? undefined : { count },
                {
                    labelKey: 'toast.undo',
                    run() {
                        const e = [...cells.values()].find((x) => x.drawings === d);
                        if (!e || !ready(e) || !last()) return;
                        d.undo();
                        schedule();
                    },
                    onClose: () => off(),
                },
            );
            off = d.onChange(() => {
                if (last()) return;
                off();
                deps.notices.dismiss(id);
            });
        },
        toggleLockAll: () =>
            void edit((d) => (every(d, (x) => x.locked) ? d.unlockAll() : d.lockAll())),
        toggleHideAll: () =>
            void edit((d) => (every(d, (x) => !x.visible) ? d.showAll() : d.hideAll())),
        toggleFavourite(kind) {
            setView('favourites', toggleFavourite([...view.favourites], kind, deps.storage));
        },
        select(id, mode) {
            edit((d) => {
                if (mode === 'replace') return d.select(id);
                if (mode === 'toggle') {
                    return d.selectedIds().includes(id)
                        ? d.removeFromSelection(id)
                        : d.addToSelection(id);
                }
                // Từ hình chọn sau cùng tới `id`, theo thứ tự của danh sách (trên cùng trước).
                const order = [...d.all()].reverse().map((x) => x.id);
                const from = order.indexOf(d.selectedId() ?? '');
                const to = order.indexOf(id);
                if (from < 0 || to < 0) return d.select(id);
                const span = new Set(order.slice(Math.min(from, to), Math.max(from, to) + 1));
                d.selectWithin((x) => span.has(x.id));
            });
        },
        selectMany(ids) {
            const set = new Set(ids);
            edit((d) => d.selectWithin((x) => set.has(x.id)));
        },
        update: (id, patch) => void edit((d) => d.update(id, patch)),
        updateMany: (ids, patch) => void edit((d) => d.updateMany(ids, patch)),
        setLevels: (id, levels) => void edit((d) => d.setLevels(id, levels)),
        // Hình khoá không xoá được, như `deleteSelected` của engine (tẩy, menu đều qua đây).
        remove(id) {
            const drawing = entry()?.drawings.get(id);
            if (drawing?.locked === true) return false;
            // Ghi chú chưa có chữ là lần đặt chưa xong (ô sửa huỷ hay để trống): lấy lại lần đặt
            // thay vì để "đặt rồi xoá" thành hai bước trong lịch sử hoàn tác.
            const blank = drawing?.kind === 'text' && (drawing.text ?? '') === '';
            return edit((d) => {
                if (!blank || !d.takeBack(id)) d.remove(id);
            });
        },
        bringToFront: (id) => void edit((d) => d.bringToFront(id)),
        sendToBack: (id) => void edit((d) => d.sendToBack(id)),
        group: (ids) => void edit((d) => d.group(ids)),
        ungroup: (id) => void edit((d) => d.ungroup(id)),
        rename: (id, name) => void edit((d) => d.update(id, { name })),
        finish() {
            const d = editable();
            if (!d) return false;
            const done = d.finishCreate();
            if (!done) deps.notices.push('drawing.needTwoPoints');
            schedule();
            return done;
        },
        cancel() {
            setView('tool', null);
            for (const e of cells.values()) e.drawings.cancel();
            schedule();
        },
        activateOn(slot) {
            wsActions.focusSlot(slot);
            applyTool();
            schedule();
        },
        openProperties: (id) => setView('propertiesId', id),
        // Không sửa hình nên không cần `ready`. Tắt ở đúng engine đã sáng, dù ô đang chọn đã đổi.
        highlight(id) {
            lit?.highlight(null);
            lit = id === null ? undefined : entry()?.drawings;
            lit?.highlight(id);
        },
        run(command) {
            if (typeof command === 'object') {
                if (!editable()) return false;
                actions.pickTool(command.tool);
                return true;
            }
            switch (command) {
                case 'undo':
                    return entry()?.drawings.canUndo() === true && edit((d) => d.undo());
                case 'redo':
                    return entry()?.drawings.canRedo() === true && edit((d) => d.redo());
                case 'copy':
                    return actions.copy();
                case 'paste':
                    return actions.paste();
                case 'bringToFront':
                case 'sendToBack': {
                    const id = selected();
                    return id !== null && edit((d) => d[command](id));
                }
                case 'toggleMagnet':
                    actions.toggleMagnet();
                    return true;
                case 'toggleStay':
                    actions.toggleStay();
                    return true;
            }
        },
    };

    function register(slot: number, cell: ChartCell, binding: CellDrawings): () => void {
        const drawings = cell.chart.drawings();
        const e: Entry = { cell, binding, drawings };
        cells.set(slot, e);
        drawings.setMagnet(ws.tools.magnet);
        drawings.setStayInDrawingMode(ws.tools.stay);
        applyCursor(e);
        // Hình đang hiện mà tài liệu chưa `ready` (đang tính lại giá): kéo hay xoá sẽ bị bỏ ngầm.
        const lock = () => drawings.setInteractive(ready(e));
        lock();
        const mine = () => cells.get(slot) === e;
        const offChange = drawings.onChange(() => {
            if (mine() && slot === ws.activeSlot) schedule();
        });
        const offState = binding.onState(() => {
            lock();
            if (!mine()) return;
            applyTool();
            if (slot === ws.activeSlot) schedule();
        });
        if (slot === ws.activeSlot) follow();
        return () => {
            offChange();
            offState();
            if (!mine()) return;
            cells.delete(slot);
            if (slot === ws.activeSlot) follow();
        };
    }

    return { view, actions, register };
}
