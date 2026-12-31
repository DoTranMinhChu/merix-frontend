import type { PriceRange } from '../types.js';

export interface PriceScaleOptions {
    /** Phần chiều cao khung để trống phía trên. */
    readonly topMarginRatio?: number;
    /** Phần chiều cao khung để trống phía dưới. */
    readonly bottomMarginRatio?: number;
}

export const DEFAULT_MARGIN_RATIO = 0.1;

/** Khi không có dữ liệu. Hữu hạn và khác 0 để phép chiếu vẫn dùng được. */
const EMPTY_RANGE: PriceRange = { min: -1, max: 1 };

/** Khoảng giá phẳng được nới thêm phần này của chính giá, có mức tối thiểu. */
const FLAT_RANGE_RATIO = 0.005;
const FLAT_RANGE_FLOOR = 1e-6;

/** Khoảng nhỏ nhất, so với độ lớn của giá. */
const MIN_SPAN_RATIO = 1e-9;
const MIN_SPAN_FLOOR = 1e-9;

function expandIfFlat(range: PriceRange): PriceRange {
    if (range.max > range.min) return range;
    const centre = (range.min + range.max) / 2;
    const half = Math.max(Math.abs(centre) * FLAT_RANGE_RATIO, FLAT_RANGE_FLOOR);
    return { min: centre - half, max: centre + half };
}

/** Gọi khi phép chiếu đổi. */
export type ScaleChangeListener = () => void;

/** Bốn kiểu xếp nến như nhau; `percentage` và `indexed` chỉ đổi số in ra. */
export const PRICE_SCALE_MODES = ['linear', 'logarithmic', 'percentage', 'indexed'] as const;

export type PriceScaleMode = (typeof PRICE_SCALE_MODES)[number];

export class PriceScale {
    #height = 0;
    #min = EMPTY_RANGE.min;
    #max = EMPTY_RANGE.max;
    #autoScale = true;
    #mode: PriceScaleMode = 'linear';
    #inverted = false;
    #locked = false;
    /** Gốc của `percentage` và `indexed`: giá đóng của nến đầu đang thấy. Null khi chưa đặt. */
    #baseline: number | null = null;
    readonly #listeners = new Set<ScaleChangeListener>();
    #topMarginRatio = DEFAULT_MARGIN_RATIO;
    #bottomMarginRatio = DEFAULT_MARGIN_RATIO;

    constructor(options: PriceScaleOptions = {}) {
        this.#applyMargins(
            options.topMarginRatio ?? DEFAULT_MARGIN_RATIO,
            options.bottomMarginRatio ?? DEFAULT_MARGIN_RATIO,
        );
    }

    /** Đổi lề mà không thay object thang, vì nơi khác đang giữ nó. */
    setMargins(topMarginRatio: number, bottomMarginRatio: number): void {
        const changed =
            topMarginRatio !== this.#topMarginRatio ||
            bottomMarginRatio !== this.#bottomMarginRatio;
        this.#applyMargins(topMarginRatio, bottomMarginRatio);
        if (changed) for (const listener of this.#listeners) listener();
    }

    #applyMargins(top: number, bottom: number): void {
        const total = top + bottom;
        if (!Number.isFinite(total) || top < 0 || bottom < 0) {
            throw new RangeError('PriceScale margin ratios must be finite and non-negative');
        }
        if (total >= 1) {
            throw new RangeError(
                `PriceScale margin ratios must leave room to draw, received ${total} of the height`,
            );
        }
        this.#topMarginRatio = top;
        this.#bottomMarginRatio = bottom;
    }

    onChange(listener: ScaleChangeListener): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    /** Nơi duy nhất ghi khoảng giá. Chỉ báo khi đổi thật, kẻo tự co lúc đang vẽ lại xin vẽ mãi. */
    #setRange(min: number, max: number): void {
        if (min === this.#min && max === this.#max) return;
        this.#min = min;
        this.#max = max;
        for (const listener of this.#listeners) listener();
    }

    setHeight(px: number): void {
        if (!Number.isFinite(px) || px < 0) {
            throw new RangeError(
                `PriceScale height must be a finite non-negative number, received ${px}`,
            );
        }
        if (this.#height === px) return;
        this.#height = px;
        for (const listener of this.#listeners) listener();
    }

    height(): number {
        return this.#height;
    }

    isAutoScaled(): boolean {
        return this.#autoScale;
    }

    /** Thang đang khoá thì vẫn đặt tay. */
    setAutoScale(on: boolean): void {
        if (this.#autoScale === on || (on && this.#locked)) return;
        this.#autoScale = on;
        for (const listener of this.#listeners) listener();
    }

    /** Bỏ qua khi thang đang đặt tay. */
    autoScaleTo(range: PriceRange | null): void {
        if (this.#locked || !this.#autoScale) return;

        if (range === null) {
            this.#setRange(EMPTY_RANGE.min, EMPTY_RANGE.max);
            return;
        }

        if (!Number.isFinite(range.min) || !Number.isFinite(range.max) || range.max < range.min) {
            throw new RangeError(
                `PriceScale range must be finite with max >= min, received ${range.min}..${range.max}`,
            );
        }

        const expanded = expandIfFlat(range);
        this.#setRange(expanded.min, expanded.max);
    }

    setManualRange(min: number, max: number): void {
        if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
            throw new RangeError(
                `PriceScale manual range must be finite with max > min, received ${min}..${max}`,
            );
        }
        this.#autoScale = false;
        this.#setRange(min, max);
    }

    visibleRange(): PriceRange {
        return { min: this.#min, max: this.#max };
    }

    /** Kiểu đã chọn, có thể khác `effectiveMode`. */
    mode(): PriceScaleMode {
        return this.#mode;
    }

    /** Về `linear` khi khoảng giá chạm 0 hay âm, vì log không xác định. */
    effectiveMode(): PriceScaleMode {
        return this.#mode === 'logarithmic' && this.#min > 0 && this.#max > this.#min
            ? 'logarithmic'
            : 'linear';
    }

    setMode(mode: PriceScaleMode): void {
        if (this.#mode === mode) return;
        this.#mode = mode;
        for (const listener of this.#listeners) listener();
    }

    #flip(y: number): number {
        if (!this.#inverted) return y;
        return 2 * this.#plotTop() + this.#plotHeight() - y;
    }

    /** Giá ngoài khoảng cho toạ độ ngoài vùng vẽ, không kẹp. */
    priceToY(price: number): number {
        return this.#flip(this.#priceToYUpright(price));
    }

    yToPrice(y: number): number {
        return this.#yToPriceUpright(this.#flip(y));
    }

    #priceToYUpright(price: number): number {
        const plotHeight = this.#plotHeight();
        if (plotHeight <= 0) return this.#plotTop();

        if (this.effectiveMode() === 'logarithmic') {
            const span = Math.log(this.#max) - Math.log(this.#min);
            if (span <= 0) return this.#plotTop();
            // Giá không dương không có log: đặt dưới khung.
            if (price <= 0) return this.#plotTop() + plotHeight * 2;
            return this.#plotTop() + ((Math.log(this.#max) - Math.log(price)) / span) * plotHeight;
        }

        const span = this.#max - this.#min;
        if (span <= 0) return this.#plotTop();
        return this.#plotTop() + ((this.#max - price) / span) * plotHeight;
    }

    #yToPriceUpright(y: number): number {
        const plotHeight = this.#plotHeight();
        if (plotHeight <= 0) return (this.#min + this.#max) / 2;

        if (this.effectiveMode() === 'logarithmic') {
            const span = Math.log(this.#max) - Math.log(this.#min);
            if (span <= 0) return (this.#min + this.#max) / 2;
            return Math.exp(Math.log(this.#max) - ((y - this.#plotTop()) / plotHeight) * span);
        }

        const span = this.#max - this.#min;
        if (span <= 0) return (this.#min + this.#max) / 2;
        return this.#max - ((y - this.#plotTop()) / plotHeight) * span;
    }

    /** Giữ nguyên giá tại px `anchorY`. Tắt tự co. */
    scaleBy(factor: number, anchorY: number): void {
        if (!Number.isFinite(factor) || factor <= 0) {
            throw new RangeError(`PriceScale scale factor must be positive, received ${factor}`);
        }

        if (this.#locked) return;
        this.#autoScale = false;

        const plotHeight = this.#plotHeight();
        if (this.effectiveMode() === 'logarithmic' && plotHeight > 0) {
            this.#scaleLogBy(factor, anchorY);
            return;
        }

        // Chặn dưới, để phóng nhiều lần không đưa khoảng về 0.
        const centre = (this.#min + this.#max) / 2;
        const minSpan = Math.max(Math.abs(centre) * MIN_SPAN_RATIO, MIN_SPAN_FLOOR);
        const newSpan = Math.max(minSpan, (this.#max - this.#min) * factor);

        if (plotHeight <= 0) {
            this.#setRange(centre - newSpan / 2, centre + newSpan / 2);
            return;
        }

        const anchorPrice = this.yToPrice(anchorY);
        const anchorRatio = (this.#flip(anchorY) - this.#plotTop()) / plotHeight;
        const nextMax = anchorPrice + anchorRatio * newSpan;
        this.#setRange(nextMax - newSpan, nextMax);
    }

    /** Co giãn trên log của giá: co giãn trên giá thì cận dưới xuống âm và thang mất log. */
    #scaleLogBy(factor: number, anchorY: number): void {
        const span = Math.log(this.#max) - Math.log(this.#min);
        const newSpan = Math.max(MIN_SPAN_RATIO, span * factor);
        const anchorRatio = (this.#flip(anchorY) - this.#plotTop()) / this.#plotHeight();
        const nextMax = Math.log(this.yToPrice(anchorY)) + anchorRatio * newSpan;
        const min = Math.exp(nextMax - newSpan);
        const max = Math.exp(nextMax);
        // Ngoài tầm số thực: giữ khoảng cũ.
        if (min > 0 && Number.isFinite(max)) this.#setRange(min, max);
    }

    /** Px, dương là xuống. Tắt tự co. Tính qua `yToPrice` nên đúng cả với thang log và trục đảo. */
    panBy(deltaY: number): void {
        if (this.#locked || !Number.isFinite(deltaY) || deltaY === 0) return;
        if (this.#plotHeight() <= 0) return;
        this.#autoScale = false;

        const top = this.yToPrice(this.#plotTop() - deltaY);
        const bottom = this.yToPrice(this.#plotTop() + this.#plotHeight() - deltaY);
        this.#setRange(Math.min(top, bottom), Math.max(top, bottom));
    }

    /** Lật trục: giá cao ở dưới. */
    setInverted(inverted: boolean): void {
        if (this.#inverted === inverted) return;
        this.#inverted = inverted;
        for (const listener of this.#listeners) listener();
    }

    isInverted(): boolean {
        return this.#inverted;
    }

    /** Chặn tự co; đặt tay vẫn được. */
    setLocked(locked: boolean): void {
        if (this.#locked === locked) return;
        this.#locked = locked;
        if (locked) this.#autoScale = false;
        for (const listener of this.#listeners) listener();
    }

    isLocked(): boolean {
        return this.#locked;
    }

    /** Gốc của `percentage` và `indexed`. */
    setBaseline(baseline: number | null): void {
        if (this.#baseline === baseline) return;
        this.#baseline = baseline;
        for (const listener of this.#listeners) listener();
    }

    baseline(): number | null {
        return this.#baseline;
    }

    /** Số in cạnh giá theo kiểu thang; null khi chưa có gốc. */
    labelFor(price: number): number | null {
        if (this.#mode !== 'percentage' && this.#mode !== 'indexed') return price;

        const baseline = this.#baseline;
        if (baseline === null || baseline === 0) return null;

        const ratio = price / baseline;
        return this.#mode === 'indexed' ? ratio * 100 : (ratio - 1) * 100;
    }

    #plotTop(): number {
        return this.#height * this.#topMarginRatio;
    }

    #plotHeight(): number {
        return this.#height * (1 - this.#topMarginRatio - this.#bottomMarginRatio);
    }
}
