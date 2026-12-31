import type { CommandStack } from './commands.js';
import {
    hitTest,
    MOUSE_TOLERANCE,
    type HitTolerance,
    type Point,
    type TextMeasure,
} from './hit-test.js';
import type { DrawingProjection } from './projection.js';
import { anchorCountFor, isStrokeKind, isVariableAnchorKind, type DrawingStore } from './store.js';
import type { Drawing, DrawingAnchor, DrawingKind, DrawingStyle, PatternBar } from './types.js';
import type { Rect } from '../types.js';

/** Px. */
const FREEHAND_SAMPLE_DISTANCE = 6;

export interface DrawingToolsDeps {
    readonly store: DrawingStore;
    readonly commands: CommandStack;
    /** Đọc lúc cần, vì phép chiếu đổi theo mọi lần cuộn, phóng, đổi cỡ. */
    readonly projection: () => DrawingProjection;
    readonly rect?: () => Rect;
    /** Kiểu ban đầu của hình mới. */
    readonly style?: (kind: DrawingKind) => Partial<DrawingStyle>;
    /** Để cả vùng chữ bấm được. */
    readonly measure?: TextMeasure;
    /** Biểu đồ đưa vào, vì chỉ nó biết các nến. Trả nguyên neo là không hút. */
    readonly snap?: (anchor: DrawingAnchor) => DrawingAnchor;
    /** Neo được giữ sau khi đặt hay dời. Vắng thì giữ nguyên. */
    readonly settle?: (
        kind: DrawingKind,
        anchors: readonly DrawingAnchor[],
        style: Partial<DrawingStyle>,
    ) => DrawingAnchor[];
    /**
     * Thứ hình mới chép từ biểu đồ, chỉ lúc tạo. Null: giữ nguyên hình; không có nến nào: từ chối.
     */
    readonly capture?: (
        kind: DrawingKind,
        anchors: readonly DrawingAnchor[],
    ) => { readonly anchors: DrawingAnchor[]; readonly pattern: PatternBar[] } | null;
    /**
     * Neo có tạo thành hình hợp lệ không. Tạo sai thì từ chối và vẫn cầm công cụ; dời hay sửa sai
     * thì trả về chỗ cũ. Vắng: nhận hết.
     */
    readonly accepts?: (kind: DrawingKind, anchors: readonly DrawingAnchor[]) => boolean;
    /** Đọc ở mỗi cử chỉ, vì ngón tay cần vùng rộng hơn chuột. Mặc định theo chuột. */
    readonly tolerance?: () => HitTolerance;
    /** Đọc lúc hình được ghi. Vắng: mọi nơi. */
    readonly scope?: () => Pick<Drawing, 'symbols' | 'timeframes'>;
    /**
     * Các hình bấm trúng được; hình đang không hiện không được tính. Mặc định: mọi hình trong
     * store.
     */
    readonly drawings?: () => readonly Drawing[];
}

/** `ctrl` là Ctrl, hay Cmd trên Mac. */
export interface PointerKeys {
    readonly shift?: boolean;
    readonly ctrl?: boolean;
}

type KeyedPoint = Point & PointerKeys;

export interface Placement {
    readonly x: number;
    readonly y: number;
    readonly time: number;
    readonly price: number;
}

export interface DrawingPreview {
    readonly kind: DrawingKind;
    readonly anchors: readonly DrawingAnchor[];
}

type Gesture =
    | { readonly mode: 'idle' }
    | {
          readonly mode: 'creating';
          readonly anchors: DrawingAnchor[];
          readonly startedAt: Point;
          /** Điểm lấy mẫu sau cùng, để đo khoảng cách tới điểm kế. */
          readonly lastSample?: Point;
      }
    | {
          readonly mode: 'moving';
          /** Hình đang kéo, hay bản sao mà Ctrl-kéo tạo ra. */
          drawingId: string;
          readonly handle: number | null;
          readonly origin: DrawingAnchor;
          readonly before: readonly DrawingAnchor[];
          readonly startedAt: Point;
          /**
           * Con trỏ đã đi quá ngưỡng bấm. Trước đó hình đứng yên, để cú chạm rung tay không thành
           * một lần dời.
           */
          dragging: boolean;
          /** Null: dời thường. */
          readonly cloneOf: Drawing | null;
      };

const UNBOUNDED_RECT: Rect = {
    x: 0,
    y: 0,
    width: Number.MAX_SAFE_INTEGER,
    height: Number.MAX_SAFE_INTEGER,
};

/**
 * Hai cách tạo hình: ấn-kéo-thả, và bấm từng điểm. Thả khi chưa đi quá ngưỡng bấm thì chờ điểm kế.
 * Mỗi lần kéo là một lệnh, dù có bao nhiêu lần di chuyển.
 */
export class DrawingTools {
    readonly #deps: DrawingToolsDeps;
    #active: DrawingKind | null = null;
    #stayInDrawingMode = false;
    #gesture: Gesture = { mode: 'idle' };
    #preview: DrawingPreview | null = null;
    #placement: Placement | null = null;

    constructor(deps: DrawingToolsDeps) {
        this.#deps = deps;
    }

    activate(kind: DrawingKind): void {
        // Đổi công cụ thì bỏ hình đang vẽ dở.
        this.#reset();
        this.#active = kind;
    }

    active(): DrawingKind | null {
        return this.#active;
    }

    /** Vẫn cầm công cụ sau khi ghi một hình. */
    setStayInDrawingMode(on: boolean): void {
        this.#stayInDrawingMode = on;
    }

    stayInDrawingMode(): boolean {
        return this.#stayInDrawingMode;
    }

    preview(): DrawingPreview | null {
        return this.#preview;
    }

    /** Neo đang đặt hay kéo; null khi không có. */
    placement(): Placement | null {
        return this.#placement;
    }

    cancel(): void {
        this.abortGesture();
        this.#reset();
    }

    /**
     * Bỏ cử chỉ dở (trình duyệt huỷ con trỏ, hay ngón tay thứ hai chuyển thành chụm), vẫn cầm công
     * cụ. Hình đang kéo về chỗ cũ, vì các vị trí giữa chừng không nằm trong lịch sử.
     */
    abortGesture(): void {
        const gesture = this.#gesture;
        const store = this.#deps.store;
        if (gesture.mode === 'moving' && store.get(gesture.drawingId) !== undefined) {
            // Bản sao dở thì xoá, hình gốc đã dời thì trả về.
            if (gesture.cloneOf !== null && gesture.drawingId !== gesture.cloneOf.id) {
                store.remove(gesture.drawingId);
                const source = gesture.cloneOf.id;
                store.select(store.get(source) === undefined ? null : source);
            } else {
                store.update(gesture.drawingId, { anchors: gesture.before });
            }
        }
        this.#gesture = { mode: 'idle' };
        this.#preview = null;
        this.#placement = null;
    }

    pointerDown(point: KeyedPoint): void {
        if (this.#active !== null) {
            const needed = anchorCountFor(this.#active);
            const gesture = this.#gesture;

            if (gesture.mode === 'creating') {
                if (this.#finishesPath(this.#active, gesture, point)) return;
                const anchor = this.#toAnchor(point, gesture.anchors.at(-1));
                // Chỉ ghi khi đủ số neo của loại hình.
                this.#addAnchor(this.#active, gesture, anchor, point, needed);
                return;
            }

            const anchor = this.#toAnchor(point);
            this.#gesture = { mode: 'creating', anchors: [anchor], startedAt: point };
            this.#preview = needed === 1 ? { kind: this.#active, anchors: [anchor] } : null;
            return;
        }

        this.#beginEdit(point, this.#toAnchor(point));
    }

    pointerMove(point: KeyedPoint): void {
        const gesture = this.#gesture;

        if (gesture.mode === 'creating' && this.#active !== null) {
            if (isStrokeKind(this.#active)) {
                this.#sampleFreehand(this.#active, gesture, this.#toAnchor(point), point);
                return;
            }
            const anchor = this.#toAnchor(point, gesture.anchors.at(-1));
            this.#preview = { kind: this.#active, anchors: [...gesture.anchors, anchor] };
            this.#place(anchor);
            return;
        }

        if (gesture.mode === 'moving') {
            if (!gesture.dragging && distance(point, gesture.startedAt) < this.#slop()) return;
            if (this.#dropIfGone(gesture)) return;
            if (!gesture.dragging && gesture.cloneOf !== null) this.#makeClone(gesture);
            gesture.dragging = true;
            const anchor = this.#toAnchor(point, this.#neighbour(gesture));
            this.#applyMove(gesture, anchor);
            if (gesture.handle !== null) this.#place(anchor);
        }
    }

    pointerUp(point: KeyedPoint): void {
        const gesture = this.#gesture;
        this.#placement = null;

        if (gesture.mode === 'creating' && this.#active !== null) {
            if (isStrokeKind(this.#active)) {
                this.#finishFreehand(this.#active, gesture, this.#toAnchor(point), point);
                return;
            }
            const anchor = this.#toAnchor(point, gesture.anchors.at(-1));

            const needed = anchorCountFor(this.#active);

            if (needed === 1) {
                this.#commitCreate([gesture.anchors[0]!]);
                return;
            }

            // Thả gần chỗ ấn là bấm: chờ điểm kế.
            if (distance(point, gesture.startedAt) < this.#slop()) return;

            this.#addAnchor(this.#active, gesture, anchor, point, needed);
            return;
        }

        if (gesture.mode === 'moving') {
            if (this.#dropIfGone(gesture)) return;
            const dragged = gesture.dragging || distance(point, gesture.startedAt) >= this.#slop();
            if (dragged && !gesture.dragging && gesture.cloneOf !== null) this.#makeClone(gesture);
            this.#commitMove(
                gesture,
                dragged ? this.#toAnchor(point, this.#neighbour(gesture)) : null,
            );
            return;
        }

        if (gesture.mode === 'idle' && this.#active === null) {
            // Bấm chỗ trống thì bỏ chọn.
            this.#selectAt(point);
        }
    }

    /** Chỉ hàm này kết thúc hình có số neo tự do. */
    finishCreate(): boolean {
        const gesture = this.#gesture;
        if (gesture.mode !== 'creating' || this.#active === null) return false;
        if (!isVariableAnchorKind(this.#active)) return false;
        if (gesture.anchors.length < anchorCountFor(this.#active)) return false;

        this.#commitCreate(gesture.anchors);
        return true;
    }

    /** Bỏ qua hình khoá; cả nhóm là một bước hoàn tác. */
    deleteSelected(): void {
        const store = this.#deps.store;
        const selected = store.selectedId();
        const ids =
            store.selectedIds().length > 0
                ? store.selectedIds()
                : selected === null
                  ? []
                  : [selected];
        const snapshots: Drawing[] = ids
            .map((id) => store.get(id))
            .filter((drawing): drawing is Drawing => drawing !== undefined && !drawing.locked)
            .map((drawing) => ({ ...drawing, anchors: [...drawing.anchors] }));
        if (snapshots.length === 0) return;

        this.#deps.commands.execute({
            label: snapshots.length === 1 ? 'delete drawing' : 'delete drawings',
            do: () => {
                for (const snapshot of snapshots) store.remove(snapshot.id);
            },
            undo: () => {
                store.restore([...store.all(), ...snapshots]);
                // Trả lại cả lựa chọn, không chỉ hình.
                store.select(snapshots[0]!.id);
                for (const snapshot of snapshots.slice(1)) store.addToSelection(snapshot.id);
            },
        });
    }

    /**
     * Đang giữ Shift và có điểm gốc thì ép góc 0, 45, 90 độ trên màn hình, và không hút nam châm.
     */
    #toAnchor(point: KeyedPoint, from?: DrawingAnchor): DrawingAnchor {
        const projection = this.#deps.projection();
        if (point.shift === true && from !== undefined) {
            const origin = { x: projection.timeToX(from.time), y: projection.priceToY(from.price) };
            const snapped = constrainAngle(origin, point);
            return { time: projection.xToTime(snapped.x), price: projection.yToPrice(snapped.y) };
        }
        const raw = { time: projection.xToTime(point.x), price: projection.yToPrice(point.y) };
        return this.#deps.snap?.(raw) ?? raw;
    }

    #place(anchor: DrawingAnchor): void {
        const projection = this.#deps.projection();
        this.#placement = {
            x: projection.timeToX(anchor.time),
            y: projection.priceToY(anchor.price),
            time: anchor.time,
            price: anchor.price,
        };
    }

    /** Điểm gốc để đo góc của tay nắm đang kéo: neo liền trước, hoặc neo sau khi là neo đầu. */
    #neighbour(gesture: Extract<Gesture, { mode: 'moving' }>): DrawingAnchor | undefined {
        if (gesture.handle === null) return undefined;
        return gesture.before[gesture.handle === 0 ? 1 : gesture.handle - 1];
    }

    /**
     * Ấn vào điểm cuối là kết thúc (cũng là cú thứ hai của bấm đúp). Mới có một điểm thì bỏ qua,
     * không thêm điểm trùng.
     */
    #finishesPath(
        kind: DrawingKind,
        gesture: Extract<Gesture, { mode: 'creating' }>,
        point: Point,
    ): boolean {
        if (!isVariableAnchorKind(kind) || isStrokeKind(kind)) return false;
        const last = gesture.anchors.at(-1);
        if (last === undefined) return false;
        const projection = this.#deps.projection();
        const at = { x: projection.timeToX(last.time), y: projection.priceToY(last.price) };
        const reach = (this.#deps.tolerance?.() ?? MOUSE_TOLERANCE).handle;
        if (distance(point, at) > reach) return false;
        if (gesture.anchors.length >= anchorCountFor(kind)) this.#commitCreate(gesture.anchors);
        return true;
    }

    #hittable(): readonly Drawing[] {
        return this.#deps.drawings?.() ?? this.#deps.store.all();
    }

    /** Của ngón tay gấp đôi chuột. */
    #slop(): number {
        return (this.#deps.tolerance?.() ?? MOUSE_TOLERANCE).slop;
    }

    #rect(): Rect {
        return this.#deps.rect?.() ?? UNBOUNDED_RECT;
    }

    /** Loại có số neo cố định thì ghi khi đủ; loại tự do chỉ kết thúc qua `finishCreate`. */
    #addAnchor(
        kind: DrawingKind,
        gesture: Extract<Gesture, { mode: 'creating' }>,
        anchor: DrawingAnchor,
        point: Point,
        needed: number,
    ): void {
        const anchors = [...gesture.anchors, anchor];

        if (anchors.length >= needed && !isVariableAnchorKind(kind)) {
            this.#commitCreate(anchors);
            return;
        }

        this.#gesture = { mode: 'creating', anchors, startedAt: point };
        this.#preview = { kind, anchors: [...anchors, anchor] };
    }

    /** Lấy mẫu theo khoảng cách, không theo mỗi `pointermove`. */
    #sampleFreehand(
        kind: DrawingKind,
        gesture: Extract<Gesture, { mode: 'creating' }>,
        anchor: DrawingAnchor,
        point: Point,
    ): void {
        const last = gesture.lastSample ?? gesture.startedAt;

        if (distance(point, last) < FREEHAND_SAMPLE_DISTANCE) {
            this.#preview = { kind, anchors: [...gesture.anchors, anchor] };
            return;
        }

        const anchors = [...gesture.anchors, anchor];
        this.#gesture = {
            mode: 'creating',
            anchors,
            startedAt: gesture.startedAt,
            lastSample: point,
        };
        this.#preview = { kind, anchors };
    }

    /** Chạm mà không kéo thì không phải nét, bỏ. */
    #finishFreehand(
        kind: DrawingKind,
        gesture: Extract<Gesture, { mode: 'creating' }>,
        anchor: DrawingAnchor,
        point: Point,
    ): void {
        const last = gesture.lastSample ?? gesture.startedAt;
        const anchors =
            distance(point, last) < FREEHAND_SAMPLE_DISTANCE
                ? gesture.anchors
                : [...gesture.anchors, anchor];

        if (anchors.length < anchorCountFor(kind)) {
            // Vẫn cầm công cụ sau cú chạm nhầm.
            this.#gesture = { mode: 'idle' };
            this.#preview = null;
            return;
        }

        this.#commitCreate(anchors);
    }

    #commitCreate(placed: readonly DrawingAnchor[]): void {
        const kind = this.#active;
        if (kind === null) return;
        const style = this.#deps.style?.(kind) ?? {};
        const captured = this.#deps.capture?.(kind, placed) ?? null;
        const anchors = captured?.anchors ?? this.#deps.settle?.(kind, placed, style) ?? placed;
        // Không hợp lệ thì không ghi gì và vẫn cầm công cụ.
        if (captured?.pattern.length === 0 || this.#deps.accepts?.(kind, anchors) === false) {
            this.#gesture = { mode: 'idle' };
            this.#preview = null;
            this.#placement = null;
            return;
        }

        // Đặt lại trước khi chạy lệnh: chạy lệnh báo ngay cho người nghe, và `active()` lúc ấy phải
        // đã đúng.
        this.#reset();
        if (this.#stayInDrawingMode) this.#active = kind;

        const store = this.#deps.store;
        const scope = this.#deps.scope?.() ?? {};
        let created: Drawing | null = null;

        this.#deps.commands.execute({
            label: `draw ${kind}`,
            do: () => {
                if (created === null) {
                    created = store.add({
                        kind,
                        anchors,
                        style,
                        ...scope,
                        ...(captured === null ? {} : { pattern: captured.pattern }),
                    });
                } else {
                    // Làm lại phải giữ đúng id cũ, vì lựa chọn và bảng thuộc tính đang trỏ tới nó.
                    store.restore([...store.all(), created]);
                }
                store.select(created.id);
            },
            undo: () => {
                if (created !== null) store.remove(created.id);
            },
            creates: () => created?.id ?? null,
        });
    }

    #beginEdit(point: KeyedPoint, anchor: DrawingAnchor): void {
        const store = this.#deps.store;
        const hit = hitTest(
            point,
            this.#hittable(),
            this.#deps.projection(),
            this.#rect(),
            this.#deps.tolerance?.(),
            this.#deps.measure,
        );

        if (hit === null) {
            this.#gesture = { mode: 'idle' };
            return;
        }

        store.select(hit.drawingId);
        const drawing = store.get(hit.drawingId)!;
        if (drawing.locked) {
            this.#gesture = { mode: 'idle' };
            return;
        }

        const clone = point.ctrl === true;
        this.#gesture = {
            mode: 'moving',
            drawingId: hit.drawingId,
            // Bản sao luôn được kéo cả hình.
            handle: clone ? null : hit.handle,
            origin: anchor,
            before: [...drawing.anchors],
            startedAt: point,
            dragging: false,
            cloneOf: clone ? drawing : null,
        };
    }

    /** Chưa phải lệnh: lúc thả mới thành một bước hoàn tác. */
    #makeClone(gesture: Extract<Gesture, { mode: 'moving' }>): void {
        const source = gesture.cloneOf!;
        const store = this.#deps.store;
        const copy = store.add({
            kind: source.kind,
            anchors: source.anchors,
            style: source.style,
            ...(source.text === undefined ? {} : { text: source.text }),
            ...(source.symbols === undefined ? {} : { symbols: source.symbols }),
            ...(source.timeframes === undefined ? {} : { timeframes: source.timeframes }),
            ...(source.pattern === undefined ? {} : { pattern: source.pattern }),
        });
        if (source.levels !== undefined) store.setLevels(copy.id, source.levels);
        store.select(copy.id);
        gesture.drawingId = copy.id;
    }

    #movedAnchors(
        gesture: Extract<Gesture, { mode: 'moving' }>,
        to: DrawingAnchor,
    ): DrawingAnchor[] {
        if (gesture.handle !== null) {
            // Kéo tay nắm chỉ dời một neo.
            return gesture.before.map((anchor, index) => (index === gesture.handle ? to : anchor));
        }

        const deltaTime = to.time - gesture.origin.time;
        const deltaPrice = to.price - gesture.origin.price;
        return gesture.before.map((anchor) => ({
            time: anchor.time + deltaTime,
            price: anchor.price + deltaPrice,
        }));
    }

    /**
     * Bỏ lần kéo khi hình (hay hình gốc, nếu chưa nhân bản) đã mất vì `replaceAll` hay hoàn tác,
     * hoặc vừa bị khoá.
     */
    #dropIfGone(gesture: Extract<Gesture, { mode: 'moving' }>): boolean {
        const drawing = this.#deps.store.get(gesture.drawingId);
        if (drawing !== undefined && !drawing.locked) return false;
        this.#gesture = { mode: 'idle' };
        return true;
    }

    #applyMove(gesture: Extract<Gesture, { mode: 'moving' }>, to: DrawingAnchor): void {
        this.#deps.store.update(gesture.drawingId, { anchors: this.#movedAnchors(gesture, to) });
    }

    /** `to` null: chỉ là bấm chọn, không sửa. */
    #commitMove(gesture: Extract<Gesture, { mode: 'moving' }>, to: DrawingAnchor | null): void {
        const store = this.#deps.store;
        const before = gesture.before;
        const id = gesture.drawingId;
        // Chắc chắn còn: `pointerUp` đã qua `#dropIfGone`.
        const drawing = store.get(id)!;
        const moved = to === null ? null : this.#movedAnchors(gesture, to);
        const settled =
            moved === null
                ? before
                : (this.#deps.settle?.(drawing.kind, moved, drawing.style) ?? moved);
        // Hình không hợp lệ sau khi sửa thì về chỗ cũ.
        const after = this.#deps.accepts?.(drawing.kind, settled) === false ? before : settled;

        this.#gesture = { mode: 'idle' };

        if (gesture.cloneOf !== null && id !== gesture.cloneOf.id) {
            this.#commitClone(gesture.cloneOf.id, id, before, after);
            return;
        }

        if (sameAnchors(before, after)) {
            // Không dời gì thì không vào lịch sử.
            store.update(id, { anchors: before });
            return;
        }

        this.#deps.commands.execute({
            label: 'move drawing',
            do: () => store.update(id, { anchors: after }),
            undo: () => store.update(id, { anchors: before }),
        });
    }

    /** Một bước hoàn tác. */
    #commitClone(
        sourceId: string,
        copyId: string,
        before: readonly DrawingAnchor[],
        after: readonly DrawingAnchor[],
    ): void {
        const store = this.#deps.store;
        // Thả về đúng chỗ cũ thì bỏ bản sao, vì nó nằm khuất trên hình gốc.
        if (sameAnchors(before, after)) {
            store.remove(copyId);
            store.select(sourceId);
            return;
        }

        let placed: Drawing | null = null;
        this.#deps.commands.execute({
            label: 'clone drawing',
            do: () => {
                if (placed === null) placed = store.update(copyId, { anchors: after });
                else store.restore([...store.all(), placed]);
                store.select(copyId);
            },
            undo: () => {
                store.remove(copyId);
                // Hình gốc có thể đã bị xoá sau khi nhân bản.
                store.select(store.get(sourceId) === undefined ? null : sourceId);
            },
        });
    }

    #selectAt(point: Point): void {
        const store = this.#deps.store;
        const hit = hitTest(
            point,
            this.#hittable(),
            this.#deps.projection(),
            this.#rect(),
            this.#deps.tolerance?.(),
            this.#deps.measure,
        );
        store.select(hit?.drawingId ?? null);
    }

    #reset(): void {
        this.#active = null;
        this.#gesture = { mode: 'idle' };
        this.#preview = null;
        this.#placement = null;
    }
}

function distance(a: Point, b: Point): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

/** tan(22,5°) và tan(67,5°): ranh giới giữa ngang, chéo và dọc. */
const FLAT_BELOW = Math.tan(Math.PI / 8);
const UPRIGHT_ABOVE = Math.tan((3 * Math.PI) / 8);

/** Tính theo px. Đường chéo giữ x của con trỏ, để vẫn kết thúc ở nến dưới con trỏ. */
export function constrainAngle(origin: Point, to: Point): Point {
    const dx = to.x - origin.x;
    const dy = to.y - origin.y;
    const slope = Math.abs(dy) / Math.max(Math.abs(dx), Number.EPSILON);
    if (slope < FLAT_BELOW) return { x: to.x, y: origin.y };
    if (slope > UPRIGHT_ABOVE) return { x: origin.x, y: to.y };
    return { x: to.x, y: origin.y + Math.sign(dy) * Math.abs(dx) };
}

function sameAnchors(a: readonly DrawingAnchor[], b: readonly DrawingAnchor[]): boolean {
    return (
        a.length === b.length &&
        a.every(
            (anchor, index) => anchor.time === b[index]!.time && anchor.price === b[index]!.price,
        )
    );
}
