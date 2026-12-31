import type { LogicalRange } from '../types.js';

export interface TimeScaleOptions {
    /** Px. */
    readonly minBarSpacing?: number;
    /** Px. */
    readonly maxBarSpacing?: number;
    /**
     * Đọc lúc cần. Có thì cuộn và phóng dừng khi còn `MIN_VISIBLE_BARS` nến trên màn hình; vắng thì
     * không giới hạn.
     */
    readonly barCount?: () => number;
}

/** Số nến luôn còn trên màn hình khi cuộn quá một trong hai đầu. */
export const MIN_VISIBLE_BARS = 5;

/** Px mỗi nến. */
export const DEFAULT_BAR_SPACING = 6;

const DEFAULT_MIN_BAR_SPACING = 0.5;
const DEFAULT_MAX_BAR_SPACING = 120;

/**
 * Trục tính theo chỉ số nến, không theo thời gian, nên ngày nghỉ không chiếm chỗ. Chỉ số lẻ là vị
 * trí giữa hai nến.
 */
export type ScaleChangeListener = (cause: TimeScaleChange) => void;

/**
 * `view`: khung nhìn dời; `width`: vùng vẽ đổi bề rộng; `renumber`: nến đánh số lại dưới khung nhìn
 * cũ. Đà trượt chỉ dừng với `view`.
 */
export type TimeScaleChange = 'view' | 'width' | 'renumber';

/** Phần khung nhìn tối đa cho lề phải, để không đẩy hết nến ra ngoài. */
const MAX_MARGIN_SHARE = 0.4;

export class TimeScale {
    #width = 0;
    #from = 0;
    #to = 1;
    readonly #minBarSpacing: number;
    readonly #maxBarSpacing: number;
    readonly #barCount: (() => number) | null;
    readonly #listeners = new Set<ScaleChangeListener>();

    onChange(listener: ScaleChangeListener): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    #emitChange(cause: TimeScaleChange = 'view'): void {
        for (const listener of this.#listeners) listener(cause);
    }

    constructor(options: TimeScaleOptions = {}) {
        this.#minBarSpacing = options.minBarSpacing ?? DEFAULT_MIN_BAR_SPACING;
        this.#maxBarSpacing = options.maxBarSpacing ?? DEFAULT_MAX_BAR_SPACING;
        this.#barCount = options.barCount ?? null;
    }

    /** Px, không tính lề giá. */
    setWidth(px: number): void {
        if (!Number.isFinite(px) || px < 0) {
            throw new RangeError(
                `TimeScale width must be a finite non-negative number, received ${px}`,
            );
        }
        if (this.#width === px) return;
        this.#width = px;
        this.#emitChange('width');
    }

    width(): number {
        return this.#width;
    }

    /** Khi giới hạn khoảng cách nến không cho vừa đúng miền, mép `anchor` được giữ. */
    setVisibleLogicalRange(range: LogicalRange, anchor: 'left' | 'right' = 'left'): void {
        const span = range.to - range.from;
        if (!Number.isFinite(span) || span <= 0) {
            throw new RangeError(`TimeScale visible range span must be positive, received ${span}`);
        }
        if (anchor === 'right') this.#reframe(span, range.to, this.#width);
        else this.#reframe(span, range.from, 0);
    }

    visibleLogicalRange(): LogicalRange {
        return { from: this.#from, to: this.#to };
    }

    /** Px mỗi nến; 0 khi chưa có bề rộng. */
    barSpacing(): number {
        const span = this.#to - this.#from;
        return this.#width > 0 && span > 0 ? this.#width / span : 0;
    }

    indexToX(index: number): number {
        return (index - this.#from) * this.barSpacing();
    }

    xToIndex(x: number): number {
        const spacing = this.barSpacing();
        return spacing > 0 ? this.#from + x / spacing : this.#from;
    }

    /** Nến dưới `anchorX` đứng yên. */
    zoom(anchorX: number, factor: number): void {
        if (!Number.isFinite(factor) || factor <= 0) {
            throw new RangeError(`TimeScale zoom factor must be positive, received ${factor}`);
        }
        const anchorIndex = this.xToIndex(anchorX);
        this.#reframe((this.#to - this.#from) * factor, anchorIndex, anchorX);
    }

    /** Px, dương là về nến mới hơn. Dừng ở hai đầu dữ liệu; không dời được thì không báo. */
    pan(deltaPx: number): void {
        const spacing = this.barSpacing();
        if (spacing <= 0) return;
        const deltaIndex = this.#clampShift(deltaPx / spacing);
        if (deltaIndex === 0) return;
        this.#from += deltaIndex;
        this.#to += deltaIndex;
        this.#emitChange();
    }

    /** Quãng thật sự dời được. Khung đã ở ngoài giới hạn thì chỉ dời được về phía dữ liệu. */
    #clampShift(delta: number): number {
        const limits = this.#limits(this.#to - this.#from);
        if (limits === null) return delta;
        const { minFrom, maxFrom } = limits;
        if (delta > 0) return Math.max(0, Math.min(delta, maxFrom - this.#from));
        if (delta < 0) return Math.min(0, Math.max(delta, minFrom - this.#from));
        return 0;
    }

    /** Miền cho phép của mép trái khi khung rộng `span` nến; null khi không giới hạn. */
    #limits(span: number): { minFrom: number; maxFrom: number } | null {
        const count = this.#barCount?.() ?? 0;
        if (count <= 0) return null;
        const keep = Math.min(MIN_VISIBLE_BARS, count, span);
        // `keep` nến mới nhất còn ở mép phải, `keep` nến cũ nhất còn ở mép trái.
        return { minFrom: keep - 1 - span, maxFrom: count - keep };
    }

    /** Đưa khung về trong giới hạn, giữ bề rộng. */
    #clampFrom(from: number, span: number): number {
        const limits = this.#limits(span);
        if (limits === null) return from;
        return Math.min(limits.maxFrom, Math.max(limits.minFrom, from));
    }

    /** `renumber` khi dời theo lịch sử vừa nối thêm, để vẫn thấy các nến cũ. */
    shiftBy(deltaIndex: number, cause: TimeScaleChange = 'view'): void {
        if (deltaIndex === 0) return;
        this.#from += deltaIndex;
        this.#to += deltaIndex;
        this.#emitChange(cause);
    }

    /** Lệch không quá `slack` nến so với chỗ `scrollToLatest` đặt. */
    isAtLatest(barCount: number, slack = 0.5): boolean {
        if (barCount <= 0) return true;
        const span = this.#to - this.#from;
        const target = barCount - 1 + this.#effectiveMargin(span);
        return Math.abs(this.#to - target) <= slack;
    }

    fitContent(barCount: number): void {
        if (barCount <= 0) return;
        this.setVisibleLogicalRange({ from: 0, to: Math.max(1, barCount - 1) });
    }

    /** Cách mép phải `rightMargin` nến; giữ mức phóng. */
    scrollToLatest(barCount: number): void {
        if (barCount <= 0) return;
        const span = this.#to - this.#from;
        this.#to = barCount - 1 + this.#effectiveMargin(span);
        this.#from = this.#to - span;
        this.#emitChange();
    }

    /** Số nến trống sau nến mới nhất; bị chặn theo phần của khung nhìn khi áp. */
    setRightMargin(bars: number): void {
        if (!Number.isFinite(bars) || bars < 0) {
            throw new RangeError(
                `TimeScale right margin must be a non-negative number, got ${bars}`,
            );
        }
        if (this.#rightMargin === bars) return;
        this.#rightMargin = bars;
        this.#emitChange();
    }

    rightMargin(): number {
        return this.#rightMargin;
    }

    #effectiveMargin(span: number): number {
        if (span <= 0) return 0;
        return Math.min(this.#rightMargin, span * MAX_MARGIN_SHARE);
    }

    /** Giữ mức phóng. */
    centerOn(index: number): void {
        const span = this.#to - this.#from;
        this.#from = index - span / 2;
        this.#to = this.#from + span;
        this.#emitChange();
    }

    /** Nến `index` ở mép trái, giữ mức phóng. */
    scrollToIndex(index: number): void {
        const span = this.#to - this.#from;
        if (this.#from === index) return;
        this.#from = index;
        this.#to = index + span;
        this.#emitChange();
    }

    /** Mép phải đứng yên. */
    stretchBy(factor: number): void {
        if (!Number.isFinite(factor) || factor <= 0) {
            throw new RangeError(`TimeScale stretch factor must be positive, received ${factor}`);
        }
        this.#reframe((this.#to - this.#from) * factor, this.#to, this.#width);
    }

    #rightMargin = 0;

    #reframe(span: number, anchorIndex: number, anchorX: number): void {
        const limited = this.#limitSpan(span);
        const spacing = this.#width > 0 ? this.#width / limited : 0;
        const anchorOffset = spacing > 0 ? anchorX / spacing : 0;
        // Thu nhỏ ở đầu dữ liệu có thể đẩy khung ra ngoài.
        const nextFrom = this.#clampFrom(anchorIndex - anchorOffset, limited);
        const nextTo = nextFrom + limited;
        if (nextFrom === this.#from && nextTo === this.#to) return;
        this.#from = nextFrom;
        this.#to = nextTo;
        this.#emitChange();
    }

    #limitSpan(span: number): number {
        // Chưa có bề rộng thì chưa có khoảng cách nến để giới hạn.
        if (this.#width <= 0) return span;
        const spacing = this.#width / span;
        if (spacing > this.#maxBarSpacing) return this.#width / this.#maxBarSpacing;
        if (spacing < this.#minBarSpacing) return this.#width / this.#minBarSpacing;
        return span;
    }
}
