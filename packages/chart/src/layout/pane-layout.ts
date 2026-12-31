import type { Rect } from '../types.js';

export const PRICE_AXIS_WIDTH = 64;

export const TIME_AXIS_HEIGHT = 28;

export const PANE_SEPARATOR = 1;

/**
 * Px. Chiều cao tối thiểu của khung giá, không quá phần này của vùng vẽ. Chỉ áp khi người dùng chưa
 * kéo vạch chia.
 */
const MAIN_FLOOR_HEIGHT = 160;
const MAIN_FLOOR_SHARE = 0.6;

export const PRICE_AXIS_PLACEMENTS = ['right', 'left', 'both'] as const;

export type PriceAxisPlacement = (typeof PRICE_AXIS_PLACEMENTS)[number];

export interface PaneSpec {
    readonly id: string;
    /** Tỉ lệ so với các khung khác, không phải phần của toàn bộ. */
    readonly heightRatio: number;
}

export interface Size {
    readonly width: number;
    readonly height: number;
}

/** Mọi kích thước trả về theo px CSS. Tỉ lệ điểm ảnh thiết bị chỉ có ở `backingSize()`. */
export class PaneLayout {
    #cssWidth = 0;
    #cssHeight = 0;
    #dpr = 1;
    #panes: readonly PaneSpec[] = [];
    #placement: PriceAxisPlacement = 'right';
    /** Có series cần thang bên trái: trục ở bên phải mọc thêm lề trái. */
    #secondary = false;
    #axisWidth = PRICE_AXIS_WIDTH;
    #mainFloor = true;

    setPanes(specs: readonly PaneSpec[]): void {
        const seen = new Set<string>();
        for (const spec of specs) {
            if (seen.has(spec.id)) {
                throw new RangeError(`PaneLayout received a duplicate pane id: ${spec.id}`);
            }
            seen.add(spec.id);

            if (!Number.isFinite(spec.heightRatio) || spec.heightRatio <= 0) {
                throw new RangeError(
                    `PaneLayout pane "${spec.id}" needs a positive height ratio, received ${spec.heightRatio}`,
                );
            }
        }
        this.#panes = [...specs];
    }

    setSize(cssWidth: number, cssHeight: number, dpr: number): void {
        if (
            !Number.isFinite(cssWidth) ||
            !Number.isFinite(cssHeight) ||
            cssWidth < 0 ||
            cssHeight < 0
        ) {
            throw new RangeError(
                `PaneLayout size must be finite and non-negative, received ${cssWidth}x${cssHeight}`,
            );
        }
        if (!Number.isFinite(dpr) || dpr <= 0) {
            throw new RangeError(`PaneLayout device pixel ratio must be positive, received ${dpr}`);
        }

        this.#cssWidth = cssWidth;
        this.#cssHeight = cssHeight;
        this.#dpr = dpr;
    }

    devicePixelRatio(): number {
        return this.#dpr;
    }

    backingSize(): Size {
        return {
            width: Math.round(this.#cssWidth * this.#dpr),
            height: Math.round(this.#cssHeight * this.#dpr),
        };
    }

    /** False khi quá nhỏ để vẽ (khung thu gọn, chưa dàn trang); nơi gọi phải bỏ khung hình. */
    isRenderable(): boolean {
        return (
            this.#cssWidth > this.#axisWidth &&
            this.#cssHeight > TIME_AXIS_HEIGHT &&
            this.#availableHeight() > 0
        );
    }

    paneRect(id: string): Rect {
        const index = this.#panes.findIndex((pane) => pane.id === id);
        if (index === -1) {
            throw new RangeError(`PaneLayout has no pane with id "${id}"`);
        }

        const heights = this.#heights();
        let y = 0;
        for (let i = 0; i < index; i += 1) y += heights[i]! + PANE_SEPARATOR;

        return { x: this.#leftGutter(), y, width: this.#plotWidth(), height: heights[index]! };
    }

    setMainFloor(on: boolean): void {
        this.#mainFloor = on;
    }

    /** Khung giá đang ở mức tối thiểu và các khung khác bị rút ngắn. */
    floored(): boolean {
        const heights = this.#heights();
        const available = this.#availableHeight();
        return (
            heights.length > 1 &&
            heights[0]! !== (available * this.#panes[0]!.heightRatio) / this.#totalRatio()
        );
    }

    /**
     * Theo tỉ lệ, trừ khung đầu không xuống dưới mức tối thiểu: các khung khác nhường theo tỉ lệ.
     */
    #heights(): number[] {
        const available = this.#availableHeight();
        const totalRatio = this.#totalRatio();
        const heights = this.#panes.map((pane) => (available * pane.heightRatio) / totalRatio);
        const floor = Math.min(MAIN_FLOOR_HEIGHT, available * MAIN_FLOOR_SHARE);
        if (!this.#mainFloor || heights.length < 2 || heights[0]! >= floor) return heights;
        const others = available - heights[0]!;
        const scale = (available - floor) / others;
        return heights.map((height, index) => (index === 0 ? floor : height * scale));
    }

    /** Không hẹp hơn mặc định, kẻo vùng vẽ đổi bề rộng mỗi khi giá thêm bớt một chữ số. */
    setPriceAxisWidth(width: number): void {
        if (!Number.isFinite(width)) return;
        this.#axisWidth = Math.max(PRICE_AXIS_WIDTH, Math.ceil(width));
    }

    priceAxisWidth(): number {
        return this.#axisWidth;
    }

    setPriceAxisPlacement(placement: PriceAxisPlacement): void {
        this.#placement = placement;
    }

    priceAxisPlacement(): PriceAxisPlacement {
        return this.#placement;
    }

    setSecondaryAxis(on: boolean): void {
        this.#secondary = on;
    }

    secondaryAxis(): boolean {
        return this.#secondary;
    }

    /** Theo lựa chọn của người dùng, cộng lề trái mà series cần. */
    #effective(): PriceAxisPlacement {
        return this.#secondary && this.#placement === 'right' ? 'both' : this.#placement;
    }

    /** Null khi không dùng mép trái. */
    leftPriceAxisRect(paneId: string): Rect | null {
        if (this.#effective() === 'right') return null;
        const pane = this.paneRect(paneId);
        return {
            x: 0,
            y: pane.y,
            width: Math.min(this.#axisWidth, this.#cssWidth),
            height: pane.height,
        };
    }

    /** Khi trục ở bên trái thì trả lề trái: luôn là trục đang có. */
    priceAxisRect(paneId: string): Rect {
        const pane = this.paneRect(paneId);
        const width = Math.min(this.#axisWidth, this.#cssWidth);
        return {
            x: this.#effective() === 'left' ? 0 : this.#leftGutter() + this.#plotWidth(),
            y: pane.y,
            width,
            height: pane.height,
        };
    }

    timeAxisRect(): Rect {
        return {
            // Chỉ dưới vùng vẽ, không dưới lề giá.
            x: this.#leftGutter(),
            y: Math.max(0, this.#cssHeight - TIME_AXIS_HEIGHT),
            width: this.#plotWidth(),
            height: Math.min(TIME_AXIS_HEIGHT, this.#cssHeight),
        };
    }

    #leftGutter(): number {
        if (this.#effective() === 'right') return 0;
        return Math.min(this.#axisWidth, this.#cssWidth);
    }

    #gutters(): number {
        return this.#effective() === 'both' ? 2 * this.#axisWidth : this.#axisWidth;
    }

    /** Không âm, kể cả khi biểu đồ hẹp hơn hai lề. */
    #plotWidth(): number {
        return Math.max(0, this.#cssWidth - this.#gutters());
    }

    /** Đã trừ trục thời gian và các vạch chia. */
    #availableHeight(): number {
        const plotHeight = Math.max(0, this.#cssHeight - TIME_AXIS_HEIGHT);
        const separators = Math.max(0, this.#panes.length - 1) * PANE_SEPARATOR;
        return Math.max(0, plotHeight - separators);
    }

    #totalRatio(): number {
        const total = this.#panes.reduce((sum, pane) => sum + pane.heightRatio, 0);
        return total > 0 ? total : 1;
    }
}
