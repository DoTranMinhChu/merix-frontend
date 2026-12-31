/**
 * Con trỏ và khoảng thời gian đổi hàng chục lần mỗi giây, nên đi qua kênh riêng thay vì store:
 * không gì phải vẽ lại ngoài các biểu đồ đang nghe. Store chỉ giữ các công tắc đồng bộ.
 */

export interface LinkedCrosshair {
    /** Ô nào phát, để nó bỏ qua tin của chính mình. */
    readonly source: number;
    /** Nến dưới con trỏ; `null` khi con trỏ đã rời đi. */
    readonly time: number | null;
}

export interface LinkedRange {
    readonly source: number;
    /**
     * `Bar.time` (epoch ms) của mép trái, không phải chỉ số nến: hai ô khác mã có số nến khác nhau.
     */
    readonly from: number;
    /** `Bar.time` (epoch ms) của mép phải. */
    readonly to: number;
}

type Listener<T> = (message: T) => void;

export class ChartLink {
    readonly #crosshair = new Set<Listener<LinkedCrosshair>>();
    readonly #range = new Set<Listener<LinkedRange>>();

    onCrosshair(listener: Listener<LinkedCrosshair>): () => void {
        this.#crosshair.add(listener);
        return () => this.#crosshair.delete(listener);
    }

    publishCrosshair(message: LinkedCrosshair): void {
        for (const listener of this.#crosshair) listener(message);
    }

    onRange(listener: Listener<LinkedRange>): () => void {
        this.#range.add(listener);
        return () => this.#range.delete(listener);
    }

    publishRange(message: LinkedRange): void {
        for (const listener of this.#range) listener(message);
    }
}
