import type { BarSeriesStore } from '../data/series-store.js';
import type { PaneLayout } from '../layout/pane-layout.js';
import type { LayerStack } from '../renderer/layer-stack.js';
import type { CrosshairPosition } from '../renderer/crosshair.js';
import type { PriceScale } from '../scales/price-scale.js';
import { DEFAULT_BAR_SPACING, type TimeScale } from '../scales/time-scale.js';
import type { EpochMs } from '../types.js';
import {
    DoubleTap,
    LONG_PRESS_SLOP,
    LongPress,
    Momentum,
    PinchTracker,
    pointerKind,
    SyntheticMouseFilter,
    VelocityTracker,
    type GestureTimers,
    type PinchStep,
    type PointerInfo,
    type PointerKind,
} from './gestures.js';

export type { PointerInfo, PointerKind } from './gestures.js';

export interface PointerPoint {
    readonly x: number;
    readonly y: number;
    /** Ép góc của hình về 0, 45, 90 độ. */
    readonly shift?: boolean;
    /** Ctrl hay Cmd: kéo hình thì nhân bản nó. */
    readonly ctrl?: boolean;
}

export interface PaneBinding {
    readonly id: string;
    readonly priceScale: PriceScale;
}

/** Px. */
const CLICK_SLOP = 3;

export interface PointerIntercept {
    /** True: cử chỉ này của lớp chặn, không phải của biểu đồ. */
    shouldHandle(point: PointerPoint): boolean;
    /**
     * Bấm ở chỗ lớp chặn đã từ chối. Chỉ gọi khi con trỏ không đi đâu, để kéo cuộn không làm mất
     * lựa chọn.
     */
    backgroundClick?(point: PointerPoint): void;
    /**
     * Với ngón tay thì gọi muộn, khi đã đi quá ngưỡng hay lúc nhấc: trước đó nó có thể là ngón đầu
     * của cú chụm.
     */
    down(point: PointerPoint): void;
    move(point: PointerPoint): void;
    up(point: PointerPoint): void;
    /** Người dùng bấm Escape: bỏ cả cử chỉ lẫn công cụ. */
    cancel(): void;
    /**
     * Trình duyệt huỷ con trỏ, hay ngón thứ hai chuyển thành chụm: bỏ phần đang làm, giữ công cụ.
     * Vắng thì gọi `cancel`.
     */
    abort?(): void;
    /** Trả true khi đã xử lý; phần còn lại của lần ấn bị bỏ qua cho tới khi nhấc. */
    longPress?(point: PointerPoint): boolean;
    key?(key: string): boolean;
    contextMenu?(point: PointerPoint): void;
}

export interface PaneResizer {
    /** Khung có mép trên trong tầm với; tầm này tuỳ loại con trỏ. */
    dividerAt(y: number, pointer?: PointerKind): string | null;
    moveDivider(paneId: string, deltaY: number): void;
    resetPanes(): void;
}

export interface PointerControllerDeps {
    readonly store: BarSeriesStore;
    readonly timeScale: TimeScale;
    readonly priceScale: PriceScale;
    readonly layout: PaneLayout;
    readonly layers: LayerStack;
    readonly mainPaneId: string;
    /** Vắng: chiều cao các khung cố định. */
    readonly paneResizer?: PaneResizer;
    /** Được hỏi trước ở mọi cử chỉ. */
    readonly intercept?: PointerIntercept;
    /** Khung chính đứng đầu. Đọc lúc cần, vì khung có thể thêm bớt. */
    readonly panes: () => readonly PaneBinding[];
    /** Mặc định: rAF toàn cục. */
    readonly requestFrame?: (callback: FrameRequestCallback) => number;
    readonly cancelFrame?: (handle: number) => void;
    /** Mili giây theo đồng hồ `performance.now`, cho sự kiện không ghi thời điểm. */
    readonly now?: () => number;
    /** Mặc định: hẹn giờ toàn cục. */
    readonly timers?: GestureTimers;
    /** Giá mà chữ thập hút về; null thì theo con trỏ. */
    readonly snapPrice?: (paneId: string, index: number, price: number) => number | null;
}

export interface WheelInput {
    readonly deltaX: number;
    readonly deltaY: number;
    /** `WheelEvent.deltaMode`: 0 px (mặc định), 1 dòng, 2 trang. */
    readonly deltaMode?: number;
    readonly shiftKey?: boolean;
    /** Trình duyệt báo cú chụm trên trackpad là ctrl+wheel. */
    readonly ctrlKey?: boolean;
}

export type CrosshairListener = (position: CrosshairPosition | null) => void;
export type RangeListener = () => void;
export type PointerTypeListener = (type: PointerKind) => void;
export type Unsubscribe = () => void;

type DragMode = 'pan' | 'priceScale' | 'timeScale';

/** Vùng của biểu đồ dưới một điểm. */
type Zone = 'plot' | 'priceAxis' | 'timeAxis' | 'divider';

/** Đổi delta của bánh xe thành hệ số phóng. */
const WHEEL_ZOOM_SENSITIVITY = 0.0015;

/**
 * Chụm trên trackpad có delta khoảng `-100 · ln(tỉ lệ)`: số này làm hai ngón xoè gấp đôi thì thấy
 * một nửa số nến.
 */
const PINCH_WHEEL_SENSITIVITY = 0.01;

/**
 * Hệ số log tối đa của một sự kiện ctrl+wheel. Cú chụm gồm nhiều delta nhỏ nên không chạm mức này;
 * Ctrl với chuột bánh xe thì 100 mỗi nấc, phải chặn.
 */
const MAX_PINCH_WHEEL_STEP = 0.2;

/**
 * Px mỗi dòng, cho bánh xe đếm theo dòng (Firefox, 3 dòng mỗi nấc), để một nấc bằng khoảng 100px
 * như Chrome.
 */
const WHEEL_LINE_PX = 32;

/** Đổi quãng kéo dọc trên trục giá thành hệ số co giãn. */
const PRICE_DRAG_SENSITIVITY = 0.005;

/** Nhỏ hơn trục giá, vì trục thời gian dài hơn nên mỗi lần kéo nhiều px hơn. */
const TIME_DRAG_SENSITIVITY = 0.004;

const MOUSE: PointerInfo = { id: 1, type: 'mouse' };

/** Mỗi lúc chỉ có một cử chỉ: ngón thứ hai chuyển cử chỉ một ngón thành chụm. */
type Gesture =
    | { readonly kind: 'idle' }
    /** Của lớp chặn. `delivered`: đã báo `down` cho nó (chuột báo ngay, ngón tay báo sau). */
    | {
          readonly kind: 'intercept';
          readonly pointer: PointerInfo;
          readonly pressedAt: PointerPoint;
          last: PointerPoint;
          delivered: boolean;
      }
    | {
          readonly kind: 'resize';
          readonly pointer: PointerInfo;
          readonly paneId: string;
          readonly pressedAt: PointerPoint;
          last: PointerPoint;
      }
    | {
          readonly kind: 'drag';
          readonly pointer: PointerInfo;
          readonly mode: DragMode;
          readonly zone: Zone;
          /** Khung nơi bắt đầu kéo: thang của nó là thang được dời. */
          readonly paneId: string;
          /** Để phân biệt bấm với kéo. */
          readonly pressedAt: PointerPoint;
          last: PointerPoint;
          travelled: boolean;
      }
    /** Đã giữ ngón: di chuyển là dời chữ thập. */
    | { readonly kind: 'crosshair'; readonly pointer: PointerInfo }
    /** Đã dùng xong (mở menu, đặt lại trục): bỏ qua cho tới khi nhấc. */
    | { readonly kind: 'held'; readonly pointer: PointerInfo }
    /** `ignored` khi hai ngón đặt trên trục. */
    | { readonly kind: 'pinch'; readonly ignored: boolean };

const IDLE: Gesture = { kind: 'idle' };

/**
 * Ghim theo thời điểm của nến và giá, không theo px hay chỉ số, vì cả hai đổi khi cuộn hoặc nối
 * thêm lịch sử.
 */
interface Pin {
    /** Null khi thả ở sau nến mới nhất. */
    readonly time: EpochMs | null;
    /**
     * Khi không có thời điểm: số nến sau nến mới nhất. Theo nến chứ không theo px, để cuộn theo
     * biểu đồ.
     */
    readonly beyond: number;
    readonly paneId: string;
    readonly price: number;
}

// Qua globalThis vì lint cấm gọi thẳng các hàm khung hình.
const defaultRequestFrame = (callback: FrameRequestCallback): number =>
    globalThis.requestAnimationFrame(callback);
const defaultCancelFrame = (handle: number): void => {
    globalThis.cancelAnimationFrame(handle);
};
const defaultNow = (): number => globalThis.performance?.now() ?? Date.now();

/**
 * Style đặt lên phần tử chứa trong lúc gắn. `touch-action: none` để trình duyệt không chiếm lần kéo
 * thành cuộn trang rồi huỷ con trỏ.
 */
const HOST_STYLES: readonly (readonly [string, string])[] = [
    ['touch-action', 'none'],
    // Giữ ngón không được bôi đen chữ hay mở menu của iOS.
    ['user-select', 'none'],
    ['-webkit-user-select', 'none'],
    ['-webkit-touch-callout', 'none'],
];

/**
 * Mọi hàm xử lý nhận object thường nên test không cần DOM; `attach()` chỉ nối chúng vào sự kiện.
 * Bút được coi như chuột. Rê chuột là đường nóng: chỉ tra nến theo chỉ số, không duyệt chuỗi.
 */
export class PointerController {
    readonly #target: HTMLElement;
    readonly #deps: PointerControllerDeps;
    readonly #crosshairListeners = new Set<CrosshairListener>();
    readonly #pinListeners = new Set<CrosshairListener>();
    readonly #rangeListeners = new Set<RangeListener>();
    readonly #typeListeners = new Set<PointerTypeListener>();
    readonly #now: () => number;
    readonly #touches = new PinchTracker();
    readonly #longPress: LongPress;
    readonly #velocity = new VelocityTracker();
    readonly #momentum: Momentum;
    readonly #synthetic = new SyntheticMouseFilter();
    readonly #doubleTap = new DoubleTap();
    #listeners: Array<[string, EventListener]> = [];
    #savedStyles: Array<[string, string]> = [];
    #crosshair: CrosshairPosition | null = null;
    /** Null khi không ghim. */
    #pinned: Pin | null = null;
    #gesture: Gesture = IDLE;
    #pointerType: PointerKind = 'mouse';
    /** Đang dời khung nhìn do đà trượt, để đà không tự dừng chính nó. */
    #gliding = false;
    /** Null khi không ở trên vạch chia. */
    #cursorBeforeDivider: string | null = null;
    #attached = false;

    constructor(target: HTMLElement, deps: PointerControllerDeps) {
        this.#target = target;
        this.#deps = deps;
        this.#now = deps.now ?? defaultNow;
        this.#longPress = new LongPress(deps.timers);
        this.#momentum = new Momentum(
            deps.requestFrame ?? defaultRequestFrame,
            deps.cancelFrame ?? defaultCancelFrame,
        );
        // Khung nhìn bị thứ khác dời thì dừng đà; nến đánh số lại hay đổi bề rộng thì không.
        deps.timeScale.onChange((cause) => {
            if (cause === 'view' && !this.#gliding) this.#momentum.stop();
        });
    }

    attach(): void {
        if (this.#attached) return;
        this.#attached = true;

        const style = this.#target.style;
        this.#savedStyles = HOST_STYLES.map(([name]) => [name, style.getPropertyValue(name)]);
        for (const [name, value] of HOST_STYLES) style.setProperty(name, value);

        const add = (
            type: string,
            handler: EventListener,
            options?: AddEventListenerOptions,
        ): void => {
            this.#target.addEventListener(type, handler, options);
            this.#listeners.push([type, handler]);
        };

        add('pointerdown', (event) => {
            const pointer = event as PointerEvent;
            const info = infoOf(pointer);
            // Nút phụ đi qua sự kiện menu riêng.
            if (info.type !== 'touch' && pointer.button > 0) return;
            // Giữ con trỏ để kéo ra ngoài biểu đồ vẫn tiếp tục.
            try {
                this.#target.setPointerCapture?.(pointer.pointerId);
            } catch {
                // Trình duyệt đã nhả con trỏ này.
            }
            this.handlePointerDown(toPoint(pointer, this.#target), info);
        });
        add('pointermove', (event) => {
            const pointer = event as PointerEvent;
            this.handlePointerMove(toPoint(pointer, this.#target), infoOf(pointer));
        });
        add('pointerup', (event) => {
            const pointer = event as PointerEvent;
            this.handlePointerUp(toPoint(pointer, this.#target), infoOf(pointer));
        });
        add('pointercancel', (event) => {
            this.handlePointerCancel(infoOf(event as PointerEvent));
        });
        // Mất quyền giữ con trỏ mà không có sự kiện nhấc thì coi như bị huỷ. Sau lần nhấc bình
        // thường sự kiện này cũng tới, lúc ấy không còn gì để kết thúc.
        add('lostpointercapture', (event) => {
            this.handlePointerCancel(infoOf(event as PointerEvent));
        });
        // `touch-action` chặn cuộn, nhưng trình duyệt vẫn nhận ra cú vuốt và nuốt cú chạm kế tiếp
        // như lệnh dừng cuộn. Huỷ `touchmove` thì không; sự kiện con trỏ không bị ảnh hưởng.
        add(
            'touchmove',
            (event) => {
                if (event.cancelable) event.preventDefault();
            },
            { passive: false },
        );
        add('pointerleave', (event) => {
            this.handlePointerLeave(infoOf(event as PointerEvent));
        });
        add('dblclick', (event) => {
            this.handleDoubleClick(toPoint(event as MouseEvent, this.#target));
        });
        add(
            'wheel',
            (event) => {
                const wheel = event as WheelEvent;
                // Chặn trang cuộn, hay cả trang bị phóng khi chụm trackpad.
                wheel.preventDefault();
                this.handleWheel(toPoint(wheel, this.#target), {
                    deltaX: wheel.deltaX,
                    deltaY: wheel.deltaY,
                    deltaMode: wheel.deltaMode,
                    shiftKey: wheel.shiftKey,
                    ctrlKey: wheel.ctrlKey,
                });
            },
            { passive: false },
        );
        add(
            'contextmenu',
            (event) => {
                // Chặn menu của trình duyệt; trên màn hình cảm ứng, giữ ngón cũng mở nó.
                event.preventDefault();
                this.handleContextMenu(toPoint(event as MouseEvent, this.#target));
            },
            { passive: false },
        );
        add('keydown', (event) => {
            this.handleKeyDown((event as KeyboardEvent).key);
        });
    }

    detach(): void {
        for (const [type, handler] of this.#listeners) {
            this.#target.removeEventListener(type, handler);
        }
        this.#listeners = [];
        if (this.#attached) {
            for (const [name, value] of this.#savedStyles) {
                this.#target.style.setProperty(name, value);
            }
        }
        this.#savedStyles = [];
        this.#momentum.stop();
        this.#longPress.cancel();
        this.#attached = false;
    }

    crosshair(): CrosshairPosition | null {
        return this.#crosshair;
    }

    /** Null khi không ghim. */
    pinnedCrosshair(): CrosshairPosition | null {
        return this.#pinned === null ? null : this.#crosshair;
    }

    pointerType(): PointerKind {
        return this.#pointerType;
    }

    /** Cho host có điều khiển sắp dời khung nhìn. */
    stopMomentum(): void {
        this.#momentum.stop();
    }

    /** Cho host đưa khung nhìn về chỗ khác: ghim cũ sẽ chỉ vào nến không còn đang xem. */
    clearPin(): void {
        if (this.#pinned === null) return;
        this.#clearCrosshair();
    }

    onCrosshairMove(listener: CrosshairListener): Unsubscribe {
        this.#crosshairListeners.add(listener);
        return () => this.#crosshairListeners.delete(listener);
    }

    /**
     * Gọi khi ghim, khi chữ thập ghim được vẽ ở chỗ khác (cuộn, đổi cỡ), và với null khi bỏ ghim.
     */
    onCrosshairPin(listener: CrosshairListener): Unsubscribe {
        this.#pinListeners.add(listener);
        return () => this.#pinListeners.delete(listener);
    }

    onRangeChange(listener: RangeListener): Unsubscribe {
        this.#rangeListeners.add(listener);
        return () => this.#rangeListeners.delete(listener);
    }

    onPointerTypeChange(listener: PointerTypeListener): Unsubscribe {
        this.#typeListeners.add(listener);
        return () => this.#typeListeners.delete(listener);
    }

    /**
     * Đặt lại chữ thập ghim theo nến và giá của nó. Biểu đồ gọi khi vẽ lớp trên, để đường, nhãn và
     * chú giải cùng một nến.
     */
    reprojectPin(): void {
        const pin = this.#pinned;
        const current = this.#crosshair;
        if (pin === null || current === null) return;

        const { store, timeScale, layout, mainPaneId } = this.#deps;
        const index =
            pin.time === null ? store.length - 1 + pin.beyond : store.indexOfTime(pin.time);
        const binding = this.#deps.panes().find((pane) => pane.id === pin.paneId);
        // Nến hay khung đã mất: bỏ ghim.
        if ((pin.time !== null && store.at(index)?.time !== pin.time) || binding === undefined) {
            this.#clearCrosshair();
            return;
        }

        const main = layout.paneRect(mainPaneId);
        const pane = layout.paneRect(binding.id);
        const x = main.x + timeScale.indexToX(index);
        const y = pane.y + binding.priceScale.priceToY(pin.price);
        if (index === current.index && x === current.x && y === current.y) return;

        const next: CrosshairPosition = { ...current, index, x, y };
        this.#crosshair = next;
        this.#deps.layers.markDirty('overlay');
        for (const listener of this.#crosshairListeners) listener(next);
        for (const listener of this.#pinListeners) listener(next);
    }

    handlePointerDown(point: PointerPoint, info: PointerInfo = MOUSE): void {
        const now = info.time ?? this.#now();
        if (info.type === 'mouse' && this.#synthetic.isSynthetic(now)) return;
        this.#setPointerType(info.type);
        // Lần ấn mới dừng đà trượt.
        this.#momentum.stop();

        if (info.type === 'touch') {
            // Ngón chính chạm mà còn ngón cũ: đã lỡ sự kiện nhấc, giữ chúng thì ngón này thành ngón
            // thứ hai của cú chụm.
            if (info.primary === true && this.#touches.size() > 0) this.#forgetLostTouches();
            this.#synthetic.touchDown();
            if (this.#touches.add(info.id, point)) {
                this.#beginPinch();
                return;
            }
            // Từ ngón thứ ba thì bỏ qua.
            if (this.#touches.size() > 1) return;
        } else if (this.#gesture.kind !== 'idle' && this.#ownedBy(info.type)) {
            // Chuột chỉ có một con trỏ: cử chỉ cũ còn mở nghĩa là đã lỡ sự kiện nhả.
            this.#endGesture();
        }

        // Ngón tay đang thao tác thì chuột chỉ rê.
        if (this.#gesture.kind !== 'idle') return;
        this.#beginSingle(point, info, now);
    }

    handlePointerMove(point: PointerPoint, info: PointerInfo = MOUSE): void {
        const now = info.time ?? this.#now();
        if (info.type === 'touch') {
            const step = this.#touches.move(info.id, point);
            if (this.#gesture.kind === 'pinch') {
                if (step !== null && !this.#gesture.ignored) this.#applyPinch(step);
                return;
            }
        } else if (info.type === 'mouse' && this.#synthetic.isSynthetic(now)) {
            return;
        } else if (this.#gesture.kind === 'idle') {
            // Chuột quay lại thì trả về vùng bấm hẹp.
            this.#setPointerType(info.type);
        }

        const gesture = this.#gesture;
        if (gesture.kind === 'idle' || gesture.kind === 'pinch') {
            // Ngón tay không chạm thì không có vị trí; chuột thì vẫn rê.
            if (info.type !== 'touch') {
                this.#showDividerCursor(
                    this.#deps.paneResizer?.dividerAt(point.y, info.type) != null,
                );
                this.#updateCrosshair(point);
            }
            return;
        }
        if (!samePointer(gesture.pointer, info)) return;

        switch (gesture.kind) {
            case 'intercept':
                this.#longPress.move(point);
                gesture.last = point;
                if (!gesture.delivered) {
                    // Chưa đi quá ngưỡng thì chưa báo công cụ: có thể là chạm hay ngón đầu của cú
                    // chụm.
                    if (!travelled(gesture.pressedAt, point, info.type)) return;
                    gesture.delivered = true;
                    this.#deps.intercept?.down(gesture.pressedAt);
                }
                this.#deps.intercept?.move(point);
                if (info.type !== 'touch') this.#updateCrosshair(point);
                return;

            case 'resize':
                this.#deps.paneResizer?.moveDivider(gesture.paneId, point.y - gesture.last.y);
                gesture.last = point;
                if (info.type !== 'touch') this.#updateCrosshair(point);
                return;

            case 'crosshair':
                this.#updateCrosshair(point);
                return;

            case 'held':
                return;

            case 'drag':
                this.#longPress.move(point);
                if (!gesture.travelled && travelled(gesture.pressedAt, point, info.type)) {
                    gesture.travelled = true;
                    // Cuộn thì bỏ chữ thập ghim.
                    if (info.type === 'touch') this.#clearCrosshair();
                }
                this.#applyDrag(gesture, point);
                gesture.last = point;
                if (info.type === 'touch') this.#velocity.add(point, now);
                else this.#updateCrosshair(point);
                return;
        }
    }

    handlePointerUp(point?: PointerPoint, info: PointerInfo = MOUSE): void {
        const now = info.time ?? this.#now();
        if (info.type === 'touch') {
            if (!this.#touches.has(info.id)) return;
            this.#touches.remove(info.id);
            this.#synthetic.touchUp(now);
            if (this.#gesture.kind === 'pinch') {
                this.#afterPinch(now);
                return;
            }
        } else if (info.type === 'mouse' && this.#synthetic.isSynthetic(now)) {
            return;
        }

        const gesture = this.#gesture;
        if (gesture.kind === 'idle' || gesture.kind === 'pinch') return;
        if (!samePointer(gesture.pointer, info)) return;
        this.#longPress.cancel();
        this.#gesture = IDLE;

        switch (gesture.kind) {
            case 'intercept':
                if (point === undefined) return;
                // Ngón tay không đi đâu là chạm: báo bù `down` cho công cụ.
                if (!gesture.delivered) this.#deps.intercept?.down(gesture.pressedAt);
                this.#deps.intercept?.up(point);
                return;

            case 'crosshair':
                // Nhấc thì ghim chữ thập tại chỗ.
                this.#pin();
                return;

            case 'drag':
                if (!gesture.travelled) {
                    // Chạm chỗ trống: bỏ ghim và bỏ chọn.
                    if (info.type === 'touch') {
                        this.#clearCrosshair();
                        if (gesture.zone !== 'plot')
                            this.#doubleTap.record(gesture.pressedAt, gesture.zone, now);
                    }
                    if (point !== undefined) this.#deps.intercept?.backgroundClick?.(point);
                } else if (info.type === 'touch' && gesture.mode === 'pan') {
                    this.#glide(now);
                }
                return;

            case 'resize':
                // Chạm vạch chia có thể là lần đầu của chạm đúp, không phải bấm vào nền.
                if (
                    info.type === 'touch' &&
                    !travelled(gesture.pressedAt, point ?? gesture.last, 'touch')
                ) {
                    this.#doubleTap.record(gesture.pressedAt, 'divider', now);
                }
                return;

            case 'held':
                return;
        }
    }

    /** Như nhấc, nhưng hình đang vẽ bị bỏ và không trượt tiếp. */
    handlePointerCancel(info: PointerInfo = MOUSE): void {
        const now = info.time ?? this.#now();
        if (info.type === 'touch') {
            if (!this.#touches.has(info.id)) return;
            this.#touches.remove(info.id);
            this.#synthetic.touchUp(now);
            if (this.#gesture.kind === 'pinch') {
                this.#afterPinch(now);
                return;
            }
        }

        const gesture = this.#gesture;
        if (gesture.kind === 'idle' || gesture.kind === 'pinch') return;
        if (!samePointer(gesture.pointer, info)) return;
        if (gesture.kind === 'crosshair') {
            this.#longPress.cancel();
            this.#gesture = IDLE;
            this.#pin();
            return;
        }
        this.#endGesture();
    }

    handleContextMenu(point: PointerPoint): void {
        // Trình duyệt sinh sự kiện này khi giữ ngón; phần giữ ngón đã xử lý.
        if (this.#synthetic.isSynthetic(this.#now())) return;

        // Bỏ cử chỉ dở trước khi mở menu.
        this.#endGesture();
        this.#deps.intercept?.contextMenu?.(point);
    }

    /**
     * Theo vùng: trục giá về tự co, trục thời gian về khoảng cách mặc định, vạch chia về chiều cao
     * gốc. Vùng vẽ thì không làm gì.
     */
    handleDoubleClick(point: PointerPoint): void {
        // Trình duyệt sinh thêm sự kiện này sau hai lần chạm đã xử lý.
        if (this.#synthetic.isSynthetic(this.#now())) return;
        this.#resetZone(this.#zoneAt(point, 'mouse'), point);
    }

    /**
     * Chuột không kéo thì bỏ chữ thập. Đang kéo thì con trỏ còn được giữ; ngón tay rời đi chỉ là
     * nhấc.
     */
    handlePointerLeave(info: PointerInfo = MOUSE): void {
        if (info.type === 'touch') return;
        const gesture = this.#gesture;
        if (gesture.kind !== 'idle') {
            // Đã ra ngoài thì nhả ở đâu cũng không phải bấm.
            if (gesture.kind === 'drag') gesture.travelled = true;
            return;
        }
        this.#showDividerCursor(false);
        this.#clearCrosshair();
    }

    handleKeyDown(key: string): void {
        if (this.#deps.intercept?.key?.(key) === true) return;

        if (key === 'Escape') {
            if (this.#gesture.kind === 'intercept') this.#gesture = IDLE;
            this.#deps.intercept?.cancel();
            this.#clearCrosshair();
        }
    }

    /**
     * Bánh xe dọc phóng quanh con trỏ; vuốt ngang, hay giữ Shift, thì cuộn; ctrl+wheel là cú chụm
     * trackpad.
     */
    handleWheel(point: PointerPoint, wheel: WheelInput): void {
        this.#momentum.stop();
        const { timeScale, layout, mainPaneId } = this.#deps;
        const pane = layout.paneRect(mainPaneId);

        // Đổi dòng và trang thành px.
        const unit =
            wheel.deltaMode === 1
                ? WHEEL_LINE_PX
                : wheel.deltaMode === 2
                  ? Math.max(1, pane.height)
                  : 1;
        const dx = wheel.deltaX * unit;
        const dy = wheel.deltaY * unit;

        if (wheel.shiftKey === true || Math.abs(dx) > Math.abs(dy)) {
            // Shift đổi bánh xe dọc thành ngang; một số trình duyệt đã tự đổi sang `deltaX`.
            const amount = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
            if (amount === 0) return;
            timeScale.pan(amount);
        } else {
            if (dy === 0) return;
            const exponent =
                wheel.ctrlKey === true
                    ? Math.max(
                          -MAX_PINCH_WHEEL_STEP,
                          Math.min(MAX_PINCH_WHEEL_STEP, dy * PINCH_WHEEL_SENSITIVITY),
                      )
                    : dy * WHEEL_ZOOM_SENSITIVITY;
            // Đang ở nến mới nhất thì giữ mép phải, không thì phóng quanh con trỏ.
            if (timeScale.isAtLatest(this.#deps.store.length, 1))
                timeScale.stretchBy(Math.exp(exponent));
            else timeScale.zoom(point.x - pane.x, Math.exp(exponent));
        }

        this.#invalidateContent();
        this.#emitRangeChange();
        this.#updateCrosshair(point);
    }

    #beginSingle(point: PointerPoint, info: PointerInfo, now: number): void {
        const zone = this.#zoneAt(point, info.type);

        // Chạm đúp ở trục hay vạch chia như bấm đúp.
        if (
            info.type === 'touch' &&
            zone !== 'plot' &&
            this.#doubleTap.completes(point, zone, now)
        ) {
            this.#resetZone(zone, point);
            this.#gesture = { kind: 'held', pointer: info };
            return;
        }

        const intercept = this.#deps.intercept;
        if (intercept !== undefined && intercept.shouldHandle(point)) {
            // Ngón tay phải chờ, xem `PointerIntercept.down`.
            const delivered = info.type !== 'touch';
            this.#gesture = {
                kind: 'intercept',
                pointer: info,
                pressedAt: point,
                last: point,
                delivered,
            };
            if (delivered) intercept.down(point);
            else this.#longPress.start(point, () => this.#onInterceptLongPress());
            return;
        }

        // Vạch chia nằm trong khung nên phải xét trước.
        if (zone === 'divider') {
            const paneId = this.#deps.paneResizer?.dividerAt(point.y, info.type) ?? null;
            if (paneId !== null) {
                this.#gesture = {
                    kind: 'resize',
                    pointer: info,
                    paneId,
                    pressedAt: point,
                    last: point,
                };
                return;
            }
        }

        // Trục thời gian kéo giãn nến, trục giá co giãn giá, còn lại là cuộn.
        this.#gesture = {
            kind: 'drag',
            pointer: info,
            mode: zone === 'timeAxis' ? 'timeScale' : zone === 'priceAxis' ? 'priceScale' : 'pan',
            zone,
            // Thang của khung ngang với con trỏ, không phải của khung giá.
            paneId: this.#paneAt(point.y).id,
            pressedAt: point,
            last: point,
            travelled: false,
        };

        if (info.type === 'touch') {
            this.#velocity.reset();
            this.#velocity.add(point, now);
            // Chỉ ở vùng vẽ: trên trục không có nến để đọc.
            if (zone === 'plot') this.#longPress.start(point, () => this.#enterCrosshair());
        }
    }

    #enterCrosshair(): void {
        const gesture = this.#gesture;
        if (gesture.kind !== 'drag' || gesture.travelled) return;
        this.#gesture = { kind: 'crosshair', pointer: gesture.pointer };
        this.#updateCrosshair(gesture.last);
    }

    #onInterceptLongPress(): void {
        const gesture = this.#gesture;
        if (gesture.kind !== 'intercept') return;
        if (this.#deps.intercept?.longPress?.(gesture.last) === true) {
            this.#gesture = { kind: 'held', pointer: gesture.pointer };
        }
    }

    /** Ngón thứ hai chạm: cử chỉ đang làm chuyển thành chụm. */
    #beginPinch(): void {
        this.#longPress.cancel();
        const gesture = this.#gesture;
        // Hình vẽ dở bị bỏ. Ngón đầu chưa hề báo cho công cụ nên không có gì đã ghi.
        if (gesture.kind === 'intercept') this.#abortIntercept();
        if (gesture.kind === 'crosshair') this.#clearCrosshair();

        const midpoint = this.#touches.midpoint();
        const ignored = midpoint === null || this.#axisAt(midpoint) !== null;
        if (!ignored) this.#clearCrosshair();
        this.#gesture = { kind: 'pinch', ignored };
    }

    #applyPinch(step: PinchStep): void {
        const { timeScale, layout, mainPaneId } = this.#deps;
        const pane = layout.paneRect(mainPaneId);
        // Phóng quanh vị trí cũ rồi dời theo, để nến ở nguyên dưới ngón tay.
        timeScale.zoom(step.anchorX - pane.x, step.ratio);
        if (step.dx !== 0) timeScale.pan(-step.dx);
        this.#invalidateContent();
        this.#emitRangeChange();
    }

    #afterPinch(now: number): void {
        // Ngón thứ ba nhấc: cặp vẫn chụm.
        if (this.#touches.active()) return;

        const pinch = this.#gesture;
        const [left] = this.#touches.remaining();
        if (left === undefined) {
            this.#gesture = IDLE;
            return;
        }

        const pointer: PointerInfo = { id: left.id, type: 'touch' };
        if (pinch.kind === 'pinch' && pinch.ignored) {
            this.#gesture = { kind: 'held', pointer };
            return;
        }
        this.#gesture = {
            kind: 'drag',
            pointer,
            mode: 'pan',
            zone: 'plot',
            paneId: this.#paneAt(left.point.y).id,
            pressedAt: left.point,
            last: left.point,
            travelled: true,
        };
        this.#velocity.reset();
        this.#velocity.add(left.point, now);
    }

    #glide(now: number): void {
        const speed = this.#velocity.velocity(now).x;
        this.#momentum.start(speed, (dx) => {
            const { timeScale } = this.#deps;
            const before = timeScale.visibleLogicalRange().from;
            this.#gliding = true;
            try {
                timeScale.pan(-dx);
            } finally {
                this.#gliding = false;
            }
            // Đã chạm đầu dữ liệu thì dừng.
            if (timeScale.visibleLogicalRange().from === before) return false;
            this.#invalidateContent();
            this.#emitRangeChange();
            return true;
        });
    }

    #ownedBy(type: PointerKind): boolean {
        const gesture = this.#gesture;
        return 'pointer' in gesture && gesture.pointer.type === type;
    }

    /** Bỏ cử chỉ dở, hoàn lại hình nó đã bắt đầu. */
    #endGesture(): void {
        this.#longPress.cancel();
        const gesture = this.#gesture;
        if (gesture.kind === 'intercept' && gesture.delivered) this.#abortIntercept();
        this.#gesture = IDLE;
    }

    /** Quên các ngón không báo nhấc và việc chúng đang làm. */
    #forgetLostTouches(): void {
        this.#touches.reset();
        this.#synthetic.reset();
        if (this.#gesture.kind === 'pinch' || this.#ownedBy('touch')) this.#endGesture();
    }

    #abortIntercept(): void {
        const intercept = this.#deps.intercept;
        if (intercept?.abort !== undefined) intercept.abort();
        else intercept?.cancel();
    }

    #resetZone(zone: Zone, point: PointerPoint): void {
        switch (zone) {
            case 'divider':
                this.#deps.paneResizer?.resetPanes();
                return;
            case 'priceAxis':
                this.#paneAt(point.y).priceScale.setAutoScale(true);
                break;
            case 'timeAxis':
                this.#resetBarSpacing();
                break;
            case 'plot':
                return;
        }
        this.#invalidateContent();
        this.#emitRangeChange();
    }

    #resetBarSpacing(): void {
        const { timeScale, store } = this.#deps;
        const width = timeScale.width();
        if (width <= 0 || store.length === 0) return;
        timeScale.setVisibleLogicalRange({ from: 0, to: width / DEFAULT_BAR_SPACING });
        timeScale.scrollToLatest(store.length);
    }

    #applyDrag(gesture: Extract<Gesture, { kind: 'drag' }>, point: PointerPoint): void {
        const previous = gesture.last;
        if (gesture.mode === 'pan') {
            // Kéo sang phải là xem nến cũ hơn, nên khung nhìn đi ngược lại.
            this.#deps.timeScale.pan(-(point.x - previous.x));
            // Chỉ khi thang đã đặt tay: thang tự co sẽ khớp lại mỗi khung hình, và ngón tay rung
            // không được tắt tự co.
            const scale = this.#bindingFor(gesture.paneId).priceScale;
            if (!scale.isAutoScaled()) scale.panBy(point.y - previous.y);
        } else if (gesture.mode === 'timeScale') {
            // Kéo sang trái thì thu nhỏ, nhiều nến hơn.
            this.#deps.timeScale.stretchBy(
                Math.exp(-(point.x - previous.x) * TIME_DRAG_SENSITIVITY),
            );
        } else {
            const binding = this.#bindingFor(gesture.paneId);
            const pane = this.#deps.layout.paneRect(binding.id);
            const factor = Math.exp((point.y - previous.y) * PRICE_DRAG_SENSITIVITY);
            binding.priceScale.scaleBy(factor, previous.y - pane.y);
        }

        this.#invalidateContent();
        this.#emitRangeChange();
    }

    #updateCrosshair(point: PointerPoint): void {
        const { store, timeScale, layout, mainPaneId } = this.#deps;

        // Dời chữ thập là bỏ ghim.
        this.#unpin();

        if (store.length === 0) {
            this.#clearCrosshair();
            return;
        }

        // Chỉ số lấy từ khung chính (mọi khung chung trục ngang), giá lấy từ thang của khung dưới
        // con trỏ.
        const main = layout.paneRect(mainPaneId);
        const binding = this.#paneAt(point.y);
        const pane = layout.paneRect(binding.id);

        const index = Math.round(timeScale.xToIndex(point.x - main.x));
        const bar = store.at(index);

        const read = binding.priceScale.yToPrice(point.y - pane.y);
        const snapped = this.#deps.snapPrice?.(binding.id, index, read) ?? null;
        const next: CrosshairPosition = {
            paneId: binding.id,
            index,
            time: bar?.time ?? null,
            price: snapped ?? read,
            x: point.x,
            y: snapped === null ? point.y : pane.y + binding.priceScale.priceToY(snapped),
        };

        const previous = this.#crosshair;
        if (
            previous !== null &&
            previous.index === next.index &&
            previous.paneId === next.paneId &&
            previous.x === next.x &&
            previous.y === next.y
        ) {
            return;
        }

        this.#crosshair = next;
        this.#deps.layers.markDirty('overlay');
        for (const listener of this.#crosshairListeners) listener(next);
    }

    #clearCrosshair(): void {
        this.#unpin();
        if (this.#crosshair === null) return;
        this.#crosshair = null;
        this.#deps.layers.markDirty('overlay');
        for (const listener of this.#crosshairListeners) listener(null);
    }

    #pin(): void {
        const position = this.#crosshair;
        if (position === null || this.#pinned !== null) return;
        this.#pinned = {
            time: position.time,
            beyond: position.index - (this.#deps.store.length - 1),
            paneId: position.paneId,
            price: position.price,
        };
        for (const listener of this.#pinListeners) listener(position);
    }

    #unpin(): void {
        if (this.#pinned === null) return;
        this.#pinned = null;
        for (const listener of this.#pinListeners) listener(null);
    }

    /** Xét vạch chia trước, vì nó nằm trong khung. */
    #zoneAt(point: PointerPoint, pointer: PointerKind): Zone {
        if (this.#deps.paneResizer?.dividerAt(point.y, pointer) != null) return 'divider';
        return this.#axisAt(point) ?? 'plot';
    }

    /** Null khi ở vùng vẽ. */
    #axisAt(point: PointerPoint): 'priceAxis' | 'timeAxis' | null {
        const main = this.#deps.layout.paneRect(this.#deps.mainPaneId);
        // Ngoài các cột của vùng vẽ là trục giá, kể cả góc giao với trục thời gian.
        if (point.x < main.x || point.x >= main.x + main.width) return 'priceAxis';
        if (point.y >= this.#deps.layout.timeAxisRect().y) return 'timeAxis';
        return null;
    }

    #paneAt(y: number): PaneBinding {
        for (const binding of this.#deps.panes()) {
            const rect = this.#deps.layout.paneRect(binding.id);
            if (y >= rect.y && y <= rect.y + rect.height) return binding;
        }
        return this.#bindingFor(this.#deps.mainPaneId);
    }

    #bindingFor(id: string): PaneBinding {
        const panes = this.#deps.panes();
        return panes.find((pane) => pane.id === id) ?? panes[0]!;
    }

    #setPointerType(type: PointerKind): void {
        if (this.#pointerType === type) return;
        this.#pointerType = type;
        for (const listener of this.#typeListeners) listener(type);
    }

    /** Rời vạch chia thì trả con trỏ của host. */
    #showDividerCursor(on: boolean): void {
        const style = this.#target.style;
        if (on && this.#cursorBeforeDivider === null) {
            this.#cursorBeforeDivider = style.cursor;
            style.cursor = 'row-resize';
        } else if (!on && this.#cursorBeforeDivider !== null) {
            style.cursor = this.#cursorBeforeDivider;
            this.#cursorBeforeDivider = null;
        }
    }

    /** Hình vẽ và chữ thập ghim bám theo nến nên cũng phải vẽ lại. */
    #invalidateContent(): void {
        this.#deps.layers.markDirty('series');
        this.#deps.layers.markDirty('grid');
        this.#deps.layers.markDirty('drawings');
        if (this.#pinned !== null) this.#deps.layers.markDirty('overlay');
    }

    #emitRangeChange(): void {
        for (const listener of this.#rangeListeners) listener();
    }
}

function toPoint(
    event: {
        clientX: number;
        clientY: number;
        shiftKey?: boolean;
        ctrlKey?: boolean;
        metaKey?: boolean;
    },
    target: HTMLElement,
): PointerPoint {
    const bounds = target.getBoundingClientRect();
    return {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
        // Chỉ thêm khi đang giữ, để điểm thường vẫn là `{x, y}`.
        ...(event.shiftKey === true ? { shift: true } : {}),
        ...(event.ctrlKey === true || event.metaKey === true ? { ctrl: true } : {}),
    };
}

function infoOf(event: PointerEvent): PointerInfo {
    return {
        id: typeof event.pointerId === 'number' ? event.pointerId : MOUSE.id,
        type: pointerKind(event.pointerType ?? ''),
        primary: event.isPrimary === true,
        // 0 khi môi trường không ghi thời điểm: coi như lúc này.
        ...(event.timeStamp > 0 ? { time: event.timeStamp } : {}),
    };
}

function samePointer(a: PointerInfo, b: PointerInfo): boolean {
    return a.id === b.id && a.type === b.type;
}

/** Ngưỡng của ngón tay rộng hơn của chuột, vì đầu ngón tay không bao giờ đứng yên. */
function travelled(from: PointerPoint, to: PointerPoint, pointer: PointerKind): boolean {
    if (pointer === 'touch') return Math.hypot(to.x - from.x, to.y - from.y) >= LONG_PRESS_SLOP;
    return Math.abs(to.x - from.x) + Math.abs(to.y - from.y) > CLICK_SLOP;
}
